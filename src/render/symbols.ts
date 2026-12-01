import { createRng, type Rng } from '../core/random';
import { B } from '../gen/biomes';
import { LAND } from '../gen/hydrology';
import type { World } from '../gen/world';
import { blur3 } from './terrain';

/**
 * Atlas symbology: hand-drawn mountains, hills and trees.
 *
 * Light comes from the north-west (like the hillshading), so every symbol has a
 * lit west face and a shaded east face. Mountains are drawn back to front, the
 * tallest ones are the biggest, high peaks wear snow, and trees are grouped in
 * rows (back to front) so a dense wood reads as overlapping crowns.
 */

export type TreeKind = 'conifer' | 'broadleaf' | 'jungle' | 'acacia';
export const TREE_KINDS: readonly TreeKind[] = ['conifer', 'broadleaf', 'jungle', 'acacia'];

/** The paths of one peak. Fill in the order listed; `ink` and `hatch` are stroked. */
export interface PeakPaths {
  /** Whole silhouette, in the lit colour. */
  body: Path2D;
  /** East face. */
  shade: Path2D;
  snowLit: Path2D | null;
  snowShade: Path2D | null;
  /** Outline and crease. */
  ink: Path2D;
  /** Short strokes on the shaded face (pen-and-ink look). */
  hatch: Path2D;
}

export interface Glyph {
  /** Base centre. */
  x: number;
  y: number;
  /** Half-width of the whole glyph, for culling. */
  r: number;
  /** Total height, for culling. */
  h: number;
  hill: boolean;
  /** Back peak first (twin peaks), main peak last. */
  parts: PeakPaths[];
}

export interface TreeLayer {
  /** Ground shadow under the trunks. */
  shadow: Path2D;
  /** Shaded crown (drawn first). */
  under: Path2D;
  /** Lit crown on top of it. */
  lit: Path2D;
  ink: Path2D;
  hatch: Path2D;
}

/** Trees of one horizontal strip; strips are drawn north to south. */
export interface TreeBand {
  y0: number;
  y1: number;
  layers: Partial<Record<TreeKind, TreeLayer>>;
}

export interface Symbols {
  /** Sorted back (north) to front (south) so nearer peaks overlap farther ones. */
  mountains: Glyph[];
  treeBands: TreeBand[];
  marsh: Path2D;
  stats: { mountains: number; hills: number; trees: number };
}

const CONIFER_BIOMES = new Set<number>([B.TAIGA]);
const FOREST = new Set<number>([B.TAIGA, B.TEMPERATE_FOREST, B.TEMPERATE_RAINFOREST, B.TROPICAL_FOREST, B.RAINFOREST]);

/** Mountain size follows height: used by the builder and by tests. */
export function mountainHalfWidth(h: number): number {
  return 1.9 + (Math.max(0.38, h) - 0.38) * 7;
}

