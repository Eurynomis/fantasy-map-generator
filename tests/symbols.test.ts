import { describe, expect, it } from 'vitest';
import { B } from '../src/gen/biomes';
import { LAND } from '../src/gen/hydrology';
import type { MapParams } from '../src/gen/params';
import { deriveNatural, generateWorld } from '../src/gen/world';
import { GLYPH_IDS, GLYPHS, VARIANTS } from '../src/render/glyphs';
import { hexToRgb } from '../src/render/color';
import { VIVID } from '../src/render/style';
import { forestOutline, grassClump, buildSymbols, lodFor, LOD_PX, MOUNTAIN_LEVEL, mountainScale, slopeShade, type Instances } from '../src/render/symbols';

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
    // Tufts gather where the clump field is high: their mean clump value is well above the plains' mean.
    const PLAINS = new Set<number>([B.GRASSLAND, B.STEPPE, B.SAVANNA]);
    const clump = grassClump(world);
    let cells = 0;
    let cellSum = 0;
    for (let c = 0; c < world.biome.length; c++) {
      if (world.hydro.water[c] !== LAND || !PLAINS.has(world.biome[c])) continue;
      cells++;
      cellSum += clump(c % W, Math.floor(c / W));
    }
    let tufts = 0;
    let tuftSum = 0;
    each(sym.lod(2), (x, y, _s, g) => {
      if (kindOf(g) !== 'grass' || !PLAINS.has(world.biome[cellAt(x, y)])) return;
      tufts++;
      tuftSum += clump(x, y);
    });
    expect(tufts).toBeGreaterThan(100);
    expect(tuftSum / tufts).toBeGreaterThan((cellSum / cells) * 1.25);
  });
});

describe('ranges and foothills', () => {
  const H = params.height;
  // Distance from every cell to the nearest mountain cell (two-pass chamfer transform).
  const dist = new Float32Array(W * H).fill(1e6);
  for (let c = 0; c < dist.length; c++) if (world.hydro.water[c] === LAND && world.heights[c] > MOUNTAIN_LEVEL) dist[c] = 0;
  const D = Math.SQRT2;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = y * W + x;
      if (x > 0) dist[c] = Math.min(dist[c], dist[c - 1] + 1);
      if (y > 0) {
        dist[c] = Math.min(dist[c], dist[c - W] + 1);
        if (x > 0) dist[c] = Math.min(dist[c], dist[c - W - 1] + D);
        if (x < W - 1) dist[c] = Math.min(dist[c], dist[c - W + 1] + D);
      }
    }
  for (let y = H - 1; y >= 0; y--)
    for (let x = W - 1; x >= 0; x--) {
      const c = y * W + x;
      if (x < W - 1) dist[c] = Math.min(dist[c], dist[c + 1] + 1);
      if (y < H - 1) {
        dist[c] = Math.min(dist[c], dist[c + W] + 1);
        if (x < W - 1) dist[c] = Math.min(dist[c], dist[c + W + 1] + D);
        if (x > 0) dist[c] = Math.min(dist[c], dist[c + W - 1] + D);
      }
    }
  const distToMountain = (x: number, y: number) => dist[Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))];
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

