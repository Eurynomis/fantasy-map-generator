import { drain, type Steps } from '../core/slices';
import { DIST8, DX8, DY8 } from '../core/grid';
import { MinHeap } from '../core/pqueue';
import { createRng, type Rng } from '../core/random';
import { B, BIOMES, type BiomeId } from './biomes';
import type { Climate } from './climate';
import { LAKE, LAND, OCEAN, type Hydrology } from './hydrology';
import { CULTURES, NameBook, cultureById, type Culture } from './names';
import type { MapParams } from './params';
import type { Arms } from './heraldry';
import type { Government, Role } from './realm-info';
import { assignTiers, computeFiefs, reconcileHouses, type House } from './houses';

export type SettlementKind = 'capital' | 'town' | 'village' | 'fort';

export interface Settlement {
  id: number;
  name: string;
  /** The Thai name, when the user wrote one (otherwise the English name is written in Thai by rule, see i18n/mapnames.ts). */
  nameTh?: string;
  kind: SettlementKind;
  x: number;
  y: number;
  /** Kingdom id, or -1 for free settlements in unclaimed land. */
  kingdom: number;
  port: boolean;
  population: number;
  /** What the place is for (harbour, fortress, market town…), when the user chose it (see realm-info.ts). */
  role?: Role;
  /** The user's notes about the place. */
  notes?: string;
}

export interface Kingdom {
  id: number;
  name: string;
  /** The Thai name, when the user wrote one. */
  nameTh?: string;
  culture: string;
  /** Settlement id of the capital, or -1 if the capital was removed. */
  capital: number;
  /** Index into the style's political palette. */
  color: number;
  /** >1 expands further, <1 stays compact. */
  expansion: number;
  /** Coat of arms, once the user changed it (otherwise made from the seed, see heraldry.ts). */
  arms?: Arms;
  /** Form of government, when the user chose it (otherwise read from the name and culture). */
  government?: Government;
  /** True once the user typed the realm's name themselves: a new government then asks before touching it. */
  nameEdited?: boolean;
  /** The user's notes on the realm's history. */
  notes?: string;
  /** The user's own names for places in this realm, used before generated ones (see names.ts). */
  customNames?: string[];
  /** 'list': take names from customNames in turn; 'similar': make new names that sound like them. */
  nameMode?: 'list' | 'similar';
}

export interface Political {
  settlements: Settlement[];
  kingdoms: Kingdom[];
  /** Kingdom id per cell (also offshore water near its coast), -1 = unclaimed. */
  territory: Int16Array;
  /** Noble houses, one per fief (see houses.ts). Absent on a world that has not been through `retarget` yet. */
  houses?: House[];
  /** House id per land cell (derived from the houses and `World.fiefClaims`), -1 elsewhere. */
  fiefTerritory?: Int16Array;
}

/** The parts of a world the political layer needs. */
export interface PoliticalInput {
  params: MapParams;
  heights: Float32Array;
  climate: Climate;
  hydro: Hydrology;
  biome: Uint8Array;
}

/** Linear size factor relative to the medium map, so densities scale with resolution. */
function sizeFactor(p: MapParams): number {
  return Math.sqrt((p.width * p.height) / (576 * 384));
}

/**
 * Score every land cell for how sensible a place it is for a settlement:
 * habitable biome, fresh water (rivers, more for big rivers and confluences),
 * coast and sheltered bays, lake shores; penalise altitude and steep ground.
 */
