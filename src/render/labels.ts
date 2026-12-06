import { placeName, realmName } from '../i18n/mapnames';
import type { Settlement } from '../gen/political';
import { LAND } from '../gen/hydrology';
import type { World } from '../gen/world';
import type { KingdomShape } from './political';
import { GLYPH_IDS, GLYPHS } from './glyphs';
import { drawGlyphDirect, getAtlas, tierIndex, TIERS } from './sprites';
import { PLACE_CELLS } from './scale';
import { DESIGNS, roofOfCulture } from './sprites-oblique';
import type { MapStyle } from './style';
import { armsOf } from '../gen/heraldry';
import { ARMS_ASPECT, armsBitmap } from './heraldry';
import { fontFor, graphemes, spacingFor } from './text';
import { drain, type Steps } from '../core/slices';

/** Maps world coordinates to the target context's pixel space. */
export interface ScreenView {
  /** pixels = world * scale + offset */
  scale: number;
  ox: number;
  oy: number;
  /** Visible pixel rectangle (for culling). */
  width: number;
  height: number;
  /** Multiplier for screen-space sizes (devicePixelRatio, or export scale). */
  ui: number;
  /** Zoom relative to "whole map fits"; controls which labels appear. */
  zoomRatio: number;
  /** Pixel rectangle of the map itself; labels are kept inside it. */
  bounds?: { x0: number; y0: number; x1: number; y1: number };
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

/** Where each settlement's icon and label ended up, for hit-testing. */
export interface PlacedSettlement {
  id: number;
  sx: number;
  sy: number;
  r: number;
  label?: Box;
}

const KIND_ORDER: Record<Settlement['kind'], number> = { capital: 0, town: 1, fort: 2, village: 3 };

/** The picture of each kind of settlement. */
const PICTURE: Record<Settlement['kind'], 'castle' | 'walled' | 'village' | 'fort'> = { capital: 'castle', town: 'walled', village: 'village', fort: 'fort' };

/**
 * The glyph of a settlement: a design picked from its id, in the roof colours
 * of its realm's culture (red, purple, blue or brown).
 */
export function settlementGlyph(world: World, s: Settlement): number {
  const kind = PICTURE[s.kind];
  const designs = DESIGNS[kind];
  const k = s.kingdom >= 0 ? world.political.kingdoms.find((q) => q.id === s.kingdom) : undefined;
  const roof = roofOfCulture(k?.culture);
  return GLYPH_IDS[kind][pickVariant(world.params.seed, s.id, designs) + roof * designs];
}

/**
 * Kingdom names: large, letter-spaced capitals centred in each realm, sized
 * to the room available. These scale with the map (they are part of it).
 */
/**
 * Lines and font size for a realm name that must fit `budget` px wide: one
 * line at the largest size up to `maxPx`; two lines broken at the space nearest
 * the middle when one line would be below `minPx`, or small and two lines make
 * it clearly bigger; and if even that
 * is too wide, a smaller size (down to 70% of `minPx`) rather than spilling
 * out of the realm. `measure(text, px)` is the spaced width at size px.
 */
export function realmLines(text: string, measure: (s: string, px: number) => number, budget: number, maxPx: number, minPx: number): { lines: string[]; px: number } {
  const fit = (lines: string[]) => {
    const w1 = Math.max(...lines.map((l) => measure(l, 1)));
    return w1 > 0 ? budget / w1 : maxPx;
  };
  const one = Math.min(maxPx, fit([text]));
  const spaces = [...text].flatMap((ch, i) => (ch === ' ' ? [i] : []));
  if (!spaces.length) return { lines: [text], px: Math.max(minPx * 0.7, one) };
  const mid = text.length / 2;
  const at = spaces.reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a));
  const lines = [text.slice(0, at), text.slice(at + 1)];
  const two = Math.min(maxPx, fit(lines));
  // One line when it fits at a good size; two when that is the only way to fit, or
  // when it makes a small name clearly bigger.
  if (one >= minPx && (one >= minPx * 1.6 || two < one * 1.35)) return { lines: [text], px: one };
  return { lines, px: Math.max(minPx * 0.7, two) };
}

