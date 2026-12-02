import type { Settlement } from '../gen/political';
import { LAND } from '../gen/hydrology';
import type { World } from '../gen/world';
import type { KingdomShape } from './political';
import { GLYPH_IDS, GLYPHS, type GlyphKind } from './glyphs';
import { getAtlas, tierIndex, TIERS } from './sprites';
import type { MapStyle } from './style';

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

const KIND_ORDER: Record<Settlement['kind'], number> = { capital: 0, town: 1, village: 2 };

/**
 * Kingdom names: large, letter-spaced capitals centred in each realm, sized
 * to the room available. These scale with the map (they are part of it).
 */
export function drawKingdomLabels(ctx: CanvasRenderingContext2D, world: World, shapes: KingdomShape[], style: MapStyle, view: ScreenView): Box[] {
  const boxes: Box[] = [];
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Largest realms first so they get the best spots.
  for (const sh of [...shapes].sort((a, b) => b.area - a.area)) {
    const k = world.political.kingdoms[sh.id];
    if (!k) continue;
    const text = k.name.toUpperCase();
    // Measure at 100 px, then size to fit ~1.7× the free radius on each side.
    ctx.font = `600 100px ${style.labels.kingdomFont}`;
    const spacing = 0.18; // em
    const w100 = ctx.measureText(text).width + spacing * 100 * (text.length - 1);
    const maxWorldWidth = sh.room * 3.4;
    let sizeWorld = Math.min(sh.room * 0.9, Math.sqrt(sh.area) * 0.075, (maxWorldWidth / w100) * 100);
    sizeWorld = Math.max(sizeWorld, 2.2);
    let px = sizeWorld * view.scale;
    // Keep them readable but not overwhelming on screen.
    px = Math.max(10 * view.ui, Math.min(px, 36 * view.ui));
    const width = (w100 / 100) * px;
    // Keep the name inside the map frame.
    const mapLeft = -0.5 * view.scale + view.ox;
    const mapRight = (world.params.width - 0.5) * view.scale + view.ox;
    let sx = sh.labelX * view.scale + view.ox;
    if (width < mapRight - mapLeft) sx = Math.min(Math.max(sx, mapLeft + width / 2 + 4 * view.ui), mapRight - width / 2 - 4 * view.ui);
    const sy = sh.labelY * view.scale + view.oy;
    if (sx + width / 2 < 0 || sx - width / 2 > view.width || sy + px < 0 || sy - px > view.height) continue;
    const box = { x0: sx - width / 2, y0: sy - px * 0.6, x1: sx + width / 2, y1: sy + px * 0.6 };
    if (boxes.some((b) => overlaps(b, box))) continue;
    ctx.font = `600 ${px}px ${style.labels.kingdomFont}`;
    ctx.fillStyle = style.labels.kingdomColor;
    ctx.strokeStyle = style.labels.halo;
    ctx.lineWidth = Math.max(1.5, px * 0.12);
    ctx.lineJoin = 'round';
    drawSpaced(ctx, text, sx, sy, spacing * px, true);
    boxes.push(box);
  }
  ctx.restore();
  return boxes;
}

