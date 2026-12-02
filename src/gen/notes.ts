import { KM_PER_CELL } from './params';

/**
 * The worldbuilder's own marks on the map: pins with a note, free curved area
 * names, a hex or square grid, and whether the legend is shown. This is source
 * data like the heights or the towns: it goes in the undo history and the
 * project file, and is drawn into exported pictures.
 */

export const PIN_KINDS = ['ruins', 'cave', 'tower', 'battlefield', 'temple'] as const;
export type PinKind = (typeof PIN_KINDS)[number];

export const PIN_TITLES: Record<PinKind, string> = {
  ruins: 'Ruins',
  cave: 'Cave',
  tower: 'Tower',
  battlefield: 'Battlefield',
  temple: 'Temple',
};

export interface Pin {
  id: number;
  kind: PinKind;
  /** Position in cells. */
  x: number;
  y: number;
  name: string;
  note: string;
}

/** A name written along a curve the user drew (a plain, a march, a sea route…). */
export interface AreaText {
  id: number;
  text: string;
  /** The curve, in cells. */
  pts: [number, number][];
  /** Letter height in cells. */
  size: number;
}

export type GridType = 'none' | 'square' | 'hex';

export interface Notes {
  pins: Pin[];
  texts: AreaText[];
  grid: { type: GridType; km: number };
  legend: boolean;
}

export const GRID_KM = { min: 10, max: 1000 } as const;

export function emptyNotes(): Notes {
  return { pins: [], texts: [], grid: { type: 'none', km: 100 }, legend: false };
}

/** The notes of a world, created on first use (older worlds have none). */
export function notesOf(world: { notes?: Notes }): Notes {
  return (world.notes ??= emptyNotes());
}

const nextId = (list: { id: number }[]) => list.reduce((m, p) => Math.max(m, p.id), -1) + 1;

export function addPin(notes: Notes, kind: PinKind, x: number, y: number): Pin {
  const p: Pin = { id: nextId(notes.pins), kind, x, y, name: PIN_TITLES[kind], note: '' };
  notes.pins.push(p);
  return p;
}

export function findPin(notes: Notes | undefined, id: number): Pin | undefined {
  return notes?.pins.find((p) => p.id === id);
}

export function deletePin(notes: Notes, id: number): void {
  notes.pins = notes.pins.filter((p) => p.id !== id);
}

/** Simplify a freehand stroke to points at least `gap` cells apart. */
export function simplifyCurve(pts: [number, number][], gap = 1.5): [number, number][] {
  const out: [number, number][] = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) >= gap) out.push([Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]);
  }
  const last = pts[pts.length - 1];
  if (last && out.length && out[out.length - 1] !== last && Math.hypot(last[0] - out[out.length - 1][0], last[1] - out[out.length - 1][1]) > 0.3) out.push(last);
  return out;
}

export function addText(notes: Notes, pts: [number, number][], text = 'Region name'): AreaText | null {
  const curve = simplifyCurve(pts);
  if (curve.length < 2 || curveLength(curve) < 6) return null;
  // Letters a fifth of the curve's length tall at most, so a short stroke gives a small name.
  const size = Math.max(3, Math.min(14, curveLength(curve) / (text.length * 1.1)));
  const t: AreaText = { id: nextId(notes.texts), text, pts: curve, size: Math.round(size * 10) / 10 };
  notes.texts.push(t);
  return t;
}

export function findText(notes: Notes | undefined, id: number): AreaText | undefined {
  return notes?.texts.find((t) => t.id === id);
}

export function deleteText(notes: Notes, id: number): void {
  notes.texts = notes.texts.filter((t) => t.id !== id);
}

export function curveLength(pts: [number, number][]): number {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L;
}

// ------------------------------------------------------------------ measuring

/** Travel speeds, km per day. */
export const TRAVEL = [
  { mode: 'foot', label: 'On foot', kmPerDay: 30 },
  { mode: 'horse', label: 'On horse', kmPerDay: 60 },
  { mode: 'ship', label: 'By ship', kmPerDay: 150 },
] as const;

/** Length of a path of map points in km. */
export function pathKm(pts: [number, number][]): number {
  return curveLength(pts) * KM_PER_CELL;
}

/** "3 days", "5 hours", "1 day 6 hours" for a distance at a speed in km per day (travelling 10 hours a day). */
export function travelTime(km: number, kmPerDay: number): string {
  const days = km / kmPerDay;
  if (days < 1) {
    const hours = Math.max(1, Math.round(days * 10));
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }
  const whole = Math.floor(days);
  const hours = Math.round((days - whole) * 10);
  // Ten hours is a whole travelling day.
  if (whole >= 10 || hours === 0 || hours === 10) {
    const d = Math.round(days);
    return `${d} day${d === 1 ? '' : 's'}`;
  }
  return `${whole} day${whole === 1 ? '' : 's'} ${hours} hour${hours === 1 ? '' : 's'}`;
}

export function formatKm(km: number): string {
  return km >= 100 ? `${Math.round(km).toLocaleString('en')} km` : `${km.toFixed(km < 10 ? 1 : 0)} km`;
}

// ------------------------------------------------------------------ grid

/**
 * Grid lines over the rectangle [x0,x1]×[y0,y1] (cells) as segments
 * [ax, ay, bx, by, …]. Squares are `km` across; hexes (pointy-top) are `km`
 * across their flats, as on a wargame map.
 */
export function gridSegments(type: GridType, km: number, x0: number, y0: number, x1: number, y1: number): Float32Array {
  const s = km / KM_PER_CELL;
  const out: number[] = [];
  if (type === 'square') {
    for (let x = Math.ceil(x0 / s) * s; x <= x1; x += s) out.push(x, y0, x, y1);
    for (let y = Math.ceil(y0 / s) * s; y <= y1; y += s) out.push(x0, y, x1, y);
  } else if (type === 'hex') {
    const w = s; // across the flats
    const r = w / Math.sqrt(3); // centre to corner
    const rowH = r * 1.5;
    const corner = (cx: number, cy: number, i: number): [number, number] => {
      const a = (Math.PI / 180) * (60 * i - 90);
      return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    };
    const r0 = Math.floor(y0 / rowH) - 1;
    const r1 = Math.ceil(y1 / rowH) + 1;
    for (let row = r0; row <= r1; row++) {
      const cy = row * rowH;
      const off = row & 1 ? w / 2 : 0;
      const c0 = Math.floor((x0 - off) / w) - 1;
      const c1 = Math.ceil((x1 - off) / w) + 1;
      for (let col = c0; col <= c1; col++) {
        const cx = col * w + off;
        // Three edges per hex (upper-right, right, lower-right): together they draw every edge once.
        for (const i of [0, 1, 2]) {
          const [ax, ay] = corner(cx, cy, i);
          const [bx, by] = corner(cx, cy, i + 1);
          out.push(ax, ay, bx, by);
        }
      }
    }
  }
  return Float32Array.from(out);
}
