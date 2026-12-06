import { DX4, DY4 } from '../core/grid';
import { createRng, type Rng } from '../core/random';
import { LAND } from '../gen/hydrology';
import { cultureById, NameBook } from '../gen/names';
import { fiefMetrics, houseCapacity, houseNameBook, LOWEST_TIER, type House } from '../gen/houses';
import { cultureFor, generatePolitical, type Kingdom, type Settlement, type SettlementKind } from '../gen/political';
import { MAX_REALMS, MAX_SETTLEMENTS } from '../gen/limits';
import { retarget, type World } from '../gen/world';

/**
 * Edits to settlements and kingdoms. They mutate `world.political` in place
 * and recompute territory where borders can change. Callers wrap them in an
 * undoable history entry.
 */

let editCounter = 0;
function editRng(world: World): Rng {
  return createRng(`${world.params.seed}/edit/${Date.now()}/${editCounter++}`);
}

function nameBook(world: World): NameBook {
  const book = new NameBook(editRng(world));
  for (const s of world.political.settlements) book.reserve(s.name);
  for (const k of world.political.kingdoms) book.reserve(k.name);
  return book;
}

function nextSettlementId(world: World): number {
  return world.political.settlements.reduce((m, s) => Math.max(m, s.id), -1) + 1;
}

export function findSettlement(world: World, id: number): Settlement | undefined {
  return world.political.settlements.find((s) => s.id === id);
}

/** A new name in a realm's language: from the user's own list when it has one, else from its culture. */
function realmName(book: NameBook, kingdom: Kingdom): string {
  if (kingdom.customNames?.length) {
    const n = book.custom(kingdom.customNames, kingdom.nameMode);
    if (n) return n;
  }
  return book.name(cultureById(kingdom.culture));
}

/** Generate a name that fits whoever owns `cell`. */
export function suggestName(world: World, cell: number): string {
  const k = world.political.territory[cell];
  const kingdom = k >= 0 ? world.political.kingdoms[k] : undefined;
  if (kingdom) return realmName(nameBook(world), kingdom);
  return nameBook(world).name(cultureFor(world, cell, editRng(world)));
}

export function suggestKingdomName(world: World, kingdom: Kingdom): string {
  const culture = cultureById(kingdom.culture);
  const book = nameBook(world);
  return book.stateName(culture, realmName(book, kingdom), 'medium');
}

/**
 * Give every town, village and fort of a realm a new name in its language
 * (after its culture or name list changed). Forts stay "Fort …". Returns how
 * many were renamed.
 */
export function renameRealmPlaces(world: World, kingdomId: number): number {
  const kingdom = world.political.kingdoms[kingdomId];
  if (!kingdom) return 0;
  const own = world.political.settlements.filter((s) => s.kingdom === kingdomId);
  const book = new NameBook(editRng(world));
  // Keep clear of every other name on the map, but not of the names being replaced.
  for (const s of world.political.settlements) if (s.kingdom !== kingdomId) book.reserve(s.name);
  for (const k of world.political.kingdoms) book.reserve(k.name);
  // In list mode the list is used in order: the capital gets the first name.
  own.sort((a, b) => rank(a) - rank(b) || a.id - b.id);
  for (const s of own) {
    const n = realmName(book, kingdom);
    s.name = s.kind === 'fort' ? `Fort ${n}` : n;
  }
  return own.length;
}

/** A few names the realm would give new places now (a preview: nothing is changed). */
export function sampleRealmNames(world: World, kingdom: Kingdom, n = 5): string[] {
  const book = nameBook(world);
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(realmName(book, kingdom));
  return out;
}

const rank = (s: Settlement) => (s.kind === 'capital' ? 0 : s.kind === 'town' ? 1 : s.kind === 'fort' ? 3 : 2);

/** Add a settlement on a land cell. Returns it, or null if the cell is water (or the map already holds as many as it can). */
export function addSettlement(world: World, x: number, y: number, kind: Exclude<SettlementKind, 'capital'>): Settlement | null {
  const { width: W } = world.params;
  x = Math.round(x);
  y = Math.round(y);
  const c = y * W + x;
  if (x < 0 || y < 0 || x >= W || y >= world.params.height || world.hydro.water[c] !== LAND) return null;
  if (world.political.settlements.length >= MAX_SETTLEMENTS) return null;
  const s: Settlement = {
    id: nextSettlementId(world),
    name: kind === 'fort' ? `Fort ${suggestName(world, c)}` : suggestName(world, c),
    kind,
    x,
    y,
    kingdom: world.political.territory[c],
    port: false,
    population: kind === 'town' ? 6000 : kind === 'fort' ? 300 : 600,
  };
  world.political.settlements.push(s);
  return s;
}

