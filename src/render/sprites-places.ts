import type { Rng } from '../core/random';
import type { GlyphDef } from './glyphs';
import { hatch, lw, type Pen } from './sprites';

/**
 * Pictures of settlements (castle, walled town, village, port anchor) and sea
 * decorations (sailing ship, sea serpent), drawn once into the sprite atlas
 * like the mountains. Light comes from the north-west: right-hand faces are in
 * shade and carry a little hatching.
 */

type P = [number, number];

function poly(ctx: CanvasRenderingContext2D, pts: P[]): Path2D {
  const path = new Path2D();
  path.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) path.lineTo(pts[i][0], pts[i][1]);
  path.closePath();
  void ctx;
  return path;
}

function fillInk(p: Pen, path: Path2D, fill: string, width = 0.06): void {
  const { ctx } = p;
  ctx.fillStyle = fill;
  ctx.fill(path);
  ctx.strokeStyle = p.sym.town.ink;
  ctx.lineWidth = lw(p, width, 0.7);
  ctx.stroke(path);
}

/** A round tower: lit left half, shaded right half, conical roof (or battlements), a window slit. */
function tower(p: Pen, cx: number, by: number, w: number, h: number, roofH: number, rng: Rng, crenel = false): void {
  const { ctx, sym } = p;
  const t = sym.town;
  const top = by - h;
  const body = poly(ctx, [
    [cx - w / 2, by],
    [cx - w / 2, top],
    [cx + w / 2, top],
    [cx + w / 2, by],
  ]);
  ctx.fillStyle = t.wall;
  ctx.fill(body);
  ctx.fillStyle = t.wallShade;
  ctx.fillRect(cx + w * 0.08, top, w * 0.42, h);
  ctx.save();
  ctx.clip(body);
  hatch(p, cx + w * 0.1, top, cx + w / 2 + 0.2, by, 0.09, 0.02, sym.hatch, rng, 0.4);
  ctx.restore();
  ctx.strokeStyle = t.ink;
  ctx.lineWidth = lw(p, 0.055, 0.7);
  ctx.stroke(body);
  // Window slit.
  ctx.fillStyle = t.dark;
  ctx.fillRect(cx - w * 0.12, top + h * 0.28, w * 0.16, h * 0.18);
  if (crenel) {
    const n = 3;
    const cw = w / (n * 2 - 1);
    ctx.fillStyle = t.wall;
    for (let i = 0; i < n; i++) {
      const x = cx - w / 2 + i * 2 * cw;
      const m = poly(ctx, [
        [x, top],
        [x, top - cw * 0.9],
        [x + cw, top - cw * 0.9],
        [x + cw, top],
      ]);
      fillInk(p, m, i === n - 1 ? t.wallShade : t.wall, 0.045);
    }
    return;
  }
  const ov = w * 0.12;
  const roofL = poly(ctx, [
    [cx - w / 2 - ov, top],
    [cx, top - roofH],
    [cx, top],
  ]);
  const roofR = poly(ctx, [
    [cx, top - roofH],
    [cx + w / 2 + ov, top],
    [cx, top],
  ]);
  ctx.fillStyle = t.roof;
  ctx.fill(roofL);
  ctx.fillStyle = t.roofShade;
  ctx.fill(roofR);
  const roof = poly(ctx, [
    [cx - w / 2 - ov, top],
    [cx, top - roofH],
    [cx + w / 2 + ov, top],
  ]);
  ctx.strokeStyle = t.ink;
  ctx.lineWidth = lw(p, 0.055, 0.7);
  ctx.stroke(roof);
}

