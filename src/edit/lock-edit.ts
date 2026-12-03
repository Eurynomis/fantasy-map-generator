import { B } from '../gen/biomes';
import type { World } from '../gen/world';

/**
 * The Lock area brush: locks (or frees) the land cells within `radius` of (x, y) and returns the cells that
 * changed. Sea is never locked (a re-roll never changes it). A cell is locked together with the biome that
 * shows on it (World.locks: 1 = locked, b + 2 = locked with biome b), so a re-roll's new climate cannot change it.
 */
export function paintLocks(world: World, x: number, y: number, radius: number, lock: boolean): number[] {
  const { width: W, height: H } = world.params;
  const changed: number[] = [];
  for (let cy = Math.max(0, Math.floor(y - radius)); cy <= Math.min(H - 1, Math.ceil(y + radius)); cy++) {
    for (let cx = Math.max(0, Math.floor(x - radius)); cx <= Math.min(W - 1, Math.ceil(x + radius)); cx++) {
      if ((cx + 0.5 - x) ** 2 + (cy + 0.5 - y) ** 2 > radius * radius) continue;
      const c = cy * W + cx;
      if (world.heights[c] < 0) continue;
      if (lock) {
        if (world.locks?.[c]) continue;
        world.locks ??= new Uint8Array(W * H);
        world.locks[c] = world.biome[c] > B.LAKE ? world.biome[c] + 2 : 1;
      } else {
        if (!world.locks?.[c]) continue;
        world.locks[c] = 0;
      }
      changed.push(c);
    }
  }
  return changed;
}

export function hasLocks(world: World): boolean {
  return !!world.locks?.some((v) => v);
}
