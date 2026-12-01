import { LAKE, LAND, OCEAN } from '../gen/hydrology';
import type { World } from '../gen/world';
import type { LandColoring, MapStyle } from './style';

/**
 * Per-cell "wetness" field whose 0-contour is every shoreline (ocean and lakes).
 * Negative = water. Shared by the raster terrain and the vector coastline so
 * both agree exactly.
 */
export function shorelineField(world: World): Float32Array {
  const { width: W, height: H } = world.params;
  const { heights, hydro } = world;
  const N = heights.length;
  // Lakes have flat surfaces, so their shores come from a blurred indicator
  // instead of heights; that keeps lake outlines round instead of stair-stepped.
  const lake = new Float32Array(N);
  for (let c = 0; c < N; c++) lake[c] = hydro.water[c] === LAKE ? 1 : 0;
  const lakeSoft = blur3(blur3(lake, W, H), W, H);
  const out = new Float32Array(N);
  for (let c = 0; c < N; c++) {
    const w = hydro.water[c];
    let v = w === OCEAN ? Math.min(heights[c], -0.004) : Math.max(heights[c], 0.006);
    if (lakeSoft[c] > 0) {
      const lv = (0.5 - lakeSoft[c]) * 0.06;
      v = w === LAKE ? Math.min(lv, -0.002) : Math.max(Math.min(v, lv), 0.001);
    }
    out[c] = v;
  }
  return blur3(out, W, H);
}

/** Blurred 0/1 lake indicator, used to colour lake water in the raster. */
export function lakeField(world: World): Float32Array {
  const { width: W, height: H } = world.params;
  const lake = new Float32Array(W * H);
  for (let c = 0; c < lake.length; c++) lake[c] = world.hydro.water[c] === LAKE ? 1 : 0;
  return blur3(blur3(lake, W, H), W, H);
}

/** 3×3 box blur with clamped edges. */
export function blur3(src: Float32Array, W: number, H: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = y * W + x;
      tmp[c] = (src[c - (x > 0 ? 1 : 0)] + src[c] + src[c + (x < W - 1 ? 1 : 0)]) / 3;
    }
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = y * W + x;
      out[c] = (tmp[c - (y > 0 ? W : 0)] + tmp[c] + tmp[c + (y < H - 1 ? W : 0)]) / 3;
    }
  }
  return out;
}

/**
 * Rasterise the terrain at `scale` pixels per cell: land colours are blended
 * bilinearly between neighbouring land cells (so biome edges are soft),
 * water is coloured by interpolated depth, and land gets NW-lit hillshading.
 */
