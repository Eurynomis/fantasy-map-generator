import { DX4, DY4 } from '../core/grid';
import { LAND } from '../gen/hydrology';
import type { World } from '../gen/world';
import { chaikin, marchingSquares, polylineToPath } from './contours';
import { drain, type Steps } from '../core/slices';
import { blur3 } from './terrain';

export interface KingdomShape {
  id: number;
  /** Smooth outline of the kingdom's territory (extends slightly offshore; clip with land). */
  path: Path2D;
  /** Label anchor: the land cell farthest from the kingdom's edge. */
  labelX: number;
  labelY: number;
  /** Distance (cells) from the anchor to the nearest border or coast. */
  room: number;
  /** Land cells owned. */
  area: number;
}

/**
 * Turn the territory grid into smooth vector outlines: per kingdom, blur its
 * 0/1 indicator once and trace the 0.5 contour with marching squares. Two
 * neighbouring kingdoms' contours coincide along their shared border.
 */
export function buildKingdomShapes(world: World): KingdomShape[] {
  return drain(buildKingdomShapesSteps(world));
}

/** `buildKingdomShapes` with a `yield` between a realm's passes, so a caller can spread it over several tasks. */
export function* buildKingdomShapesSteps(world: World): Steps<KingdomShape[]> {
  const { width: W, height: H } = world.params;
  const { territory } = world.political;
  const water = world.hydro.water;
  const shapes: KingdomShape[] = [];

  for (const k of world.political.kingdoms) {
    let x0 = W, y0 = H, x1 = -1, y1 = -1, area = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const c = y * W + x;
        if (territory[c] !== k.id) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        if (water[c] === LAND) area++;
      }
    }
    yield;
    if (x1 < 0 || area === 0) continue;
    const pad = 2;
    const bx = Math.max(0, x0 - pad);
    const by = Math.max(0, y0 - pad);
    const bw = Math.min(W - 1, x1 + pad) - bx + 1;
    const bh = Math.min(H - 1, y1 + pad) - by + 1;
    const ind = new Float32Array(bw * bh);
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        ind[y * bw + x] = territory[(y + by) * W + x + bx] === k.id ? 1 : 0;
      }
    }
    const soft = blur3(ind, bw, bh);
    const path = new Path2D();
    for (const line of marchingSquares(soft, bw, bh, 0.5, 0)) {
      if (line.points.length < 3) continue;
      const pts = chaikin(
        line.points.map(([px, py]) => [px + bx, py + by] as [number, number]),
        line.closed,
        2,
      );
      polylineToPath(pts, line.closed, path);
    }

    yield;
    // Label anchor via a BFS distance transform over the kingdom's land.
    const dist = new Int32Array(bw * bh).fill(-1);
    const queue: number[] = [];
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const c = (y + by) * W + x + bx;
        const inside = territory[c] === k.id && water[c] === LAND;
        if (!inside) {
          dist[y * bw + x] = 0;
          queue.push(y * bw + x);
        }
      }
    }
    let best = -1;
    let bestD = -1;
    for (let qi = 0; qi < queue.length; qi++) {
      const i = queue[qi];
      const x = i % bw;
      const y = (i - x) / bw;
      for (let d = 0; d < 4; d++) {
        const nx = x + DX4[d];
        const ny = y + DY4[d];
        if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
        const n = ny * bw + nx;
        if (dist[n] >= 0) continue;
        dist[n] = dist[i] + 1;
        queue.push(n);
        if (dist[n] > bestD) {
          bestD = dist[n];
          best = n;
        }
      }
    }
    const lx = best >= 0 ? (best % bw) + bx : (x0 + x1) / 2;
    const ly = best >= 0 ? Math.floor(best / bw) + by : (y0 + y1) / 2;
    shapes.push({ id: k.id, path, labelX: lx, labelY: ly, room: Math.max(1, bestD), area });
    yield;
  }
  return shapes;
}
