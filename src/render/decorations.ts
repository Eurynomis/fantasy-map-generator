import { titleName } from '../i18n/mapnames';
import { getLang, tr } from '../i18n';
import { hasThai } from './text';
import { LAND } from '../gen/hydrology';
import { KM_PER_CELL } from '../gen/params';
import type { World } from '../gen/world';
import type { MapStyle } from './style';

/** World-space rectangle. */
export interface WRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DecorLayout {
  compass: { x: number; y: number; r: number };
  scale: { x: number; y: number; len: number; km: number; h: number };
  title: WRect & { size: number };
}

type Corner = 'tl' | 'tr' | 'bl' | 'br';

/** Fraction of land in a world rectangle (sampled). */
function landIn(world: World, r: WRect): number {
  const { width: W, height: H } = world.params;
  let land = 0;
  let n = 0;
  for (let y = r.y; y < r.y + r.h; y += 2) {
    for (let x = r.x; x < r.x + r.w; x += 2) {
      const xi = Math.round(x);
      const yi = Math.round(y);
      if (xi < 0 || yi < 0 || xi >= W || yi >= H) continue;
      n++;
      if (world.hydro.water[yi * W + xi] === LAND) land++;
    }
  }
  return n ? land / n : 0;
}

/**
 * Put the title, compass rose and scale bar in the emptiest corners
 * (the ones with the most open sea), so they cover as little land as possible.
 */
export function layoutDecorations(world: World, ctx: CanvasRenderingContext2D, style: MapStyle): DecorLayout {
  const { width: W, height: H } = world.params;
  const m = Math.min(W, H);
  const pad = m * 0.035;

  // Title box size from the text width.
  const size = m * 0.05;
  ctx.save();
  ctx.font = `600 100px ${style.decor.titleFont}`;
  const tw = (ctx.measureText(world.title.toUpperCase()).width / 100) * size * 1.06 + size * 0.12 * world.title.length * 0.3;
  ctx.restore();
  const titleW = Math.min(W * 0.7, tw + size * 1.6);
  const titleH = size * 1.9;
  const corners: Corner[] = ['tl', 'tr', 'bl', 'br'];
  const rectAt = (c: Corner, w: number, h: number): WRect => ({
    x: c[1] === 'l' ? pad : W - pad - w,
    y: c[0] === 't' ? pad : H - pad - h,
    w,
    h,
  });

  const titleCorner = (['tl', 'tr'] as Corner[]).sort((a, b) => landIn(world, rectAt(a, titleW, titleH)) - landIn(world, rectAt(b, titleW, titleH)))[0];
  const title = { ...rectAt(titleCorner, titleW, titleH), size };

  const r = m * 0.085;
  const remaining = corners.filter((c) => c !== titleCorner);
  const compassCorner = remaining.sort((a, b) => landIn(world, rectAt(a, r * 2.4, r * 2.6)) - landIn(world, rectAt(b, r * 2.4, r * 2.6)))[0];
  const cr = rectAt(compassCorner, r * 2.4, r * 2.6);
  const compass = { x: cr.x + cr.w / 2, y: cr.y + cr.h / 2 + r * 0.1, r };

  // Scale bar: a round number of km close to 18% of the map width.
  const targetKm = W * KM_PER_CELL * 0.18;
  const nice = [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000];
  const km = nice.reduce((best, v) => (Math.abs(v - targetKm) < Math.abs(best - targetKm) ? v : best), nice[0]);
  const len = km / KM_PER_CELL;
  const sh = m * 0.06;
  const bottoms = corners.filter((c) => c !== titleCorner && c !== compassCorner && c[0] === 'b');
  const scaleCorner =
    bottoms.sort((a, b) => landIn(world, rectAt(a, len + 6, sh)) - landIn(world, rectAt(b, len + 6, sh)))[0] ??
    (compassCorner === 'bl' ? 'br' : 'bl');
  const sr = rectAt(scaleCorner, len + pad * 0.5, sh);
  const scale = { x: sr.x + pad * 0.25, y: sr.y, len, km, h: sh };

  return { compass, scale, title };
}

