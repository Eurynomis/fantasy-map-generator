import { describe, expect, it } from 'vitest';
import { B } from '../src/gen/biomes';
import { LAND } from '../src/gen/hydrology';
import { CULTURES, makeName } from '../src/gen/names';
import type { MapParams } from '../src/gen/params';
import { createRng } from '../src/core/random';
import { generateWorld } from '../src/gen/world';

const params: MapParams = {
  seed: 'realm-test',
  width: 288,
  height: 192,
  waterRatio: 0.55,
  continents: 3,
  riverDensity: 1,
  kingdoms: 5,
  settlementDensity: 1,
};

describe('climate and biomes', () => {
  const world = generateWorld(params);

  it('assigns a land biome to every land cell', () => {
    for (let c = 0; c < world.biome.length; c++) {
      if (world.hydro.water[c] === LAND) expect(world.biome[c]).toBeGreaterThan(B.LAKE);
    }
  });

  it('is colder at altitude', () => {
    let lowSum = 0, lowN = 0, highSum = 0, highN = 0;
    for (let c = 0; c < world.heights.length; c++) {
      if (world.hydro.water[c] !== LAND) continue;
      if (world.heights[c] < 0.1) { lowSum += world.climate.temperature[c]; lowN++; }
      if (world.heights[c] > 0.5) { highSum += world.climate.temperature[c]; highN++; }
    }
    if (highN > 0) expect(highSum / highN).toBeLessThan(lowSum / lowN);
  });
});

describe('settlements and kingdoms', () => {
  const world = generateWorld(params);
  const { settlements, kingdoms, territory } = world.political;
  const W = params.width;

  it('creates the requested number of kingdoms, each owning its capital', () => {
    expect(kingdoms.length).toBe(params.kingdoms);
    for (const k of kingdoms) {
      const cap = settlements.find((s) => s.id === k.capital)!;
      expect(cap.kind).toBe('capital');
      expect(territory[cap.y * W + cap.x]).toBe(k.id);
      expect(k.name.length).toBeGreaterThan(2);
    }
  });

  it('places every settlement on land with a unique name', () => {
    const names = new Set<string>();
    for (const s of settlements) {
      expect(world.hydro.water[s.y * W + s.x]).toBe(LAND);
      expect(names.has(s.name)).toBe(false);
      names.add(s.name);
    }
    expect(settlements.length).toBeGreaterThan(20);
  });

  it('prefers water: most towns sit near a river, coast or lake', () => {
    const near = settlements.filter((s) => {
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const c = (s.y + dy) * W + s.x + dx;
        if (world.hydro.water[c] !== LAND || world.hydro.riverId[c] >= 0) return true;
      }
      return false;
    });
    expect(near.length / settlements.length).toBeGreaterThan(0.6);
  });

  it('neighbouring kingdoms get different colours', () => {
    for (let c = 0; c < territory.length - 1; c++) {
      const a = territory[c], b = territory[c + 1];
      if (a >= 0 && b >= 0 && a !== b && (c + 1) % W !== 0) expect(kingdoms[a].color).not.toBe(kingdoms[b].color);
    }
  });

  it('is fully deterministic', () => {
    const again = generateWorld(params).political;
    expect(again.settlements.map((s) => `${s.name}@${s.x},${s.y}`)).toEqual(settlements.map((s) => `${s.name}@${s.x},${s.y}`));
    expect(again.kingdoms.map((k) => k.name)).toEqual(kingdoms.map((k) => k.name));
  });
});

describe('names', () => {
  it('produces readable names for every culture', () => {
    for (const culture of CULTURES) {
      const rng = createRng(culture.id);
      for (let i = 0; i < 50; i++) {
        const n = makeName(culture, rng);
        expect(n).toMatch(/^[A-Z]/);
        expect(n).not.toMatch(/(.)\1\1/);
      }
    }
  });
});
