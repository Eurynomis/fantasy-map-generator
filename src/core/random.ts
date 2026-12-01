/**
 * Deterministic, seedable randomness.
 *
 * A text seed is hashed with cyrb128 into four 32-bit words that seed an sfc32
 * generator. Every generation stage draws from its own `fork(label)` stream, so
 * adding random calls to one stage never shifts the numbers another stage sees —
 * the same seed keeps producing the same map as the generator evolves.
 */

export function cyrb128(str: string): [number, number, number, number] {
  let h1 = 1779033703,
    h2 = 3144134277,
    h3 = 1013904242,
    h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

export function sfc32(a: number, b: number, c: number, d: number): () => number {
  return () => {
    a |= 0;
    b |= 0;
    c |= 0;
    d |= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
}

export class Rng {
  private readonly gen: () => number;

  constructor(readonly seed: string) {
    const [a, b, c, d] = cyrb128(seed);
    this.gen = sfc32(a, b, c, d);
    // Warm up: the first few outputs of sfc32 are weakly mixed.
    for (let i = 0; i < 12; i++) this.gen();
  }

  /** Independent stream derived from this seed and a label. */
  fork(label: string): Rng {
    return new Rng(`${this.seed}/${label}`);
  }

  /** Uniform float in [0, 1). */
  next(): number {
    return this.gen();
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.gen();
  }

  /** Integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    return min + Math.floor((max - min + 1) * this.gen());
  }

  chance(p: number): boolean {
    return this.gen() < p;
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.gen() * items.length)];
  }

  /** Pick using relative weights. */
  weighted<T>(items: readonly T[], weights: readonly number[]): T {
    let total = 0;
    for (const w of weights) total += w;
    let r = this.gen() * total;
    for (let i = 0; i < items.length; i++) {
      r -= weights[i];
      if (r < 0) return items[i];
    }
    return items[items.length - 1];
  }

  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(this.gen() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }
}

export function createRng(seed: string): Rng {
  return new Rng(seed);
}

const SEED_ADJ = [
  'amber', 'ashen', 'azure', 'bitter', 'broken', 'crimson', 'drowned', 'elder', 'ember', 'frozen',
  'gilded', 'hollow', 'iron', 'jade', 'lost', 'misty', 'molten', 'northern', 'old', 'pale',
  'quiet', 'raven', 'silver', 'sunken', 'thorned', 'twilight', 'verdant', 'whispering', 'wild', 'winter',
];
const SEED_NOUN = [
  'archipelago', 'basin', 'coast', 'crown', 'dominion', 'expanse', 'fjord', 'frontier', 'isles', 'march',
  'mire', 'peaks', 'realm', 'reach', 'shore', 'spire', 'steppe', 'strand', 'vale', 'wilds',
];

/** Human-friendly random seed, e.g. "ashen-vale-4821". Not deterministic by design. */
export function randomSeed(): string {
  const r = () => Math.random();
  const a = SEED_ADJ[Math.floor(r() * SEED_ADJ.length)];
  const n = SEED_NOUN[Math.floor(r() * SEED_NOUN.length)];
  return `${a}-${n}-${Math.floor(r() * 9000 + 1000)}`;
}
