import { clamp, DX4, DY4, smoothstep } from '../core/grid';
import { createRng } from '../core/random';
import { NO_OVERRIDE } from './biomes';
import { normalizeTuning, type Tuning } from './params';
import { generatePolitical } from './political';
import { fbm, makeNoise, ridged } from './noise';
import { deriveNatural, retarget, type World } from './world';

/**
 * "Re-roll terrain on this coastline": the sea and the land stay exactly as
 * they are (every cell below sea level stays the same, every cell of land stays
 * land) while what lies inside the coast is drawn again.
 *
 * - terrain: the heights inland. The same set of land heights is kept (so the
 *   map keeps its character: as many peaks and plains as before) but dealt out
 *   anew, lowest near the shore, with new ridges. Cells the user shaped by hand
 *   (World.sculpt) keep their height and blend into the new ground at their edge.
 *   Rivers and lakes follow, because they are derived from the heights.
 * - climate: new latitudes (so new wind belts, deserts and tundra) via
 *   `params.climateRoll`; biomes follow.
 * - realms: new settlements and kingdoms (painted borders are cleared with the old realms). Left alone, they, their names and
 *   the user's edits stay (painted borders too) (towns now in the sea cannot happen: the coast is fixed).
 * Painted biomes, drawn rivers and lakes, pins, area names and feature names are
 * always kept.
 */
export interface RerollOptions {
  terrain: boolean;
  climate: boolean;
  realms: boolean;
  /**
   * Keep what the user painted: biomes and hand-shaped ground (default true). Off: both are cleared and
   * everything is drawn again. Drawn rivers and lakes, pins, names and painted borders stay either way.
   */
  keep?: boolean;
  /** The Re-roll sliders. Given (even empty), they replace the map's tuning; absent, the map's own stays. */
  tuning?: Tuning;
  /** Which roll this is: the same world and key give the same result. */
  key: string;
}

/** Has the user painted biomes or shaped ground by hand (what "Keep what I painted" is about)? */
export function hasPaintedWork(world: World): boolean {
  return world.biomeOverride.some((v) => v !== NO_OVERRIDE) || !!world.sculpt?.some((v) => v);
}

/** The ground, climate, rivers and biomes of a re-roll (no towns or realms), and the world it started from. */
export function rerollNatural(input: World, o: RerollOptions): { world: World; params: World['params']; natural: ReturnType<typeof deriveNatural>; keep: boolean } {
  const keep = o.keep !== false;
  // Not keeping: the painted biomes and the hand-shaped ground are forgotten before anything is drawn again.
  const world: World = keep ? input : { ...input, biomeOverride: new Uint8Array(input.biomeOverride.length).fill(NO_OVERRIDE), sculpt: undefined };
  const params = { ...world.params };
  if (o.climate) {
    params.climateRoll = (params.climateRoll ?? 0) + 1;
    // A climate re-roll is a new climate, so it moves an older map onto the current model.
    params.climateModel = 2;
  }
  if (o.tuning) {
    const t = normalizeTuning(o.tuning);
    if (t) params.tuning = t;
    else delete params.tuning;
  }
  const heights = o.terrain ? rerollHeights({ ...world, params }, o.key) : world.heights.slice();
  const natural = deriveNatural(params, heights, world.biomeOverride.slice(), [...world.springs], [...(world.lakeSeeds ?? [])], world.locks);
  return { world, params, natural, keep };
}

export function rerollWorld(input: World, o: RerollOptions): World {
  const { world, params, natural, keep } = rerollNatural(input, o);
  const political = o.realms
    ? generatePolitical({ ...natural, params: { ...params, seed: `${params.seed}#realms${o.key}` } })
    : retarget(natural, { settlements: structuredClone(world.political.settlements), kingdoms: structuredClone(world.political.kingdoms), houses: structuredClone(world.political.houses) }, world.claims, world.fiefClaims);
  return {
    ...natural,
    ...(keep && world.sculpt ? { sculpt: world.sculpt } : {}),
    // Painted borders stay with the same realms; new realms (below) start without any.
    ...(world.claims && !o.realms ? { claims: world.claims } : {}),
    ...(world.fiefClaims && !o.realms ? { fiefClaims: world.fiefClaims } : {}),
    title: world.title,
    political,
    featureNames: world.featureNames,
    notes: world.notes,
    mapId: world.mapId,
  };
}

/**
 * How high the land is at quantile q (0 = lowest, 1 = highest) in a generated map: measured over several seeds
 * and sizes. Re-rolls draw from this profile and not from the map's present heights, so a re-roll never depends on
 * an earlier one (flattening the map and rolling again used to leave it flat for good).
 */
const LAND_PROFILE: readonly (readonly [number, number])[] = [
  [0, 0], [0.05, 0.003], [0.1, 0.009], [0.2, 0.027], [0.3, 0.052], [0.4, 0.082], [0.5, 0.118], [0.6, 0.159],
  [0.7, 0.213], [0.8, 0.284], [0.9, 0.391], [0.95, 0.48], [0.98, 0.584], [0.995, 0.715], [1, 1],
];

export function landHeightAt(q: number): number {
  for (let i = 1; i < LAND_PROFILE.length; i++) {
    const [q1, h1] = LAND_PROFILE[i];
    if (q <= q1) {
      const [q0, h0] = LAND_PROFILE[i - 1];
      return h0 + ((h1 - h0) * (q - q0)) / (q1 - q0);
    }
  }
  return 1;
}

