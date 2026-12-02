import type { Rng } from '../core/random';
import type { GlyphDef } from './glyphs';
import { lw, type Pen } from './sprites';

/**
 * Settlement pictures in a ¾ (oblique) view, after docs/references/town-style.md:
 * every building shows its front and one side, roofs have a lit and a shaded
 * slope, and each piece throws a soft shadow on the ground. Light comes from
 * the left and a little behind the viewer, so south faces are lit, east faces
 * are in shade and shadows fall to the right.
 *
 * Buildings are described in plan coordinates (X east, Y north, Z up, in glyph
 * units, origin at the settlement's point) and projected; the pieces are
 * painted back to front. All of it is drawn once into the sprite atlas.
 */

type V3 = [number, number, number];
type P2 = [number, number];

/** A material: its colour in full light and in shade. */
export interface Tone {
  light: string;
  dark: string;
}

const TURN = (28 * Math.PI) / 180;
const CO = Math.cos(TURN);
const SI = Math.sin(TURN);
/** How much the ground plane is squashed (we look down at about 33°), and heights. */
const TILT = 0.55;
const ZS = 0.84;
const VIEW: V3 = [SI * ZS, -CO * ZS, TILT];
const LIGHT: V3 = unit3([-0.85, -0.3, 1.1]);
/** Shadow offset on the ground per unit of height (away from the light). */
const SHADOW: P2 = [0.5, 0.17];