export function settlementSuitability(input: PoliticalInput, rng: Rng): Float32Array {
  const { params, heights, hydro, biome } = input;
  const { width: W, height: H } = params;
  const N = W * H;
  const T = hydro.riverThreshold;
  const score = new Float32Array(N).fill(-Infinity);
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const c = y * W + x;
      if (hydro.water[c] !== LAND) continue;
      const b = biome[c] as BiomeId;
      let hab = BIOMES[b].habitability;
      const h = heights[c];
      let oceanAdj = 0;
      let lakeAdj = false;
      let riverAdj = 0;
      let slope = 0;
      for (let k = 0; k < 8; k++) {
        const n = (y + DY8[k]) * W + x + DX8[k];
        const w = hydro.water[n];
        if (w === OCEAN) oceanAdj++;
        else if (w === LAKE) lakeAdj = true;
        else if (hydro.riverId[n] >= 0) riverAdj = Math.max(riverAdj, hydro.flux[n] / T);
        slope = Math.max(slope, Math.abs(heights[n] - h));
      }
      const onRiver = hydro.riverId[c] >= 0 ? hydro.flux[c] / T : 0;
      const river = Math.max(onRiver, riverAdj * 0.8);
      if (river >= 1) {
        // Desert rivers are oases: life concentrates there.
        if (b === B.DESERT || b === B.STEPPE || b === B.SAVANNA) hab = Math.max(hab, 0.65);
      }
      if (hab <= 0.01) continue;
      let s = hab;
      if (river >= 1) s += 0.35 + 0.12 * Math.min(4, Math.log2(river));
      if (oceanAdj > 0) {
        s += 0.3;
        // Sheltered bay: moderate amount of water in a 5×5 window.
        let wcount = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (hydro.water[c + dy * W + dx] === OCEAN) wcount++;
        if (wcount >= 5 && wcount <= 12) s += 0.25;
        // River mouth: best harbours of all.
        if (river >= 2) s += 0.25;
      }
      if (lakeAdj) s += 0.25;
      s -= Math.max(0, h - 0.3) * 1.6;
      s -= slope * 9;
      s += rng.next() * 0.18;
      score[c] = s;
    }
  }
  return score;
}

class SpatialHash {
  private cells = new Map<number, { x: number; y: number }[]>();
  constructor(private size: number) {}
  private key(ix: number, iy: number) {
    return ix * 73856093 + iy * 19349663;
  }
  add(x: number, y: number) {
    const k = this.key(Math.floor(x / this.size), Math.floor(y / this.size));
    let list = this.cells.get(k);
    if (!list) this.cells.set(k, (list = []));
    list.push({ x, y });
  }
  /** True if any stored point is closer than r (r ≤ size). */
  near(x: number, y: number, r: number): boolean {
    const ix = Math.floor(x / this.size);
    const iy = Math.floor(y / this.size);
    const span = Math.ceil(r / this.size);
    for (let dy = -span; dy <= span; dy++) {
      for (let dx = -span; dx <= span; dx++) {
        const list = this.cells.get(this.key(ix + dx, iy + dy));
        if (!list) continue;
        for (const p of list) if ((p.x - x) ** 2 + (p.y - y) ** 2 < r * r) return true;
      }
    }
    return false;
  }
}

/** Pick a culture that fits a capital's surroundings. */
export function cultureFor(input: PoliticalInput, cell: number, rng: Rng): Culture {
  const t = input.climate.temperature[cell];
  const h = input.heights[cell];
  const b = input.biome[cell];
  const w: Record<string, number> = { sylvan: 1, nordic: 1, imperial: 1, desert: 1, eastern: 1, saxon: 1, dwarven: 1, dark: 0.5 };
  if (t < 4) {
    w.nordic += 6;
    w.dwarven += 1;
  }
  if (h > 0.3) {
    w.dwarven += 5;
    w.dark += 1;
  }
  if (b === B.DESERT || b === B.STEPPE || (b === B.SAVANNA && t > 18)) w.desert += 7;
  if (b === B.TEMPERATE_FOREST || b === B.TEMPERATE_RAINFOREST || b === B.TAIGA) w.sylvan += 4;
  if (b === B.TROPICAL_FOREST || b === B.RAINFOREST) {
    w.eastern += 4;
    w.sylvan += 1;
  }
  if (b === B.GRASSLAND) {
    w.saxon += 4;
    w.imperial += 3;
  }
  if (b === B.WETLAND) w.dark += 2;
  if (t > 15 && t < 22) w.imperial += 2;
  const ids = CULTURES.filter((c) => !c.manual).map((c) => c.id);
  return cultureById(rng.weighted(ids, ids.map((id) => w[id] ?? 1)));
}