export function drawKingdomLabels(
  ctx: CanvasRenderingContext2D,
  world: World,
  shapes: KingdomShape[],
  style: MapStyle,
  view: ScreenView,
  pictures: Box[] = [],
  opts: { arms?: boolean } = {},
): Box[] {
  const boxes: Box[] = [];
  const muted = style.id === 'vintage';
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Largest realms first so they get the best spots.
  for (const sh of [...shapes].sort((a, b) => b.area - a.area)) {
    const k = world.political.kingdoms[sh.id];
    if (!k) continue;
    const text = realmName(k).toUpperCase();
    // Measure at 100 px, then size to fit ~1.7× the free radius on each side.
    ctx.font = `600 100px ${style.labels.kingdomFont}`;
    const spacing = spacingFor(text, 0.18); // em (none for Thai)
    const w100 = ctx.measureText(text).width + spacing * 100 * (graphemes(text).length - 1);
    const maxWorldWidth = sh.room * 3.4;
    let sizeWorld = Math.min(sh.room * 0.9, Math.sqrt(sh.area) * 0.075, (maxWorldWidth / w100) * 100);
    sizeWorld = Math.max(sizeWorld, 2.2);
    // Keep them readable but not overwhelming on screen; a long name in a small realm
    // goes on two lines (or a little smaller) rather than spilling into the sea.
    const maxPx = Math.max(10 * view.ui, Math.min(sizeWorld * view.scale, 36 * view.ui));
    const measure = (str: string, size: number) => (ctx.measureText(str).width + spacing * 100 * (graphemes(str).length - 1)) * (size / 100);
    // About the realm's own width (its free radius on each side, a little over): no further.
    const { lines, px } = realmLines(text, measure, sh.room * 2.2 * view.scale, maxPx, 10 * view.ui);
    const textW = Math.max(...lines.map((l) => measure(l, px)));
    const lineGap = px * 1.15;
    // The realm's arms stand to the left of its name, as tall as the name's lines.
    const armsH = opts.arms ? Math.max(px * 1.45, (lines.length - 1) * lineGap + px * 1.3) : 0;
    const armsW = armsH * ARMS_ASPECT;
    const armsGap = opts.arms ? px * 0.4 : 0;
    const width = textW + armsW + armsGap;
    const half = Math.max(((lines.length - 1) * lineGap) / 2 + px * 0.6, armsH / 2);
    // Keep the name inside the map frame.
    const mapLeft = -0.5 * view.scale + view.ox;
    const mapRight = (world.params.width - 0.5) * view.scale + view.ox;
    let sx = sh.labelX * view.scale + view.ox;
    if (width < mapRight - mapLeft) sx = Math.min(Math.max(sx, mapLeft + width / 2 + 4 * view.ui), mapRight - width / 2 - 4 * view.ui);
    const sy0 = sh.labelY * view.scale + view.oy;
    if (sx + width / 2 < 0 || sx - width / 2 > view.width || sy0 + half < 0 || sy0 - half > view.height) continue;
    // Clear of other realm names and of every castle and town picture: try the
    // realm's heart first, then a little above or below it.
    let box: Box | null = null;
    let sy = sy0;
    for (const dy of [0, -1.3, 1.3, -2.6, 2.6, -3.9, 3.9]) {
      const y = sy0 + dy * px;
      const b = { x0: sx - width / 2, y0: y - half, x1: sx + width / 2, y1: y + half };
      if (boxes.some((o) => overlaps(o, b)) || pictures.some((o) => overlaps(o, b))) continue;
      // Inside the map frame (top and bottom; sides are clamped above).
      if (view.bounds && (b.y0 < view.bounds.y0 || b.y1 > view.bounds.y1)) continue;
      box = b;
      sy = y;
      break;
    }
    if (!box) continue;
    ctx.font = `600 ${px}px ${style.labels.kingdomFont}`;
    ctx.fillStyle = style.labels.kingdomColor;
    ctx.strokeStyle = style.labels.kingdomHalo;
    ctx.lineWidth = Math.max(2 * view.ui, px * 0.16);
    ctx.lineJoin = 'round';
    const tx = sx + (armsW + armsGap) / 2;
    lines.forEach((line, i) => drawSpaced(ctx, line, tx, sy + (i - (lines.length - 1) / 2) * lineGap, spacing * px, true));
    if (opts.arms) {
      const cap = world.political.settlements.find((s) => s.id === k.capital);
      const bmp = armsBitmap(armsOf(world.params.seed, k, !!cap?.port), armsH, muted);
      // The bitmap has a 2 px margin round the shield.
      const scale = armsH / (bmp.height - 4);
      ctx.drawImage(bmp, sx - width / 2 - 2 * scale, sy - armsH / 2 - 2 * scale, bmp.width * scale, bmp.height * scale);
    }
    boxes.push(box);
  }
  ctx.restore();
  return boxes;
}