/** Move a settlement; returns false if the target is water. Capitals drag their borders along. */
export function moveSettlement(world: World, id: number, x: number, y: number): boolean {
  const s = findSettlement(world, id);
  const { width: W, height: H } = world.params;
  x = Math.round(x);
  y = Math.round(y);
  if (!s || x < 0 || y < 0 || x >= W || y >= H || world.hydro.water[y * W + x] !== LAND) return false;
  s.x = x;
  s.y = y;
  // The town now stands in whichever realm owns the ground it was dropped on (a capital's borders are worked out by the caller).
  s.kingdom = world.political.territory[y * W + x];
  return true;
}

/** Recompute territory and kingdom membership after structural changes. */
export function refreshTerritory(world: World): void {
  world.political = retarget(world, world.political);
}

/** Delete a settlement. Deleting a capital promotes the kingdom's largest town, or dissolves the kingdom. */
export function deleteSettlement(world: World, id: number): void {
  const pol = world.political;
  const s = findSettlement(world, id);
  if (!s) return;
  pol.settlements = pol.settlements.filter((o) => o.id !== id);
  if (s.kind === 'capital') {
    const k = pol.kingdoms.find((kk) => kk.capital === id);
    if (k) {
      const heir = heirOf(world, k.id, id);
      if (heir) {
        heir.kind = 'capital';
        k.capital = heir.id;
      } else {
        removeKingdom(world, k.id);
      }
    }
  }
  refreshTerritory(world);
}

const HEIR_RANK = { capital: 0, town: 0, village: 1, fort: 2 } as const;

/** Who takes over a realm's seat: its biggest town, else its biggest village, a fort only as a last resort. */
function heirOf(world: World, kingdom: number, not: number): Settlement | undefined {
  return world.political.settlements
    .filter((o) => o.kingdom === kingdom && o.id !== not && o.kind !== 'capital')
    .sort((a, b) => HEIR_RANK[a.kind] - HEIR_RANK[b.kind] || b.population - a.population)[0];
}

/** Change a settlement's rank. Making a settlement a capital moves its kingdom's capital (or founds a kingdom). */
export function setSettlementKind(world: World, id: number, kind: SettlementKind): void {
  const s = findSettlement(world, id);
  if (!s || s.kind === kind) return;
  const pol = world.political;
  if (kind === 'capital') {
    const k = s.kingdom >= 0 ? pol.kingdoms[s.kingdom] : undefined;
    if (k) {
      const old = findSettlement(world, k.capital);
      if (old) old.kind = 'town';
      k.capital = s.id;
      s.kind = 'capital';
      refreshTerritory(world);
    } else {
      foundKingdom(world, id);
    }
    return;
  }
  if (s.kind === 'capital') {
    // Demoting a capital: promote someone else or dissolve the kingdom.
    const k = pol.kingdoms.find((kk) => kk.capital === s.id);
    s.kind = kind;
    if (k) {
      const heir = heirOf(world, k.id, s.id);
      if (heir) {
        heir.kind = 'capital';
        k.capital = heir.id;
      } else {
        removeKingdom(world, k.id);
      }
    }
    refreshTerritory(world);
    return;
  }
  s.kind = kind;
  // A house's seat must be a town or a village: made a fort, it has to move (and the fiefs follow).
  if (kind === 'fort' && (pol.houses ?? []).some((h) => h.seat === s.id)) refreshTerritory(world);
}

