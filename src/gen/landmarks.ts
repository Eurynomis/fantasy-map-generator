import { createRng } from '../core/random';
import { B } from './biomes';
import { LAND } from './hydrology';
import type { World } from './world';

/**
 * Small landmarks that make the country look lived in: windmills on the
 * plains near villages and towns, churches just outside towns, lone
 * watchtowers on hills, and ruins out in the empty land.
 *
 * They follow the settlements, so they are placed with the roads (in the
 * same Web Worker job) and move whenever a town is added, moved or removed.
 * Placement is deterministic from the seed and the settlements.
 */

export type LandmarkKind = 'windmill' | 'church' | 'tower' | 'ruin';

export interface Landmark {
  x: number;
  y: number;
  kind: LandmarkKind;
  variant: number;
}

const PLAINS = new Set<number>([B.GRASSLAND, B.STEPPE, B.SAVANNA]);
const FOREST = new Set<number>([B.TAIGA, B.TEMPERATE_FOREST, B.TEMPERATE_RAINFOREST, B.TROPICAL_FOREST, B.RAINFOREST]);
const VARIANTS: Record<LandmarkKind, number> = { windmill: 2, church: 2, tower: 2, ruin: 3 };

/** Closest a landmark may stand to a settlement, and to another landmark (cells). */
const CLEAR_TOWN = 2.6;
const CLEAR_MARK = 4;

export function buildLandmarks(world: World, road?: Uint8Array): Landmark[] {
  const { width: W, height: H } = world.params;
  const { heights, hydro, biome } = world;
  const towns = world.political.settlements;
  const rng = createRng(`${world.params.seed}/landmarks`);
  const out: Landmark[] = [];
  const cap = Math.floor(towns.length * 0.6);

  const cellAt = (x: number, y: number) => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    return xi < 2 || yi < 2 || xi >= W - 2 || yi >= H - 2 ? -1 : yi * W + xi;
  };
  const nearestTown = (x: number, y: number) => {
    let d = Infinity;
    for (const t of towns) d = Math.min(d, Math.hypot(t.x - x, t.y - y));
    return d;
  };
  /** Dry, flat enough, off rivers and roads, clear of towns and other landmarks. */
  const free = (x: number, y: number) => {
    const c = cellAt(x, y);
    if (c < 0 || hydro.water[c] !== LAND || hydro.riverId[c] >= 0 || (road && road[c])) return -1;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const n = cellAt(x + dx, y + dy);
      if (n < 0 || hydro.water[n] !== LAND || (road && road[n])) return -1;
    }
    if (nearestTown(x, y) < CLEAR_TOWN) return -1;
    if (out.some((m) => Math.hypot(m.x - x, m.y - y) < CLEAR_MARK)) return -1;
    return c;
  };
  const add = (x: number, y: number, kind: LandmarkKind) => {
    out.push({ x, y, kind, variant: Math.floor(rng.next() * VARIANTS[kind]) });
  };
  /** Try a few spots in a ring around (x, y). */
  const near = (x: number, y: number, r0: number, r1: number, ok: (c: number) => boolean): [number, number] | null => {
    for (let k = 0; k < 10; k++) {
      const a = rng.next() * Math.PI * 2;
      const r = rng.range(r0, r1);
      const px = x + Math.cos(a) * r;
      const py = y + Math.sin(a) * r;
      const c = free(px, py);
      if (c >= 0 && ok(c)) return [px, py];
    }
    return null;
  };

  // Churches just outside towns (a capital already has its own).
  for (const t of towns) {
    if (out.length >= cap) break;
    if (t.kind !== 'town' || !rng.chance(0.45)) continue;
    const p = near(t.x, t.y, 3.2, 5.6, (c) => !FOREST.has(biome[c]) && heights[c] < 0.3);
    if (p) add(p[0], p[1], 'church');
  }
  // Windmills on the open plains near villages and towns.
  for (const t of towns) {
    if (out.length >= cap) break;
    if (t.kind === 'capital' || !rng.chance(0.3)) continue;
    const p = near(t.x, t.y, 3, 7, (c) => PLAINS.has(biome[c]) && heights[c] < 0.2);
    if (p) add(p[0], p[1], 'windmill');
  }
  // Watchtowers on hills and ruins in empty country: scattered over a coarse grid.
  const step = Math.max(14, Math.round(Math.sqrt((W * H) / 220)));
  for (let gy = step / 2; gy < H; gy += step) {
    for (let gx = step / 2; gx < W; gx += step) {
      if (out.length >= cap) return out;
      const x = gx + rng.range(-0.4, 0.4) * step;
      const y = gy + rng.range(-0.4, 0.4) * step;
      const roll = rng.next();
      const c = free(x, y);
      if (c < 0) continue;
      const h = heights[c];
      const d = nearestTown(x, y);
      if (h > 0.2 && h < 0.34 && d >= 6 && roll < 0.35) add(x, y, 'tower');
      else if (h < 0.34 && d >= 10 && !FOREST.has(biome[c]) && biome[c] !== B.GLACIER && roll < 0.22) add(x, y, 'ruin');
    }
  }
  return out;
}
