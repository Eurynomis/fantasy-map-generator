import { createRng } from '../core/random';
import { generateHeightmap } from './heightmap';
import { computeHydrology, type Hydrology } from './hydrology';
import { fbm, makeNoise } from './noise';
import type { MapParams } from './params';

/**
 * A generated world: the editable source data (params + heights) plus every
 * layer derived from it. Derived layers are always recomputable from the
 * source, which is what makes terrain editing and save files simple.
 */
export interface World {
  params: MapParams;
  heights: Float32Array;
  precip: Float32Array;
  hydro: Hydrology;
}

export function generateWorld(params: MapParams): World {
  const heights = generateHeightmap(params);
  return deriveWorld(params, heights);
}

/** Recompute everything that depends on the heightmap. */
export function deriveWorld(params: MapParams, heights: Float32Array): World {
  const { width: W, height: H } = params;
  const precip = basePrecipitation(params);
  const hydro = computeHydrology(heights, W, H, precip, params.riverDensity);
  return { params, heights, precip, hydro };
}

/** Phase 1 rainfall: smooth noise around 1.0. Replaced by the climate model in phase 2. */
function basePrecipitation(params: MapParams): Float32Array {
  const { width: W, height: H } = params;
  const noise = makeNoise(createRng(params.seed).fork('rain'));
  const out = new Float32Array(W * H);
  const s = 1 / H;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      out[y * W + x] = 1 + 0.6 * fbm(noise, x * s * 2.5, y * s * 2.5, 3);
    }
  }
  return out;
}