/** A stretch of wall with battlements and an optional gate. */
function wall(p: Pen, x0: number, x1: number, by: number, h: number, gate: boolean): void {
  const { ctx } = p;
  const t = p.sym.town;
  const top = by - h;
  const body = poly(ctx, [
    [x0, by],
    [x0, top],
    [x1, top],
    [x1, by],
  ]);
  fillInk(p, body, t.wall, 0.055);
  // Shade along the foot.
  ctx.fillStyle = t.wallShade;
  ctx.globalAlpha = 0.7;
  ctx.fillRect(x0, by - h * 0.28, x1 - x0, h * 0.28);
  ctx.globalAlpha = 1;
  const cw = 0.16;
  for (let x = x0; x + cw <= x1 + 0.01; x += cw * 2) {
    fillInk(
      p,
      poly(ctx, [
        [x, top],
        [x, top - cw * 0.85],
        [x + cw, top - cw * 0.85],
        [x + cw, top],
      ]),
      t.wall,
      0.04,
    );
  }
  if (gate) {
    const gx = (x0 + x1) / 2;
    const gw = Math.min(0.42, (x1 - x0) * 0.25);
    const arch = new Path2D();
    arch.moveTo(gx - gw / 2, by);
    arch.lineTo(gx - gw / 2, by - h * 0.55);
    arch.arc(gx, by - h * 0.55, gw / 2, Math.PI, 0);
    arch.lineTo(gx + gw / 2, by);
    arch.closePath();
    ctx.fillStyle = t.dark;
    ctx.fill(arch);
  }
}

interface HouseColours {
  wall: string;
  wallShade: string;
  roof: string;
  roofShade: string;
}

/** Wall and roof colours for the i-th house of a group: roofs alternate red and brown, walls grey and cream. */
function houseColours(p: Pen, i: number, rng: Rng): HouseColours {
  const t = p.sym.town;
  const brown = (i + (rng.next() < 0.3 ? 1 : 0)) % 2 === 1;
  const cream = rng.next() < 0.45;
  return {
    wall: cream ? t.wall2 : t.wall,
    wallShade: t.wallShade,
    roof: brown ? t.roof2 : t.roof,
    roofShade: brown ? t.roofShade2 : t.roofShade,
  };
}

/** A gabled house seen from the south-west: front gable, shaded side wall and roof. */
function house(p: Pen, x: number, by: number, w: number, h: number, roofH: number, d: number, c?: HouseColours): void {
  const { ctx } = p;
  const t = c ?? p.sym.town;
  const top = by - h;
  const side = poly(ctx, [
    [x + w / 2, by],
    [x + w / 2, top],
    [x + w / 2 + d, top - d * 0.45],
    [x + w / 2 + d, by - d * 0.45],
  ]);
  fillInk(p, side, t.wallShade, 0.05);
  const roofSide = poly(ctx, [
    [x, top - roofH],
    [x + d, top - roofH - d * 0.45],
    [x + w / 2 + d + 0.03, top - d * 0.45 + 0.02],
    [x + w / 2 + 0.03, top + 0.02],
  ]);
  fillInk(p, roofSide, t.roofShade, 0.05);
  const front = poly(ctx, [
    [x - w / 2, by],
    [x - w / 2, top],
    [x, top - roofH],
    [x + w / 2, top],
    [x + w / 2, by],
  ]);
  fillInk(p, front, t.wall, 0.05);
  // Roof edge over the gable.
  const eave = poly(ctx, [
    [x - w / 2 - 0.05, top + 0.03],
    [x, top - roofH - 0.02],
    [x + w / 2 + 0.05, top + 0.03],
    [x + w / 2 - 0.02, top + 0.11],
    [x, top - roofH + 0.1],
    [x - w / 2 + 0.02, top + 0.11],
  ]);
  fillInk(p, eave, t.roof, 0.04);
  const dark = p.sym.town.dark;
  ctx.fillStyle = dark;
  ctx.fillRect(x - w * 0.1, by - h * 0.55, w * 0.2, h * 0.55);
}

/** A long house seen side-on: wall with a long roof and a chimney. */
function longHouse(p: Pen, x: number, by: number, w: number, h: number, roofH: number, c: HouseColours): void {
  const { ctx } = p;
  const top = by - h;
  fillInk(p, poly(ctx, [[x - w / 2, by], [x - w / 2, top], [x + w / 2, top], [x + w / 2, by]]), c.wall, 0.05);
  ctx.fillStyle = c.wallShade;
  ctx.globalAlpha = 0.6;
  ctx.fillRect(x + w * 0.2, top, w * 0.3, h);
  ctx.globalAlpha = 1;
  fillInk(p, poly(ctx, [[x - w / 2 - 0.06, top + 0.02], [x - w / 2 + roofH * 0.6, top - roofH], [x + w / 2 - roofH * 0.6, top - roofH], [x + w / 2 + 0.06, top + 0.02]]), c.roof, 0.05);
  fillInk(p, poly(ctx, [[x + w * 0.05, top - roofH * 0.55], [x + w * 0.05, top - roofH * 1.25], [x + w * 0.05 + 0.09, top - roofH * 1.25], [x + w * 0.05 + 0.09, top - roofH * 0.55]]), c.wallShade, 0.035);
  ctx.fillStyle = p.sym.town.dark;
  ctx.fillRect(x - w * 0.3, by - h * 0.5, w * 0.1, h * 0.5);
  ctx.fillRect(x + w * 0.05, by - h * 0.6, w * 0.08, h * 0.22);
}

