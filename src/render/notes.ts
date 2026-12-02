import { gridSegments, PIN_KINDS, PIN_TITLES, type Notes, type PinKind } from '../gen/notes';
import type { World } from '../gen/world';
import type { DecorLayout } from './decorations';
import { layout, letterWidths, soften, toScreen } from './feature-labels';
import { GLYPHS } from './glyphs';
import { overlaps, settlementGlyph, type Box, type ScreenView } from './labels';
import { getAtlas, tierIndex, TIERS } from './sprites';
import type { MapStyle } from './style';

/**
 * Drawing the worldbuilder's notes: the grid and the legend are part of the
 * map (drawn in cells, cached with it and exported); pins and area names are
 * drawn on the overlay in screen pixels, like the other names, and keep clear
 * of the title, compass and each other.
 */

// ------------------------------------------------------------------ grid (map space)

export function drawGrid(ctx: CanvasRenderingContext2D, notes: Notes | undefined, style: MapStyle, pxPerUnit: number, view: { x0: number; y0: number; x1: number; y1: number }, W: number, H: number): void {
  if (!notes || notes.grid.type === 'none') return;
  const x0 = Math.max(-0.5, view.x0), y0 = Math.max(-0.5, view.y0), x1 = Math.min(W - 0.5, view.x1), y1 = Math.min(H - 0.5, view.y1);
  if (x1 <= x0 || y1 <= y0) return;
  const seg = gridSegments(notes.grid.type, notes.grid.km, x0, y0, x1, y1);
  ctx.save();
  ctx.beginPath();
  ctx.rect(-0.5, -0.5, W, H);
  ctx.clip();
  ctx.beginPath();
  for (let i = 0; i < seg.length; i += 4) {
    ctx.moveTo(seg[i], seg[i + 1]);
    ctx.lineTo(seg[i + 2], seg[i + 3]);
  }
  ctx.strokeStyle = style.labels.color;
  ctx.globalAlpha = 0.3;
  // About one device pixel, a little more when zoomed right in.
  ctx.lineWidth = Math.min(0.25, Math.max(1, Math.min(2, pxPerUnit / 6)) / pxPerUnit);
  ctx.stroke();
  ctx.restore();
}

// ------------------------------------------------------------------ legend (map space)

export interface LegendRow {
  label: string;
  /** What to draw in the key column. */
  key: { glyph: number } | { line: 'major' | 'minor' | 'border' } | { pin: PinKind } | { grid: 'square' | 'hex' };
}

/** The rows of the legend: only what is on this map. */
export function legendRows(world: World, hasRoads: boolean): LegendRow[] {
  const rows: LegendRow[] = [];
  const s = world.political.settlements;
  const kinds = [
    ['capital', 'Capital'],
    ['town', 'Town'],
    ['village', 'Village'],
    ['fort', 'Fort'],
  ] as const;
  for (const [k, label] of kinds) {
    const one = s.find((q) => q.kind === k);
    if (one) rows.push({ label, key: { glyph: settlementGlyph(world, one) } });
  }
  if (hasRoads && s.length > 1) {
    rows.push({ label: 'Road', key: { line: 'major' } });
    rows.push({ label: 'Track', key: { line: 'minor' } });
  }
  if (world.political.kingdoms.length > 1) rows.push({ label: 'Border', key: { line: 'border' } });
  const pins = world.notes?.pins ?? [];
  for (const k of PIN_KINDS) if (pins.some((p) => p.kind === k)) rows.push({ label: PIN_TITLES[k], key: { pin: k } });
  const g = world.notes?.grid;
  if (g && g.type !== 'none') rows.push({ label: `${g.type === 'hex' ? 'Hex' : 'Square'}: ${g.km} km`, key: { grid: g.type } });
  return rows;
}

/** Where the legend goes: the corner of the map the title, compass and scale bar leave free. */
export function legendRect(world: World, decor: DecorLayout, rows: number): { x: number; y: number; w: number; h: number; row: number } {
  const { width: W, height: H } = world.params;
  const m = Math.min(W, H);
  const pad = m * 0.035;
  const row = m * 0.034;
  const w = m * 0.27;
  const h = row * (rows + 1.5);
  const taken = [
    { x: decor.title.x, y: decor.title.y, w: decor.title.w, h: decor.title.h },
    { x: decor.compass.x - decor.compass.r * 1.2, y: decor.compass.y - decor.compass.r * 1.3, w: decor.compass.r * 2.4, h: decor.compass.r * 2.6 },
    { x: decor.scale.x, y: decor.scale.y, w: decor.scale.len, h: decor.scale.h },
  ];
  const at = (c: string) => ({ x: c[1] === 'l' ? pad : W - pad - w, y: c[0] === 't' ? pad : H - pad - h });
  const hit = (r: { x: number; y: number }) => taken.filter((t) => r.x < t.x + t.w && r.x + w > t.x && r.y < t.y + t.h && r.y + h > t.y).length;
  const corner = ['bl', 'br', 'tl', 'tr'].sort((a, b) => hit(at(a)) - hit(at(b)))[0];
  return { ...at(corner), w, h, row };
}

