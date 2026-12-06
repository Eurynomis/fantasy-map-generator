import { createRng } from '../core/random';
import { fbm, makeNoise, ridged } from './noise';
import { LAND, OCEAN } from './hydrology';
import { createRng as rngFor } from '../core/random';
import { dissolveSeatlessRealms, suggestName } from '../edit/political-edit';
import { MAX_REALMS, MAX_SETTLEMENTS } from './limits';
import { applyClaims, computeTerritory, generatePolitical, settlementSuitability, type Kingdom, type Settlement } from './political';
import { rederiveWorld, settleHouses, type World } from './world';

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

/**
 * Signed distance (cells) to the outline over the rectangle `r`: + inside, −
 * outside. Inside by scanline (even-odd), distance by a two-pass chamfer
 * transform from the cells on the edge, so the cost follows the area only.
 */
function signedField(poly: P[], r: Rect): { f: Float32Array; w: number; h: number } {
  const w = r.x1 - r.x0 + 1;
  const h = r.y1 - r.y0 + 1;
  const inside = new Uint8Array(w * h);
  const xs: number[] = [];
  for (let j = 0; j < h; j++) {
    const y = r.y0 + j;
    xs.length = 0;
    for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) {
      const [xi, yi] = poly[i];
      const [xk, yk] = poly[k];
      if (yi > y !== yk > y) xs.push(((xk - xi) * (y - yi)) / (yk - yi) + xi);
    }
    xs.sort((a, b) => a - b);
    for (let n = 0; n + 1 < xs.length; n += 2) {
      const a = Math.max(0, Math.ceil(xs[n] - r.x0));
      const b = Math.min(w - 1, Math.floor(xs[n + 1] - r.x0));
      for (let i = a; i <= b; i++) inside[j * w + i] = 1;
    }
  }
  const BIG = 1e6;
  const d = new Float32Array(w * h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const c = j * w + i;
      const m = inside[c];
      const edge = (i > 0 && inside[c - 1] !== m) || (i < w - 1 && inside[c + 1] !== m) || (j > 0 && inside[c - w] !== m) || (j < h - 1 && inside[c + w] !== m);
      d[c] = edge ? 0.5 : BIG;
    }
  const D = Math.SQRT2;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const c = j * w + i;
      let v = d[c];
      if (i > 0) v = Math.min(v, d[c - 1] + 1);
      if (j > 0) {
        v = Math.min(v, d[c - w] + 1);
        if (i > 0) v = Math.min(v, d[c - w - 1] + D);
        if (i < w - 1) v = Math.min(v, d[c - w + 1] + D);
      }
      d[c] = v;
    }
  for (let j = h - 1; j >= 0; j--)
    for (let i = w - 1; i >= 0; i--) {
      const c = j * w + i;
      let v = d[c];
      if (i < w - 1) v = Math.min(v, d[c + 1] + 1);
      if (j < h - 1) {
        v = Math.min(v, d[c + w] + 1);
        if (i < w - 1) v = Math.min(v, d[c + w + 1] + D);
        if (i > 0) v = Math.min(v, d[c + w - 1] + D);
      }
      d[c] = v;
    }
  for (let c = 0; c < d.length; c++) if (!inside[c]) d[c] = -d[c];
  return { f: d, w, h };
}