/** Make a settlement the capital of a brand-new kingdom (null when there is no such settlement, or the map holds `MAX_REALMS` already). */
export function foundKingdom(world: World, settlementId: number): Kingdom | null {
  const s = findSettlement(world, settlementId);
  if (!s) return null;
  const pol = world.political;
  if (s.kind !== 'capital' && pol.kingdoms.length >= MAX_REALMS) return null;
  const { width: W } = world.params;
  // If it was the capital of another kingdom, that kingdom needs a new capital first.
  if (s.kind === 'capital') return pol.kingdoms.find((k) => k.capital === s.id) ?? null;
  const rng = editRng(world);
  const culture = cultureFor(world, s.y * W + s.x, rng);
  const book = nameBook(world);
  const k: Kingdom = {
    id: pol.kingdoms.length,
    name: book.stateName(culture, book.name(culture), 'medium'),
    culture: culture.id,
    capital: s.id,
    color: 0,
    expansion: rng.range(0.9, 1.2),
  };
  s.kind = 'capital';
  s.population = Math.max(s.population, 25000);
  pol.kingdoms.push(k);
  refreshTerritory(world);
  k.color = freeColor(world, k.id);
  return k;
}

/** Dissolve a kingdom: its capital becomes a town and its land unclaimed (or absorbed by neighbours). */
export function deleteKingdom(world: World, kingdomId: number): void {
  const k = world.political.kingdoms[kingdomId];
  if (!k) return;
  const cap = findSettlement(world, k.capital);
  if (cap) cap.kind = 'town';
  removeKingdom(world, kingdomId);
  refreshTerritory(world);
}

/** Dissolve every realm that has no capital (nothing of it is left on land), then recompute borders. */
export function dissolveSeatlessRealms(world: World): void {
  const seatless = world.political.kingdoms.filter((k) => k.capital < 0 || !findSettlement(world, k.capital)).map((k) => k.id);
  if (!seatless.length) return;
  for (const id of seatless.sort((a, b) => b - a)) removeKingdom(world, id);
  refreshTerritory(world);
}

function removeKingdom(world: World, kingdomId: number): void {
  const pol = world.political;
  // Painted borders follow the renumbering: the removed realm's paint goes back to "worked out".
  const claims = world.claims;
  if (claims) {
    for (let i = 0; i < claims.length; i++) {
      const v = claims[i];
      if (v > 0) claims[i] = v - 1 === kingdomId ? 0 : v - 1 > kingdomId ? v - 1 : v;
    }
    if (!claims.some((v) => v)) world.claims = undefined;
  }
  pol.kingdoms = pol.kingdoms.filter((k) => k.id !== kingdomId);
  // Kingdom ids are array indices: renumber and fix references.
  const remap = new Map<number, number>();
  pol.kingdoms.forEach((k, i) => {
    remap.set(k.id, i);
    k.id = i;
  });
  // The dissolved realm's houses go with it (and the fief borders painted for them); the others follow the renumbering.
  if (pol.houses) {
    const gone = new Set(pol.houses.filter((h) => h.kingdom === kingdomId).map((h) => h.id));
    forgetFiefClaims(world, gone);
    pol.houses = pol.houses.filter((h) => !gone.has(h.id));
    for (const h of pol.houses) h.kingdom = remap.get(h.kingdom) ?? -1;
  }
  for (const s of pol.settlements) s.kingdom = s.kingdom >= 0 ? (remap.get(s.kingdom) ?? -1) : -1;
}

/** Pick the least-used palette colour that no neighbour of this kingdom uses. */
export function freeColor(world: World, kingdomId: number, paletteSize = 10): number {
  const { width: W, height: H } = world.params;
  const t = world.political.territory;
  const banned = new Set<number>();
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (t[y * W + x] !== kingdomId) continue;
      for (let d = 0; d < 4; d++) {
        const nx = x + DX4[d];
        const ny = y + DY4[d];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const o = t[ny * W + nx];
        if (o >= 0 && o !== kingdomId) banned.add(world.political.kingdoms[o].color);
      }
    }
  }
  const used = new Array(paletteSize).fill(0);
  for (const k of world.political.kingdoms) if (k.id !== kingdomId) used[k.color % paletteSize]++;
  let best = 0;
  for (let i = 0; i < paletteSize; i++) {
    if (banned.has(i)) continue;
    if (banned.has(best) || used[i] < used[best]) best = i;
  }
  return best;
}

/** Throw away all settlements and kingdoms and generate fresh ones on the current terrain. */
export function rerollRealms(world: World, variant: number): void {
  const params = { ...world.params, seed: `${world.params.seed}#realms${variant}` };
  world.political = generatePolitical({ ...world, params });
  // New realms are not the old ones: painted borders would point at the wrong realms.
  world.claims = undefined;
  world.fiefClaims = undefined;
}

/** Are there borders the user painted? */
export function hasPaintedBorders(world: World): boolean {
  return !!world.claims?.some((v) => v);
}

