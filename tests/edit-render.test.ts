import { describe, expect, it } from 'vitest';
import { B } from '../src/gen/biomes';
import { LAND } from '../src/gen/hydrology';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { generateWorld, rederiveWorld } from '../src/gen/world';
import { MapDoc } from '../src/edit/history';
import { BrushStroke, paintBiome } from '../src/edit/terrain-tools';
import { buildToAdopt } from '../src/render/build-cache';
import { buildRender } from '../src/render/build';
import { VINTAGE } from '../src/render/style';
import { buildSymbols } from '../src/render/symbols';
import { GLYPHS } from '../src/render/glyphs';

const params = { ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 288, height: 192 };

/** An open, flat, non-forest inland spot. */
function openSpot(w: ReturnType<typeof generateWorld>) {
  const W = w.params.width;
  for (let y = 20; y < w.params.height - 20; y++)
    for (let x = 20; x < W - 20; x++) {
      let ok = true;
      for (let dy = -5; dy <= 5 && ok; dy++)
        for (let dx = -5; dx <= 5 && ok; dx++) {
          const c = (y + dy) * W + x + dx;
          if (w.hydro.water[c] !== LAND || w.heights[c] > 0.15 || [B.TAIGA, B.TEMPERATE_FOREST, B.TEMPERATE_RAINFOREST, B.TROPICAL_FOREST, B.RAINFOREST].includes(w.biome[c] as never) || w.hydro.riverId[c] >= 0) ok = false;
        }
      if (ok) return [x, y] as const;
    }
  throw new Error('no open spot');
}

describe('editing a generated map', () => {
  it('never shows the build made for the world before an edit made in place (biome paint)', () => {
    const world = generateWorld(params);
    const doc = new MapDoc(world);
    const cache = new WeakMap([[world, buildRender(world, VINTAGE, 'biome')]]);
    // The map is on screen with that build.
    expect(buildToAdopt(cache, null, doc.world)).toBe(cache.get(world));
    const [x, y] = openSpot(world);
    doc.begin();
    paintBiome(doc.world.biomeOverride, doc.world.biome, doc.world.hydro.water, params.width, params.height, x, y, 6, B.TEMPERATE_FOREST);
    expect(doc.commit('Paint biome')).toBe(true);
    // Same world object, edited: the cached build is out of date and must not come back.
    expect(doc.world).toBe(world);
    expect(buildToAdopt(cache, world, doc.world) === null).toBe(true);
  });

  it('puts trees on forest painted onto open ground', () => {
    const world = generateWorld(params);
    const [x, y] = openSpot(world);
    paintBiome(world.biomeOverride, world.biome, world.hydro.water, params.width, params.height, x, y, 6, B.TEMPERATE_FOREST);
    const l = buildSymbols(world).lod(0);
    let trees = 0;
    for (let i = 0; i < l.n; i++) if (['broadleaf', 'conifer'].includes(GLYPHS[l.g[i]].kind) && Math.hypot(l.x[i] - x, l.y[i] - y) < 5) trees++;
    expect(trees).toBeGreaterThan(3);
  });

  it('shows land raised by one stroke on the plains as hills', () => {
    // The spot where the bug was seen in the app (desert plains, Medium map).
    const world = generateWorld({ ...params, width: 576, height: 384 });
    const [x, y] = [202, 251];
    // The tool's defaults (size 8, strength 0.5), dragged across about 35 cells as in the app.
    const s = new BrushStroke(world.heights, 576, 384, 'raise', 8, 0.5, world.hydro.water, world.hydro.filled);
    for (let dx = -17; dx <= 17; dx += 0.8) s.dab(x + dx, y);
    const raised = rederiveWorld(world);
    for (const level of [0, 1] as const) {
      const l = buildSymbols(raised).lod(level);
      let hills = 0;
      for (let i = 0; i < l.n; i++) if (GLYPHS[l.g[i]].kind === 'hill' && Math.abs(l.x[i] - x) < 20 && Math.abs(l.y[i] - y) < 8) hills++;
      expect(hills, `level ${level}`).toBeGreaterThanOrEqual(6);
    }
  });

  it('does not sprinkle many more hills over a map nobody edited', () => {
    const world = generateWorld({ ...params, width: 576, height: 384 });
    const stats = buildSymbols(world).stats;
    // Hills on the untouched Medium test map before this change: 1580; now about 1690 (allow 10%).
    expect(stats.hills).toBeLessThan(1740);
  });
});
