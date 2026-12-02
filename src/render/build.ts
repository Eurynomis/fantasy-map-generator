import { buildFeatures, type FeatureData } from '../gen/features';
import { buildRoads, type Roads } from '../gen/roads';
import type { World } from '../gen/world';
import type { LandColoring, MapStyle } from './style';
import { buildSymbolData, type SymbolData } from './symbols';
import { prepareTerrain, rasterTerrain, terrainScaleFor, type TerrainFields } from './terrain';
import { buildVectorData, type VectorData } from './vectors';

/**
 * Everything the renderer derives from a world for a given style, as plain
 * data. It is computed off the page in a Web Worker (see worker/), so the
 * expensive parts (terrain raster, contours, symbol placement) never block
 * the UI, then adopted by the renderer in a few milliseconds.
 */
export interface RenderBuild {
  world: World;
  styleId: string;
  mode: LandColoring;
  scale: number;
  terrain: { data: Uint8ClampedArray<ArrayBuffer>; w: number; h: number };
  fields: TerrainFields;
  vectors: VectorData;
  symbols: SymbolData | null;
  roads: Roads | null;
  features: FeatureData | null;
  /**
   * When the worker sends a build in two steps, the ground (terrain, coast,
   * rivers) comes first so the map can show at once, and this resolves with
   * the rest (glyph placement, roads, region names) a moment later.
   */
  extras?: Promise<RenderExtras> | null;
}

/** The slower half of a build: what is drawn on top of the ground. */
export interface RenderExtras {
  symbols: SymbolData | null;
  roads: Roads;
  features: FeatureData;
}

export function buildRender(world: World, style: MapStyle, mode: LandColoring): RenderBuild {
  return { ...buildRenderBase(world, style, mode), ...buildRenderExtras(world, style) };
}

/** The ground: terrain raster and its fields, coast and rivers. Enough to show the map. */
export function buildRenderBase(world: World, style: MapStyle, mode: LandColoring): RenderBuild {
  const { width: W, height: H } = world.params;
  const scale = terrainScaleFor(W);
  const fields = prepareTerrain(world, style, mode);
  const PW = Math.round(W * scale);
  const PH = Math.round(H * scale);
  const r = rasterTerrain(world, style, fields, scale, PW, PH)!;
  return {
    world,
    styleId: style.id,
    mode,
    scale,
    terrain: { data: r.data, w: r.w, h: r.h },
    fields,
    vectors: buildVectorData(world, style),
    symbols: null,
    roads: null,
    features: null,
  };
}

/** Everything drawn on top of the ground: glyph placement, roads and landmarks, named regions. */
export function buildRenderExtras(world: World, style: MapStyle): RenderExtras {
  return {
    symbols: style.symbols ? buildSymbolData(world) : null,
    roads: buildRoads(world),
    features: buildFeatures(world),
  };
}

/** Large buffers to transfer (not copy) when posting the extras between threads. */
export function extrasTransferables(x: RenderExtras): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>();
  const add = (a: { buffer: ArrayBufferLike }) => {
    if (a.buffer instanceof ArrayBuffer) out.add(a.buffer);
  };
  if (x.symbols) for (const l of x.symbols.lods) for (const a of [l.x, l.y, l.s, l.g]) add(a);
  for (const l of x.roads.lines) add(l.pts);
  add(x.features.land);
  add(x.features.water);
  for (const f of x.features.features) add(f.spine);
  return [...out];
}

/** Large buffers to transfer (not copy) when posting a build between threads. */
export function buildTransferables(b: RenderBuild): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>();
  const add = (a: { buffer: ArrayBufferLike }) => {
    if (a.buffer instanceof ArrayBuffer) out.add(a.buffer);
  };
  add(b.terrain.data);
  for (const a of Object.values(b.fields)) add(a);
  if (b.symbols || b.roads || b.features) for (const a of extrasTransferables(b as RenderExtras)) out.add(a);
  return [...out];
}
