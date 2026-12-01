import { sampleBilinear } from '../core/grid';
import { createRng } from '../core/random';
import { makeNoise } from '../gen/noise';
import type { World } from '../gen/world';
import { chaikin, marchingSquares, polylineToPath } from './contours';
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
  return { coast: buildCoast(world, field), ripples: buildRipples(world, field, style.ripples.count), rivers: buildRivers(world, style, field) };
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

/** A smoothed river centre-line: [x, y, width] points in grid coordinates, source to mouth. */
export interface RiverLine {
  pts: [number, number, number][];
  /** True when the mouth was cut back to the shoreline (ocean/lake), so it may flare. */
  flare: boolean;
}

/**
 * Smoothed river centre-lines, cut off exactly where they reach open water.
 * The hydrology traces rivers to the centre of the first water cell, and the
 * meander + smoothing move points around, so the raw line pokes into the sea;
 * here every line is trimmed to the shoreline contour (field = 0) that the
 * coast is drawn from.
 */
export function riverLines(
  world: World,
  widths: { minWidth: number; maxWidth: number },
  field = shorelineField(world),
  trim = true,
): RiverLine[] {
  const { width: W, height: H } = world.params;
  const { rivers, riverThreshold } = world.hydro;
  const { minWidth, maxWidth } = widths;
  const mx = makeNoise(createRng(world.params.seed).fork('meander-x'));
  const my = makeNoise(createRng(world.params.seed).fork('meander-y'));
  const widthOf = (flux: number) =>
    Math.min(maxWidth, minWidth + Math.sqrt(Math.max(0, flux / riverThreshold - 1)) * 0.28);
  const wet = (x: number, y: number) => sampleBilinear(field, W, H, x, y) <= 0;
  const out: RiverLine[] = [];

  for (const r of rivers) {
    if (r.cells.length < 2) continue;
    const ws = r.flux.map(widthOf);
    // The offset depends only on position, so a tributary's last point lands
    // exactly on the displaced point of the river it joins.
    const pts3 = r.cells.map((c, i) => {
      const x = c % W;
      const y = Math.floor(c / W);
      const k = 0.45;
      return [x + mx(x * 0.25, y * 0.25) * k, y + my(x * 0.25, y * 0.25) * k, ws[i]] as [number, number, number];
    });
    let sm = pts3;
    for (let it = 0; it < 3; it++) sm = chaikin3(sm);
    if (!trim) {
      out.push({ pts: sm, flare: false });
      continue;
    }
    const runs = trimToLand(sm, wet);
    const sea = r.mouth === 'ocean' || r.mouth === 'lake';
    runs.forEach((run, k) => out.push({ pts: run.pts, flare: sea && k === runs.length - 1 && run.endCut }));
  }
  return out;
}

type P3 = [number, number, number];

/**
 * Keep only the parts of the line that are on land. The wet head and tail are
 * cut back to the shoreline crossing; a river that skims the coast and dips into
 * a bay or inlet midway is split into separate dry pieces.
 */
function trimToLand(pts: P3[], wet: (x: number, y: number) => boolean): { pts: P3[]; startCut: boolean; endCut: boolean }[] {
  const lerp = (p: P3, q: P3, t: number): P3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
  // Bisect between a dry and a wet point for the crossing, ending a hair inside the land
  // so the stroke's butt end sits on the coastline.
  const cross = (dry: P3, wetP: P3): P3 => {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 12; i++) {
      const m = (lo + hi) / 2;
      const q = lerp(dry, wetP, m);
      if (wet(q[0], q[1])) hi = m;
      else lo = m;
    }
    return lerp(dry, wetP, Math.max(0, lo - 0.02));
  };
  const runs: { pts: P3[]; startCut: boolean; endCut: boolean }[] = [];
  let i = 0;
  while (i < pts.length) {
    if (wet(pts[i][0], pts[i][1])) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < pts.length && !wet(pts[j + 1][0], pts[j + 1][1])) j++;
    const run = pts.slice(i, j + 1);
    const startCut = i > 0;
    const endCut = j < pts.length - 1;
    if (startCut) run.unshift(cross(pts[i], pts[i - 1]));
    if (endCut) run.push(cross(pts[j], pts[j + 1]));
    if (run.length >= 2) runs.push({ pts: run, startCut, endCut });
    i = j + 1;
  }
  return runs;
}

function buildRivers(world: World, style: MapStyle, field: Float32Array): RiverStroke[] {
  const strokes: RiverStroke[] = [];
  for (const line of riverLines(world, style.river, field)) {
    const sm = line.pts;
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
      let width = w / (end - start);
      // Estuary: the last stretch opens up a little where the river meets the sea.
      if (line.flare && end === sm.length - 1) width *= 1.3;
      strokes.push({ path, width });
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
