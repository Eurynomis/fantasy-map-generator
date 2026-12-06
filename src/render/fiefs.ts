import { DX4, DY4 } from '../core/grid';
import { houseColor, shownDomain, type House } from '../gen/houses';
import type { World } from '../gen/world';
import { LAND } from '../gen/hydrology';
import type { RGB } from './color';
import { chaikin, marchingSquares, polylineToPath, type Point } from './contours';
import { drain, type Steps } from '../core/slices';
import { blur3 } from './terrain';
import type { Box, ScreenView } from './labels';
import { overlaps } from './labels';
import type { MapStyle } from './style';
import { fontFor } from './text';

/**
 * Fiefs on the map: thin dashed borders between the fiefs of one realm, and a name for each fief where there
 * is room. The lines are built from the cell edges between two fiefs, each shared edge once, so a border is one
 * continuous dashed line (not two lines laid over each other), then smoothed. Built with the realms' shapes
 * whenever the political layer changes; the picture of a frame is one stroke.
 */

export interface FiefShape {
  /** House id. */
  id: number;
  /** The land cell farthest from the fief's edge: where its name goes. */
  labelX: number;
  labelY: number;
  /** Distance (cells) from that cell to the nearest edge of the fief. */
  room: number;
  /** Land cells owned. */
  area: number;
}

/** One fief's coloured ground: a smooth outline (slightly offshore, clip with the coast) and the shade slot it takes. */
export interface FiefFill {
  /** House id. */
  id: number;
  kingdom: number;
  path: Path2D;
  /** Which of the realm's shades (see `fiefShade`). */
  slot: number;
  /** Bounding box in cells (inclusive). */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface FiefGeometry {
  lines: Path2D;
  shapes: FiefShape[];
  fills: FiefFill[];
}

/**
 * How each shade slot differs from the realm's colour: hue (degrees), saturation and lightness (added, 0–1). The slots
 * are far enough apart to stay apart (tested after the wash is laid over typical land colours), yet all read as the realm's own colour.
 */
export const SHADE_SLOTS: readonly { dh: number; ds: number; dl: number }[] = [
  { dh: 0, ds: 0, dl: 0 },
  { dh: -13, ds: -0.23, dl: -0.27 },
  { dh: 0, ds: 0.25, dl: -0.17 },
  { dh: -29, ds: 0.23, dl: 0.03 },
  { dh: -30, ds: -0.1, dl: 0.19 },
];

function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  const d = mx - mn;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): RGB {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r, g, b] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  const m = l - c / 2;
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

const DL_MIN = Math.min(...SHADE_SLOTS.map((d) => d.dl));
const DL_MAX = Math.max(...SHADE_SLOTS.map((d) => d.dl));

/**
 * The realm's colour in one of its fief shades. A colour already near white or black cannot get lighter or darker, so
 * the whole set of shades slides together until it fits (the shades stay apart; shade 0 then sits a little off the
 * realm's colour instead of two shades piling up at the limit).
 */
export function fiefShade(realm: RGB, slot: number): RGB {
  const d = SHADE_SLOTS[slot % SHADE_SLOTS.length];
  const [h, s, l] = rgbToHsl(realm);
  const top = 0.9;
  const bottom = 0.26;
  const shift = l + DL_MAX > top ? top - (l + DL_MAX) : l + DL_MIN < bottom ? bottom - (l + DL_MIN) : 0;
  return hslToRgb(h + d.dh, Math.max(0.12, Math.min(1, s + d.ds)), l + d.dl + shift);
}

