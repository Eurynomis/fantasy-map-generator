import { createRng, type Rng } from '../core/random';
import { GLYPHS, type GlyphDef, type Sheet } from './glyphs';
import type { SymbolStyle } from './style';
import { anchor, chapel, pier, ruin, serpent, ship, watchtower, windmill } from './sprites-places';
import { capital3, fort3, town3, village3 } from './sprites-oblique';

/**
 * Sprite atlas: every glyph variant is drawn once with vector strokes into a
 * bitmap, then the map stamps them with drawImage (thousands per frame are
 * cheap; drawing that many hatched vector shapes is not).
 *
 * Atlases are made per style and per resolution tier (pixels per cell), lazily:
 * the overview only ever builds the small ones. Mountains, which are scaled up
 * a lot, get their own atlas so the small glyphs don't pay for their size.
 *
 * Light comes from the north-west: the west face is lit and the east face is
 * shaded with parallel hatching; foliage is light on top and dark below.
 */

export const TIERS = [5, 12, 28, 56] as const;

/** Index of the smallest tier with at least `pxPerCell` pixels per cell (or the largest). */
export function tierIndex(pxPerCell: number): number {
  for (let i = 0; i < TIERS.length; i++) if (TIERS[i] >= pxPerCell) return i;
  return TIERS.length - 1;
}

export interface Atlas {
  canvas: HTMLCanvasElement;
  tier: number;
  /** Source rectangle of glyph id i: [sx, sy, sw, sh] at 4i. Empty for glyphs not in this atlas. */
  rects: Float32Array;
  /**
   * Make sure glyph `id` is drawn. The settlement sheet is filled on demand (and
   * ahead of time when the page is idle, see warmAtlas): its ¾-view pictures are
   * slow to draw, and drawing all of them at once would stall the first zoom.
   */
  ensure(id: number): void;
  /** True once glyph `id` is drawn. */
  has(id: number): boolean;
}

const cache = new Map<string, Atlas>();

export function getAtlas(styleId: string, sym: SymbolStyle, tier: number, sheet: Sheet): Atlas {
  const key = `${styleId}/${tier}/${sheet}`;
  let a = cache.get(key);
  if (!a) {
    a = buildAtlas(sym, tier, GLYPHS.filter((g) => g.sheet === sheet), sheet === 'town');
    cache.set(key, a);
  }
  return a;
}

const PAD = 2;
const MAX_W = 4096;

function buildAtlas(sym: SymbolStyle, tier: number, glyphs: GlyphDef[], lazy = false): Atlas {
  // Shelf packing, tallest first.
  const items = glyphs
    .map((g) => ({ g, w: Math.ceil(g.w * tier) + PAD * 2, h: Math.ceil(g.h * tier) + PAD * 2 }))
    .sort((a, b) => b.h - a.h);
  let x = 0;
  let y = 0;
  let shelf = 0;
  let width = 0;
  const pos: { g: GlyphDef; x: number; y: number }[] = [];
  for (const it of items) {
    if (x + it.w > MAX_W) {
      x = 0;
      y += shelf;
      shelf = 0;
    }
    pos.push({ g: it.g, x, y });
    x += it.w;
    width = Math.max(width, x);
    shelf = Math.max(shelf, it.h);
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, y + shelf);
  const ctx = canvas.getContext('2d')!;
  const rects = new Float32Array(GLYPHS.length * 4);
  const at = new Map<number, { g: GlyphDef; x: number; y: number }>();
  const drawn = new Uint8Array(GLYPHS.length);
  const draw = (p: { g: GlyphDef; x: number; y: number }) => {
    drawn[p.g.id] = 1;
    ctx.save();
    ctx.translate(p.x + PAD, p.y + PAD);
    ctx.scale(tier, tier);
    ctx.beginPath();
    ctx.rect(-PAD / tier, -PAD / tier, p.g.w + (2 * PAD) / tier, p.g.h + (2 * PAD) / tier);
    ctx.clip();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    drawGlyph({ ctx, tier, sym }, p.g, createRng(`glyph/${p.g.kind}/${p.g.variant}`));
    ctx.restore();
  };
  for (const p of pos) {
    rects.set([p.x + PAD, p.y + PAD, p.g.w * tier, p.g.h * tier], p.g.id * 4);
    at.set(p.g.id, p);
    if (!lazy) draw(p);
  }
  return {
    canvas,
    tier,
    rects,
    ensure: (id) => {
      if (drawn[id]) return;
      const p = at.get(id);
      if (p) draw(p);
    },
    has: (id) => drawn[id] === 1 || !at.has(id),
  };
}

let warmToken = 0;

/**
 * Draw these settlement-sheet glyphs into every tier's atlas while the page is
 * idle, a few milliseconds at a time, finest tiers last; a new call replaces
 * the previous one. Whatever isn't ready when needed is drawn on demand.
 */
export function warmAtlas(styleId: string, sym: SymbolStyle, ids: number[]): void {
  const token = ++warmToken;
  const todo: [number, number][] = [];
  const uniq = [...new Set(ids)];
  for (const t of TIERS) for (const id of uniq) todo.push([t, id]);
  const idle: (cb: () => void) => void =
    typeof requestIdleCallback === 'function' ? (cb) => requestIdleCallback(cb, { timeout: 1500 }) : (cb) => setTimeout(cb, 40);
  const step = () => {
    if (token !== warmToken) return;
    const t0 = performance.now();
    while (todo.length && performance.now() - t0 < 6) {
      const [t, id] = todo.shift()!;
      getAtlas(styleId, sym, t, 'town').ensure(id);
    }
    if (todo.length) idle(step);
  };
  idle(step);
}

