import { createNoise2D, type NoiseFunction2D } from 'simplex-noise';
import type { Rng } from '../core/random';

export type Noise2D = NoiseFunction2D;

/** Simplex noise whose permutation table is drawn from a seeded stream. */
export function makeNoise(rng: Rng): Noise2D {
  return createNoise2D(() => rng.next());
}

/** Fractal Brownian motion, roughly in [-1, 1]. */
export function fbm(noise: Noise2D, x: number, y: number, octaves: number, lacunarity = 2, gain = 0.5): number {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    // Offset each octave so their lattice origins don't line up.
    sum += amp * noise(x * freq + o * 17.31, y * freq - o * 9.73);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

/** Ridged multifractal noise in [0, 1]; sharp crests make mountain chains. */
export function ridged(noise: Noise2D, x: number, y: number, octaves: number, lacunarity = 2.1, gain = 0.5): number {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  let weight = 1;
  for (let o = 0; o < octaves; o++) {
    let n = 1 - Math.abs(noise(x * freq + o * 31.7, y * freq + o * 11.1));
    n *= n;
    n *= weight;
    weight = Math.min(1, n * 1.6);
    sum += amp * n;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}
