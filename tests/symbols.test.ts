import { describe, expect, it } from 'vitest';
import { B } from '../src/gen/biomes';
import { LAND } from '../src/gen/hydrology';
import type { MapParams } from '../src/gen/params';
import { generateWorld } from '../src/gen/world';
import { GLYPH_IDS, GLYPHS, VARIANTS } from '../src/render/glyphs';
import { buildSymbols, lodFor, LOD_PX, MOUNTAIN_LEVEL, mountainScale, type Instances } from '../src/render/symbols';

const params: MapParams = { seed: 'winter-crown-1228', width: 360, height: 240, waterRatio: 0.58, continents: 3, riverDensity: 1, kingdoms: 6, settlementDensity: 1 };
const world = generateWorld(params);
const { width: W } = params;
const sym = buildSymbols(world);
const kindOf = (g: number) => GLYPHS[g].kind;
const each = (list: Instances, fn: (x: number, y: number, s: number, g: number) => void) => {
  for (let i = 0; i < list.n; i++) fn(list.x[i], list.y[i], list.s[i], list.g[i]);
};

describe('glyph catalogue', () => {
  it('has 12 mountain shapes (plus snowy twins) and several variants of everything else', () => {
    expect(VARIANTS.mountain).toBe(12);
    expect(VARIANTS.mountainSnow).toBe(12);
    for (const k of ['hill', 'conifer', 'broadleaf', 'jungle', 'acacia', 'grass', 'reed'] as const) expect(VARIANTS[k]).toBeGreaterThanOrEqual(3);
    GLYPHS.forEach((g, i) => expect(g.id).toBe(i));
  });
});