/**
 * Draw one glyph with vector strokes straight onto `ctx`, its box at (x0, y0)
 * and `unit` pixels per glyph unit. Used for the few pictures shown larger
 * than the finest atlas tier (a castle seen up close), so they stay sharp;
 * same strokes and same random details as the atlas copy.
 */
export function drawGlyphDirect(ctx: CanvasRenderingContext2D, sym: SymbolStyle, g: GlyphDef, x0: number, y0: number, unit: number): void {
  ctx.save();
  ctx.translate(x0, y0);
  ctx.scale(unit, unit);
  ctx.beginPath();
  ctx.rect(0, 0, g.w, g.h);
  ctx.clip();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  drawGlyph({ ctx, tier: unit, sym }, g, createRng(`glyph/${g.kind}/${g.variant}`));
  ctx.restore();
}

export interface Pen {
  ctx: CanvasRenderingContext2D;
  tier: number;
  sym: SymbolStyle;
}

/** Line width in cells, never thinner than `minPx` device pixels in the atlas. */
export const lw = (p: Pen, cells: number, minPx = 0.75) => Math.max(cells, minPx / p.tier);

const TAU = Math.PI * 2;
type P = [number, number];

function drawGlyph(p: Pen, g: GlyphDef, rng: Rng): void {
  switch (g.kind) {
    case 'mountain':
    case 'mountainSnow':
      return mountain(p, g, rng, g.kind === 'mountainSnow');
    case 'hill':
      return hill(p, g, rng);
    case 'conifer':
      return conifer(p, g, rng);
    case 'broadleaf':
      return broadleaf(p, g, rng);
    case 'jungle':
      return jungle(p, g, rng);
    case 'acacia':
      return acacia(p, g, rng);
    case 'grass':
      return grass(p, g, rng);
    case 'reed':
      return reed(p, g, rng);
    case 'stipple':
      return stipple(p, g, rng);
    case 'slope':
      return slopeHatch(p, g, rng);
    case 'castle':
      return capital3(p, g, rng);
    case 'walled':
      return town3(p, g, rng);
    case 'village':
      return village3(p, g, rng);
    case 'fort':
      return fort3(p, g, rng);
    case 'anchor':
      return anchor(p, g);
    case 'pier':
      return pier(p, g, rng);
    case 'windmill':
      return windmill(p, g, rng);
    case 'church':
      return chapel(p, g, rng);
    case 'tower':
      return watchtower(p, g, rng);
    case 'ruin':
      return ruin(p, g, rng);
    case 'ship':
      return ship(p, g, rng);
    case 'serpent':
      return serpent(p, g, rng);
  }
}

// ------------------------------------------------------------------ helpers

/** Parallel strokes ("/" direction) across a box; the caller sets a clip. */
export function hatch(p: Pen, x0: number, y0: number, x1: number, y1: number, spacing: number, width: number, color: string, rng: Rng, slope = 0.62): void {
  const { ctx } = p;
  ctx.strokeStyle = color;
  ctx.lineWidth = lw(p, width, 0.5);
  ctx.beginPath();
  const span = (y1 - y0) * slope;
  for (let k = x0; k < x1 + span; k += spacing * rng.range(0.85, 1.15)) {
    // Each stroke is slightly broken and wobbly, like a pen line.
    let ya = y0;
    while (ya < y1) {
      const len = (y1 - y0) * rng.range(0.35, 1);
      const yb = Math.min(y1, ya + len);
      const wob = rng.range(-0.02, 0.02);
      ctx.moveTo(k - (ya - y0) * slope + wob, ya);
      ctx.lineTo(k - (yb - y0) * slope - wob, yb);
      ya = yb + (y1 - y0) * rng.range(0.02, 0.08);
    }
  }
  ctx.stroke();
}

/** A lumpy round crown: points on an ellipse joined by outward-bulging curves. */
function blob(cx: number, cy: number, rx: number, ry: number, n: number, rng: Rng, bulge = 0.2): Path2D {
  const path = new Path2D();
  const a0 = rng.next() * TAU;
  const pts: { x: number; y: number; a: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * TAU + rng.range(-0.12, 0.12);
    const r = 1 + rng.range(-0.07, 0.05);
    pts.push({ x: cx + Math.cos(a) * rx * r, y: cy + Math.sin(a) * ry * r, a });
  }
  path.moveTo(pts[0].x, pts[0].y);
  for (let i = 0; i < n; i++) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % n];
    let ab = p1.a;
    if (ab < p0.a) ab += TAU;
    const am = (p0.a + ab) / 2;
    const k = 1 + bulge * rng.range(0.7, 1.3);
    path.quadraticCurveTo(cx + Math.cos(am) * rx * k, cy + Math.sin(am) * ry * k, p1.x, p1.y);
  }
  path.closePath();
  return path;
}

function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
  ctx.fill();
}

/**
 * Shade a foliage shape: light top-left to dark bottom-right, watercolour edge,
 * hatching on the lower right, then the ink outline.
 */