/** Bilinear sample of the signed field at a cell position (far outside beyond the rectangle). */
function sampleField(sf: { f: Float32Array; w: number; h: number }, r: Rect, x: number, y: number): number {
  const fx = x - r.x0;
  const fy = y - r.y0;
  if (fx < 0 || fy < 0 || fx > sf.w - 1 || fy > sf.h - 1) return -1e3;
  const i = Math.min(sf.w - 2, Math.floor(fx));
  const j = Math.min(sf.h - 2, Math.floor(fy));
  if (i < 0 || j < 0) return sf.f[0];
  const tx = fx - i;
  const ty = fy - j;
  const c = j * sf.w + i;
  const a = sf.f[c] + (sf.f[c + 1] - sf.f[c]) * tx;
  const b = sf.f[c + sf.w] + (sf.f[c + sf.w + 1] - sf.f[c + sf.w]) * tx;
  return a + (b - a) * ty;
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
  // Distance field over the rectangle plus the warp's reach, so warped lookups stay inside it.
  const reach = Math.ceil(warpAmp) + 2;
  const fieldRect: Rect = { x0: rect.x0 - reach, y0: rect.y0 - reach, x1: rect.x1 + reach, y1: rect.y1 + reach };
  const field = signedField(poly, fieldRect);
  const spineBoxes = spines.map((sp) => ({
    x0: Math.min(...sp.map((q) => q[0])),
    y0: Math.min(...sp.map((q) => q[1])),
    x1: Math.max(...sp.map((q) => q[0])),
    y1: Math.max(...sp.map((q) => q[1])),
  }));
  // Mountain height grows with the shape: hills on an islet, high peaks on a continent.
  const peak = Math.max(0.3, Math.min(1, size / 110));
  const ns = 1 / Math.max(W, H); // noise space, like Generate's

  for (let y = rect.y0; y <= rect.y1; y++) {
    for (let x = rect.x0; x <= rect.x1; x++) {
      const nx = x * ns;
      const ny = y * ns;
      const wx = x + fbm(warpX, x * warpF, y * warpF, 3) * warpAmp;
      const wy = y + fbm(warpY, x * warpF, y * warpF, 3) * warpAmp;
      const d = sampleField(field, fieldRect, wx, wy) + fbm(edgeN, x * edgeF, y * edgeF, 3) * edgeAmp;
      const c = y * W + x;
      const old = heights[c];

      if (sketch.mode === 'cut') {
        // Only land is cut: open sea inside the outline is left as it is.
        if (d > 0 && old >= 0) heights[c] = -(0.04 + 0.4 * smooth(0, 10, d));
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
        const width = 3 + size * 0.06;
        // Beyond four widths a spine adds nothing: skip the exact distance there.
        let ds = Infinity;
        for (let k = 0; k < spines.length; k++) {
          const b = spineBoxes[k];
          if (x < b.x0 - 4 * width || x > b.x1 + 4 * width || y < b.y0 - 4 * width || y > b.y1 + 4 * width) continue;
          ds = Math.min(ds, distToLine(spines[k], x, y, false));
        }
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

/** Fewer new land cells than this (a sliver along an old coast, an islet) get no towns of their own. */
const MIN_NEW_LAND = 300;
/** A new islet (touching no old land) of at least this many cells (under MIN_NEW_LAND) gets one village, if it has room. */
const MIN_VILLAGE_LAND = 8;
/** A bump or strip added to an existing coast needs this many new cells for its own village. */
const MIN_COAST_VILLAGE_LAND = 30;
/** A village needs this many dry cells in the 3 × 3 round it (itself included): not a one-cell spit. */
const MIN_VILLAGE_DRY = 4;
/** New towns keep at least this far (cells) from existing ones. */
const TOWN_GAP = 5;

/**
 * A new world: `world` with the sketch applied and everything re-derived
 * (climate, rivers, lakes, biomes, realm borders). Existing towns and realms
 * stay as they are; towns whose land became sea are dropped (a realm whose
 * capital drowned keeps going without one). New land is settled by the normal
 * placement rules: a fresh political layer is generated for the new world and
 * only its towns on the new land are kept, with their realms when the new land
 * is big enough to hold one. `world` itself is not changed.
 */
export function sketchWorld(world: World, sketch: Sketch): World {
  const { width: W, height: H } = world.params;
  const heights = world.heights.slice();
  if (!applySketch(heights, W, H, sketch, world.params.seed)) return world;
  const wasLand = Uint8Array.from(world.hydro.water, (v) => (v === LAND ? 1 : 0));
  const keep = world.political;
  // Dissolving a realm below renumbers painted borders in place: they are copied so the old world (undo's "before") keeps its own.
  const next = rederiveWorld({
    ...world,
    heights,
    ...(world.claims ? { claims: world.claims.slice() } : {}),
    ...(world.fiefClaims ? { fiefClaims: world.fiefClaims.slice() } : {}),
    political: { settlements: keep.settlements.map((s) => ({ ...s })), kingdoms: keep.kingdoms.map((k) => ({ ...k })), territory: keep.territory, ...(keep.houses ? { houses: structuredClone(keep.houses) } : {}) },
  });
  // Re-deriving already crowned the biggest remaining town of a realm whose capital drowned (as Delete does);
  // a realm with no towns left has no seat and is dissolved.
  dissolveSeatlessRealms(next);
  const settlements: Settlement[] = next.political.settlements;
  const kingdoms: Kingdom[] = next.political.kingdoms;

  // New land: dry now, sea or lake before.
  const fresh = new Uint8Array(W * H);
  let freshN = 0;
  for (let c = 0; c < fresh.length; c++)
    if (next.hydro.water[c] === LAND && !wasLand[c]) {
      fresh[c] = 1;
      freshN++;
    }
  // An islet (new land touching no old land) is worth a village from 8 cells; a bump or strip added
  // to an existing coast needs 30, as before.
  let touchesOld = false;
  for (let c = 0; c < fresh.length && !touchesOld; c++) {
    if (!fresh[c]) continue;
    const x = c % W;
    const y = (c - x) / W;
    for (let dy = -1; dy <= 1 && !touchesOld; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < W && ny < H && wasLand[ny * W + nx]) {
          touchesOld = true;
          break;
        }
      }
  }
  const minVillage = touchesOld ? MIN_COAST_VILLAGE_LAND : MIN_VILLAGE_LAND;
  if (freshN >= minVillage && freshN < MIN_NEW_LAND) {
    // A small island or a strip of new coast: room for one village, on its best spot.
    const score = settlementSuitability(next, rngFor(`${world.params.seed}#sketch-village`));
    let best = -1;
    let bestScore = -Infinity;
    for (let c = 0; c < fresh.length; c++) {
      if (!fresh[c]) continue;
      const x = c % W;
      const y = (c - x) / W;
      if (settlements.some((t) => Math.hypot(t.x - x, t.y - y) < TOWN_GAP * 2)) continue;
      // Away from the water's edge on all sides, then the most suitable.
      let dry = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (next.hydro.water[c + dy * W + dx] === LAND) dry++;
      if (dry < MIN_VILLAGE_DRY) continue;
      const sc = (Number.isFinite(score[c]) ? score[c] : -5) + dry;
      if (sc > bestScore) {
        bestScore = sc;
        best = c;
      }
    }
    if (best >= 0 && settlements.length < MAX_SETTLEMENTS) {
      const x = best % W;
      const y = (best - x) / W;
      let port = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) if (next.hydro.water[(y + dy) * W + x + dx] === OCEAN) port = true;
      const id = settlements.reduce((m, t) => Math.max(m, t.id), -1) + 1;
      settlements.push({ id, name: suggestName(next, best), kind: 'village', x, y, kingdom: next.political.territory[best], port, population: 300 });
    }
  }
  if (freshN >= MIN_NEW_LAND) {
    // Settle the new land on its own: the normal placement rules on a copy of the world
    // where only the new land is dry, with realms in proportion to its share of all land.
    let landN = 0;
    let touches = false;
    const water = new Uint8Array(next.hydro.water);
    for (let c = 0; c < water.length; c++) {
      if (next.hydro.water[c] !== LAND) continue;
      landN++;
      if (!fresh[c]) water[c] = OCEAN;
      else if (!touches) {
        const x = c % W;
        for (const n of [x > 0 ? c - 1 : -1, x < W - 1 ? c + 1 : -1, c - W, c + W]) if (n >= 0 && n < fresh.length && !fresh[n] && next.hydro.water[n] === LAND) touches = true;
      }
    }
    // Measured against a full map's worth of land, so the first island drawn on an
    // empty sea gets its share of the realms, not all of them.
    const fullLand = W * H * (1 - next.params.waterRatio);
    const share = Math.round(next.params.kingdoms * (freshN / Math.max(1, landN, fullLand)));
    // A piece joined to existing land joins its realms unless it is big; a separate island gets one.
    const realms = share > 0 ? share : touches ? 0 : 1;
    const key = `${world.params.seed}#sketch/${sketch.mode}/${sketch.points.length}/${Math.round(sketch.points[0]?.[0] ?? 0)},${Math.round(sketch.points[0]?.[1] ?? 0)}`;
    const proposal = generatePolitical({
      ...next,
      hydro: { ...next.hydro, water },
      params: { ...next.params, seed: key, kingdoms: Math.max(1, realms) },
    });
    let nextId = settlements.reduce((m, s) => Math.max(m, s.id), -1) + 1;
    const used = settlements.map((s) => [s.x, s.y] as const);
    const colourUse = new Array(10).fill(0);
    for (const k of kingdoms) colourUse[k.color % 10]++;
    // Capitals first, so a new realm keeps its seat.
    const ordered = [...proposal.settlements].sort((a, b) => (a.kind === 'capital' ? 0 : 1) - (b.kind === 'capital' ? 0 : 1));
    for (const s of ordered) {
      if (settlements.length >= MAX_SETTLEMENTS) break;
      if (used.some(([x, y]) => Math.hypot(x - s.x, y - s.y) < TOWN_GAP)) continue;
      const id = nextId++;
      let kind = s.kind;
      const k = kind === 'capital' && realms > 0 && kingdoms.length < MAX_REALMS ? proposal.kingdoms.find((q) => q.capital === s.id) : undefined;
      if (k) {
        let colour = 0;
        for (let i = 1; i < 10; i++) if (colourUse[i] < colourUse[colour]) colour = i;
        colourUse[colour]++;
        kingdoms.push({ ...k, id: kingdoms.length, capital: id, color: colour });
      } else if (kind === 'capital') kind = 'town';
      // Ports are judged against the real coast (the copy had sea where old land is).
      let port = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) if (next.hydro.water[(s.y + dy) * W + s.x + dx] === OCEAN) port = true;
      settlements.push({ ...s, id, kind, port });
      used.push([s.x, s.y]);
    }
    next.political.territory = computeTerritory(next, kingdoms, settlements);
    // The borders the user painted lie over the new ones, as they do after every other edit.
    applyClaims(next.political.territory, next.claims, next.hydro.water, kingdoms, settlements, W);
    for (const s of settlements) s.kingdom = next.political.territory[s.y * W + s.x];
    // The new realms get their houses and every fief its land.
    Object.assign(next.political, settleHouses(next, next.political.territory, settlements, kingdoms, next.political.houses, next.fiefClaims));
  }
  return next;
}

/** Did a sketch change the map at all (land, sea or towns)? A sketch that didn't is not worth an undo step. */
export function sketchChanged(before: World, after: World): boolean {
  if (before === after) return false;
  const a = before.heights;
  const b = after.heights;
  if (a.length !== b.length) return true;
  for (let c = 0; c < a.length; c++) if (a[c] !== b[c]) return true;
  return before.political.settlements.length !== after.political.settlements.length;
}
