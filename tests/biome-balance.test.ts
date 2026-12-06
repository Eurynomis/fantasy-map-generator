import { describe, expect, it } from 'vitest';
import { B } from '../src/gen/biomes';
import { DEFAULT_PARAMS, NEW_MAP_PARAMS, THEMES, type MapParams } from '../src/gen/params';
import { rerollWorld } from '../src/gen/reroll';
import { generateWorld, type World } from '../src/gen/world';
import { parseProject, serializeProject } from '../src/io/project';
import { readHash, writeHash } from '../src/ui/url';

const SEEDS = ['winter-crown-1228', 'ember-vale-5894', 'frozen-spire-3221', 'a1', 'b2', 'c3', 'd4', 'e5'];
const mk = (seed: string, extra: Partial<MapParams> = {}): MapParams => ({ seed, ...DEFAULT_PARAMS, width: 384, height: 256, ...extra });

/** Share of land (not sea or lake) in each biome, summed over the seeds. */
function shares(params: (s: string) => MapParams): Record<number, number> {
  const count: Record<number, number> = {};
  let land = 0;
  for (const s of SEEDS) {
    for (const b of generateWorld(params(s)).biome) {
      if (b === B.OCEAN || b === B.LAKE) continue;
      land++;
      count[b] = (count[b] ?? 0) + 1;
    }
  }
  for (const k of Object.keys(count)) count[+k] /= land;
  return count;
}

describe('biome balance (climate model 2)', () => {
  const legacy = shares((s) => mk(s));
  const next = shares((s) => mk(s, NEW_MAP_PARAMS));

  it('the original model is still desert heavy (this is what model 2 fixes)', () => {
    expect(legacy[B.DESERT]).toBeGreaterThan(0.25);
    expect(legacy[B.GRASSLAND]).toBeLessThan(0.1);
  });

  it('desert is at most about 15% of the land on a Temperate map', () => {
    expect(next[B.DESERT]).toBeLessThan(0.15);
  });

  it('grassland takes a much larger share than before', () => {
    expect(next[B.GRASSLAND]).toBeGreaterThan(0.12);
    expect(next[B.GRASSLAND]).toBeGreaterThan(legacy[B.GRASSLAND] * 2);
  });

  it('a Desert Realm theme still makes a desert world', () => {
    const t = THEMES.find((x) => x.id === 'desert')!.tuning;
    const dry = shares((s) => mk(s, { ...NEW_MAP_PARAMS, tuning: t }));
    expect(dry[B.DESERT]).toBeGreaterThan(next[B.DESERT] * 1.8);
  });

  it('grassland sits between desert and savanna in the hot zone', () => {
    let hotGrass = 0;
    for (const s of SEEDS) {
      const w = generateWorld(mk(s, NEW_MAP_PARAMS));
      for (let c = 0; c < w.biome.length; c++) if (w.biome[c] === B.GRASSLAND && w.climate.temperature[c] >= 19) hotGrass++;
    }
    expect(hotGrass).toBeGreaterThan(200);
  });
});

describe('saved maps keep their climate', () => {
  const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.from(a as ArrayLike<number>).every((v, i) => v === b[i]);
  const roundTrip = async (w: World) => (await parseProject(JSON.stringify(await serializeProject(w, 'vintage')))).world;

  it('an older map reopens with the same biomes and is not upgraded', async () => {
    const w = generateWorld(mk('winter-crown-1228'));
    expect(w.params.climateModel).toBeUndefined();
    const back = await roundTrip(w);
    expect(back.params.climateModel).toBeUndefined();
    expect(same(back.biome, w.biome)).toBe(true);
  });

  it('a new map keeps model 2 through save and open', async () => {
    const w = generateWorld(mk('winter-crown-1228', NEW_MAP_PARAMS));
    const back = await roundTrip(w);
    expect(back.params.climateModel).toBe(2);
    expect(same(back.biome, w.biome)).toBe(true);
  });

  it('only Re-roll climate moves an older map to model 2', () => {
    const w = generateWorld(mk('winter-crown-1228'));
    const opts = { terrain: false, climate: false, realms: false, key: 'a' };
    expect(rerollWorld(w, { ...opts, terrain: true }).params.climateModel).toBeUndefined();
    expect(rerollWorld(w, { ...opts, realms: true }).params.climateModel).toBeUndefined();
    const c = rerollWorld(w, { ...opts, climate: true });
    expect(c.params.climateModel).toBe(2);
    expect(c.params.climateRoll).toBe(1);
  });

  it('the share link carries the model, and an older link stays on the original', () => {
    const p = mk('ember-vale-5894', NEW_MAP_PARAMS);
    expect(readHash(writeHash(p, 'vintage')).params?.climateModel).toBe(2);
    expect(readHash('#seed=ember-vale-5894&size=medium').params?.climateModel).toBeUndefined();
  });
});