export function rgbToHex([r, g, b]: RGB): string {
  const hex = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/**
 * Give every fief of a realm a shade slot so that fiefs that touch never share one: biggest first, each takes the
 * slot no neighbour has, preferring the one the realm uses least. (Realms have at most 12 fiefs; with six slots a
 * fief with six distinct neighbours would be a map of its own, but the fallback still picks the least-used slot.)
 */
export function assignShades(order: readonly { id: number; kingdom: number }[], neighbours: ReadonlyMap<number, ReadonlySet<number>>): Map<number, number> {
  const slot = new Map<number, number>();
  const used = new Map<number, number[]>();
  for (const h of order) {
    const counts = used.get(h.kingdom) ?? (used.set(h.kingdom, new Array(SHADE_SLOTS.length).fill(0)), used.get(h.kingdom)!);
    const blocked = new Set<number>();
    for (const n of neighbours.get(h.id) ?? []) if (slot.has(n)) blocked.add(slot.get(n)!);
    let best = -1;
    for (let s = 0; s < SHADE_SLOTS.length; s++) {
      if (blocked.has(s)) continue;
      if (best < 0 || counts[s] < counts[best]) best = s;
    }
    if (best < 0) {
      best = 0;
      for (let s = 1; s < SHADE_SLOTS.length; s++) if (counts[s] < counts[best]) best = s;
    }
    slot.set(h.id, best);
    counts[best]++;
  }
  return slot;
}

/** Open chains and closed loops of the borders between fiefs of the same realm, in cell coordinates (corners at half cells). */
export function fiefBorderChains(world: World): { points: Point[]; closed: boolean }[] {
  const fief = world.political.fiefTerritory;
  if (!fief) return [];
  const { width: W, height: H } = world.params;
  const territory = world.political.territory;
  const PW = W + 1;
  const adj = new Map<number, number[]>();
  const link = (a: number, b: number) => {
    let la = adj.get(a);
    if (!la) adj.set(a, (la = []));
    la.push(b);
    let lb = adj.get(b);
    if (!lb) adj.set(b, (lb = []));
    lb.push(a);
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = y * W + x;
      const f = fief[c];
      if (f < 0) continue;
      if (x + 1 < W) {
        const n = c + 1;
        if (fief[n] >= 0 && fief[n] !== f && territory[n] === territory[c]) link(y * PW + x + 1, (y + 1) * PW + x + 1);
      }
      if (y + 1 < H) {
        const n = c + W;
        if (fief[n] >= 0 && fief[n] !== f && territory[n] === territory[c]) link((y + 1) * PW + x, (y + 1) * PW + x + 1);
      }
    }
  }
  const used = new Set<number>();
  const ek = (a: number, b: number) => (a < b ? a * 4_000_000 + b : b * 4_000_000 + a);
  const pt = (v: number): Point => [(v % PW) - 0.5, Math.floor(v / PW) - 0.5];
  const out: { points: Point[]; closed: boolean }[] = [];
  const walk = (start: number, first: number): number[] => {
    const vs = [start];
    let prev = start;
    let cur = first;
    used.add(ek(start, first));
    for (;;) {
      vs.push(cur);
      const next = adj.get(cur)!;
      if (next.length !== 2 || cur === start) break;
      const nx = next[0] === prev ? next[1] : next[0];
      if (used.has(ek(cur, nx))) break;
      used.add(ek(cur, nx));
      prev = cur;
      cur = nx;
    }
    return vs;
  };
  // Chains start at ends and junctions; what is left over is closed loops.
  for (const [v, ns] of adj) {
    if (ns.length === 2) continue;
    for (const n of ns) if (!used.has(ek(v, n))) out.push({ points: walk(v, n).map(pt), closed: false });
  }
  for (const [v, ns] of adj) {
    for (const n of ns) {
      if (used.has(ek(v, n))) continue;
      const vs = walk(v, n);
      vs.pop();
      out.push({ points: vs.map(pt), closed: true });
    }
  }
  return out;
}

/** Soften a staircase of cell edges: two passes of 1-2-1 averaging (open ends stay put), then one corner-cutting round. */
function soften(points: Point[], closed: boolean): Point[] {
  let p = points;
  for (let pass = 0; pass < 2 && p.length > 2; pass++) {
    const n = p.length;
    p = p.map((q, i) => {
      if (!closed && (i === 0 || i === n - 1)) return q;
      const a = p[(i + n - 1) % n];
      const b = p[(i + 1) % n];
      return [(a[0] + 2 * q[0] + b[0]) / 4, (a[1] + 2 * q[1] + b[1]) / 4] as Point;
    });
  }
  return chaikin(p, closed, 1);
}

export function buildFiefs(world: World): FiefGeometry {
  return drain(buildFiefsSteps(world));
}