export function buildSymbols(world: World): Symbols {
  const { width: W, height: H } = world.params;
  const { heights, hydro, biome } = world;
  const rng = createRng(`${world.params.seed}/symbols`);
  const mountains: Glyph[] = [];
  const marsh = new Path2D();
  const at = (x: number, y: number) => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 1 || yi < 1 || xi >= W - 1 || yi >= H - 1) return -1;
    return yi * W + xi;
  };

  // Trees and reeds must stand on solid ground: no water within a cell, so nothing hangs over the shore.
  const inland = (x: number, y: number): boolean => {
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.8, 0.8], [-0.8, 0.8]]) {
      const c = at(x + dx, y + dy);
      if (c < 0 || hydro.water[c] !== LAND) return false;
    }
    return true;
  };

  // Keep symbols off towns so names stay readable.
  const clear: { x: number; y: number; r: number }[] = world.political.settlements.map((s) => ({
    x: s.x,
    y: s.y,
    r: s.kind === 'capital' ? 2.8 : s.kind === 'town' ? 2.1 : 1.5,
  }));
  const bucket = 16;
  const cols = Math.ceil(W / bucket);
  const grid = new Map<number, typeof clear>();
  for (const c of clear) {
    const k = Math.floor(c.y / bucket) * cols + Math.floor(c.x / bucket);
    const l = grid.get(k);
    if (l) l.push(c);
    else grid.set(k, [c]);
  }
  const blocked = (x: number, y: number, extra = 0): boolean => {
    const bx = Math.floor(x / bucket);
    const by = Math.floor(y / bucket);
    for (let j = by - 1; j <= by + 1; j++) {
      for (let i = bx - 1; i <= bx + 1; i++) {
        const l = grid.get(j * cols + i);
        if (!l) continue;
        for (const c of l) if (Math.hypot(c.x - x, c.y - y) < c.r + extra) return true;
      }
    }
    return false;
  };

  // Mountains and hills on a jittered, staggered grid.
  const step = 4.2;
  let nMount = 0;
  let nHill = 0;
  for (let gy = 2; gy < H - 2; gy += step * 0.8) {
    for (let gx = 2; gx < W - 2; gx += step) {
      const x = gx + rng.range(-1.1, 1.1) + ((Math.round(gy / (step * 0.8)) % 2) * step) / 2;
      const y = gy + rng.range(-0.9, 0.9);
      const c = at(x, y);
      if (c < 0 || hydro.water[c] !== LAND) continue;
      const h = heights[c];
      if (h > 0.38) {
        const g = mountain(rng, x, y, h);
        if (blocked(x, y, g.r * 0.6)) continue;
        mountains.push(g);
        nMount++;
      } else if (h > 0.2 && rng.chance(0.42)) {
        if (blocked(x, y, 1)) continue;
        mountains.push(hillGlyph(rng, x, y, h));
        nHill++;
      }
    }
  }
  mountains.sort((a, b) => a.y - b.y);

  // Woods: denser in the middle, thin and small at the edge.
  const forest = new Float32Array(W * H);
  const savanna = new Float32Array(W * H);
  for (let c = 0; c < forest.length; c++) {
    if (hydro.water[c] !== LAND) continue;
    if (FOREST.has(biome[c])) forest[c] = 1;
    else if (biome[c] === B.SAVANNA) savanna[c] = 1;
  }
  const forestD = blur3(blur3(blur3(forest, W, H), W, H), W, H);
  const savannaD = blur3(blur3(savanna, W, H), W, H);

  const bandH = 1.7;
  const bands = new Map<number, TreeBand>();
  const layerOf = (y: number, kind: TreeKind): TreeLayer => {
    const bi = Math.floor(y / bandH);
    let band = bands.get(bi);
    if (!band) bands.set(bi, (band = { y0: bi * bandH, y1: (bi + 1) * bandH, layers: {} }));
    return (band.layers[kind] ??= { shadow: new Path2D(), under: new Path2D(), lit: new Path2D(), ink: new Path2D(), hatch: new Path2D() });
  };

  let nTrees = 0;
  const tStep = 1.9;
  for (let gy = 1; gy < H - 1; gy += tStep * 0.85) {
    for (let gx = 1; gx < W - 1; gx += tStep) {
      const x = gx + rng.range(-0.7, 0.7);
      const y = gy + rng.range(-0.6, 0.6);
      const c = at(x, y);
      if (c < 0 || hydro.water[c] !== LAND || heights[c] > 0.3 || !inland(x, y)) continue;
      const b = biome[c];
      const roll = rng.next();
      const roll2 = rng.next();
      const sizeJitter = rng.range(0.86, 1.18);
      if (FOREST.has(b)) {
        const d = forestD[c];
        if (d < 0.3) continue;
        // Edge of the wood: sparse; core: nearly full.
        const keep = Math.pow(Math.min(1, (d - 0.3) / 0.6), 1.3) * 0.92;
        if (roll > keep || hydro.riverId[c] >= 0 || blocked(x, y)) continue;
        const s = sizeJitter * (0.72 + 0.28 * Math.min(1, d));
        let kind: TreeKind;
        if (CONIFER_BIOMES.has(b)) kind = roll2 < 0.1 ? 'broadleaf' : 'conifer';
        else if (b === B.TEMPERATE_FOREST) kind = roll2 < 0.14 ? 'conifer' : 'broadleaf';
        else if (b === B.TEMPERATE_RAINFOREST) kind = roll2 < 0.45 ? 'conifer' : 'broadleaf';
        else kind = b === B.RAINFOREST || roll2 < 0.55 ? 'jungle' : 'broadleaf';
        drawTree(layerOf(y, kind), kind, x, y, s, rng);
        nTrees++;
      } else if (b === B.SAVANNA) {
        const d = savannaD[c];
        if (roll > 0.16 * Math.min(1, d * 1.4) || hydro.riverId[c] >= 0 || blocked(x, y)) continue;
        drawTree(layerOf(y, 'acacia'), 'acacia', x, y, sizeJitter, rng);
        nTrees++;
      } else if (b === B.WETLAND && roll < 0.5) {
        // Reed tuft: a short baseline with three strokes.
        marsh.moveTo(x - 0.55, y);
        marsh.lineTo(x + 0.55, y);
        marsh.moveTo(x - 0.28, y);
        marsh.lineTo(x - 0.42, y - 0.42);
        marsh.moveTo(x, y);
        marsh.lineTo(x, y - 0.56);
        marsh.moveTo(x + 0.28, y);
        marsh.lineTo(x + 0.42, y - 0.42);
      }
    }
  }
  const treeBands = [...bands.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  return { mountains, treeBands, marsh, stats: { mountains: nMount, hills: nHill, trees: nTrees } };
}

