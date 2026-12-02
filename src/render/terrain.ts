import { LAKE, LAND, OCEAN } from '../gen/hydrology';
import type { World } from '../gen/world';
import { createRng } from '../core/random';
import { makeNoise } from '../gen/noise';
import type { LandColoring, MapStyle } from './style';

/**
 * Signed distance-like field whose zero contour is the drawn shoreline
 * (ocean and lakes): positive on land, negative in water, softly blurred.
 */
export function shorelineField(world: World): Float32Array {
  const { width: W, height: H } = world.params;
  return windowFields(world, null, 'biome', 0, 0, W - 1, H - 1).wet;
}

/** Blurred 0/1 lake indicator, used to colour lake water in the raster. */
export function lakeField(world: World): Float32Array {
  const { width: W, height: H } = world.params;
  return windowFields(world, null, 'biome', 0, 0, W - 1, H - 1).lakeMask;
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

/** Per-cell inputs for the terrain raster; cheap to rebuild (a few O(N) passes). */
export interface TerrainFields {
  wet: Float32Array;
  lakeMask: Float32Array;
  isLand: Uint8Array;
  col: Float32Array;
  shade: Float32Array;
  /** Distance to the shoreline in cells: + on land, − in water, clamped to ±COAST_REACH. */
  coast: Float32Array;
}

/** How far (cells) the coast field reaches; edits change it this far around them. */
export const COAST_REACH = 4;

export function prepareTerrain(world: World, style: MapStyle, mode: LandColoring): TerrainFields {
  const { width: W, height: H } = world.params;
  return windowFields(world, style, mode, 0, 0, W - 1, H - 1);
}

/**
 * Update `f` after the cells in `rect` changed (a brush dab): only a window
 * around the rect is recomputed. Returns the cells whose fields changed, which
 * is the part of the raster to repaint.
 */
export function updateTerrainFields(f: TerrainFields, world: World, style: MapStyle, mode: LandColoring, rect: CellRect): CellRect {
  const { width: W, height: H } = world.params;
  // A change reaches 3 cells (two lake blurs + the shoreline blur); computing
  // 3 more cells around that makes the written cells exact.
  const R = COAST_REACH;
  const M = R + COAST_REACH;
  const wx0 = Math.max(0, rect.x0 - M);
  const wy0 = Math.max(0, rect.y0 - M);
  const wx1 = Math.min(W - 1, rect.x1 + M);
  const wy1 = Math.min(H - 1, rect.y1 + M);
  const sub = windowFields(world, style, mode, wx0, wy0, wx1, wy1);
  const SW = wx1 - wx0 + 1;
  const inner = { x0: Math.max(0, rect.x0 - R), y0: Math.max(0, rect.y0 - R), x1: Math.min(W - 1, rect.x1 + R), y1: Math.min(H - 1, rect.y1 + R) };
  for (let y = inner.y0; y <= inner.y1; y++) {
    for (let x = inner.x0; x <= inner.x1; x++) {
      const c = y * W + x;
      const k = (y - wy0) * SW + (x - wx0);
      f.wet[c] = sub.wet[k];
      f.lakeMask[c] = sub.lakeMask[k];
      f.isLand[c] = sub.isLand[k];
      f.shade[c] = sub.shade[k];
      f.coast[c] = sub.coast[k];
      f.col[c * 3] = sub.col[k * 3];
      f.col[c * 3 + 1] = sub.col[k * 3 + 1];
      f.col[c * 3 + 2] = sub.col[k * 3 + 2];
    }
  }
  return inner;
}

export interface CellRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * All terrain fields for the cells of a window (inclusive bounds), computed
 * as if the window were the whole map. Exact for cells at least 3 cells away
 * from a window edge that is not a map edge. `style === null` skips colours.
 */
function windowFields(world: World, style: MapStyle | null, mode: LandColoring, x0: number, y0: number, x1: number, y1: number): TerrainFields {
  const { width: W, height: H } = world.params;
  const { heights, hydro } = world;
  const SW = x1 - x0 + 1;
  const SH = y1 - y0 + 1;
  const N = SW * SH;
  const g = (k: number) => (y0 + Math.floor(k / SW)) * W + x0 + (k % SW);

  // Lakes have flat surfaces, so their shores come from a blurred indicator
  // instead of heights; that keeps lake outlines round instead of stair-stepped.
  const lake = new Float32Array(N);
  for (let k = 0; k < N; k++) lake[k] = hydro.water[g(k)] === LAKE ? 1 : 0;
  const lakeMask = blur3(blur3(lake, SW, SH), SW, SH);
  const raw = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    const c = g(k);
    const w = hydro.water[c];
    let v = w === OCEAN ? Math.min(heights[c], -0.004) : Math.max(heights[c], 0.006);
    if (lakeMask[k] > 0) {
      const lv = (0.5 - lakeMask[k]) * 0.06;
      v = w === LAKE ? Math.min(lv, -0.002) : Math.max(Math.min(v, lv), 0.001);
    }
    raw[k] = v;
  }
  const wet = blur3(raw, SW, SH);

  const isLand = new Uint8Array(N);
  const col = new Float32Array(N * 3);
  const shade = new Float32Array(N);
  const coast = new Float32Array(N);
  if (!style) return { wet, lakeMask, isLand, col, shade, coast };
  {
    // Signed chamfer distance to the shoreline (land vs any water), in cells.
    const dry = new Uint8Array(N);
    for (let k = 0; k < N; k++) dry[k] = hydro.water[g(k)] === LAND ? 1 : 0;
    const dIn = chamfer(dry, SW, SH, COAST_REACH);
    for (let k = 0; k < N; k++) dry[k] ^= 1;
    const dOut = chamfer(dry, SW, SH, COAST_REACH);
    for (let k = 0; k < N; k++) coast[k] = dry[k] ? -dOut[k] + 0.5 : dIn[k] - 0.5;
  }
  for (let k = 0; k < N; k++) {
    const c = g(k);
    isLand[k] = hydro.water[c] === LAND ? 1 : 0;
    if (isLand[k]) {
      const rgb = style.landColor(world, c, mode);
      col[k * 3] = rgb[0];
      col[k * 3 + 1] = rgb[1];
      col[k * 3 + 2] = rgb[2];
    }
  }

  // Soften categorical biome edges: blur each colour channel over land cells only.
  {
    const ch = new Float32Array(N);
    const wsum = blur3(Float32Array.from(isLand), SW, SH);
    for (let ci = 0; ci < 3; ci++) {
      for (let k = 0; k < N; k++) ch[k] = col[k * 3 + ci] * isLand[k];
      const bl = blur3(ch, SW, SH);
      for (let k = 0; k < N; k++) if (isLand[k] && wsum[k] > 0) col[k * 3 + ci] = bl[k] / wsum[k];
    }
  }

  // Hillshade per cell (light from the north-west, slightly above).
  const zScale = 38;
  const lx = -0.6, ly = -0.6, lz = 0.55;
  const ll = Math.hypot(lx, ly, lz);
  const flat = lz / ll;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const hx0 = Math.max(0, heights[y * W + Math.max(0, x - 1)]);
      const hx1 = Math.max(0, heights[y * W + Math.min(W - 1, x + 1)]);
      const hy0 = Math.max(0, heights[Math.max(0, y - 1) * W + x]);
      const hy1 = Math.max(0, heights[Math.min(H - 1, y + 1) * W + x]);
      const dx = ((hx1 - hx0) / 2) * zScale;
      const dy = ((hy1 - hy0) / 2) * zScale;
      const nl = Math.hypot(dx, dy, 1);
      const d = (-dx * lx - dy * ly + lz) / (nl * ll);
      shade[(y - y0) * SW + (x - x0)] = d - flat;
    }
  }
  return { wet, lakeMask, isLand, col, shade, coast };
}

