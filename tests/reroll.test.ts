import { describe, expect, it } from 'vitest';
import { MapDoc } from '../src/edit/history';
import { applyBrush } from '../src/edit/terrain-tools';
import { B, NO_OVERRIDE } from '../src/gen/biomes';
import { OCEAN } from '../src/gen/hydrology';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { hasPaintedWork, rerollWorld } from '../src/gen/reroll';
import { generateWorld, rederiveWorld, type World } from '../src/gen/world';
import { deserializeProject, serializeProject } from '../src/io/project';

const params = { ...DEFAULT_PARAMS, seed: 'winter-crown-1228', width: 192, height: 128 };
const W = params.width;
const base = generateWorld(params);
const opts = (o: Partial<{ terrain: boolean; climate: boolean; realms: boolean; keep: boolean | undefined; key: string }> = {}) => ({ terrain: true, climate: false, realms: false, key: 'a', ...o });

const seaMask = (w: World) => Uint8Array.from(w.heights, (h) => (h < 0 ? 1 : 0));
const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.from(a as ArrayLike<number>).every((v, i) => v === b[i]);
const changedLand = (a: World, b: World) => {
  let n = 0;
  for (let i = 0; i < a.heights.length; i++) if (a.heights[i] >= 0 && a.heights[i] !== b.heights[i]) n++;
  return n;
};

