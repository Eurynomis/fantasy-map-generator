import { domainThai, isThaiMap, personName, placeTh, thaiDomain, thaiRank } from '../i18n/mapnames';
import { DIST8, DX8, DY8 } from '../core/grid';
import { createRng, type Rng } from '../core/random';
import { BIOMES } from './biomes';
import { LAND } from './hydrology';
import { cultureById, NameBook } from './names';
import { KM_PER_CELL, type MapParams } from './params';
import type { World } from './world';
import type { Kingdom, Settlement } from './political';
import { GOV_TITLES, governmentOf, TIERS, type Court } from './realm-info';
import { armsOf, cadetArms, type Arms } from './heraldry';

/**
 * Noble houses and fiefs. Every realm is cut into 2–6 fiefs; each is held by one noble house whose
 * seat is a town (the royal house sits in the capital). A house is the fief's single record: its name,
 * its leader, its rank, its arms. The fiefs' land is derived (`computeFiefs`): a walk outwards from each
 * seat inside the realm, with the painted fief borders (`World.fiefClaims`) laid over it.
 *
 * Pure data and maths, no drawing and no DOM: runs in tests, in the worker and on the page.
 */

export interface House {
  /** Unique on the map and never reused or renumbered (painted fief borders point at it). */
  id: number;
  /** The realm that holds the fief (follows the seat if the seat's land changes hands). */
  kingdom: number;
  /** Settlement id of the seat. */
  seat: number;
  /** Family name, shown as "House {name}". */
  name: string;
  /** The Thai family name, when the user wrote one. */
  nameTh?: string;
  /** The current head of the house (given name). */
  leader: string;
  /** The Thai name of the head, when the user wrote one. */
  leaderTh?: string;
  /** The ruling dynasty: seated in the capital, cannot be deleted. */
  royal?: boolean;
  /**
   * Vassal rank, 0 (Duke) … 4 (Baron): an index into the government's five-rank ladder. Royal houses have none.
   * Worked out from the fief's weight (see `assignTiers`) unless `tierSet`.
   */
  tier?: number;
  /** The user chose the rank: it is never changed automatically. */
  tierSet?: boolean;
  /** The fief's own name, when the user gave one (otherwise "{Duchy} of {seat}"). */
  domain?: string;
  /** The Thai name of the fief, when the user wrote one. */
  domainTh?: string;
  /** The house's own arms (otherwise the realm's arms with a difference, see heraldry.ts). */
  arms?: Arms;
  /** Palette index of the house's colour (otherwise worked out from the realm's colour). */
  color?: number;
  /** The user's notes: history, loyalties, enemies. */
  notes?: string;
}

/** The hard ceiling on houses in one realm (what a file may hold); the real limit is `houseCapacity`. */
export const MAX_HOUSES_PER_REALM = 48;
/** The tier a house has until it is worked out: the lowest. */
export const LOWEST_TIER = TIERS - 1;

// ------------------------------------------------------------------ ranks and titles

export function courtOf(k: Pick<Kingdom, 'name' | 'culture' | 'government'>): Court {
  return GOV_TITLES[governmentOf(k)];
}

export function rankTitle(k: Pick<Kingdom, 'name' | 'culture' | 'government'>, h: Pick<House, 'royal' | 'tier'>): string {
  const c = courtOf(k);
  return h.royal ? c.ruler : c.ladder[h.tier ?? LOWEST_TIER];
}

/** "Duke Aldric", "Queen Maren". */
export function leaderLine(k: Pick<Kingdom, 'name' | 'culture' | 'government'>, h: House): string {
  return `${rankTitle(k, h)} ${h.leader}`;
}

export function houseLabel(h: Pick<House, 'name'>): string {
  return `House ${h.name}`;
}

/** The fief's name: the user's, or "{Duchy} of {seat}" (the royal fief: "Crown Lands of {capital}"). */
export function domainName(k: Pick<Kingdom, 'name' | 'culture' | 'government'>, h: House, seat: Pick<Settlement, 'name'> | undefined): string {
  if (h.domain?.trim()) return h.domain.trim();
  const c = courtOf(k);
  const word = h.royal ? c.crown : c.domain[h.tier ?? LOWEST_TIER];
  return seat ? `${word} of ${seat.name}` : word;
}

