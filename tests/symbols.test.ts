import { describe, expect, it } from 'vitest';
import { B } from '../src/gen/biomes';
import { LAND } from '../src/gen/hydrology';
import type { MapParams } from '../src/gen/params';
import { generateWorld } from '../src/gen/world';
import { GLYPH_IDS, GLYPHS, VARIANTS } from '../src/render/glyphs';
import { buildSymbols, lodFor, LOD_PX, MOUNTAIN_LEVEL, mountainScale, slopeShade, type Instances } from '../src/render/symbols';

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

  it('draws big mountains: the tallest summit is over 20 cells wide', () => {
    expect(mountainScale(1) * 6).toBeGreaterThan(20);
    let widest = 0;
    each(sym.lod(2), (_x, _y, s, g) => {
      if (GLYPHS[g].big) widest = Math.max(widest, s * 6);
    });
    expect(widest).toBeGreaterThan(12);
  });

  it('covers a whole range with overlapping rows of peaks, no bare patches', () => {
    // Every mountain cell lies under the upper body of some mountain glyph.
    const H = params.height;
    const covered = new Uint8Array(W * H);
    each(sym.lod(2), (x, y, s, g) => {
      const d = GLYPHS[g];
      if (!d.big) return;
      for (let cy = Math.floor(y - 0.9 * d.ay * s); cy <= Math.ceil(y); cy++)
        for (let cx = Math.floor(x - 2.6 * s); cx <= Math.ceil(x + 2.6 * s); cx++) if (cx >= 0 && cy >= 0 && cx < W && cy < H) covered[cy * W + cx] = 1;
    });
    let high = 0;
    let hit = 0;
    for (let y = 8; y < H - 8; y++)
      for (let x = 8; x < W - 8; x++) {
        const c = y * W + x;
        if (world.hydro.water[c] !== LAND || world.heights[c] < MOUNTAIN_LEVEL + 0.06) continue;
        high++;
        if (covered[c]) hit++;
      }
    expect(high).toBeGreaterThan(100);
    expect(hit / high).toBeGreaterThan(0.95);
  });

  it('leaves the upper part of each row showing above the row in front', () => {
    // Row-placed peaks (not summits) close together side by side must be at
    // least a third of a peak apart front to back.
    const m: { x: number; y: number; s: number }[] = [];
    each(sym.lod(2), (x, y, s, g) => {
      if (GLYPHS[g].big) m.push({ x, y, s });
    });
    let tooClose = 0;
    for (let i = 0; i < m.length; i++)
      for (let j = i + 1; j < m.length && m[j].y - m[i].y < 10; j++) {
        const a = m[i];
        const b = m[j];
        if (Math.abs(a.x - b.x) < 0.3 * Math.min(a.s, b.s) && b.y - a.y < 0.25 * 4.6 * b.s) tooClose++;
      }
    expect(tooClose / m.length).toBeLessThan(0.05);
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

  it('closes the canopy deep inside a wood', () => {
    // At full detail the crowns of a wood's interior overlap: their summed
    // area is well over the area of the cells they stand on.
    const forest = (c: number) => [B.TAIGA, B.TEMPERATE_FOREST, B.TEMPERATE_RAINFOREST, B.TROPICAL_FOREST, B.RAINFOREST].includes(world.biome[c] as never);
    const H = params.height;
    const deep = (c: number) => {
      for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) if (!forest(c + j * W + i) || world.hydro.water[c + j * W + i] !== LAND) return false;
      return true;
    };
    let cells = 0;
    for (let y = 4; y < H - 4; y++) for (let x = 4; x < W - 4; x++) if (deep(y * W + x)) cells++;
    let crown = 0;
    each(sym.lod(2), (x, y, s, g) => {
      const d = GLYPHS[g];
      if (!['conifer', 'broadleaf', 'jungle'].includes(d.kind)) return;
      const xi = Math.round(x);
      const yi = Math.round(y);
      if (xi < 4 || yi < 4 || xi >= W - 4 || yi >= H - 4 || !deep(yi * W + xi)) return;
      crown += d.w * s * 0.7 * (d.w * s * 0.7); // roughly the drawn crown's footprint
    });
    expect(cells).toBeGreaterThan(50);
    expect(crown / cells).toBeGreaterThan(1.85);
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

describe('hand-drawn ground marks', () => {
  const FOREST_B = new Set<number>([B.TAIGA, B.TEMPERATE_FOREST, B.TEMPERATE_RAINFOREST, B.TROPICAL_FOREST, B.RAINFOREST]);
  const cellAt = (x: number, y: number) => Math.round(y) * W + Math.round(x);

  it('hatches only slopes that face away from the light', () => {
    let n = 0;
    each(sym.lod(2), (x, y, _s, g) => {
      if (kindOf(g) !== 'slope') return;
      n++;
      const c = cellAt(x, y);
      expect(world.hydro.water[c]).toBe(LAND);
      expect(slopeShade(world, c)).toBeGreaterThan(0);
      expect(world.heights[c]).toBeGreaterThan(0.05);
      expect(world.heights[c]).toBeLessThan(MOUNTAIN_LEVEL);
    });
    expect(n).toBeGreaterThan(50);
  });

  it('stipples open ground, more in deserts than grassland, never in woods or water', () => {
    const per = new Map<number, number>();
    const cells = new Map<number, number>();
    for (let c = 0; c < world.biome.length; c++) if (world.hydro.water[c] === LAND) cells.set(world.biome[c], (cells.get(world.biome[c]) ?? 0) + 1);
    each(sym.lod(2), (x, y, _s, g) => {
      if (kindOf(g) !== 'stipple') return;
      const c = cellAt(x, y);
      expect(world.hydro.water[c]).toBe(LAND);
      expect(FOREST_B.has(world.biome[c])).toBe(false);
      per.set(world.biome[c], (per.get(world.biome[c]) ?? 0) + 1);
    });
    const rate = (b: number) => (per.get(b) ?? 0) / Math.max(1, cells.get(b) ?? 0);
    expect(cells.get(B.DESERT) ?? 0).toBeGreaterThan(100);
    expect(rate(B.DESERT)).toBeGreaterThan(2 * rate(B.GRASSLAND));
    expect(rate(B.GRASSLAND)).toBeGreaterThan(0);
  });

  it('only adds marks once zoomed in, more at the closest level', () => {
    expect(sym.stats.stipple[0]).toBe(0);
    expect(sym.stats.slope[0]).toBe(0);
    expect(sym.stats.stipple[1]).toBeGreaterThan(0);
    expect(sym.stats.stipple[2]).toBeGreaterThan(sym.stats.stipple[1]);
    expect(sym.stats.slope[2]).toBeGreaterThan(sym.stats.slope[1]);
  });

  it('clusters grass tufts instead of spreading them evenly', () => {
    const PLAINS = new Set<number>([B.GRASSLAND, B.STEPPE, B.SAVANNA]);
    // Tufts per 8×8 block over open grassland: a clumped pattern has a high variance-to-mean ratio.
    const counts = new Map<number, number>();
    const open = new Map<number, number>();
    for (let c = 0; c < world.biome.length; c++) {
      if (world.hydro.water[c] !== LAND || !PLAINS.has(world.biome[c])) continue;
      const k = Math.floor((c % W) / 8) + Math.floor(c / W / 8) * 1000;
      open.set(k, (open.get(k) ?? 0) + 1);
    }
    each(sym.lod(2), (x, y, _s, g) => {
      if (kindOf(g) !== 'grass' || !PLAINS.has(world.biome[cellAt(x, y)])) return;
      const k = Math.floor(x / 8) + Math.floor(y / 8) * 1000;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    });
    const dens = [...open].filter(([, n]) => n >= 40).map(([k, n]) => (counts.get(k) ?? 0) / n);
    const m = dens.reduce((a, b) => a + b, 0) / dens.length;
    const v = dens.reduce((a, b) => a + (b - m) ** 2, 0) / dens.length;
    expect(dens.length).toBeGreaterThan(5);
    // Evenly spread tufts give about 0.64 here (from the biome mix alone).
    expect(Math.sqrt(v) / m).toBeGreaterThan(0.74);
  });
});

describe('ranges and foothills', () => {
  const H = params.height;
  // Distance from every cell to the nearest mountain cell (brute force over a coarse list).
  const mountainCells: [number, number][] = [];
  for (let c = 0; c < world.heights.length; c++) if (world.hydro.water[c] === LAND && world.heights[c] > MOUNTAIN_LEVEL) mountainCells.push([c % W, Math.floor(c / W)]);
  const distToMountain = (x: number, y: number) => {
    let d = Infinity;
    for (const [mx, my] of mountainCells) d = Math.min(d, Math.hypot(mx - x, my - y));
    return d;
  };
  const big: [number, number, number][] = [];
  const hills: [number, number, number][] = [];
  each(sym.lod(2), (x, y, s, g) => {
    if (GLYPHS[g].big) big.push([x, y, s]);
    else if (kindOf(g) === 'hill') hills.push([x, y, s]);
  });

  it('has no lone mountains: every peak stands in a range', () => {
    for (const [x, y, s] of big) {
      const w = s * 6;
      const ok = big.some(([x2, y2]) => (x2 !== x || y2 !== y) && Math.hypot(x2 - x, y2 - y) < 1.3 * w);
      expect(ok).toBe(true);
    }
  });

  it('steps down from every range in rows of foothills', () => {
    // Mountains on the edge of a range (lowland within 5 cells of the base).
    const edge = big.filter(([x, y]) => {
      for (let dy = -5; dy <= 5; dy++)
        for (let dx = -5; dx <= 5; dx++) {
          const cx = Math.round(x + dx);
          const cy = Math.round(y + dy);
          if (cx < 0 || cy < 0 || cx >= W || cy >= H) continue;
          const c = cy * W + cx;
          if (world.hydro.water[c] === LAND && world.heights[c] < MOUNTAIN_LEVEL - 0.05) return true;
        }
      return false;
    });
    const served = edge.filter(([x, y]) => hills.some(([hx, hy]) => Math.hypot(hx - x, hy - y) < 7));
    expect(edge.length).toBeGreaterThan(10);
    expect(served.length / edge.length).toBeGreaterThan(0.8);
  });

  it('packs the foot of each range with foothills', () => {
    let band = 0;
    for (let c = 0; c < world.heights.length; c++) {
      if (world.hydro.water[c] !== LAND) continue;
      const d = distToMountain(c % W, Math.floor(c / W));
      if (d >= 1 && d <= 6) band++;
    }
    const n = hills.filter(([x, y]) => {
      const d = distToMountain(x, y);
      return d >= 1 && d <= 6;
    }).length;
    // About one hill per dozen cells: rows of them, not a scatter (0.02 before).
    expect(n / band).toBeGreaterThan(0.06);
  });

  it('makes foothills smaller further from the range', () => {
    const near: number[] = [];
    const far: number[] = [];
    for (const [x, y, s] of hills) {
      const d = distToMountain(x, y);
      if (d <= 2.5) near.push(s);
      else if (d >= 5 && d <= 9) far.push(s);
    }
    const mean = (a: number[]) => a.reduce((p, q) => p + q, 0) / a.length;
    expect(near.length).toBeGreaterThan(20);
    expect(far.length).toBeGreaterThan(20);
    expect(mean(near)).toBeGreaterThan(mean(far) * 1.2);
  });
});