function foliage(p: Pen, path: Path2D, cx: number, cy: number, rx: number, ry: number, col: readonly [string, string, string], rng: Rng, hatchSpacing: number): void {
  const { ctx, sym } = p;
  if (sym.wash) {
    // Pigment bleeding a little past the line.
    ctx.save();
    ctx.translate(rng.range(-0.03, 0.03), rng.range(0.01, 0.05));
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = col[1];
    ctx.fill(path);
    ctx.restore();
  }
  // Light on top, dark underneath (and a little to the east).
  const grad = ctx.createLinearGradient(cx - rx * 0.25, cy - ry, cx + rx * 0.2, cy + ry);
  grad.addColorStop(0, col[0]);
  grad.addColorStop(0.45, col[1]);
  grad.addColorStop(1, col[2]);
  ctx.fillStyle = grad;
  ctx.fill(path);
  ctx.save();
  ctx.clip(path);
  // Watercolour edge darkening.
  ctx.strokeStyle = sym.edge;
  ctx.lineWidth = Math.min(rx, ry) * 0.32;
  ctx.stroke(path);
  // Hatching on the shaded underside, reaching up the east flank.
  ctx.beginPath();
  ctx.moveTo(cx - rx * 1.6, cy + ry * 0.25);
  ctx.lineTo(cx + rx * 1.6, cy - ry * 0.75);
  ctx.lineTo(cx + rx * 2, cy + ry * 2);
  ctx.lineTo(cx - rx * 2, cy + ry * 2);
  ctx.closePath();
  ctx.clip();
  hatch(p, cx - rx * 1.2, cy - ry * 1.2, cx + rx * 1.2, cy + ry * 1.2, hatchSpacing, 0.028, sym.hatch, rng, 0.9);
  ctx.restore();
  ctx.strokeStyle = sym.treeInk;
  ctx.lineWidth = lw(p, 0.055, 0.8);
  ctx.stroke(path);
}

// ------------------------------------------------------------------ mountains

type Shape = 'sharp' | 'round' | 'crag' | 'cliff' | 'mesa';

interface Profile {
  /** Apex → base, west side. */
  left: P[];
  /** Apex → base, east side. */
  right: P[];
  /** Ridge line splitting the lit west face from the shaded east face, apex → base. */
  crease: P[];
}

function profile(rng: Rng, shape: Shape, cx: number, by: number, hw: number, h: number): Profile {
  const ax = cx + rng.range(-0.18, 0.18) * hw;
  const ay = by - h;
  const side = (dir: -1 | 1, n: number, f: (t: number) => number, jx: number, jy: number): P[] => {
    const pts: P[] = [];
    const end = cx + dir * hw;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      let x = ax + (end - ax) * f(t);
      let y = ay + h * t;
      if (i > 0 && i < n) {
        x += rng.range(-jx, jx) * hw;
        y += rng.range(-jy, jy) * h;
      }
      pts.push([x, y]);
    }
    return pts;
  };
  const crease = (from: P, toX: number, n = 5): P[] => {
    const pts: P[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push([from[0] + (toX - from[0]) * t + (i > 0 && i < n ? rng.range(-0.05, 0.05) * hw : 0), from[1] + (by - from[1]) * t]);
    }
    return pts;
  };
  switch (shape) {
    case 'sharp': {
      const left = side(-1, 7, (t) => Math.pow(t, 0.95), 0.06, 0.03);
      const right = side(1, 7, (t) => Math.pow(t, 0.95), 0.06, 0.03);
      // A shoulder on one side.
      const s = rng.chance(0.5) ? left : right;
      const k = 2 + Math.floor(rng.next() * 3);
      s[k][1] -= h * 0.05;
      return { left, right, crease: crease([ax, ay], ax + hw * rng.range(0.12, 0.3)) };
    }
    case 'round': {
      const f = (t: number) => Math.pow(t, 0.55);
      return { left: side(-1, 12, f, 0.015, 0.01), right: side(1, 12, f, 0.015, 0.01), crease: crease([ax, ay], ax + hw * rng.range(0.2, 0.4)) };
    }
    case 'crag': {
      const teeth = (pts: P[]) => {
        for (let i = 1; i < pts.length - 1; i++) {
          if (i % 2) pts[i][1] -= h * rng.range(0.04, 0.09);
          else pts[i][1] += h * rng.range(0.0, 0.04);
        }
        return pts;
      };
      const left = teeth(side(-1, 11, (t) => Math.pow(t, 1.05), 0.05, 0.02));
      const right = teeth(side(1, 11, (t) => Math.pow(t, 1.05), 0.05, 0.02));
      return { left, right, crease: crease([ax, ay], ax + hw * rng.range(0.05, 0.2), 7) };
    }
    case 'cliff': {
      // Gentle west slope, a sheer east face with a scree slope at its foot.
      const left = side(-1, 7, (t) => Math.pow(t, 1.1), 0.05, 0.02);
      const top: P = [ax + hw * 0.22, ay + h * 0.05];
      const right: P[] = [[ax, ay], [ax + hw * 0.12, ay + h * 0.02], top];
      const drop = 6;
      for (let i = 1; i <= drop; i++) {
        const t = i / drop;
        right.push([top[0] + hw * 0.2 * t + rng.range(-0.03, 0.03) * hw, top[1] + (by - h * 0.18 - top[1]) * t]);
      }
      right.push([cx + hw * 0.75, by - h * 0.06]);
      right.push([cx + hw, by]);
      return { left, right, crease: crease(top, top[0] + hw * 0.12, 4) };
    }
    case 'mesa': {
      // Flat top, steep walls, talus at the foot.
      const pw = hw * rng.range(0.3, 0.42);
      const wall = (dir: -1 | 1): P[] => {
        const pts: P[] = [[ax, ay]];
        for (let i = 1; i <= 3; i++) pts.push([ax + dir * pw * (i / 3), ay + rng.range(-0.01, 0.02) * h]);
        const lip: P = [ax + dir * pw, ay];
        for (let i = 1; i <= 4; i++) pts.push([lip[0] + dir * hw * 0.12 * (i / 4), lip[1] + h * 0.62 * (i / 4) + rng.range(-0.02, 0.02) * h]);
        pts.push([cx + dir * hw * 0.78, by - h * 0.12]);
        pts.push([cx + dir * hw, by]);
        return pts;
      };
      return { left: wall(-1), right: wall(1), crease: crease([ax + pw, ay], ax + pw + hw * 0.15, 4) };
    }
  }
}