// ------------------------------------------------------------------ names in the map language

/** The fief's name in Thai: the user's Thai name, else the English one written in Thai by rule. */
export function domainTh(k: Pick<Kingdom, 'name' | 'culture' | 'government'>, h: House, seat: Pick<Settlement, 'name' | 'nameTh'> | undefined): string {
  if (h.domainTh?.trim()) return h.domainTh.trim();
  if (h.domain?.trim()) return thaiDomain(h.domain.trim());
  const c = courtOf(k);
  const word = h.royal ? c.crown : c.domain[h.tier ?? LOWEST_TIER];
  return domainThai(word, seat ? placeTh(seat) : '');
}

/** The fief's name in the map language. */
export function shownDomain(k: Pick<Kingdom, 'name' | 'culture' | 'government'>, h: House, seat: Pick<Settlement, 'name' | 'nameTh'> | undefined): string {
  return isThaiMap() ? domainTh(k, h, seat) : domainName(k, h, seat);
}

/** "Duke Aldric" / ดยุกอัลดริก. */
export function shownLeaderLine(k: Pick<Kingdom, 'name' | 'culture' | 'government'>, h: House): string {
  return isThaiMap() ? `${thaiRank(rankTitle(k, h))} ${personName(h)}` : leaderLine(k, h);
}

/** The rank alone, in the map language. */
export function shownRank(k: Pick<Kingdom, 'name' | 'culture' | 'government'>, h: Pick<House, 'royal' | 'tier'>): string {
  return isThaiMap() ? thaiRank(rankTitle(k, h)) : rankTitle(k, h);
}

// ------------------------------------------------------------------ making houses

/** What the planner needs to know about a map. */
export interface HouseCtx {
  params: MapParams;
  water: Uint8Array;
  territory: Int16Array;
  settlements: Settlement[];
  kingdoms: Kingdom[];
}

function sizeFactor(p: MapParams): number {
  return Math.sqrt((p.width * p.height) / (576 * 384));
}

/** 2–6 fiefs by the realm's land (a Medium-map equivalent of ~4,500 cells per extra fief). */
export function fiefCount(landCells: number, params: MapParams): number {
  const sz = sizeFactor(params);
  return Math.max(2, Math.min(6, 2 + Math.floor(landCells / (sz * sz) / 4500)));
}

function nextHouseId(houses: House[]): number {
  return houses.reduce((m, h) => Math.max(m, h.id), -1) + 1;
}

/** A book of names for houses and their heads, keeping clear of every name already on the map. */
export function houseNameBook(ctx: HouseCtx, houses: House[], rng: Rng): NameBook {
  const book = new NameBook(rng);
  for (const s of ctx.settlements) book.reserve(s.name);
  for (const k of ctx.kingdoms) book.reserve(k.name);
  for (const h of houses) {
    book.reserve(h.name);
    book.reserve(h.leader);
  }
  return book;
}

function makeHouse(k: Kingdom, seat: number, book: NameBook, id: number, extra: Partial<House>): House {
  const culture = cultureById(k.culture);
  const name = book.name(culture);
  const leader = book.name(culture);
  return { id, kingdom: k.id, seat, name, leader, ...extra };
}

/**
 * The royal house plus the fiefs for one realm that has a capital and no houses yet. The royal house holds the
 * capital; the others hold the biggest towns (villages if the realm has too few), kept apart from each other.
 */
export function planRealmHouses(ctx: HouseCtx, k: Kingdom, taken: House[], book: NameBook): House[] {
  const { params, water, territory, settlements } = ctx;
  const cap = settlements.find((s) => s.id === k.capital);
  if (!cap) return [];
  let land = 0;
  for (let c = 0; c < territory.length; c++) if (territory[c] === k.id && water[c] === LAND) land++;
  const want = fiefCount(land, params);
  const out: House[] = [];
  let id = nextHouseId(taken);
  out.push(makeHouse(k, cap.id, book, id++, { royal: true }));
  const seated = new Set([cap.id, ...taken.map((h) => h.seat)]);
  const pool = settlements
    .filter((s) => s.kingdom === k.id && (s.kind === 'town' || s.kind === 'village') && !seated.has(s.id))
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'town' ? -1 : 1) || b.population - a.population || a.id - b.id);
  const chosen: Settlement[] = [];
  // Seats well apart: start at ~0.6 of an even spacing and relax until there are enough.
  const spacing = Math.sqrt(land / want) * 0.6;
  for (let f = 1; f >= 0 && chosen.length < want - 1; f -= 0.25) {
    const min = spacing * f;
    for (const s of pool) {
      if (chosen.length >= want - 1) break;
      if (chosen.includes(s)) continue;
      if ([cap, ...chosen].every((o) => Math.hypot(o.x - s.x, o.y - s.y) >= min)) chosen.push(s);
    }
  }
  // Ranks are worked out from the fiefs' land once it is known (`assignTiers`).
  for (const s of chosen) out.push(makeHouse(k, s.id, book, id++, {}));
  return out;
}

