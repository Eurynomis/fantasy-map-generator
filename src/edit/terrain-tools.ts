import { DX8, DY8 } from '../core/grid';
import { createRng } from '../core/random';
import { LAKE, LAND, OCEAN } from '../gen/hydrology';
import { fbm, makeNoise, ridged } from '../gen/noise';

/**
 * Pure terrain-editing operations on a heightmap. Each returns the rectangle
 * of cells it touched (inclusive) so the renderer can repaint just that area.
 */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export type BrushMode = 'raise' | 'lower' | 'smooth';
export type Point = [number, number];

// Fixed-seed noise gives brush strokes natural, non-dome texture.
const detail = makeNoise(createRng('brush-detail'));
const crest = makeNoise(createRng('ridge-crest'));

function clampRect(x0: number, y0: number, x1: number, y1: number, W: number, H: number): Rect {
  return {
    x0: Math.max(0, Math.floor(x0)),
    y0: Math.max(0, Math.floor(y0)),
    x1: Math.min(W - 1, Math.ceil(x1)),
    y1: Math.min(H - 1, Math.ceil(y1)),
  };
}

export function unionRect(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b;
  if (!b) return a;
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}

/**
 * One dab of a raise / lower / smooth brush with a soft (cosine) falloff.
 * `strength` 0…1 is the per-dab amount; raising out of the sea is boosted so
 * a few strokes are enough to make land.
 */
export function applyBrush(
  heights: Float32Array,
  W: number,
  H: number,
  cx: number,
  cy: number,
  radius: number,
  strength: number,
  mode: BrushMode,
): Rect {
  const r = Math.max(0.5, radius);
  const rect = clampRect(cx - r, cy - r, cx + r, cy + r, W, H);
  const amount = strength * 0.05;
  const src = mode === 'smooth' ? heights.slice() : heights;
  for (let y = rect.y0; y <= rect.y1; y++) {
    for (let x = rect.x0; x <= rect.x1; x++) {
      const d = Math.hypot(x - cx, y - cy) / r;
      if (d >= 1) continue;
      const fall = 0.5 + 0.5 * Math.cos(Math.PI * d);
      const c = y * W + x;
      let h = heights[c];
      if (mode === 'smooth') {
        let sum = 0;
        let n = 0;
        for (let k = 0; k < 8; k++) {
          const nx = x + DX8[k];
          const ny = y + DY8[k];
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          sum += src[ny * W + nx];
          n++;
        }
        h += (sum / n - h) * Math.min(1, strength * 1.5) * fall;
      } else {
        const tex = 0.7 + 0.6 * (0.5 + 0.5 * fbm(detail, x * 0.08, y * 0.08, 3));
        const sign = mode === 'raise' ? 1 : -1;
        let delta = amount * fall * tex;
        // Underwater, raising works on a compressed scale (sea floor is deep).
        if (mode === 'raise' && h < 0) delta *= 4;
        if (mode === 'lower' && h <= 0.02) delta *= 2;
        h += sign * delta;
      }
      heights[c] = Math.max(-1, Math.min(1, h));
    }
  }
  return rect;
}

/** Drop points closer than `minGap` cells to the previous kept point. */
export function simplifyStroke(points: Point[], minGap = 1): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= minGap) out.push(p);
  }
  const end = points[points.length - 1];
  if (end && out[out.length - 1] !== end && out.length > 0) out.push(end);
  return out;
}

function distToSegment(px: number, py: number, a: Point, b: Point): { d: number; t: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - a[0]) * dx + (py - a[1]) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return { d: Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy)), t };
}

/**
 * Raise a mountain range along a stroke: a sharp crest following the line,
 * broken into individual peaks by ridged noise, falling off over `radius`.
 * Works on land and sea alike, so it can also create island chains.
 */
export function applyRidge(heights: Float32Array, W: number, H: number, stroke: Point[], radius: number, strength: number): Rect | null {
  const pts = simplifyStroke(stroke, 1);
  if (pts.length === 0) return null;
  if (pts.length === 1) pts.push([pts[0][0] + 0.01, pts[0][1]]);
  const r = Math.max(2, radius);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const rect = clampRect(minX - r, minY - r, maxX + r, maxY + r, W, H);
  const peak = 0.45 + 0.55 * strength;
  for (let y = rect.y0; y <= rect.y1; y++) {
    for (let x = rect.x0; x <= rect.x1; x++) {
      let best = Infinity;
      for (let i = 0; i < pts.length - 1; i++) {
        const { d } = distToSegment(x, y, pts[i], pts[i + 1]);
        if (d < best) best = d;
      }
      if (best >= r) continue;
      const t = 1 - best / r;
      // Crest-shaped profile: steep near the axis, long gentle foothills.
      const profile = Math.pow(t, 1.8);
      const peaks = 0.55 + 0.45 * ridged(crest, x * 0.09, y * 0.09, 3);
      const target = peak * profile * peaks;
      const c = y * W + x;
      const h = heights[c];
      // Lift towards the target (fully at the crest, partly on the flanks, so
      // ranges rise straight out of the sea too); high ground gains a little extra.
      const lifted = h < target ? h + (target - h) * Math.min(1, 0.25 + t * 1.1) : h + 0.06 * profile * strength;
      heights[c] = Math.max(-1, Math.min(1, Math.max(h, lifted)));
    }
  }
  return rect;
}