export function generatePolitical(input: PoliticalInput): Political {
  const { params, hydro } = input;
  const { width: W } = params;
  const rng = createRng(params.seed).fork('political');
  const score = settlementSuitability(input, rng.fork('score'));
  const sz = sizeFactor(params);

  let landCells = 0;
  for (let c = 0; c < hydro.water.length; c++) if (hydro.water[c] === LAND) landCells++;

  const candidates: number[] = [];
  for (let c = 0; c < score.length; c++) if (score[c] > 0.25) candidates.push(c);
  candidates.sort((a, b) => score[b] - score[a]);

  const settlements: Settlement[] = [];
  const hash = new SpatialHash(Math.max(4, 6 * sz));
  const taken = new Set<number>();
  const place = (c: number, kind: SettlementKind) => {
    const x = c % W;
    const y = (c - x) / W;
    hash.add(x, y);
    taken.add(c);
    let port = false;
    for (let k = 0; k < 8; k++) if (hydro.water[(y + DY8[k]) * W + x + DX8[k]] === OCEAN) port = true;
    const q = Math.max(0, score[c]);
    const pop =
      kind === 'capital' ? 30000 + q * 60000 : kind === 'town' ? 3000 + q * 12000 : 150 + q * 1400;
    settlements.push({ id: settlements.length, name: '', kind, x, y, kingdom: -1, port, population: Math.round(pop * rng.range(0.7, 1.3)) });
  };

  // --- capitals: best sites, spread apart ---
  const kingdomCount = Math.max(1, Math.round(params.kingdoms));
  let capDist = Math.sqrt(landCells / kingdomCount) * 0.85;
  const capitals: number[] = [];
  for (let attempt = 0; attempt < 8 && capitals.length < kingdomCount; attempt++) {
    for (const c of candidates) {
      if (capitals.length >= kingdomCount) break;
      if (taken.has(c)) continue;
      const x = c % W;
      const y = (c - x) / W;
      if (capitals.some((o) => (o % W - x) ** 2 + (Math.floor(o / W) - y) ** 2 < capDist * capDist)) continue;
      capitals.push(c);
      place(c, 'capital');
    }
    capDist *= 0.75;
  }

  // --- towns and villages ---
  const density = Math.max(0.1, params.settlementDensity);
  const tiers: [SettlementKind, number, number][] = [
    ['town', Math.round((landCells / 2400) * density), 10 * sz],
    ['village', Math.round((landCells / 1300) * density), 5.5 * sz],
  ];
  for (const [kind, count, minDist] of tiers) {
    let placed = 0;
    for (const c of candidates) {
      if (placed >= count) break;
      if (taken.has(c)) continue;
      const x = c % W;
      const y = (c - x) / W;
      if (hash.near(x, y, minDist)) continue;
      place(c, kind);
      placed++;
    }
  }

  // --- kingdoms ---
  const kingdoms: Kingdom[] = capitals.map((c, i) => ({
    id: i,
    name: '',
    culture: cultureFor(input, c, rng).id,
    capital: settlements.find((s) => s.y * W + s.x === c)!.id,
    color: 0,
    expansion: rng.range(0.8, 1.25),
  }));

  const travel = new Float64Array(W * params.height);
  const territory = computeTerritory(input, kingdoms, settlements, travel);
  assignColors(kingdoms, territory, W, params.height);

  // --- names ---
  const book = new NameBook(rng.fork('names'));
  const area = new Map<number, number>();
  for (let c = 0; c < territory.length; c++) {
    if (territory[c] >= 0 && hydro.water[c] === LAND) area.set(territory[c], (area.get(territory[c]) ?? 0) + 1);
  }
  const byArea = [...kingdoms].sort((a, b) => (area.get(b.id) ?? 0) - (area.get(a.id) ?? 0));
  byArea.forEach((k, rank) => {
    const culture = cultureById(k.culture);
    const size = rank < Math.ceil(kingdoms.length / 4) ? 'large' : rank >= Math.floor((kingdoms.length * 2) / 3) ? 'small' : 'medium';
    k.name = book.stateName(culture, book.name(culture), size);
  });
  for (const s of settlements) {
    const c = s.y * W + s.x;
    s.kingdom = territory[c];
    const culture = s.kingdom >= 0 ? cultureById(kingdoms[s.kingdom].culture) : cultureFor(input, c, rng);
    s.name = book.name(culture);
  }

  // --- forts, named last so every other name stays as it was before forts existed ---
  for (const f of placeForts(input, settlements, territory, travel, rng.fork('forts'))) {
    const c = f.y * W + f.x;
    const culture = f.kingdom >= 0 ? cultureById(kingdoms[f.kingdom].culture) : cultureFor(input, c, rng);
    f.name = `Fort ${book.name(culture)}`;
    settlements.push(f);
  }

  // --- noble houses and fiefs: their own random streams (see houses.ts), after everything else is settled ---
  const houseCtx = { params, water: hydro.water, territory, settlements, kingdoms };
  const houses = reconcileHouses(houseCtx, undefined);
  const fiefTerritory = computeFiefs({ params, heights: input.heights, water: hydro.water, biome: input.biome }, territory, settlements, houses);
  assignTiers({ width: params.width, height: params.height, territory, fief: fiefTerritory, settlements, houses });
  return { settlements, kingdoms, territory, houses, fiefTerritory };
}

