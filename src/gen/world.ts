import { createRng } from '../core/random';
import { drain, SliceRunner, type Steps } from '../core/slices';
import { classifyBiomes, NO_OVERRIDE } from './biomes';
import { computeClimate, type Climate } from './climate';
import { generateHeightmap } from './heightmap';
import { computeHydrology, LAND, type Hydrology } from './hydrology';
import type { Notes } from './notes';
import type { FeatureName } from './features';
import { CULTURES, makeName } from './names';
import type { MapParams } from './params';
import { applyClaims, computeTerritorySteps, generatePolitical, type Political } from './political';
import { assignTiers, computeFiefs, reconcileHouses, type House } from './houses';

/**
 * A world.
 *
 * Source data (what edits change, what undo restores and what a save file stores):
 *   params, title, heights, biomeOverride, springs, lakeSeeds,
 *   political.settlements and political.kingdoms, featureNames.
 * Derived layers (always recomputable from the source):
 *   climate, hydro, biome, political.territory.
 */
export interface World {
  params: MapParams;
  title: string;
  /** The Thai title, when the user wrote one. */
  titleTh?: string;
  heights: Float32Array;
  /** Painted biome per cell, NO_OVERRIDE (255) where the climate decides. */
  biomeOverride: Uint8Array;
  /** Source cells of user-drawn rivers. */
  springs: number[];
  /** Cells inside hand-drawn lakes (their basin always holds water). */
  lakeSeeds: number[];
  /**
   * 1 where the user shaped the ground by hand (brushes, ridges, rivers, sketches). A terrain re-roll
   * keeps those cells; absent means none. Source data: undo and the project file keep it.
   */
  sculpt?: Uint8Array;
  /**
   * Borders the user painted, per cell: 0 = worked out from the terrain, -1 = no owner, k+1 = realm k.
   * They win over the computed borders whatever else changes. Absent means none. Source data.
   */
  claims?: Int8Array;
  /**
   * The "Lock area" tool: non-zero where the ground is locked against Re-roll. 1 = locked, b + 2 = locked and
   * showing biome b (as it was when the area was locked, so a re-roll's new climate cannot change it). Source data.
   */
  locks?: Uint8Array;
  /**
   * Fief borders the user painted, per cell: 0 = worked out from the seats, h + 1 = the fief of house h (only inside
   * that house's own realm). They win over the computed fiefs. Absent means none. Source data.
   */
  fiefClaims?: Int16Array;
  climate: Climate;
  hydro: Hydrology;
  biome: Uint8Array;
  political: Political;
  /** Names the user gave to mountain ranges, woods, seas… (see gen/features.ts). */
  featureNames?: FeatureName[];
  /** Pins, area names, grid and legend (see gen/notes.ts). */
  notes?: Notes;
  /** Which entry of "My maps" (io/library.ts) this world is kept in; not written to project files. */
  mapId?: string;
}

/** Everything except the political layer. */
export type NaturalWorld = Omit<World, 'political' | 'title'>;

export function generateWorld(params: MapParams): World {
  const heights = generateHeightmap(params);
  const biomeOverride = new Uint8Array(heights.length).fill(NO_OVERRIDE);
  const natural = deriveNatural(params, heights, biomeOverride, [], []);
  return { ...natural, title: generateTitle(params.seed), political: generatePolitical(natural) };
}

/** An empty ocean to draw continents on by hand. */
export function blankWorld(params: MapParams): World {
  const { width: W, height: H } = params;
  const heights = new Float32Array(W * H);
  // A gently varying sea floor (deeper towards the edges) so the water isn't flat.
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const e = Math.min(x / W, 1 - x / W, y / H, 1 - y / H);
      heights[y * W + x] = -0.1 - (0.5 - Math.min(0.5, e * 2.5)) * 0.8;
    }
  }
  const biomeOverride = new Uint8Array(W * H).fill(NO_OVERRIDE);
  const natural = deriveNatural(params, heights, biomeOverride, [], []);
  return {
    ...natural,
    title: 'Uncharted Realms',
    political: { settlements: [], kingdoms: [], territory: new Int16Array(W * H).fill(-1) },
  };
}

/**
 * A stand-in until the first real world arrives from the worker: it carries
 * the real settings (so the panel and the URL show them) but only an 8×8 empty
 * sea behind them, so making it costs nothing. Building a full-size blank world
 * here ran climate and hydrology on the page and held up the first map by
 * most of a second on a slow phone.
 */