/** Rasterise a stroke into an 8-connected list of distinct cells. */
export function strokeCells(stroke: Point[], W: number, H: number): number[] {
  const cells: number[] = [];
  const push = (x: number, y: number) => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= W || yi >= H) return;
    const c = yi * W + xi;
    if (cells[cells.length - 1] !== c) cells.push(c);
  };
  for (let i = 0; i < stroke.length; i++) {
    if (i === 0) {
      push(stroke[0][0], stroke[0][1]);
      continue;
    }
    const [ax, ay] = stroke[i - 1];
    const [bx, by] = stroke[i];
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))));
    for (let s = 1; s <= steps; s++) push(ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps);
  }
  // Remove loops: if a cell repeats, cut the loop out.
  const seen = new Map<number, number>();
  const out: number[] = [];
  for (const c of cells) {
    const at = seen.get(c);
    if (at !== undefined) {
      for (let k = at + 1; k < out.length; k++) seen.delete(out[k]);
      out.length = at + 1;
      continue;
    }
    seen.set(c, out.length);
    out.push(c);
  }
  return out;
}

export interface CarvedRiver {
  /** Cell where the river starts (becomes a spring). */
  spring: number;
  /** Cells along the carved channel. */
  cells: number[];
  rect: Rect;
}

/**
 * Make terrain follow a drawn river. Walking from the first land cell of the
 * stroke, every channel cell is forced strictly below the previous one *and*
 * below all its off-channel neighbours, so steepest descent must follow the
 * line; where the line runs uphill this digs a trench (a gorge). Banks are
 * lowered a little to form a valley. Stops when the line reaches water.
 */
export function carveRiver(heights: Float32Array, W: number, H: number, water: Uint8Array, stroke: Point[]): CarvedRiver | null {
  let cells = strokeCells(stroke, W, H);
  const first = cells.findIndex((c) => water[c] === LAND && heights[c] > 0);
  if (first < 0) return null;
  cells = cells.slice(first);
  const end = cells.findIndex((c) => water[c] === OCEAN || water[c] === LAKE || heights[c] < 0);
  const channel = end >= 0 ? cells.slice(0, end) : cells;
  if (channel.length < 2) return null;

  const onPath = new Set(channel);
  const MIN_LAND = 0.0015;
  // Keep the whole channel above sea level: the drop per cell is bounded by the start height.
  const drop = Math.max(2e-5, Math.min(0.0025, (heights[channel[0]] - MIN_LAND) / (channel.length + 1)));
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  let prev = Infinity;
  for (let i = 0; i < channel.length; i++) {
    const c = channel[i];
    const x = c % W;
    const y = (c - x) / W;
    let target = Math.min(heights[c], prev - drop);
    // Below every off-channel neighbour, so water can't leave the channel.
    for (let k = 0; k < 8; k++) {
      const nx = x + DX8[k];
      const ny = y + DY8[k];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (onPath.has(n)) continue;
      if (water[n] !== LAND) continue;
      target = Math.min(target, heights[n] - drop);
    }
    target = Math.max(MIN_LAND * 0.5, target);
    heights[c] = target;
    prev = target;
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  // Valley banks: pull immediate neighbours down towards the channel (but keep them above it).
  for (const c of channel) {
    const x = c % W;
    const y = (c - x) / W;
    for (let k = 0; k < 8; k++) {
      const nx = x + DX8[k];
      const ny = y + DY8[k];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (onPath.has(n) || water[n] !== LAND) continue;
      const floor = heights[c] + drop * 2;
      if (heights[n] > floor) heights[n] = Math.max(floor, heights[n] - (heights[n] - floor) * 0.35);
    }
  }
  return { spring: channel[0], cells: channel, rect: clampRect(x0 - 1, y0 - 1, x1 + 1, y1 + 1, W, H) };
}

/** Paint (or with NO_OVERRIDE, erase) a biome override on land cells. */
export function paintBiome(
  override: Uint8Array,
  biome: Uint8Array,
  water: Uint8Array,
  W: number,
  H: number,
  cx: number,
  cy: number,
  radius: number,
  value: number,
  natural?: Uint8Array,
): Rect {
  const r = Math.max(0.5, radius);
  const rect = clampRect(cx - r, cy - r, cx + r, cy + r, W, H);
  for (let y = rect.y0; y <= rect.y1; y++) {
    for (let x = rect.x0; x <= rect.x1; x++) {
      if (Math.hypot(x - cx, y - cy) > r) continue;
      const c = y * W + x;
      if (water[c] !== LAND) continue;
      override[c] = value;
      if (value !== 255) biome[c] = value;
      else if (natural) biome[c] = natural[c];
    }
  }
  return rect;
}
