import { createRng, type Rng } from '../core/random';
import { B } from '../gen/biomes';
import { LAND } from '../gen/hydrology';
import { fbm, makeNoise } from '../gen/noise';
import type { World } from '../gen/world';
import { GLYPH_IDS, GLYPHS, MOUNTAIN_BASE, type GlyphKind } from './glyphs';
import { chaikin, marchingSquares, polygonArea } from './contours';
import { blur3 } from './terrain';

/**
 * Where each hand-drawn glyph stands on the map (pure data, no canvas).
 *
 * Settlements are not handled here: the renderer keeps every town and its
 * label clear at draw time, so moving a town never needs a rebuild.
 *
 * Mountains are placed in dense, overlapping rows; their size follows the
 * terrain height, every major summit gets its own peak so the highest point is
 * the biggest mountain, and the size fades towards the edge of a range until
 * the glyphs become simple hills.
 *
 * Woods, grass and reeds are placed three times, once per level of detail:
 * few big trees for the overview, many small ones up close, so the forest
 * always reads as a carpet of crowns without drawing tens of thousands of
 * sprites when zoomed out.
 */

export interface Instances {
  /** Anchor (base centre) in cells. Sorted by y: north first, so nearer glyphs cover farther ones. */
  x: Float32Array;
  y: Float32Array;
  /** Scale of the glyph's box. */
  s: Float32Array;
  /** Glyph id (see glyphs.ts). */
  g: Uint16Array;
  n: number;
  /** Largest scale used, for culling. */
  maxScale: number;
}

export interface Symbols {
  /** Glyphs for a level of detail, sorted back (north) to front (south). Built on first use. */
  lod(level: 0 | 1 | 2): Instances;
  stats: { mountains: number; hills: number; trees: number[]; grass: number[]; reeds: number[]; stipple: number[]; slope: number[] };
  /** Closed outlines of the woods (x, y pairs in cells), filled under the trees as one canopy. */
  forest: Float32Array[];
}

/** Woodland: the biomes drawn as forest. */
const FOREST_BIOMES = new Set<number>([B.TAIGA, B.TEMPERATE_FOREST, B.TEMPERATE_RAINFOREST, B.TROPICAL_FOREST, B.RAINFOREST]);

/**
 * Outlines of every wood: the forest cells, softened and traced at half
 * strength, smoothed, tiny specks dropped. The canopy is filled inside them so
 * a wood reads as one solid mass with a clear edge, whatever the zoom.
 */
export function forestOutline(world: World): Float32Array[] {
  const { width: W, height: H } = world.params;
  const m = new Float32Array(W * H);
  for (let c = 0; c < m.length; c++) if (world.hydro.water[c] === LAND && FOREST_BIOMES.has(world.biome[c])) m[c] = 1;
  const soft = blur3(m, W, H);
  const out: Float32Array[] = [];
  for (const line of marchingSquares(soft, W, H, 0.4, 0)) {
    if (!line.closed || line.points.length < 4) continue;
    const pts = chaikin(line.points, true, 2);
    // Specks of wood too small to hold a few trees are left to the trees themselves.
    if (Math.abs(polygonArea(pts)) < 15) continue;
    const f = new Float32Array(pts.length * 2);
    pts.forEach(([x, y], i) => {
      f[i * 2] = x;
      f[i * 2 + 1] = y;
    });
    out.push(f);
  }
  return out;
}

/** Device pixels per cell at which the next level of detail takes over. */
export const LOD_PX = [3.2, 9] as const;

export function lodFor(pxPerCell: number): 0 | 1 | 2 {
  return pxPerCell < LOD_PX[0] ? 0 : pxPerCell < LOD_PX[1] ? 1 : 2;
}

/** Height at which mountains start (below this: hills, then lowland). */
export const MOUNTAIN_LEVEL = 0.34;
const HILL_LEVEL = 0.2;
const SNOW_LEVEL = 0.62;