function unit3(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
}
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function hexRgb(c: string): [number, number, number] {
  const h = c.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function mixHex(a: string, b: string, t: number): string {
  const p = hexRgb(a);
  const q = hexRgb(b);
  const k = Math.max(0, Math.min(1, t));
  return `rgb(${Math.round(p[0] + (q[0] - p[0]) * k)}, ${Math.round(p[1] + (q[1] - p[1]) * k)}, ${Math.round(p[2] + (q[2] - p[2]) * k)})`;
}

const lighten = (c: string, t: number) => mixHex(c, '#ffffff', t);

/** Colour of a face with outward normal n: walls and roofs map the light differently. */
function shade(t: Tone, n: V3, kind: 'wall' | 'roof'): string {
  const d = dot(n, LIGHT);
  // Roofs: the shaded slope stays a deep tone of the colour, never black.
  const k = kind === 'wall' ? (d + 0.6) / 0.95 : 0.28 + 0.72 * (d / 0.8);
  return mixHex(t.dark, t.light, k);
}

interface Face {
  pts: V3[];
  tone: Tone | string;
  kind: 'wall' | 'roof';
  /** Extra marks (windows, a gate) drawn on the face if it is visible. */
  marks?: (face: V3[]) => void;
  /** Which edges get an ink line (default all): pieces of one wall don't show their joints. */
  inkEdge?: (a: V3, b: V3) => boolean;
  /** Outline width in glyph units. */
  ink?: number;
}

interface Item {
  depth: number;
  draw: () => void;
}

/** One picture: shadows first, then every piece from the back to the front. */
export class Scene {
  private shadows: P2[][] = [];
  private items: Item[] = [];

  constructor(
    readonly p: Pen,
    private readonly ox: number,
    private readonly oy: number,
    readonly rng: Rng,
  ) {}

  pt(X: number, Y: number, Z: number): P2 {
    return [this.ox + X * CO + Y * SI, this.oy - (-X * SI + Y * CO) * TILT - Z * ZS];
  }

  /** Distance into the picture (bigger = further back). */
  static depth(X: number, Y: number): number {
    return -X * SI + Y * CO;
  }

  add(depth: number, draw: () => void): void {
    this.items.push({ depth, draw });
  }

  /** The ground shadow of something with this footprint and height. */
  shadow(foot: P2[], h: number): void {
    const pts: P2[] = [];
    for (const [x, y] of foot) {
      pts.push(this.pt(x, y, 0));
      pts.push(this.pt(x + SHADOW[0] * h, y + SHADOW[1] * h, 0));
    }
    this.shadows.push(hull(pts));
  }

  render(): void {
    const { ctx } = this.p;
    if (this.shadows.length) {
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = this.p.sym.town.ink;
      const path = new Path2D();
      for (const s of this.shadows) {
        path.moveTo(s[0][0], s[0][1]);
        for (let i = 1; i < s.length; i++) path.lineTo(s[i][0], s[i][1]);
        path.closePath();
      }
      ctx.fill(path, 'nonzero');
      ctx.restore();
    }
    // Stable sort: equal depths keep the order they were added in.
    this.items.map((it, i) => ({ it, i })).sort((a, b) => b.it.depth - a.it.depth || a.i - b.i).forEach(({ it }) => it.draw());
  }

  // ---------------------------------------------------------------- drawing

  private poly(pts: P2[]): Path2D {
    const path = new Path2D();
    path.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) path.lineTo(pts[i][0], pts[i][1]);
    path.closePath();
    return path;
  }

  private ink(path: Path2D, width = 0.045): void {
    const { ctx } = this.p;
    ctx.strokeStyle = this.p.sym.town.ink;
    ctx.lineWidth = lw(this.p, width, width < 0.03 ? 0.4 : 0.6);
    ctx.stroke(path);
  }

  fillPoly(pts: P2[], fill: string, width = 0.045): void {
    const path = this.poly(pts);
    this.p.ctx.fillStyle = fill;
    this.p.ctx.fill(path);
    if (width > 0) this.ink(path, width);
  }

  /** A convex solid: only the faces turned towards the viewer are drawn. */
  solid(faces: Face[]): void {
    let cx = 0, cy = 0, cz = 0, n = 0;
    for (const f of faces) for (const v of f.pts) {
      cx += v[0];
      cy += v[1];
      cz += v[2];
      n++;
    }
    const c: V3 = [cx / n, cy / n, cz / n];
    for (const f of faces) {
      const [a, b, d] = f.pts;
      let nrm = unit3(cross(sub(b, a), sub(d, a)));
      const fc = f.pts.reduce((s, v) => [s[0] + v[0] / f.pts.length, s[1] + v[1] / f.pts.length, s[2] + v[2] / f.pts.length] as V3, [0, 0, 0] as V3);
      if (dot(nrm, sub(fc, c)) < 0) nrm = [-nrm[0], -nrm[1], -nrm[2]];
      if (dot(nrm, VIEW) <= 1e-4) continue;
      const fill = typeof f.tone === 'string' ? f.tone : shade(f.tone, nrm, f.kind);
      const pts = f.pts.map((v) => this.pt(v[0], v[1], v[2]));
      if (!f.inkEdge) this.fillPoly(pts, fill, f.ink ?? 0.045);
      else {
        // Fill a hair wider so neighbouring pieces meet without a seam, then ink the chosen edges.
        const path = this.poly(pts);
        const { ctx } = this.p;
        ctx.fillStyle = fill;
        ctx.fill(path);
        ctx.strokeStyle = fill;
        ctx.lineWidth = lw(this.p, 0.012, 0.6);
        ctx.stroke(path);
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          const j = (i + 1) % pts.length;
          if (!f.inkEdge(f.pts[i], f.pts[j])) continue;
          ctx.moveTo(pts[i][0], pts[i][1]);
          ctx.lineTo(pts[j][0], pts[j][1]);
        }
        ctx.strokeStyle = this.p.sym.town.ink;
        ctx.lineWidth = lw(this.p, f.ink ?? 0.045, 0.6);
        ctx.stroke();
      }
      f.marks?.(f.pts);
    }
  }

  /** A dark opening on a wall face: `t0…t1` along its bottom edge (0…1), `z0…z1` up from its foot. */
  opening(face: V3[], t0: number, t1: number, z0: number, z1: number, arch = false): void {
    const [a, b] = face; // bottom edge, from a to b
    const at = (t: number, z: number): P2 => this.pt(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + z);
    const pts: P2[] = [at(t0, z0), at(t0, z1)];
    if (arch) {
      const zm = z1 + (z1 - z0) * 0.25;
      pts.push(at((t0 + t1) / 2, zm));
    }
    pts.push(at(t1, z1), at(t1, z0));
    this.fillPoly(pts, this.p.sym.town.dark, 0);
  }

  // ---------------------------------------------------------------- pieces

  /** Vertical walls of a convex footprint (counter-clockwise), with a flat top unless `top` is null. */
  prismFaces(foot: P2[], z0: number, z1: number, tone: Tone, top: string | null, marks?: (i: number) => Face['marks']): Face[] {
    const faces: Face[] = [];
    for (let i = 0; i < foot.length; i++) {
      const [x0, y0] = foot[i];
      const [x1, y1] = foot[(i + 1) % foot.length];
      faces.push({ pts: [[x0, y0, z0], [x1, y1, z0], [x1, y1, z1], [x0, y0, z1]], tone, kind: 'wall', marks: marks?.(i) });
    }
    if (top) faces.push({ pts: foot.map(([x, y]) => [x, y, z1] as V3), tone: top, kind: 'roof' });
    return faces;
  }

  /** Battlements along the edges of a flat top at height z (back ones first). */
  merlons(foot: P2[], z: number, tone: Tone, size = 0.11): void {
    const list: P2[] = [];
    for (let i = 0; i < foot.length; i++) {
      const [x0, y0] = foot[i];
      const [x1, y1] = foot[(i + 1) % foot.length];
      const len = Math.hypot(x1 - x0, y1 - y0);
      const n = Math.max(1, Math.floor(len / (size * 2)));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        list.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
      }
    }
    list.sort((a, b) => Scene.depth(b[0], b[1]) - Scene.depth(a[0], a[1]));
    const s = size / 2;
    for (const [x, y] of list) {
      this.solid(this.prismFaces([[x - s, y - s], [x + s, y - s], [x + s, y + s], [x - s, y + s]], z, z + size * 0.9, tone, lighten(tone.light, 0.15)).map((f) => ({ ...f, ink: 0.022 })));
    }
  }

  /** A gable or hip roof on the rectangle [x0,x1]×[y0,y1] at height z, ridge along X or Y. */
  roofFaces(x0: number, y0: number, x1: number, y1: number, z: number, h: number, alongX: boolean, roof: Tone, gable: Tone, hip = false): Face[] {
    const o = 0.05;
    const [a0, b0, a1, b1] = [x0 - o, y0 - o, x1 + o, y1 + o];
    if (alongX) {
      const ym = (b0 + b1) / 2;
      const inset = hip ? Math.min((a1 - a0) / 2, (b1 - b0) / 2) : 0;
      const r0: V3 = [a0 + inset, ym, z + h];
      const r1: V3 = [a1 - inset, ym, z + h];
      return [
        { pts: [[a0, b0, z], [a1, b0, z], r1, r0], tone: roof, kind: 'roof' },
        { pts: [[a1, b1, z], [a0, b1, z], r0, r1], tone: roof, kind: 'roof' },
        { pts: [[a0, b1, z], [a0, b0, z], r0], tone: hip ? roof : gable, kind: hip ? 'roof' : 'wall' },
        { pts: [[a1, b0, z], [a1, b1, z], r1], tone: hip ? roof : gable, kind: hip ? 'roof' : 'wall' },
      ];
    }
    const xm = (a0 + a1) / 2;
    const inset = hip ? Math.min((a1 - a0) / 2, (b1 - b0) / 2) : 0;
    const r0: V3 = [xm, b0 + inset, z + h];
    const r1: V3 = [xm, b1 - inset, z + h];
    return [
      { pts: [[a0, b1, z], [a0, b0, z], r0, r1], tone: roof, kind: 'roof' },
      { pts: [[a1, b0, z], [a1, b1, z], r1, r0], tone: roof, kind: 'roof' },
      { pts: [[a0, b0, z], [a1, b0, z], r0], tone: hip ? roof : gable, kind: hip ? 'roof' : 'wall' },
      { pts: [[a1, b1, z], [a0, b1, z], r1], tone: hip ? roof : gable, kind: hip ? 'roof' : 'wall' },
    ];
  }

  /** A house: walls, a door and windows on the lit front, a gable (or hip) roof. */
  house(cx: number, cy: number, w: number, d: number, h: number, roofH: number, alongX: boolean, wall: Tone, roof: Tone, opts: { hip?: boolean; chimney?: boolean } = {}): void {
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - d / 2, y1 = cy + d / 2;
    const foot: P2[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    this.shadow(foot, h + roofH * 0.7);
    const rng = this.rng;
    const door = rng.range(0.3, 0.6);
    this.add(Scene.depth(cx, cy), () => {
      this.solid(
        this.prismFaces(foot, 0, h, wall, null, (i) =>
          i === 0
            ? (f) => {
                this.opening(f, door - 0.07, door + 0.07, 0, h * 0.55);
                this.opening(f, door < 0.45 ? 0.68 : 0.15, door < 0.45 ? 0.8 : 0.27, h * 0.45, h * 0.7);
              }
            : i === 1
              ? (f) => this.opening(f, 0.4, 0.58, h * 0.45, h * 0.7)
              : undefined,
        ),
      );
      this.solid(this.roofFaces(x0, y0, x1, y1, h, roofH, alongX, roof, wall, opts.hip));
      if (opts.chimney) {
        const s = Math.min(w, d) * 0.14;
        const chx = cx + (alongX ? w * 0.22 : 0), chy = cy + (alongX ? 0 : d * 0.22);
        this.solid(this.prismFaces([[chx - s, chy - s], [chx + s, chy - s], [chx + s, chy + s], [chx - s, chy + s]], h + roofH * 0.45, h + roofH * 1.15, wall, lighten(wall.dark, 0.1)));
      }
    });
  }

  /** A square block (keep, gatehouse, square tower): crenellated or with a pyramid roof. */
  block(cx: number, cy: number, w: number, d: number, h: number, stone: Tone, cap: { crenel?: boolean; pyramid?: { h: number; tone: Tone } } = {}, opts: { gate?: boolean; windows?: boolean; bias?: number } = {}): void {
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - d / 2, y1 = cy + d / 2;
    const foot: P2[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    this.shadow(foot, h + (cap.pyramid?.h ?? 0.1) * 0.8);
    this.add(Scene.depth(cx, cy) - (opts.bias ?? 0), () => {
      this.solid(
        this.prismFaces(foot, 0, h, stone, cap.pyramid ? null : lighten(stone.light, 0.12), (i) => {
          if (i === 0)
            return (f) => {
              if (opts.gate) this.opening(f, 0.36, 0.64, 0, Math.min(h * 0.5, 0.4), true);
              if (opts.windows !== false) {
                this.opening(f, 0.2, 0.28, h * 0.62, h * 0.8);
                this.opening(f, 0.72, 0.8, h * 0.62, h * 0.8);
              }
            };
          if (i === 1 && opts.windows !== false) return (f) => this.opening(f, 0.45, 0.55, h * 0.6, h * 0.78);
          return undefined;
        }),
      );
      if (cap.pyramid) {
        const apex: V3 = [cx, cy, h + cap.pyramid.h];
        const o = 0.05;
        const c: V3[] = [[x0 - o, y0 - o, h], [x1 + o, y0 - o, h], [x1 + o, y1 + o, h], [x0 - o, y1 + o, h]];
        this.solid(c.map((v, i) => ({ pts: [v, c[(i + 1) % 4], apex], tone: cap.pyramid!.tone, kind: 'roof' as const })));
      } else if (cap.crenel) this.merlons(foot, h, stone, Math.min(0.11, w / 5));
    });
  }

  /**
   * A straight run of curtain wall from (ax, ay) to (bx, by), battlements on
   * its outer edge, an optional gate in the middle. It is cut into short
   * pieces so that the back-to-front order works next to towers.
   */
  wall(ax: number, ay: number, bx: number, by: number, th: number, h: number, stone: Tone, gate = false): void {
    const len = Math.hypot(bx - ax, by - ay);
    const nx = ((by - ay) / len) * (th / 2);
    const ny = (-(bx - ax) / len) * (th / 2);
    const out: P2 = Scene.depth(nx, ny) < 0 ? [nx, ny] : [-nx, -ny];
    const pieces = Math.max(1, Math.ceil(len / 0.3));
    for (let k = 0; k < pieces; k++) {
      const t0 = k / pieces, t1 = (k + 1) / pieces;
      const p0: P2 = [ax + (bx - ax) * t0, ay + (by - ay) * t0];
      const p1: P2 = [ax + (bx - ax) * t1, ay + (by - ay) * t1];
      const foot: P2[] = [[p0[0] + nx, p0[1] + ny], [p1[0] + nx, p1[1] + ny], [p1[0] - nx, p1[1] - ny], [p0[0] - nx, p0[1] - ny]];
      if (area(foot) < 0) foot.reverse();
      this.shadow(foot, h);
      const hasGate = gate && t0 <= 0.5 && t1 > 0.5;
      const pl = len / pieces;
      // Plan points on a cut between two pieces of this run: no ink line there.
      const cuts: P2[] = [];
      if (k > 0) cuts.push(p0);
      if (k < pieces - 1) cuts.push(p1);
      const onCut = (v: V3) => cuts.some(([x, y]) => Math.hypot(v[0] - x, v[1] - y) < th * 0.75);
      const inkEdge = (a: V3, b: V3) => !(onCut(a) && onCut(b) && cuts.some(([x, y]) => Math.hypot(a[0] - x, a[1] - y) < th * 0.75 && Math.hypot(b[0] - x, b[1] - y) < th * 0.75));
      this.add(Scene.depth((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2), () => {
        this.solid(
          this.prismFaces(foot, 0, h, stone, lighten(stone.light, 0.08), () =>
            hasGate
              ? (f) => {
                  // Only on a long face (the wall's front or back), centred on the middle of the run.
                  const fl = Math.hypot(f[1][0] - f[0][0], f[1][1] - f[0][1]);
                  if (fl < th * 1.2) return;
                  const half = Math.min(0.45, 0.16 / pl);
                  this.opening(f, 0.5 - half, 0.5 + half, 0, h * 0.62, true);
                }
              : undefined,
          ).map((f) => ({ ...f, inkEdge })),
        );
        // A merlon or two along the outer edge.
        const n = Math.max(1, Math.round(pl / 0.2));
        const s = 0.05;
        const pts: P2[] = [];
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) / n;
          pts.push([p0[0] + (p1[0] - p0[0]) * t + out[0] * 0.6, p0[1] + (p1[1] - p0[1]) * t + out[1] * 0.6]);
        }
        for (const [x, y] of pts)
          this.solid(this.prismFaces([[x - s, y - s], [x + s, y - s], [x + s, y + s], [x - s, y + s]], h, h + 0.09, stone, lighten(stone.light, 0.15)).map((f) => ({ ...f, ink: 0.022 })));
      });
    }
  }

  /** A round tower: a cylinder lit on the left, with a cone roof or battlements. */
  tower(cx: number, cy: number, r: number, h: number, stone: Tone, cap: { cone?: { h: number; tone: Tone }; crenel?: boolean }, bias = 0.15, flag?: string): void {
    this.shadow(circle(cx, cy, r), h + (cap.cone?.h ?? 0) * 0.8);
    this.add(Scene.depth(cx, cy) - bias, () => {
      const { ctx } = this.p;
      const [bx, byy] = this.pt(cx, cy, 0);
      const [, ty] = this.pt(cx, cy, h);
      const ry = r * TILT;
      const body = new Path2D();
      body.moveTo(bx - r, ty);
      body.lineTo(bx - r, byy);
      body.ellipse(bx, byy, r, ry, 0, Math.PI, 0, true);
      body.lineTo(bx + r, ty);
      body.ellipse(bx, ty, r, ry, 0, 0, Math.PI, true);
      body.closePath();
      ctx.fillStyle = mixHex(stone.dark, stone.light, 0.95);
      ctx.fill(body);
      ctx.save();
      ctx.clip(body);
      ctx.fillStyle = mixHex(stone.dark, stone.light, 0.55);
      ctx.fillRect(bx - r * 0.05, ty - ry - 0.1, r * 0.5, byy - ty + ry * 2 + 0.2);
      ctx.fillStyle = stone.dark;
      ctx.fillRect(bx + r * 0.45, ty - ry - 0.1, r, byy - ty + ry * 2 + 0.2);
      ctx.restore();
      this.ink(body);
      // A window slit facing us.
      const [wx, wy] = this.pt(cx, cy, h * 0.62);
      ctx.fillStyle = this.p.sym.town.dark;
      ctx.fillRect(wx - r * 0.32, wy + ry * 0.9, r * 0.17, h * ZS * 0.16);
      if (cap.cone) this.cone(bx, ty, r * 1.2, cap.cone.h, cap.cone.tone, flag);
      else {
        const top = new Path2D();
        top.ellipse(bx, ty, r, ry, 0, 0, Math.PI * 2);
        ctx.fillStyle = lighten(stone.light, 0.1);
        ctx.fill(top);
        this.ink(top, 0.035);
        if (cap.crenel) {
          // Merlons round the front half of the rim.
          const n = 5;
          for (let k = 0; k < n; k++) {
            const a = Math.PI * (0.08 + (0.84 * k) / (n - 1));
            const mx = bx + Math.cos(a) * r * 0.92;
            const my = ty + Math.sin(a) * ry * 0.92;
            const s = r * 0.24;
            this.fillPoly([[mx - s / 2, my], [mx - s / 2, my - s * 0.9], [mx + s / 2, my - s * 0.9], [mx + s / 2, my]], k >= n - 2 ? stone.dark : stone.light, 0.022);
          }
        }
      }
    });
  }

  /** A cone roof on the ellipse at (x, y): lit left half, shaded right, a highlight on the lit edge. */
  cone(x: number, y: number, r: number, h: number, tone: Tone, flag?: string): void {
    const { ctx } = this.p;
    const ry = r * TILT;
    const apex: P2 = [x, y - h * ZS];
    const split = Math.acos(0.2);
    const left = new Path2D();
    left.moveTo(apex[0], apex[1]);
    left.lineTo(x - r, y);
    left.ellipse(x, y, r, ry, 0, Math.PI, split, true);
    left.closePath();
    ctx.fillStyle = tone.light;
    ctx.fill(left);
    const right = new Path2D();
    right.moveTo(apex[0], apex[1]);
    right.lineTo(x + Math.cos(split) * r, y + Math.sin(split) * ry);
    right.ellipse(x, y, r, ry, 0, split, 0, true);
    right.closePath();
    ctx.fillStyle = tone.dark;
    ctx.fill(right);
    ctx.strokeStyle = lighten(tone.light, 0.45);
    ctx.lineWidth = lw(this.p, 0.03, 0.5);
    ctx.beginPath();
    ctx.moveTo(apex[0] - r * 0.04, apex[1] + h * ZS * 0.12);
    ctx.lineTo(x - r * 0.62, y + ry * 0.55);
    ctx.stroke();
    const all = new Path2D();
    all.moveTo(apex[0], apex[1]);
    all.lineTo(x - r, y);
    all.ellipse(x, y, r, ry, 0, Math.PI, 0, true);
    all.closePath();
    this.ink(all);
    if (flag) {
      const len = h * ZS * 0.42;
      ctx.strokeStyle = this.p.sym.town.ink;
      ctx.lineWidth = lw(this.p, 0.035, 0.5);
      ctx.beginPath();
      ctx.moveTo(apex[0], apex[1]);
      ctx.lineTo(apex[0], apex[1] - len);
      ctx.stroke();
      this.fillPoly([[apex[0], apex[1] - len], [apex[0] + len * 0.85, apex[1] - len * 0.82], [apex[0], apex[1] - len * 0.62]], flag, 0.025);
    }
  }
}

