import { clamp, smoothstep } from '../core/grid';
import { createRng } from '../core/random';
import { fbm, makeNoise, ridged } from './noise';
import type { MapParams } from './params';

/**
 * Heightmap generation.
 *
 * 1. Place N continent centres with Mitchell's best-candidate sampling so they
 *    spread out, each with a radius sized from the requested land fraction.
 * 2. For every cell, domain-warp its position with low-frequency noise and take
 *    the strongest continent "cone" — this gives ragged, organic coastlines.
 * 3. Add fBm detail (islands, bays) and ridged noise (mountain chains) that is
 *    only allowed to rise inside landmasses.
 * 4. Fade to ocean near the map edge.
 * 5. Choose sea level as the waterRatio percentile, so the water share is exact,
 *    then normalise: sea floor −1…0, land 0…1, sea level always at 0.
 */
export function generateHeightmap(p: Pick<MapParams, 'seed' | 'width' | 'height' | 'waterRatio' | 'continents'>): Float32Array {
  const W = p.width;
  const H = p.height;
  const rng = createRng(p.seed).fork('terrain');
  const warpX = makeNoise(rng.fork('warp-x'));
  const warpY = makeNoise(rng.fork('warp-y'));
  const detailN = makeNoise(rng.fork('detail'));
  const ridgeN = makeNoise(rng.fork('ridge'));
  const shelfN = makeNoise(rng.fork('shelf'));
  const place = rng.fork('continents');

  const count = clamp(Math.round(p.continents), 1, 12);
  const landFrac = 1 - clamp(p.waterRatio, 0.05, 0.95);

  // --- continent placement (best-candidate) ---
  const cx: number[] = [];
  const cy: number[] = [];
  const weights: number[] = [];
  for (let i = 0; i < count; i++) {
    let bestX = 0;
    let bestY = 0;
    let bestScore = -Infinity;
    const tries = i === 0 ? 1 : 16;
    for (let t = 0; t < tries; t++) {
      const x = W * place.range(0.18, 0.82);
      const y = H * place.range(0.2, 0.8);
      let score = Infinity;
      for (let j = 0; j < cx.length; j++) score = Math.min(score, Math.hypot(x - cx[j], y - cy[j]));
      if (cx.length === 0) score = 0;
      if (score > bestScore) {
        bestScore = score;
        bestX = x;
        bestY = y;
      }
    }
    cx.push(bestX);
    cy.push(bestY);
    weights.push(place.range(0.55, 1.45));
  }
  const wSum = weights.reduce((a, b) => a + b, 0);
  const radii = weights.map((w) => Math.sqrt((landFrac * W * H * (w / wSum)) / Math.PI) * 1.2);
  const meanR = radii.reduce((a, b) => a + b, 0) / radii.length;

  // Ridge strength varies per world so some are rugged and some gentle.
  const ridgeAmt = place.range(0.4, 0.65);

  const s = 1 / H; // noise space: map height spans 1 unit
  const raw = new Float32Array(W * H);
  const margin = Math.max(6, Math.min(W, H) * 0.06);
  const warpAmp = meanR * 0.6;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const nx = x * s;
      const ny = y * s;
      const wx = x + fbm(warpX, nx * 2.2, ny * 2.2, 3) * warpAmp;
      const wy = y + fbm(warpY, nx * 2.2, ny * 2.2, 3) * warpAmp;

      let mask = -1.5;
      for (let i = 0; i < count; i++) {
        const d = Math.hypot(wx - cx[i], wy - cy[i]) / radii[i];
        const v = 1 - d;
        if (v > mask) mask = v;
      }

      const detail = fbm(detailN, nx * 5, ny * 5, 6, 2, 0.47);
      const inland = smoothstep(-0.05, 0.55, mask);
      const rid = ridged(ridgeN, nx * 3.4 + 7.7, ny * 3.4 - 3.1, 5);
      // Continental shelves: very low-frequency undulation of the sea floor.
      const shelf = fbm(shelfN, nx * 1.6, ny * 1.6, 2) * 0.08;

      let h = mask * 0.85 + detail * 0.3 + rid * rid * ridgeAmt * inland + shelf * (1 - inland);

      const edge = Math.min(x, W - 1 - x, y, H - 1 - y);
      const f = smoothstep(0, margin, edge);
      h = h * f + (1 - f) * -1.2;
      raw[y * W + x] = h;
    }
  }

  return normalizeToSeaLevel(raw, p.waterRatio);
}

/**
 * Rescale heights so the requested fraction of cells is below 0.
 * Water maps to [-1, 0), land to [0, 1].
 */
export function normalizeToSeaLevel(raw: Float32Array, waterRatio: number): Float32Array {
  const n = raw.length;
  const sorted = Float32Array.from(raw).sort();
  const k = clamp(Math.floor(waterRatio * n), 0, n - 1);
  const sea = sorted[k];
  const min = sorted[0];
  const max = sorted[n - 1];
  const out = new Float32Array(n);
  const below = Math.max(1e-6, sea - min);
  const above = Math.max(1e-6, max - sea);
  for (let i = 0; i < n; i++) {
    const v = raw[i];
    if (v < sea) {
      // Ease the sea floor so most of the ocean is deep and the shelf is narrow.
      const t = (sea - v) / below; // 0 at coast, 1 at deepest
      out[i] = -Math.min(1, Math.pow(t, 0.7));
      if (out[i] === 0) out[i] = -1e-4;
    } else {
      const t = (v - sea) / above;
      // Flatten lowlands, keep peaks: most land becomes plains and hills.
      out[i] = Math.pow(t, 1.55);
    }
  }
  return out;
}

/** Elevation bands used for colouring and the status bar. */
export type Band = 'deep-sea' | 'shallow-sea' | 'beach' | 'plains' | 'hills' | 'mountains' | 'peaks' | 'lake';

export const BAND_LABEL: Record<Band, string> = {
  'deep-sea': 'Deep sea',
  'shallow-sea': 'Shallow sea',
  beach: 'Beach',
  plains: 'Plains',
  hills: 'Hills',
  mountains: 'Mountains',
  peaks: 'High peaks',
  lake: 'Lake',
};

export const BAND_LIMITS = {
  shallow: -0.22,
  beach: 0.025,
  plains: 0.28,
  hills: 0.5,
  mountains: 0.78,
} as const;

export function bandOf(h: number): Band {
  if (h < BAND_LIMITS.shallow) return 'deep-sea';
  if (h < 0) return 'shallow-sea';
  if (h < BAND_LIMITS.beach) return 'beach';
  if (h < BAND_LIMITS.plains) return 'plains';
  if (h < BAND_LIMITS.hills) return 'hills';
  if (h < BAND_LIMITS.mountains) return 'mountains';
  return 'peaks';
}
