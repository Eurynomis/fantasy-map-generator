import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { B } from '../src/gen/biomes';
import { DEFAULT_PARAMS, normalizeTuning, THEMES, type Tuning } from '../src/gen/params';
import { rerollWorld } from '../src/gen/reroll';
import { generateWorld, type World } from '../src/gen/world';
import { VINTAGE, VIVID, volcanicSymbols } from '../src/render/style';
import { deserializeProject, serializeProject } from '../src/io/project';

const hashWorld = (w: World) => {
  const h = createHash('sha256');
  for (const a of [w.heights, w.climate.temperature, w.climate.precip, w.climate.moisture, w.hydro.flux, w.hydro.water, w.biome]) h.update(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
  return h.digest('hex');
};

const params = { ...DEFAULT_PARAMS, seed: 'winter-crown-1228', width: 192, height: 128 };
const base = generateWorld(params);
const roll = (tuning: Tuning | undefined, o: { terrain?: boolean; climate?: boolean } = {}) =>
  rerollWorld(base, { terrain: o.terrain ?? true, climate: o.climate ?? false, realms: false, key: 'k1', tuning });
const landCells = (w: World) => w.heights.reduce((n, h) => n + (h >= 0 ? 1 : 0), 0);
const mean = (w: World, a: Float32Array) => {
  let s = 0;
  let n = 0;
  for (let i = 0; i < a.length; i++) if (w.heights[i] >= 0) (s += a[i]), n++;
  return s / n;
};
const count = (w: World, ids: number[]) => w.biome.reduce((n, b) => n + (ids.includes(b) ? 1 : 0), 0);

describe('tuning: neutral is an exact no-op', () => {
  it('a map without tuning derives byte-identical layers to the original generator', () => {
    // Hash taken from the generator before the sliders existed (seed winter-crown-1228, Medium).
    const medium = generateWorld({ ...DEFAULT_PARAMS, seed: 'winter-crown-1228' });
    expect(hashWorld(medium)).toBe('ba7f58f1f78f9e8c5f47b4734b32f95c3f780f0e9cb1c1942903ed523cb7c96f');
  });

  it('all-zero sliders normalise away, so rolling with them equals rolling without', () => {
    expect(normalizeTuning({ mountains: 0, ruggedness: 0, forest: 0 })).toBeUndefined();
    const a = rerollWorld(base, { terrain: true, climate: false, realms: false, key: 'k1' });
    const b = roll({ mountains: 0, temperature: 0 });
    expect(hashWorld(b)).toBe(hashWorld(a));
    expect(b.params.tuning).toBeUndefined();
  });
});

describe('tuning: each slider moves its metric the right way', () => {
  it('keeps every coast exact at both extremes of every terrain slider', () => {
    const sea = (w: World) => Array.from(w.heights, (h) => (h < 0 ? 1 : 0)).join('');
    const ref = sea(base);
    for (const t of [{ mountains: 1, ruggedness: 1 }, { mountains: -1, ruggedness: -1 }, { direction: 'ns' as const }, { direction: 'ew' as const, volcanic: true }]) {
      const w = roll(t);
      expect(sea(w)).toBe(ref);
      for (const h of w.heights) expect(Number.isFinite(h)).toBe(true);
      expect(landCells(w)).toBe(landCells(base));
    }
  });

  it('mountain amount changes how much high ground there is', () => {
    const high = (w: World) => w.heights.reduce((n, h) => n + (h > 0.45 ? 1 : 0), 0);
    const few = high(roll({ mountains: -1 }));
    const mid = high(roll(undefined));
    const many = high(roll({ mountains: 1 }));
    expect(few).toBeLessThan(mid);
    expect(many).toBeGreaterThan(mid);
  });

  it('ruggedness lifts and flattens the ground', () => {
    const m = (t: number) => mean(roll({ ruggedness: t }), roll({ ruggedness: t }).heights);
    expect(m(1)).toBeGreaterThan(m(-1));
  });

  it('temperature shifts every land cell by the offset', () => {
    const cold = roll({ temperature: -1 }, { terrain: false });
    const hot = roll({ temperature: 1 }, { terrain: false });
    expect(mean(hot, hot.climate.temperature) - mean(cold, cold.climate.temperature)).toBeCloseTo(20, 1);
    expect(count(hot, [B.GLACIER, B.TUNDRA])).toBeLessThan(count(cold, [B.GLACIER, B.TUNDRA]));
  });

  it('moisture wets and dries the land, and turns desert into green', () => {
    const dry = roll({ moisture: -1 }, { terrain: false });
    const wet = roll({ moisture: 1 }, { terrain: false });
    expect(mean(wet, wet.climate.moisture)).toBeGreaterThan(mean(dry, dry.climate.moisture));
    expect(count(dry, [B.DESERT])).toBeGreaterThan(count(wet, [B.DESERT]));
  });

  it('river slider changes the number of river cells and lakes', () => {
    const rivers = (w: World) => w.hydro.flux.reduce((n, f) => n + (f >= w.hydro.riverThreshold ? 1 : 0), 0);
    const few = roll({ rivers: -1 }, { terrain: false });
    const many = roll({ rivers: 1 }, { terrain: false });
    expect(rivers(many)).toBeGreaterThan(rivers(few));
    expect(many.hydro.lakes.length).toBeGreaterThanOrEqual(few.hydro.lakes.length);
  });

  it('forest slider turns grass into forest and back', () => {
    const forest = (w: World) => count(w, [B.TEMPERATE_FOREST, B.TEMPERATE_RAINFOREST, B.TROPICAL_FOREST, B.RAINFOREST]);
    const sparse = roll({ forest: -1 }, { terrain: false });
    const dense = roll({ forest: 1 }, { terrain: false });
    expect(forest(dense)).toBeGreaterThan(forest(sparse));
  });

  it('direction stretches ranges: N–S ranges change faster across than along, E–W the opposite', () => {
    // Mean |slope| across the map's x vs y direction, over the land.
    const aniso = (w: World) => {
      const { width: Wd, height: Hd } = w.params;
      let gx = 0;
      let gy = 0;
      for (let y = 1; y < Hd - 1; y++)
        for (let x = 1; x < Wd - 1; x++) {
          const c = y * Wd + x;
          if (w.heights[c] < 0 || w.heights[c + 1] < 0 || w.heights[c + Wd] < 0) continue;
          gx += Math.abs(w.heights[c + 1] - w.heights[c]);
          gy += Math.abs(w.heights[c + Wd] - w.heights[c]);
        }
      return gx / gy;
    };
    const any = aniso(roll(undefined));
    expect(aniso(roll({ direction: 'ns' }))).toBeGreaterThan(any * 1.08);
    expect(aniso(roll({ direction: 'ew' }))).toBeLessThan(any / 1.08);
  });

  it('the climate slider applies even when the climate box is not ticked (terrain false, climate false)', () => {
    const hot = roll({ temperature: 1 }, { terrain: false, climate: false });
    expect(hot.params.climateRoll).toBeUndefined();
    expect(mean(hot, hot.climate.temperature)).toBeGreaterThan(mean(base, base.climate.temperature) + 9);
  });
});

describe('tuning: saved with the project', () => {
  const roundTrip = async (o: unknown) => (await deserializeProject(JSON.parse(JSON.stringify(o)))).world;

  it('round-trips, and old files without it load untuned', async () => {
    const w = roll({ mountains: 0.5, direction: 'ns', volcanic: true, forest: -0.3 });
    expect((await roundTrip(await serializeProject(w))).params.tuning).toEqual({ mountains: 0.5, direction: 'ns', volcanic: true, forest: -0.3 });
    expect((await roundTrip(await serializeProject(base))).params.tuning).toBeUndefined();
  });

  it('clamps nonsense and ignores junk instead of failing', async () => {
    const o = JSON.parse(JSON.stringify(await serializeProject(roll({ mountains: 0.5 }))));
    o.params.tuning = { mountains: 99, moisture: 'wet', direction: 'up', volcanic: 'yes', bogus: 1 };
    expect((await roundTrip(o)).params.tuning).toEqual({ mountains: 1 });
    o.params.tuning = 'oops';
    expect((await roundTrip(o)).params.tuning).toBeUndefined();
  });
});

describe('themes and dark volcanic rock', () => {
  it('Volcanic has many tall mountains in dark rock; Temperate is the neutral middle', () => {
    const v = THEMES.find((t) => t.id === 'volcanic')!.tuning;
    expect(v.volcanic).toBe(true);
    expect(v.mountains!).toBeGreaterThan(0.5);
    expect(normalizeTuning(THEMES.find((t) => t.id === 'temperate')!.tuning)).toBeUndefined();
    expect(THEMES.map((t) => t.id)).toEqual(['temperate', 'frozen', 'desert', 'tropical', 'volcanic']);
  });

  it('highlands are darker in both looks when volcanic, and the lowlands are not touched', () => {
    const plain = base;
    const dark = { ...base, params: { ...base.params, tuning: { volcanic: true } } } as World;
    const lum = (c: number[]) => c[0] + c[1] + c[2];
    for (const style of [VINTAGE, VIVID]) {
      let high = -1;
      let low = -1;
      for (let c = 0; c < base.heights.length; c++) {
        if (high < 0 && base.heights[c] > 0.5 && base.biome[c] !== B.GLACIER && base.climate.temperature[c] > 0) high = c;
        if (low < 0 && base.heights[c] > 0.05 && base.heights[c] < 0.2) low = c;
      }
      expect(high).toBeGreaterThan(-1);
      expect(lum(style.landColor(dark, high, 'biome') as number[])).toBeLessThan(lum(style.landColor(plain, high, 'biome') as number[]) - 40);
      expect(style.landColor(dark, low, 'biome')).toEqual(style.landColor(plain, low, 'biome'));
    }
  });

  it('the glyph colours darken the rock only', () => {
    for (const style of [VINTAGE, VIVID]) {
      const s = style.symbols!;
      const d = volcanicSymbols(s);
      expect(d.paper).not.toBe(s.paper);
      expect(d.paperLow).not.toBe(s.paperLow);
      expect(d.rockShade).not.toBe(s.rockShade);
      expect(d.ink).toBe(s.ink);
      expect(d.snow).toBe(s.snow);
      expect(d.trees).toBe(s.trees);
    }
  });
});

describe('re-roll does not depend on the previous re-roll', () => {
  const high = (w: World) => w.heights.reduce((n, h) => n + (h > 0.45 ? 1 : 0), 0);
  const go = (w: World, tuning: Tuning | undefined) => rerollWorld(w, { terrain: true, climate: false, realms: false, key: 'same', tuning: tuning ?? {} });

  it('fewer mountains, then back to middle, brings the mountains back (same result as from the start)', () => {
    const flat = go(base, { mountains: -1 });
    expect(high(flat)).toBeLessThan(high(go(base, undefined)) / 3);
    const back = go(flat, undefined);
    expect(Array.from(back.heights)).toEqual(Array.from(go(base, undefined).heights));
    // And with the sliders that also reshape heights.
    const t = { mountains: 0.6, ruggedness: 0.8, direction: 'ns' as const };
    expect(Array.from(go(go(go(base, { ruggedness: -1, mountains: -1 }), { ruggedness: 1 }), t).heights)).toEqual(Array.from(go(base, t).heights));
  });

  it('a drawn map that is flat everywhere still gets a normal amount of mountains at middle', () => {
    const flat = { ...base, heights: Float32Array.from(base.heights, (h) => (h >= 0 ? 0.05 : h)) } as World;
    const n = high(go(flat, undefined));
    const ref = high(go(base, undefined));
    expect(n).toBeGreaterThan(ref * 0.5);
    expect(n).toBeLessThan(ref * 1.6);
    expect(Array.from(go(flat, undefined).heights)).toEqual(Array.from(go(base, undefined).heights));
  });
});