/** `buildFiefs` with a `yield` between its passes (and between fiefs), so a caller can spread it over several tasks. */
export function* buildFiefsSteps(world: World): Steps<FiefGeometry> {
  const fief = world.political.fiefTerritory;
  const houses = world.political.houses;
  if (!fief || !houses?.length) return { lines: new Path2D(), shapes: [], fills: [] };
  const { width: W, height: H } = world.params;
  const lines = new Path2D();
  for (const ch of fiefBorderChains(world)) {
    if (ch.points.length < 2) continue;
    polylineToPath(soften(ch.points, ch.closed), ch.closed, lines);
  }
  yield;

  // Label anchor per fief: one breadth-first pass for the distance of every cell to the edge of its own fief.
  const N = W * H;
  const dist = new Int32Array(N);
  const queue = new Int32Array(N);
  let qn = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = y * W + x;
      const f = fief[c];
      if (f < 0) continue;
      let edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
      for (let d = 0; d < 4 && !edge; d++) if (fief[c + DY4[d] * W + DX4[d]] !== f) edge = true;
      if (edge) {
        dist[c] = 1;
        queue[qn++] = c;
      }
    }
  }
  for (let qi = 0; qi < qn; qi++) {
    const c = queue[qi];
    const x = c % W;
    const y = (c - x) / W;
    for (let d = 0; d < 4; d++) {
      const nx = x + DX4[d];
      const ny = y + DY4[d];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (dist[n] !== 0 || fief[n] !== fief[c]) continue;
      dist[n] = dist[c] + 1;
      queue[qn++] = n;
    }
  }
  yield;
  const best = new Map<number, FiefShape>();
  for (let c = 0; c < N; c++) {
    const f = fief[c];
    if (f < 0) continue;
    let s = best.get(f);
    if (!s) best.set(f, (s = { id: f, labelX: c % W, labelY: Math.floor(c / W), room: 0, area: 0 }));
    s.area++;
    if (dist[c] > s.room) {
      s.room = dist[c];
      s.labelX = c % W;
      s.labelY = Math.floor(c / W);
    }
  }
  const shapes = [...best.values()];
  yield;
  const fills = yield* buildFillsSteps(world, shapes);
  return { lines, shapes, fills };
}

/** Each fief's smooth outline (blurred 0/1 indicator, contour at one half, like the realms') and its shade slot. */
function* buildFillsSteps(world: World, shapes: readonly FiefShape[]): Steps<FiefFill[]> {
  const fief = world.political.fiefTerritory!;
  const houses = world.political.houses!;
  const water = world.hydro.water;
  const { width: W, height: H } = world.params;
  const N = W * H;
  const box = new Map<number, [number, number, number, number]>();
  const neighbours = new Map<number, Set<number>>();
  const touch = (a: number, b: number) => {
    let s = neighbours.get(a);
    if (!s) neighbours.set(a, (s = new Set()));
    s.add(b);
  };
  for (let c = 0; c < N; c++) {
    const f = fief[c];
    if (f < 0) continue;
    const x = c % W;
    const y = (c - x) / W;
    const b = box.get(f);
    if (!b) box.set(f, [x, y, x, y]);
    else {
      if (x < b[0]) b[0] = x;
      if (y < b[1]) b[1] = y;
      if (x > b[2]) b[2] = x;
      if (y > b[3]) b[3] = y;
    }
    if (x + 1 < W && fief[c + 1] >= 0 && fief[c + 1] !== f) {
      touch(f, fief[c + 1]);
      touch(fief[c + 1], f);
    }
    if (y + 1 < H && fief[c + W] >= 0 && fief[c + W] !== f) {
      touch(f, fief[c + W]);
      touch(fief[c + W], f);
    }
  }
  yield;
  const byId = new Map(houses.map((h) => [h.id, h]));
  const order = [...shapes]
    .map((s) => ({ id: s.id, kingdom: byId.get(s.id)?.kingdom ?? -1, royal: !!byId.get(s.id)?.royal, area: s.area }))
    .sort((a, b) => Number(b.royal) - Number(a.royal) || b.area - a.area || a.id - b.id);
  const slots = assignShades(order, neighbours);
  const fills: FiefFill[] = [];
  for (const [id, [x0, y0, x1, y1]] of box) {
    const h = byId.get(id);
    if (!h) continue;
    const pad = 2;
    const bx = Math.max(0, x0 - pad);
    const by = Math.max(0, y0 - pad);
    const bw = Math.min(W - 1, x1 + pad) - bx + 1;
    const bh = Math.min(H - 1, y1 + pad) - by + 1;
    const ind = new Float32Array(bw * bh);
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const c = (y + by) * W + x + bx;
        let on = fief[c] === id;
        // Water next to the fief counts too: the outline runs a little offshore and the coast clips it, so no gap shows.
        if (!on && water[c] !== LAND) {
          const gx = x + bx;
          const gy = y + by;
          on = (gx > 0 && fief[c - 1] === id) || (gx < W - 1 && fief[c + 1] === id) || (gy > 0 && fief[c - W] === id) || (gy < H - 1 && fief[c + W] === id);
        }
        ind[y * bw + x] = on ? 1 : 0;
      }
    }
    const soft = blur3(ind, bw, bh);
    const path = new Path2D();
    for (const line of marchingSquares(soft, bw, bh, 0.5, 0)) {
      if (line.points.length < 3) continue;
      polylineToPath(
        chaikin(line.points.map(([px, py]) => [px + bx, py + by] as [number, number]), line.closed, 2),
        line.closed,
        path,
      );
    }
    fills.push({ id, kingdom: h.kingdom, path, slot: slots.get(id) ?? 0, x0, y0, x1, y1 });
    yield;
  }
  return fills;
}

