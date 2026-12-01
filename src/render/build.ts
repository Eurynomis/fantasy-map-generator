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
}

export function buildRender(world: World, style: MapStyle, mode: LandColoring): RenderBuild {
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
    symbols: style.symbols ? buildSymbolData(world) : null,
  };
}

/** Large buffers to transfer (not copy) when posting a build between threads. */
export function buildTransferables(b: RenderBuild): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>();
  const add = (a: { buffer: ArrayBufferLike }) => {
    if (a.buffer instanceof ArrayBuffer) out.add(a.buffer);
  };
  add(b.terrain.data);
  for (const a of Object.values(b.fields)) add(a);
  if (b.symbols) for (const l of b.symbols.lods) for (const a of [l.x, l.y, l.s, l.g]) add(a);
  return [...out];
}
