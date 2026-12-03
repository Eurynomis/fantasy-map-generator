import { armsKey, counterchanged, PAINT, type Arms, type Charge, type ShieldShape, type Tincture } from '../gen/heraldry';

/**
 * Drawing coats of arms. A shield is drawn in a 100 × 120 box; charges in a
 * 100 × 100 box centred on the shield's heart. Plain Canvas 2D paths, so the
 * same code draws the inspector's big shield, the Realms list's swatch and the
 * small shields beside realm names on the map (and in exported pictures).
 */

export const ARMS_ASPECT = 100 / 120;

export function tinctureColor(t: Tincture, muted = false): string {
  return PAINT[muted ? 'muted' : 'vivid'][t];
}

const paths = new Map<string, Path2D>();
const P = (d: string): Path2D => {
  let p = paths.get(d);
  if (!p) paths.set(d, (p = new Path2D(d)));
  return p;
};

const SHIELDS: Record<ShieldShape, string> = {
  heater: 'M6 6H94V56C94 88 74 106 50 116C26 106 6 88 6 56Z',
  round: 'M50 12A48 48 0 1 1 49.99 12Z',
  kite: 'M50 4C78 4 94 20 94 44C94 74 70 100 50 117C30 100 6 74 6 44C6 20 22 4 50 4Z',
  banner: 'M8 6H92V113L50 97L8 113Z',
  pavise: 'M8 6H92V98L50 116L8 98Z',
};

/** Shield outline as a Path2D (100 × 120 box). */
export function shieldPath(shape: ShieldShape): Path2D {
  return P(SHIELDS[shape]);
}