describe('re-roll terrain on this coastline', () => {
  it('keeps every coast and island exactly, in heights and in the derived sea', () => {
    const next = rerollWorld(base, opts());
    expect(same(seaMask(next), seaMask(base))).toBe(true);
    // Sea floor untouched.
    for (let i = 0; i < base.heights.length; i++) if (base.heights[i] < 0) expect(next.heights[i]).toBe(base.heights[i]);
    // The ocean the hydrology finds is the same cell for cell.
    const ocean = (w: World) => Uint8Array.from(w.hydro.water, (v) => (v === OCEAN ? 1 : 0));
    expect(same(ocean(next), ocean(base))).toBe(true);
  });

  it('really redraws the inland: most land heights move, with the same sort of spread of heights', () => {
    const next = rerollWorld(base, opts());
    let land = 0;
    for (const h of base.heights) if (h >= 0) land++;
    expect(changedLand(base, next)).toBeGreaterThan(land * 0.8);
    const a = Float32Array.from(base.heights.filter((h) => h >= 0)).sort();
    const b = Float32Array.from(next.heights.filter((h) => h >= 0)).sort();
    // The usual spread of a generated map (median, upper decile and peak), not the old map's own heights.
    const at = (x: Float32Array, q: number) => x[Math.floor(q * (x.length - 1))];
    expect(at(b, 0.5)).toBeCloseTo(at(a, 0.5), 1);
    expect(Math.abs(at(b, 0.9) - at(a, 0.9))).toBeLessThan(0.15);
    expect(b[b.length - 1]).toBe(1);
    // A different key is a different roll; the same key repeats.
    expect(same(rerollWorld(base, opts({ key: 'b' })).heights, next.heights)).toBe(false);
    expect(same(rerollWorld(base, opts()).heights, next.heights)).toBe(true);
  });

  it('keeps towns and realms (and their names) unless asked, and re-founds them when asked', () => {
    const kept = rerollWorld(base, opts());
    expect(kept.political.settlements.map((s) => [s.id, s.name, s.x, s.y])).toEqual(base.political.settlements.map((s) => [s.id, s.name, s.x, s.y]));
    expect(kept.political.kingdoms.map((k) => k.name)).toEqual(base.political.kingdoms.map((k) => k.name));
    const fresh = rerollWorld(base, opts({ realms: true }));
    expect(fresh.political.kingdoms.map((k) => k.name)).not.toEqual(base.political.kingdoms.map((k) => k.name));
  });

  it('climate: new latitudes and biomes; terrain only: the climate stays', () => {
    const terrainOnly = rerollWorld(base, opts());
    expect(terrainOnly.climate.latTop).toBe(base.climate.latTop);
    const c = rerollWorld(base, opts({ terrain: false, climate: true }));
    expect(c.params.climateRoll).toBe(1);
    expect(c.climate.latTop).not.toBe(base.climate.latTop);
    expect(same(c.heights, base.heights)).toBe(true);
    expect(same(c.biome, base.biome)).toBe(false);
    expect(rerollWorld(c, opts({ terrain: false, climate: true })).params.climateRoll).toBe(2);
  });

  it('keeps what the user painted, drew, pinned and named', () => {
    const w = structuredClone(base);
    for (let i = 0; i < 40; i++) w.biomeOverride[(60 + (i % 5)) * W + 90 + Math.floor(i / 5)] = B.DESERT;
    w.notes = { ...(w.notes ?? { pins: [], texts: [], grid: { mode: 'none', km: 100 }, legend: false, decor: [] }), pins: [{ id: 1, kind: 'ruins', x: 50, y: 50, name: 'Old ruin', note: 'n' }] } as World['notes'];
    w.featureNames = [{ kind: 'range', x: 80, y: 40, name: 'My Range' }];
    w.springs = [70 * W + 95];
    const next = rerollWorld(w, opts({ climate: true }));
    expect(same(next.biomeOverride, w.biomeOverride)).toBe(true);
    expect(next.notes?.pins[0].name).toBe('Old ruin');
    expect(next.featureNames?.[0].name).toBe('My Range');
    expect(next.springs).toEqual(w.springs);
  });

  it('keeps hand-shaped ground exactly, with the new ground blending in around it', () => {
    const doc = new MapDoc(structuredClone(base));
    // Find inland land and raise a hill by brush, through the history so it is marked as shaped.
    let cx = 0;
    let cy = 0;
    for (let c = 0; c < doc.world.heights.length; c++) if (doc.world.heights[c] > 0.2) { cx = c % W; cy = (c - cx) / W; break; }
    doc.begin();
    for (let i = 0; i < 10; i++) applyBrush(doc.world.heights, W, params.height, cx, cy, 6, 1, 'raise');
    doc.commit('Raise', { rederive: true });
    const w = doc.world;
    expect(w.sculpt?.[cy * W + cx]).toBe(1);
    const next = rerollWorld(w, opts());
    expect(next.heights[cy * W + cx]).toBe(w.heights[cy * W + cx]);
    // Far from the hill the ground did change.
    expect(changedLand(w, next)).toBeGreaterThan(1000);
  });

  it('is one undo step that restores the old ground, and a second press can follow', () => {
    const doc = new MapDoc(structuredClone(base));
    const before = doc.world.heights.slice();
    const first = rerollWorld(doc.world, opts());
    doc.replace(first, 'Re-roll terrain', { edited: true, sculpt: false });
    expect(doc.world.sculpt).toBeUndefined(); // generated ground is not "hand-shaped"
    const second = rerollWorld(doc.world, opts({ key: 'b' }));
    doc.replace(second, 'Re-roll terrain', { edited: true, sculpt: false });
    expect(same(doc.world.heights, second.heights)).toBe(true);
    expect(doc.undo()).toBe(true);
    expect(same(doc.world.heights, first.heights)).toBe(true);
    expect(doc.undo()).toBe(true);
    expect(same(doc.world.heights, before)).toBe(true);
    expect(doc.canUndo).toBe(false);
  });

  it('undoing a hand edit also forgets that it was hand-shaped', () => {
    const doc = new MapDoc(structuredClone(base));
    doc.begin();
    applyBrush(doc.world.heights, W, params.height, 90, 60, 6, 1, 'raise');
    doc.commit('Raise', { rederive: true });
    expect(doc.world.sculpt?.some((v) => v)).toBe(true);
    doc.undo();
    expect(doc.world.sculpt?.some((v) => v) ?? false).toBe(false);
    doc.redo();
    expect(doc.world.sculpt?.some((v) => v)).toBe(true);
  });

  it('the shaped-by-hand mask and the climate roll survive saving', async () => {
    const doc = new MapDoc(structuredClone(base));
    doc.begin();
    applyBrush(doc.world.heights, W, params.height, 90, 60, 6, 1, 'raise');
    doc.commit('Raise', { rederive: true });
    const rolled = rerollWorld(doc.world, opts({ climate: true }));
    const back = (await deserializeProject(JSON.parse(JSON.stringify(await serializeProject(rolled))))).world;
    expect(back.params.climateRoll).toBe(1);
    expect(same(back.sculpt ?? [], rolled.sculpt ?? [])).toBe(true);
    expect(same(back.heights, rolled.heights)).toBe(true);
    // A map never shaped by hand writes no mask at all (older files stay byte-compatible).
    expect('sculpt' in (await serializeProject(base))).toBe(false);
    expect(rederiveWorld(rolled).sculpt).toBe(rolled.sculpt);
  });
});