/** A church: nave with a tall spire at its west end. */
function church(p: Pen, x: number, by: number, s: number, rng: Rng): void {
  const t = p.sym.town;
  longHouse(p, x + 0.32 * s, by, 0.85 * s, 0.42 * s, 0.32 * s, { wall: t.wall2, wallShade: t.wallShade, roof: t.roof2, roofShade: t.roofShade2 });
  tower(p, x - 0.2 * s, by, 0.34 * s, 0.95 * s, 0.75 * s, rng);
}

/** A pennant on a pole whose foot is at (x, y). */
function pennant(p: Pen, x: number, y: number, len: number): void {
  const { ctx } = p;
  ctx.strokeStyle = p.sym.town.ink;
  ctx.lineWidth = lw(p, 0.04, 0.6);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - len);
  ctx.stroke();
  fillInk(p, poly(ctx, [[x, y - len], [x + len * 0.95, y - len * 0.8], [x + len * 0.55, y - len * 0.68], [x, y - len * 0.58]]), p.sym.sea.flag, 0.03);
}

/** A row of houses from x0 to x1 along the base line `by` (back rows first). */
function houseRow(p: Pen, x0: number, x1: number, by: number, size: number, rng: Rng, start = 0): void {
  let i = start;
  for (let x = x0; x < x1; i++) {
    const w = size * rng.range(0.5, 0.68);
    const h = size * rng.range(0.42, 0.56);
    // The last house must fit with its shaded side wall, or it is cut off at the picture's edge.
    if (x + w + size * 0.18 > x1) break;
    const c = houseColours(p, i, rng);
    if (rng.next() < 0.22 && x + w * 1.6 + 0.06 < x1) {
      longHouse(p, x + w * 0.8, by + rng.range(-0.04, 0.04), w * 1.6, h * 0.85, h * 0.55, c);
      x += w * 1.6 + 0.08;
    } else {
      house(p, x + w / 2, by + rng.range(-0.05, 0.05), w, h, w * rng.range(0.5, 0.7), size * 0.16, c);
      x += w + size * rng.range(0.1, 0.2);
    }
  }
}

// ------------------------------------------------------------------ settlements

/**
 * Capital: a castle (keep and two to four towers, pennants) behind its
 * curtain wall, the town crowded round it inside and outside the walls.
 * Four designs; the biggest picture on the map.
 */
export function castle(p: Pen, g: GlyphDef, rng: Rng): void {
  const by = g.h - 0.25;
  const cx = g.ax;
  const v = g.variant;
  // The town behind the castle.
  houseRow(p, 0.3, g.w - 0.35, by - 1.55, 0.95, rng);
  // Keep and inner towers, back to front.
  const keepX = cx + [0, -0.25, 0.2, 0][v];
  const keepH = [2.15, 2.4, 1.95, 2.25][v];
  if (v === 1 || v === 3) tower(p, keepX + 0.7, by - 0.85, 0.62, 1.7, 0.7, rng);
  if (v === 2) tower(p, keepX - 0.75, by - 0.9, 0.55, 1.55, 0.62, rng);
  tower(p, keepX, by - 0.6, v === 2 ? 1.2 : 1.0, keepH, 0.95, rng, v === 2);
  if (v === 0) tower(p, keepX + 0.42, by - 2.35, 0.36, 0.5, 0.45, rng);
  if (v !== 2) pennant(p, keepX, by - 0.6 - keepH - 0.95, 0.55);
  if (v === 1 || v === 3) pennant(p, keepX + 0.7, by - 0.85 - 1.7 - 0.7, 0.4);
  // Curtain wall with its gate and corner towers.
  wall(p, cx - 1.2, cx + 1.2, by, 0.85, true);
  tower(p, cx - 1.3, by, 0.62, 1.3, 0.6, rng, v === 3);
  tower(p, cx + 1.3, by, 0.62, 1.3, 0.6, rng, v === 3);
  // Houses outside the walls, left and right.
  houseRow(p, 0.05, cx - 1.7, by + 0.05, 0.8, rng, 1);
  houseRow(p, cx + 1.72, g.w - 0.05, by + 0.05, 0.8, rng, 2);
}