/** One course of rock on a cliff or mesa wall, in glyph units. */
export interface Course {
  /** Height of the course (centre) and its left and right ends. */
  y: number;
  x0: number;
  x1: number;
  /** How far the middle sags below the straight line, and how much the line tilts from end to end. */
  sag: number;
  tilt: number;
  /** Fractions of the run drawn: one, or two with a gap between. */
  runs: [number, number][];
}

/**
 * Where the strata go on a cliff or mesa wall: three or four courses at irregular heights, each
 * running over part of the wall only and sometimes broken in two, so no two look alike and none
 * reads as a step in a ladder.
 */
export function strataPlan(rng: Rng, cx: number, hw: number, top: number, h: number): Course[] {
  const lines = 3 + (rng.next() < 0.5 ? 1 : 0);
  const out: Course[] = [];
  let y = top + h * rng.range(0.2, 0.3);
  for (let k = 0; k < lines; k++) {
    const x0 = cx - hw * rng.range(0.55, 1);
    const x1 = cx + hw * rng.range(0.4, 1);
    const sag = rng.range(-0.03, 0.03) * h;
    const tilt = rng.range(-0.03, 0.03) * h;
    let runs: [number, number][];
    if (rng.next() < 0.5) {
      const gap = rng.range(0.38, 0.6);
      runs = [[0, gap - 0.05], [gap + 0.05 + rng.range(0, 0.08), 1]];
    } else runs = [[rng.range(0, 0.25), 1 - rng.range(0, 0.25)]];
    out.push({ y, x0, x1, sag, tilt, runs });
    y += h * rng.range(0.09, 0.2);
  }
  return out;
}

/** Rock strata across a cliff or mesa wall (see `strataPlan`): short, uneven, gently wavy lines. */
function strata(ctx: CanvasRenderingContext2D, rng: Rng, cx: number, hw: number, top: number, h: number): void {
  for (const c of strataPlan(rng, cx, hw, top, h)) {
    for (const [a, b] of c.runs) {
      const ya = c.y + c.tilt * ((a - 0.5) * 2);
      const yb = c.y + c.tilt * ((b - 0.5) * 2);
      ctx.moveTo(c.x0 + (c.x1 - c.x0) * a, ya);
      ctx.quadraticCurveTo(c.x0 + (c.x1 - c.x0) * ((a + b) / 2), (ya + yb) / 2 + c.sag, c.x0 + (c.x1 - c.x0) * b, yb);
    }
  }
}

function strokePts(ctx: CanvasRenderingContext2D, pts: P[], move = true): void {
  if (move) ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = move ? 1 : 0; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
}

/** Point at fraction `u` (0 = first point, 1 = last) along a polyline, by index. */
function along(pts: P[], u: number): P {
  const f = Math.min(pts.length - 1.0001, Math.max(0, u * (pts.length - 1)));
  const i = Math.floor(f);
  const t = f - i;
  return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
}

/**
 * Hatch a mountain face with pen strokes that run down the fall line, from
 * the ridge towards the foot, fanning out between two edges (`a` and `b`, both
 * apex → base). Strokes are broken and a little wobbly; those nearer the
 * outer edge run further down, so the face darkens away from the light.
 */