// ------------------------------------------------------------------ mountains

type Shape = 'sharp' | 'round' | 'hill';

function mountain(rng: Rng, x: number, y: number, h: number): Glyph {
  const w = mountainHalfWidth(h) * rng.range(0.94, 1.06);
  const ht = w * (1.0 + (h - 0.38) * 0.9 + rng.next() * 0.25);
  // How much of the peak wears snow: none on low mountains.
  const snow = h > 0.56 ? Math.min(0.55, 0.22 + (h - 0.56) * 0.9) : 0;
  const v = rng.next();
  const parts: PeakPaths[] = [];
  let main: Shape;
  if (v < 0.48) main = 'sharp';
  else if (v < 0.76) main = 'round';
  else main = rng.chance(0.5) ? 'sharp' : 'round';
  const twin = v >= 0.76 && w > 2.6;
  let reach = w;
  if (twin) {
    const side = rng.chance(0.5) ? -1 : 1;
    const w2 = w * rng.range(0.55, 0.7);
    const h2 = ht * rng.range(0.62, 0.78);
    parts.push(peak(rng, x + side * w * 0.78, y, w2, h2, rng.chance(0.5) ? 'sharp' : 'round', snow > 0 ? snow * 0.8 : 0));
    reach = w * 0.78 + w2;
  }
  parts.push(peak(rng, x, y, w, ht, main, snow));
  return { x, y, r: Math.max(w, reach), h: ht, hill: false, parts };
}

function hillGlyph(rng: Rng, x: number, y: number, h: number): Glyph {
  const w = (1.2 + (h - 0.2) * 4) * rng.range(0.9, 1.15);
  const ht = w * rng.range(0.42, 0.58);
  return { x, y, r: w, h: ht, hill: true, parts: [peak(rng, x, y, w, ht, 'hill', 0)] };
}

/**
 * One peak as a stack of paths. The profile is sampled top to bottom: xl/xr are
 * the left and right slopes, xc is the crease that splits the lit west face
 * from the shaded east face.
 */
