import { describe, expect, it } from 'vitest';
import { encodeFloat32 } from '../src/io/codec';
import { DEFAULT_PARAMS, NEW_MAP_PARAMS, SIZE_PRESETS, type MapParams } from '../src/gen/params';
import { generateWorld } from '../src/gen/world';
import { deserializeProject, serializeProject } from '../src/io/project';

/**
 * Opening a map: a small fault in the file must never cost the whole map. Everything wrong that can be put right is put
 * right, and `repairs` says what; a healthy file opens with no repairs at all.
 */
const params: MapParams = { seed: 'loader-repairs', width: 128, height: 88, waterRatio: 0.5, continents: 2, riverDensity: 1, kingdoms: 5, settlementDensity: 1.4 };

type F = Record<string, unknown> & {
  heights: string;
  settlements: Record<string, unknown>[];
  kingdoms: Record<string, unknown>[];
  houses?: Record<string, unknown>[];
  params: Record<string, unknown>;
  springs: unknown;
  biomeOverride: string;
};

const base = (async () => JSON.stringify(await serializeProject(generateWorld(params))))();
const fresh = async (): Promise<F> => JSON.parse(await base) as F;

const open = async (mutate: (f: F) => void | Promise<void>) => {
  const f = await fresh();
  await mutate(f);
  return deserializeProject(f);
};