/**
 * Bring the houses in line with the map after anything changed (a town deleted, land painted, a capital moved):
 * - a house follows its seat into whichever realm now owns it;
 * - a house whose seat is gone (deleted, made a fort or a capital, in no realm) takes the nearest free town of its
 *   realm as its new seat, or is dropped when there is none;
 * - every realm with a capital has exactly one royal house, seated in the capital;
 * - a realm with a capital and no houses at all (an old file, a new kingdom) gets a full set.
 * `houses` undefined means "never made" (an old file): every realm gets its set. Existing houses are updated in place.
 */
export function reconcileHouses(ctx: HouseCtx, houses: House[] | undefined): House[] {
  const { settlements, kingdoms } = ctx;
  const byId = new Map(settlements.map((s) => [s.id, s]));
  const list = (houses ?? []).slice().sort((a, b) => a.id - b.id);
  const live: House[] = [];
  const seats = new Set<number>();
  const capitals = new Set(kingdoms.map((k) => k.capital).filter((c) => c >= 0));
  const realmOk = (id: number) => id >= 0 && id < kingdoms.length;

  // Royal houses first: one per realm, in its capital.
  const royal = new Map<number, House>();
  for (const h of list) {
    if (!h.royal || !realmOk(h.kingdom) || royal.has(h.kingdom)) continue;
    const k = kingdoms[h.kingdom];
    if (k.capital < 0 || !byId.has(k.capital)) continue;
    h.seat = k.capital;
    royal.set(h.kingdom, h);
    seats.add(h.seat);
    live.push(h);
  }
  // Everyone else keeps a seat that is still a town or village of a realm and not taken.
  const homeless: House[] = [];
  for (const h of list) {
    if (royal.get(h.kingdom) === h) continue;
    // A second royal house of a realm (or one whose realm has no capital) becomes an ordinary house.
    if (h.royal) {
      delete h.royal;
    }
    const s = byId.get(h.seat);
    const ok = s && s.kingdom >= 0 && (s.kind === 'town' || s.kind === 'village') && !capitals.has(s.id) && !seats.has(s.id);
    if (ok) {
      h.kingdom = s.kingdom;
      seats.add(s.id);
      live.push(h);
    } else if (realmOk(h.kingdom)) homeless.push(h);
  }
  // Re-seat the homeless: the nearest free town (then village) of their realm to where they were.
  for (const h of homeless) {
    const was = byId.get(h.seat);
    const from = was ?? byId.get(kingdoms[h.kingdom].capital) ?? null;
    const pool = settlements
      .filter((s) => s.kingdom === h.kingdom && (s.kind === 'town' || s.kind === 'village') && !capitals.has(s.id) && !seats.has(s.id))
      .sort((a, b) => {
        const da = from ? Math.hypot(a.x - from.x, a.y - from.y) : 0;
        const db = from ? Math.hypot(b.x - from.x, b.y - from.y) : 0;
        return (a.kind === b.kind ? 0 : a.kind === 'town' ? -1 : 1) || da - db || b.population - a.population || a.id - b.id;
      });
    if (!pool.length) continue;
    h.seat = pool[0].id;
    seats.add(h.seat);
    live.push(h);
  }
  // Realms with a capital but nothing else: the full set (or just the royal house when others exist).
  for (const k of kingdoms) {
    if (k.capital < 0 || !byId.has(k.capital) || royal.has(k.id)) continue;
    const mine = live.filter((h) => h.kingdom === k.id);
    const book = houseNameBook(ctx, live, createRng(`${ctx.params.seed}/houses/${k.id}/${nextHouseId(live)}`));
    if (mine.length) {
      // Its royal house is missing (the realm lost its dynasty with a capital, or only had lesser houses): a new dynasty.
      live.push(makeHouse(k, k.capital, book, nextHouseId(live), { royal: true }));
      seats.add(k.capital);
    } else {
      live.push(...planRealmHouses(ctx, k, live, book));
    }
  }
  const out = live.filter((h) => h.seat >= 0);
  out.sort((a, b) => a.id - b.id);
  return out;
}