/**
 * Forts guard the way between neighbouring realms: where the cheapest route
 * from one capital to the other crosses their border (in mountains that is
 * the pass). One per pair of neighbours, a second on a long border if its
 * best crossing is far from the first. Never on water, never crowding a town.
 */
export function placeForts(
  input: PoliticalInput,
  settlements: Settlement[],
  territory: Int16Array,
  travel: Float64Array,
  rng: Rng,
): Settlement[] {
  const { params, hydro } = input;
  const { width: W, height: H } = params;
  const sz = sizeFactor(params);
  const gap = 6 * sz;
  // Best crossing per pair of realms: cost from one capital to the border plus from the other.
  const pairs = new Map<string, { cells: [number, number][] }>();
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const c = y * W + x;
      const a = territory[c];
      if (a < 0 || hydro.water[c] !== LAND || hydro.riverId[c] >= 0) continue;
      for (let k = 0; k < 4; k++) {
        const n = (y + DY8[k]) * W + x + DX8[k];
        const b = territory[n];
        if (b < 0 || b === a || hydro.water[n] !== LAND) continue;
        const key = a < b ? `${a}/${b}` : `${b}/${a}`;
        let e = pairs.get(key);
        if (!e) pairs.set(key, (e = { cells: [] }));
        e.cells.push([c, travel[c] + travel[n]]);
      }
    }
  }
  const forts: Settlement[] = [];
  // Clear of every settlement, and well apart from other forts (one guards each way through).
  const clear = (x: number, y: number) =>
    settlements.every((s) => (s.x - x) ** 2 + (s.y - y) ** 2 >= gap * gap) && forts.every((s) => (s.x - x) ** 2 + (s.y - y) ** 2 >= (24 * sz) ** 2);
  let id = settlements.reduce((m, s) => Math.max(m, s.id), -1) + 1;
  for (const key of [...pairs.keys()].sort()) {
    const cells = pairs.get(key)!.cells;
    // Too short a border (a corner touching) needs no fort.
    if (cells.length < 12 * sz) continue;
    cells.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
    const want = cells.length > 140 * sz ? 2 : 1;
    let placed = 0;
    for (const [c] of cells) {
      if (placed >= want) break;
      const x = c % W;
      const y = (c - x) / W;
      if (!clear(x, y)) continue;
      placed++;
      forts.push({ id: id++, name: '', kind: 'fort', x, y, kingdom: territory[c], port: false, population: Math.round(rng.range(120, 600)) });
    }
  }
  return forts;
}

/**
 * Grow kingdoms from their capitals with a multi-source Dijkstra over travel
 * cost: hard biomes, climbing, wide rivers and sea crossings are expensive,
 * so borders settle along mountain ridges, rivers and straits. Land too far
 * from any capital stays unclaimed.
 */
export function computeTerritory(input: PoliticalInput, kingdoms: Kingdom[], settlements: Settlement[], costOut?: Float64Array): Int16Array {
  return drain(computeTerritorySteps(input, kingdoms, settlements, costOut));
}

