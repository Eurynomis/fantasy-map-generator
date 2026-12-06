import { createRng } from '../core/random';
import type { Climate } from './climate';
import { LAKE, OCEAN, type Hydrology } from './hydrology';
import { fbm, makeNoise } from './noise';
import type { MapParams } from './params';

export const B = {
  OCEAN: 0,
  LAKE: 1,
  GLACIER: 2,
  TUNDRA: 3,
  TAIGA: 4,
  STEPPE: 5,
  GRASSLAND: 6,
  TEMPERATE_FOREST: 7,
  TEMPERATE_RAINFOREST: 8,
  DESERT: 9,
  SAVANNA: 10,
  TROPICAL_FOREST: 11,
  RAINFOREST: 12,
  WETLAND: 13,
  ALPINE: 14,
} as const;
export type BiomeId = (typeof B)[keyof typeof B];

export interface BiomeInfo {
  id: BiomeId;
  name: string;
  /** 0…1 how attractive for settlement. */
  habitability: number;
  /** Travel cost multiplier, used for kingdom expansion. */
  cost: number;
}

export const BIOMES: BiomeInfo[] = [
  { id: B.OCEAN, name: 'Ocean', habitability: 0, cost: 10 },
  { id: B.LAKE, name: 'Lake', habitability: 0, cost: 5 },
  { id: B.GLACIER, name: 'Glacier', habitability: 0, cost: 6 },
  { id: B.TUNDRA, name: 'Tundra', habitability: 0.12, cost: 2 },
  { id: B.TAIGA, name: 'Taiga', habitability: 0.35, cost: 1.6 },
  { id: B.STEPPE, name: 'Steppe', habitability: 0.5, cost: 1.1 },
  { id: B.GRASSLAND, name: 'Grassland', habitability: 1, cost: 1 },
  { id: B.TEMPERATE_FOREST, name: 'Temperate forest', habitability: 0.8, cost: 1.3 },
  { id: B.TEMPERATE_RAINFOREST, name: 'Temperate rainforest', habitability: 0.5, cost: 1.7 },
  { id: B.DESERT, name: 'Desert', habitability: 0.08, cost: 2.2 },
  { id: B.SAVANNA, name: 'Savanna', habitability: 0.7, cost: 1.1 },
  { id: B.TROPICAL_FOREST, name: 'Tropical forest', habitability: 0.6, cost: 1.5 },
  { id: B.RAINFOREST, name: 'Rainforest', habitability: 0.35, cost: 2.2 },
  { id: B.WETLAND, name: 'Wetland', habitability: 0.25, cost: 2.6 },
  { id: B.ALPINE, name: 'Alpine', habitability: 0.06, cost: 3.5 },
];

/**
 * Whittaker-style classification from temperature and moisture, with
 * altitude overrides (alpine rock, glaciers) and wetlands on flat, wet,
 * river-fed lowlands.
 */
/** Value in a biome-override array meaning "no override". */
export const NO_OVERRIDE = 255;

export function classifyBiomes(
  params: MapParams,
  heights: Float32Array,
  climate: Climate,
  hydro: Hydrology,
  override?: Uint8Array,
  /** World.locks: where set above 1, the biome the area was locked with. */
  locks?: Uint8Array,
): Uint8Array {
  const { width: W, height: H } = params;
  const N = W * H;
  const out = new Uint8Array(N);
  const noise = makeNoise(createRng(params.seed).fork('biome-noise'));
  const s = 1 / H;
  const T = hydro.riverThreshold;
  const forest = params.tuning?.forest ?? 0;
  const v2 = params.climateModel === 2;

  for (let c = 0; c < N; c++) {
    if (hydro.water[c] === OCEAN) {
      out[c] = B.OCEAN;
      continue;
    }
    if (hydro.water[c] === LAKE) {
      out[c] = B.LAKE;
      continue;
    }
    const h = heights[c];
    const t = climate.temperature[c];
    const m = climate.moisture[c];
    const x = c % W;
    const y = (c - x) / W;
    const jitter = fbm(noise, x * s * 9, y * s * 9, 2) * 0.08;

    let b: BiomeId;
    if (t < -9) b = B.GLACIER;
    else if (h > 0.68 + jitter) b = t < -2 ? B.GLACIER : B.ALPINE;
    else if (t < -2) b = B.TUNDRA;
    else if (t < 5) b = m + jitter < 0.22 ? B.TUNDRA : B.TAIGA;
    else if (t < 19) {
      const mm = m + jitter;
      // Model 2: a narrower dry end and a broader band of grassland before the forest begins.
      b = v2
        ? mm < 0.1 ? B.DESERT : mm < 0.22 ? B.STEPPE : mm < 0.55 - forest * 0.2 ? B.GRASSLAND : mm < 0.8 ? B.TEMPERATE_FOREST : B.TEMPERATE_RAINFOREST
        : mm < 0.13 ? B.DESERT : mm < 0.27 ? B.STEPPE : mm < 0.45 - forest * 0.2 ? B.GRASSLAND : mm < 0.78 ? B.TEMPERATE_FOREST : B.TEMPERATE_RAINFOREST;
    } else {
      const mm = m + jitter;
      // Model 2: a band of tropical grassland between the desert and the savanna.
      b = v2
        ? mm < 0.14 ? B.DESERT : mm < 0.26 ? B.GRASSLAND : mm < 0.4 - forest * 0.15 ? B.SAVANNA : mm < 0.68 ? B.TROPICAL_FOREST : B.RAINFOREST
        : mm < 0.2 ? B.DESERT : mm < 0.38 - forest * 0.15 ? B.SAVANNA : mm < 0.68 ? B.TROPICAL_FOREST : B.RAINFOREST;
    }

    // Wetlands: low, flat ground that is wet or soaked by a large river nearby.
    if (h < 0.07 && t > 0 && b !== B.DESERT && b !== B.GLACIER) {
      let riverNear = 0;
      let lakeNear = false;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const n = ny * W + nx;
          if (hydro.water[n] === LAKE) lakeNear = true;
          else if (hydro.water[n] !== OCEAN) riverNear = Math.max(riverNear, hydro.flux[n] / T);
        }
      }
      const wet = m + (riverNear > 4 ? 0.25 : riverNear > 1.5 ? 0.12 : 0) + (lakeNear ? 0.2 : 0);
      if (wet > (v2 ? 0.8 : 0.72) && fbm(noise, x * s * 14 + 40, y * s * 14, 2) > -0.05) b = B.WETLAND;
    }
    if (locks && locks[c] >= 2 && locks[c] - 2 > B.LAKE) b = (locks[c] - 2) as BiomeId;
    out[c] = override && override[c] !== NO_OVERRIDE ? override[c] : b;
  }
  return out;
}