function peak(rng: Rng, cx: number, by: number, w: number, h: number, shape: Shape, snow: number): PeakPaths {
  const N = shape === 'sharp' ? 8 : 14;
  const skew = shape === 'hill' ? rng.range(-0.1, 0.1) : rng.range(-0.2, 0.2);
  const ax = cx + skew * w;
  const left = cx - w;
  const right = cx + w;
  const creaseBase = ax + w * (shape === 'sharp' ? rng.range(0.05, 0.2) : rng.range(0.1, 0.28));
  const exponent = shape === 'sharp' ? 1 : shape === 'round' ? 0.62 : 0.5;
  const xl: number[] = [];
  const xr: number[] = [];
  const xc: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= N; i++) {
    // Samples crowd towards the apex, where the outline curves most.
    const t = shape === 'sharp' ? i / N : Math.pow(i / N, 1.5);
    const f = Math.pow(t, exponent);
    let jl = 0;
    let jr = 0;
    let jc = 0;
    if (i > 0 && i < N) {
      const j = shape === 'sharp' ? 0.075 : 0.02;
      jl = rng.range(-j, j) * w;
      jr = rng.range(-j, j) * w;
      jc = rng.range(-0.04, 0.04) * w;
    }
    xl.push(i === N ? left : ax - (ax - left) * f + jl);
    xr.push(i === N ? right : ax + (right - ax) * f + jr);
    xc.push(ax + (creaseBase - ax) * t + jc);
    ys.push(by - h * (1 - t));
  }
  // Keep the profile ordered even after jitter.
  for (let i = 1; i < N; i++) {
    xl[i] = Math.min(xl[i], xc[i] - 0.05 * w);
    xr[i] = Math.max(xr[i], xc[i] + 0.05 * w);
  }

  const body = new Path2D();
  body.moveTo(xl[N], ys[N]);
  for (let i = N - 1; i >= 0; i--) body.lineTo(xl[i], ys[i]);
  for (let i = 1; i <= N; i++) body.lineTo(xr[i], ys[i]);
  body.closePath();

  const shade = new Path2D();
  shade.moveTo(xc[0], ys[0]);
  for (let i = 1; i <= N; i++) shade.lineTo(xc[i], ys[i]);
  for (let i = N; i >= 0; i--) shade.lineTo(xr[i], ys[i]);
  shade.closePath();

  const ink = new Path2D();
  ink.moveTo(xl[N], ys[N]);
  for (let i = N - 1; i >= 0; i--) ink.lineTo(xl[i], ys[i]);
  for (let i = 1; i <= N; i++) ink.lineTo(xr[i], ys[i]);
  // Crease, broken into dashes so it reads as a ridge line, not a split.
  for (let i = 0; i < N - 1; i += 2) {
    ink.moveTo(xc[i], ys[i]);
    ink.lineTo(xc[i + 1], ys[i + 1]);
  }

  const hatch = new Path2D();
  const hatchFrom = shape === 'hill' ? 2 : Math.max(2, Math.round(snow * N) + 1);
  const hatchStep = shape === 'sharp' ? 1 : 2;
  for (let i = hatchFrom; i < N; i += hatchStep) {
    const run = (xr[i] - xc[i]) * 0.7;
    hatch.moveTo(xr[i] - run * 0.12, ys[i] + h * 0.02);
    hatch.lineTo(xc[i] + (xr[i] - xc[i]) * 0.3, ys[i] + h * 0.1);
  }

  // Snow cap: a ragged line across the peak, split along the crease.
  let snowLit: Path2D | null = null;
  let snowShade: Path2D | null = null;
  if (snow > 0) {
    const k = Math.min(N - 2, Math.max(2, Math.round(snow * N)));
    const zig = h * 0.05;
    const teeth = (path: Path2D, xa: number, xb: number, y: number) => {
      // From (xa,y) to (xb,y) with two hanging points.
      const dx = xb - xa;
      path.lineTo(xa + dx * 0.28, y + zig);
      path.lineTo(xa + dx * 0.5, y - zig * 0.35);
      path.lineTo(xa + dx * 0.74, y + zig * 0.9);
      path.lineTo(xb, y);
    };
    snowLit = new Path2D();
    snowLit.moveTo(xc[0], ys[0]);
    for (let i = 0; i <= k; i++) snowLit.lineTo(xl[i], ys[i]);
    // Back along the bottom edge, from the left slope to the crease.
    snowLit.lineTo(xl[k], ys[k]);
    teeth(snowLit, xl[k], xc[k], ys[k]);
    for (let i = k; i >= 0; i--) snowLit.lineTo(xc[i], ys[i]);
    snowLit.closePath();
    snowShade = new Path2D();
    snowShade.moveTo(xc[0], ys[0]);
    for (let i = 0; i <= k; i++) snowShade.lineTo(xc[i], ys[i]);
    teeth(snowShade, xc[k], xr[k], ys[k]);
    for (let i = k; i >= 0; i--) snowShade.lineTo(xr[i], ys[i]);
    snowShade.closePath();
  }
  return { body, shade, snowLit, snowShade, ink, hatch };
}

// ------------------------------------------------------------------ trees

const TAU = Math.PI * 2;

