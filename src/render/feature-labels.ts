import { featureShown, type FeatureData, type FeatureKind, type MapFeature } from '../gen/features';
import type { World } from '../gen/world';
import { overlaps, type Box, type ScreenView } from './labels';
import type { MapStyle } from './style';
import { fontFor, graphemes, hasThai, spacingFor } from './text';
import { drain, type Steps } from '../core/slices';

/**
 * Names of mountain ranges, woods, deserts, lakes and seas, set along a curve
 * that follows the shape of each region: letter by letter, each rotated to
 * the local direction of the baseline. Land names are spaced capitals, water
 * names are italic. A name that would touch a settlement, its label or
 * another name is moved off its baseline a little, or left out at this zoom.
 */

export interface PlacedFeature {
  id: number;
  /** Boxes around groups of letters (screen pixels), for hit-testing. */
  boxes: Box[];
}

/** Font size range on screen (CSS px) and drawing order (lower first). */
const KIND: Record<FeatureKind, { min: number; max: number; order: number; k: number }> = {
  ocean: { min: 13, max: 34, order: 0, k: 0.75 },
  sea: { min: 12, max: 27, order: 1, k: 0.8 },
  range: { min: 10, max: 22, order: 2, k: 1.0 },
  forest: { min: 10, max: 20, order: 3, k: 1.0 },
  desert: { min: 10, max: 22, order: 4, k: 1.0 },
  bay: { min: 10, max: 18, order: 5, k: 0.85 },
  lake: { min: 9, max: 15, order: 6, k: 0.9 },
};

export function drawFeatureLabels(
  ctx: CanvasRenderingContext2D,
  world: World,
  data: FeatureData,
  style: MapStyle,
  view: ScreenView,
  avoid: Box[],
): PlacedFeature[] {
  return drain(drawFeatureLabelsSteps(ctx, world, data, style, view, avoid));
}

