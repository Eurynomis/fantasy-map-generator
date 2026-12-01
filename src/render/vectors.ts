import { createRng } from '../core/random';
import { makeNoise } from '../gen/noise';
import type { World } from '../gen/world';
import { chaikin, marchingSquares, polylineToPath, type Point } from './contours';
import type { MapStyle } from './style';
import { shorelineField } from './terrain';

export interface RiverStroke {
  path: Path2D;
  /** Width in world units (cells). */
  width: number;
}

export interface VectorLayers {
  coast: Path2D;
  /** Offshore contour lines, nearest first. */
  ripples: Path2D[];
  rivers: RiverStroke[];
}

export function buildVectors(world: World, style: MapStyle): VectorLayers {
  const field = shorelineField(world);
  return { coast: buildCoast(world, field), ripples: buildRipples(world, field, style.ripples.count), rivers: buildRivers(world, style) };
}

/** Smooth vector outline of every shoreline (ocean and lakes). Fill it with 'evenodd' to get land. */
export function buildCoast(world: World, field = shorelineField(world)): Path2D {
  const { width: W, height: H } = world.params;
  const coast = new Path2D();
  for (const l of marchingSquares(field, W, H, 0, -1)) {
    if (l.points.length < 4) continue;
    polylineToPath(chaikin(l.points, l.closed, 2), l.closed, coast);
  }
  return coast;
}

/** Depth contours just offshore, drawn as the classic "ripple" lines around coasts. */
function buildRipples(world: World, field: Float32Array, count: number): Path2D[] {
  const { width: W, height: H } = world.params;
  const levels = [-0.016, -0.042, -0.08].slice(0, count);
  return levels.map((level) => {
    const path = new Path2D();
    for (const l of marchingSquares(field, W, H, level, -1)) {
      if (l.points.length < 6) continue;
      polylineToPath(chaikin(l.points, l.closed, 2), l.closed, path);
    }
    return path;
  });
}

function buildRivers(world: World, style: MapStyle): RiverStroke[] {
  const { width: W } = world.params;
  const { rivers, riverThreshold } = world.hydro;
  const strokes: RiverStroke[] = [];
  const { minWidth, maxWidth } = style.river;
  // Meander: displace interior points with smooth noise so D8 paths lose their grid look.
  const mx = makeNoise(createRng(world.params.seed).fork('meander-x'));
  const my = makeNoise(createRng(world.params.seed).fork('meander-y'));
  const widthOf = (flux: number) =>
    Math.min(maxWidth, minWidth + Math.sqrt(Math.max(0, flux / riverThreshold - 1)) * 0.28);

  for (const r of rivers) {
    if (r.cells.length < 2) continue;
    const raw: Point[] = r.cells.map((c) => [c % W, Math.floor(c / W)]);
    // Carry widths through smoothing by smoothing [x, y, w] together.
    const widths = r.flux.map(widthOf);
    // The offset depends only on position, so a tributary's last point lands
    // exactly on the displaced point of the river it joins.
    const pts3 = raw.map((p, i) => {
      const k = 0.45;
      return [p[0] + mx(p[0] * 0.25, p[1] * 0.25) * k, p[1] + my(p[0] * 0.25, p[1] * 0.25) * k, widths[i]] as [number, number, number];
    });
    let sm = pts3;
    for (let it = 0; it < 3; it++) sm = chaikin3(sm);

    // Split into short chunks of roughly constant width.
    let start = 0;
    while (start < sm.length - 1) {
      const end = Math.min(sm.length - 1, start + 6);
      const path = new Path2D();
      path.moveTo(sm[start][0], sm[start][1]);
      let w = 0;
      for (let i = start + 1; i <= end; i++) {
        path.lineTo(sm[i][0], sm[i][1]);
        w += sm[i][2];
      }
      strokes.push({ path, width: w / (end - start) });
      start = end;
    }
  }
  // Wide strokes first so thin tributaries sit on top cleanly.
  strokes.sort((a, b) => b.width - a.width);
  return strokes;
}

function chaikin3(pts: [number, number, number][]): [number, number, number][] {
  if (pts.length < 3) return pts;
  const out: [number, number, number][] = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2] * 0.75 + b[2] * 0.25]);
    out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, a[2] * 0.25 + b[2] * 0.75]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}