/** Draw frame, compass, scale bar and title in world coordinates. */
export function drawDecorations(
  ctx: CanvasRenderingContext2D,
  world: World,
  style: MapStyle,
  layout: DecorLayout,
  show: { compass: boolean; scale: boolean; title: boolean; frame: boolean },
): void {
  const d = style.decor;
  ctx.save();
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'butt';
  if (show.frame) drawFrame(ctx, world, style);
  if (show.compass) drawCompass(ctx, layout.compass.x, layout.compass.y, layout.compass.r, style);
  if (show.scale) drawScale(ctx, layout.scale, style);
  if (show.title) {
    const t = layout.title;
    cartouche(ctx, t, style);
    ctx.fillStyle = d.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${t.size}px ${d.titleFont}`;
    const shown = titleName(world.title, world.titleTh);
    const text = hasThai(shown) ? shown : shown.toUpperCase();
    // Shrink to fit if the user typed a very long title.
    const maxW = t.w - t.size * 1.2;
    const w = ctx.measureText(text).width;
    if (w > maxW) ctx.font = `600 ${(t.size * maxW) / w}px ${d.titleFont}`;
    ctx.fillText(text, t.x + t.w / 2, t.y + t.h / 2 + t.size * 0.05);
  }
  ctx.restore();
}

function cartouche(ctx: CanvasRenderingContext2D, r: WRect, style: MapStyle): void {
  const d = style.decor;
  const u = r.h / 20;
  ctx.fillStyle = d.paper;
  ctx.strokeStyle = d.ink;
  ctx.beginPath();
  // Notched corners, like a scroll plaque.
  const n = u * 2.2;
  ctx.moveTo(r.x + n, r.y);
  ctx.lineTo(r.x + r.w - n, r.y);
  ctx.lineTo(r.x + r.w, r.y + n);
  ctx.lineTo(r.x + r.w, r.y + r.h - n);
  ctx.lineTo(r.x + r.w - n, r.y + r.h);
  ctx.lineTo(r.x + n, r.y + r.h);
  ctx.lineTo(r.x, r.y + r.h - n);
  ctx.lineTo(r.x, r.y + n);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = u * 0.6;
  ctx.stroke();
  ctx.lineWidth = u * 0.25;
  ctx.strokeRect(r.x + u * 1.3, r.y + u * 1.3, r.w - u * 2.6, r.h - u * 2.6);
  // Small diamonds at the side midpoints.
  ctx.fillStyle = d.accent;
  for (const [cx, cy] of [
    [r.x + u * 1.3, r.y + r.h / 2],
    [r.x + r.w - u * 1.3, r.y + r.h / 2],
  ]) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - u);
    ctx.lineTo(cx + u * 0.6, cy);
    ctx.lineTo(cx, cy + u);
    ctx.lineTo(cx - u * 0.6, cy);
    ctx.closePath();
    ctx.fill();
  }
}

function drawFrame(ctx: CanvasRenderingContext2D, world: World, style: MapStyle): void {
  const { width: W, height: H } = world.params;
  const d = style.decor;
  const x0 = -0.5;
  const y0 = -0.5;
  ctx.strokeStyle = d.ink;
  if (d.frame === 'simple') {
    ctx.lineWidth = 0.6;
    ctx.strokeRect(x0, y0, W, H);
    return;
  }
  const m = Math.min(W, H);
  const u = m / 300;
  // Outer heavy rule, inner hairline, and a checkered degree band between them.
  ctx.lineWidth = u * 1.6;
  ctx.strokeRect(x0 + u, y0 + u, W - 2 * u, H - 2 * u);
  ctx.lineWidth = u * 0.5;
  const b = u * 3.2;
  ctx.strokeRect(x0 + b, y0 + b, W - 2 * b, H - 2 * b);
  const band = u * 1.4;
  const seg = m / 24;
  ctx.fillStyle = d.ink;
  for (let x = x0 + b; x < x0 + W - b - seg / 2; x += seg * 2) {
    const w = Math.min(seg, x0 + W - b - x);
    ctx.fillRect(x, y0 + b - band, w, band * 0.7);
    ctx.fillRect(x, y0 + H - b + band * 0.3, w, band * 0.7);
  }
  for (let y = y0 + b; y < y0 + H - b - seg / 2; y += seg * 2) {
    const h = Math.min(seg, y0 + H - b - y);
    ctx.fillRect(x0 + b - band, y, band * 0.7, h);
    ctx.fillRect(x0 + W - b + band * 0.3, y, band * 0.7, h);
  }
}

function drawCompass(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, style: MapStyle): void {
  const d = style.decor;
  ctx.save();
  ctx.translate(x, y);
  // Rings with tick marks.
  ctx.strokeStyle = d.ink;
  ctx.fillStyle = d.paper;
  ctx.lineWidth = r * 0.02;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.7, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const inner = i % 8 === 0 ? 0.62 : i % 2 === 0 ? 0.66 : 0.68;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * inner, Math.sin(a) * r * inner);
    ctx.lineTo(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7);
    ctx.stroke();
  }
  // Points: 8 minor, then 4 major on top. Each point is split light/dark.
  const point = (angle: number, len: number, width: number) => {
    const tipX = Math.cos(angle) * len;
    const tipY = Math.sin(angle) * len;
    const lx = Math.cos(angle - Math.PI / 2) * width;
    const ly = Math.sin(angle - Math.PI / 2) * width;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(lx, ly);
    ctx.lineTo(tipX, tipY);
    ctx.closePath();
    ctx.fillStyle = d.paper;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-lx, -ly);
    ctx.lineTo(tipX, tipY);
    ctx.closePath();
    ctx.fillStyle = d.ink;
    ctx.fill();
    ctx.stroke();
  };
  ctx.lineWidth = r * 0.015;
  ctx.lineJoin = 'round';
  for (let i = 0; i < 8; i++) point(-Math.PI / 2 + Math.PI / 8 + (i * Math.PI) / 4, r * 0.5, r * 0.07);
  for (let i = 0; i < 4; i++) point(-Math.PI / 2 + Math.PI / 4 + (i * Math.PI) / 2, r * 0.68, r * 0.1);
  for (let i = 0; i < 4; i++) point(-Math.PI / 2 + (i * Math.PI) / 2, i === 0 ? r * 1.0 : r * 0.92, r * 0.14);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.06, 0, Math.PI * 2);
  ctx.fillStyle = d.accent;
  ctx.fill();
  ctx.stroke();
  // Cardinal letters.
  ctx.fillStyle = d.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const th = getLang() === 'th';
  ctx.font = `700 ${r * (th ? 0.2 : 0.26)}px ${d.titleFont}`;
  ctx.fillText(th ? 'เหนือ' : 'N', 0, -r * 1.14);
  ctx.font = `600 ${r * (th ? 0.14 : 0.17)}px ${d.titleFont}`;
  // The Thai words are longer than a letter: set them clear of the rose (east to its right, west to its left).
  ctx.textAlign = th ? 'left' : 'center';
  ctx.fillText(th ? 'ตะวันออก' : 'E', r * 1.07, 0);
  ctx.textAlign = 'center';
  ctx.fillText(th ? 'ใต้' : 'S', 0, r * 1.07);
  ctx.textAlign = th ? 'right' : 'center';
  ctx.fillText(th ? 'ตะวันตก' : 'W', -r * 1.07, 0);
  ctx.restore();
}

function drawScale(ctx: CanvasRenderingContext2D, s: DecorLayout['scale'], style: MapStyle): void {
  const d = style.decor;
  const barH = s.h * 0.18;
  const y = s.y + s.h * 0.25;
  const segs = 4;
  // Backing plate so it reads over land too.
  ctx.fillStyle = d.paper;
  ctx.globalAlpha = 0.75;
  ctx.fillRect(s.x - s.h * 0.35, s.y - s.h * 0.05, s.len + s.h * 0.7, s.h * 1.05);
  ctx.globalAlpha = 1;
  ctx.lineWidth = barH * 0.12;
  ctx.strokeStyle = d.ink;
  for (let i = 0; i < segs; i++) {
    ctx.fillStyle = i % 2 === 0 ? d.ink : d.paper;
    ctx.fillRect(s.x + (s.len / segs) * i, y, s.len / segs, barH);
  }
  ctx.strokeRect(s.x, y, s.len, barH);
  ctx.fillStyle = d.ink;
  ctx.textBaseline = 'top';
  ctx.font = `${s.h * 0.32}px ${d.textFont}`;
  const ty = y + barH + s.h * 0.08;
  ctx.textAlign = 'left';
  ctx.fillText('0', s.x, ty);
  ctx.textAlign = 'center';
  ctx.fillText(String(s.km / 2), s.x + s.len / 2, ty);
  ctx.textAlign = 'right';
  ctx.fillText(`${s.km} ${tr('km')}`, s.x + s.len, ty);
}

/** True if a world point lies inside the title cartouche. */
export function hitTitle(layout: DecorLayout, wx: number, wy: number): boolean {
  const t = layout.title;
  return wx >= t.x && wx <= t.x + t.w && wy >= t.y && wy <= t.y + t.h;
}