/**
 * Chamfer distance (cells) from each cell where `mask` is 1 to the nearest
 * cell where it is 0, capped at `cap`. Window edges count as inside the mask.
 */
function chamfer(mask: Uint8Array, W: number, H: number, cap: number): Float32Array {
  const D = 1.4142;
  const d = new Float32Array(W * H);
  for (let c = 0; c < d.length; c++) d[c] = mask[c] ? cap : 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = y * W + x;
      if (!d[c]) continue;
      let v = d[c];
      if (x > 0) v = Math.min(v, d[c - 1] + 1);
      if (y > 0) {
        v = Math.min(v, d[c - W] + 1);
        if (x > 0) v = Math.min(v, d[c - W - 1] + D);
        if (x < W - 1) v = Math.min(v, d[c - W + 1] + D);
      }
      d[c] = v;
    }
  for (let y = H - 1; y >= 0; y--)
    for (let x = W - 1; x >= 0; x--) {
      const c = y * W + x;
      if (!d[c]) continue;
      let v = d[c];
      if (x < W - 1) v = Math.min(v, d[c + 1] + 1);
      if (y < H - 1) {
        v = Math.min(v, d[c + W] + 1);
        if (x < W - 1) v = Math.min(v, d[c + W + 1] + D);
        if (x > 0) v = Math.min(v, d[c + W - 1] + D);
      }
      d[c] = v;
    }
  return d;
}

