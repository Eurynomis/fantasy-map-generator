import { sampleBilinear } from '../core/grid';
import { createRng } from '../core/random';
import { makeNoise } from '../gen/noise';
import type { World } from '../gen/world';
import { chaikin, marchingSquares } from './contours';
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

/**
 * Geometry of the vector layers as plain typed arrays, so it can be built in a
 * Web Worker and sent to the page cheaply. Points are interleaved x, y.
 */
export interface Polyline32 {
  p: Float32Array;
  closed: boolean;
}

export interface VectorData {
  coast: Polyline32[];
  ripples: Polyline32[][];
  rivers: { p: Float32Array; width: number }[];
}

export function buildVectors(world: World, style: MapStyle): VectorLayers {
  return vectorPaths(buildVectorData(world, style));
}

export function buildVectorData(world: World, style: MapStyle): VectorData {
  const field = shorelineField(world);
  const levels = [-0.014, -0.034, -0.062, -0.1].slice(0, style.ripples.count);
  return {
    coast: contourData(world, field, 0, 4),
    ripples: levels.map((level) => contourData(world, field, level, 6)),
    rivers: riverChunks(world, style, field),
  };
}

/** Turn geometry into canvas paths (main thread). */
export function vectorPaths(d: VectorData): VectorLayers {
  const toPath = (lines: Polyline32[]) => {
    const path = new Path2D();
    for (const l of lines) addPolyline(path, l.p, l.closed);
    return path;
  };
  const rivers = d.rivers.map((r) => {
    const path = new Path2D();
    addPolyline(path, r.p, false);
    return { path, width: r.width };
  });
  return { coast: toPath(d.coast), ripples: d.ripples.map(toPath), rivers };
}

function addPolyline(path: Path2D, p: Float32Array, closed: boolean): void {
  if (p.length < 2) return;
  path.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) path.lineTo(p[i], p[i + 1]);
  if (closed) path.closePath();
}

function contourData(world: World, field: Float32Array, level: number, minPoints: number): Polyline32[] {
  const { width: W, height: H } = world.params;
  const out: Polyline32[] = [];
  for (const l of marchingSquares(field, W, H, level, -1)) {
    if (l.points.length < minPoints) continue;
    const pts = chaikin(l.points, l.closed, 2);
    const p = new Float32Array(pts.length * 2);
    pts.forEach(([x, y], i) => {
      p[i * 2] = x;
      p[i * 2 + 1] = y;
    });
    out.push({ p, closed: l.closed });
  }
  return out;
}

/** Smooth vector outline of every shoreline (ocean and lakes). Fill it with 'evenodd' to get land. */
export function buildCoast(world: World, field = shorelineField(world)): Path2D {
  const path = new Path2D();
  for (const l of contourData(world, field, 0, 4)) addPolyline(path, l.p, l.closed);
  return path;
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

function riverChunks(world: World, style: MapStyle, field: Float32Array): { p: Float32Array; width: number }[] {
  const out: { p: Float32Array; width: number }[] = [];
  for (const line of riverLines(world, style.river, field)) {
    const sm = line.pts;
    // Split into short chunks of roughly constant width.
    let start = 0;
    while (start < sm.length - 1) {
      const end = Math.min(sm.length - 1, start + 6);
      const p = new Float32Array((end - start + 1) * 2);
      let w = 0;
      for (let i = start; i <= end; i++) {
        p[(i - start) * 2] = sm[i][0];
        p[(i - start) * 2 + 1] = sm[i][1];
        if (i > start) w += sm[i][2];
      }
      let width = w / (end - start);
      // Estuary: the last stretch opens up a little where the river meets the sea.
      if (line.flare && end === sm.length - 1) width *= 1.3;
      out.push({ p, width });
      start = end;
    }
  }
  // Wide strokes first so thin tributaries sit on top cleanly.
  out.sort((a, b) => b.width - a.width);
  return out;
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