// ------------------------------------------------------------------ fief land

export interface FiefInput {
  params: MapParams;
  heights: Float32Array;
  water: Uint8Array;
  biome: Uint8Array;
}

/**
 * The land of every fief: per land cell the id of its house, -1 elsewhere. From each seat a walk outwards inside
 * its realm over the same travel costs the realms use (so fief borders follow ridges and rivers too); land the
 * walk cannot reach (another island of the realm) goes to the nearest seat in a straight line. Then the painted
 * borders (`claims`: house id + 1) are laid over it, only where the house's own realm owns the land; a seat's own
 * cell always stays with its house.
 */
export function computeFiefs(input: FiefInput, territory: Int16Array, settlements: Settlement[], houses: House[], claims?: Int16Array): Int16Array {
  const { params, heights, water, biome } = input;
  const { width: W, height: H } = params;
  const N = W * H;
  const fief = new Int16Array(N).fill(-1);
  if (!houses.length) return fief;
  // Dial's bucket queue over whole-number costs (a quarter of a travel-cost unit each): the same walk as the realms'
  // Dijkstra, a good deal faster, since this runs again after every edit of a realm.
  const dist = new Int32Array(N).fill(0x7fffffff);
  const NB = 2048;
  const buckets: number[][] = Array.from({ length: NB }, () => []);
  const biomeCost = Float64Array.from(BIOMES, (b) => b.cost);
  const stepMul = Float64Array.from(DIST8, (d) => d * 4);
  const byId = new Map(settlements.map((s) => [s.id, s]));
  const seatCell = new Map<number, number>();
  const bySeat: House[] = [];
  let pending = 0;
  for (const h of houses) {
    const s = byId.get(h.seat);
    if (!s) continue;
    const c = s.y * W + s.x;
    if (territory[c] !== h.kingdom) continue;
    dist[c] = 0;
    fief[c] = h.id;
    seatCell.set(c, h.id);
    bySeat.push(h);
    buckets[0].push(c);
    pending++;
  }
  for (let d = 0; pending > 0; d++) {
    const bucket = buckets[d % NB];
    while (bucket.length) {
      const c = bucket.pop()!;
      pending--;
      if (dist[c] !== d) continue;
      const owner = territory[c];
      const x = c % W;
      const y = (c - x) / W;
      const hc = heights[c];
      for (let k = 0; k < 8; k++) {
        const nx = x + DX8[k];
        const ny = y + DY8[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        if (territory[n] !== owner || water[n] !== LAND) continue;
        const dh = heights[n] - hc;
        let step = ((biomeCost[biome[n]] + (dh < 0 ? -dh : dh) * 45) * stepMul[k]) | 0;
        if (step < 1) step = 1;
        else if (step >= NB) step = NB - 1;
        const nd = d + step;
        if (nd < dist[n]) {
          dist[n] = nd;
          fief[n] = fief[c];
          buckets[nd % NB].push(n);
          pending++;
        }
      }
    }
  }
  // Land nobody walked to: the nearest seat of the same realm.
  const seatsOf = new Map<number, { x: number; y: number; id: number }[]>();
  for (const h of bySeat) {
    const s = byId.get(h.seat)!;
    let l = seatsOf.get(h.kingdom);
    if (!l) seatsOf.set(h.kingdom, (l = []));
    l.push({ x: s.x, y: s.y, id: h.id });
  }
  for (let c = 0; c < N; c++) {
    if (fief[c] >= 0 || water[c] !== LAND || territory[c] < 0) continue;
    const l = seatsOf.get(territory[c]);
    if (!l) continue;
    const x = c % W;
    const y = (c - x) / W;
    let best = l[0];
    let bd = Infinity;
    for (const s of l) {
      const d = (s.x - x) ** 2 + (s.y - y) ** 2;
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    fief[c] = best.id;
  }
  if (claims && claims.length === N) {
    const realm = new Map(houses.map((h) => [h.id, h.kingdom]));
    for (let c = 0; c < N; c++) {
      const v = claims[c];
      if (v <= 0 || water[c] !== LAND || seatCell.has(c)) continue;
      const k = realm.get(v - 1);
      if (k !== undefined && territory[c] === k) fief[c] = v - 1;
    }
  }
  return fief;
}

/** The house whose fief a cell lies in, or undefined. */
export function houseAt(fief: Int16Array | undefined, houses: House[] | undefined, cell: number): House | undefined {
  const id = fief?.[cell] ?? -1;
  return id >= 0 ? houses?.find((h) => h.id === id) : undefined;
}

/** The arms a house bears: its own, else the royal house bears the realm's, and every other house the realm's with a difference. */
export function houseArms(seed: string, k: Pick<Kingdom, 'id' | 'culture' | 'arms'>, h: Pick<House, 'id' | 'royal' | 'arms'>, coastal = false): Arms {
  if (h.arms) return h.arms;
  const realm = armsOf(seed, k, coastal);
  return h.royal ? realm : cadetArms(realm, `${seed}/house/${h.id}`, k.culture);
}

/** The house's colour on the map: its own, or a step along the palette from the realm's colour. */
export function houseColor(k: Pick<Kingdom, 'color'>, h: Pick<House, 'color' | 'royal' | 'id'>, palette = 10): number {
  if (h.color !== undefined) return h.color % palette;
  return h.royal ? k.color % palette : (k.color + 3 + (h.id % 4)) % palette;
}

export interface FiefStats {
  /** km² of land. */
  area: number;
  towns: number;
  villages: number;
}

/** Land area of every fief in one pass: house id → km². */
export function fiefAreas(world: World): Map<number, number> {
  const fief = world.political.fiefTerritory;
  const out = new Map<number, number>();
  if (!fief) return out;
  const cells = new Map<number, number>();
  for (let c = 0; c < fief.length; c++) if (fief[c] >= 0) cells.set(fief[c], (cells.get(fief[c]) ?? 0) + 1);
  for (const [id, n] of cells) out.set(id, n * KM_PER_CELL * KM_PER_CELL);
  return out;
}

/** How big a fief is and what stands in it. */
export function fiefStats(world: World, houseId: number): FiefStats {
  const fief = world.political.fiefTerritory;
  const { width: W } = world.params;
  let cells = 0;
  if (fief) for (let c = 0; c < fief.length; c++) if (fief[c] === houseId) cells++;
  let towns = 0;
  let villages = 0;
  for (const s of world.political.settlements) {
    if (fief?.[s.y * W + s.x] !== houseId) continue;
    if (s.kind === 'village') villages++;
    else if (s.kind !== 'fort') towns++;
  }
  return { area: cells * KM_PER_CELL * KM_PER_CELL, towns, villages };
}

// ------------------------------------------------------------------ weight, rank and how many houses a realm can hold

/** What a fief holds, and how much it weighs among its realm's fiefs. */
export interface FiefMetrics {
  /** Land cells. */
  cells: number;
  /** People living in its towns, villages and capital. */
  pop: number;
  /** Towns (and the capital) in it. */
  towns: number;
  /** Size of its towns: Σ √population over towns, a quarter of that over villages. */
  townScore: number;
  /** It touches another realm's land. */
  border: boolean;
  /** A fort stands in it. */
  fort: boolean;
  /** 0…1: the mean of its share of the realm's land, people and town size (shares over the houses counted). */
  weight: number;
}

export interface WeightInput {
  width: number;
  height: number;
  territory: Int16Array;
  fief: Int16Array;
  settlements: Settlement[];
  houses: House[];
}

/** Weights of land, people and towns in a fief's weight (they sum to 1). */
const W_AREA = 0.4;
const W_POP = 0.3;
const W_TOWNS = 0.3;

/**
 * The weight of every fief, from its land, its people and the number and size of its towns. Shares are taken over the
 * realm's houses without the royal one (the crown's land is no vassal's rival) unless `withRoyal`. House id → metrics.
 */
export function fiefMetrics(input: WeightInput, withRoyal = false): Map<number, FiefMetrics> {
  const { width: W, height: H, territory, fief, settlements, houses } = input;
  const out = new Map<number, FiefMetrics>();
  for (const h of houses) out.set(h.id, { cells: 0, pop: 0, towns: 0, townScore: 0, border: false, fort: false, weight: 0 });
  for (let c = 0; c < fief.length; c++) {
    const f = fief[c];
    if (f < 0) continue;
    const m = out.get(f);
    if (!m) continue;
    m.cells++;
    if (m.border) continue;
    const t = territory[c];
    const x = c % W;
    if (x > 0 && territory[c - 1] >= 0 && territory[c - 1] !== t) m.border = true;
    else if (x < W - 1 && territory[c + 1] >= 0 && territory[c + 1] !== t) m.border = true;
    else if (c >= W && territory[c - W] >= 0 && territory[c - W] !== t) m.border = true;
    else if (c < (H - 1) * W && territory[c + W] >= 0 && territory[c + W] !== t) m.border = true;
  }
  for (const s of settlements) {
    const f = fief[s.y * W + s.x];
    const m = f >= 0 ? out.get(f) : undefined;
    if (!m) continue;
    if (s.kind === 'fort') {
      m.fort = true;
      continue;
    }
    m.pop += s.population;
    if (s.kind === 'village') m.townScore += 0.25 * Math.sqrt(s.population);
    else {
      m.towns++;
      m.townScore += Math.sqrt(s.population);
    }
  }
  const byRealm = new Map<number, House[]>();
  for (const h of houses) {
    if (h.royal && !withRoyal) continue;
    let l = byRealm.get(h.kingdom);
    if (!l) byRealm.set(h.kingdom, (l = []));
    l.push(h);
  }
  for (const list of byRealm.values()) {
    let cells = 0;
    let pop = 0;
    let score = 0;
    for (const h of list) {
      const m = out.get(h.id)!;
      cells += m.cells;
      pop += m.pop;
      score += m.townScore;
    }
    for (const h of list) {
      const m = out.get(h.id)!;
      m.weight = W_AREA * (cells ? m.cells / cells : 0) + W_POP * (pop ? m.pop / pop : 0) + W_TOWNS * (score ? m.townScore / score : 0);
    }
  }
  return out;
}

/**
 * Give every house whose rank the user has not set a tier by its weight among its realm's vassals: the heaviest are
 * Dukes, the lightest Barons, in between Counts and Viscounts. A Count whose fief borders another realm or holds a fort is a
 * Marquess (the march). A house the user ranked keeps its rank. The royal house has no tier.
 * Ties (same weight) go to the older house, so the result never depends on array order.
 */
export function assignTiers(input: WeightInput): void {
  if (!input.houses.some((h) => !h.royal && !h.tierSet)) return;
  const metrics = fiefMetrics(input);
  const byRealm = new Map<number, House[]>();
  for (const h of input.houses) {
    if (h.royal) {
      delete h.tier;
      continue;
    }
    let l = byRealm.get(h.kingdom);
    if (!l) byRealm.set(h.kingdom, (l = []));
    l.push(h);
  }
  for (const list of byRealm.values()) {
    list.sort((a, b) => metrics.get(b.id)!.weight - metrics.get(a.id)!.weight || a.id - b.id);
    const n = list.length;
    list.forEach((h, i) => {
      if (h.tierSet) return;
      const pos = n > 1 ? i / (n - 1) : 0;
      let tier = pos <= 0.2 ? 0 : pos <= 0.55 ? 2 : pos <= 0.8 ? 3 : 4;
      const m = metrics.get(h.id)!;
      if (tier === 2 && (m.border || m.fort)) tier = 1;
      h.tier = tier;
    });
  }
}

/**
 * How many houses a realm can hold: with its land (about 1 per 1,200 Medium-map cells above four) and its towns (each
 * house sits in one), at most `MAX_HOUSES_PER_REALM`. A big realm has well over twelve.
 */
export function houseCapacity(landCells: number, towns: number, params: MapParams): number {
  const sz = sizeFactor(params);
  const byLand = 4 + Math.floor(landCells / (sz * sz) / 1200);
  return Math.max(2, Math.min(MAX_HOUSES_PER_REALM, byLand, 3 + towns));
}