/** Mountain scale for a terrain height: the main peak's width grows from ~6 to ~25 cells. */
export function mountainScale(h: number): number {
  const t = Math.min(1, Math.max(0, (h - MOUNTAIN_LEVEL) / (1 - MOUNTAIN_LEVEL)));
  return (6 + 19 * Math.pow(t, 0.8)) / MOUNTAIN_BASE;
}

/** Typical height of a mountain glyph's main peak at scale 1, in cells. */
const PEAK_RISE = 4.6;
/**
 * Share of a mountain that must stay visible above the one in front of it:
 * rows overlap like scales, each hiding the lower half of the row behind.
 */
const ROW_REVEAL = 0.36;

/**
 * A mountain glyph rises far above its base, so the base is set a little below
 * the high ground it stands for: the drawing then covers the range itself
 * instead of the lowland to its north.
 */
const BASE_DROP = 1.6;

const FOREST = new Set<number>([B.TAIGA, B.TEMPERATE_FOREST, B.TEMPERATE_RAINFOREST, B.TROPICAL_FOREST, B.RAINFOREST]);
const GRASSY = new Map<number, number>([
  // biome → grass tufts per cell (at full detail)
  [B.GRASSLAND, 0.12],
  [B.STEPPE, 0.1],
  [B.SAVANNA, 0.1],
  [B.TUNDRA, 0.03],
  [B.TEMPERATE_FOREST, 0.0],
]);

/** Mountain shape mix: sharp and twin peaks common, cliffs and mesas rare. */
const MOUNTAIN_WEIGHTS = [1.2, 1.3, 1.1, 0.9, 0.8, 1.2, 1.0, 0.9, 0.35, 0.08, 0.9, 0.3];

const LODS = [
  // `relief`: mountains and hills are drawn a bit bigger in the overview so ranges read at a glance.
  { spacing: 2.3, size: 2.1, grass: 0, inland: 1.6, relief: 1.1 },
  { spacing: 1.45, size: 1.52, grass: 0.55, inland: 1.2, relief: 1 },
  { spacing: 0.92, size: 1.1, grass: 1, inland: 1.0, relief: 1 },
];

class Builder {
  x: number[] = [];
  y: number[] = [];
  s: number[] = [];
  g: number[] = [];
  push(x: number, y: number, s: number, g: number): void {
    this.x.push(x);
    this.y.push(y);
    this.s.push(s);
    this.g.push(g);
  }
  build(extra?: Builder, extraScale = 1): Instances {
    const xs = extra ? this.x.concat(extra.x) : this.x;
    const ys = extra ? this.y.concat(extra.y) : this.y;
    const ss = extra ? this.s.concat(extra.s.map((v) => v * extraScale)) : this.s;
    const gs = extra ? this.g.concat(extra.g) : this.g;
    const n = xs.length;
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => ys[a] - ys[b] || xs[a] - xs[b]);
    const out: Instances = { x: new Float32Array(n), y: new Float32Array(n), s: new Float32Array(n), g: new Uint16Array(n), n, maxScale: 0 };
    order.forEach((k, i) => {
      out.x[i] = xs[k];
      out.y[i] = ys[k];
      out.s[i] = ss[k];
      out.g[i] = gs[k];
      if (ss[k] > out.maxScale) out.maxScale = ss[k];
    });
    return out;
  }
}

/**
 * How much a cell's ground faces away from the light (north-west): > 0 on
 * slopes falling to the south-east, which the pen shades with short hatching.
 */
export function slopeShade(world: World, c: number): number {
  const W = world.params.width;
  const h = world.heights;
  const x = c % W;
  if (x < 1 || x >= W - 1 || c < W || c >= h.length - W) return 0;
  const dx = Math.max(0, h[c + 1]) - Math.max(0, h[c - 1]);
  const dy = Math.max(0, h[c + W]) - Math.max(0, h[c - W]);
  return -(dx + dy) / 2;
}