const smooth01 = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

const paperNoise = makeNoise(createRng('paper-texture'));

/** Low-frequency paper stain at a cell (−1…1), in world space so it zooms with the map. */
function paperStain(x: number, y: number): number {
  return paperNoise(x * 0.035, y * 0.035) * 0.6 + paperNoise(x * 0.12 + 50, y * 0.12) * 0.4;
}

/** Cheap per-pixel hash noise in [0, 1). */
function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Rasterise the terrain at `scale` pixels per cell: land colours are blended
 * bilinearly between neighbouring land cells (so biome edges are soft),
 * water is coloured by interpolated depth, and land gets NW-lit hillshading.
 * Parchment styles also get a baked-in paper texture.
 */
export function renderTerrain(world: World, style: MapStyle, scale: number, mode: LandColoring = 'biome'): HTMLCanvasElement {
  const { width: W, height: H } = world.params;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  paintTerrain(canvas, world, style, prepareTerrain(world, style, mode), scale);
  return canvas;
}

/** Repaint the whole raster, or only the pixels covering cells in `rect`. */
export function paintTerrain(
  canvas: HTMLCanvasElement,
  world: World,
  style: MapStyle,
  f: TerrainFields,
  scale: number,
  rect?: { x0: number; y0: number; x1: number; y1: number },
): void {
  const r = rasterTerrain(world, style, f, scale, canvas.width, canvas.height, rect);
  if (!r) return;
  canvas.getContext('2d')!.putImageData(new ImageData(r.data, r.w, r.h), r.x, r.y);
}

/**
 * The terrain pixels (RGBA) for the raster of size PW × PH, or only the part
 * covering the cells in `rect`. Pure computation: runs in a Web Worker too.
 */
