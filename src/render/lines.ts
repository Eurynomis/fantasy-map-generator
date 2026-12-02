/**
 * Line widths in world units (cells) that follow the map as it zooms but stay
 * within a band of on-screen thickness: never thinner than `minPx` (lines don't
 * vanish when zoomed out) nor thicker than `maxPx` (no black bands up close).
 * `pxPerUnit` is device pixels per cell; min/max are in device pixels.
 */
export function clampedWidth(worldWidth: number, pxPerUnit: number, minPx: number, maxPx: number): number {
  const px = Math.min(maxPx, Math.max(minPx, worldWidth * pxPerUnit));
  return px / pxPerUnit;
}

/** On-screen bands (CSS px) for the coastline and its ripple lines. */
export const COAST_PX = { min: 1.6, max: 3.4 } as const;
export const RIPPLE_PX = { min: 0.7, max: 1.5 } as const;