export function renderTerrain(world: World, style: MapStyle, scale: number, mode: LandColoring = 'biome'): HTMLCanvasElement {
  const { width: W, height: H } = world.params;
  const { heights, hydro } = world;
  const N = W * H;
  const PW = Math.round(W * scale);
  const PH = Math.round(H * scale);

  const wet = shorelineField(world);
  const isLand = new Uint8Array(N);
  const lakeMask = lakeField(world);
  const col = new Float32Array(N * 3);
  for (let c = 0; c < N; c++) {
    isLand[c] = hydro.water[c] === LAND ? 1 : 0;
    if (isLand[c]) {
      const rgb = style.landColor(world, c, mode);
      col[c * 3] = rgb[0];
      col[c * 3 + 1] = rgb[1];
      col[c * 3 + 2] = rgb[2];
    }
  }

  // Soften categorical biome edges: blur each colour channel over land cells only.
  {
    const ch = new Float32Array(N);
    const wsum = blur3(Float32Array.from(isLand), W, H);
    for (let k = 0; k < 3; k++) {
      for (let c = 0; c < N; c++) ch[c] = col[c * 3 + k] * isLand[c];
      const bl = blur3(ch, W, H);
      for (let c = 0; c < N; c++) if (isLand[c] && wsum[c] > 0) col[c * 3 + k] = bl[c] / wsum[c];
    }
  }

  // Hillshade per cell (light from the north-west, slightly above).
  const shade = new Float32Array(N);
  const zScale = 38;
  const lx = -0.6, ly = -0.6, lz = 0.55;
  const ll = Math.hypot(lx, ly, lz);
  const flat = lz / ll;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = y * W + x;
      const hx0 = Math.max(0, heights[y * W + Math.max(0, x - 1)]);
      const hx1 = Math.max(0, heights[y * W + Math.min(W - 1, x + 1)]);
      const hy0 = Math.max(0, heights[Math.max(0, y - 1) * W + x]);
      const hy1 = Math.max(0, heights[Math.min(H - 1, y + 1) * W + x]);
      const dx = ((hx1 - hx0) / 2) * zScale;
      const dy = ((hy1 - hy0) / 2) * zScale;
      const nl = Math.hypot(dx, dy, 1);
      const d = (-dx * lx - dy * ly + lz) / (nl * ll);
      shade[c] = d - flat;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = PW;
  canvas.height = PH;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(PW, PH);
  const data = img.data;
  const lake = style.lakeColor;
  const hs = style.hillshade;

  for (let py = 0; py < PH; py++) {
    let gy = (py + 0.5) / scale - 0.5;
    if (gy < 0) gy = 0;
    if (gy > H - 1) gy = H - 1;
    const y0 = Math.floor(gy);
    const y1 = Math.min(y0 + 1, H - 1);
    const ty = gy - y0;
    for (let px = 0; px < PW; px++) {
      let gx = (px + 0.5) / scale - 0.5;
      if (gx < 0) gx = 0;
      if (gx > W - 1) gx = W - 1;
      const x0 = Math.floor(gx);
      const x1 = Math.min(x0 + 1, W - 1);
      const tx = gx - x0;
      const c00 = y0 * W + x0, c10 = y0 * W + x1, c01 = y1 * W + x0, c11 = y1 * W + x1;
      const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
      const wv = wet[c00] * w00 + wet[c10] * w10 + wet[c01] * w01 + wet[c11] * w11;
      let r: number, g: number, b: number;
      if (wv < 0) {
        const lk = lakeMask[c00] * w00 + lakeMask[c10] * w10 + lakeMask[c01] * w01 + lakeMask[c11] * w11;
        if (lk > 0.3) {
          [r, g, b] = lake;
        } else {
          const h = heights[c00] * w00 + heights[c10] * w10 + heights[c01] * w01 + heights[c11] * w11;
          [r, g, b] = style.waterColor(Math.min(1, Math.max(0, -h)));
        }
      } else {
        const a00 = isLand[c00] * w00, a10 = isLand[c10] * w10, a01 = isLand[c01] * w01, a11 = isLand[c11] * w11;
        const sum = a00 + a10 + a01 + a11;
        if (sum > 1e-6) {
          r = (col[c00 * 3] * a00 + col[c10 * 3] * a10 + col[c01 * 3] * a01 + col[c11 * 3] * a11) / sum;
          g = (col[c00 * 3 + 1] * a00 + col[c10 * 3 + 1] * a10 + col[c01 * 3 + 1] * a01 + col[c11 * 3 + 1] * a11) / sum;
          b = (col[c00 * 3 + 2] * a00 + col[c10 * 3 + 2] * a10 + col[c01 * 3 + 2] * a01 + col[c11 * 3 + 2] * a11) / sum;
        } else {
          [r, g, b] = style.landColor(world, c00, mode);
        }
        if (hs > 0) {
          const s = shade[c00] * w00 + shade[c10] * w10 + shade[c01] * w01 + shade[c11] * w11;
          // Highlights are capped so sunlit slopes don't wash out to white.
          const f = 1 + Math.min(s * hs, 0.14);
          r *= f;
          g *= f;
          b *= f;
        }
      }
      const o = (py * PW + px) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** Pick a cache resolution that stays sharp without becoming huge. */
export function terrainScaleFor(W: number): number {
  return Math.max(2, Math.min(6, Math.round(2400 / W)));
}
