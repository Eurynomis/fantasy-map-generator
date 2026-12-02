import type { World } from '../gen/world';
import type { RenderBuild } from './build';

/**
 * Which ready-made render build (if any) to show for `world`, given the world
 * on screen now. Builds are cached per world object; a world that is already
 * on screen was edited in place (biome painting changes no water, so it is
 * not re-derived into a new object), so its cached build shows the map as it
 * was before the edit and must not come back: it needs a fresh one.
 */
export function buildToAdopt(cache: WeakMap<World, RenderBuild>, shown: World | null, world: World): RenderBuild | null {
  if (shown === world) return null;
  return cache.get(world) ?? null;
}
