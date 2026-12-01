import { createRng, type Rng } from '../core/random';
import { B } from '../gen/biomes';
import { LAND } from '../gen/hydrology';
import type { World } from '../gen/world';
import { GLYPH_IDS, GLYPHS, MOUNTAIN_BASE, type GlyphKind } from './glyphs';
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
  stats: { mountains: number; hills: number; trees: number[]; grass: number[]; reeds: number[] };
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

/** Mountain scale for a terrain height: full width grows from ~5 to ~18 cells. */
export function mountainScale(h: number): number {
  const t = Math.min(1, Math.max(0, (h - MOUNTAIN_LEVEL) / (1 - MOUNTAIN_LEVEL)));
  return (5 + 13 * Math.pow(t, 0.8)) / MOUNTAIN_BASE;
}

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
  { spacing: 2.3, size: 1.95, grass: 0, inland: 1.6, relief: 1.25 },
  { spacing: 1.45, size: 1.38, grass: 0.55, inland: 1.2, relief: 1 },
  { spacing: 0.92, size: 1.0, grass: 1, inland: 1.0, relief: 1 },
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
  const nearSummit = (x: number, y: number) => {
    for (const p of summits) {
      const d = mountainScale(p.h) * 1.6;
      if (Math.abs(p.x - x) < d && Math.abs(p.y - y) < d * 0.5) return true;
    }
    return false;
  };

  const rowStep = 2.1;
  for (let gy = 1.5, row = 0; gy < H - 1; gy += rowStep, row++) {
    let x = 1 + rng.next() * 2.5 + (row % 2) * 1.2;
    while (x < W - 1) {
      const y = gy + rng.range(-0.45, 0.45);
      const c = at(x, y);
      if (c < 0 || hydro.water[c] !== LAND) {
        x += 1;
        continue;
      }
      const h = heights[c];
      if (h > MOUNTAIN_LEVEL) {
        const s = mountainScale(h) * rng.range(0.9, 1.05);
        if (!nearSummit(x, y) && rng.chance(0.9)) {
          relief.push(x + rng.range(-0.3, 0.3), y + BASE_DROP * s, s, mountainGlyph(h));
          nMountains++;
        }
        // Neighbouring peaks overlap by about half their width: a solid range, not a scatter.
        x += Math.max(1.6, 0.5 * MOUNTAIN_BASE * s) * rng.range(0.8, 1.2);
      } else if (h > HILL_LEVEL) {
        // Foothills: simple arcs, bigger and closer together near the mountains.
        const t = (h - HILL_LEVEL) / (MOUNTAIN_LEVEL - HILL_LEVEL);
        if (row % 2 === 0 && rng.chance(0.25 + 0.45 * t) && inland(x, y, 1)) {
          relief.push(x, y, 0.7 + 0.55 * t, pick(rng, 'hill'));
          nHills++;
        }
        x += (3.6 - 1.2 * t) * rng.range(0.8, 1.3);
      } else {
        x += 1.5;
      }
    }
  }

  // ------------------------------------------------------------ vegetation
  const forest = new Float32Array(W * H);
  for (let c = 0; c < forest.length; c++) if (hydro.water[c] === LAND && FOREST.has(biome[c])) forest[c] = 1;
  let forestD: Float32Array = forest;
  for (let k = 0; k < 5; k++) forestD = blur3(forestD, W, H);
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
  const placeLod = (li: number): Instances => {
    const L = LODS[li];
    const r = createRng(`${world.params.seed}/symbols/lod${li}`);
    const veg = new Builder();
    let nT = 0;
    let nG = 0;
    let nR = 0;
    const area = L.spacing * L.spacing * 0.866;
    for (let gy = 0.5, row = 0; gy < H - 0.5; gy += L.spacing * 0.866, row++) {
      for (let gx = 0.5 + (row % 2) * L.spacing * 0.5; gx < W - 0.5; gx += L.spacing) {
        const x = gx + r.range(-0.32, 0.32) * L.spacing;
        const y = gy + r.range(-0.3, 0.3) * L.spacing;
        const roll = r.next();
        const roll2 = r.next();
        const jitter = r.range(0.86, 1.16);
        const c = at(x, y);
        if (c < 0 || hydro.water[c] !== LAND || heights[c] > 0.3) continue;
        const b = biome[c];
        if (FOREST.has(b)) {
          const d = forestD[c];
          // Thin out towards the edge of the wood.
          if (roll > smooth(0.3, 0.88, d) * 0.97) continue;
          // The crown rises above the anchor: keep it off the shore to the north too.
          if (hydro.riverId[c] >= 0 || !inland(x, y, L.inland * 0.7) || !landAt(x, y - 1.5 * L.size)) continue;
          veg.push(x, y, L.size * jitter * (0.68 + 0.32 * smooth(0.3, 0.85, d)), pick(r, treeKind(b, roll2)));
          nT++;
        } else if (b === B.WETLAND) {
          if (roll < Math.min(1, 0.22 * area) && inland(x, y, 0.8)) {
            veg.push(x, y, L.size * jitter * 0.9, pick(r, 'reed'));
            nR++;
          }
        } else {
          // A few stray trees scattered just beyond the edge of a wood.
          const d = forestD[c];
          if (d > 0.04 && d < 0.5 && b !== B.DESERT && b !== B.GLACIER && roll < Math.min(1, 0.55 * d * area) && hydro.riverId[c] < 0 && inland(x, y, L.inland * 0.7) && landAt(x, y - 1.5 * L.size)) {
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
          // Grass tufts dot the open plains (only when they are big enough to see).
          if (L.grass > 0 && roll2 < Math.min(1, g * L.grass * area) && inland(x, y, 0.8)) {
            veg.push(x, y, L.size * jitter * 1.15, pick(r, 'grass'));
            nG++;
          }
        }
      }
    }
    trees[li] = nT;
    grassN[li] = nG;
    reedsN[li] = nR;
    return veg.build(relief, L.relief);
  };

  const cache: (Instances | undefined)[] = [];
  return {
    lod: (level) => (cache[level] ??= placeLod(level)),
    stats: { mountains: nMountains, hills: nHills, trees, grass: grassN, reeds: reedsN },
  };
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
}

export function buildSymbolData(world: World): SymbolData {
  const s = buildSymbols(world);
  return { lods: [s.lod(0), s.lod(1), s.lod(2)], stats: s.stats };
}

export function symbolsFromData(d: SymbolData): Symbols {
  return { lod: (level) => d.lods[level], stats: d.stats };
}