export function placeholderWorld(params: MapParams): World {
  return { ...blankWorld({ ...params, width: 8, height: 8 }), params: { ...params } };
}

/** Climate → hydrology → biomes, all from the heightmap and the user's overrides. */
export function deriveNatural(
  params: MapParams,
  heights: Float32Array,
  biomeOverride: Uint8Array,
  springs: number[],
  lakeSeeds: number[] = [],
  locks?: Uint8Array,
): NaturalWorld {
  const { width: W, height: H } = params;
  const climate = computeClimate(params, heights);
  const hydro = computeHydrology(heights, W, H, climate.precip, params.riverDensity * 3 ** (params.tuning?.rivers ?? 0), springs, {
    autoLakes: params.autoLakes,
    seeds: lakeSeeds,
    depthScale: 2 ** (-1.5 * (params.tuning?.rivers ?? 0)),
  });
  const biome = classifyBiomes(params, heights, climate, hydro, biomeOverride, locks);
  return { params, heights, biomeOverride, springs, lakeSeeds, climate, hydro, biome, ...(locks ? { locks } : {}) };
}

/**
 * Rebuild derived layers after source data changed, keeping the user's
 * settlements and kingdoms (settlements that ended up underwater are dropped).
 */
export function rederiveWorld(world: World): World {
  const natural = deriveNatural(world.params, world.heights, world.biomeOverride, world.springs, world.lakeSeeds ?? [], world.locks);
  return { ...natural, title: world.title, political: retarget(natural, world.political, world.claims, world.fiefClaims), featureNames: world.featureNames, notes: world.notes, mapId: world.mapId, ...(world.sculpt ? { sculpt: world.sculpt } : {}), ...(world.claims ? { claims: world.claims } : {}), ...(world.fiefClaims ? { fiefClaims: world.fiefClaims } : {}) };
}

interface TerritoryMemo {
  sig: string;
  territory: Int16Array;
}
let territoryMemo: TerritoryMemo | null = null;

/** A fingerprint of the numbers in `a` (two 32-bit lanes over its bytes, plus its length). */
function fingerprint(a: ArrayBufferView): string {
  const words = a.byteLength >>> 2;
  const u = a.byteOffset % 4 === 0 ? new Uint32Array(a.buffer, a.byteOffset, words) : new Uint32Array(new Uint8Array(a.buffer, a.byteOffset, a.byteLength).slice().buffer, 0, words);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < u.length; i++) {
    const v = u[i];
    h1 = Math.imul(h1 ^ v, 16777619);
    h2 = Math.imul(h2 + v, 0x85ebca6b) ^ (h2 >>> 13);
  }
  const tail = new Uint8Array(a.buffer, a.byteOffset + words * 4, a.byteLength - words * 4);
  for (let i = 0; i < tail.length; i++) h1 = Math.imul(h1 ^ tail[i], 16777619);
  return `${a.byteLength}:${(h1 >>> 0).toString(36)}:${(h2 >>> 0).toString(36)}`;
}

/**
 * The realms before painted claims are laid over them. It depends only on the ground, the realms and their capitals,
 * so after painting (which changes only claims) it is the same and the expansion need not run again. Anything the
 * expansion reads is fingerprinted, so an edit of the ground, a moved capital or another realm setting always
 * computes it afresh.
 */
function territorySig(natural: NaturalWorld, kingdoms: Political['kingdoms'], settlements: Political['settlements']): string {
  const { width: W, height: H } = natural.params;
  const caps = kingdoms.map((k) => {
    const cap = settlements.find((s) => s.id === k.capital);
    return `${k.id}/${k.capital}/${k.expansion}/${cap ? cap.y * W + cap.x : -1}`;
  });
  const h = natural.hydro;
  return [W, H, h.riverThreshold, caps.join(','), fingerprint(natural.heights), fingerprint(h.water), fingerprint(natural.biome), fingerprint(h.riverId), fingerprint(h.flux)].join('|');
}

const primer = new SliceRunner({ budget: 4 });

function* baseTerritorySteps(natural: NaturalWorld, kingdoms: Political['kingdoms'], settlements: Political['settlements']): Steps<Int16Array> {
  const sig = territorySig(natural, kingdoms, settlements);
  if (territoryMemo && territoryMemo.sig === sig) return territoryMemo.territory.slice();
  yield;
  const territory = yield* computeTerritorySteps(natural, kingdoms, settlements);
  territoryMemo = { sig, territory: territory.slice() };
  return territory;
}