describe('woods', () => {
  const H = params.height;
  const FOREST_B = new Set<number>([B.TAIGA, B.TEMPERATE_FOREST, B.TEMPERATE_RAINFOREST, B.TROPICAL_FOREST, B.RAINFOREST]);
  const isForest = (w: typeof world, c: number) => w.hydro.water[c] === LAND && FOREST_B.has(w.biome[c]);
  const inside = (poly: Float32Array, x: number, y: number) => {
    let hit = false;
    for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
      const xi = poly[i], yi = poly[i + 1], xj = poly[j], yj = poly[j + 1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  const inAny = (polys: Float32Array[], x: number, y: number) => polys.some((p) => inside(p, x, y));

  /** Forest components with their cells. */
  const components = (w: typeof world) => {
    const seen = new Uint8Array(W * H);
    const out: number[][] = [];
    for (let c0 = 0; c0 < W * H; c0++) {
      if (seen[c0] || !isForest(w, c0)) continue;
      const comp = [c0];
      seen[c0] = 1;
      for (let i = 0; i < comp.length; i++) {
        const c = comp[i];
        for (const n of [c - 1, c + 1, c - W, c + W]) if (n >= 0 && n < W * H && !seen[n] && isForest(w, n)) (seen[n] = 1), comp.push(n);
      }
      out.push(comp);
    }
    return out;
  };

  it('outlines every big wood as one solid mass', () => {
    const polys = forestOutline(world);
    const big = components(world).filter((c) => c.length >= 30);
    expect(big.length).toBeGreaterThan(3);
    for (const comp of big) {
      const inner = comp.filter((c) => inAny(polys, c % W, Math.floor(c / W))).length;
      expect(inner / comp.length).toBeGreaterThan(0.85);
    }
  });

  it('keeps single trees close to the edge of a wood', () => {
    // Distance from each cell to the nearest forest cell (brute force on a coarse grid is enough here).
    const forestCells: [number, number][] = [];
    for (let c = 0; c < W * H; c++) if (isForest(world, c)) forestCells.push([c % W, Math.floor(c / W)]);
    let outside = 0;
    each(sym.lod(1), (x, y, _s, g) => {
      const k = kindOf(g);
      if (k !== 'conifer' && k !== 'broadleaf' && k !== 'jungle') return;
      const c = Math.round(y) * W + Math.round(x);
      if (isForest(world, c)) return;
      outside++;
      let d = Infinity;
      for (const [fx, fy] of forestCells) d = Math.min(d, Math.hypot(fx - x, fy - y));
      expect(d).toBeLessThan(3);
    });
    expect(outside).toBeGreaterThan(0);
  });

  it('follows a wood painted by hand', () => {
    const override = world.biomeOverride.slice();
    // An open spot inland, away from any wood.
    let cx = -1;
    let cy = -1;
    for (let y = 20; y < H - 20 && cx < 0; y += 3)
      for (let x = 20; x < W - 20; x += 3) {
        let ok = true;
        for (let dy = -12; dy <= 12 && ok; dy++) for (let dx = -12; dx <= 12 && ok; dx++) {
          const c = (y + dy) * W + x + dx;
          if (world.hydro.water[c] !== LAND || FOREST_B.has(world.biome[c]) || world.heights[c] > 0.3) ok = false;
        }
        if (ok) {
          cx = x;
          cy = y;
          break;
        }
      }
    expect(cx).toBeGreaterThan(0);
    expect(inAny(forestOutline(world), cx, cy)).toBe(false);
    for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) override[(cy + dy) * W + cx + dx] = B.TEMPERATE_FOREST;
    const nat = deriveNatural(world.params, world.heights, override, world.springs, world.lakeSeeds);
    expect(inAny(forestOutline({ ...world, ...nat }), cx, cy)).toBe(true);
  });

  it('paints Vivid woods in muted watercolour greens', () => {
    for (const shades of Object.values(VIVID.symbols!.trees)) {
      for (const hex of shades) {
        const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        const l = (mx + mn) / 2;
        const sat = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
        expect(sat, hex).toBeLessThanOrEqual(0.45);
      }
    }
  });
});

describe('cliff and mesa strata', () => {
  const plan = async (seed: string) => {
    const { strataPlan } = await import('../src/render/sprites');
    const { createRng } = await import('../src/core/random');
    return strataPlan(createRng(seed), 10, 3, 2, 9);
  };

  it('are a few short, uneven courses of rock, never a ladder of full-width rulers', async () => {
    const spacings = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const courses = await plan(`strata-${i}`);
      expect(courses.length).toBeGreaterThanOrEqual(3);
      expect(courses.length).toBeLessThanOrEqual(4);
      for (const c of courses) {
        // Inside the wall (cx ± hw), and not its whole width.
        expect(c.x0).toBeGreaterThanOrEqual(10 - 3);
        expect(c.x1).toBeLessThanOrEqual(10 + 3);
        for (const [a, b] of c.runs) expect((b - a) * (c.x1 - c.x0)).toBeLessThan(6 * 0.99);
        // In the upper-to-middle wall, not down in the foot.
        expect(c.y).toBeGreaterThan(2 + 9 * 0.19);
        expect(c.y).toBeLessThan(2 + 9 * 0.95);
      }
      // Not evenly spaced (a staircase has equal steps), and not all the same length.
      const gaps = courses.slice(1).map((c, k) => Math.round((c.y - courses[k].y) * 1000));
      expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(0);
      spacings.add(gaps.join(','));
    }
    expect(spacings.size).toBeGreaterThan(50);
  });

  it('are the same every time for the same seed', async () => {
    expect(await plan('strata-7')).toEqual(await plan('strata-7'));
  });
});

describe('decoration boxes', () => {
  it('size a landmark by the landmark scale even when it carries a size (a moved one does), and a ship by its width', async () => {
    const { Renderer } = await import('../src/render/renderer');
    const { GLYPHS, GLYPH_IDS } = await import('../src/render/glyphs');
    const { LANDMARK_SCALE } = await import('../src/render/scale');
    const box = (d: object) => (Renderer.prototype as unknown as { decorBox(d: object): { x0: number; x1: number } }).decorBox.call({}, d);
    const wm = GLYPHS[GLYPH_IDS.windmill[0]];
    const a = box({ kind: 'windmill', x: 10, y: 10, variant: 0, ox: 10, oy: 10 });
    const b = box({ kind: 'windmill', x: 10, y: 10, variant: 0, size: 6, flip: false, ox: 10, oy: 10 });
    expect(a.x1 - a.x0).toBeCloseTo(wm.w * LANDMARK_SCALE, 6);
    expect(b).toEqual(a);
    const sh = box({ kind: 'ship', x: 10, y: 10, variant: 0, size: 6, flip: false, ox: 10, oy: 10 });
    expect(sh.x1 - sh.x0).toBeCloseTo(6, 6);
  });
});
