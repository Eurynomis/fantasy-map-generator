import { DX8, DY8 } from '../core/grid';
import { MinHeap } from '../core/pqueue';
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

/** Peak change of one raise / lower stroke at strength 1, in height units (≈ 1500 m). */
export const STROKE_AMPLITUDE = 0.35;

/** Soft brush profile: flat-topped, no rim, zero slope at the edge. `d` is distance / radius. */
export function brushFalloff(d: number): number {
  if (d >= 1) return 0;
  const t = 1 - d * d;
  return t * t;
}

/**
 * A raise / lower stroke (one press-drag-release). Every cell remembers its
 * height when the stroke began, and a dab only moves it further if it would
 * go higher (raise) or lower (lower) than any earlier dab of the same stroke
 * did — so overlapping dabs make a smooth ridge or trough instead of a row of
 * bumps with pits in between. Separate strokes still add up.
 *
 * Raising over a lake first fills it up to its water level, so the lake goes
 * away where you paint.
 */
export class BrushStroke {
  private readonly base: Float32Array;
  private readonly delta: Float32Array;

  constructor(
    private readonly heights: Float32Array,
    private readonly W: number,
    private readonly H: number,
    private readonly mode: 'raise' | 'lower',
    private readonly radius: number,
    private readonly strength: number,
    water?: Uint8Array,
    lakeLevel?: ArrayLike<number>,
  ) {
    this.base = heights.slice();
    this.delta = new Float32Array(heights.length);
    if (mode === 'raise' && water && lakeLevel) {
      for (let c = 0; c < heights.length; c++) if (water[c] === LAKE && lakeLevel[c] > this.base[c]) this.base[c] = lakeLevel[c];
    }
  }

  /** Spacing between dabs along the drag, in cells: dense, so the stroke is continuous. */
  get spacing(): number {
    return Math.max(0.25, this.radius * 0.1);
  }

  dab(cx: number, cy: number): Rect {
    const { W, H, heights, base, delta } = this;
    const r = Math.max(0.5, this.radius);
    const rect = clampRect(cx - r, cy - r, cx + r, cy + r, W, H);
    const amp = this.strength * STROKE_AMPLITUDE;
    for (let y = rect.y0; y <= rect.y1; y++) {
      for (let x = rect.x0; x <= rect.x1; x++) {
        const f = brushFalloff(Math.hypot(x - cx, y - cy) / r);
        if (f <= 0) continue;
        const c = y * W + x;
        const b = base[c];
        let d: number;
        if (this.mode === 'raise') {
          // Out of the sea the floor is deep: lift faster, but never above a normal raise.
          d = b < 0 ? Math.min(amp * f * 4, Math.max(amp * f - b, 0)) : amp * f;
          if (d > delta[c]) delta[c] = d;
        } else {
          d = -(b <= 0.02 ? amp * f * 2 : amp * f);
          if (d < delta[c]) delta[c] = d;
        }
        heights[c] = Math.max(-1, Math.min(1, b + delta[c]));
      }
    }
    return rect;
  }
}

/**
 * How far one Level dab pulls a cell towards the target (0…1) for brush
 * falloff `f` and tool strength 0…1. Even the weakest setting flattens the
 * middle of the brush in one pass; stronger settings flatten more of it.
 */
export function levelPull(f: number, strength: number): number {
  return Math.min(1, Math.max(0, f) * (1 + 3 * strength));
}

/**
 * A Level stroke: ground moves towards one target height, down if it is above,
 * up if it is below, and never past it, so levelling cannot dig a pit or a
 * lake. Like BrushStroke, each cell keeps its height from the start of the
 * stroke and only the strongest pull of any dab counts, so scrubbing back and
 * forth gives a clean flat with soft edges instead of creeping outwards.
 * A lake below the target is filled from its water level, as Raise does.
 */
export class LevelStroke {
  private readonly base: Float32Array;
  private readonly pull: Float32Array;
  /** With `drain` off: a cell of the flat to seed a lake at, when the flat holds water (else null). */
  basinSeed: number | null = null;

  constructor(
    private readonly heights: Float32Array,
    private readonly W: number,
    private readonly H: number,
    private readonly radius: number,
    private readonly strength: number,
    readonly target: number,
    water?: Uint8Array,
    lakeLevel?: ArrayLike<number>,
  ) {
    this.base = heights.slice();
    this.pull = new Float32Array(heights.length);
    if (water && lakeLevel) {
      for (let c = 0; c < heights.length; c++)
        if (water[c] === LAKE && lakeLevel[c] > this.base[c] && lakeLevel[c] <= target) this.base[c] = lakeLevel[c];
    }
  }

  get spacing(): number {
    return Math.max(0.25, this.radius * 0.1);
  }

