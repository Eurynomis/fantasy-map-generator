import { LAKE, LAND } from '../gen/hydrology';
import type { World } from '../gen/world';
import type { MapStyle } from './style';

export interface PreviewImage {
  w: number;
  h: number;
  /** RGBA bytes, row by row. */
  rgba: Uint8ClampedArray;
}

/**
 * A small picture of a world for the "Show 4 options" row: ground colour of the current look,
 * a light hillshade, lakes and the bigger rivers. Pure and cheap (one pass over the thumbnail's
 * pixels, never the whole grid), so it runs in the worker beside the re-roll itself.
 * Only the ground fields of `world` are read (heights, biome, hydro, climate).
 */
export function previewImage(world: World, style: MapStyle, width = 168): PreviewImage {
  const { width: W, height: H } = world.params;
  const w = Math.max(8, Math.min(width, W));
  const h = Math.max(8, Math.round((w * H) / W));
  const rgba = new Uint8ClampedArray(w * h * 4);
  const step = W / w;
  const cellOf = (px: number, py: number) => Math.min(H - 1, Math.floor((py + 0.5) * step)) * W + Math.min(W - 1, Math.floor((px + 0.5) * step));
  const T = world.hydro.riverThreshold * 3;
  const river = [...hex(style.river.color)];
  const k = Math.max(1, Math.round(step));
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const c = cellOf(px, py);
      let r: number, g: number, b: number;
      const ht = world.heights[c];
      if (world.hydro.water[c] === LAND) {
        [r, g, b] = style.landColor(world, c, 'biome');
        // Light from the north-west: the slope towards the south-east is dark.
        const x = c % W;
        const y = (c - x) / W;
        const a = world.heights[Math.min(H - 1, y + k) * W + Math.min(W - 1, x + k)];
        const z = world.heights[Math.max(0, y - k) * W + Math.max(0, x - k)];
        const shade = 1 + Math.max(-0.28, Math.min(0.2, (z - a) * 5));
        r *= shade;
        g *= shade;
        b *= shade;
        if (world.hydro.flux[c] >= T) {
          r = r * 0.35 + river[0] * 0.65;
          g = g * 0.35 + river[1] * 0.65;
          b = b * 0.35 + river[2] * 0.65;
        }
      } else if (world.hydro.water[c] === LAKE) {
        [r, g, b] = style.lakeColor;
      } else {
        [r, g, b] = style.waterColor(Math.min(1, Math.max(0, -ht)));
      }
      const o = (py * w + px) * 4;
      rgba[o] = r;
      rgba[o + 1] = g;
      rgba[o + 2] = b;
      rgba[o + 3] = 255;
    }
  }
  return { w, h, rgba };
}

function hex(s: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(s.trim());
  if (!m) return [60, 110, 150];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