/** Town: a crowd of houses inside a wall (or round a tower and a church). Four designs. */
export function walledTown(p: Pen, g: GlyphDef, rng: Rng): void {
  const by = g.h - 0.22;
  const cx = g.ax;
  const v = g.variant;
  houseRow(p, 0.35, g.w - 0.35, by - 0.95, 0.85, rng);
  if (v === 1 || v === 2) church(p, cx + (v === 1 ? -0.2 : 0.35), by - 0.45, 1.05, rng);
  if (v === 0 || v === 3) tower(p, cx + (v === 0 ? 0.25 : -0.5), by - 0.45, 0.46, 1.45, 0.72, rng);
  if (v === 2) tower(p, cx - 1.0, by - 0.3, 0.5, 1.2, 0.6, rng, true);
  houseRow(p, 0.2, g.w - 0.2, by - 0.32, 0.8, rng, 1);
  if (v !== 2) {
    wall(p, cx - 1.45, cx + 1.45, by, 0.5, true);
    tower(p, cx - 1.55, by, 0.46, 0.9, 0.45, rng);
    tower(p, cx + 1.55, by, 0.46, 0.9, 0.45, rng);
  } else {
    houseRow(p, 0.5, g.w - 0.5, by + 0.02, 0.75, rng, 3);
  }
}

/** Village: two to four gabled houses, set at odd angles to each other. Five designs. */
export function village(p: Pen, g: GlyphDef, rng: Rng): void {
  const by = g.h - 0.3;
  const n = [2, 3, 3, 4, 4][g.variant % 5];
  const spots: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const row = n > 2 && i < n - 2 ? 1 : 0; // back row first
    const x = (i - (n - 1) / 2) * (g.w / (n + 0.6)) + rng.range(-0.08, 0.08);
    spots.push([g.ax + x, by - row * 0.42 + rng.range(-0.06, 0.06)]);
  }
  spots.sort((a, b) => a[1] - b[1]);
  spots.forEach(([x, y], i) => {
    const c = houseColours(p, i + g.variant, rng);
    const w = rng.range(0.55, 0.72);
    if (rng.next() < 0.3) longHouse(p, x, y, w * 1.5, w * 0.62, w * 0.42, c);
    else house(p, x, y, w, w * rng.range(0.72, 0.86), w * rng.range(0.5, 0.68), 0.18, c);
  });
}

// ------------------------------------------------------------------ landmarks

/** A post mill: tapering body, little roof, four lattice sails. */
export function windmill(p: Pen, g: GlyphDef, rng: Rng): void {
  const { ctx } = p;
  const t = p.sym.town;
  const by = g.ay;
  const cx = g.ax;
  const body = poly(ctx, [[cx - 0.32, by], [cx - 0.22, by - 0.95], [cx + 0.22, by - 0.95], [cx + 0.32, by]]);
  fillInk(p, body, g.variant ? t.wall2 : t.wall, 0.05);
  ctx.fillStyle = t.wallShade;
  ctx.globalAlpha = 0.7;
  ctx.fill(poly(ctx, [[cx + 0.04, by], [cx + 0.04, by - 0.95], [cx + 0.22, by - 0.95], [cx + 0.32, by]]));
  ctx.globalAlpha = 1;
  fillInk(p, poly(ctx, [[cx - 0.3, by - 0.93], [cx, by - 1.22], [cx + 0.3, by - 0.93]]), t.roof2, 0.045);
  ctx.fillStyle = t.dark;
  ctx.fillRect(cx - 0.07, by - 0.3, 0.14, 0.3);
  // Sails turning about the hub.
  const hx = cx;
  const hy = by - 0.98;
  const a0 = rng.range(0.25, 0.6);
  for (let k = 0; k < 4; k++) {
    const a = a0 + (k * Math.PI) / 2;
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    const L = 0.95;
    const sail = poly(ctx, [
      [hx + ux * 0.12, hy + uy * 0.12],
      [hx + ux * L, hy + uy * L],
      [hx + ux * L - uy * 0.2, hy + uy * L + ux * 0.2],
      [hx + ux * 0.22 - uy * 0.2, hy + uy * 0.22 + ux * 0.2],
    ]);
    fillInk(p, sail, t.wall2, 0.035);
    ctx.strokeStyle = t.ink;
    ctx.lineWidth = lw(p, 0.022, 0.4);
    ctx.beginPath();
    for (let r = 0.35; r < L; r += 0.2) {
      ctx.moveTo(hx + ux * r, hy + uy * r);
      ctx.lineTo(hx + ux * r - uy * 0.2, hy + uy * r + ux * 0.2);
    }
    ctx.stroke();
  }
  ctx.fillStyle = t.ink;
  ctx.beginPath();
  ctx.arc(hx, hy, 0.06, 0, Math.PI * 2);
  ctx.fill();
}

