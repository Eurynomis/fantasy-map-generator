import { clamp, DX4, DY4, smoothstep } from '../core/grid';
import { createRng } from '../core/random';
import { fbm, makeNoise } from './noise';
import { KM_PER_CELL, type MapParams } from './params';

export interface Climate {
  /** Latitude (degrees, + = north) of the top and bottom map edges. */
  latTop: number;
  latBottom: number;
  /** Mean annual temperature, °C. */
  temperature: Float32Array;
  /** Relative annual rainfall (≈0…3), drives rivers. */
  precip: Float32Array;
  /** Biome moisture 0…1. */
  moisture: Float32Array;
  /** 4-connected distance (cells) to the nearest ocean cell. */
  coastDist: Int32Array;
}

/**
 * A small climate model, cheap but with the effects readers notice:
 *
 * - Temperature falls with latitude and altitude (6.5 °C/km lapse rate).
 * - Prevailing winds follow real circulation cells — trade winds from the east
 *   below 30°, westerlies to 60°, polar easterlies above. Each row is swept in
 *   the wind direction carrying moisture: the ocean refills it, land slowly
 *   rains it out, and rising terrain forces heavy orographic rain, leaving a
 *   dry rain shadow behind mountain ranges.
 * - A subtropical dry belt around 27° and dry poles, so deserts land where
 *   real ones do.
 */
export function computeClimate(params: MapParams, heights: Float32Array): Climate {
  // Climate runs before hydrology (rivers need rainfall), so water here is simply
  // "below sea level"; lakes are too small to matter for the wind model.
  const isWater = (c: number) => heights[c] < 0;
  const isOcean = isWater;
  const { width: W, height: H } = params;
  const N = W * H;
  const rng = createRng(params.climateRoll ? `${params.seed}#climate${params.climateRoll}` : params.seed).fork('climate');
  const latTop = rng.range(50, 74);
  const latBottom = latTop - rng.range(42, 70);
  const tNoise = makeNoise(rng.fork('t-noise'));
  const pNoise = makeNoise(rng.fork('p-noise'));
  const s = 1 / H;

  const tune = params.tuning;
  const tOff = (tune?.temperature ?? 0) * 10;
  const latOf = (y: number) => latTop + (latBottom - latTop) * (y / (H - 1));

  // --- distance to ocean (BFS) ---
  const coastDist = new Int32Array(N).fill(-1);
  const queue = new Int32Array(N);
  let qh = 0;
  let qt = 0;
  for (let c = 0; c < N; c++) {
    if (isOcean(c)) {
      coastDist[c] = 0;
      queue[qt++] = c;
    }
  }
  while (qh < qt) {
    const c = queue[qh++];
    const x = c % W;
    const y = (c - x) / W;
    for (let k = 0; k < 4; k++) {
      const nx = x + DX4[k];
      const ny = y + DY4[k];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (coastDist[n] < 0) {
        coastDist[n] = coastDist[c] + 1;
        queue[qt++] = n;
      }
    }
  }
  for (let c = 0; c < N; c++) if (coastDist[c] < 0) coastDist[c] = W + H;

  // --- temperature ---
  const temperature = new Float32Array(N);
  for (let y = 0; y < H; y++) {
    const lat = latOf(y);
    const tSea = 28 - 0.0076 * lat * lat;
    for (let x = 0; x < W; x++) {
      const c = y * W + x;
      const alt = Math.max(0, heights[c]) * 4.2; // km
      temperature[c] = tSea - alt * 6.5 + fbm(tNoise, x * s * 3, y * s * 3, 3) * 2.5 + tOff;
    }
  }

  // --- wind-driven rainfall ---
  const precip = new Float32Array(N);
  const v2 = params.climateModel === 2;
  // Model 2 states its rates per km, so they do not depend on how big a cell is.
  const dryPerKm = 0.0008; // share of the air's moisture rained out per km over land
  const recyclePerKm = 0.0026; // share of the missing moisture plants and soil hand back per km
  const dryAlpha = 1 - Math.exp(-dryPerKm * KM_PER_CELL);
  for (let y = 0; y < H; y++) {
    const alat = Math.abs(latOf(y));
    const fromWest = alat >= 30 && alat < 60;
    // Dry subtropical belt (~27°) and dry polar caps.
    const latFactor = (1 - (v2 ? 0.22 : 0.42) * Math.exp(-(((alat - 26) / 8) ** 2))) * (1 - 0.45 * smoothstep(58, 85, alat)) * (alat < 10 ? 1.25 : 1);
    let m = 1;
    let prevH = 0;
    for (let i = 0; i < W; i++) {
      const x = fromWest ? i : W - 1 - i;
      const c = y * W + x;
      const h = heights[c];
      if (isWater(c)) {
        m += (1 - m) * 0.12;
        precip[c] = m * latFactor;
        prevH = 0;
        continue;
      }
      const rise = Math.max(0, h - prevH);
      prevH = h;
      // Rising air drops more rain; it also drains the air of moisture faster.
      precip[c] = m * Math.min(3, 1 + rise * 90) * latFactor;
      if (v2) {
        m *= 1 - Math.min(0.35, dryAlpha + rise * 10);
        // Moisture recycling: warm ground that is already damp is green, and green ground sends rain back
        // into the air, so the further inland a wet region reaches the longer it stays wet. Cold ground
        // and bare dry ground return little.
        const green = smoothstep(0.3, 0.75, m) * smoothstep(-2, 8, temperature[c]);
        m += (1 - m) * (1 - Math.exp(-recyclePerKm * KM_PER_CELL * (0.35 + 2.4 * green)));
      } else {
        m *= 1 - Math.min(0.35, 0.009 + rise * 10);
        // Evapotranspiration returns a little moisture over land.
        m += (1 - m) * 0.004;
      }
    }
  }
  // Coastal humidity spreads a bit regardless of wind.
  for (let c = 0; c < N; c++) {
    if (isWater(c)) continue;
    precip[c] += v2 ? 0.4 * Math.exp(-(coastDist[c] * KM_PER_CELL) / 40) : 0.35 * Math.exp(-coastDist[c] / 6);
    const x = c % W;
    const y = (c - x) / W;
    precip[c] *= 1 + 0.35 * fbm(pNoise, x * s * 4, y * s * 4, 3);
    precip[c] = Math.max(0.02, precip[c]);
  }
  // Soften the row-by-row sweep.
  let smooth: Float32Array = precip;
  for (let i = 0; i < 2; i++) smooth = blurVertical(smooth, W, H);

  // Moisture slider: dry ↔ wet scales the rainfall (×0.4 … ×2.5).
  if (tune?.moisture) {
    const f = 2 ** (1.3 * tune.moisture);
    const scaled = new Float32Array(N);
    for (let c = 0; c < N; c++) scaled[c] = smooth[c] * f;
    smooth = scaled;
  }

  const moisture = new Float32Array(N);
  for (let c = 0; c < N; c++) moisture[c] = clamp(smooth[c] / (v2 ? 0.82 : 0.95), 0, 1);

  return { latTop, latBottom, temperature, precip: smooth, moisture, coastDist };
}

function blurVertical(src: Float32Array, W: number, H: number): Float32Array {
  const out = new Float32Array(src.length);
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - 1) * W;
    const y1 = y * W;
    const y2 = Math.min(H - 1, y + 1) * W;
    for (let x = 0; x < W; x++) {
      out[y1 + x] = (src[y0 + x] + 2 * src[y1 + x] + src[y2 + x]) / 4;
    }
  }
  return out;
}