function drawSpaced(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, spacing: number, halo: boolean): void {
  const chars = graphemes(text);
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);
  let x = cx - total / 2;
  const prevAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  if (halo) {
    let hx = x;
    chars.forEach((ch, i) => {
      ctx.strokeText(ch, hx, cy);
      hx += widths[i] + spacing;
    });
  }
  chars.forEach((ch, i) => {
    ctx.fillText(ch, x, cy);
    x += widths[i] + spacing;
  });
  ctx.textAlign = prevAlign;
}

/** Width in glyph units of each settlement picture's glyph box. */
const GLYPH_W: Record<Settlement['kind'], number> = {
  capital: GLYPHS[GLYPH_IDS.castle[0]].w,
  town: GLYPHS[GLYPH_IDS.walled[0]].w,
  village: GLYPHS[GLYPH_IDS.village[0]].w,
  fort: GLYPHS[GLYPH_IDS.fort[0]].w,
};

/**
 * Pixels per glyph unit for a settlement picture, given the pixels per cell of
 * the view: pictures have a fixed size in cells (see scale.ts), so they grow
 * with the zoom at exactly the rate of the map and everything on it.
 */
export function settlementUnit(kind: Settlement['kind'], pxPerCell: number): number {
  return (PLACE_CELLS[kind] / GLYPH_W[kind]) * pxPerCell;
}

/**
 * Screen boxes of the castle and town pictures in view (villages give way to
 * names, so they are not included). Realm names keep clear of these.
 */
export function pictureBoxes(world: World, view: ScreenView): Box[] {
  const out: Box[] = [];
  if (view.zoomRatio < 0.75) return out;
  for (const s of world.political.settlements) {
    if (s.kind === 'village') continue;
    const g = GLYPHS[GLYPH_IDS[PICTURE[s.kind]][0]];
    const unit = settlementUnit(s.kind, view.scale);
    const sx = s.x * view.scale + view.ox;
    const sy = s.y * view.scale + view.oy;
    const x0 = sx - g.ax * unit;
    const y0 = sy - g.ay * unit;
    const w = g.w * unit;
    const h = g.h * unit;
    if (x0 > view.width || y0 > view.height || x0 + w < 0 || y0 + h < 0) continue;
    out.push({ x0: x0 + w * 0.04, y0: y0 + h * 0.04, x1: x0 + w * 0.96, y1: y0 + h * 0.97 });
  }
  return out;
}

/** A stable, well-mixed choice among `n` designs for settlement `id` (so neighbours rarely match). */
export function pickVariant(seed: string, id: number, n: number): number {
  let h = 2166136261 ^ id;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (id * 2654435761), 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return (h >>> 0) % n;
}

/**
 * Where a label of size `text` goes beside a picture: right, left, above,
 * then below it, `gap` px away, clear of every box in `avoid` and inside
 * `bounds`. Null when no side is free.
 */
export function labelSpot(icon: Box, text: { w: number; h: number }, avoid: Box[], bounds?: Box, gap = 3): Box | null {
  const midY = (icon.y0 + icon.y1) / 2;
  const cx = (icon.x0 + icon.x1) / 2;
  const half = text.h / 2;
  const candidates: Box[] = [
    { x0: icon.x1 + gap, y0: midY - half, x1: icon.x1 + gap + text.w, y1: midY + half },
    { x0: icon.x0 - gap - text.w, y0: midY - half, x1: icon.x0 - gap, y1: midY + half },
    { x0: cx - text.w / 2, y0: icon.y0 - gap - text.h, x1: cx + text.w / 2, y1: icon.y0 - gap },
    { x0: cx - text.w / 2, y0: icon.y1 + gap, x1: cx + text.w / 2, y1: icon.y1 + gap + text.h },
  ];
  for (const box of candidates) {
    if (bounds && (box.x0 < bounds.x0 || box.x1 > bounds.x1 || box.y0 < bounds.y0 || box.y1 > bounds.y1)) continue;
    if (overlaps(box, icon) || avoid.some((b) => overlaps(b, box))) continue;
    return box;
  }
  return null;
}