function area(p: P2[]): number {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] - p[i][0]) * (p[j][1] + p[i][1]);
  return -a / 2;
}

function circle(cx: number, cy: number, r: number, n = 10): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < n; i++) out.push([cx + Math.cos((i / n) * Math.PI * 2) * r, cy + Math.sin((i / n) * Math.PI * 2) * r]);
  return out;
}

/** Convex hull (monotone chain). */
function hull(pts: P2[]): P2[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const crossZ = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: P2[] = [];
  for (const q of p) {
    while (lower.length >= 2 && crossZ(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: P2[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && crossZ(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

// ------------------------------------------------------------------ palettes

/** Number of roof palettes (red, purple, blue, brown): settlement glyphs come in one set per palette. */
export const ROOF_COUNT = 4;

/** Roof palette of a realm's culture. */
export function roofOfCulture(culture: string | undefined): number {
  switch (culture) {
    case 'imperial':
    case 'eastern':
      return 0; // red
    case 'sylvan':
    case 'dark':
      return 1; // purple slate
    case 'nordic':
    case 'dwarven':
      return 2; // blue slate
    default:
      return 3; // brown: saxon, desert, unclaimed land
  }
}

interface Palette {
  roof: Tone;
  /** A second roof colour mixed in for variety (thatch or tile). */
  roof2: Tone;
  plaster: Tone;
  sand: Tone;
  stone: Tone;
  flag: string;
}

function palette(p: Pen, roofIdx: number): Palette {
  const t = p.sym.town;
  const r = t.roofs[roofIdx % t.roofs.length];
  const r2 = t.roofs[roofIdx === 3 ? 0 : 3];
  return {
    roof: { light: r[0], dark: r[1] },
    roof2: { light: r2[0], dark: r2[1] },
    plaster: { light: t.wall2, dark: t.wallShade },
    sand: { light: t.castle[0], dark: t.castle[1] },
    stone: { light: t.stone[0], dark: t.stone[1] },
    flag: p.sym.sea.flag,
  };
}

/** Design and roof palette packed in a settlement glyph's variant number. */
export function splitVariant(g: GlyphDef, designs: number): { design: number; roof: number } {
  return { design: g.variant % designs, roof: Math.floor(g.variant / designs) };
}

export const DESIGNS = { castle: 4, walled: 4, village: 5, fort: 3 } as const;

/** `n` spots spread out in an ellipse, none closer than `gap` to another or to `keep`. */
function spots(rng: Rng, n: number, rx: number, ry: number, gap: number, keep: P2[] = [], tries = 400): P2[] {
  const out: P2[] = [];
  // If they don't all fit, close up a little and keep going: the count asked for always comes out.
  for (let k = 0; out.length < n && gap > 0.05; k++) {
    if (k === tries) {
      k = 0;
      gap *= 0.9;
    }
    const a = rng.range(0, Math.PI * 2);
    const d = Math.sqrt(rng.range(0.08, 1));
    const x = Math.cos(a) * rx * d;
    const y = Math.sin(a) * ry * d;
    // Depth counts extra: in this view a house straight behind another is hidden by it.
    if ([...out, ...keep].some(([qx, qy]) => Math.hypot(qx - x, (qy - y) * 1.9) < gap)) continue;
    out.push([x, y]);
  }
  return out;
}

// ------------------------------------------------------------------ settlements

/**
 * Capital: a ring of curtain wall with round towers and conical roofs, a
 * gatehouse at the front, a tall keep and halls inside. Four designs.
 */
export function capital3(p: Pen, g: GlyphDef, rng: Rng): void {
  const { design: d, roof } = splitVariant(g, DESIGNS.castle);
  const pal = palette(p, roof);
  const s = new Scene(p, g.ax, g.ay, rng);
  const n = [7, 8, 6, 8][d];
  const rx = [1.95, 2.05, 1.85, 2.0][d];
  const ry = rx * [0.86, 0.8, 0.9, 0.84][d];
  // Ring corners, with the front edge centred due south for the gate.
  const ring: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + Math.PI / n + (i * Math.PI * 2) / n;
    const j = rng.range(0.94, 1.04);
    ring.push([Math.cos(a) * rx * j, Math.sin(a) * ry * j]);
  }
  const wallH = 0.5;
  const tr = [0.25, 0.23, 0.27, 0.24][d];
  const tH = wallH + 0.48;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[(i + 1) % n];
    const front = i === n - 1; // the edge across the south
    if (front) {
      // Gatehouse: a square block with the gate, between the two front towers.
      const mx = (ax + bx) / 2, my = (ay + by) / 2;
      s.wall(ax, ay, mx - 0.3, my, 0.14, wallH, pal.sand);
      s.wall(mx + 0.3, my, bx, by, 0.14, wallH, pal.sand);
      s.block(mx, my + 0.02, 0.62, 0.38, wallH + 0.32, pal.sand, { crenel: true }, { gate: true, bias: 0.15 });
    } else s.wall(ax, ay, bx, by, 0.14, wallH, pal.sand);
    s.tower(ax, ay, tr, tH + rng.range(-0.05, 0.12), pal.sand, { cone: { h: tr * 2.6, tone: pal.roof } });
  }
  // Keep and buildings inside.
  const inner: P2[] = [];
  if (d === 1) {
    s.block(0, 0.35, 0.95, 0.72, 1.35, pal.sand, { crenel: true });
    for (const [x, y] of [[-0.47, -0.01], [0.47, -0.01], [-0.47, 0.71], [0.47, 0.71]] as P2[]) s.tower(x, y, 0.15, 1.62, pal.sand, { cone: { h: 0.45, tone: pal.roof } }, 0.05);
    inner.push([0, 0.35]);
  } else {
    const kx = [0.1, 0, -0.2, 0.25][d];
    s.tower(kx, 0.45, [0.44, 0, 0.4, 0.42][d], [1.7, 0, 1.55, 1.6][d], pal.sand, { cone: { h: 1.05, tone: pal.roof } }, 0.05, pal.flag);
    inner.push([kx, 0.45]);
    if (d !== 0) {
      const ox = kx > 0 ? -0.8 : 0.75;
      s.tower(ox, 0.75, 0.22, 1.25, pal.sand, { cone: { h: 0.62, tone: pal.roof } }, 0.05);
      inner.push([ox, 0.75]);
    }
  }
  const halls = spots(rng, [3, 2, 3, 4][d], rx * 0.62, ry * 0.6, 0.75, inner);
  for (const [x, y] of halls) {
    const along = rng.next() < 0.6;
    s.house(x, y, along ? rng.range(0.7, 0.95) : 0.45, along ? 0.42 : rng.range(0.65, 0.85), 0.42, 0.32, along, pal.sand, pal.roof);
  }
  s.render();
}

/** Town: houses packed round a central tower (or a church), sometimes a stretch of wall. Four designs. */
export function town3(p: Pen, g: GlyphDef, rng: Rng): void {
  const { design: d, roof } = splitVariant(g, DESIGNS.walled);
  const pal = palette(p, roof);
  const s = new Scene(p, g.ax, g.ay, rng);
  const keep: P2[] = [[0, 0.15]];
  if (d === 0) s.tower(0, 0.15, 0.3, 1.35, pal.sand, { cone: { h: 0.85, tone: pal.roof } }, 0.05, pal.flag);
  else if (d === 1) s.block(0, 0.15, 0.5, 0.5, 1.3, pal.sand, { pyramid: { h: 0.7, tone: pal.roof } });
  else if (d === 2) {
    // A church: nave with a spire at its west end.
    s.house(0.25, 0.15, 1.0, 0.44, 0.55, 0.38, true, pal.plaster, pal.roof2);
    s.block(-0.43, 0.15, 0.36, 0.36, 1.2, pal.plaster, { pyramid: { h: 0.95, tone: pal.roof } });
    keep.push([0.55, 0.15], [-0.43, 0.15]);
  } else {
    s.tower(-0.15, 0.2, 0.32, 1.2, pal.sand, { crenel: true }, 0.05, undefined);
    s.house(0.5, 0.35, 0.75, 0.42, 0.5, 0.36, true, pal.sand, pal.roof);
    keep.push([0.5, 0.35]);
  }
  const n = [7, 8, 7, 6][d];
  for (const [x, y] of spots(rng, n, 1.5, 1.05, 0.7, keep)) {
    const along = rng.next() < 0.55;
    const w = rng.range(0.55, 0.72);
    const dd = rng.range(0.38, 0.46);
    s.house(x, y, along ? w : dd, along ? dd : w, rng.range(0.36, 0.46), rng.range(0.3, 0.4), along, pal.plaster, rng.next() < 0.75 ? pal.roof : pal.roof2, { chimney: rng.next() < 0.3 });
  }
  if (d === 1 || d === 3) {
    // A stretch of town wall across the front with a tower at each end.
    s.wall(-1.2, -1.05, 0.9, -1.25, 0.12, 0.38, pal.sand, true);
    s.tower(-1.2, -1.05, 0.17, 0.62, pal.sand, { cone: { h: 0.42, tone: pal.roof } });
    s.tower(0.9, -1.25, 0.17, 0.62, pal.sand, { cone: { h: 0.42, tone: pal.roof } });
  }
  s.render();
}

/** Village: three to five small houses in a loose clump. Five designs. */
export function villageSpots(rng: Rng, design: number): P2[] {
  return spots(rng, [3, 3, 4, 4, 5][design], 0.86, 0.62, 0.62);
}

export function village3(p: Pen, g: GlyphDef, rng: Rng): void {
  const { design: d, roof } = splitVariant(g, DESIGNS.village);
  const pal = palette(p, roof);
  const s = new Scene(p, g.ax, g.ay, rng);
  for (const [x, y] of villageSpots(rng, d)) {
    const along = rng.next() < 0.6;
    const w = rng.range(0.58, 0.72);
    const dd = rng.range(0.38, 0.46);
    s.house(x, y, along ? w : dd, along ? dd : w, rng.range(0.33, 0.4), rng.range(0.3, 0.36), along, pal.plaster, rng.next() < 0.6 ? pal.roof : pal.roof2, { hip: d === 4 && rng.next() < 0.5 });
  }
  s.render();
}

/** Fort: a square of grey stone walls, four corner towers, a keep with small spires. Three designs. */
export function fort3(p: Pen, g: GlyphDef, rng: Rng): void {
  const { design: d, roof } = splitVariant(g, DESIGNS.fort);
  const pal = palette(p, roof);
  const s = new Scene(p, g.ax, g.ay, rng);
  const a = 0.78;
  const c: P2[] = [[-a, -a], [a, -a], [a, a], [-a, a]];
  // Walls: back, sides, then the front with its gate (order doesn't matter: sorted by depth).
  s.wall(c[3][0], c[3][1], c[2][0], c[2][1], 0.16, 0.5, pal.stone);
  s.wall(c[0][0], c[0][1], c[3][0], c[3][1], 0.16, 0.5, pal.stone);
  s.wall(c[1][0], c[1][1], c[2][0], c[2][1], 0.16, 0.5, pal.stone);
  s.wall(c[0][0], c[0][1], c[1][0], c[1][1], 0.16, 0.5, pal.stone, true);
  // Keep in the middle, a little back.
  s.block(0, 0.12, 0.72, 0.6, 0.95, pal.stone, d === 2 ? { pyramid: { h: 0.55, tone: pal.roof } } : { crenel: true });
  if (d !== 2) {
    s.tower(-0.12, 0.28, 0.12, 1.25, pal.stone, { cone: { h: 0.55, tone: pal.roof } }, 0.02, d === 0 ? pal.flag : undefined);
    if (d === 1) s.tower(0.2, 0.0, 0.1, 1.12, pal.stone, { cone: { h: 0.45, tone: pal.roof } }, 0.02);
  }
  // Corner towers last at each depth (bias): square and crenellated, or round.
  for (const [x, y] of c) {
    if (d === 2) s.tower(x, y, 0.24, 0.82, pal.stone, { crenel: true });
    else {
      // Bias: a corner tower is drawn after the bits of wall that run into it.
      s.block(x, y, 0.42, 0.42, 0.85, pal.stone, { crenel: true }, { bias: 0.15 });
    }
  }
  s.render();
}