/** `drawFeatureLabels` as steps (a `yield` after each name), for a frame drawn in slices. `pace` is called before each yield. */
export function* drawFeatureLabelsSteps(
  ctx: CanvasRenderingContext2D,
  world: World,
  data: FeatureData,
  style: MapStyle,
  view: ScreenView,
  avoid: Box[],
  pace?: () => void,
): Steps<PlacedFeature[]> {
  const placed: PlacedFeature[] = [];
  const taken: Box[] = [];
  const { width: W, height: H } = world.params;
  const list = [...data.features].sort((a, b) => KIND[a.kind].order - KIND[b.kind].order || b.area - a.area);
  ctx.save();
  try {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const f of list) {
      pace?.();
      yield;
      const text = featureShown(world, data, f);
      // Thai letters stand smaller than Latin ones at the same size: the range is a little larger.
      const grow = hasThai(text) ? 1.18 : 1;
      const spec = KIND[f.kind];
      const lo = spec.min * grow;
      const hi = spec.max * grow;
      const want = f.size * spec.k * view.scale;
      // Too small to read at this zoom: it appears when zoomed in.
      if (want < lo * 0.6 * view.ui) continue;
      let px = Math.min(hi * view.ui, Math.max(lo * view.ui, want));
      const pts = toScreen(f.spine, view, px * 4);
      if (!pts) continue;
      const water = f.kind === 'ocean' || f.kind === 'sea' || f.kind === 'bay' || f.kind === 'lake';
      const font = (size: number) => fontFor(`${water ? 'italic 500' : '600'} ${size}px ${style.labels.font}`, text);
      const spacing = spacingFor(text, water ? 0.12 : 0.1);
      // Letter widths, measured once at 100 px and scaled.
      const unit = letterWidths(ctx, font(100), text);
      const chars = graphemes(text);
      const measure = (size: number) => unit.map((w) => (w * size) / 100);
      let widths = measure(px);
      let total = widths.reduce((a, b) => a + b, 0) + spacing * px * (chars.length - 1);
      const len = pts.len[pts.len.length - 1];
      // Fit the name in the region's length, shrinking it if need be.
      if (total > len * 1.1) {
        const scale = (len * 1.1) / total;
        if (px * scale < lo * view.ui * 0.85) continue;
        px *= scale;
        widths = measure(px);
        total = widths.reduce((a, b) => a + b, 0) + spacing * px * (chars.length - 1);
      }
      const line = soften(pts, px);
      // Try the middle of the baseline, then a little above or below it, then
      // further along it (a corner of the sea may hold the compass or title).
      let done: PlacedFeature | null = null;
      const slack = len - total;
      const tries: [number, number][] = [];
      for (const at of slack > px * 2 ? [0.5, 0.3, 0.7, 0.12, 0.88] : [0.5])
        for (const shift of [0, -1.1, 1.1, -2.2, 2.2, -3.6, 3.6]) tries.push([at, shift]);
      for (const [at, shift] of tries) {
        const glyphs = layout(line, widths, spacing * px, shift * px, Math.max(0, slack) * at - Math.max(0, -slack) / 2);
        if (!smooth(glyphs, widths)) continue;
        // Sea names stay on the water, land names mostly on land.
        const wet = glyphs.filter((g) => {
          const cx = Math.round((g.x - view.ox) / view.scale);
          const cy = Math.round((g.y - view.oy) / view.scale);
          return cx < 0 || cy < 0 || cx >= W || cy >= H || world.hydro.water[cy * W + cx] !== 0;
        }).length;
        // (A lake name may touch the shore with an end letter.)
        if (water ? wet < glyphs.length - (f.kind === 'lake' ? 1 : 0) : wet > glyphs.length * 0.25) continue;
        const boxes = glyphs.map((g) => ({ x0: g.x - px * 0.45, y0: g.y - px * 0.5, x1: g.x + px * 0.45, y1: g.y + px * 0.5 }));
        const inView = boxes.some((b) => b.x1 > 0 && b.y1 > 0 && b.x0 < view.width && b.y0 < view.height);
        if (!inView) continue;
        const outside = view.bounds && boxes.some((b) => b.x0 < view.bounds!.x0 || b.x1 > view.bounds!.x1 || b.y0 < view.bounds!.y0 || b.y1 > view.bounds!.y1);
        if (outside || boxes.some((b) => avoid.some((a) => overlaps(a, b)) || taken.some((a) => overlaps(a, b)))) continue;
        // Draw: halo, then the letters.
        ctx.font = font(px);
        ctx.strokeStyle = water ? style.labels.waterHalo : style.labels.halo;
        ctx.lineWidth = Math.max(1.5 * view.ui, px * 0.16);
        for (const pass of [0, 1]) {
          if (pass === 1) ctx.fillStyle = water ? style.labels.water : style.labels.land;
          glyphs.forEach((g, i) => {
            ctx.save();
            ctx.translate(g.x, g.y);
            ctx.rotate(g.angle);
            if (pass === 0) ctx.strokeText(chars[i], 0, 0);
            else ctx.fillText(chars[i], 0, 0);
            ctx.restore();
          });
        }
        taken.push(...boxes);
        done = { id: f.id, boxes };
        break;
      }
      if (done) placed.push(done);
    }
  } finally {
    ctx.restore();
  }
  return placed;
}

interface ScreenLine {
  x: number[];
  y: number[];
  /** Cumulative length at each point. */
  len: number[];
}

const widthCache = new Map<string, number[]>();

export function letterWidths(ctx: CanvasRenderingContext2D, font: string, text: string): number[] {
  const key = `${font}|${text}`;
  let w = widthCache.get(key);
  if (!w) {
    if (widthCache.size > 2000) widthCache.clear();
    ctx.font = font;
    w = graphemes(text).map((ch) => ctx.measureText(ch).width);
    widthCache.set(key, w);
  }
  return w;
}

/** The spine on screen, or null when it is too short or nowhere near the view (`margin` px). */
export function toScreen(spine: Float32Array, view: ScreenView, margin: number): ScreenLine | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < spine.length; i += 2) {
    const sx = spine[i] * view.scale + view.ox;
    const sy = spine[i + 1] * view.scale + view.oy;
    if (sx < x0) x0 = sx;
    if (sx > x1) x1 = sx;
    if (sy < y0) y0 = sy;
    if (sy > y1) y1 = sy;
  }
  if (x1 < -margin || y1 < -margin || x0 > view.width + margin || y0 > view.height + margin) return null;
  const x: number[] = [];
  const y: number[] = [];
  const len: number[] = [];
  for (let i = 0; i < spine.length; i += 2) {
    x.push(spine[i] * view.scale + view.ox);
    y.push(spine[i + 1] * view.scale + view.oy);
    const k = x.length - 1;
    len.push(k === 0 ? 0 : len[k - 1] + Math.hypot(x[k] - x[k - 1], y[k] - y[k - 1]));
  }
  if (x.length < 2 || len[len.length - 1] < 4) return null;
  return { x, y, len };
}