describe('symbol placement', () => {
  it('draws back to front at every level of detail', () => {
    for (const level of [0, 1, 2] as const) {
      const l = sym.lod(level);
      for (let i = 1; i < l.n; i++) expect(l.y[i]).toBeGreaterThanOrEqual(l.y[i - 1]);
    }
  });

  it('has more, smaller glyphs as you zoom in', () => {
    const [a, b, c] = [sym.lod(0), sym.lod(1), sym.lod(2)];
    expect(a.n).toBeLessThan(b.n);
    expect(b.n).toBeLessThan(c.n);
    expect(lodFor(LOD_PX[0] - 0.1)).toBe(0);
    expect(lodFor(LOD_PX[0] + 0.1)).toBe(1);
    expect(lodFor(LOD_PX[1] + 0.1)).toBe(2);
  });

  it('sizes mountains by height, with the biggest on the highest summit', () => {
    expect(mountainScale(0.9)).toBeGreaterThan(mountainScale(0.6));
    expect(mountainScale(0.6)).toBeGreaterThan(mountainScale(MOUNTAIN_LEVEL + 0.01));
    let big = { s: 0, x: 0, y: 0 };
    each(sym.lod(1), (x, y, s, g) => {
      if (GLYPHS[g].big && s > big.s) big = { s, x, y };
    });
    let top = 0;
    for (let c = 0; c < world.heights.length; c++) if (world.heights[c] > world.heights[top]) top = c;
    // The base sits a little below the summit it stands for.
    expect(Math.abs(big.x - (top % W))).toBeLessThan(1.5);
    expect(big.y - Math.floor(top / W)).toBeGreaterThanOrEqual(0);
    expect(big.y - Math.floor(top / W)).toBeLessThan(big.s * 2);
  });

  it('only high peaks wear snow', () => {
    let snowy = 0;
    each(sym.lod(0), (_x, _y, s, g) => {
      if (kindOf(g) === 'mountainSnow') {
        snowy++;
        expect(s).toBeGreaterThan(mountainScale(0.6) * 0.85);
      }
    });
    expect(snowy).toBeGreaterThan(0);
  });

  it('uses many different mountain shapes', () => {
    const seen = new Set<number>();
    each(sym.lod(0), (_x, _y, _s, g) => {
      const d = GLYPHS[g];
      if (d.big) seen.add(d.variant);
    });
    expect(seen.size).toBeGreaterThanOrEqual(9);
  });

  it('matches trees to the biome', () => {
    const tally = new Map<number, Map<string, number>>();
    each(sym.lod(2), (x, y, _s, g) => {
      const k = kindOf(g);
      if (!['conifer', 'broadleaf', 'jungle', 'acacia'].includes(k)) return;
      const b = world.biome[Math.round(y) * W + Math.round(x)];
      const m = tally.get(b) ?? new Map<string, number>();
      m.set(k, (m.get(k) ?? 0) + 1);
      tally.set(b, m);
    });
    const share = (b: number, k: string) => {
      const m = tally.get(b);
      if (!m) return null;
      let t = 0;
      for (const v of m.values()) t += v;
      return (m.get(k) ?? 0) / t;
    };
    const checks: [number, string][] = [
      [B.TAIGA, 'conifer'],
      [B.TEMPERATE_FOREST, 'broadleaf'],
      [B.RAINFOREST, 'jungle'],
    ];
    let checked = 0;
    for (const [b, k] of checks) {
      const v = share(b, k);
      if (v === null) continue;
      checked++;
      expect(v).toBeGreaterThan(0.75);
    }
    expect(checked).toBeGreaterThanOrEqual(2);
    // Acacias only grow on the savanna.
    for (const [b, m] of tally) if (m.get('acacia')) expect(b).toBe(B.SAVANNA);
  });

  it('thins woods out towards their edge', () => {
    // Trees per forest cell: deep inside vs. within two cells of the edge.
    const forest = (c: number) => [B.TAIGA, B.TEMPERATE_FOREST, B.TEMPERATE_RAINFOREST, B.TROPICAL_FOREST, B.RAINFOREST].includes(world.biome[c] as never);
    const H = params.height;
    const depth = new Int32Array(W * H).fill(99);
    for (let y = 2; y < H - 2; y++)
      for (let x = 2; x < W - 2; x++) {
        const c = y * W + x;
        if (!forest(c)) continue;
        let d = 3;
        for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (!forest(c + j * W + i)) d = Math.min(d, Math.max(Math.abs(i), Math.abs(j)));
        depth[c] = d;
      }
    let edgeCells = 0, edgeTrees = 0, coreCells = 0, coreTrees = 0;
    for (let c = 0; c < W * H; c++) if (depth[c] <= 2) edgeCells++; else if (depth[c] === 3) coreCells++;
    each(sym.lod(2), (x, y, _s, g) => {
      if (!['conifer', 'broadleaf', 'jungle'].includes(kindOf(g))) return;
      const d = depth[Math.round(y) * W + Math.round(x)];
      if (d <= 2) edgeTrees++;
      else if (d === 3) coreTrees++;
    });
    expect(coreCells).toBeGreaterThan(50);
    expect(coreTrees / coreCells).toBeGreaterThan((edgeTrees / Math.max(1, edgeCells)) * 1.3);
  });

  it('sprinkles grass on open plains and reeds in wetlands', () => {
    let grass = 0, reeds = 0, grassOk = 0;
    each(sym.lod(2), (x, y, _s, g) => {
      const b = world.biome[Math.round(y) * W + Math.round(x)];
      if (kindOf(g) === 'grass') {
        grass++;
        if (b !== B.DESERT && b !== B.GLACIER) grassOk++;
      }
      if (kindOf(g) === 'reed') reeds++;
    });
    expect(grass).toBeGreaterThan(50);
    expect(grassOk).toBe(grass);
    expect(sym.stats.reeds[2]).toBe(reeds);
  });

  it('never anchors vegetation or relief in water', () => {
    for (const level of [0, 1, 2] as const) {
      let wet = 0;
      each(sym.lod(level), (x, y, s, g) => {
        // Mountain bases are dropped below the high ground; check where they stand for.
        const yy = GLYPHS[g].big ? y - 1.6 * s : y;
        if (world.hydro.water[Math.round(yy) * W + Math.round(x)] !== LAND) wet++;
      });
      expect(wet).toBe(0);
    }
  });

  it('is deterministic for a seed', () => {
    const again = buildSymbols(world);
    for (const level of [0, 2] as const) {
      expect(Array.from(again.lod(level).g)).toEqual(Array.from(sym.lod(level).g));
      expect(Array.from(again.lod(level).x)).toEqual(Array.from(sym.lod(level).x));
    }
  });

  it('every glyph id is valid', () => {
    for (const level of [0, 1, 2] as const) each(sym.lod(level), (_x, _y, _s, g) => expect(g).toBeLessThan(GLYPHS.length));
    expect(GLYPH_IDS.mountain.length).toBe(12);
  });
});