function faceHatch(p: Pen, a: P[], b: P[], spacing: number, width: number, color: string, rng: Rng, minLen = 0.45): void {
  const { ctx } = p;
  const a1 = a[a.length - 1];
  const b1 = b[b.length - 1];
  const wBase = Math.hypot(b1[0] - a1[0], b1[1] - a1[1]);
  const n = Math.max(3, Math.round(wBase / spacing));
  ctx.strokeStyle = color;
  ctx.lineWidth = lw(p, width, 0.5);
  ctx.beginPath();
  for (let k = 0; k < n; k++) {
    const f = (k + rng.range(0.25, 0.75)) / n;
    // Stagger the starts so the strokes don't all pile up at the apex.
    let u = rng.range(0.03, 0.12) + (k % 3) * 0.09;
    const end = Math.min(1, u + rng.range(minLen, 1) * (0.55 + 0.45 * f) + 0.1);
    while (u < end) {
      const seg = Math.min(end, u + rng.range(0.25, 0.6));
      const steps = 4;
      for (let i = 0; i <= steps; i++) {
        const uu = u + ((seg - u) * i) / steps;
        const pa = along(a, uu);
        const pb = along(b, uu);
        const ff = Math.min(0.97, Math.max(0.03, f + rng.range(-0.012, 0.012)));
        const x = pa[0] + (pb[0] - pa[0]) * ff;
        const y = pa[1] + (pb[1] - pa[1]) * ff;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      u = seg + rng.range(0.02, 0.07);
    }
  }
  ctx.stroke();
}

function peak(p: Pen, rng: Rng, shape: Shape, cx: number, by: number, hw: number, h: number, snow: boolean): void {
  const { ctx, sym } = p;
  const pr = profile(rng, shape, cx, by, hw, h);
  const sil = new Path2D();
  const L = pr.left;
  const R = pr.right;
  const C = pr.crease;
  sil.moveTo(L[L.length - 1][0], L[L.length - 1][1]);
  for (let i = L.length - 2; i >= 0; i--) sil.lineTo(L[i][0], L[i][1]);
  for (let i = 1; i < R.length; i++) sil.lineTo(R[i][0], R[i][1]);
  sil.closePath();
  const shade = new Path2D();
  shade.moveTo(C[0][0], C[0][1]);
  for (let i = 1; i < C.length; i++) shade.lineTo(C[i][0], C[i][1]);
  shade.lineTo(R[R.length - 1][0], R[R.length - 1][1]);
  for (let i = R.length - 2; i >= 0; i--) shade.lineTo(R[i][0], R[i][1]);
  shade.lineTo(C[0][0], C[0][1]);
  shade.closePath();

  const top = by - h;
  // 1. Opaque body: the mountain hides what's behind it.
  const body = ctx.createLinearGradient(0, top, 0, by);
  body.addColorStop(0, sym.paper);
  body.addColorStop(1, sym.paperLow);
  ctx.fillStyle = body;
  ctx.fill(sil);

  // 2. Shaded east face: a wash, then dense pen hatching down the fall line.
  ctx.save();
  ctx.clip(sil);
  ctx.clip(shade);
  ctx.fillStyle = sym.rockShade;
  ctx.fillRect(cx - hw - 1, top - 1, hw * 2 + 2, h + 2);
  faceHatch(p, C, R, 0.085, 0.026, sym.hatch, rng);
  // A second, shorter pass along the ridge deepens the shadow right under it.
  const mid: P[] = [];
  for (let i = 0; i <= 8; i++) {
    const a = along(C, i / 8);
    const b = along(R, i / 8);
    mid.push([a[0] + (b[0] - a[0]) * 0.45, a[1] + (b[1] - a[1]) * 0.45]);
  }
  faceHatch(p, C, mid, 0.1, 0.022, sym.hatch, rng, 0.2);
  ctx.restore();

  // 3. Lit west face: spur ridges running down from the crease, each with a
  //    narrow hatched shadow on its east side, and a few slope ticks.
  ctx.save();
  ctx.clip(sil);
  const spurs = shape === 'round' ? 1 + Math.floor(rng.next() * 2) : shape === 'mesa' ? 0 : 2 + Math.floor(rng.next() * 2);
  for (let k = 0; k < spurs; k++) {
    const u = 0.18 + ((k + rng.range(0.1, 0.9)) / Math.max(1, spurs)) * 0.5;
    const s0 = along(C, u);
    const lx = along(L, Math.min(1, u + 0.25))[0];
    const ex = s0[0] + (lx - s0[0]) * rng.range(0.45, 0.8);
    const ey = s0[1] + (by - s0[1]) * rng.range(0.6, 0.95);
    const mx = (s0[0] + ex) / 2 + hw * 0.06;
    const my = (s0[1] + ey) / 2;
    // Shadow strip: short strokes parallel to the spur, on its downhill-east side.
    ctx.strokeStyle = sym.hatch;
    ctx.lineWidth = lw(p, 0.022, 0.45);
    ctx.beginPath();
    const strips = 5;
    for (let j = 1; j <= strips; j++) {
      const t1 = 0.1 + rng.range(0, 0.1);
      const t2 = 0.95 - (j / strips) * 0.55;
      const off = j * 0.075;
      for (let i = 0; i <= 4; i++) {
        const t = t1 + ((t2 - t1) * i) / 4;
        const qx = (1 - t) * (1 - t) * s0[0] + 2 * (1 - t) * t * mx + t * t * ex + off;
        const qy = (1 - t) * (1 - t) * s0[1] + 2 * (1 - t) * t * my + t * t * ey + off * 0.25;
        if (i === 0) ctx.moveTo(qx, qy);
        else ctx.lineTo(qx, qy);
      }
    }
    ctx.stroke();
    ctx.strokeStyle = sym.ink;
    ctx.lineWidth = lw(p, 0.038, 0.55);
    ctx.beginPath();
    ctx.moveTo(s0[0], s0[1]);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.stroke();
  }
  ctx.strokeStyle = sym.hatch;
  ctx.lineWidth = lw(p, 0.026, 0.45);
  ctx.beginPath();
  // Short strokes down the lit slope, following its angle.
  const ticks = 3 + Math.floor(rng.next() * 3);
  for (let k = 0; k < ticks; k++) {
    const q = along(L, rng.range(0.2, 0.85));
    const len = rng.range(0.1, 0.2);
    ctx.moveTo(q[0] + hw * 0.04, q[1] + h * 0.02);
    ctx.lineTo(q[0] + hw * 0.04 + len * 0.7, q[1] + h * 0.02 + len);
  }
  if (shape === 'cliff' || shape === 'mesa') strata(ctx, rng, cx, hw, top, h);
  ctx.stroke();
  ctx.restore();

  // 4. Snow cap above a ragged line, lit and shaded halves.
  if (snow) {
    const sy = top + h * rng.range(0.26, 0.36);
    const cap = new Path2D();
    cap.moveTo(cx - hw - 1, top - 1);
    cap.lineTo(cx + hw + 1, top - 1);
    cap.lineTo(cx + hw + 1, sy);
    const n = 9;
    for (let i = n; i >= 0; i--) {
      const x = cx - hw + (2 * hw * i) / n;
      cap.lineTo(x, sy + (i % 2 ? h * 0.07 : -h * 0.03) + rng.range(-0.02, 0.02) * h);
    }
    cap.lineTo(cx - hw - 1, sy);
    cap.closePath();
    ctx.save();
    ctx.clip(sil);
    ctx.fillStyle = sym.snow;
    ctx.fill(cap);
    ctx.clip(shade);
    ctx.fillStyle = sym.snowShade;
    ctx.fill(cap);
    faceHatch(p, C, R, 0.16, 0.02, sym.snowHatch, rng, 0.2);
    ctx.restore();
  }

  // 5. Ridge line and a bold outline (the foot stays open).
  ctx.strokeStyle = sym.ink;
  ctx.lineWidth = lw(p, 0.05, 0.65);
  ctx.beginPath();
  const reach = Math.max(2, Math.round(C.length * (shape === 'round' ? 0.55 : 0.85)));
  strokePts(ctx, C.slice(0, reach));
  ctx.stroke();
  ctx.lineWidth = lw(p, 0.095, 0.9);
  ctx.beginPath();
  ctx.moveTo(L[L.length - 1][0], L[L.length - 1][1]);
  for (let i = L.length - 2; i >= 0; i--) ctx.lineTo(L[i][0], L[i][1]);
  for (let i = 1; i < R.length; i++) ctx.lineTo(R[i][0], R[i][1]);
  ctx.stroke();
}

/** Let the foot of a mountain glyph melt into the ground instead of ending on a hard edge. */
function fadeFoot(p: Pen, g: GlyphDef, depth: number): void {
  const { ctx } = p;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  const grad = ctx.createLinearGradient(0, g.ay - depth, 0, g.ay + 0.05);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.92)');
  ctx.fillStyle = grad;
  ctx.fillRect(-1, g.ay - depth, g.w + 2, g.h - g.ay + depth + 1);
  ctx.restore();
}