describe('opening a map repairs small faults and says so', () => {
  it('a healthy file opens with nothing repaired', async () => {
    const r = await deserializeProject(await fresh());
    expect(r.repairs).toEqual([]);
    expect(r.world.political.kingdoms.length).toBeGreaterThan(2);
  });

  it('a settlement of an unknown kind becomes a village; one outside the map moves back in', async () => {
    const r = await open((f) => {
      f.settlements[0].kind = 'castle';
      f.settlements[1].x = 99999;
      f.settlements[1].y = -5;
    });
    expect(r.repairs.join(' ')).toMatch(/unknown kind became villages/);
    expect(r.repairs.join(' ')).toMatch(/outside the map were moved/);
    // Both are still there (the first one may sit on water and be dropped by the usual rules, but never refuses the file).
    expect(r.world.political.settlements.length).toBeGreaterThan(5);
  });

  it('repeated or missing settlement numbers are renumbered, never refused', async () => {
    const f = await fresh();
    const total = f.settlements.length;
    const id = f.settlements[1].id;
    f.settlements[2].id = id;
    delete f.settlements[3].id;
    const r = await deserializeProject(f);
    expect(r.repairs.join(' ')).toMatch(/missing or repeated number/);
    const ids = r.world.political.settlements.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(r.world.political.settlements.length).toBeGreaterThanOrEqual(total - 4); // none lost beyond those standing on water
  });

  it('realms with wrong numbers are renumbered by their place; one without a name or colour is kept', async () => {
    const r = await open((f) => {
      f.kingdoms[0].id = 7;
      delete f.kingdoms[1].name;
      f.kingdoms[2].color = 'blue';
      f.kingdoms[3] = 'broken' as unknown as Record<string, unknown>;
    });
    expect(r.world.political.kingdoms.map((k) => k.id)).toEqual(r.world.political.kingdoms.map((_, i) => i));
    expect(r.world.political.kingdoms[1].name).toBe('Unnamed realm');
    expect(r.world.political.kingdoms[3].name).toBe('Lost realm');
    expect(r.repairs.length).toBeGreaterThanOrEqual(3);
  });

  it('two realms claiming one capital: the second is kept without a seat', async () => {
    const r = await open((f) => {
      f.kingdoms[1].capital = f.kingdoms[0].capital;
    });
    expect(r.world.political.kingdoms[0].capital).toBeGreaterThanOrEqual(0);
    expect(r.world.political.kingdoms[1].capital).toBe(-1);
    expect(r.repairs.join(' ')).toMatch(/belongs to another realm/);
    const caps = r.world.political.settlements.filter((s) => s.kind === 'capital').map((s) => s.id);
    expect(new Set(caps).size).toBe(caps.length);
  });

  it('a few damaged cells of the heightmap are smoothed over; a wrecked map is still refused', async () => {
    const N = params.width * params.height;
    const w = generateWorld(params);
    const r = await open(async (f) => {
      const h = w.heights.slice();
      h[500] = NaN;
      h[501] = Infinity;
      f.heights = await encodeFloat32(h);
    });
    expect(Number.isFinite(r.world.heights[500])).toBe(true);
    expect(r.repairs.join(' ')).toMatch(/smoothed/);
    await expect(
      open(async (f) => {
        f.heights = await encodeFloat32(new Float32Array(N).fill(NaN));
      }),
    ).rejects.toThrow(/invalid values/);
  });

  it('damaged optional layers are dropped with a note instead of refusing the map', async () => {
    const r = await open((f) => {
      f.biomeOverride = 'not-compressed-data';
      f.claims = 'AAAA';
      f.springs = 'nope';
      f.houses = [{ id: 'x' }, null as unknown as Record<string, unknown>];
    });
    expect(r.repairs.join(' ')).toMatch(/painted biomes were damaged/);
    expect(r.repairs.join(' ')).toMatch(/painted realm borders were damaged/);
    expect(r.repairs.join(' ')).toMatch(/drawn rivers/);
    expect(r.repairs.join(' ')).toMatch(/Noble houses that were damaged/);
    // The realms got their houses again.
    expect((r.world.political.houses ?? []).length).toBeGreaterThan(3);
  });

  it('a cell list pointing off the map keeps its good entries', async () => {
    const r = await open((f) => {
      f.springs = [10, -4, 9e9, 'x', 99];
    });
    expect(r.world.springs).toEqual([10, 99]);
    expect(r.repairs.join(' ')).toMatch(/not on the map were dropped/);
  });

  it('more realms than the editor allows but within the file limits open whole', async () => {
    const f = await fresh();
    const extra = 70 - f.kingdoms.length;
    for (let i = 0; i < extra; i++) f.kingdoms.push({ id: f.kingdoms.length, name: `Extra ${i}`, culture: 'saxon', capital: -1, color: 0, expansion: 1 });
    const r = await deserializeProject(f);
    expect(r.world.political.kingdoms.length).toBe(70);
    expect(r.repairs).toEqual([]);
  });

  it('absurdly many realms are cut to the file limit and the user is told', async () => {
    const f = await fresh();
    for (let i = 0; i < 200; i++) f.kingdoms.push({ id: f.kingdoms.length, name: `Extra ${i}`, culture: 'saxon', capital: -1, color: 0, expansion: 1 });
    const r = await deserializeProject(f);
    expect(r.world.political.kingdoms.length).toBe(126);
    expect(r.repairs.join(' ')).toMatch(/only the first 126 were kept/);
  });

  it('a saved map is not touched by opening it: the repairs live in memory only', async () => {
    const f = await fresh();
    f.settlements[0].kind = 'castle';
    const before = JSON.stringify(f);
    await deserializeProject(f);
    expect(JSON.stringify(f)).toBe(before);
  });

  it('an area name drawn past the map’s edge is kept, brought back to the edge, and not repaired away', async () => {
    const r = await open((f) => {
      f.notes = { pins: [], texts: [{ id: 0, text: 'The Far Reach', pts: [[10, 10], [params.width + 40, 12], [-8, params.height + 9]], size: 5 }], grid: { type: 'none', km: 100 }, legend: false, decor: [] };
    });
    const t = r.world.notes!.texts[0];
    expect(t.pts).toEqual([[10, 10], [params.width, 12], [0, params.height]]);
    expect(r.repairs).toEqual([]);
  });

  it('maps from older versions open without a word: a capital the sea took, no houses, three-rank houses, no optional parts', async () => {
    const f = await fresh();
    f.kingdoms[0].capital = 987654; // the sea took it, and an older version left the number behind
    f.settlements.find((s) => s.kind === 'capital' && s.id !== f.kingdoms[1].capital)!.kind = 'town';
    delete f.houses;
    for (const k of ['notes', 'featureNames', 'lakeSeeds', 'style', 'sculpt', 'claims', 'locks', 'fiefClaims']) delete f[k];
    const r = await deserializeProject(f);
    expect(r.repairs).toEqual([]);
    expect(r.world.political.kingdoms[0].capital).toBe(-1);
    const g = await fresh();
    g.houses = g.houses!.map(({ tier, tierSet, ...h }, i) => ({ ...h, rank: i % 3 }));
    expect((await deserializeProject(g)).repairs).toEqual([]);
  });

  it('maps generated at the real sizes with the seeds the project tests with open with nothing repaired', async () => {
    for (const [seed, size] of [['winter-crown-1228', 'medium'], ['ember-vale-5894', 'medium']] as const) {
      const p = SIZE_PRESETS.find((s) => s.id === size)!;
      for (const extra of [{}, NEW_MAP_PARAMS]) {
        const w = generateWorld({ ...DEFAULT_PARAMS, seed, width: p.width, height: p.height, ...extra });
        const r = await deserializeProject(JSON.parse(JSON.stringify(await serializeProject(w, 'vintage'))));
        expect(r.repairs, `${seed} ${JSON.stringify(extra)}`).toEqual([]);
      }
    }
  }, 120_000);
});
