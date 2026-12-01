import type { Settlement } from '../gen/political';
import type { World } from '../gen/world';
import type { KingdomShape } from './political';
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

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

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

/**
 * Settlement icons and names in screen space with greedy collision avoidance:
 * capitals first, then towns, then villages; each label tries right, left,
 * above and below its icon and is skipped if nothing fits. Villages only show
 * once zoomed in.
 */
export function drawSettlements(
  ctx: CanvasRenderingContext2D,
  world: World,
  style: MapStyle,
  view: ScreenView,
  opts: { icons: boolean; labels: boolean; avoid: Box[]; highlight?: number },
): PlacedSettlement[] {
  const placed: PlacedSettlement[] = [];
  const boxes: Box[] = [...opts.avoid];
  const list = [...world.political.settlements].sort(
    (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.population - a.population,
  );
  const u = view.ui;
  const showVillages = view.zoomRatio >= 1.7;
  const showTowns = view.zoomRatio >= 0.75;

  ctx.save();
  ctx.lineJoin = 'round';
  for (const s of list) {
    if (s.kind === 'village' && !showVillages) continue;
    if (s.kind === 'town' && !showTowns) continue;
    const sx = s.x * view.scale + view.ox;
    const sy = s.y * view.scale + view.oy;
    if (sx < -100 || sy < -40 || sx > view.width + 100 || sy > view.height + 40) continue;
    const r = (s.kind === 'capital' ? 5 : s.kind === 'town' ? 3.4 : 2.2) * u;
    const iconBox = { x0: sx - r, y0: sy - r, x1: sx + r, y1: sy + r };
    const ps: PlacedSettlement = { id: s.id, sx, sy, r };
    if (opts.icons) {
      drawIcon(ctx, s, sx, sy, r, style, s.id === opts.highlight);
      boxes.push(iconBox);
    }
    if (opts.labels) {
      const size = (s.kind === 'capital' ? 15 : s.kind === 'town' ? 12.5 : 10.5) * u;
      const weight = s.kind === 'capital' ? '700' : s.kind === 'town' ? '600' : '400';
      ctx.font = `${s.kind === 'village' ? 'italic ' : ''}${weight} ${size}px ${style.labels.font}`;
      const tw = ctx.measureText(s.name).width;
      const gap = r + 3 * u;
      const candidates: [number, number, CanvasTextAlign][] = [
        [sx + gap, sy, 'left'],
        [sx - gap, sy, 'right'],
        [sx, sy - gap - size * 0.55, 'center'],
        [sx, sy + gap + size * 0.55, 'center'],
      ];
      for (const [lx, ly, align] of candidates) {
        const x0 = align === 'left' ? lx : align === 'right' ? lx - tw : lx - tw / 2;
        const box = { x0: x0 - 2 * u, y0: ly - size * 0.6, x1: x0 + tw + 2 * u, y1: ly + size * 0.6 };
        if (view.bounds && (box.x0 < view.bounds.x0 || box.x1 > view.bounds.x1 || box.y0 < view.bounds.y0 || box.y1 > view.bounds.y1)) continue;
        if (boxes.some((b) => overlaps(b, box))) continue;
        ctx.textAlign = align;
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = style.labels.halo;
        ctx.lineWidth = 3 * u;
        ctx.strokeText(s.name, lx, ly);
        ctx.fillStyle = style.labels.color;
        ctx.fillText(s.name, lx, ly);
        boxes.push(box);
        ps.label = box;
        break;
      }
    }
    placed.push(ps);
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