/**
 * Low-frequency patches (0…2.4, mean about 1), so grass tufts and pen dots
 * gather in clumps the way a pen would put them, instead of an even spread.
 */
export function grassClump(world: World): (x: number, y: number) => number {
  const noise = makeNoise(createRng(`${world.params.seed}/symbols/clumps`));
  return (x, y) => Math.max(0, Math.min(2.4, 1 + 1.9 * fbm(noise, x * 0.07, y * 0.07, 3)));
}

/** Pen dots per cell on open ground, by biome (sand and dry grass get the most). */
const STIPPLE = new Map<number, number>([
  [B.DESERT, 0.3],
  [B.SAVANNA, 0.1],
  [B.STEPPE, 0.1],
  [B.GRASSLAND, 0.045],
  [B.TUNDRA, 0.06],
  [B.ALPINE, 0.08],
  [B.WETLAND, 0.03],
]);

const pick = (rng: Rng, kind: GlyphKind) => {
  const ids = GLYPH_IDS[kind];
  return ids[Math.floor(rng.next() * ids.length)];
};

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function buildSymbols(world: World): Symbols {
  const { width: W, height: H } = world.params;
  const { heights, hydro, biome } = world;
  const at = (x: number, y: number) => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 1 || yi < 1 || xi >= W - 1 || yi >= H - 1) return -1;
    return yi * W + xi;
  };
  const landAt = (x: number, y: number) => {
    const c = at(x, y);
    return c >= 0 && hydro.water[c] === LAND;
  };
  /** No water within `r` cells (checked on a small ring). */
  const inland = (x: number, y: number, r: number) => {
    if (!landAt(x, y)) return false;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      if (!landAt(x + Math.cos(a) * r, y + Math.sin(a) * r)) return false;
    }
    return true;
  };

  // ------------------------------------------------------------ mountains & hills
  const rng = createRng(`${world.params.seed}/symbols`);
  const relief = new Builder();
  let nMountains = 0;
  let nHills = 0;
  const mountainGlyph = (h: number) => {
    let total = 0;
    for (const w of MOUNTAIN_WEIGHTS) total += w;
    let r = rng.next() * total;
    let v = 0;
    while (v < MOUNTAIN_WEIGHTS.length - 1 && r >= MOUNTAIN_WEIGHTS[v]) r -= MOUNTAIN_WEIGHTS[v++];
    return GLYPH_IDS[h > SNOW_LEVEL ? 'mountainSnow' : 'mountain'][v];
  };

  // Summits: local maxima of the high ground, so the highest point always gets a peak.
  const summits: { x: number; y: number; h: number }[] = [];
  const R = 6;
  // Separable running maximum over a (2R+1)² window.
  const rowMax = new Float32Array(W * H);
  const winMax = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let m = -Infinity;
      for (let i = Math.max(0, x - R); i <= Math.min(W - 1, x + R); i++) m = Math.max(m, heights[y * W + i]);
      rowMax[y * W + x] = m;
    }
  }
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) {
      let m = -Infinity;
      for (let j = Math.max(0, y - R); j <= Math.min(H - 1, y + R); j++) m = Math.max(m, rowMax[j * W + x]);
      winMax[y * W + x] = m;
    }
  }
  for (let y = R; y < H - R; y++) {
    for (let x = R; x < W - R; x++) {
      const c = y * W + x;
      const h = heights[c];
      if (h >= 0.5 && h >= winMax[c] && hydro.water[c] === LAND) summits.push({ x, y, h });
    }
  }
  summits.sort((a, b) => b.h - a.h);
  // Big peaks need room: drop a summit that would stand on a higher one's flank.
  for (let i = 0; i < summits.length; i++) {
    const p = summits[i];
    const s = mountainScale(p.h);
    if (summits.slice(0, i).some((q) => Math.abs(q.x - p.x) < 1.3 * mountainScale(q.h) + 0.6 * s && Math.abs(q.y - p.y) < 1.2 * mountainScale(q.h))) summits.splice(i--, 1);
  }
  summits.length = Math.min(summits.length, 60);
  const highest = summits.length ? summits[0].h : 1;
  for (const p of summits) {
    // The highest summit gets a little extra so it clearly stands out.
    const s = mountainScale(p.h) * (p.h === highest ? 1.12 : 1.02);
    // Tall glyphs only: sharp, twin, crag, spire.
    const v = [0, 5, 7, 10, 1, 6][Math.floor(rng.next() * 6)];
    relief.push(p.x, p.y + BASE_DROP * s, s, GLYPH_IDS[p.h > SNOW_LEVEL ? 'mountainSnow' : 'mountain'][v]);
    nMountains++;
  }
  /** A summit's peak must not be hidden: keep other mountains off its flanks and out of its way in front. */
  const nearSummit = (x: number, y: number) => {
    for (const p of summits) {
      const d = mountainScale(p.h);
      if (Math.abs(p.x - x) < d * 1.1 && y - p.y > -d * 0.9 && y - p.y < d * 0.5) return true;
    }
    return false;
  };

  // High ground too small to be a range (a knoll on the plains) is drawn as big hills instead
  // of a lone mountain; everything else gets a skirt of foothills stepping down from it.
  const range = new Float32Array(W * H);
  {
    const high = new Uint8Array(W * H);
    for (let c = 0; c < W * H; c++) if (hydro.water[c] === LAND && heights[c] > MOUNTAIN_LEVEL) high[c] = 1;
    const seen = new Uint8Array(W * H);
    const minSize = Math.max(10, Math.round((W * H) / 9000));
    for (let c0 = 0; c0 < W * H; c0++) {
      if (!high[c0] || seen[c0]) continue;
      const comp = [c0];
      seen[c0] = 1;
      for (let i = 0; i < comp.length; i++) {
        const c = comp[i];
        const x = c % W;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const n = c + dy * W + dx;
            if (n < 0 || n >= W * H || x + dx < 0 || x + dx >= W || seen[n] || !high[n]) continue;
            seen[n] = 1;
            comp.push(n);
          }
      }
      if (comp.length >= minSize) for (const c of comp) range[c] = 1;
    }
  }
  // Distance (cells) from each cell to the nearest range cell.
  const notRange = new Float32Array(W * H);
  for (let c = 0; c < W * H; c++) notRange[c] = range[c] ? 0 : 1;
  const toRange = forestDistance(notRange, W, H);
  const FOOT = 7;

  // Local relief: how far the ground stands above its surroundings (a ~25-cell
  // neighbourhood). A bump raised on the plains is drawn as hills even below the
  // hill level; gently rolling ground stays plain.
  const relief0 = new Float32Array(W * H);
  {
    const land = new Float32Array(W * H);
    for (let c = 0; c < land.length; c++) land[c] = Math.max(0, heights[c]);
    // Two separable box blurs of radius 12: wider than a brush stroke, so a whole raised patch stands out.
    const soft = boxBlur(boxBlur(land, W, H, 12), W, H, 12);
    for (let c = 0; c < soft.length; c++) relief0[c] = land[c] - soft[c];
  }
  const RELIEF = 0.06;

  // Base line (in cells) of the frontmost mountain placed so far in each column,
  // so that every new row only covers the lower part of the one behind it.
  const front = new Float32Array(W + 1).fill(-1e9);
  /** Summit peaks were placed first; a mountain in front of one must leave its upper part showing. */
  const hidesSummit = (x: number, by: number, s: number) => {
    for (const p of summits) {
      const ps = mountainScale(p.h);
      const pby = p.y + BASE_DROP * ps;
      if (Math.abs(p.x - x) < 0.8 * s + 1.2 * ps && by > pby && by - pby < ROW_REVEAL * PEAK_RISE * Math.max(s, ps * 0.8)) return true;
    }
    return false;
  };
  const rowStep = 1.1;
  for (let gy = 1.5, row = 0; gy < H - 1; gy += rowStep, row++) {
    let x = 1 + rng.next() * 2.5 + (row % 2) * 1.2;
    while (x < W - 1) {
      const y = gy + rng.range(-0.3, 0.3);
      const c = at(x, y);
      if (c < 0 || hydro.water[c] !== LAND) {
        x += 1;
        continue;
      }
      const h = heights[c];
      const md = range[c] ? 0 : toRange[c];
      if (h > MOUNTAIN_LEVEL && range[c]) {
        const s = mountainScale(h) * rng.range(0.9, 1.05);
        const by = y + BASE_DROP * s;
        // Is enough of the mountain behind still showing?
        let behind = -1e9;
        for (let i = Math.max(0, Math.floor(x - 0.8 * s)); i <= Math.min(W, Math.ceil(x + 0.8 * s)); i++) behind = Math.max(behind, front[i]);
        if (by - behind < ROW_REVEAL * PEAK_RISE * s || hidesSummit(x, by, s)) {
          x += 1 + rng.next();
          continue;
        }
        if (!nearSummit(x, y)) {
          const px = x + rng.range(-0.25, 0.25) * s;
          relief.push(px, by, s, mountainGlyph(h));
          nMountains++;
          for (let i = Math.max(0, Math.floor(px - 1.4 * s)); i <= Math.min(W, Math.ceil(px + 1.4 * s)); i++) front[i] = Math.max(front[i], by);
        }
        // Neighbouring peaks overlap by about half their width: a solid range, not a scatter.
        x += Math.max(1.6, 0.5 * MOUNTAIN_BASE * s) * rng.range(0.8, 1.2);
      } else if ((h > MOUNTAIN_LEVEL || md <= FOOT) && h > 0.05) {
        // Foothills: rows of hills stepping down from the range, smaller the further out;
        // knolls too small to be a range get the biggest ones.
        const t = h > MOUNTAIN_LEVEL ? 1 : 1 - (md - 1) / FOOT;
        const s = (0.55 + 0.75 * t) * rng.range(0.9, 1.1);
        if (row % 2 === 0 && rng.chance(0.55 + 0.4 * t) && inland(x, y, 1) && !nearSummit(x, y)) {
          relief.push(x, y, s, pick(rng, 'hill'));
          nHills++;
        }
        x += 4.2 * s * 0.7 * rng.range(0.85, 1.2);
      } else if (h > HILL_LEVEL || (h > 0.03 && relief0[c] > RELIEF)) {
        // Uplands away from any range: sparse arcs. Ground that stands out from its
        // surroundings (often a rise raised by hand on the plains) gets them closer together.
        const t = Math.max(0, Math.min(1, (h - HILL_LEVEL) / (MOUNTAIN_LEVEL - HILL_LEVEL)));
        const r = Math.max(0, Math.min(1, (relief0[c] - RELIEF) / 0.08));
        const rows = r > 0 ? 2 : 4;
        if (row % rows === 0 && rng.chance(0.25 + 0.45 * t + 0.4 * r) && inland(x, y, 1)) {
          relief.push(x, y, Math.max(0.7 + 0.55 * t, r > 0 ? 1 + 0.35 * r : 0), pick(rng, 'hill'));
          nHills++;
        }
        x += (3.6 - 1.2 * Math.max(t, r)) * rng.range(0.8, 1.3);
      } else {
        x += 1.5;
      }
    }
  }

  // A mountain with no other peak near it reads as a stray: turn it into a big hill.
  {
    const ids: number[] = [];
    for (let i = 0; i < relief.g.length; i++) if (GLYPHS[relief.g[i]].big) ids.push(i);
    for (const i of ids) {
      const w = relief.s[i] * MOUNTAIN_BASE;
      const lone = !ids.some((j) => j !== i && Math.abs(relief.x[j] - relief.x[i]) < 1.3 * w && Math.hypot(relief.x[j] - relief.x[i], relief.y[j] - relief.y[i]) < 1.3 * w);
      if (!lone) continue;
      relief.y[i] -= BASE_DROP * relief.s[i];
      relief.s[i] = 1.35;
      relief.g[i] = pick(rng, 'hill');
      nMountains--;
      nHills++;
    }
  }

  // ------------------------------------------------------------ vegetation
  const forest = new Float32Array(W * H);
  for (let c = 0; c < forest.length; c++) if (hydro.water[c] === LAND && FOREST.has(biome[c])) forest[c] = 1;
  let forestD: Float32Array = forest;
  for (let k = 0; k < 5; k++) forestD = blur3(forestD, W, H);
  // Distance (in cells) from each forest cell to the nearest open ground or water:
  // the wood is a closed canopy inside and thins out over its outer couple of cells.
  const fdist = forestDistance(forest, W, H);
  // …and from open ground to the nearest wood: single trees stand only just outside it.
  const open = new Float32Array(W * H);
  for (let c = 0; c < open.length; c++) open[c] = forest[c] ? 0 : 1;
  const toWood = forestDistance(open, W, H);
  /** Forest kind for a stray tree outside the wood: the nearest forest biome. */
  const nearForestBiome = (x: number, y: number): number => {
    for (const r of [2, 4, 6]) {
      for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r], [r, -r], [-r, r]]) {
        const c = at(x + dx, y + dy);
        if (c >= 0 && FOREST.has(biome[c])) return biome[c];
      }
    }
    return B.TEMPERATE_FOREST;
  };
  const treeKind = (b: number, roll: number): GlyphKind => {
    if (b === B.TAIGA) return roll < 0.08 ? 'broadleaf' : 'conifer';
    if (b === B.TEMPERATE_FOREST) return roll < 0.12 ? 'conifer' : 'broadleaf';
    if (b === B.TEMPERATE_RAINFOREST) return roll < 0.55 ? 'conifer' : 'broadleaf';
    if (b === B.RAINFOREST) return roll < 0.85 ? 'jungle' : 'broadleaf';
    return roll < 0.5 ? 'jungle' : 'broadleaf';
  };

  const trees: number[] = [0, 0, 0];
  const grassN: number[] = [0, 0, 0];
  const reedsN: number[] = [0, 0, 0];
  const stippleN: number[] = [0, 0, 0];
  const slopeN: number[] = [0, 0, 0];
  const clump = grassClump(world);
  const placeLod = (li: number): Instances => {
    const L = LODS[li];
    const r = createRng(`${world.params.seed}/symbols/lod${li}`);
    const veg = new Builder();
    let nT = 0;
    let nG = 0;
    let nR = 0;
    let nS = 0;
    let nH = 0;
    const marks = li > 0;
    const area = L.spacing * L.spacing * 0.866;
    for (let gy = 0.5, row = 0; gy < H - 0.5; gy += L.spacing * 0.866, row++) {
      for (let gx = 0.5 + (row % 2) * L.spacing * 0.5; gx < W - 0.5; gx += L.spacing) {
        const x = gx + r.range(-0.26, 0.26) * L.spacing;
        const y = gy + r.range(-0.24, 0.24) * L.spacing;
        const roll = r.next();
        const roll2 = r.next();
        const roll3 = r.next();
        const jitter = r.range(0.86, 1.16);
        const c = at(x, y);
        if (c < 0 || hydro.water[c] !== LAND) continue;
        // Short hatching on the shaded side of hills and slopes below the mountains.
        if (marks && heights[c] > 0.06 && heights[c] < MOUNTAIN_LEVEL && hydro.riverId[c] < 0 && !FOREST.has(biome[c])) {
          const sh = slopeShade(world, c);
          if (sh > 0.004 && roll3 < Math.min(0.9, (sh - 0.004) * 60 * area) && inland(x, y, 0.8)) {
            veg.push(x, y, L.size * jitter * 0.95, pick(r, 'slope'));
            nH++;
            continue;
          }
        }
        if (heights[c] > 0.3) continue;
        const b = biome[c];
        if (FOREST.has(b)) {
          // A closed canopy inside; thinner and smaller trees towards the edge.
          const d = sampleDist(fdist, W, x, y);
          const edge = smooth(0.9, 2.6, d);
          if (roll > 0.62 + 0.38 * edge) continue;
          // The crown rises above the anchor: keep it off the shore to the north too.
          if (hydro.riverId[c] >= 0 || !inland(x, y, L.inland * 0.7) || !landAt(x, y - 1.5 * L.size)) continue;
          veg.push(x, y, L.size * jitter * (0.74 + 0.26 * edge), pick(r, treeKind(b, roll2)));
          nT++;
        } else if (b === B.WETLAND) {
          if (roll < Math.min(1, 0.22 * area) && inland(x, y, 0.8)) {
            veg.push(x, y, L.size * jitter * 0.9, pick(r, 'reed'));
            nR++;
          }
        } else {
          // A few stray trees scattered just beyond the edge of a wood.
          const d = forestD[c];
          const tw = toWood[c];
          if (d > 0.04 && tw < 2.4 && b !== B.DESERT && b !== B.GLACIER && roll < Math.min(1, 0.55 * d * area) && hydro.riverId[c] < 0 && inland(x, y, L.inland * 0.7) && landAt(x, y - 1.5 * L.size)) {
            veg.push(x, y, L.size * jitter * 0.72, pick(r, treeKind(nearForestBiome(x, y), roll2)));
            nT++;
            continue;
          }
          if (b === B.SAVANNA && roll < Math.min(1, 0.045 * area) && hydro.riverId[c] < 0 && inland(x, y, L.inland * 0.7)) {
            veg.push(x, y, L.size * jitter, pick(r, 'acacia'));
            nT++;
            continue;
          }
          const g = GRASSY.get(b) ?? (b === B.DESERT || b === B.GLACIER || b === B.ALPINE ? 0 : 0.03);
          const k = clump(x, y);
          // Grass tufts dot the open plains in clumps (only when they are big enough to see).
          if (L.grass > 0 && roll2 < Math.min(1, g * L.grass * area * k * k * 0.6) && inland(x, y, 0.8)) {
            veg.push(x, y, L.size * jitter * 1.15, pick(r, 'grass'));
            nG++;
            continue;
          }
          const st = STIPPLE.get(b) ?? 0;
          if (marks && st > 0 && roll3 < Math.min(0.9, st * area * (0.4 + 0.6 * k)) && hydro.riverId[c] < 0 && inland(x, y, 0.8)) {
            veg.push(x, y, L.size * jitter, pick(r, 'stipple'));
            nS++;
          }
        }
      }
    }
    trees[li] = nT;
    grassN[li] = nG;
    reedsN[li] = nR;
    stippleN[li] = nS;
    slopeN[li] = nH;
    return veg.build(li === 0 ? overviewRelief() : relief, L.relief);
  };

  // The overview keeps the mountains and the bigger foothills only: a full skirt of
  // small hills at that size reads as dark fuzz around every range.
  let overview: Builder | null = null;
  const overviewRelief = (): Builder => {
    if (overview) return overview;
    overview = new Builder();
    for (let i = 0; i < relief.g.length; i++) {
      if (GLYPHS[relief.g[i]].kind === 'hill' && relief.s[i] < 1) continue;
      overview.push(relief.x[i], relief.y[i], relief.s[i], relief.g[i]);
    }
    return overview;
  };

  const cache: (Instances | undefined)[] = [];
  return {
    lod: (level) => (cache[level] ??= placeLod(level)),
    stats: { mountains: nMountains, hills: nHills, trees, grass: grassN, reeds: reedsN, stipple: stippleN, slope: slopeN },
    forest: forestOutline(world),
  };
}

