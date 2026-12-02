import { createRng } from '../core/random';
import { fbm, makeNoise, ridged } from './noise';
import { rederiveWorld, type World } from './world';

/**
 * Sketch continent: an outline drawn by hand becomes land (or sea) inside it.
 *
 * 1. The outline is a polygon in cells (closed implicitly). Each cell near it
 *    gets a signed distance to the outline (+ inside), measured at a position
 *    warped by noise, plus a little fine noise: the coast wanders into bays and
 *    capes instead of following the drawn line (`roughness` 0 keeps it smooth).
 * 2. Inside, heights rise from low coastal plains; ridged noise (the same family
 *    as Generate) is weighted by distance from the coast, so ranges sit inland.
 *    Peaks scale with the shape's size: an islet gets hills, a continent real
 *    mountains. Spine lines drawn beforehand become the main range.
 * 3. Add: the new heights are blended with `max`, so land is never lowered;
 *    a shallow shelf rings the new coast. Cut: inside becomes sea floor (`min`).
 *
 * Deterministic for the same heights, outline, options and seed.
 */

export interface Sketch {
  /** Outline in cells. */
  points: [number, number][];
  mode: 'add' | 'cut';
  /** 0 (smooth, as drawn) … 1 (very ragged). */
  roughness: number;
  /** Main ranges drawn before the outline (polylines in cells). */
  spines: [number, number][][];
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type P = [number, number];

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function polygonArea(p: P[]): number {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]);
  return Math.abs(a / 2);
}

/** Drop points closer than `gap` to the previous kept one (freehand strokes are dense). */
function thin(p: P[], gap: number): P[] {
  const out: P[] = [];
  for (const q of p) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) >= gap) out.push(q);
  }
  return out;
}

/** Distance from (x, y) to the polyline (closed when `closed`). */
function distToLine(p: P[], x: number, y: number, closed: boolean): number {
  let d = Infinity;
  const n = p.length;
  for (let i = closed ? 0 : 1, j = closed ? n - 1 : 0; i < n; j = i++) {
    const [ax, ay] = p[j];
    const dx = p[i][0] - ax;
    const dy = p[i][1] - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
    const e = Math.hypot(x - ax - t * dx, y - ay - t * dy);
    if (e < d) d = e;
  }
  return d;
}