/** Where a fief's name was drawn on screen, for clicking it. */
export interface PlacedFief {
  id: number;
  box: Box;
}

/**
 * Fief names, small and in the land-name hand, with a dot in the house's colour. Shown from a little zoom in, and only
 * where the name fits the fief; they keep clear of everything in `avoid` (realm names, towns and their names, region
 * names) and of each other.
 */
export function drawFiefLabels(ctx: CanvasRenderingContext2D, world: World, shapes: readonly FiefShape[], style: MapStyle, view: ScreenView, avoid: Box[]): PlacedFief[] {
  const placed: PlacedFief[] = [];
  const houses = world.political.houses;
  if (!houses || view.zoomRatio < 2.2) return placed;
  const byId = new Map(houses.map((h) => [h.id, h]));
  const taken = [...avoid];
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const palette = style.political.palette;
  for (const sh of [...shapes].sort((a, b) => b.area - a.area)) {
    const h: House | undefined = byId.get(sh.id);
    if (!h) continue;
    const k = world.political.kingdoms[h.kingdom];
    if (!k) continue;
    const seat = world.political.settlements.find((s) => s.id === h.seat);
    const text = shownDomain(k, h, seat);
    const sx = sh.labelX * view.scale + view.ox;
    const sy0 = sh.labelY * view.scale + view.oy;
    // As wide as the fief allows, never bigger than a town name, and not worth drawing below a legible size.
    const px = Math.min(sh.room * 0.5 * view.scale, 15 * view.ui);
    if (px < 9 * view.ui) continue;
    ctx.font = fontFor(`italic ${px}px ${style.labels.font}`, text);
    const textW = ctx.measureText(text).width;
    const dot = px * 0.55;
    const width = textW + dot + px * 0.3;
    if (width > sh.room * 2.4 * view.scale) continue;
    if (sx + width / 2 < 0 || sx - width / 2 > view.width || sy0 + px < 0 || sy0 - px > view.height) continue;
    let box: Box | null = null;
    let sy = sy0;
    for (const dy of [0, 1.2, -1.2, 2.4, -2.4]) {
      const y = sy0 + dy * px;
      const b = { x0: sx - width / 2, y0: y - px * 0.6, x1: sx + width / 2, y1: y + px * 0.6 };
      if (taken.some((o) => overlaps(o, b))) continue;
      if (view.bounds && (b.x0 < view.bounds.x0 || b.x1 > view.bounds.x1 || b.y0 < view.bounds.y0 || b.y1 > view.bounds.y1)) continue;
      box = b;
      sy = y;
      break;
    }
    if (!box) continue;
    ctx.fillStyle = palette[houseColor(k, h, palette.length)];
    ctx.strokeStyle = style.labels.halo;
    ctx.lineWidth = Math.max(1.5 * view.ui, px * 0.22);
    ctx.beginPath();
    ctx.arc(box.x0 + dot / 2, sy, dot / 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fill();
    ctx.lineWidth = Math.max(2 * view.ui, px * 0.2);
    ctx.strokeText(text, box.x0 + dot + px * 0.3, sy);
    ctx.fillStyle = style.labels.land;
    ctx.fillText(text, box.x0 + dot + px * 0.3, sy);
    taken.push(box);
    placed.push({ id: h.id, box });
  }
  ctx.restore();
  return placed;
}