  dab(cx: number, cy: number): Rect {
    const { W, H, heights, base, pull, target } = this;
    const r = Math.max(0.5, this.radius);
    const rect = clampRect(cx - r, cy - r, cx + r, cy + r, W, H);
    for (let y = rect.y0; y <= rect.y1; y++) {
      for (let x = rect.x0; x <= rect.x1; x++) {
        const p = levelPull(brushFalloff(Math.hypot(x - cx, y - cy) / r), this.strength);
        if (p <= 0) continue;
        const c = y * W + x;
        if (p > pull[c]) pull[c] = p;
        const b = base[c];
        heights[c] = pull[c] >= 1 ? target : b + (target - b) * pull[c];
      }
    }
    return rect;
  }

  /** The fully levelled cell nearest the centre of the flat. */
  private flatCentre(): number | null {
    const { W, pull } = this;
    let n = 0, sx = 0, sy = 0;
    for (let c = 0; c < pull.length; c++) {
      if (pull[c] < 1) continue;
      n++;
      sx += c % W;
      sy += Math.floor(c / W);
    }
    if (!n) return null;
    sx /= n;
    sy /= n;
    let best = -1, bd = Infinity;
    for (let c = 0; c < pull.length; c++) {
      if (pull[c] < 1) continue;
      const d = Math.hypot((c % W) - sx, Math.floor(c / W) - sy);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  /**
   * End the stroke. Ground levelled below the hills round it would hold
   * water: a basin that the re-derive turns into a lake. So if the flat has
   * no way down to lower ground (or the sea) that never climbs above the
   * target, the cheapest outlet is cut: a narrow channel through the lowest
   * part of the rim, falling steadily from the target to the ground beyond,
   * which the water then follows as a river. The flat itself is untouched.
   * Returns the cells cut, or null when the flat already drains.
   *
   * With `drain` off no channel is cut: a flat that would hold water is left to
   * become a lake, and `basinSeed` names a cell of it to seed the lake at (so even
   * a shallow basin, which the river model would otherwise breach, stays a lake).
   */
  finish(water: Uint8Array, filled: ArrayLike<number>, drain = true): Rect | null {
    this.basinSeed = null;
    const { W, H, heights, pull, target } = this;
    const N = W * H;
    const EPS = 1e-4;
    const cost = new Float32Array(N).fill(Infinity);
    const prev = new Int32Array(N).fill(-1);
    const heap = new MinHeap();
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let c = 0; c < N; c++) {
      if (pull[c] < 1) continue;
      cost[c] = 0;
      heap.push(c, 0);
      const x = c % W, y = (c - x) / W;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    if (x1 < 0) return null;
    // Look for an outlet within a generous window round the flat.
    const m = Math.ceil(this.radius * 3) + 60;
    const wx0 = Math.max(0, x0 - m), wx1 = Math.min(W - 1, x1 + m), wy0 = Math.max(0, y0 - m), wy1 = Math.min(H - 1, y1 + m);
    // Cells the edit did not touch that already drain below the target.
    const isExit = (c: number) => this.pull[c] === 0 && (water[c] === OCEAN || filled[c] < target - EPS);
    let exit = -1;
    while (heap.size) {
      const pc = heap.peekPriority();
      const c = heap.pop();
      if (pc > cost[c]) continue;
      if (isExit(c)) {
        exit = c;
        break;
      }
      const x = c % W, y = (c - x) / W;
      for (let k = 0; k < 8; k++) {
        const nx = x + DX8[k], ny = y + DY8[k];
        if (nx < wx0 || ny < wy0 || nx > wx1 || ny > wy1) continue;
        const n = ny * W + nx;
        // Cost: how much ground the channel would have to remove, plus a little per step.
        const nc = cost[c] + Math.max(0, heights[n] - target) + (k < 4 ? 1e-3 : 1.4e-3);
        if (nc < cost[n]) {
          cost[n] = nc;
          prev[n] = c;
          heap.push(n, nc);
        }
      }
    }
    if (exit < 0) {
      if (!drain) this.basinSeed = this.flatCentre();
      return null;
    }
    const path: number[] = [];
    for (let c = exit; c >= 0; c = prev[c]) path.push(c);
    path.reverse();
    // Already drains: nothing on the way out stands above the target.
    if (path.every((c) => heights[c] <= target + EPS)) return null;
    if (!drain) {
      this.basinSeed = this.flatCentre();
      return null;
    }
    // From the last flat cell, fall steadily to the outlet's level.
    let start = 0;
    for (let i = 0; i < path.length; i++) if (pull[path[i]] >= 1) start = i;
    const end = path[path.length - 1];
    const endLevel = water[end] === OCEAN ? Math.min(target, 0.002) : Math.min(heights[end], filled[end]);
    const span = path.length - 1 - start;
    let rect: Rect | null = null;
    for (let i = start + 1; i < path.length - 1; i++) {
      const c = path[i];
      const h = target + (endLevel - target) * ((i - start) / span);
      if (heights[c] > h) {
        heights[c] = h;
        const x = c % W, y = (c - x) / W;
        rect = unionRect(rect, { x0: x, y0: y, x1: x, y1: y });
      }
    }
    return rect;
  }
}

/**
 * Drain the lake that covers `cell`: its basin is filled up to the water
 * level (the spill point), so the ground is level there and water flows out.
 * Returns the cells changed, or null if `cell` is not in a lake.
 */
export function drainLake(heights: Float32Array, W: number, lakeId: Int32Array, filled: ArrayLike<number>, cell: number): { rect: Rect; cells: number[] } | null {
  const id = lakeId[cell];
  if (id < 0) return null;
  const cells: number[] = [];
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let c = 0; c < lakeId.length; c++) {
    if (lakeId[c] !== id) continue;
    cells.push(c);
    // A hair above the water level so the basin can't hold water any more.
    heights[c] = Math.max(heights[c], filled[c] + 1e-5);
    const x = c % W;
    const y = (c - x) / W;
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return { rect: { x0, y0, x1, y1 }, cells };
}

/**
 * Dig a lake basin along a click or a short drag: every cell within `radius`
 * of the path is lowered below the lowest point of the surrounding rim (a
 * bowl, deepest in the middle), so the basin is closed and holds water.
 * Returns a seed cell (the deepest point) that marks the lake as hand-drawn.
 */
/** Lowest rim height around a hand-dug lake (≈ 25 m above sea level). */
const LEVEE = 0.006;

export function digLake(heights: Float32Array, W: number, H: number, water: Uint8Array, path: Point[], radius: number): { rect: Rect; seed: number } | null {
  const r = Math.max(1.5, radius);
  const pts: Point[] = [];
  // Resample the path so the footprint has no gaps.
  for (let i = 0; i < path.length; i++) {
    const a = path[i];
    const b = path[Math.min(path.length - 1, i + 1)];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5));
    for (let k = 0; k < n; k++) pts.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  pts.push(path[path.length - 1]);
  let box: Rect | null = null;
  for (const [x, y] of pts) box = unionRect(box, clampRect(x - r - 1, y - r - 1, x + r + 1, y + r + 1, W, H));
  const rect = box!;
  const dist = new Map<number, number>();
  for (let y = rect.y0; y <= rect.y1; y++) {
    for (let x = rect.x0; x <= rect.x1; x++) {
      let d = Infinity;
      for (const p of pts) d = Math.min(d, Math.hypot(x - p[0], y - p[1]));
      if (d < r) dist.set(y * W + x, d / r);
    }
  }
  // Only on land, and not right at the shore: a basin open to the sea would just extend the sea.
  const nearSea = (c: number) => {
    const x = c % W;
    const y = (c - x) / W;
    for (let k = 0; k < 8; k++) {
      const nx = x + DX8[k];
      const ny = y + DY8[k];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || water[ny * W + nx] === OCEAN) return true;
    }
    return water[c] === OCEAN;
  };
  for (const c of [...dist.keys()]) if (nearSea(c)) dist.delete(c);
  if (dist.size === 0) return null;
  // Rim: the cells around the footprint. Low ones (near sea level) are built up
  // into a small levee so the basin is always closed.
  const ring: number[] = [];
  for (const c of dist.keys()) {
    const x = c % W;
    const y = (c - x) / W;
    for (let k = 0; k < 8; k++) {
      const nx = x + DX8[k];
      const ny = y + DY8[k];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (!dist.has(n)) ring.push(n);
    }
  }
  if (ring.length === 0) return null;
  let rim = Infinity;
  for (const n of ring) {
    if (heights[n] < LEVEE) heights[n] = LEVEE;
    rim = Math.min(rim, heights[n]);
  }
  const depth = 0.06;
  let seed = -1;
  for (const [c, d] of dist) {
    // Deepest in the middle; the floor stays above sea level and below the rim.
    const floor = Math.max(0.0015, Math.min(rim - 0.002, rim - depth * brushFalloff(d) - 0.002 * (1 - d)));
    if (heights[c] > floor) heights[c] = floor;
    if (seed < 0 || heights[c] < heights[seed]) seed = c;
  }
  for (const n of ring) {
    const x = n % W;
    const y = (n - x) / W;
    rect.x0 = Math.min(rect.x0, x);
    rect.y0 = Math.min(rect.y0, y);
    rect.x1 = Math.max(rect.x1, x);
    rect.y1 = Math.max(rect.y1, y);
  }
  return { rect, seed };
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