/** A country church or chapel. */
export function chapel(p: Pen, g: GlyphDef, rng: Rng): void {
  church(p, g.ax - (g.variant ? 0.25 : 0.15), g.ay, g.variant ? 1.25 : 1.4, rng);
}

/** A lone watchtower, round or square-topped. */
export function watchtower(p: Pen, g: GlyphDef, rng: Rng): void {
  tower(p, g.ax, g.ay, 0.5, 1.75, 0.55, rng, g.variant === 1);
}

/** Broken walls and an arch, stones fallen at their foot. */
export function ruin(p: Pen, g: GlyphDef, rng: Rng): void {
  const { ctx } = p;
  const t = p.sym.town;
  const by = g.ay;
  const cx = g.ax;
  const stone = t.wall;
  const pieces: [number, number, number][] =
    g.variant === 0
      ? [[-0.75, 0.45, 0.9], [0.05, 0.4, 0.55], [0.6, 0.35, 0.75]]
      : g.variant === 1
        ? [[-0.55, 0.5, 0.65], [0.35, 0.5, 1.0]]
        : [[-0.8, 0.35, 0.5], [-0.2, 0.55, 0.8], [0.55, 0.3, 0.4]];
  for (const [ox, w, h] of pieces) {
    const x0 = cx + ox - w / 2;
    const x1 = cx + ox + w / 2;
    // Jagged broken top.
    const pts: P[] = [[x0, by], [x0, by - h * rng.range(0.8, 1)]];
    const n = 4;
    for (let i = 1; i < n; i++) pts.push([x0 + ((x1 - x0) * i) / n, by - h * rng.range(0.45, 1)]);
    pts.push([x1, by - h * rng.range(0.5, 0.9)], [x1, by]);
    fillInk(p, poly(ctx, pts), stone, 0.05);
    ctx.fillStyle = t.dark;
    if (w > 0.45) {
      const ax = (x0 + x1) / 2;
      const aw = w * 0.3;
      const arch = new Path2D();
      arch.moveTo(ax - aw / 2, by);
      arch.lineTo(ax - aw / 2, by - h * 0.4);
      arch.arc(ax, by - h * 0.4, aw / 2, Math.PI, 0);
      arch.lineTo(ax + aw / 2, by);
      arch.closePath();
      ctx.fill(arch);
    }
  }
  // Rubble.
  for (let k = 0; k < 6; k++) {
    const x = cx + rng.range(-1, 1);
    const y = by + rng.range(-0.05, 0.08);
    fillInk(p, poly(ctx, [[x - 0.07, y], [x - 0.04, y - 0.08], [x + 0.06, y - 0.07], [x + 0.08, y]]), t.wallShade, 0.03);
  }
}