function mountain(p: Pen, g: GlyphDef, rng: Rng, snow: boolean): void {
  mountainPeaks(p, g, rng, snow);
  fadeFoot(p, g, 0.6);
}

function mountainPeaks(p: Pen, g: GlyphDef, rng: Rng, snow: boolean): void {
  const cx = g.ax;
  const by = g.ay;
  const back = by - 0.12; // peaks behind stand a little higher up the sheet
  switch (g.variant) {
    case 0: // tall sharp peak
      return peak(p, rng, 'sharp', cx, by, 2.8, 5.1, snow);
    case 1: // leaning sharp peak
      return peak(p, rng, 'sharp', cx + 0.2, by, 3.0, 4.6, snow);
    case 2: // broad sharp peak
      return peak(p, rng, 'sharp', cx, by, 3.2, 3.8, snow);
    case 3: // dome
      return peak(p, rng, 'round', cx, by, 3.0, 3.5, snow);
    case 4: // rounded double hump
      peak(p, rng, 'round', cx - 1.5, back, 2.2, 2.9, snow);
      return peak(p, rng, 'round', cx + 0.5, by, 2.7, 3.7, snow);
    case 5: // twin sharp peaks
      peak(p, rng, 'sharp', cx + 1.6, back, 2.1, 3.9, snow);
      return peak(p, rng, 'sharp', cx - 0.4, by, 2.7, 5.1, snow);
    case 6: // sharp peak with a rounded shoulder behind
      peak(p, rng, 'round', cx - 1.7, back, 2.2, 3.0, snow);
      return peak(p, rng, 'sharp', cx + 0.3, by, 2.8, 4.8, snow);
    case 7: // jagged crag
      return peak(p, rng, 'crag', cx, by, 3.0, 5.0, snow);
    case 8: // escarpment with a sheer east face
      return peak(p, rng, 'cliff', cx - 0.3, by, 3.0, 4.3, snow);
    case 9: // mesa
      return peak(p, rng, 'mesa', cx, by, 3.2, 3.0, snow);
    case 10: // three peaks in a row
      peak(p, rng, 'sharp', cx - 2.0, back - 0.1, 1.9, 3.2, snow);
      peak(p, rng, 'sharp', cx + 2.0, back, 2.0, 3.5, snow);
      return peak(p, rng, 'sharp', cx, by, 2.6, 4.8, snow);
    default: // 11: needle spire
      return peak(p, rng, 'crag', cx, by, 2.4, 5.5, snow);
  }
}

function hill(p: Pen, g: GlyphDef, rng: Rng): void {
  const { ctx, sym } = p;
  const by = g.ay;
  const arc = (cx: number, hw: number, h: number, ticks: number) => {
    const lean = rng.range(-0.15, 0.15);
    ctx.beginPath();
    ctx.moveTo(cx - hw, by);
    ctx.bezierCurveTo(cx - hw * (0.55 - lean), by - h * 1.33, cx + hw * (0.3 + lean), by - h * 1.36, cx + hw, by);
    // A faint wash inside the mound, so a row of hills reads as ground rising.
    ctx.fillStyle = sym.shadow;
    ctx.globalAlpha = 0.35;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = sym.ink;
    ctx.lineWidth = lw(p, 0.15, 1.1);
    ctx.stroke();
    // A few short strokes under the east side.
    ctx.strokeStyle = sym.hatch;
    ctx.lineWidth = lw(p, 0.07, 0.8);
    ctx.beginPath();
    for (let k = 0; k < ticks; k++) {
      const t = 0.58 + (k / Math.max(1, ticks)) * 0.32;
      const x = cx - hw + 2 * hw * t;
      const top = by - h * 4 * t * (1 - t) * 0.95;
      ctx.moveTo(x + 0.05, top + 0.1);
      ctx.lineTo(x - 0.12, top + 0.1 + Math.min(0.42, (by - top) * 0.7));
    }
    ctx.stroke();
  };
  const cx = g.ax;
  switch (g.variant) {
    case 0:
      return arc(cx, 1.8, 0.8, 3);
    case 1:
      return arc(cx, 1.5, 0.95, 4);
    case 2:
      arc(cx - 0.9, 1.2, 0.6, 2);
      return arc(cx + 0.6, 1.4, 0.85, 3);
    case 3:
      return arc(cx, 1.9, 0.6, 2);
    default:
      arc(cx + 0.9, 1.1, 0.55, 2);
      return arc(cx - 0.4, 1.5, 0.85, 3);
  }
}

// ------------------------------------------------------------------ trees