/** Direction (radians, screen axes) from a port to the nearest water within 4 cells, or null. */
export function portSide(world: World, s: { x: number; y: number }): number | null {
  const { width: W, height: H } = world.params;
  for (let r = 1; r <= 4; r++) {
    let best: number | null = null;
    let bestD = Infinity;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const x = Math.round(s.x + Math.cos(a) * r);
      const y = Math.round(s.y + Math.sin(a) * r);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      if (world.hydro.water[y * W + x] === LAND) continue;
      // Prefer east/west jetties when several directions are wet (they read best beside a picture).
      const d = Math.abs(Math.sin(a)) * 0.3 + k * 1e-3;
      if (d < bestD) {
        bestD = d;
        best = a;
      }
    }
    if (best !== null) return best;
  }
  return null;
}

/** Label font size per kind, in px at ui = 1, at the zoom villages appear. */
export const LABEL_SIZE: Record<Settlement['kind'], number> = { capital: 15, town: 12.5, village: 11.5, fort: 11.5 };

/**
 * Font size (CSS px) of a settlement name: grows gently once zoomed in past
 * the point villages appear (∝ zoom^0.3, up to ×2, so names keep up with the pictures up
 * close), and is smaller on a small screen where the whole map is small
 * (`fitCellPx` = CSS px per cell when the map is fitted; down to ×0.75).
 */
export function labelSize(kind: Settlement['kind'], zoomRatio: number, fitCellPx: number): number {
  const grow = Math.min(2, Math.pow(Math.max(1, zoomRatio / 1.7), 0.3));
  const small = Math.min(1, Math.max(0.75, 0.6 + (0.4 * fitCellPx) / 1.6));
  return LABEL_SIZE[kind] * grow * small;
}

/**
 * Settlement pictures and names in screen space with greedy collision
 * avoidance. All pictures are laid out first (capitals, towns, then villages
 * that don't touch one already placed), then the names, in the same order:
 * each sits beside its picture (right, left, above, below), clear of every
 * picture and earlier name, or is left out; a village whose name has no room
 * is left out entirely while zoomed out. Villages only show once zoomed in.
 */
export function drawSettlements(
  ctx: CanvasRenderingContext2D,
  world: World,
  style: MapStyle,
  view: ScreenView,
  opts: { icons: boolean; labels: boolean; avoid: Box[]; highlight?: number },
): PlacedSettlement[] {
  return drain(drawSettlementsSteps(ctx, world, style, view, opts));
}

/**
 * `drawSettlements` as steps (a `yield` every few towns), for a frame drawn in
 * slices. `pace` is called before each yield.
 */