/** A wooden jetty running out to the right of its anchor (rotated towards the water when drawn). */
export function pier(p: Pen, g: GlyphDef, rng: Rng): void {
  const { ctx } = p;
  const t = p.sym.town;
  const y = g.ay;
  const len = g.w - 0.15;
  const deck = poly(ctx, [[0, y - 0.17], [len, y - 0.17], [len, y + 0.17], [0, y + 0.17]]);
  fillInk(p, deck, t.wall2, 0.045);
  ctx.strokeStyle = t.ink;
  ctx.lineWidth = lw(p, 0.025, 0.5);
  ctx.beginPath();
  for (let x = 0.18; x < len; x += 0.17) {
    ctx.moveTo(x, y - 0.13);
    ctx.lineTo(x + rng.range(-0.01, 0.01), y + 0.13);
  }
  ctx.stroke();
  // Posts under the deck.
  ctx.fillStyle = t.dark;
  for (let x = 0.3; x < len; x += 0.5) ctx.fillRect(x - 0.03, y + 0.13, 0.06, 0.12);
  if (g.variant === 1) {
    // An L-shaped head with a moored boat.
    fillInk(p, poly(ctx, [[len - 0.26, y - 0.55], [len, y - 0.55], [len, y + 0.13], [len - 0.26, y + 0.13]]), t.wall2, 0.045);
    const boat = new Path2D();
    boat.moveTo(len - 0.95, y - 0.38);
    boat.lineTo(len - 0.35, y - 0.38);
    boat.quadraticCurveTo(len - 0.42, y - 0.2, len - 0.62, y - 0.2);
    boat.quadraticCurveTo(len - 0.88, y - 0.2, len - 0.95, y - 0.38);
    fillInk(p, boat, p.sym.sea.hull, 0.04);
  }
}

export function anchor(p: Pen, g: GlyphDef): void {
  const { ctx } = p;
  const t = p.sym.town;
  const cx = g.ax;
  const draw = (color: string, width: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = lw(p, width, 1);
    ctx.beginPath();
    ctx.arc(cx, 0.22, 0.12, 0, Math.PI * 2);
    ctx.moveTo(cx, 0.34);
    ctx.lineTo(cx, 1.12);
    ctx.moveTo(cx - 0.3, 0.5);
    ctx.lineTo(cx + 0.3, 0.5);
    ctx.moveTo(cx - 0.45, 0.78);
    ctx.quadraticCurveTo(cx - 0.35, 1.14, cx, 1.14);
    ctx.quadraticCurveTo(cx + 0.35, 1.14, cx + 0.45, 0.78);
    ctx.stroke();
  };
  draw(t.wall, 0.26);
  draw(t.ink, 0.1);
  ctx.fillStyle = t.ink;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + s * 0.45, 0.7);
    ctx.lineTo(cx + s * 0.56, 0.86);
    ctx.lineTo(cx + s * 0.36, 0.84);
    ctx.closePath();
    ctx.fill();
  }
}

// ------------------------------------------------------------------ sea

/** Little curling wave crests along a line. */
function waves(p: Pen, x0: number, x1: number, y: number, rng: Rng): void {
  const { ctx } = p;
  ctx.strokeStyle = p.sym.sea.wave;
  ctx.lineWidth = lw(p, 0.045, 0.6);
  ctx.beginPath();
  for (let x = x0; x < x1; x += rng.range(0.42, 0.6)) {
    const yy = y + rng.range(-0.06, 0.08);
    ctx.moveTo(x, yy);
    ctx.quadraticCurveTo(x + 0.15, yy - 0.16, x + 0.3, yy);
    ctx.quadraticCurveTo(x + 0.22, yy - 0.06, x + 0.18, yy - 0.04);
  }
  ctx.stroke();
}