/** `computeTerritory` with a `yield` every few thousand cells, so it can run in slices beside the page. */
export function* computeTerritorySteps(input: PoliticalInput, kingdoms: Kingdom[], settlements: Settlement[], costOut?: Float64Array): Steps<Int16Array> {
  const { params, heights, hydro, biome } = input;
  const { width: W, height: H } = params;
  const N = W * H;
  const territory = new Int16Array(N).fill(-1);
  const cost = new Float64Array(N).fill(Infinity);
  const heap = new MinHeap(4096);
  const sz = sizeFactor(params);
  const maxCost = 130 * sz;
  const T = hydro.riverThreshold;

  for (const k of kingdoms) {
    const cap = settlements.find((s) => s.id === k.capital);
    if (!cap) continue;
    const c = cap.y * W + cap.x;
    cost[c] = 0;
    territory[c] = k.id;
    heap.push(c, 0);
  }
  const expansion = kingdoms.map((k) => k.expansion);

  let pops = 0;
  while (heap.size) {
    if ((++pops & 16383) === 0) yield;
    const pc = heap.peekPriority();
    const c = heap.pop();
    if (pc > cost[c]) continue;
    const owner = territory[c];
    const x = c % W;
    const y = (c - x) / W;
    const fromWater = hydro.water[c] !== LAND;
    for (let k = 0; k < 8; k++) {
      const nx = x + DX8[k];
      const ny = y + DY8[k];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      const w = hydro.water[n];
      let step: number;
      if (w === OCEAN) {
        if (heights[n] < -0.3) continue; // open ocean is a hard border
        step = 7;
      } else if (w === LAKE) {
        step = 3;
      } else {
        step = BIOMES[biome[n]].cost + Math.abs(heights[n] - heights[c]) * 45;
        const f = hydro.riverId[n] >= 0 ? hydro.flux[n] / T : 0;
        if (f > 6) step += 2.5; // big rivers make natural borders
        if (fromWater) step += 4; // landing on a far shore
      }
      const nc = cost[c] + (step * DIST8[k]) / expansion[owner];
      if (nc < cost[n] && nc < maxCost) {
        cost[n] = nc;
        territory[n] = owner;
        heap.push(n, nc);
      }
    }
  }
  if (costOut) costOut.set(cost);
  return territory;
}

/**
 * Borders the user painted win over the computed ones. `claims` per cell: 0 = computed,
 * -1 = no owner, k+1 = realm k. Only dry land is touched, a claim for a realm that no
 * longer exists is ignored, and a capital's own cell always stays its realm's.
 */
export function applyClaims(territory: Int16Array, claims: Int8Array | undefined, water: Uint8Array, kingdoms: Kingdom[], settlements: Settlement[], W: number): void {
  if (!claims || claims.length !== territory.length) return;
  const seat = new Set<number>();
  for (const k of kingdoms) {
    const cap = settlements.find((s) => s.id === k.capital);
    if (cap) seat.add(cap.y * W + cap.x);
  }
  for (let c = 0; c < claims.length; c++) {
    const v = claims[c];
    if (v === 0 || water[c] !== LAND || seat.has(c)) continue;
    if (v === -1) territory[c] = -1;
    else if (v - 1 < kingdoms.length) territory[c] = v - 1;
  }
}

/** Greedy graph colouring so neighbouring kingdoms never share a colour. */
export function assignColors(kingdoms: Kingdom[], territory: Int16Array, W: number, H: number, paletteSize = 10): void {
  const adj = kingdoms.map(() => new Set<number>());
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const a = territory[y * W + x];
      if (a < 0) continue;
      if (x + 1 < W) {
        const b = territory[y * W + x + 1];
        if (b >= 0 && b !== a) {
          adj[a].add(b);
          adj[b].add(a);
        }
      }
      if (y + 1 < H) {
        const b = territory[(y + 1) * W + x];
        if (b >= 0 && b !== a) {
          adj[a].add(b);
          adj[b].add(a);
        }
      }
    }
  }
  const used = new Array(paletteSize).fill(0);
  const order = [...kingdoms].sort((a, b) => adj[b.id].size - adj[a.id].size);
  const assigned = new Map<number, number>();
  for (const k of order) {
    const banned = new Set([...adj[k.id]].map((n) => assigned.get(n)).filter((v) => v !== undefined));
    let best = 0;
    let bestUse = Infinity;
    for (let i = 0; i < paletteSize; i++) {
      if (banned.has(i)) continue;
      // Prefer the least-used colour; ties broken by id spread.
      const u = used[i] * 100 + ((i * 7 + k.id * 3) % paletteSize);
      if (u < bestUse) {
        bestUse = u;
        best = i;
      }
    }
    assigned.set(k.id, best);
    used[best]++;
    k.color = best;
  }
}