function drawTree(L: TreeLayer, kind: TreeKind, x: number, y: number, s: number, rng: Rng): void {
  // Ground shadow, cast to the south-east.
  L.shadow.moveTo(x + 0.2 * s + 0.55 * s, y + 0.06 * s);
  L.shadow.ellipse(x + 0.2 * s, y + 0.06 * s, 0.55 * s, 0.17 * s, 0, 0, TAU);
  switch (kind) {
    case 'conifer':
      return conifer(L, x, y, s, rng);
    case 'broadleaf':
      return broadleaf(L, x, y, s, rng);
    case 'jungle':
      return jungle(L, x, y, s, rng);
    case 'acacia':
      return acacia(L, x, y, s, rng);
  }
}

function conifer(L: TreeLayer, x: number, y: number, s: number, rng: Rng): void {
  const tiers = rng.chance(0.5) ? 3 : 2;
  const tall = rng.range(0.92, 1.12);
  const heightTotal = 1.7 * s * tall;
  const baseHalf = 0.5 * s;
  for (let i = 0; i < tiers; i++) {
    const t0 = i / tiers;
    const apexY = y - heightTotal + heightTotal * t0 * 0.78;
    const baseY = y - 0.12 * s - (heightTotal - 0.12 * s) * (1 - (i + 1) / tiers) * 0.78 - 0.02 * s;
    const half = baseHalf * (0.55 + 0.45 * ((i + 1) / tiers));
    L.under.moveTo(x, apexY);
    L.under.lineTo(x + half, baseY);
    L.under.lineTo(x - half, baseY);
    L.under.closePath();
    // Lit west half.
    L.lit.moveTo(x, apexY);
    L.lit.lineTo(x, baseY);
    L.lit.lineTo(x - half, baseY);
    L.lit.closePath();
    L.ink.moveTo(x - half, baseY);
    L.ink.lineTo(x, apexY);
    L.ink.lineTo(x + half, baseY);
    L.ink.lineTo(x - half, baseY);
    // Pen shading on the east face.
    L.hatch.moveTo(x + half * 0.35, baseY - (baseY - apexY) * 0.55);
    L.hatch.lineTo(x + half * 0.7, baseY - 0.02 * s);
  }
  L.ink.moveTo(x, y - 0.12 * s);
  L.ink.lineTo(x, y + 0.12 * s);
}

function crown(path: Path2D, x: number, cy: number, r: number, dx: number, dy: number, shrink: number): void {
  // A cloud-like crown: one big lobe and two smaller ones.
  const lobes: [number, number, number][] = [
    [0, 0, 1],
    [-0.68, 0.2, 0.68],
    [0.68, 0.2, 0.68],
  ];
  for (const [ox, oy, k] of lobes) {
    const rr = r * k * shrink;
    const px = x + ox * r + dx;
    const py = cy + oy * r + dy;
    path.moveTo(px + rr, py);
    path.arc(px, py, rr, 0, TAU);
  }
}

function broadleaf(L: TreeLayer, x: number, y: number, s: number, rng: Rng): void {
  const r = 0.5 * s * rng.range(0.92, 1.1);
  const cy = y - 0.75 * s;
  crown(L.under, x, cy, r, 0, 0, 1);
  crown(L.lit, x, cy, r, -0.1 * r, -0.12 * r, 0.8);
  // Outline: outer arcs of the three lobes plus the underside.
  L.ink.moveTo(x - 0.68 * r + 0.68 * r * Math.cos(Math.PI * 0.55), cy + 0.2 * r + 0.68 * r * Math.sin(Math.PI * 0.55));
  L.ink.arc(x - 0.68 * r, cy + 0.2 * r, 0.68 * r, Math.PI * 0.55, Math.PI * 1.5);
  L.ink.moveTo(x + r * Math.cos(Math.PI * 1.2), cy + r * Math.sin(Math.PI * 1.2));
  L.ink.arc(x, cy, r, Math.PI * 1.2, Math.PI * 1.8);
  L.ink.moveTo(x + 0.68 * r, cy + 0.2 * r - 0.68 * r);
  L.ink.arc(x + 0.68 * r, cy + 0.2 * r, 0.68 * r, Math.PI * 1.5, Math.PI * 2.45);
  L.ink.moveTo(x - 0.68 * r, cy + 0.2 * r + 0.68 * r * 0.83);
  L.ink.quadraticCurveTo(x, cy + r * 1.1, x + 0.68 * r, cy + 0.2 * r + 0.68 * r * 0.83);
  L.ink.moveTo(x, cy + r * 0.95);
  L.ink.lineTo(x, y + 0.1 * s);
  L.hatch.moveTo(x + 0.25 * r, cy + 0.45 * r);
  L.hatch.lineTo(x + 0.7 * r, cy + 0.15 * r);
  L.hatch.moveTo(x + 0.1 * r, cy + 0.75 * r);
  L.hatch.lineTo(x + 0.62 * r, cy + 0.5 * r);
}

