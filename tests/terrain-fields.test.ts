import { describe, expect, it } from 'vitest';
import { applyBrush } from '../src/edit/terrain-tools';
import { LAND, OCEAN } from '../src/gen/hydrology';
import type { MapParams } from '../src/gen/params';
import { generateWorld } from '../src/gen/world';
import { STYLES } from '../src/render/style';
import { prepareTerrain, updateTerrainFields } from '../src/render/terrain';

const params: MapParams = { seed: 'fields', width: 220, height: 150, waterRatio: 0.55, continents: 2, riverDensity: 1, kingdoms: 3, settlementDensity: 1 };

describe('regional terrain field update (brush preview)', () => {
  for (const style of STYLES) {
    it(`matches a full recompute exactly (${style.id})`, () => {
      const w = generateWorld(params);
      const W = params.width;
      const f = prepareTerrain(w, style, 'biome');
      // A few dabs across the coast, as the brush preview does (land/sea flips included).
      let rect = { x0: W, y0: params.height, x1: 0, y1: 0 };
      for (const [x, y, mode] of [[60, 70, 'raise'], [64, 73, 'raise'], [150, 40, 'lower'], [5, 5, 'raise']] as const) {
        const r = applyBrush(w.heights, W, params.height, x, y, 7, 1, mode);
        rect = { x0: Math.min(rect.x0, r.x0), y0: Math.min(rect.y0, r.y0), x1: Math.max(rect.x1, r.x1), y1: Math.max(rect.y1, r.y1) };
        for (let yy = r.y0; yy <= r.y1; yy++)
          for (let xx = r.x0; xx <= r.x1; xx++) {
            const c = yy * W + xx;
            if (w.heights[c] < 0 && w.hydro.water[c] === LAND) w.hydro.water[c] = OCEAN;
            else if (w.heights[c] >= 0 && w.hydro.water[c] === OCEAN) w.hydro.water[c] = LAND;
          }
        updateTerrainFields(f, w, style, 'biome', r);
      }
      const full = prepareTerrain(w, style, 'biome');
      for (const k of ['wet', 'lakeMask', 'isLand', 'col', 'shade'] as const) {
        const a = f[k];
        const b = full[k];
        let worst = 0;
        for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
        expect(worst, k).toBeLessThan(1e-5);
      }
    });
  }
});