function polygonStar(points: number, outer: number, inner: number, cx = 50, cy = 50, rot = -Math.PI / 2): string {
  let d = '';
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = rot + (i * Math.PI) / points;
    d += `${i ? 'L' : 'M'}${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
  }
  return `${d}Z`;
}

function sunPath(): string {
  let d = 'M50 32A18 18 0 1 1 49.99 32Z';
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    const b = a + Math.PI / 12;
    const c = a - Math.PI / 12;
    d += `M${(50 + 24 * Math.cos(c)).toFixed(2)} ${(50 + 24 * Math.sin(c)).toFixed(2)}L${(50 + 40 * Math.cos(a)).toFixed(2)} ${(50 + 40 * Math.sin(a)).toFixed(2)}L${(50 + 24 * Math.cos(b)).toFixed(2)} ${(50 + 24 * Math.sin(b)).toFixed(2)}Z`;
  }
  return d;
}

/** Charges with a hole cut out (a door, a key's ring, a leaf's vein, snow on a peak): filled even-odd. */
const HOLED = new Set<Charge>(['tower', 'key', 'leaf', 'mountain']);

/** Charges in a 100 × 100 box. */
const CHARGE_PATHS: Record<Exclude<Charge, 'none'>, string> = {
  star: polygonStar(5, 40, 16),
  mullet6: polygonStar(6, 38, 19),
  crescent: 'M68 14A36 36 0 1 0 68 86A44 44 0 0 1 68 14Z',
  sun: sunPath(),
  tower: 'M30 90V42H25V22H34V30H42V22H58V30H66V22H75V42H70V90ZM44 90V74A6 6 0 0 1 56 74V90ZM46 50H54V60H46Z',
  crown: 'M18 72L22 32L36 52L50 22L64 52L78 32L82 72ZM18 76H82V88H18Z',
  sword: 'M47 14L50 6L53 14V64H47ZM32 64H68V71H32ZM46.5 71H53.5V84H46.5ZM50 84A6 6 0 1 1 49.99 84Z',
  axe: 'M46 8H53V94H46ZM53 16C76 12 88 30 84 52C74 44 62 44 53 50Z',
  hammer: 'M46 36H54V94H46ZM24 14H76V36H24Z',
  tree: 'M45 60H55V90H45ZM50 14A24 24 0 1 1 49.99 14ZM32 40A16 16 0 1 1 31.99 40ZM68 40A16 16 0 1 1 67.99 40Z',
  leaf: 'M50 8C80 30 80 70 50 94C20 70 20 30 50 8ZM48.5 24H51.5V84H48.5Z',
  mountain: 'M8 84L38 30L51 50L63 28L92 84ZM31 43L38 30L45 43L41 41L38 45L35 41Z',
  key: 'M50 10A15 15 0 1 1 49.99 10ZM50 18A7 7 0 1 0 50.01 18ZM46 40H54V88H46ZM54 70H66V77H54ZM54 81H63V88H54Z',
  ship: 'M14 62H86L74 82H26ZM48 16H52V62H48ZM53 20L78 56H53ZM47 26L28 56H47Z',
  cross: 'M42 12H58V42H88V58H58V90H42V58H12V42H42Z',
};

/** Draw one division of the field in the second tincture, inside a 100 × 120 shield already clipped. */
function drawDivision(ctx: CanvasRenderingContext2D, a: Arms, c2: string): void {
  ctx.fillStyle = c2;
  ctx.strokeStyle = c2;
  switch (a.division) {
    case 'pale':
      ctx.fillRect(50, 0, 50, 120);
      break;
    case 'fess':
      ctx.fillRect(0, 56, 100, 64);
      break;
    case 'bend':
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(100, 0);
      ctx.lineTo(100, 120);
      ctx.closePath();
      ctx.fill();
      break;
    case 'quarterly':
      ctx.fillRect(50, 0, 50, 56);
      ctx.fillRect(0, 56, 50, 64);
      break;
    case 'chevron':
      ctx.beginPath();
      ctx.moveTo(-5, 92);
      ctx.lineTo(50, 40);
      ctx.lineTo(105, 92);
      ctx.lineTo(105, 112);
      ctx.lineTo(50, 60);
      ctx.lineTo(-5, 112);
      ctx.closePath();
      ctx.fill();
      break;
    case 'saltire':
      ctx.lineWidth = 16;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(100, 120);
      ctx.moveTo(100, 0);
      ctx.lineTo(0, 120);
      ctx.stroke();
      break;
    case 'cross':
      ctx.fillRect(42, 0, 16, 120);
      ctx.fillRect(0, 46, 100, 16);
      break;
    case 'chief':
      ctx.fillRect(0, 0, 100, 34);
      break;
    case 'bordure':
      ctx.lineWidth = 20;
      ctx.stroke(shieldPath(a.shape));
      break;
    default:
      break;
  }
}

/** Where the charges sit (100 × 120 box): one at the heart, or two over one. */
function chargeSpots(a: Arms): { x: number; y: number; s: number }[] {
  // The heart of the shield sits lower on a chief and a little higher on a pointed shield.
  const cy = a.division === 'chief' ? 70 : a.shape === 'round' ? 60 : 54;
  const big = a.shape === 'banner' ? 0.62 : a.division === 'bordure' ? 0.5 : 0.58;
  if (a.count === 3) {
    return [
      { x: 30, y: cy - 16, s: 0.3 },
      { x: 70, y: cy - 16, s: 0.3 },
      { x: 50, y: cy + 20, s: 0.3 },
    ];
  }
  return [{ x: 50, y: cy, s: big }];
}

/**
 * Draw the arms with the shield's top-left at (x, y), `h` pixels tall.
 * `muted` paints in the softer inks of the Vintage style.
 */
export function drawArms(ctx: CanvasRenderingContext2D, a: Arms, x: number, y: number, h: number, muted = false): void {
  const k = h / 120;
  const shield = shieldPath(a.shape);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.save();
  ctx.clip(shield);
  ctx.fillStyle = tinctureColor(a.field[0], muted);
  ctx.fillRect(0, 0, 100, 120);
  if (a.division !== 'plain') drawDivision(ctx, a, tinctureColor(a.field[1], muted));
  if (a.charge !== 'none') {
    const base = ctx.getTransform();
    const p = P(CHARGE_PATHS[a.charge]);
    for (const spot of chargeSpots(a)) {
      ctx.save();
      ctx.translate(spot.x - 50 * spot.s, spot.y - 50 * spot.s);
      ctx.scale(spot.s, spot.s);
      // A thin dark edge keeps a charge readable on any field.
      ctx.lineWidth = 3 / spot.s;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(30, 24, 18, 0.55)';
      ctx.stroke(p);
      const rule = HOLED.has(a.charge) ? 'evenodd' : 'nonzero';
      if (counterchanged(a)) {
        // The part over the first colour takes the second, and the other way round.
        ctx.fillStyle = tinctureColor(a.field[1], muted);
        ctx.fill(p, rule);
        ctx.save();
        const m = ctx.getTransform();
        ctx.clip(p, rule);
        ctx.setTransform(base);
        drawDivision(ctx, a, tinctureColor(a.field[0], muted));
        ctx.setTransform(m);
        ctx.restore();
        ctx.lineWidth = 3 / spot.s;
        ctx.strokeStyle = 'rgba(30, 24, 18, 0.55)';
        ctx.stroke(p);
      } else {
        ctx.fillStyle = tinctureColor(a.chargeTincture, muted);
        ctx.fill(p, rule);
      }
      ctx.restore();
    }
  }
  // A soft light from the upper left: the shield reads as an object, not a flag.
  const g = ctx.createLinearGradient(0, 0, 100, 120);
  g.addColorStop(0, 'rgba(255,255,255,0.22)');
  g.addColorStop(0.5, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 100, 120);
  ctx.restore();
  ctx.lineWidth = Math.max(3, 1.4 / k);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#2a1f14';
  ctx.stroke(shield);
  ctx.restore();
}

const bitmaps = new Map<string, HTMLCanvasElement>();

/**
 * The arms as a small bitmap `h` CSS px tall (times `dpr`), cached: the map's
 * realm names draw these every full frame, a drawImage each.
 */
export function armsBitmap(a: Arms, h: number, muted: boolean, dpr = 1): HTMLCanvasElement {
  const ph = Math.max(8, Math.round((h * dpr) / 2) * 2);
  const key = `${armsKey(a)}|${ph}|${muted ? 1 : 0}`;
  let c = bitmaps.get(key);
  if (c) {
    // Most recently used last.
    bitmaps.delete(key);
    bitmaps.set(key, c);
    return c;
  }
  c = document.createElement('canvas');
  c.height = ph + 4;
  c.width = Math.ceil(ph * ARMS_ASPECT) + 4;
  drawArms(c.getContext('2d')!, a, 2, 2, ph, muted);
  bitmaps.set(key, c);
  if (bitmaps.size > 160) bitmaps.delete(bitmaps.keys().next().value!);
  return c;
}

/** A data URL of the arms (for <img> in the panel). */
export function armsDataUrl(a: Arms, h: number, muted: boolean): string {
  return armsBitmap(a, h, muted, 2).toDataURL('image/png');
}

/** The arms on a new canvas element `h` CSS px tall, sharp on high-density screens. */
export function armsCanvas(a: Arms, h: number, muted: boolean): HTMLCanvasElement {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const c = document.createElement('canvas');
  c.className = 'arms';
  const w = Math.ceil(h * ARMS_ASPECT) + 4;
  c.width = Math.round(w * dpr);
  c.height = Math.round((h + 4) * dpr);
  c.style.width = `${w}px`;
  c.style.height = `${h + 4}px`;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.scale(dpr, dpr);
    drawArms(ctx, a, 2, 2, h, muted);
  }
  return c;
}
