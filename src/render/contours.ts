/**
 * Marching squares: extract iso-lines of a cell field as joined polylines in
 * grid coordinates (cell centres at integers). The field is padded with
 * `outside` beyond the map so every contour closes.
 */
export type Point = [number, number];
export interface Polyline {
  points: Point[];
  closed: boolean;
}

export function marchingSquares(
  field: ArrayLike<number>,
  W: number,
  H: number,
  level: number,
  outside = -Infinity,
): Polyline[] {
  const get = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? outside : field[y * W + x]);
  // Edge ids on the padded lattice (x, y from -1..W-1 / -1..H-1).
  const PW = W + 2;
  const hKey = (x: number, y: number) => ((y + 1) * PW + (x + 1)) * 2; // edge (x,y)-(x+1,y)
  const vKey = (x: number, y: number) => ((y + 1) * PW + (x + 1)) * 2 + 1; // edge (x,y)-(x,y+1)

  const pos = new Map<number, Point>();
  const adj = new Map<number, number[]>();
  const interp = (ax: number, ay: number, av: number, bx: number, by: number, bv: number): Point => {
    let t = (level - av) / (bv - av);
    if (!Number.isFinite(t)) t = 0.5;
    t = Math.min(1, Math.max(0, t));
    return [ax + (bx - ax) * t, ay + (by - ay) * t];
  };
  const link = (a: number, b: number) => {
    let la = adj.get(a);
    if (!la) adj.set(a, (la = []));
    la.push(b);
    let lb = adj.get(b);
    if (!lb) adj.set(b, (lb = []));
    lb.push(a);
  };

  for (let y = -1; y < H; y++) {
    for (let x = -1; x < W; x++) {
      const v0 = get(x, y); // top-left
      const v1 = get(x + 1, y); // top-right
      const v2 = get(x + 1, y + 1); // bottom-right
      const v3 = get(x, y + 1); // bottom-left
      const c =
        (v0 > level ? 8 : 0) | (v1 > level ? 4 : 0) | (v2 > level ? 2 : 0) | (v3 > level ? 1 : 0);
      if (c === 0 || c === 15) continue;
      const top = hKey(x, y);
      const bottom = hKey(x, y + 1);
      const left = vKey(x, y);
      const right = vKey(x + 1, y);
      const ensure = (key: number) => {
        if (pos.has(key)) return;
        if (key === top) pos.set(key, interp(x, y, v0, x + 1, y, v1));
        else if (key === bottom) pos.set(key, interp(x, y + 1, v3, x + 1, y + 1, v2));
        else if (key === left) pos.set(key, interp(x, y, v0, x, y + 1, v3));
        else pos.set(key, interp(x + 1, y, v1, x + 1, y + 1, v2));
      };
      const seg = (a: number, b: number) => {
        ensure(a);
        ensure(b);
        link(a, b);
      };
      switch (c) {
        case 1: case 14: seg(left, bottom); break;
        case 2: case 13: seg(bottom, right); break;
        case 3: case 12: seg(left, right); break;
        case 4: case 11: seg(top, right); break;
        case 6: case 9: seg(top, bottom); break;
        case 7: case 8: seg(left, top); break;
        case 5: case 10: {
          // Saddle: disambiguate with the centre value.
          const centre = (v0 + v1 + v2 + v3) / 4;
          const centreHigh = centre > level;
          if ((c === 5) === centreHigh) {
            seg(left, top);
            seg(bottom, right);
          } else {
            seg(left, bottom);
            seg(top, right);
          }
          break;
        }
      }
    }
  }

  // Join segments into polylines.
  const used = new Set<string>();
  const edgeId = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  const lines: Polyline[] = [];
  const walk = (start: number): Polyline => {
    const keys = [start];
    let prev = -1;
    let cur = start;
    for (;;) {
      const nbrs = adj.get(cur)!;
      let next = -1;
      for (const n of nbrs) {
        if (n !== prev && !used.has(edgeId(cur, n))) {
          next = n;
          break;
        }
      }
      if (next < 0) break;
      used.add(edgeId(cur, next));
      if (next === start) {
        return { points: keys.map((k) => pos.get(k)!), closed: true };
      }
      keys.push(next);
      prev = cur;
      cur = next;
    }
    return { points: keys.map((k) => pos.get(k)!), closed: false };
  };
  // Open chains first (start at endpoints), then remaining loops.
  for (const [k, n] of adj) {
    if (n.length === 1 && !used.has(edgeId(k, n[0]))) lines.push(walk(k));
  }
  for (const [k, n] of adj) {
    for (const m of n) {
      if (!used.has(edgeId(k, m))) lines.push(walk(k));
    }
  }
  return lines.filter((l) => l.points.length > 1);
}

/** Chaikin corner cutting. Open lines keep their endpoints. */
export function chaikin(points: Point[], closed: boolean, iterations = 2): Point[] {
  let pts = points;
  for (let it = 0; it < iterations; it++) {
    if (pts.length < 3) return pts;
    const out: Point[] = [];
    const n = pts.length;
    if (!closed) out.push(pts[0]);
    const segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    if (!closed) out.push(pts[n - 1]);
    pts = out;
  }
  return pts;
}

export function polylineToPath(points: Point[], closed: boolean, path = new Path2D()): Path2D {
  if (points.length === 0) return path;
  path.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) path.lineTo(points[i][0], points[i][1]);
  if (closed) path.closePath();
  return path;
}

/** Shoelace area (positive = clockwise in screen coordinates). */
export function polygonArea(points: Point[]): number {
  let a = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    a += (points[j][0] + points[i][0]) * (points[j][1] - points[i][1]);
  }
  return a / 2;
}