/**
 * Paint a round dab of border: dry land within `radius` cells of (cx, cy) goes to realm `owner`
 * (-1: no owner). A capital's own cell is never taken. Updates `world.claims` and, for the picture
 * while dragging, `territory` in place (the stroke's end works borders out properly). Returns the
 * cells it changed and whether a capital was in the way.
 */
export function paintClaims(world: World, cx: number, cy: number, radius: number, owner: number): { cells: number[]; skippedCapital: boolean } {
  const { width: W, height: H } = world.params;
  const N = W * H;
  if (!world.claims || world.claims.length !== N) world.claims = new Int8Array(N);
  const claims = world.claims;
  const value = owner < 0 ? -1 : owner + 1;
  const seat = new Set<number>();
  for (const k of world.political.kingdoms) {
    const cap = findSettlement(world, k.capital);
    if (cap) seat.add(cap.y * W + cap.x);
  }
  const r = Math.max(0.5, radius);
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(W - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(H - 1, Math.ceil(cy + r));
  let skipped = false;
  const cells: number[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (Math.hypot(x - cx, y - cy) > r) continue;
      const c = y * W + x;
      if (world.hydro.water[c] !== LAND) continue;
      if (seat.has(c)) {
        skipped = true;
        continue;
      }
      if (claims[c] === value) continue;
      claims[c] = value;
      world.political.territory[c] = owner;
      cells.push(c);
    }
  }
  return { cells, skippedCapital: skipped };
}

/** Forget every painted border: the realms' borders are worked out from the terrain again. */
export function resetClaims(world: World): void {
  world.claims = undefined;
  refreshTerritory(world);
}

// ------------------------------------------------------------------ noble houses and fiefs

export function findHouse(world: World, id: number): House | undefined {
  return world.political.houses?.find((h) => h.id === id);
}

/** Houses of a realm, the royal house first, then by rank and name. */
export function realmHouses(world: World, kingdomId: number): House[] {
  return (world.political.houses ?? [])
    .filter((h) => h.kingdom === kingdomId)
    .sort((a, b) => Number(!!b.royal) - Number(!!a.royal) || (a.tier ?? LOWEST_TIER) - (b.tier ?? LOWEST_TIER) || a.name.localeCompare(b.name));
}

/** The settlements of a realm that no house holds yet and that can be a seat: towns first, then villages, biggest first. */
export function freeSeats(world: World, kingdomId: number): Settlement[] {
  const taken = new Set((world.political.houses ?? []).map((h) => h.seat));
  return world.political.settlements
    .filter((s) => s.kingdom === kingdomId && (s.kind === 'town' || s.kind === 'village') && !taken.has(s.id))
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'town' ? -1 : 1) || b.population - a.population || a.id - b.id);
}

/** Forget painted fief borders that point at houses that are gone (so the paint does not linger unseen). */
function forgetFiefClaims(world: World, gone: Set<number>): void {
  const fc = world.fiefClaims;
  if (!fc || !gone.size) return;
  for (let i = 0; i < fc.length; i++) if (fc[i] > 0 && gone.has(fc[i] - 1)) fc[i] = 0;
  if (!fc.some((v) => v)) world.fiefClaims = undefined;
}

/** Land cells and towns of a realm: what its house capacity is worked out from. */
function realmSize(world: World, kingdomId: number): { land: number; towns: number } {
  const { territory } = world.political;
  const water = world.hydro.water;
  let land = 0;
  for (let c = 0; c < territory.length; c++) if (territory[c] === kingdomId && water[c] === LAND) land++;
  const towns = world.political.settlements.filter((s) => s.kingdom === kingdomId && (s.kind === 'town' || s.kind === 'capital')).length;
  return { land, towns };
}

/** How many houses the realm can hold now (see `houseCapacity`). */
export function realmHouseCapacity(world: World, kingdomId: number): number {
  const { land, towns } = realmSize(world, kingdomId);
  return houseCapacity(land, towns, world.params);
}

export type HousePlan = { ok: true; seat: Settlement; donor: House } | { ok: false; reason: string };

/**
 * Where a new house would go, or why it cannot. The new fief is carved out of the realm's biggest fief (by land,
 * people and towns) that still has a town holding no fief; its seat is the biggest such town there, so the new fief
 * always has a town of its own and not just a village or empty ground.
 */