export function* drawSettlementsSteps(
  ctx: CanvasRenderingContext2D,
  world: World,
  style: MapStyle,
  view: ScreenView,
  opts: { icons: boolean; labels: boolean; avoid: Box[]; highlight?: number },
  pace?: () => void,
): Steps<PlacedSettlement[]> {
  const placed: PlacedSettlement[] = [];
  // iconBox: everything drawn (picture, jetty, anchor); picBox: the picture alone, which the name sits beside.
  const items: { s: Settlement; sx: number; sy: number; r: number; iconBox: Box; picBox: Box; draw: () => void }[] = [];
  const list = [...world.political.settlements].sort(
    (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.population - a.population,
  );
  const u = view.ui;
  const showVillages = view.zoomRatio >= 1.7;
  const showTowns = view.zoomRatio >= 0.75;
  const seed = world.params.seed;

  ctx.save();
  try {
    ctx.lineJoin = 'round';
    const sym = style.symbols;
    let step = 0;
    for (const s of list) {
      if ((++step & 15) === 0) {
        pace?.();
        yield;
      }
      if (s.kind === 'village' && !showVillages) continue;
      if ((s.kind === 'town' || s.kind === 'fort') && !showTowns) continue;
      const sx = s.x * view.scale + view.ox;
      const sy = s.y * view.scale + view.oy;
      if (sx < -150 || sy < -100 || sx > view.width + 150 || sy > view.height + 100) continue;
      let r = (s.kind === 'capital' ? 5 : s.kind === 'town' ? 3.4 : 2.2) * u;
      let iconBox = { x0: sx - r, y0: sy - r, x1: sx + r, y1: sy + r };
      let picBox = iconBox;
      let draw = () => drawIcon(ctx, s, sx, sy, r, style, s.id === opts.highlight);
      if (sym) {
        // A picture from the sprite atlas: castle, walled town or a few houses (plus a jetty and anchor for ports).
        const g = GLYPHS[settlementGlyph(world, s)];
        const unit = settlementUnit(s.kind, view.scale);
        const x0 = sx - g.ax * unit;
        const y0 = sy - g.ay * unit;
        const w = g.w * unit;
        const h = g.h * unit;
        iconBox = { x0: x0 + w * 0.04, y0: y0 + h * 0.04, x1: x0 + w * 0.96, y1: y0 + h * 0.97 };
        picBox = iconBox;
        r = Math.max(w, h) * 0.42;
        const anc = GLYPHS[GLYPH_IDS.anchor[0]];
        const au = unit * (s.kind === 'village' ? 0.75 : s.kind === 'town' ? 0.62 : 0.5);
        const side = s.port ? portSide(world, s) : null;
        const pierG = GLYPHS[GLYPH_IDS.pier[pickVariant(seed, s.id + 7919, GLYPH_IDS.pier.length)]];
        const pu = unit * (s.kind === 'village' ? 0.9 : 0.75);
        // The jetty starts at the edge of the picture on the water side.
        const ex = side === null ? 0 : Math.cos(side);
        const ey = side === null ? 0 : Math.sin(side);
        const px0 = sx + ex * (w * 0.42);
        const py0 = sy + ey * (h * 0.3) + h * 0.12;
        const plen = pierG.w * pu;
        const ax = px0 + ex * plen * 0.75 - anc.w * au * 0.5;
        const ay = py0 + ey * plen * 0.75 - anc.h * au * 1.15;
        if (s.port) {
          iconBox = {
            x0: Math.min(iconBox.x0, px0 + Math.min(0, ex * plen), ax),
            y0: Math.min(iconBox.y0, py0 + Math.min(0, ey * plen) - 0.3 * pu, ay),
            x1: Math.max(iconBox.x1, px0 + Math.max(0, ex * plen), ax + anc.w * au),
            y1: Math.max(iconBox.y1, py0 + Math.max(0, ey * plen) + 0.3 * pu, ay + anc.h * au),
          };
        }
        const highlight = s.id === opts.highlight;
        draw = () => {
          if (highlight) {
            ctx.beginPath();
            ctx.arc(sx, sy, r * 1.25, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255, 210, 90, 0.45)';
            ctx.fill();
          }
          if (s.port && side !== null) {
            const a = getAtlas(style.id, sym, TIERS[tierIndex(pu)], 'town');
            a.ensure(pierG.id);
            const j = pierG.id * 4;
            ctx.save();
            ctx.translate(px0, py0);
            // Rotate towards the water, keeping the jetty's top side up.
            if (ex < 0) ctx.scale(-1, 1);
            ctx.rotate(ex < 0 ? Math.atan2(ey, -ex) : side);
            ctx.drawImage(a.canvas, a.rects[j], a.rects[j + 1], a.rects[j + 2], a.rects[j + 3], 0, -pierG.ay * pu, plen, pierG.h * pu);
            ctx.restore();
          }
          if (unit > TIERS[TIERS.length - 1] * 1.15) drawGlyphDirect(ctx, sym, g, x0, y0, unit);
          else {
            const a = getAtlas(style.id, sym, TIERS[tierIndex(unit)], 'town');
            a.ensure(g.id);
            const k = g.id * 4;
            ctx.drawImage(a.canvas, a.rects[k], a.rects[k + 1], a.rects[k + 2], a.rects[k + 3], x0, y0, w, h);
          }
          if (s.port) {
            const b = getAtlas(style.id, sym, TIERS[tierIndex(au)], 'town');
            b.ensure(anc.id);
            const j = anc.id * 4;
            const bx = side === null ? iconBox.x1 - anc.w * au * 0.6 : ax;
            const byy = side === null ? iconBox.y1 - anc.h * au * 0.8 : ay;
            ctx.drawImage(b.canvas, b.rects[j], b.rects[j + 1], b.rects[j + 2], b.rects[j + 3], bx, byy, anc.w * au, anc.h * au);
          }
        };
      }
      // A village never stands on another place's picture (or the title, compass and scale).
      if (s.kind === 'village' && [...opts.avoid, ...items.map((i) => i.iconBox)].some((b) => overlaps(b, iconBox))) continue;
      items.push({ s, sx, sy, r, iconBox, picBox, draw });
    }

    // Names go beside the pictures, clear of every picture and every name placed before.
    const boxes: Box[] = [...opts.avoid, ...(opts.icons ? items.map((i) => i.iconBox) : [])];
    const labels = new Map<number, { box: Box; font: string }>();
    const hidden = new Set<number>();
    if (opts.labels) {
      for (const it of items) {
        if ((++step & 15) === 0) {
          pace?.();
          yield;
        }
        const s = it.s;
        const size = labelSize(s.kind, view.zoomRatio, view.scale / u / Math.max(1e-6, view.zoomRatio)) * u;
        const weight = s.kind === 'capital' ? '700' : s.kind === 'town' ? '600' : '400';
        const font = fontFor(`${s.kind === 'village' ? 'italic ' : ''}${weight} ${size}px ${style.labels.font}`, placeName(s));
        ctx.font = font;
        const tw = ctx.measureText(placeName(s)).width;
        // Beside the picture itself (not beyond its jetty), still clear of the jetty and anchor.
        const box = labelSpot(it.picBox, { w: tw + 4 * u, h: size * 1.2 }, boxes, view.bounds, 3 * u);
        if (box) {
          labels.set(s.id, { box, font });
          boxes.push(box);
        } else if (s.kind === 'village' && view.zoomRatio < 3) {
          // Zoomed out, a village with no room for its name is left out altogether.
          hidden.add(s.id);
        }
      }
    }
    // Pictures are painted from the top of the screen down, so a nearer town overlaps one behind it.
    if (opts.icons) {
      for (const it of [...items].sort((a, b) => a.sy - b.sy)) {
        if (hidden.has(it.s.id)) continue;
        it.draw();
        pace?.();
        yield;
      }
    }
    for (const it of items) {
      if (hidden.has(it.s.id)) continue;
      const ps: PlacedSettlement = { id: it.s.id, sx: it.sx, sy: it.sy, r: it.r };
      const l = labels.get(it.s.id);
      if (l) ps.label = l.box;
      placed.push(ps);
    }
    for (const it of items) {
      const l = labels.get(it.s.id);
      if (!l || hidden.has(it.s.id)) continue;
      if ((++step & 15) === 0) {
        pace?.();
        yield;
      }
      ctx.font = l.font;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const ly = (l.box.y0 + l.box.y1) / 2;
      ctx.strokeStyle = style.labels.halo;
      // Thin italic village names get a slightly wider halo so they read over busy ground.
      ctx.lineWidth = (it.s.kind === 'village' ? 3.6 : 3) * u;
      ctx.strokeText(placeName(it.s), l.box.x0 + 2 * u, ly);
      ctx.fillStyle = style.labels.color;
      ctx.fillText(placeName(it.s), l.box.x0 + 2 * u, ly);
    }
  } finally {
    ctx.restore();
  }
  return placed;
}

function drawIcon(ctx: CanvasRenderingContext2D, s: Settlement, x: number, y: number, r: number, style: MapStyle, highlight: boolean): void {
  const st = style.settlement;
  ctx.lineWidth = Math.max(1, r * 0.32);
  ctx.strokeStyle = st.stroke;
  if (highlight) {
    ctx.beginPath();
    ctx.arc(x, y, r * 2.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 210, 90, 0.45)';
    ctx.fill();
  }
  if (s.kind === 'capital') {
    // Star inside a ring.
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = st.fill;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 === 0 ? r * 0.78 : r * 0.33;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = st.capital;
    ctx.fill();
  } else if (s.kind === 'town') {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = st.fill;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.38, 0, Math.PI * 2);
    ctx.fillStyle = st.stroke;
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = st.stroke;
    ctx.fill();
  }
}
