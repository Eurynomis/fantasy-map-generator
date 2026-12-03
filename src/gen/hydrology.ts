import { DIST8, DX8, DY8 } from '../core/grid';
import { MinHeap } from '../core/pqueue';

export const LAND = 0;
export const OCEAN = 1;
export const LAKE = 2;

export interface Lake {
  id: number;
  size: number;
  /** Water surface height (normalized). */
  level: number;
}

export type RiverMouth = 'ocean' | 'lake' | 'river' | 'edge';

export interface River {
  id: number;
  /** Cell indices from source to mouth. The last cell may be water or another river. */
  cells: number[];
  /** Accumulated flow at each cell (same length as `cells`). */
  flux: number[];
  mouth: RiverMouth;
  /** For tributaries: the river they flow into. */
  parent: number;
}

export interface Hydrology {
  /** LAND / OCEAN / LAKE per cell. */
  water: Uint8Array;
  /** Depression-filled surface water flows over. */
  filled: Float64Array;
  /** Cell each cell drains into; -1 for ocean and map-edge sinks. */
  downstream: Int32Array;
  /** Accumulated upstream precipitation. */
  flux: Float32Array;
  lakeId: Int32Array;
  lakes: Lake[];
  riverId: Int32Array;
  rivers: River[];
  /** Flux needed for a cell to count as a river. */
  riverThreshold: number;
}

const EPS = 1e-6;

/**
 * Hydrology on the heightmap:
 *
 * 1. Ocean = below-sea-level cells connected to the map border.
 * 2. Priority-Flood (Barnes et al. 2014) from the ocean inward fills every
 *    closed depression up to its spill height (plus a tiny epsilon gradient),
 *    so water can always reach the sea — no river ever dead-ends.
 * 3. Each cell drains to its steepest-descent neighbour on the filled surface.
 * 4. Filled depressions that are deep and large enough become lakes; their
 *    shape is exactly the basin flooded to its spill point.
 * 5. Flow accumulation in high-to-low order; cells whose flux exceeds a
 *    threshold become river cells, which are traced into polylines where each
 *    confluence keeps the larger branch as the main stem.
 */
