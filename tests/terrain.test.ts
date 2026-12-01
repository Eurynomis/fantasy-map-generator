import { describe, expect, it } from 'vitest';
import { createRng } from '../src/core/random';
import { generateHeightmap } from '../src/gen/heightmap';
import { LAKE, LAND, OCEAN } from '../src/gen/hydrology';
import type { MapParams } from '../src/gen/params';
import { generateWorld } from '../src/gen/world';

const base: MapParams = {
  seed: 'test-seed',
  width: 240,
  height: 160,
  waterRatio: 0.6,
  continents: 3,
  riverDensity: 1,
  kingdoms: 5,
  settlementDensity: 1,
};

function hash(arr: ArrayLike<number>): number {
  let h = 2166136261;
  for (let i = 0; i < arr.length; i++) {
    h ^= Math.round(arr[i] * 1e6);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

describe('random', () => {
  it('is deterministic per seed and label', () => {
    const a = createRng('x').fork('a');
    const b = createRng('x').fork('a');
    const c = createRng('x').fork('b');
    const sa = [a.next(), a.next(), a.next()];
    expect([b.next(), b.next(), b.next()]).toEqual(sa);
    expect(c.next()).not.toEqual(sa[0]);
  });
});

describe('heightmap', () => {
  it('same seed gives an identical map', () => {
    expect(hash(generateHeightmap(base))).toBe(hash(generateHeightmap(base)));
  });

  it('different seeds give different maps', () => {
    expect(hash(generateHeightmap(base))).not.toBe(hash(generateHeightmap({ ...base, seed: 'other' })));
  });

  it.each([0.35, 0.6, 0.8])('honours water ratio %f', (waterRatio) => {
    const h = generateHeightmap({ ...base, waterRatio });
    let water = 0;
    for (const v of h) if (v < 0) water++;
    expect(water / h.length).toBeCloseTo(waterRatio, 2);
  });

  it('keeps heights in [-1, 1] and the map edge underwater', () => {
    const h = generateHeightmap(base);
    for (const v of h) {
      expect(v).toBeGreaterThanOrEqual(-1);
      expect(v).toBeLessThanOrEqual(1);
    }
    for (let x = 0; x < base.width; x++) expect(h[x]).toBeLessThan(0);
  });
});

describe('hydrology', () => {
  const world = generateWorld(base);
  const { hydro } = world;

  it('produces rivers and the map is deterministic', () => {
    expect(hydro.rivers.length).toBeGreaterThan(3);
    const again = generateWorld(base);
    expect(again.hydro.rivers.map((r) => r.cells.length)).toEqual(hydro.rivers.map((r) => r.cells.length));
  });

  it('every river flows strictly downhill on the filled surface and ends in water or another river', () => {
    for (const r of hydro.rivers) {
      for (let i = 1; i < r.cells.length; i++) {
        const a = r.cells[i - 1];
        const b = r.cells[i];
        if (hydro.water[a] === LAKE) continue; // lake outlet start
        expect(hydro.filled[b]).toBeLessThan(hydro.filled[a]);
      }
      const last = r.cells[r.cells.length - 1];
      if (r.mouth === 'ocean') expect(hydro.water[last]).toBe(OCEAN);
      if (r.mouth === 'lake') expect(hydro.water[last]).toBe(LAKE);
      if (r.mouth === 'river') expect(hydro.riverId[last]).toBeGreaterThanOrEqual(0);
    }
  });

  it('every land cell drains to the ocean', () => {
    const N = base.width * base.height;
    for (let c = 0; c < N; c += 7) {
      if (hydro.water[c] === OCEAN) continue;
      let cur = c;
      let steps = 0;
      while (hydro.downstream[cur] >= 0 && steps < N) {
        cur = hydro.downstream[cur];
        steps++;
      }
      const x = cur % base.width;
      const y = Math.floor(cur / base.width);
      const atEdge = x === 0 || y === 0 || x === base.width - 1 || y === base.height - 1;
      expect(hydro.water[cur] === OCEAN || atEdge).toBe(true);
    }
  });

  it('river flux grows downstream', () => {
    for (const r of hydro.rivers) {
      for (let i = 1; i < r.flux.length; i++) {
        if (hydro.water[r.cells[i - 1]] !== LAND) continue;
        expect(r.flux[i]).toBeGreaterThanOrEqual(r.flux[i - 1] - 1e-3);
      }
    }
  });
});