/** Separable box blur of radius `r` (clamped at the edges), O(N) whatever the radius. */
function boxBlur(src: Float32Array, W: number, H: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < H; y++) {
    let sum = 0;
    const row = y * W;
    for (let x = -r; x <= r; x++) sum += src[row + Math.min(W - 1, Math.max(0, x))];
    for (let x = 0; x < W; x++) {
      tmp[row + x] = sum / (2 * r + 1);
      sum += src[row + Math.min(W - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < W; x++) {
    let sum = 0;
    for (let y = -r; y <= r; y++) sum += tmp[Math.min(H - 1, Math.max(0, y)) * W + x];
    for (let y = 0; y < H; y++) {
      out[y * W + x] = sum / (2 * r + 1);
      sum += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x];
    }
  }
  return out;
}

/** Chamfer distance from every cell of `mask` (value 1) to the nearest cell outside it. */
function forestDistance(mask: Float32Array, W: number, H: number): Float32Array {
  const D = 1.4142;
  const d = new Float32Array(W * H);
  for (let c = 0; c < d.length; c++) d[c] = mask[c] ? 1e6 : 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = y * W + x;
      if (!d[c]) continue;
      let v = d[c];
      if (x > 0) v = Math.min(v, d[c - 1] + 1);
      if (y > 0) {
        v = Math.min(v, d[c - W] + 1);
        if (x > 0) v = Math.min(v, d[c - W - 1] + D);
        if (x < W - 1) v = Math.min(v, d[c - W + 1] + D);
      } else v = Math.min(v, 1);
      if (x === 0 || x === W - 1) v = Math.min(v, 1);
      d[c] = v;
    }
  for (let y = H - 1; y >= 0; y--)
    for (let x = W - 1; x >= 0; x--) {
      const c = y * W + x;
      if (!d[c]) continue;
      let v = d[c];
      if (x < W - 1) v = Math.min(v, d[c + 1] + 1);
      if (y < H - 1) {
        v = Math.min(v, d[c + W] + 1);
        if (x < W - 1) v = Math.min(v, d[c + W + 1] + D);
        if (x > 0) v = Math.min(v, d[c + W - 1] + D);
      } else v = Math.min(v, 1);
      d[c] = v;
    }
  return d;
}

