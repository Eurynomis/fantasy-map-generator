/**
 * Regular grid helpers. Cells are stored row-major in typed arrays; a cell's
 * world position is its (x, y) integer coordinate (cell centre).
 */

/** 8-neighbourhood offsets: E, W, S, N, SE, SW, NE, NW. */
export const DX8 = [1, -1, 0, 0, 1, -1, 1, -1] as const;
export const DY8 = [0, 0, 1, -1, 1, 1, -1, -1] as const;
export const DIST8 = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2] as const;

/** 4-neighbourhood offsets. */
export const DX4 = [1, -1, 0, 0] as const;
export const DY4 = [0, 0, 1, -1] as const;

export interface GridSize {
  width: number;
  height: number;
}

export function inBounds(g: GridSize, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < g.width && y < g.height;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Bilinear sample of a cell field at fractional coordinates (cell centres at integers). */
export function sampleBilinear(field: ArrayLike<number>, w: number, h: number, x: number, y: number): number {
  x = clamp(x, 0, w - 1);
  y = clamp(y, 0, h - 1);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, w - 1);
  const y1 = Math.min(y0 + 1, h - 1);
  const tx = x - x0;
  const ty = y - y0;
  const a = field[y0 * w + x0];
  const b = field[y0 * w + x1];
  const c = field[y1 * w + x0];
  const d = field[y1 * w + x1];
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}