function drawSpaced(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, spacing: number, halo: boolean): void {
  const widths = [...text].map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (text.length - 1);
  let x = cx - total / 2;
  const prevAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  const chars = [...text];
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

/** Glyph units (screen px at ui = 1) per kind at "whole map fits"; pictures grow with the zoom from there. */
const UNIT_BASE: Record<Settlement['kind'], number> = { capital: 4.8, town: 4.3, village: 3.9 };

/**
 * Screen pixels per glyph unit for a settlement picture. Pictures grow with
 * the zoom (∝ zoom^0.68, so a capital is about 88 px wide at 6×) and shrink
 * only gently below the fit zoom.
 */
export function settlementUnit(kind: Settlement['kind'], zoomRatio: number, ui: number, fitCellPx = FULL_FIT_CELL_PX): number {
  const z = Math.min(14, Math.max(0.2, zoomRatio));
  // On a small screen the whole map is small: pictures shrink with it (down to about half).
  const small = Math.min(1, Math.max(0.45, fitCellPx / FULL_FIT_CELL_PX));
  return UNIT_BASE[kind] * small * (z >= 1 ? Math.pow(z, 0.68) : Math.pow(z, 0.3)) * ui;
}

/** CSS pixels per cell of a fitted map on a desktop screen; smaller fits get smaller pictures. */
export const FULL_FIT_CELL_PX = 1.7;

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

/** Label font size per kind, in px at ui = 1. */
export const LABEL_SIZE: Record<Settlement['kind'], number> = { capital: 15, town: 12.5, village: 11.5 };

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
  const placed: PlacedSettlement[] = [];
  const items: { s: Settlement; sx: number; sy: number; r: number; iconBox: Box; draw: () => void }[] = [];
  const list = [...world.political.settlements].sort(
    (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.population - a.population,
  );
  const u = view.ui;
  const showVillages = view.zoomRatio >= 1.7;
  const showTowns = view.zoomRatio >= 0.75;
  const seed = world.params.seed;

  ctx.save();
  ctx.lineJoin = 'round';
  const sym = style.symbols;
  for (const s of list) {
    if (s.kind === 'village' && !showVillages) continue;
    if (s.kind === 'town' && !showTowns) continue;
    const sx = s.x * view.scale + view.ox;
    const sy = s.y * view.scale + view.oy;
    if (sx < -150 || sy < -100 || sx > view.width + 150 || sy > view.height + 100) continue;
    let r = (s.kind === 'capital' ? 5 : s.kind === 'town' ? 3.4 : 2.2) * u;
    let iconBox = { x0: sx - r, y0: sy - r, x1: sx + r, y1: sy + r };
    let draw = () => drawIcon(ctx, s, sx, sy, r, style, s.id === opts.highlight);
    if (sym) {
      // A picture from the sprite atlas: castle, walled town or a few houses (plus a jetty and anchor for ports).
      const kind: GlyphKind = s.kind === 'capital' ? 'castle' : s.kind === 'town' ? 'walled' : 'village';
      const ids = GLYPH_IDS[kind];
      const g = GLYPHS[ids[pickVariant(seed, s.id, ids.length)]];
      const unit = settlementUnit(s.kind, view.zoomRatio, u, view.scale / u / Math.max(1e-6, view.zoomRatio));
      const x0 = sx - g.ax * unit;
      const y0 = sy - g.ay * unit;
      const w = g.w * unit;
      const h = g.h * unit;
      iconBox = { x0: x0 + w * 0.04, y0: y0 + h * 0.04, x1: x0 + w * 0.96, y1: y0 + h * 0.97 };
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
          const j = pierG.id * 4;
          ctx.save();
          ctx.translate(px0, py0);
          // Rotate towards the water, keeping the jetty's top side up.
          if (ex < 0) ctx.scale(-1, 1);
          ctx.rotate(ex < 0 ? Math.atan2(ey, -ex) : side);
          ctx.drawImage(a.canvas, a.rects[j], a.rects[j + 1], a.rects[j + 2], a.rects[j + 3], 0, -pierG.ay * pu, plen, pierG.h * pu);
          ctx.restore();
        }
        const a = getAtlas(style.id, sym, TIERS[tierIndex(unit)], 'town');
        const k = g.id * 4;
        ctx.drawImage(a.canvas, a.rects[k], a.rects[k + 1], a.rects[k + 2], a.rects[k + 3], x0, y0, w, h);
        if (s.port) {
          const b = getAtlas(style.id, sym, TIERS[tierIndex(au)], 'town');
          const j = anc.id * 4;
          const bx = side === null ? iconBox.x1 - anc.w * au * 0.6 : ax;
          const byy = side === null ? iconBox.y1 - anc.h * au * 0.8 : ay;
          ctx.drawImage(b.canvas, b.rects[j], b.rects[j + 1], b.rects[j + 2], b.rects[j + 3], bx, byy, anc.w * au, anc.h * au);
        }
      };
    }
    // A village never stands on another place's picture (or the title, compass and scale).
    if (s.kind === 'village' && [...opts.avoid, ...items.map((i) => i.iconBox)].some((b) => overlaps(b, iconBox))) continue;
    items.push({ s, sx, sy, r, iconBox, draw });
  }

  // Names go beside the pictures, clear of every picture and every name placed before.
  const boxes: Box[] = [...opts.avoid, ...(opts.icons ? items.map((i) => i.iconBox) : [])];
  const labels = new Map<number, { box: Box; font: string }>();
  const hidden = new Set<number>();
  if (opts.labels) {
    for (const it of items) {
      const s = it.s;
      const size = LABEL_SIZE[s.kind] * u;
      const weight = s.kind === 'capital' ? '700' : s.kind === 'town' ? '600' : '400';
      const font = `${s.kind === 'village' ? 'italic ' : ''}${weight} ${size}px ${style.labels.font}`;
      ctx.font = font;
      const tw = ctx.measureText(s.name).width;
      const box = labelSpot(it.iconBox, { w: tw + 4 * u, h: size * 1.2 }, boxes, view.bounds, 3 * u);
      if (box) {
        labels.set(s.id, { box, font });
        boxes.push(box);
      } else if (s.kind === 'village' && view.zoomRatio < 3) {
        // Zoomed out, a village with no room for its name is left out altogether.
        hidden.add(s.id);
      }
    }
  }
  for (const it of items) {
    if (hidden.has(it.s.id)) continue;
    if (opts.icons) it.draw();
    const ps: PlacedSettlement = { id: it.s.id, sx: it.sx, sy: it.sy, r: it.r };
    const l = labels.get(it.s.id);
    if (l) ps.label = l.box;
    placed.push(ps);
  }
  for (const it of items) {
    const l = labels.get(it.s.id);
    if (!l || hidden.has(it.s.id)) continue;
    ctx.font = l.font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const ly = (l.box.y0 + l.box.y1) / 2;
    ctx.strokeStyle = style.labels.halo;
    ctx.lineWidth = 3 * u;
    ctx.strokeText(it.s.name, l.box.x0 + 2 * u, ly);
    ctx.fillStyle = style.labels.color;
    ctx.fillText(it.s.name, l.box.x0 + 2 * u, ly);
  }
  ctx.restore();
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