export function planAddHouse(world: World, kingdomId: number): HousePlan {
  const k = world.political.kingdoms[kingdomId];
  const fief = world.political.fiefTerritory;
  if (!k || !fief) return { ok: false, reason: 'This realm has no land to divide' };
  const houses = world.political.houses ?? [];
  const mine = houses.filter((h) => h.kingdom === kingdomId);
  if (!mine.length) return { ok: false, reason: 'This realm has no land to divide' };
  const { width: W, height: H } = world.params;
  const taken = new Set(houses.map((h) => h.seat));
  const free = world.political.settlements.filter((s) => s.kingdom === kingdomId && s.kind === 'town' && !taken.has(s.id));
  if (!free.length) return { ok: false, reason: 'No town of this realm is free to seat a new house: every town already holds a fief' };
  const cap = realmHouseCapacity(world, kingdomId);
  if (mine.length >= cap) return { ok: false, reason: `A realm of this size has room for at most ${cap} houses` };
  const metrics = fiefMetrics({ width: W, height: H, territory: world.political.territory, fief, settlements: world.political.settlements, houses: mine }, true);
  const byDonor = new Map<number, Settlement[]>();
  for (const s of free) {
    const f = fief[s.y * W + s.x];
    if (f < 0 || !metrics.has(f)) continue;
    let l = byDonor.get(f);
    if (!l) byDonor.set(f, (l = []));
    l.push(s);
  }
  const donors = [...byDonor.keys()].sort((a, b) => metrics.get(b)!.weight - metrics.get(a)!.weight || a - b);
  if (!donors.length) return { ok: false, reason: 'The free towns of this realm lie outside every fief, so there is no fief to divide' };
  const donor = mine.find((h) => h.id === donors[0])!;
  const seat = byDonor.get(donor.id)!.sort((a, b) => b.population - a.population || a.id - b.id)[0];
  return { ok: true, seat, donor };
}

/** How many vassal houses of the realm have a rank the user set (the ones "all automatic" would change). */
export function manualRankCount(world: World, kingdomId: number): number {
  return (world.political.houses ?? []).filter((h) => h.kingdom === kingdomId && !h.royal && h.tierSet).length;
}

/**
 * Hand every vassal house of a realm back to automatic rank: the ranks are worked out again from the weight of each fief
 * (Duke heaviest … Baron lightest) and nothing the user set stays. Returns how many houses were on a manual rank.
 */
export function autoRanks(world: World, kingdomId: number): number {
  const set = (world.political.houses ?? []).filter((h) => h.kingdom === kingdomId && !h.royal && h.tierSet);
  if (!set.length) return 0;
  for (const h of set) delete h.tierSet;
  refreshTerritory(world); // retarget runs assignTiers over every house without a manual rank
  return set.length;
}

/**
 * Found a new fief in a realm (see `planAddHouse`): a new house seated at the biggest free town of the realm's biggest
 * divisible fief, with a rank by the weight of the land it gets. Null (nothing changed) when the plan says no.
 * Recomputes the fiefs.
 */
export function addHouse(world: World, kingdomId: number): House | null {
  const plan = planAddHouse(world, kingdomId);
  if (!plan.ok) return null;
  const k = world.political.kingdoms[kingdomId];
  const houses = (world.political.houses ??= []);
  const book = houseNameBook({ params: world.params, water: world.hydro.water, territory: world.political.territory, settlements: world.political.settlements, kingdoms: world.political.kingdoms }, houses, editRng(world));
  const culture = cultureById(k.culture);
  const h: House = { id: houses.reduce((m, o) => Math.max(m, o.id), -1) + 1, kingdom: kingdomId, seat: plan.seat.id, name: book.name(culture), leader: book.name(culture) };
  houses.push(h);
  refreshTerritory(world);
  // The new fief is walked out from its seat, so it can take in a bigger free town of a neighbouring fief: the seat
  // is the biggest town of its own fief, so move it there (a few tries; each move only ever picks a bigger town).
  const { width: W } = world.params;
  for (let i = 0; i < 3; i++) {
    const fief = world.political.fiefTerritory!;
    const taken = new Set(houses.map((o) => o.seat));
    const own = world.political.settlements.find((s) => s.id === h.seat)!;
    const bigger = world.political.settlements
      .filter((s) => s.kingdom === kingdomId && s.kind === 'town' && !taken.has(s.id) && fief[s.y * W + s.x] === h.id && s.population > own.population)
      .sort((a, b) => b.population - a.population || a.id - b.id)[0];
    if (!bigger) break;
    h.seat = bigger.id;
    refreshTerritory(world);
  }
  return h;
}