export function ship(p: Pen, g: GlyphDef, rng: Rng): void {
  const { ctx, sym } = p;
  const s = sym.sea;
  const ink = sym.town.ink;
  const wl = g.ay;
  const two = g.variant === 1;
  // Hull: high stern on the left, bow and bowsprit on the right.
  const hull = new Path2D();
  hull.moveTo(0.55, wl - 1.05);
  hull.lineTo(1.25, wl - 1.0);
  hull.lineTo(1.35, wl - 0.72);
  hull.lineTo(3.55, wl - 0.68);
  hull.lineTo(3.98, wl - 0.92);
  hull.quadraticCurveTo(3.7, wl - 0.1, 2.9, wl + 0.02);
  hull.lineTo(1.2, wl + 0.02);
  hull.quadraticCurveTo(0.72, wl - 0.3, 0.55, wl - 1.05);
  hull.closePath();
  ctx.fillStyle = s.hull;
  ctx.fill(hull);
  ctx.save();
  ctx.clip(hull);
  ctx.fillStyle = s.hullShade;
  ctx.fillRect(0, wl - 0.35, 4.4, 0.5);
  ctx.strokeStyle = ink;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = lw(p, 0.03, 0.5);
  ctx.beginPath();
  for (const y of [wl - 0.5, wl - 0.3]) {
    ctx.moveTo(0.5, y);
    ctx.lineTo(4, y - 0.05);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = ink;
  for (let x = 1.6; x < 3.4; x += 0.38) ctx.fillRect(x, wl - 0.6, 0.12, 0.09);
  ctx.restore();
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw(p, 0.07, 0.8);
  ctx.stroke(hull);
  // Masts, bowsprit, rigging.
  const masts = two ? [1.85, 3.0] : [1.55, 2.45, 3.25];
  const tops = two ? [0.35, 0.55] : [0.55, 0.25, 0.85];
  ctx.lineWidth = lw(p, 0.055, 0.7);
  ctx.beginPath();
  masts.forEach((m, i) => {
    ctx.moveTo(m, wl - 0.68);
    ctx.lineTo(m, tops[i]);
  });
  ctx.moveTo(3.9, wl - 0.85);
  ctx.lineTo(4.38, wl - 1.25);
  ctx.stroke();
  ctx.lineWidth = lw(p, 0.025, 0.45);
  ctx.beginPath();
  ctx.moveTo(4.38, wl - 1.25);
  ctx.lineTo(masts[masts.length - 1], tops[tops.length - 1] + 0.1);
  ctx.moveTo(0.6, wl - 1.05);
  ctx.lineTo(masts[0], tops[0] + 0.1);
  ctx.stroke();
  // Sails: billowing, light on the left, shaded and hatched on the right.
  masts.forEach((m, i) => {
    const top = tops[i] + 0.2;
    const bottom = wl - 0.95;
    const tiers = 2 + (top < 0.6 ? 1 : 0);
    const hh = (bottom - top) / tiers;
    for (let k = 0; k < tiers; k++) {
      const y0 = top + k * hh + 0.04;
      const y1 = y0 + hh - 0.08;
      const hw = 0.32 + k * 0.08 + (two ? 0.06 : 0);
      const sail = new Path2D();
      sail.moveTo(m - hw, y0);
      sail.quadraticCurveTo(m, y0 + 0.08, m + hw, y0);
      sail.quadraticCurveTo(m + hw + 0.16, (y0 + y1) / 2, m + hw, y1);
      sail.quadraticCurveTo(m, y1 + 0.12, m - hw, y1);
      sail.quadraticCurveTo(m - hw + 0.1, (y0 + y1) / 2, m - hw, y0);
      sail.closePath();
      ctx.fillStyle = s.sail;
      ctx.fill(sail);
      ctx.save();
      ctx.clip(sail);
      ctx.fillStyle = s.sailShade;
      ctx.fillRect(m + hw * 0.25, y0 - 0.1, hw * 1.2, hh + 0.2);
      hatch(p, m + hw * 0.3, y0, m + hw + 0.3, y1 + 0.1, 0.08, 0.018, sym.hatch, rng, 0.25);
      ctx.restore();
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw(p, 0.045, 0.6);
      ctx.stroke(sail);
    }
    // Pennant.
    ctx.fillStyle = s.flag;
    ctx.beginPath();
    ctx.moveTo(m, tops[i]);
    ctx.lineTo(m + 0.42, tops[i] + 0.06);
    ctx.lineTo(m, tops[i] + 0.15);
    ctx.closePath();
    ctx.fill();
  });
  // Bow wave and the sea around the hull.
  waves(p, 0.2, 4.3, wl + 0.12, rng);
  waves(p, 0.7, 3.6, wl + 0.42, rng);
}

export function serpent(p: Pen, g: GlyphDef, rng: Rng): void {
  const { ctx, sym } = p;
  const s = sym.sea;
  const ink = sym.town.ink;
  const wl = g.ay;
  const humps: [number, number, number][] =
    g.variant === 0
      ? [
          [0.95, 0.55, 0.75],
          [2.35, 0.62, 1.0],
        ]
      : [
          [1.0, 0.5, 0.65],
          [2.2, 0.55, 0.9],
          [3.3, 0.45, 0.6],
        ];
  const thick = 0.3;
  const tube = (outer: (t: number) => P, inner: (t: number) => P): Path2D => {
    const path = new Path2D();
    const n = 16;
    for (let i = 0; i <= n; i++) {
      const [x, y] = outer(i / n);
      if (i === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    }
    for (let i = n; i >= 0; i--) {
      const [x, y] = inner(i / n);
      path.lineTo(x, y);
    }
    path.closePath();
    return path;
  };
  const shade = (path: Path2D, x0: number, x1: number, top: number) => {
    ctx.fillStyle = s.serpent;
    ctx.fill(path);
    ctx.save();
    ctx.clip(path);
    ctx.fillStyle = s.serpentShade;
    ctx.fillRect((x0 + x1) / 2, top - 0.1, x1 - (x0 + x1) / 2 + 0.2, wl - top + 0.3);
    hatch(p, (x0 + x1) / 2, top, x1 + 0.3, wl, 0.08, 0.02, sym.hatch, rng, 0.5);
    ctx.restore();
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw(p, 0.06, 0.75);
    ctx.stroke(path);
  };
  // Tail fin on the far left.
  const tail = new Path2D();
  tail.moveTo(0.15, wl - 0.02);
  tail.quadraticCurveTo(0.05, wl - 0.75, 0.42, wl - 0.95);
  tail.quadraticCurveTo(0.35, wl - 0.5, 0.62, wl - 0.02);
  tail.closePath();
  shade(tail, 0.05, 0.62, wl - 0.95);
  for (const [cx, rx, h] of humps) {
    const outer = (t: number): P => [cx - rx + 2 * rx * t, wl - Math.sin(Math.PI * t) * h];
    const inner = (t: number): P => [cx - rx + thick + 2 * (rx - thick) * t, wl - Math.sin(Math.PI * t) * (h - thick)];
    const body = tube(outer, inner);
    shade(body, cx - rx, cx + rx, wl - h);
    // Belly bands on the underside of the arch.
    ctx.strokeStyle = s.belly;
    ctx.lineWidth = lw(p, 0.04, 0.5);
    ctx.beginPath();
    for (let t = 0.12; t < 0.9; t += 0.11) {
      const [ix, iy] = inner(t);
      const [ox, oy] = outer(t);
      ctx.moveTo(ix, iy);
      ctx.lineTo(ix + (ox - ix) * 0.35, iy + (oy - iy) * 0.35);
    }
    ctx.stroke();
    // Spines along the top.
    ctx.fillStyle = s.serpentShade;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw(p, 0.03, 0.5);
    for (let t = 0.25; t <= 0.76; t += 0.17) {
      const [x, y] = outer(t);
      const spike = poly(ctx, [
        [x - 0.07, y + 0.02],
        [x + 0.02, y - 0.2],
        [x + 0.09, y + 0.03],
      ]);
      ctx.fill(spike);
      ctx.stroke(spike);
    }
  }
  // Neck and head rising on the right.
  const nx = g.variant === 0 ? 3.9 : 4.35;
  const neck = new Path2D();
  neck.moveTo(nx, wl);
  neck.bezierCurveTo(nx - 0.1, wl - 0.9, nx + 0.05, wl - 1.5, nx + 0.55, wl - 1.65);
  neck.lineTo(nx + 0.7, wl - 1.35);
  neck.bezierCurveTo(nx + 0.38, wl - 1.25, nx + 0.28, wl - 0.7, nx + 0.4, wl);
  neck.closePath();
  shade(neck, nx - 0.1, nx + 0.7, wl - 1.65);
  const head = new Path2D();
  head.moveTo(nx + 0.4, wl - 1.75);
  head.quadraticCurveTo(nx + 0.75, wl - 1.98, nx + 1.2, wl - 1.62);
  head.lineTo(nx + 0.98, wl - 1.52);
  head.lineTo(nx + 1.12, wl - 1.38);
  head.quadraticCurveTo(nx + 0.8, wl - 1.3, nx + 0.5, wl - 1.38);
  head.closePath();
  shade(head, nx + 0.4, nx + 1.2, wl - 1.98);
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(nx + 0.72, wl - 1.72, 0.05, 0, Math.PI * 2);
  ctx.fill();
  // Frill behind the head.
  const frill = poly(ctx, [
    [nx + 0.42, wl - 1.72],
    [nx + 0.18, wl - 2.0],
    [nx + 0.36, wl - 1.86],
    [nx + 0.3, wl - 2.12],
    [nx + 0.5, wl - 1.86],
  ]);
  ctx.fillStyle = s.serpentShade;
  ctx.fill(frill);
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw(p, 0.035, 0.5);
  ctx.stroke(frill);
  waves(p, 0.0, 5.4, wl + 0.08, rng);
}