export function rasterTerrain(
  world: World,
  style: MapStyle,
  f: TerrainFields,
  scale: number,
  PW: number,
  PH: number,
  rect?: { x0: number; y0: number; x1: number; y1: number },
): { data: Uint8ClampedArray<ArrayBuffer>; x: number; y: number; w: number; h: number } | null {
  const { width: W, height: H } = world.params;
  const { heights } = world;
  const { wet, lakeMask, isLand, col, shade, coast } = f;
  const px0 = rect ? Math.max(0, Math.floor((rect.x0 - 1) * scale)) : 0;
  const py0 = rect ? Math.max(0, Math.floor((rect.y0 - 1) * scale)) : 0;
  const px1 = rect ? Math.min(PW, Math.ceil((rect.x1 + 2) * scale)) : PW;
  const py1 = rect ? Math.min(PH, Math.ceil((rect.y1 + 2) * scale)) : PH;
  const RW = px1 - px0;
  const RH = py1 - py0;
  if (RW <= 0 || RH <= 0) return null;
  const data = new Uint8ClampedArray(RW * RH * 4);
  const lake = style.lakeColor;
  const hs = style.hillshade;
  const paper = style.paper ?? 0;
  const { vignette, coastShadow, shoreTint } = style;
  // Paper stains vary slowly (periods of 8+ cells): sample the noise once per cell of the
  // window and interpolate, instead of twice per pixel (most of the raster's cost before).
  const sx0 = Math.max(0, Math.floor(px0 / scale) - 1);
  const sy0 = Math.max(0, Math.floor(py0 / scale) - 1);
  const sx1 = Math.min(W - 1, Math.ceil(px1 / scale) + 1);
  const sy1 = Math.min(H - 1, Math.ceil(py1 / scale) + 1);
  const SW = sx1 - sx0 + 1;
  const stains = new Float32Array(paper > 0 ? SW * (sy1 - sy0 + 1) : 0);
  if (paper > 0)
    for (let y = sy0; y <= sy1; y++)
      for (let x = sx0; x <= sx1; x++) stains[(y - sy0) * SW + (x - sx0)] = paperStain(x, y);

  for (let py = py0; py < py1; py++) {
    let gy = (py + 0.5) / scale - 0.5;
    if (gy < 0) gy = 0;
    if (gy > H - 1) gy = H - 1;
    const y0 = Math.floor(gy);
    const y1 = Math.min(y0 + 1, H - 1);
    const ty = gy - y0;
    for (let px = px0; px < px1; px++) {
      let gx = (px + 0.5) / scale - 0.5;
      if (gx < 0) gx = 0;
      if (gx > W - 1) gx = W - 1;
      const x0 = Math.floor(gx);
      const x1 = Math.min(x0 + 1, W - 1);
      const tx = gx - x0;
      const c00 = y0 * W + x0, c10 = y0 * W + x1, c01 = y1 * W + x0, c11 = y1 * W + x1;
      const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
      const wv = wet[c00] * w00 + wet[c10] * w10 + wet[c01] * w01 + wet[c11] * w11;
      const cd = coast[c00] * w00 + coast[c10] * w10 + coast[c01] * w01 + coast[c11] * w11;
      let r: number, g: number, b: number;
      if (wv < 0) {
        const lk = lakeMask[c00] * w00 + lakeMask[c10] * w10 + lakeMask[c01] * w01 + lakeMask[c11] * w11;
        if (lk > 0.3) {
          [r, g, b] = lake;
        } else {
          const h = heights[c00] * w00 + heights[c10] * w10 + heights[c01] * w01 + heights[c11] * w11;
          [r, g, b] = style.waterColor(Math.min(1, Math.max(0, -h)));
        }
        if (shoreTint > 0) {
          // A darker band of water along the shore, fading out over ~3 cells.
          const t = 1 - smooth01((-cd - 0.3) / 2.7);
          const k = 1 - shoreTint * t;
          r *= k;
          g *= k;
          b *= k;
        }
      } else {
        const a00 = isLand[c00] * w00, a10 = isLand[c10] * w10, a01 = isLand[c01] * w01, a11 = isLand[c11] * w11;
        const sum = a00 + a10 + a01 + a11;
        if (sum > 1e-6) {
          r = (col[c00 * 3] * a00 + col[c10 * 3] * a10 + col[c01 * 3] * a01 + col[c11 * 3] * a11) / sum;
          g = (col[c00 * 3 + 1] * a00 + col[c10 * 3 + 1] * a10 + col[c01 * 3 + 1] * a01 + col[c11 * 3 + 1] * a11) / sum;
          b = (col[c00 * 3 + 2] * a00 + col[c10 * 3 + 2] * a10 + col[c01 * 3 + 2] * a01 + col[c11 * 3 + 2] * a11) / sum;
        } else {
          [r, g, b] = style.landColor(world, c00, 'height');
        }
        if (hs > 0) {
          const s = shade[c00] * w00 + shade[c10] * w10 + shade[c01] * w01 + shade[c11] * w11;
          // Highlights are capped so sunlit slopes don't wash out to white.
          const k = 1 + Math.min(s * hs, 0.14);
          r *= k;
          g *= k;
          b *= k;
        }
        if (coastShadow > 0) {
          // A narrow shadow just inside the shoreline, as if the land stood a little proud of the sea.
          const k = 1 - coastShadow * (1 - smooth01((cd - 0.2) / 1.4));
          r *= k;
          g *= k;
          b *= k;
        }
      }
      if (vignette > 0) {
        const e = Math.min(gx + 0.5, W - 0.5 - gx, (gy + 0.5) * 1.2, (H - 0.5 - gy) * 1.2) / Math.min(W, H);
        const t = 1 - smooth01(e / 0.16);
        const k = 1 - vignette * t * t;
        r *= k;
        g *= k;
        b *= k;
      }
      if (paper > 0) {
        // Stains (low frequency) + fibres (per pixel), in world space so it zooms with the map.
        const s00 = (y0 - sy0) * SW + (x0 - sx0);
        const s01 = (y1 - sy0) * SW + (x0 - sx0);
        const stain = stains[s00] * w00 + stains[s00 + (x1 - x0)] * w10 + stains[s01] * w01 + stains[s01 + (x1 - x0)] * w11;
        const grain = hash2(px, py) - 0.5;
        const k = 1 + paper * (stain * 0.07 + grain * 0.06);
        r *= k;
        g *= k;
        b *= k;
      }
      const o = ((py - py0) * RW + (px - px0)) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }
  return { data, x: px0, y: py0, w: RW, h: RH };
}

/** Pick a cache resolution that stays sharp without becoming huge. */
export function terrainScaleFor(W: number): number {
  return Math.max(2, Math.min(6, Math.round(2400 / W)));
}