function insidePoly(p: P[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i];
    const [xj, yj] = p[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/**
 * Apply `sketch` to `heights` (W × H, sea < 0 ≤ land) in place. Returns the
 * rectangle of cells it may have changed, or null when the outline encloses
 * (almost) nothing.
 */
export function applySketch(heights: Float32Array, W: number, H: number, sketch: Sketch, seed: string): Rect | null {
  const raw = (sketch.points ?? []).filter((q) => Number.isFinite(q[0]) && Number.isFinite(q[1]));
  if (raw.length < 3) return null;
  const area = polygonArea(raw);
  if (area < 9) return null;
  const size = Math.sqrt(area);
  const poly = thin(raw, Math.max(0.5, size / 80));
  if (poly.length < 3) return null;
  const rough = Math.max(0, Math.min(1, sketch.roughness));

  const key = `${seed}/sketch/${sketch.mode}/${rough.toFixed(2)}/${poly.map(([x, y]) => `${Math.round(x)},${Math.round(y)}`).join(';')}`;
  const rng = createRng(key);
  const warpX = makeNoise(rng.fork('warp-x'));
  const warpY = makeNoise(rng.fork('warp-y'));
  const edgeN = makeNoise(rng.fork('edge'));
  const ridgeN = makeNoise(rng.fork('ridge'));
  const detailN = makeNoise(rng.fork('detail'));
  const spineN = makeNoise(rng.fork('spine'));

  // How far the coast may wander from the drawn line, in cells.
  const warpAmp = rough * Math.min(size * 0.14, 20);
  const edgeAmp = rough * Math.min(size * 0.06, 8);
  // Noise scales follow the shape: bays about a third of its size, capes and coves a tenth.
  const warpF = 1 / Math.max(8, size * 0.35);
  const edgeF = 1 / Math.max(3, size * 0.09);
  const shelf = 8;
  const margin = Math.ceil(warpAmp + edgeAmp + shelf + 2);
  let bx0 = Infinity;
  let by0 = Infinity;
  let bx1 = -Infinity;
  let by1 = -Infinity;
  for (const [x, y] of poly) {
    bx0 = Math.min(bx0, x);
    by0 = Math.min(by0, y);
    bx1 = Math.max(bx1, x);
    by1 = Math.max(by1, y);
  }
  const rect: Rect = {
    x0: Math.max(0, Math.floor(bx0 - margin)),
    y0: Math.max(0, Math.floor(by0 - margin)),
    x1: Math.min(W - 1, Math.ceil(bx1 + margin)),
    y1: Math.min(H - 1, Math.ceil(by1 + margin)),
  };
  if (rect.x0 > rect.x1 || rect.y0 > rect.y1) return null;

  const spines = (sketch.spines ?? []).map((s) => thin(s, 1)).filter((s) => s.length >= 2);
  // Mountain height grows with the shape: hills on an islet, high peaks on a continent.
  const peak = Math.max(0.3, Math.min(1, size / 110));
  const ns = 1 / Math.max(W, H); // noise space, like Generate's

  for (let y = rect.y0; y <= rect.y1; y++) {
    for (let x = rect.x0; x <= rect.x1; x++) {
      const nx = x * ns;
      const ny = y * ns;
      const wx = x + fbm(warpX, x * warpF, y * warpF, 3) * warpAmp;
      const wy = y + fbm(warpY, x * warpF, y * warpF, 3) * warpAmp;
      const sign = insidePoly(poly, wx, wy) ? 1 : -1;
      const d = sign * distToLine(poly, wx, wy, true) + fbm(edgeN, x * edgeF, y * edgeF, 3) * edgeAmp;
      const c = y * W + x;
      const old = heights[c];

      if (sketch.mode === 'cut') {
        if (d > 0) heights[c] = Math.min(old, -(0.04 + 0.4 * smooth(0, 10, d)));
        continue;
      }

      if (d <= 0) {
        // A shallow shelf around the new coast (never above sea level, never lowering).
        if (-d < shelf && old < 0) heights[c] = Math.max(old, -0.02 - 0.3 * smooth(0, shelf, -d));
        continue;
      }
      // Land: low coastal plains rising inland, ridged ranges away from the shore.
      const inland = smooth(1.5, Math.max(6, size * 0.22), d);
      const plain = 0.015 + 0.07 * smooth(0, 8, d) + (fbm(detailN, nx * 9, ny * 9, 4) + 1) * 0.03;
      const rid = ridged(ridgeN, nx * 5.5 + 3.3, ny * 5.5 - 1.7, 5);
      let h = plain + rid * rid * 0.75 * peak * inland;
      if (spines.length) {
        let ds = Infinity;
        for (const s of spines) ds = Math.min(ds, distToLine(s, x, y, false));
        const width = 3 + size * 0.06;
        const along = Math.exp(-(ds * ds) / (2 * width * width));
        const crest = (0.62 + 0.3 * fbm(spineN, nx * 12, ny * 12, 3)) * peak * smooth(0.5, 5, d);
        // The spine is the main range: other ridges are kept lower.
        h = Math.max(plain + (h - plain) * 0.55, plain + crest * along * (0.75 + 0.25 * rid));
      }
      heights[c] = Math.max(old, Math.min(0.97, Math.max(0.004, h)));
    }
  }
  return rect;
}

/**
 * A new world: `world` with the sketch applied and everything re-derived
 * (climate, rivers, lakes, biomes, realm borders). Towns whose land became
 * sea are dropped. `world` itself is not changed.
 */
export function sketchWorld(world: World, sketch: Sketch): World {
  const { width: W, height: H } = world.params;
  const heights = world.heights.slice();
  if (!applySketch(heights, W, H, sketch, world.params.seed)) return world;
  return rederiveWorld({ ...world, heights, political: { ...world.political, settlements: world.political.settlements.map((s) => ({ ...s })) } });
}