describe('Keep what I painted', () => {
  const painted = () => {
    const doc = new MapDoc(structuredClone(base));
    for (let i = 0; i < 40; i++) doc.world.biomeOverride[(60 + (i % 5)) * W + 90 + Math.floor(i / 5)] = B.DESERT;
    doc.begin();
    applyBrush(doc.world.heights, W, params.height, 90, 60, 6, 1, 'raise');
    doc.commit('Raise', { rederive: true });
    doc.world.springs = [70 * W + 95];
    doc.world.notes = { ...(doc.world.notes ?? { pins: [], texts: [], grid: { mode: 'none', km: 100 }, legend: false, decor: [] }), pins: [{ id: 1, kind: 'ruins', x: 50, y: 50, name: 'Old ruin', note: '' }] } as World['notes'];
    return doc;
  };

  it('on (and by default): painted biomes and hand-shaped ground stay', () => {
    const doc = painted();
    for (const keep of [undefined, true]) {
      const next = rerollWorld(doc.world, opts({ keep }));
      expect(same(next.biomeOverride, doc.world.biomeOverride)).toBe(true);
      expect(same(next.sculpt ?? [], doc.world.sculpt ?? [])).toBe(true);
    }
  });

  it('off: both are cleared and the ground is drawn again, but rivers, pins and the coast stay', () => {
    const doc = painted();
    const w = doc.world;
    expect(hasPaintedWork(w)).toBe(true);
    const next = rerollWorld(w, opts({ keep: false }));
    expect(next.biomeOverride.every((v) => v === NO_OVERRIDE)).toBe(true);
    expect(next.sculpt).toBeUndefined();
    expect(hasPaintedWork(next)).toBe(false);
    // The hand-raised hill is no longer protected, so it changed with the rest.
    expect(next.heights[60 * W + 90]).not.toBe(w.heights[60 * W + 90]);
    expect(next.springs).toEqual(w.springs);
    expect(next.notes?.pins[0].name).toBe('Old ruin');
    expect(same(seaMask(next), seaMask(w))).toBe(true);
  });

  it('off is one undo step that brings back the painted biomes and the shaped-ground mask', () => {
    const doc = painted();
    const w = doc.world;
    const biome = w.biomeOverride.slice();
    const sculpt = w.sculpt!.slice();
    const heights = w.heights.slice();
    doc.replace(rerollWorld(w, opts({ keep: false })), 'Re-roll terrain', { edited: true, sculpt: false, clearSculpt: true });
    expect(doc.world.sculpt).toBeUndefined();
    expect(doc.world.biomeOverride.every((v) => v === NO_OVERRIDE)).toBe(true);
    expect(doc.undo()).toBe(true);
    expect(same(doc.world.biomeOverride, biome)).toBe(true);
    expect(same(doc.world.sculpt ?? [], sculpt)).toBe(true);
    expect(same(doc.world.heights, heights)).toBe(true);
    doc.redo();
    expect(doc.world.sculpt).toBeUndefined();
  });

  it('Clear painted biomes (the tool\'s button) is one undo step on the whole map', () => {
    const doc = painted();
    const biome = doc.world.biomeOverride.slice();
    doc.begin();
    doc.world.biomeOverride.fill(NO_OVERRIDE);
    expect(doc.commit('Clear painted biomes', { rederive: true })).toBe(true);
    expect(hasPaintedWork({ ...doc.world, sculpt: undefined })).toBe(false);
    doc.undo();
    expect(same(doc.world.biomeOverride, biome)).toBe(true);
  });
});