/** Bilinear sample of a cell field at a fractional position (cell centres at integers). */
function sampleDist(f: Float32Array, W: number, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = x - x0;
  const ty = y - y0;
  const c = y0 * W + x0;
  const a = f[c] + (f[c + 1] - f[c]) * tx;
  const b = f[c + W] + (f[c + W + 1] - f[c + W]) * tx;
  return a + (b - a) * ty;
}

/** Glyph box of instance `i` in cells (for culling and hit tests). */
export function instanceBox(list: Instances, i: number): { x0: number; y0: number; x1: number; y1: number } {
  const d = GLYPHS[list.g[i]];
  const s = list.s[i];
  const x0 = list.x[i] - d.ax * s;
  const y0 = list.y[i] - d.ay * s;
  return { x0, y0, x1: x0 + d.w * s, y1: y0 + d.h * s };
}

/** All levels of detail as plain typed arrays (built in a Web Worker, sent to the page). */
export interface SymbolData {
  lods: [Instances, Instances, Instances];
  stats: Symbols['stats'];
  forest: Float32Array[];
}

export function buildSymbolData(world: World): SymbolData {
  const s = buildSymbols(world);
  return { lods: [s.lod(0), s.lod(1), s.lod(2)], stats: s.stats, forest: s.forest };
}

export function symbolsFromData(d: SymbolData): Symbols {
  return { lod: (level) => d.lods[level], stats: d.stats, forest: d.forest };
}