/** Position and angle of every letter, from `start` px along the line, `shift` px along its normal. */
export function layout(pts: ScreenLine, widths: number[], spacing: number, shift: number, start: number): { x: number; y: number; angle: number }[] {
  let s = start;
  const out: { x: number; y: number; angle: number }[] = [];
  for (const w of widths) {
    const at = s + w / 2;
    const p = pointAt(pts, at);
    // Direction from a little before to a little after (smoother than one segment).
    const a = pointAt(pts, at - w);
    const b = pointAt(pts, at + w);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    out.push({ x: p.x - Math.sin(angle) * shift, y: p.y + Math.cos(angle) * shift, angle });
    s += w + spacing;
  }
  return out;
}

/**
 * Resample the guide line every half letter and blur it over a few letters,
 * so the text bends smoothly instead of kinking at the corners of the coarse spine.
 */
export function soften(pts: ScreenLine, px: number): ScreenLine {
  const L = pts.len[pts.len.length - 1];
  const step = Math.max(1, px * 0.5);
  const n = Math.max(2, Math.min(400, Math.ceil(L / step) + 1));
  let x: number[] = [];
  let y: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = pointAt(pts, (L * i) / (n - 1));
    x.push(p.x);
    y.push(p.y);
  }
  const r = 3;
  for (let pass = 0; pass < 3; pass++) {
    const nx = x.slice();
    const ny = y.slice();
    for (let i = 1; i < n - 1; i++) {
      let sx = 0;
      let sy = 0;
      let c = 0;
      for (let k = -r; k <= r; k++) {
        // Mirror around the ends so they stay put.
        const j = i + k < 0 ? -(i + k) : i + k >= n ? 2 * (n - 1) - (i + k) : i + k;
        const jj = Math.max(0, Math.min(n - 1, j));
        sx += k === 0 || jj === i + k ? x[jj] : 2 * x[i] - x[jj];
        sy += k === 0 || jj === i + k ? y[jj] : 2 * y[i] - y[jj];
        c++;
      }
      nx[i] = sx / c;
      ny[i] = sy / c;
    }
    x = nx;
    y = ny;
  }
  const len = [0];
  for (let i = 1; i < n; i++) len.push(len[i - 1] + Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]));
  return { x, y, len };
}

/** The letters follow a gentle curve: no sharp turn between neighbours, none bunched up, no hairpin overall. */
function smooth(glyphs: { x: number; y: number; angle: number }[], widths: number[]): boolean {
  let turn = 0;
  for (let i = 1; i < glyphs.length; i++) {
    let d = glyphs[i].angle - glyphs[i - 1].angle;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    if (Math.abs(d) > 0.45) return false;
    turn += d;
    const gap = Math.hypot(glyphs[i].x - glyphs[i - 1].x, glyphs[i].y - glyphs[i - 1].y);
    if (gap < (widths[i] + widths[i - 1]) * 0.35) return false;
  }
  return Math.abs(turn) < 1.6;
}

function pointAt(pts: ScreenLine, s: number): { x: number; y: number } {
  const { x, y, len } = pts;
  const n = len.length;
  // Beyond the ends, continue straight along the end segments.
  let i = 1;
  if (s <= 0) i = 1;
  else if (s >= len[n - 1]) i = n - 1;
  else while (i < n - 1 && len[i] < s) i++;
  const seg = len[i] - len[i - 1] || 1;
  const t = (s - len[i - 1]) / seg;
  return { x: x[i - 1] + (x[i] - x[i - 1]) * t, y: y[i - 1] + (y[i] - y[i - 1]) * t };
}

export type { MapFeature };