export function computeHydrology(
  heights: Float32Array,
  W: number,
  H: number,
  precip: Float32Array,
  riverDensity: number,
  /** Cells that receive extra flow so a user-drawn river starts there. */
  springs: readonly number[] = [],
  lakeOpts: LakeOptions = {},
): Hydrology {
  const N = W * H;
  const water = new Uint8Array(N);

  // --- 1. Ocean flood fill from the border ---
  const stack: number[] = [];
  for (let x = 0; x < W; x++) {
    stack.push(x, (H - 1) * W + x);
  }
  for (let y = 0; y < H; y++) {
    stack.push(y * W, y * W + W - 1);
  }
  while (stack.length) {
    const c = stack.pop()!;
    if (water[c] === OCEAN || heights[c] >= 0) continue;
    water[c] = OCEAN;
    const x = c % W;
    const y = (c - x) / W;
    for (let k = 0; k < 8; k++) {
      const nx = x + DX8[k];
      const ny = y + DY8[k];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (water[n] !== OCEAN && heights[n] < 0) stack.push(n);
    }
  }

  // --- 2. Depressions and lakes ---
  // A first Priority-Flood finds every closed depression. Those that qualify
  // become lakes; the rest are drained on a working copy of the terrain: shallow
  // ones get a shallow outlet dug through their rim (breaching), small deep ones
  // are filled. The saved heightmap is never changed, so undo stays exact.
  const filled1 = priorityFlood(heights, water, W, H);
  const minArea = lakeMinArea(N);
  const auto = lakeOpts.autoLakes !== false;
  const lakeDepth = LAKE_MIN_DEPTH * (lakeOpts.depthScale ?? 1);
  const seeds = new Set(lakeOpts.seeds ?? []);
  const work = Float32Array.from(heights);
  const lakeComps: { cells: number[]; level: number }[] = [];
  const visited = new Uint8Array(N);
  const isCandidate = (c: number) => water[c] === LAND && (filled1[c] - heights[c] > 2e-4 || heights[c] < 0);
  for (let s = 0; s < N; s++) {
    if (visited[s] || !isCandidate(s)) continue;
    const cells: number[] = [];
    let level = -Infinity;
    let pit = s;
    let seeded = false;
    stack.length = 0;
    stack.push(s);
    visited[s] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      cells.push(c);
      level = Math.max(level, filled1[c]);
      if (heights[c] < heights[pit]) pit = c;
      if (seeds.has(c)) seeded = true;
      const x = c % W;
      const y = (c - x) / W;
      for (let k = 0; k < 8; k++) {
        const nx = x + DX8[k];
        const ny = y + DY8[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        if (!visited[n] && isCandidate(n)) {
          visited[n] = 1;
          stack.push(n);
        }
      }
    }
    const depth = level - heights[pit];
    if (seeded || (auto && cells.length >= minArea && depth >= lakeDepth)) {
      lakeComps.push({ cells, level });
    } else if (depth < lakeDepth && heights[pit] >= 0) {
      breach(work, filled1, water, W, H, pit, cells.length);
    } else {
      // Small but deep, or below sea level: fill it.
      for (const c of cells) work[c] = Math.max(work[c], filled1[c]);
    }
  }

  // --- 3. Priority-Flood on the drained terrain, steepest descent on it ---
  const filled = priorityFlood(work, water, W, H);
  const downstream = new Int32Array(N).fill(-1);
  for (let c = 0; c < N; c++) {
    if (water[c] === OCEAN) continue;
    const x = c % W;
    const y = (c - x) / W;
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) continue; // edge sink
    let best = -1;
    let bestSlope = 0;
    for (let k = 0; k < 8; k++) {
      const n = (y + DY8[k]) * W + x + DX8[k];
      const slope = (filled[c] - filled[n]) / DIST8[k];
      if (slope > bestSlope) {
        bestSlope = slope;
        best = n;
      }
    }
    downstream[c] = best;
  }

  // --- 4. Lakes ---
  const lakeId = new Int32Array(N).fill(-1);
  const lakes: Lake[] = [];
  for (const comp of lakeComps) {
    const id = lakes.length;
    lakes.push({ id, size: comp.cells.length, level: comp.level });
    for (const c of comp.cells) {
      water[c] = LAKE;
      lakeId[c] = id;
    }
  }

  // --- 5. Flow accumulation ---
  const order: number[] = [];
  for (let c = 0; c < N; c++) if (water[c] !== OCEAN) order.push(c);
  order.sort((a, b) => filled[b] - filled[a]);
  const flux = new Float32Array(N);
  let precipSum = 0;
  for (const c of order) precipSum += precip[c];
  const meanPrecip = order.length ? precipSum / order.length : 1;
  // Scales with map area so river count is resolution independent.
  const riverThreshold = (0.0008 * N * meanPrecip) / Math.max(0.1, riverDensity);
  for (const s of springs) if (s >= 0 && s < N && water[s] === LAND) flux[s] += riverThreshold * 1.25;
  for (const c of order) {
    flux[c] += precip[c];
    const d = downstream[c];
    if (d >= 0) flux[d] += flux[c];
  }

  // --- 6. River tracing ---
  const isRiver = (c: number) => water[c] === LAND && flux[c] >= riverThreshold;
  const mainRiverUp = new Int32Array(N).fill(-1);
  const mainAnyUp = new Int32Array(N).fill(-1);
  for (const c of order) {
    const d = downstream[c];
    if (d < 0) continue;
    if (mainAnyUp[d] < 0 || flux[c] > flux[mainAnyUp[d]]) mainAnyUp[d] = c;
    if (isRiver(c) && (mainRiverUp[d] < 0 || flux[c] > flux[mainRiverUp[d]])) mainRiverUp[d] = c;
  }

  const riverId = new Int32Array(N).fill(-1);
  const rivers: River[] = [];
  // Heads in descending flux order is irrelevant for topology but keeps ids stable.
  for (const head of order) {
    if (!isRiver(head) || mainRiverUp[head] >= 0) continue;
    const id = rivers.length;
    const cells: number[] = [];
    const fl: number[] = [];
    // A river leaving a lake starts at the lake shore.
    const up = mainAnyUp[head];
    if (up >= 0 && water[up] === LAKE) {
      cells.push(up);
      fl.push(flux[up]);
    }
    let mouth: RiverMouth = 'edge';
    let cur = head;
    for (let guard = 0; guard < N; guard++) {
      cells.push(cur);
      fl.push(flux[cur]);
      riverId[cur] = id;
      const d = downstream[cur];
      if (d < 0) {
        mouth = 'edge';
        break;
      }
      if (water[d] !== LAND) {
        cells.push(d);
        fl.push(flux[cur]);
        mouth = water[d] === OCEAN ? 'ocean' : 'lake';
        break;
      }
      if (mainRiverUp[d] !== cur) {
        cells.push(d);
        fl.push(flux[d]);
        mouth = 'river';
        break;
      }
      cur = d;
    }
    rivers.push({ id, cells, flux: fl, mouth, parent: -1 });
  }
  for (const r of rivers) {
    if (r.mouth === 'river') r.parent = riverId[r.cells[r.cells.length - 1]];
  }

  return { water, filled, downstream, flux, lakeId, lakes, riverId, rivers, riverThreshold };
}