/** Dissolve a house: its land passes to the neighbouring fiefs. The royal house cannot be dissolved. */
export function deleteHouse(world: World, id: number): boolean {
  const h = findHouse(world, id);
  if (!h || h.royal) return false;
  forgetFiefClaims(world, new Set([id]));
  world.political.houses = world.political.houses!.filter((o) => o.id !== id);
  refreshTerritory(world);
  return true;
}

/** Whether a settlement can change fief: not a house's seat (a seat is the heart of its own fief). */
export function canMoveToFief(world: World, settlementId: number, houseId: number): boolean {
  const s = findSettlement(world, settlementId);
  const h = findHouse(world, houseId);
  if (!s || !h || s.kingdom !== h.kingdom) return false;
  return !(world.political.houses ?? []).some((o) => o.seat === s.id);
}

/**
 * Put a town into another fief of its realm: the ground round it (a few cells) is painted into that fief.
 * Returns false (nothing changed) when the town is a seat, or the fief belongs to another realm.
 */
export function moveTownToFief(world: World, settlementId: number, houseId: number): boolean {
  if (!canMoveToFief(world, settlementId, houseId)) return false;
  const s = findSettlement(world, settlementId)!;
  paintFiefClaims(world, s.x, s.y, 2.6, houseId);
  refreshTerritory(world);
  return true;
}

/** Are there fief borders the user painted? */
export function hasPaintedFiefs(world: World): boolean {
  return !!world.fiefClaims?.some((v) => v);
}

/**
 * Paint a round dab of fief border: land within `radius` cells of (cx, cy) that belongs to house `houseId`'s own realm
 * goes to that house's fief. A seat's own cell is never taken. Updates `world.fiefClaims` and, for the picture while
 * dragging, `fiefTerritory` in place. Returns the cells it changed and whether land of another realm was in the way.
 */
export function paintFiefClaims(world: World, cx: number, cy: number, radius: number, houseId: number): { cells: number[]; otherRealm: boolean; skippedSeat: boolean } {
  const h = findHouse(world, houseId);
  const { width: W, height: H } = world.params;
  const N = W * H;
  const out = { cells: [] as number[], otherRealm: false, skippedSeat: false };
  if (!h) return out;
  if (!world.fiefClaims || world.fiefClaims.length !== N) world.fiefClaims = new Int16Array(N);
  const claims = world.fiefClaims;
  const fief = (world.political.fiefTerritory ??= new Int16Array(N).fill(-1));
  const seat = new Set<number>();
  for (const o of world.political.houses ?? []) {
    const s = findSettlement(world, o.seat);
    if (s) seat.add(s.y * W + s.x);
  }
  const r = Math.max(0.5, radius);
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(H - 1, Math.ceil(cy + r)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(W - 1, Math.ceil(cx + r)); x++) {
      if (Math.hypot(x - cx, y - cy) > r) continue;
      const c = y * W + x;
      if (world.hydro.water[c] !== LAND) continue;
      if (world.political.territory[c] !== h.kingdom) {
        if (world.political.territory[c] >= 0) out.otherRealm = true;
        continue;
      }
      if (seat.has(c)) {
        out.skippedSeat = true;
        continue;
      }
      if (claims[c] === houseId + 1) continue;
      claims[c] = houseId + 1;
      fief[c] = houseId;
      out.cells.push(c);
    }
  }
  return out;
}

/** Forget every painted fief border: fiefs are worked out from the seats again. */
export function resetFiefClaims(world: World): void {
  world.fiefClaims = undefined;
  refreshTerritory(world);
}

/** A new house or leader name in a realm's language, clear of every name on the map (a preview: nothing is changed). */
export function suggestHouseName(world: World, kingdomId: number): string {
  const k = world.political.kingdoms[kingdomId];
  const ctx = { params: world.params, water: world.hydro.water, territory: world.political.territory, settlements: world.political.settlements, kingdoms: world.political.kingdoms };
  return houseNameBook(ctx, world.political.houses ?? [], editRng(world)).name(cultureById(k?.culture ?? 'saxon'));
}
