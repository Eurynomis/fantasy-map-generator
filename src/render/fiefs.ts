import { DX4, DY4 } from '../core/grid';
import { domainName, houseColor, type House } from '../gen/houses';
import type { World } from '../gen/world';
import { chaikin, polylineToPath, type Point } from './contours';
import type { Box, ScreenView } from './labels';
import { overlaps } from './labels';
import type { MapStyle } from './style';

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

export interface FiefGeometry {
  lines: Path2D;
  shapes: FiefShape[];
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
  const fief = world.political.fiefTerritory;
  const houses = world.political.houses;
  if (!fief || !houses?.length) return { lines: new Path2D(), shapes: [] };
  const { width: W, height: H } = world.params;
  const lines = new Path2D();
  for (const ch of fiefBorderChains(world)) {
    if (ch.points.length < 2) continue;
    polylineToPath(soften(ch.points, ch.closed), ch.closed, lines);
  }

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
  return { lines, shapes: [...best.values()] };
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
    const text = domainName(k, h, seat);
    const sx = sh.labelX * view.scale + view.ox;
    const sy0 = sh.labelY * view.scale + view.oy;
    // As wide as the fief allows, never bigger than a town name, and not worth drawing below a legible size.
    const px = Math.min(sh.room * 0.5 * view.scale, 15 * view.ui);
    if (px < 9 * view.ui) continue;
    ctx.font = `italic ${px}px ${style.labels.font}`;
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