/** Lakes shallower than this (in height units, ≈ 190 m) drain unless drawn by hand. */
export const LAKE_MIN_DEPTH = 0.045;

/** Smallest lake area in cells (scales with the map so it is resolution independent). */
export function lakeMinArea(cells: number): number {
  return Math.max(6, Math.round(cells / 20000));
}

export interface LakeOptions {
  /** false: only hand-drawn lakes (seeds) hold water. Default true. */
  autoLakes?: boolean;
  /** Multiplies the depth a depression needs to become a lake (below 1: more lakes). */
  depthScale?: number;
  /** Cells inside hand-drawn lakes: their depression is always a lake. */
  seeds?: readonly number[];
}

/** Priority-Flood: the lowest surface ≥ `heights` from which every cell drains to the sea or the map edge. */
function priorityFlood(heights: ArrayLike<number>, water: Uint8Array, W: number, H: number): Float64Array {
  const N = W * H;
  const filled = Float64Array.from(heights as ArrayLike<number>);
  const closed = new Uint8Array(N);
  const heap = new MinHeap(N >> 2);
  for (let c = 0; c < N; c++) {
    const x = c % W;
    const y = (c - x) / W;
    if (water[c] === OCEAN || x === 0 || y === 0 || x === W - 1 || y === H - 1) {
      closed[c] = 1;
      heap.push(c, filled[c]);
    }
  }
  while (heap.size) {
    const c = heap.pop();
    const x = c % W;
    const y = (c - x) / W;
    const fc = filled[c];
    for (let k = 0; k < 8; k++) {
      const nx = x + DX8[k];
      const ny = y + DY8[k];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (closed[n]) continue;
      closed[n] = 1;
      if (filled[n] <= fc + EPS) filled[n] = fc + EPS;
      heap.push(n, filled[n]);
    }
  }
  return filled;
}

/**
 * Depression breaching: from the pit, follow the way out across the filled
 * surface (it slopes gently towards the spill point) and dig every cell on
 * that path just below the previous one, until the ground beyond the rim is
 * lower than the pit. The channel is never deeper than the depression.
 */
function breach(work: Float32Array, filled: Float64Array, water: Uint8Array, W: number, H: number, pit: number, size: number): void {
  let cur = pit;
  let z = work[pit];
  for (let step = 0; step < size + 64; step++) {
    const x = cur % W;
    const y = (cur - x) / W;
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) return;
    let next = -1;
    let best = filled[cur];
    for (let k = 0; k < 8; k++) {
      const n = (y + DY8[k]) * W + x + DX8[k];
      if (filled[n] < best) {
        best = filled[n];
        next = n;
      }
    }
    if (next < 0) return;
    if (water[next] === OCEAN || work[next] < z - 1e-5) return;
    z -= 1e-5;
    if (work[next] > z) work[next] = z;
    cur = next;
  }
}