/** Land heights dealt out again over the same land (from LAND_PROFILE), sea floor untouched. */
export function rerollHeights(world: World, key: string): Float32Array {
  const { width: W, height: H } = world.params;
  const N = W * H;
  const old = world.heights;
  const out = old.slice();

  // Distance (cells) from the sea, inside the land.
  const dist = new Int32Array(N).fill(-1);
  const queue = new Int32Array(N);
  let qh = 0;
  let qt = 0;
  for (let c = 0; c < N; c++) {
    if (old[c] < 0) {
      dist[c] = 0;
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
      if (dist[n] < 0) {
        dist[n] = dist[c] + 1;
        queue[qt++] = n;
      }
    }
  }

  // Locked ground (World.locks) is left out of the deal: it keeps its own heights, and the rest is dealt out from the other heights only.
  const locks = world.locks && world.locks.length === N && world.locks.some((v) => v) ? world.locks : null;
  const land: number[] = [];
  for (let c = 0; c < N; c++) if (old[c] >= 0 && !(locks && locks[c])) land.push(c);
  if (land.length < 2) return out;

  const rng = createRng(`${world.params.seed}/reroll/${key}`);
  const bigN = makeNoise(rng.fork('big'));
  const detailN = makeNoise(rng.fork('detail'));
  const ridgeN = makeNoise(rng.fork('ridge'));
  const off = rng.fork('offset');
  const ox = off.range(-40, 40);
  const oy = off.range(-40, 40);
  const tune = world.params.tuning;
  const rug = tune?.ruggedness ?? 0;
  // Ridges run along the chosen direction by stretching the noise the other way.
  const stretch = tune?.direction ? 1.9 : 1;
  const sx = tune?.direction === 'ns' ? stretch : tune?.direction === 'ew' ? 1 / stretch : 1;
  const sy = tune?.direction === 'ns' ? 1 / stretch : tune?.direction === 'ew' ? stretch : 1;
  const ridgeAmt = off.range(0.4, 0.65) * (1 + 0.8 * rug);
  const detailAmt = 0.22 * (1 + 0.6 * rug);
  const reach = Math.max(8, Math.min(W, H) * 0.09);
  const s = 1 / H;

  // A new "how high would this be" score for every land cell; only its order is used.
  const score = new Float32Array(N);
  for (const c of land) {
    const x = c % W;
    const y = (c - x) / W;
    const nx = x * s;
    const ny = y * s;
    const inland = smoothstep(0, reach, dist[c]);
    const big = fbm(bigN, nx * 2.2 + ox, ny * 2.2 + oy, 3);
    const detail = fbm(detailN, nx * 5 + ox, ny * 5 + oy, 6, 2, 0.47);
    const rid = ridged(ridgeN, nx * 3.4 * sx + ox, ny * 3.4 * sy + oy, 5);
    score[c] = inland * 0.55 + big * 0.25 * inland + detail * detailAmt + rid * rid * ridgeAmt * inland;
  }
  const order = Int32Array.from(land).sort((a, b) => score[a] - score[b] || a - b);
  // Mountain amount: the quantile each rank draws its height from shifts up (more high ground) or down.
  const amount = tune?.mountains ?? 0;
  const last = order.length - 1;
  const kq = 2 ** (1.5 * amount);
  for (let r = 0; r < order.length; r++) {
    const i = amount ? Math.min(last, Math.round((1 - (1 - r / last) ** kq) * last)) : r;
    out[order[r]] = landHeightAt(last ? i / last : 0);
  }
  // Ruggedness also lifts (or flattens) the whole range: peaks stay at their top, the slopes below them rise or sink.
  if (rug) {
    const e = 2 ** (-0.6 * rug);
    for (const c of land) out[c] = Math.max(0, out[c]) ** e;
  }

  // Hand-shaped ground stays, and melts into the new ground over a few cells; locked ground stays exactly and melts the same way.
  const sc = world.sculpt;
  const shaped = sc && sc.length === N && sc.some((v) => v) ? sc : null;
  if (shaped || locks) {
    const mask = new Uint8Array(N);
    for (let c = 0; c < N; c++) mask[c] = (shaped && shaped[c]) || (locks && locks[c]) ? 1 : 0;
    const keep = featherMask(mask, W, H, 3);
    for (const c of land) {
      const w = keep[c];
      if (w > 0) out[c] = Math.max(0, out[c] * (1 - w) + old[c] * w);
    }
  }
  return out;
}

/** 1 on the marked cells, falling to 0 about `r` cells away (two box blurs, never below the mask itself). */
function featherMask(mask: Uint8Array, W: number, H: number, r: number): Float32Array {
  let a = Float32Array.from(mask, (v) => (v ? 1 : 0));
  for (let pass = 0; pass < 2; pass++) {
    const tmp = new Float32Array(a.length);
    for (let y = 0; y < H; y++) {
      let sum = 0;
      for (let x = -r; x <= r; x++) sum += a[y * W + clamp(x, 0, W - 1)];
      for (let x = 0; x < W; x++) {
        tmp[y * W + x] = sum / (2 * r + 1);
        sum += a[y * W + clamp(x + r + 1, 0, W - 1)] - a[y * W + clamp(x - r, 0, W - 1)];
      }
    }
    const res = new Float32Array(a.length);
    for (let x = 0; x < W; x++) {
      let sum = 0;
      for (let y = -r; y <= r; y++) sum += tmp[clamp(y, 0, H - 1) * W + x];
      for (let y = 0; y < H; y++) {
        res[y * W + x] = sum / (2 * r + 1);
        sum += tmp[clamp(y + r + 1, 0, H - 1) * W + x] - tmp[clamp(y - r, 0, H - 1) * W + x];
      }
    }
    a = res;
  }
  // Widen a little (the blur alone fades the edge of a small mark) and never below the mask itself.
  for (let i = 0; i < a.length; i++) a[i] = mask[i] ? 1 : Math.min(1, a[i] * 2.2);
  return a;
}