export interface LegendLayout {
  rows: LegendRow[];
  rect: { x: number; y: number; w: number; h: number; row: number };
}

/** The legend's rows and rectangle (cells), or null when it is off or there is nothing to list. */
export function legendLayout(world: World, decor: DecorLayout, hasRoads: boolean): LegendLayout | null {
  if (!world.notes?.legend) return null;
  const rows = legendRows(world, hasRoads);
  if (!rows.length) return null;
  return { rows, rect: legendRect(world, decor, rows.length) };
}

/** Draw the legend; `ctx` is in cells (its transform maps cells to pixels, `pxPerUnit` pixels each). */
export function drawLegend(ctx: CanvasRenderingContext2D, style: MapStyle, legend: LegendLayout, pxPerUnit: number): void {
  const { rows, rect: r } = legend;
  const { row } = r;
  ctx.save();
  // Panel: opaque paper (nothing on the map shows through) with an ink rule, like the title cartouche.
  ctx.fillStyle = style.labels.kingdomHalo;
  ctx.strokeStyle = style.labels.color;
  ctx.lineWidth = Math.max(row * 0.04, 1 / pxPerUnit);
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = Math.max(row * 0.02, 0.6 / pxPerUnit);
  ctx.strokeRect(r.x + row * 0.15, r.y + row * 0.15, r.w - row * 0.3, r.h - row * 0.3);
  ctx.fillStyle = style.labels.color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = `700 ${row * 0.58}px ${style.labels.kingdomFont}`;
  ctx.fillText('LEGEND', r.x + r.w / 2, r.y + row * 0.75);
  ctx.textAlign = 'left';
  ctx.font = `500 ${row * 0.52}px ${style.labels.font}`;
  const keyW = row * 1.5;
  rows.forEach((it, i) => {
    const cy = r.y + row * (1.6 + i);
    const kx = r.x + row * 0.45;
    const k = it.key;
    if ('glyph' in k) {
      const g = GLYPHS[k.glyph];
      const sym = style.symbols;
      if (sym) {
        const hh = row * 0.95;
        const ww = (g.w / g.h) * hh;
        const scale = Math.min(1, keyW / ww);
        const unit = (hh * scale * pxPerUnit) / g.h;
        const a = getAtlas(style.id, sym, TIERS[tierIndex(unit)], 'town');
        a.ensure(g.id);
        const j = g.id * 4;
        ctx.drawImage(a.canvas, a.rects[j], a.rects[j + 1], a.rects[j + 2], a.rects[j + 3], kx + (keyW - ww * scale) / 2, cy - (hh * scale) / 2, ww * scale, hh * scale);
      }
    } else if ('line' in k) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(kx, cy);
      ctx.lineTo(kx + keyW, cy);
      const u = row * 0.08;
      if (k.line === 'border') {
        ctx.strokeStyle = style.political.border.color;
        ctx.lineWidth = u * 1.2;
        ctx.setLineDash(style.political.border.dash.map((d) => d * u * 2.2));
      } else {
        ctx.strokeStyle = k.line === 'major' ? style.roads.color : style.roads.minor;
        ctx.lineWidth = k.line === 'major' ? u * 1.4 : u;
        ctx.setLineDash(k.line === 'major' ? [u * 4, u * 2.5] : [u * 0.8, u * 2]);
      }
      ctx.stroke();
      ctx.restore();
    } else if ('pin' in k) {
      drawPinIcon(ctx, k.pin, kx + keyW / 2, cy, row * 0.42, style, row * 0.06);
    } else {
      ctx.save();
      ctx.strokeStyle = style.labels.color;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = row * 0.04;
      const s = row * 0.36;
      if (k.grid === 'square') ctx.strokeRect(kx + keyW / 2 - s, cy - s, s * 2, s * 2);
      else {
        ctx.beginPath();
        for (let q = 0; q < 6; q++) {
          const a = (Math.PI / 3) * q - Math.PI / 2;
          const x = kx + keyW / 2 + Math.cos(a) * s * 1.1;
          const y = cy + Math.sin(a) * s * 1.1;
          if (q) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.fillStyle = style.labels.color;
    ctx.fillText(it.label, kx + keyW + row * 0.35, cy);
  });
  ctx.restore();
}

// ------------------------------------------------------------------ pins (overlay)

/** Icons drawn in a 24-unit box, centred on 12, 12. */
const ICONS: Record<PinKind, { stroke: string; fill?: string }> = {
  ruins: { stroke: 'M5.5 19V10h3v9M10.5 19v-5.5h3V19M15.5 19V8h3v11M3.5 19h17M5.5 10l1.4-1.6L8.5 10M15.5 8l1.6-1.8 1.4 1.8' },
  cave: { stroke: 'M3 18.5c1-6 4.4-10.5 9-10.5s8 4.5 9 10.5z', fill: 'M8.2 18.5c0-3.3 1.7-5.6 3.8-5.6s3.8 2.3 3.8 5.6z' },
  tower: { stroke: 'M8.5 20V9.5h7V20M7.5 9.5V5.5h2v2h1.7v-2h1.6v2h1.7v-2h2v4M11 20v-3.2a1 1 0 0 1 2 0V20M11.3 12.2h1.4' },
  battlefield: { stroke: 'M5 5l10 10M13 17.2l4.2-4.2M15 15l4 4M19 5L9 15M11 17.2L6.8 13M9 15l-4 4' },
  temple: { stroke: 'M3.5 9.5L12 4.5l8.5 5zM5.5 9.5v8.5M9.8 9.5v8.5M14.2 9.5v8.5M18.5 9.5v8.5M3.5 19.5h17' },
};

const iconCache = new Map<string, Path2D>();
const path = (d: string) => {
  let p = iconCache.get(d);
  if (!p) iconCache.set(d, (p = new Path2D(d)));
  return p;
};

/** A pin's badge: a paper disc with an ink ring and the icon. */
export function drawPinIcon(ctx: CanvasRenderingContext2D, kind: PinKind, x: number, y: number, r: number, style: MapStyle, ring = r * 0.12): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = style.settlement.fill;
  ctx.fill();
  ctx.lineWidth = ring;
  ctx.strokeStyle = style.settlement.stroke;
  ctx.stroke();
  const k = (r * 1.45) / 24;
  ctx.translate(x - 12 * k, y - 12.4 * k);
  ctx.scale(k, k);
  const icon = ICONS[kind];
  ctx.lineWidth = 1.9;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = style.settlement.stroke;
  if (kind === 'temple' || kind === 'cave') {
    ctx.fillStyle = kind === 'temple' ? style.settlement.capital : style.settlement.stroke;
    ctx.fill(path(kind === 'temple' ? 'M3.5 9.5L12 4.5l8.5 5z' : icon.fill!));
  }
  if (kind === 'battlefield') ctx.strokeStyle = style.settlement.capital;
  ctx.stroke(path(icon.stroke));
  ctx.restore();
}

export interface PlacedNote {
  kind: 'pin' | 'text';
  id: number;
  boxes: Box[];
}

/** Pins with their names beside them; a name that has no room is left out (the pin stays). */
export function drawPins(ctx: CanvasRenderingContext2D, notes: Notes | undefined, style: MapStyle, view: ScreenView, avoid: Box[], highlight: number): PlacedNote[] {
  const out: PlacedNote[] = [];
  if (!notes?.pins.length) return out;
  const r = 8.5 * view.ui;
  const size = 11.5 * view.ui;
  ctx.save();
  ctx.font = `italic 600 ${size}px ${style.labels.font}`;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const taken: Box[] = [];
  for (const p of notes.pins) {
    const sx = p.x * view.scale + view.ox;
    const sy = p.y * view.scale + view.oy;
    if (sx < -60 || sy < -30 || sx > view.width + 60 || sy > view.height + 30) continue;
    if (p.id === highlight) {
      ctx.beginPath();
      ctx.arc(sx, sy, r * 1.6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 210, 90, 0.5)';
      ctx.fill();
    }
    // A short shadow so the badge stands off the map.
    ctx.beginPath();
    ctx.arc(sx + r * 0.15, sy + r * 0.25, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.fill();
    drawPinIcon(ctx, p.kind, sx, sy, r, style);
    const icon = { x0: sx - r, y0: sy - r, x1: sx + r, y1: sy + r };
    const boxes = [icon];
    const tw = ctx.measureText(p.name).width;
    const spots = [
      { x: sx + r * 1.4, y: sy, align: 'left' as const },
      { x: sx - r * 1.4, y: sy, align: 'right' as const },
      { x: sx, y: sy - r * 1.3 - size * 0.55, align: 'center' as const },
      { x: sx, y: sy + r * 1.3 + size * 0.55, align: 'center' as const },
    ];
    for (const s of spots) {
      const x0 = s.align === 'left' ? s.x : s.align === 'right' ? s.x - tw : s.x - tw / 2;
      const box = { x0: x0 - 2, y0: s.y - size * 0.6, x1: x0 + tw + 2, y1: s.y + size * 0.6 };
      if ([...avoid, ...taken].some((b) => overlaps(b, box))) continue;
      ctx.textAlign = s.align;
      ctx.strokeStyle = style.labels.halo;
      ctx.lineWidth = 3 * view.ui;
      ctx.strokeText(p.name, s.x, s.y);
      ctx.fillStyle = style.labels.color;
      ctx.fillText(p.name, s.x, s.y);
      boxes.push(box);
      break;
    }
    taken.push(...boxes);
    out.push({ kind: 'pin', id: p.id, boxes });
  }
  ctx.restore();
  return out;
}

// ------------------------------------------------------------------ area names (overlay)

/**
 * Names the user wrote along a curve: spaced capitals that run the length of
 * the curve, sized with the map (letter height in cells), always read left to
 * right. Drawn first, so other names make way for them.
 */
export function drawAreaTexts(ctx: CanvasRenderingContext2D, notes: Notes | undefined, style: MapStyle, view: ScreenView, highlight: number): PlacedNote[] {
  const out: PlacedNote[] = [];
  if (!notes?.texts.length) return out;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const t of notes.texts) {
    let px = t.size * view.scale;
    if (px < 6 * view.ui) continue;
    const pts = t.pts[0][0] <= t.pts[t.pts.length - 1][0] ? t.pts : [...t.pts].reverse();
    const spine = Float32Array.from(pts.flat());
    const line0 = toScreen(spine, view, px * 4);
    if (!line0) continue;
    const text = t.text.toUpperCase();
    const chars = [...text];
    const font = (s: number) => `600 ${s}px ${style.labels.font}`;
    const unit = letterWidths(ctx, font(100), text);
    let widths = unit.map((w) => (w * px) / 100);
    const len = line0.len[line0.len.length - 1];
    let sum = widths.reduce((a, b) => a + b, 0);
    // Too long for its curve: smaller letters.
    if (sum * 1.08 > len) {
      px *= len / (sum * 1.08);
      if (px < 6 * view.ui) continue;
      widths = unit.map((w) => (w * px) / 100);
      sum = widths.reduce((a, b) => a + b, 0);
    }
    // Spread the letters along the curve (spaced lettering), up to one letter-height apart.
    const spacing = chars.length > 1 ? Math.min(px * 1.2, (len - sum) / (chars.length - 1)) : 0;
    const total = sum + spacing * (chars.length - 1);
    const line = soften(line0, px);
    const glyphs = layout(line, widths, spacing, 0, (len - total) / 2);
    ctx.font = font(px);
    if (t.id === highlight) {
      ctx.strokeStyle = 'rgba(255, 210, 90, 0.55)';
      ctx.lineWidth = px * 0.9;
      ctx.beginPath();
      glyphs.forEach((g, i) => (i ? ctx.lineTo(g.x, g.y) : ctx.moveTo(g.x, g.y)));
      ctx.stroke();
    }
    ctx.strokeStyle = style.labels.halo;
    ctx.lineWidth = Math.max(1.5 * view.ui, px * 0.16);
    for (const pass of [0, 1]) {
      if (pass === 1) ctx.fillStyle = style.labels.land;
      glyphs.forEach((g, i) => {
        ctx.save();
        ctx.translate(g.x, g.y);
        ctx.rotate(g.angle);
        if (pass === 0) ctx.strokeText(chars[i], 0, 0);
        else ctx.fillText(chars[i], 0, 0);
        ctx.restore();
      });
    }
    out.push({ kind: 'text', id: t.id, boxes: glyphs.map((g) => ({ x0: g.x - px * 0.5, y0: g.y - px * 0.55, x1: g.x + px * 0.5, y1: g.y + px * 0.55 })) });
  }
  ctx.restore();
  return out;
}