/** Are the realms without painted claims for this ground already known (so the next `retarget` skips working them out)? */
export function territoryReady(natural: NaturalWorld, political: Pick<Political, 'settlements' | 'kingdoms'>): boolean {
  return territoryMemo !== null && territoryMemo.sig === territorySig(natural, political.kingdoms, political.settlements);
}

/**
 * Work out the realms without painted claims in the background (a few ms at a time), so that `retarget` finds them
 * ready when a painting stroke ends. Dropped when `retarget` runs, whatever state it was in.
 */
export function primeTerritory(natural: NaturalWorld, political: Pick<Political, 'settlements' | 'kingdoms'>): void {
  primer.start({ steps: baseTerritorySteps(natural, political.kingdoms, political.settlements), done: () => undefined });
}

/** Recompute territory for the current terrain. */
export function retarget(natural: NaturalWorld, political: Pick<Political, 'settlements' | 'kingdoms' | 'houses'>, claims: Int8Array | undefined = natural.claims, fiefClaims: Int16Array | undefined = natural.fiefClaims): Political {
  const { width: W } = natural.params;
  const settlements = political.settlements.filter((s) => natural.hydro.water[s.y * W + s.x] === LAND);
  const kingdoms = political.kingdoms;
  // A capital the sea has taken passes to its realm's biggest remaining town (else village, fort).
  // A realm with nobody left keeps no seat (capital -1) and no land, instead of pointing at a settlement that is gone.
  const kept = new Set(settlements.map((s) => s.id));
  const rank = { capital: 0, town: 0, village: 1, fort: 2 } as const;
  for (const k of kingdoms) {
    if (k.capital < 0 || kept.has(k.capital)) continue;
    const heir = settlements
      .filter((s) => s.kingdom === k.id && s.kind !== 'capital')
      .sort((a, b) => rank[a.kind] - rank[b.kind] || b.population - a.population || a.id - b.id)[0];
    if (heir) {
      heir.kind = 'capital';
      k.capital = heir.id;
    } else {
      k.capital = -1;
    }
  }
  primer.abort();
  const territory = drain(baseTerritorySteps(natural, kingdoms, settlements));
  applyClaims(territory, claims, natural.hydro.water, kingdoms, settlements, W);
  for (const s of settlements) s.kingdom = territory[s.y * W + s.x];
  return { settlements, kingdoms, territory, ...settleHouses(natural, territory, settlements, kingdoms, political.houses, fiefClaims) };
}

/**
 * The houses for the current realms (made, updated or dropped as the map requires, see `reconcileHouses`) and the
 * land of their fiefs. Run whenever territory or settlements changed.
 */
export function settleHouses(
  natural: Pick<NaturalWorld, 'params' | 'heights' | 'hydro' | 'biome'>,
  territory: Int16Array,
  settlements: Political['settlements'],
  kingdoms: Political['kingdoms'],
  houses: House[] | undefined,
  fiefClaims?: Int16Array,
): { houses: House[]; fiefTerritory: Int16Array } {
  const water = natural.hydro.water;
  const list = reconcileHouses({ params: natural.params, water, territory, settlements, kingdoms }, houses);
  const fiefTerritory = computeFiefs({ params: natural.params, heights: natural.heights, water, biome: natural.biome }, territory, settlements, list, fiefClaims);
  assignTiers({ width: natural.params.width, height: natural.params.height, territory, fief: fiefTerritory, settlements, houses: list });
  return { houses: list, fiefTerritory };
}

const TITLE_FORMS = [
  'The Realms of {n}',
  'The Known World of {n}',
  'Lands of {n}',
  'The {n} Chronicles',
  'Map of {n}',
  'The Continent of {n}',
  'The Shores of {n}',
];

export function generateTitle(seed: string): string {
  const rng = createRng(seed).fork('title');
  const culture = rng.pick(CULTURES.filter((c) => c.id !== 'dark' && !c.manual));
  let name = makeName(culture, rng);
  for (let i = 0; i < 10 && (name.length > 10 || name.length < 4); i++) name = makeName(culture, rng);
  return rng.pick(TITLE_FORMS).replace('{n}', name);
}