function trunk(p: Pen, x0: number, y0: number, x1: number, y1: number, width = 0.08): void {
  const { ctx, sym } = p;
  ctx.strokeStyle = sym.trunk;
  ctx.lineWidth = lw(p, width, 0.7);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

function broadleaf(p: Pen, g: GlyphDef, rng: Rng): void {
  const { ctx, sym } = p;
  const cx = g.ax + rng.range(-0.04, 0.04);
  const base = g.ay;
  const rx = rng.range(0.62, 0.76);
  const ry = rx * rng.range(0.86, 0.98);
  const cy = base - 0.3 - ry;
  ellipse(ctx, cx + 0.2, base - 0.02, rx * 0.85, 0.13, sym.shadow);
  trunk(p, cx, base, cx + rng.range(-0.03, 0.03), cy + ry * 0.5);
  const crown = blob(cx, cy, rx, ry, 7 + Math.floor(rng.next() * 3), rng, 0.2);
  foliage(p, crown, cx, cy, rx, ry, sym.trees.broadleaf, rng, 0.085);
  // Leaf clumps: a few small scallops inside the crown.
  ctx.strokeStyle = sym.treeInk;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = lw(p, 0.03, 0.5);
  ctx.beginPath();
  const clumps = 2 + Math.floor(rng.next() * 3);
  for (let k = 0; k < clumps; k++) {
    const a = rng.range(-2.6, 0.2);
    const r = rng.range(0.25, 0.6);
    const x = cx + Math.cos(a) * rx * r;
    const y = cy + Math.sin(a) * ry * r + 0.05;
    const s = rng.range(0.12, 0.2);
    ctx.moveTo(x - s, y);
    ctx.quadraticCurveTo(x, y + s * 0.9, x + s, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function conifer(p: Pen, g: GlyphDef, rng: Rng): void {
  const { ctx, sym } = p;
  const cx = g.ax;
  const base = g.ay;
  const H = rng.range(1.7, 2.05);
  const hw0 = rng.range(0.5, 0.62) * (g.variant % 2 ? 0.88 : 1);
  const tiers = 3 + (g.variant % 3 === 0 ? 1 : 0);
  const top = base - 0.2 - H;
  ellipse(ctx, cx + 0.18, base - 0.02, hw0 * 0.9, 0.11, sym.shadow);
  trunk(p, cx, base, cx, base - 0.3);
  const col = sym.trees.conifer;
  for (let i = tiers - 1; i >= 0; i--) {
    const aY = top + (i / tiers) * H * 0.62;
    const bY = top + H * (0.4 + (0.6 * i) / Math.max(1, tiers - 1));
    const hw = hw0 * (0.48 + (0.52 * (i + 1)) / tiers);
    const path = new Path2D();
    path.moveTo(cx, aY);
    path.quadraticCurveTo(cx + hw * 0.45, aY + (bY - aY) * 0.55, cx + hw, bY);
    const teeth = 3 + Math.floor(rng.next() * 2);
    for (let k = 1; k <= teeth * 2; k++) {
      const x = cx + hw - (2 * hw * k) / (teeth * 2);
      path.lineTo(x, k % 2 ? bY - 0.09 - rng.range(0, 0.04) : bY + rng.range(-0.02, 0.02));
    }
    path.quadraticCurveTo(cx - hw * 0.45, aY + (bY - aY) * 0.55, cx, aY);
    path.closePath();
    if (sym.wash) {
      ctx.save();
      ctx.globalAlpha = 0.3;
      ctx.translate(0.03, 0.04);
      ctx.fillStyle = col[1];
      ctx.fill(path);
      ctx.restore();
    }
    const grad = ctx.createLinearGradient(cx - hw, 0, cx + hw, 0);
    grad.addColorStop(0, col[0]);
    grad.addColorStop(0.46, col[1]);
    grad.addColorStop(0.54, col[2]);
    grad.addColorStop(1, col[2]);
    ctx.fillStyle = grad;
    ctx.fill(path);
    ctx.save();
    ctx.clip(path);
    ctx.beginPath();
    ctx.rect(cx + 0.02, aY - 0.1, hw + 0.2, bY - aY + 0.3);
    ctx.clip();
    hatch(p, cx, aY, cx + hw + 0.3, bY + 0.1, 0.075, 0.026, sym.hatch, rng, 0.35);
    ctx.restore();
    ctx.strokeStyle = sym.treeInk;
    ctx.lineWidth = lw(p, 0.05, 0.75);
    ctx.stroke(path);
  }
}

function jungle(p: Pen, g: GlyphDef, rng: Rng): void {
  const { ctx, sym } = p;
  const cx = g.ax;
  const base = g.ay;
  const cy = base - 1.0;
  ellipse(ctx, cx + 0.22, base - 0.03, 0.95, 0.15, sym.shadow);
  trunk(p, cx - 0.25, base, cx - 0.2, cy + 0.3, 0.07);
  trunk(p, cx + 0.3, base - 0.02, cx + 0.25, cy + 0.3, 0.07);
  // Back lobes first, front lobes last: a dense, layered clump.
  const lobes: [number, number, number][] = [
    [-0.45, -0.38, 0.46],
    [0.42, -0.42, 0.48],
    [0.0, -0.62, 0.5],
    [-0.62, 0.08, 0.46],
    [0.62, 0.06, 0.45],
    [-0.15, 0.22, 0.52],
    [0.3, 0.3, 0.46],
  ];
  const skip = g.variant % 3;
  lobes.forEach(([ox, oy, r], k) => {
    if (k === skip && g.variant > 1) return;
    const rr = r * rng.range(0.9, 1.1);
    const x = cx + ox + rng.range(-0.05, 0.05);
    const y = cy + oy + rng.range(-0.04, 0.04);
    const path = blob(x, y, rr, rr * 0.92, 7, rng, 0.22);
    foliage(p, path, x, y, rr, rr * 0.92, sym.trees.jungle, rng, 0.08);
  });
}

function acacia(p: Pen, g: GlyphDef, rng: Rng): void {
  const { ctx, sym } = p;
  const cx = g.ax;
  const base = g.ay;
  const cy = base - 0.98;
  ellipse(ctx, cx + 0.18, base - 0.02, 0.7, 0.1, sym.shadow);
  ctx.strokeStyle = sym.trunk;
  ctx.lineWidth = lw(p, 0.065, 0.7);
  ctx.beginPath();
  ctx.moveTo(cx, base);
  ctx.quadraticCurveTo(cx - 0.08, base - 0.35, cx - 0.02, cy + 0.32);
  ctx.moveTo(cx - 0.02, cy + 0.32);
  ctx.lineTo(cx - 0.36, cy + 0.08);
  ctx.moveTo(cx - 0.02, cy + 0.32);
  ctx.lineTo(cx + 0.32, cy + 0.06);
  ctx.stroke();
  const rx = rng.range(0.85, 1.0);
  const ry = rng.range(0.22, 0.27);
  const crown = blob(cx + rng.range(-0.05, 0.05), cy, rx, ry, 9, rng, 0.3);
  foliage(p, crown, cx, cy, rx, ry, sym.trees.acacia, rng, 0.08);
}

function grass(p: Pen, g: GlyphDef, rng: Rng): void {
  const { ctx, sym } = p;
  const x0 = g.ax;
  const y0 = g.ay;
  ctx.strokeStyle = sym.grass;
  ctx.lineWidth = lw(p, 0.04, 0.6);
  ctx.beginPath();
  const blades = 3 + g.variant + Math.floor(rng.next() * 2);
  for (let k = 0; k < blades; k++) {
    const bx = x0 + rng.range(-0.14, 0.14);
    const a = -Math.PI / 2 + ((k / Math.max(1, blades - 1)) - 0.5) * 1.3 + rng.range(-0.15, 0.15);
    const len = rng.range(0.24, 0.48);
    const ex = bx + Math.cos(a) * len;
    const ey = y0 + Math.sin(a) * len;
    ctx.moveTo(bx, y0);
    ctx.quadraticCurveTo(bx + Math.cos(a) * len * 0.5 - 0.04, y0 + Math.sin(a) * len * 0.6, ex, ey);
  }
  ctx.stroke();
}

/** A loose cluster of pen dots. */
function stipple(p: Pen, g: GlyphDef, rng: Rng): void {
  const { ctx, sym } = p;
  ctx.fillStyle = sym.stipple;
  const n = 5 + g.variant + Math.floor(rng.next() * 3);
  for (let k = 0; k < n; k++) {
    const a = rng.next() * TAU;
    const r = Math.sqrt(rng.next());
    const x = g.ax + Math.cos(a) * r * 0.58;
    const y = g.ay - 0.1 + Math.sin(a) * r * 0.36;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(rng.range(0.028, 0.055), 0.45 / p.tier), 0, TAU);
    ctx.fill();
  }
}

/** Short parallel strokes falling to the south-east: the shaded side of a slope. */
function slopeHatch(p: Pen, g: GlyphDef, rng: Rng): void {
  const { ctx, sym } = p;
  ctx.strokeStyle = sym.slope;
  ctx.lineWidth = lw(p, 0.045, 0.6);
  ctx.beginPath();
  const n = 3 + (g.variant % 3);
  for (let k = 0; k < n; k++) {
    const x = g.ax - 0.5 + (k / Math.max(1, n - 1)) * 1.0 + rng.range(-0.05, 0.05);
    const y = g.ay - 0.38 + Math.abs(k - (n - 1) / 2) * 0.09 + rng.range(-0.05, 0.05);
    const len = rng.range(0.3, 0.5) * (1 - Math.abs(k - (n - 1) / 2) * 0.12);
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + len * 0.3, y + len * 0.5, x + len * 0.42, y + len * 0.95);
  }
  ctx.stroke();
}

function reed(p: Pen, g: GlyphDef, rng: Rng): void {
  const { ctx, sym } = p;
  const x0 = g.ax;
  const y0 = g.ay;
  // Water lines at the foot.
  ctx.strokeStyle = sym.water;
  ctx.lineWidth = lw(p, 0.035, 0.6);
  ctx.beginPath();
  ctx.moveTo(x0 - 0.42, y0);
  ctx.lineTo(x0 + 0.38, y0);
  ctx.moveTo(x0 - 0.2, y0 + 0.08);
  ctx.lineTo(x0 + 0.24, y0 + 0.08);
  ctx.stroke();
  ctx.strokeStyle = sym.reed;
  ctx.lineWidth = lw(p, 0.035, 0.6);
  ctx.beginPath();
  const stems = 3 + g.variant;
  const heads: P[] = [];
  for (let k = 0; k < stems; k++) {
    const bx = x0 + (k / Math.max(1, stems - 1) - 0.5) * 0.45 + rng.range(-0.04, 0.04);
    const h = rng.range(0.45, 0.78);
    const lean = rng.range(-0.12, 0.12);
    ctx.moveTo(bx, y0);
    ctx.quadraticCurveTo(bx + lean * 0.3, y0 - h * 0.6, bx + lean, y0 - h);
    if (k % 2 === 0) heads.push([bx + lean * 0.95, y0 - h + 0.1]);
  }
  ctx.stroke();
  ctx.fillStyle = sym.reed;
  for (const [x, y] of heads) {
    ctx.beginPath();
    ctx.ellipse(x, y, 0.04, 0.1, 0, 0, TAU);
    ctx.fill();
  }
}
