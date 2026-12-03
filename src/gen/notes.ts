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
  /** The user's moves and deletions of generated decorations (windmills, ships…). Absent in older files. */
  decor?: DecorEdit[];
}

export const DECOR_KINDS = ['windmill', 'church', 'tower', 'ruin', 'ship', 'serpent'] as const;
export type DecorKind = (typeof DECOR_KINDS)[number];
export const DECOR_NAMES: Record<DecorKind, string> = { windmill: 'Windmill', church: 'Church', tower: 'Tower', ruin: 'Ruins', ship: 'Ship', serpent: 'Sea serpent' };
export const MAX_DECOR_EDITS = 2000;

/**
 * One generated decoration the user moved or deleted. The decoration is named by its kind and
 * where the generator put it (`ox`, `oy`); `x`, `y` are where it stands now, absent when it is deleted.
 * An edit whose decoration is no longer generated (the terrain under it changed) simply matches nothing.
 */
export interface DecorEdit {
  kind: DecorKind;
  ox: number;
  oy: number;
  x?: number;
  y?: number;
  /** What it looked like (picture variant; width in cells and facing for ships), so a moved one is still drawn if the generator stops making it. */
  v?: number;
  s?: number;
  f?: boolean;
}

/** How a moved decoration looks, kept with the edit. */
export interface DecorLook {
  variant: number;
  size?: number;
  flip?: boolean;
}

const DECOR_TOL = 0.35;
const sameDecor = (e: DecorEdit, kind: string, x: number, y: number) => e.kind === kind && Math.abs(e.ox - x) <= DECOR_TOL && Math.abs(e.oy - y) <= DECOR_TOL;

/** A generated decoration with where it stands now; `ox`, `oy` are where it was generated. */
export type PlacedDecor<T> = T & { ox: number; oy: number };

/**
 * The generated decorations after the user's edits: deleted ones dropped, moved ones moved. Of the
 * `kinds` given, a moved one the generator no longer makes (adding a town reshuffles the landmarks) is
 * still drawn where the user put it, from the look kept with the edit, so a move is never lost.
 */
export function applyDecor<T extends { kind: string; x: number; y: number }>(items: T[], edits: DecorEdit[] | undefined, kinds: readonly string[] = []): PlacedDecor<T>[] {
  const out: PlacedDecor<T>[] = [];
  const used = new Set<DecorEdit>();
  for (const it of items) {
    const e = edits?.find((q) => sameDecor(q, it.kind, it.x, it.y));
    if (e) used.add(e);
    if (e && e.x === undefined) continue;
    out.push({ ...it, ox: it.x, oy: it.y, ...(e && e.x !== undefined && e.y !== undefined ? { x: e.x, y: e.y } : {}) });
  }
  for (const e of edits ?? []) {
    if (used.has(e) || e.x === undefined || e.y === undefined || !kinds.includes(e.kind)) continue;
    out.push({ kind: e.kind, x: e.x, y: e.y, variant: e.v ?? 0, size: e.s ?? 6, flip: e.f ?? false, ox: e.ox, oy: e.oy } as unknown as PlacedDecor<T>);
  }
  return out;
}

/**
 * Record that the decoration generated at (`ox`, `oy`) now stands at `to`, or is deleted (`to` null).
 * Putting it back where it was generated drops the edit. The list is replaced, never changed in place.
 */
export function setDecor(notes: Notes, kind: DecorKind, ox: number, oy: number, to: [number, number] | null, look?: DecorLook): void {
  const rest = (notes.decor ?? []).filter((e) => !sameDecor(e, kind, ox, oy));
  const r = (v: number) => Math.round(v * 10) / 10;
  const back = to && Math.hypot(to[0] - ox, to[1] - oy) < 0.15;
  if (!back)
    rest.push(
      to
        ? { kind, ox: r(ox), oy: r(oy), x: r(to[0]), y: r(to[1]), ...(look ? { v: look.variant, ...(look.size !== undefined ? { s: look.size } : {}), ...(look.flip !== undefined ? { f: look.flip } : {}) } : {}) }
        : { kind, ox: r(ox), oy: r(oy) },
    );
  notes.decor = rest.slice(-MAX_DECOR_EDITS);
}

export const GRID_KM = { min: 10, max: 1000 } as const;

export function emptyNotes(): Notes {
  return { pins: [], texts: [], grid: { type: 'none', km: 100 }, legend: false, decor: [] };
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

/** Cumulative arc length at each point of a curve. */
function arcLengths(pts: [number, number][]): number[] {
  const out = [0];
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return out;
}

/** How many grips a curve of this length gets: one every ~12 cells, 3 to 8, both ends included. */
export function gripCount(pts: [number, number][]): number {
  return Math.max(3, Math.min(8, Math.round(curveLength(pts) / 12) + 1));
}

/** Where on the curve a point at arc length `s` lies. */
function pointAt(pts: [number, number][], cum: number[], s: number): [number, number] {
  const L = cum[cum.length - 1];
  const t = Math.max(0, Math.min(L, s));
  let i = 1;
  while (i < pts.length - 1 && cum[i] < t) i++;
  const seg = cum[i] - cum[i - 1] || 1;
  const k = (t - cum[i - 1]) / seg;
  return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k];
}

/** Grips to drag when reshaping an area name: evenly spaced along the curve, both ends included. */
export function textGrips(pts: [number, number][]): [number, number][] {
  const n = gripCount(pts);
  const cum = arcLengths(pts);
  const L = cum[cum.length - 1];
  return Array.from({ length: n }, (_, i) => pointAt(pts, cum, (L * i) / (n - 1)));
}

/**
 * The curve after dragging grip `grip` (of `textGrips(pts)`) to `to`. Points near the grip follow it,
 * fading out smoothly towards the neighbouring grips, so the rest of the curve (and the user's own
 * wiggles) stay as drawn and the far end stays put. Always computed from the curve as it was when the
 * drag began, so a long drag does not drift. The result is kept inside the map.
 */
export function reshapeText(pts: [number, number][], grip: number, to: [number, number], W: number, H: number): [number, number][] {
  const n = gripCount(pts);
  const cum = arcLengths(pts);
  const L = cum[cum.length - 1];
  const g = Math.max(0, Math.min(n - 1, grip));
  const at = (L * g) / (n - 1);
  const reach = L / (n - 1);
  const from = pointAt(pts, cum, at);
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const moved = pts.map(([x, y], i) => {
    const d = Math.abs(cum[i] - at) / reach;
    // Ends only move when they are the grip itself; smoothstep falloff to the next grips.
    const w = d >= 1 ? 0 : 1 - d * d * (3 - 2 * d);
    return [x + dx * w, y + dy * w] as [number, number];
  });
  const clamp = (v: number, hi: number) => Math.max(0, Math.min(hi - 1, Math.round(v * 10) / 10));
  const out = moved.map(([x, y]) => [clamp(x, W), clamp(y, H)] as [number, number]);
  return out;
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
