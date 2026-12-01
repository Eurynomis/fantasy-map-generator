import { classifyBiomes } from './biomes';
import { computeClimate, type Climate } from './climate';
import { generateHeightmap } from './heightmap';
import { computeHydrology, type Hydrology } from './hydrology';
import type { MapParams } from './params';
import { computeTerritory, generatePolitical, type Political } from './political';

/**
 * A generated world.
 *
 * Source data (what an edit changes and what a save file stores):
 *   params, heights, political settlements/kingdoms.
 * Derived layers (always recomputable from the source):
 *   climate, hydro, biome, political.territory.
 */
export interface World {
  params: MapParams;
  heights: Float32Array;
  climate: Climate;
  hydro: Hydrology;
  biome: Uint8Array;
  political: Political;
}

export type NaturalWorld = Omit<World, 'political'>;

export function generateWorld(params: MapParams): World {
  const heights = generateHeightmap(params);
  const natural = deriveNatural(params, heights);
  return { ...natural, political: generatePolitical(natural) };
}

/** Climate → hydrology → biomes, all from the heightmap. */
export function deriveNatural(params: MapParams, heights: Float32Array): NaturalWorld {
  const { width: W, height: H } = params;
  const climate = computeClimate(params, heights);
  const hydro = computeHydrology(heights, W, H, climate.precip, params.riverDensity);
  const biome = classifyBiomes(params, heights, climate, hydro);
  return { params, heights, climate, hydro, biome };
}

/**
 * Rebuild derived layers after the heightmap changed, keeping the user's
 * settlements and kingdoms (settlements that ended up underwater are dropped).
 */
export function rederiveWorld(world: World): World {
  const natural = deriveNatural(world.params, world.heights);
  const { width: W } = world.params;
  const settlements = world.political.settlements.filter((s) => natural.hydro.water[s.y * W + s.x] === 0);
  const kingdoms = world.political.kingdoms;
  const territory = computeTerritory(natural, kingdoms, settlements);
  for (const s of settlements) s.kingdom = territory[s.y * W + s.x];
  return { ...natural, political: { settlements, kingdoms, territory } };
}