function jungle(L: TreeLayer, x: number, y: number, s: number, rng: Rng): void {
  // A dense, heavy clump: four lobes, as if two or three trees ran together.
  const r = 0.62 * s * rng.range(0.92, 1.1);
  const cy = y - 0.8 * s;
  const lobes: [number, number, number][] = [
    [0, -0.1, 1],
    [-0.75, 0.25, 0.72],
    [0.75, 0.25, 0.72],
    [0.1, 0.5, 0.6],
  ];
  for (const [ox, oy, k] of lobes) {
    const rr = r * k;
    const px = x + ox * r;
    const py = cy + oy * r;
    L.under.moveTo(px + rr, py);
    L.under.arc(px, py, rr, 0, TAU);
    const lr = rr * 0.76;
    L.lit.moveTo(px - 0.12 * rr + lr, py - 0.14 * rr);
    L.lit.arc(px - 0.12 * rr, py - 0.14 * rr, lr, 0, TAU);
    // Outline only on the outside half of each lobe.
    const a0 = Math.atan2(oy, ox || 0.001);
    L.ink.moveTo(px + rr * Math.cos(a0 - 1.1), py + rr * Math.sin(a0 - 1.1));
    L.ink.arc(px, py, rr, a0 - 1.1, a0 + 1.1);
  }
  L.hatch.moveTo(x + 0.2 * r, cy + 0.2 * r);
  L.hatch.lineTo(x + 0.75 * r, cy - 0.05 * r);
  L.hatch.moveTo(x - 0.1 * r, cy + 0.6 * r);
  L.hatch.lineTo(x + 0.6 * r, cy + 0.4 * r);
}

function acacia(L: TreeLayer, x: number, y: number, s: number, rng: Rng): void {
  const rx = 0.74 * s * rng.range(0.9, 1.15);
  const ry = 0.27 * s;
  const cy = y - 0.8 * s;
  const lean = rng.range(-0.1, 0.1) * s;
  // Layered flat canopy: a main pad with a lower pad to each side.
  const pads: [number, number, number, number][] = [
    [0, 0, 1, 1],
    [-0.62, 0.3, 0.55, 0.75],
    [0.64, 0.26, 0.5, 0.7],
  ];
  for (const [ox, oy, kx, ky] of pads) {
    const px = x + lean + ox * rx;
    const py = cy + oy * ry;
    L.under.moveTo(px + rx * kx, py);
    L.under.ellipse(px, py, rx * kx, ry * ky, 0, 0, TAU);
    const lx = px - 0.08 * rx * kx;
    const ly = py - 0.22 * ry * ky;
    L.lit.moveTo(lx + rx * kx * 0.8, ly);
    L.lit.ellipse(lx, ly, rx * kx * 0.8, ry * ky * 0.6, 0, 0, TAU);
    L.ink.moveTo(px - rx * kx, py);
    L.ink.ellipse(px, py, rx * kx, ry * ky, 0, Math.PI * 0.9, Math.PI * 2.1);
  }
  // Slender trunk, forking up into the canopy.
  L.ink.moveTo(x, y + 0.05 * s);
  L.ink.quadraticCurveTo(x + lean * 0.4, y - 0.3 * s, x + lean, cy + ry * 0.9);
  L.hatch.moveTo(x + lean + 0.2 * rx, cy + 0.55 * ry);
  L.hatch.lineTo(x + lean + 0.75 * rx, cy + 0.25 * ry);
}
