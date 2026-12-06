import { describe, expect, it } from 'vitest';
import { MapDoc } from '../src/edit/history';
import {
  addHouse,
  canMoveToFief,
  deleteHouse,
  deleteKingdom,
  deleteSettlement,
  findHouse,
  foundKingdom,
  hasPaintedFiefs,
  moveTownToFief,
  paintClaims,
  paintFiefClaims,
  refreshTerritory,
  rerollRealms,
  resetFiefClaims,
  setSettlementKind,
} from '../src/edit/political-edit';
import { domainName, fiefCount, houseArms, leaderLine, rankTitle, type House } from '../src/gen/houses';
import { armsKey } from '../src/gen/heraldry';
import { LAND } from '../src/gen/hydrology';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { GOV_TITLES, GOVERNMENT_IDS } from '../src/gen/realm-info';
import { rerollWorld } from '../src/gen/reroll';
import { generateWorld, type World } from '../src/gen/world';
import { deserializeProject, serializeProject } from '../src/io/project';

const params = { ...DEFAULT_PARAMS, seed: 'winter-crown-1228', width: 288, height: 192 };
const W = params.width;
const base = generateWorld(params);
const fresh = (): World => structuredClone(base);
const housesOf = (w: World, k: number) => (w.political.houses ?? []).filter((h) => h.kingdom === k);

/** Every fief rule that must hold on any map, whatever was done to it. */
function checkInvariants(w: World, why = ''): void {
  const { kingdoms, settlements, territory } = w.political;
  const houses = w.political.houses!;
  const fief = w.political.fiefTerritory!;
  expect(houses, why).toBeDefined();
  expect(fief.length, why).toBe(territory.length);
  const ids = new Set(houses.map((h) => h.id));
  expect(ids.size, `${why}: unique ids`).toBe(houses.length);
  const seats = new Set<number>();
  for (const h of houses) {
    const s = settlements.find((q) => q.id === h.seat);
    expect(s, `${why}: ${h.name} has a seat`).toBeDefined();
    expect(seats.has(h.seat), `${why}: seat of ${h.name} is shared`).toBe(false);
    seats.add(h.seat);
    expect(s!.kingdom, `${why}: ${h.name} sits in its own realm`).toBe(h.kingdom);
    expect(['town', 'village', 'capital']).toContain(s!.kind);
    expect(!!h.royal, `${why}: only the capital seats the dynasty`).toBe(s!.kind === 'capital');
  }
  for (const k of kingdoms) {
    if (k.capital < 0) continue;
    const mine = houses.filter((h) => h.kingdom === k.id);
    expect(mine.filter((h) => h.royal).length, `${why}: ${k.name} has one royal house`).toBe(1);
    expect(mine.find((h) => h.royal)!.seat).toBe(k.capital);
  }
  for (let c = 0; c < fief.length; c++) {
    if (w.hydro.water[c] !== LAND || territory[c] < 0) {
      expect(fief[c], `${why}: no fief on water or unclaimed land`).toBe(-1);
      continue;
    }
    const h = houses.find((q) => q.id === fief[c]);
    if (!h || h.kingdom !== territory[c]) throw new Error(`${why}: cell ${c} of realm ${territory[c]} is in fief ${fief[c]} of another realm`);
  }
}

describe('fiefs and noble houses of a generated map', () => {
  it('every realm has a royal house in its capital and 2–6 fiefs, all the land is in some fief', () => {
    checkInvariants(base, 'generated');
    for (const k of base.political.kingdoms) {
      const n = housesOf(base, k.id).length;
      // 2 to 6, fewer only when the realm has no town or village to seat another house.
      const places = base.political.settlements.filter((s) => s.kingdom === k.id && s.kind !== 'fort').length;
      expect(n, k.name).toBeGreaterThanOrEqual(Math.min(2, places));
      expect(n, k.name).toBeLessThanOrEqual(6);
    }
  });

  it('fief seats are towns (never the capital), kept apart, and bigger realms have more fiefs', () => {
    const { settlements, kingdoms } = base.political;
    for (const h of base.political.houses!.filter((o) => !o.royal)) {
      const s = settlements.find((q) => q.id === h.seat)!;
      expect(s.kind).not.toBe('capital');
      expect(s.kind).not.toBe('fort');
    }
    const land = (k: number) => base.political.territory.reduce((n, t, c) => n + (t === k && base.hydro.water[c] === LAND ? 1 : 0), 0);
    const biggest = [...kingdoms].sort((a, b) => land(b.id) - land(a.id))[0];
    const smallest = [...kingdoms].sort((a, b) => land(a.id) - land(b.id))[0];
    expect(housesOf(base, biggest.id).length).toBeGreaterThanOrEqual(housesOf(base, smallest.id).length);
    expect(fiefCount(1000, params)).toBe(2);
    expect(fiefCount(1e7, params)).toBe(6);
  });

  it('houses are named in their realm\'s language, once on the whole map, with a leader and arms', () => {
    const names = new Set<string>();
    for (const h of base.political.houses!) {
      expect(h.name.length).toBeGreaterThan(2);
      expect(h.leader.length).toBeGreaterThan(2);
      expect(names.has(h.name), h.name).toBe(false);
      names.add(h.name);
      for (const s of base.political.settlements) expect(s.name).not.toBe(h.name);
    }
  });

  it('the royal house bears the realm\'s arms and the others share its shield, pattern and colours', () => {
    for (const k of base.political.kingdoms) {
      const realm = houseArms(params.seed, k, { id: -1, royal: true });
      for (const h of housesOf(base, k.id)) {
        const a = houseArms(params.seed, k, h);
        if (h.royal) expect(armsKey(a)).toBe(armsKey(realm));
        else {
          expect([a.shape, a.division, ...a.field]).toEqual([realm.shape, realm.division, ...realm.field]);
          expect(armsKey(a)).not.toBe(armsKey(realm));
        }
      }
    }
    // An edit of the realm's arms carries through to every house that has none of its own.
    const k = base.political.kingdoms[0];
    const other = housesOf(base, 0).find((h) => !h.royal)!;
    const before = houseArms(params.seed, k, other);
    const edited = { ...k, arms: { ...before, shape: before.shape === 'round' ? 'kite' : 'round', field: ['sable', 'or'] as [string, string], division: 'pale' } } as typeof k;
    expect(houseArms(params.seed, edited, other).shape).toBe(edited.arms!.shape);
  });

  it('is the same on every run of the same seed', () => {
    const again = generateWorld(params);
    expect(JSON.stringify(again.political.houses)).toBe(JSON.stringify(base.political.houses));
    expect([...again.political.fiefTerritory!]).toEqual([...base.political.fiefTerritory!]);
  });
});

describe('titles follow the government', () => {
  it('Duke > Marquess > Count > Viscount > Baron for kings, their own five ranks for sultans, shoguns and tribes', () => {
    const t = (g: (typeof GOVERNMENT_IDS)[number], tier: number) => rankTitle({ name: 'X', culture: 'saxon', government: g }, { tier });
    expect([0, 1, 2, 3, 4].map((i) => t('kingdom', i))).toEqual(['Duke', 'Marquess', 'Count', 'Viscount', 'Baron']);
    expect([1, 2, 3].map((i) => t('sultanate', i))).toEqual(['Emir', 'Bey', 'Agha']);
    expect(t('shogunate', 1)).toBe('Daimyo');
    expect(t('clans', 1)).toBe('Chieftain');
    expect(t('tribalConfederation', 1)).toBe('Chieftain');
    expect(rankTitle({ name: 'X', culture: 'saxon', government: 'queendom' }, { royal: true })).toBe('Queen');
    expect(rankTitle({ name: 'X', culture: 'saxon', government: 'empire' }, { royal: true })).toBe('Emperor');
    for (const g of GOVERNMENT_IDS) {
      expect(GOV_TITLES[g].ladder.every(Boolean), g).toBe(true);
      expect(GOV_TITLES[g].ladder, g).toHaveLength(5);
      expect(GOV_TITLES[g].domain, g).toHaveLength(5);
      expect(new Set(GOV_TITLES[g].ladder).size, `${g} ladder`).toBe(5);
    }
  });

  it('the title shown follows a change of government, and the fief is named after its rank and seat', () => {
    const w = fresh();
    const k = w.political.kingdoms[0];
    const h = housesOf(w, 0).find((o) => !o.royal)!;
    const seat = w.political.settlements.find((s) => s.id === h.seat)!;
    k.government = 'sultanate';
    expect(leaderLine(k, h).startsWith(GOV_TITLES.sultanate.ladder[h.tier!])).toBe(true);
    expect(domainName(k, h, seat)).toBe(`${GOV_TITLES.sultanate.domain[h.tier!]} of ${seat.name}`);
    expect(domainName(k, { ...h, domain: 'The Marches' }, seat)).toBe('The Marches');
  });
});

describe('houses follow what happens to the realm', () => {
  it('a deleted seat passes to another town of the realm, and the fief stays', () => {
    const w = fresh();
    const h = housesOf(w, 1).find((o) => !o.royal)!;
    const before = housesOf(w, 1).length;
    const oldSeat = h.seat;
    deleteSettlement(w, oldSeat);
    checkInvariants(w, 'seat deleted');
    expect(findHouse(w, h.id)?.seat).not.toBe(oldSeat);
    expect(housesOf(w, 1).length).toBe(before);
    expect(findHouse(w, h.id)!.name).toBe(h.name);
  });

  it('a new capital takes the royal house with it; the house it displaced finds another seat', () => {
    const w = fresh();
    const k = w.political.kingdoms[2];
    const royal = housesOf(w, 2).find((o) => o.royal)!;
    const lesser = housesOf(w, 2).find((o) => !o.royal)!;
    const newCapital = lesser.seat;
    setSettlementKind(w, newCapital, 'capital');
    checkInvariants(w, 'capital moved');
    expect(k.capital).toBe(newCapital);
    expect(findHouse(w, royal.id)!.seat).toBe(newCapital);
    expect(findHouse(w, lesser.id)!.seat).not.toBe(newCapital);
    expect(findHouse(w, lesser.id)).toBeDefined();
  });

  it('dissolving a realm removes its houses, and the rest follow the renumbering', () => {
    const w = fresh();
    const gone = housesOf(w, 0).map((h) => h.id);
    const keep = housesOf(w, 3).map((h) => h.name);
    deleteKingdom(w, 0);
    checkInvariants(w, 'realm dissolved');
    for (const id of gone) expect(findHouse(w, id)).toBeUndefined();
    expect(housesOf(w, 2).map((h) => h.name).sort()).toEqual(keep.sort());
  });

  it('a new kingdom gets its royal house and fiefs at once', () => {
    const w = fresh();
    const town = w.political.settlements.find((s) => s.kind === 'town' && s.kingdom >= 0)!;
    const k = foundKingdom(w, town.id)!;
    checkInvariants(w, 'kingdom founded');
    expect(housesOf(w, k.id).some((h) => h.royal && h.seat === town.id)).toBe(true);
  });

  it('Re-roll realms makes new houses; a terrain re-roll keeps the old ones', () => {
    const w = fresh();
    const names = w.political.houses!.map((h) => h.name).join();
    rerollRealms(w, 1);
    checkInvariants(w, 'realms re-rolled');
    expect(w.political.houses!.map((h) => h.name).join()).not.toBe(names);
    // New ground drowns or spares some towns, so a few seats move or go; the realms' dynasties and most houses stay.
    const t = rerollWorld(fresh(), { terrain: true, climate: false, realms: false, key: 3 } as never);
    checkInvariants(t, 'terrain re-rolled');
    const oldNames = new Set(base.political.houses!.map((h) => h.name));
    const kept = t.political.houses!.filter((h) => oldNames.has(h.name)).length;
    expect(kept / base.political.houses!.length).toBeGreaterThan(0.7);
    for (const h of base.political.houses!.filter((o) => o.royal)) expect(t.political.houses!.some((o) => o.name === h.name && o.royal)).toBe(true);
  });

  it('painting realm land moves the towns on it, and the fiefs follow: no fief ever crosses a border', () => {
    const w = fresh();
    const town = w.political.settlements.find((s) => s.kind === 'town' && s.kingdom >= 0 && housesOf(w, s.kingdom).some((h) => h.seat === s.id))!;
    const from = town.kingdom;
    const to = w.political.kingdoms.find((k) => k.id !== from)!.id;
    const house = housesOf(w, from).find((h) => h.seat === town.id)!;
    paintClaims(w, town.x, town.y, 9, to);
    refreshTerritory(w);
    checkInvariants(w, 'painted realm');
    // The house followed its seat into the other realm.
    expect(findHouse(w, house.id)?.kingdom).toBe(to);
  });
});

describe('editing houses and fiefs', () => {
  it('adds a house at the biggest free town, and dissolves it again (not the royal one)', () => {
    const w = fresh();
    const k = 0;
    const n = housesOf(w, k).length;
    const h = addHouse(w, k)!;
    expect(h).toBeTruthy();
    expect(housesOf(w, k).length).toBe(n + 1);
    checkInvariants(w, 'house added');
    expect(deleteHouse(w, h.id)).toBe(true);
    expect(housesOf(w, k).length).toBe(n);
    checkInvariants(w, 'house deleted');
    expect(deleteHouse(w, housesOf(w, k).find((o) => o.royal)!.id)).toBe(false);
  });

  it('paints a fief only inside its own realm, never a seat; one dab per stroke is one undo step', () => {
    const w = fresh();
    const doc = new MapDoc(w);
    const [a, b] = [housesOf(w, 0).find((h) => !h.royal)!, housesOf(w, 0).find((h) => h.royal)!];
    const seatB = w.political.settlements.find((s) => s.id === b.seat)!;
    doc.begin();
    const r = paintFiefClaims(doc.world, seatB.x, seatB.y, 7, a.id);
    refreshTerritory(doc.world);
    expect(doc.commit('Paint fief', { kind: 'political' })).toBe(true);
    expect(r.skippedSeat).toBe(true);
    expect(r.cells.length).toBeGreaterThan(5);
    const fief = doc.world.political.fiefTerritory!;
    expect(fief[seatB.y * W + seatB.x]).toBe(b.id);
    expect(fief[r.cells[0]]).toBe(a.id);
    expect(hasPaintedFiefs(doc.world)).toBe(true);
    checkInvariants(doc.world, 'fief painted');
    doc.undo();
    expect(hasPaintedFiefs(doc.world)).toBe(false);
    expect(doc.world.political.fiefTerritory![r.cells[0]]).not.toBe(a.id);
    doc.redo();
    expect(doc.world.political.fiefTerritory![r.cells[0]]).toBe(a.id);
    // Land of another realm is refused.
    const other = w.political.settlements.find((s) => s.kingdom === 1)!;
    const none = paintFiefClaims(doc.world, other.x, other.y, 3, a.id);
    expect(none.cells.length).toBe(0);
    expect(none.otherRealm).toBe(true);
  });

  it('moves a town into another fief of its realm, but not a seat, nor into another realm\'s fief', () => {
    const w = fresh();
    const hs = housesOf(w, 0);
    const target = hs.find((h) => !h.royal)!;
    const town = w.political.settlements.find((s) => s.kingdom === 0 && s.kind !== 'capital' && !hs.some((h) => h.seat === s.id) && w.political.fiefTerritory![s.y * W + s.x] !== target.id)!;
    expect(canMoveToFief(w, town.id, target.id)).toBe(true);
    expect(moveTownToFief(w, town.id, target.id)).toBe(true);
    expect(w.political.fiefTerritory![town.y * W + town.x]).toBe(target.id);
    expect(canMoveToFief(w, target.seat, hs.find((h) => h.royal)!.id)).toBe(false);
    expect(canMoveToFief(w, town.id, housesOf(w, 1)[0].id)).toBe(false);
    resetFiefClaims(w);
    expect(hasPaintedFiefs(w)).toBe(false);
    checkInvariants(w, 'reset');
  });

  it('undo and redo bring back added, edited and dissolved houses exactly', () => {
    const doc = new MapDoc(fresh());
    const snap = () => JSON.stringify(doc.world.political.houses);
    const s0 = snap();
    doc.begin();
    const h = addHouse(doc.world, 0)!;
    doc.commit('Add house', { kind: 'political' });
    const s1 = snap();
    doc.begin();
    findHouse(doc.world, h.id)!.name = 'Zzyzx';
    findHouse(doc.world, h.id)!.notes = 'Sworn enemies of the crown';
    doc.commit('Edit house', { kind: 'political' });
    const s2 = snap();
    doc.begin();
    deleteHouse(doc.world, h.id);
    doc.commit('Delete house', { kind: 'political' });
    doc.undo();
    expect(snap()).toBe(s2);
    doc.undo();
    expect(snap()).toBe(s1);
    doc.undo();
    expect(snap()).toBe(s0);
    checkInvariants(doc.world, 'undone');
    doc.redo();
    doc.redo();
    expect(snap()).toBe(s2);
  });
});

describe('houses in project files', () => {
  it('round-trips edited houses and painted fief borders', async () => {
    const w = fresh();
    const h = housesOf(w, 0).find((o) => !o.royal)!;
    Object.assign(h, { name: 'Valdren', leader: 'Aldric', tier: 0, tierSet: true, domain: 'The Marches', color: 4, notes: 'Loyal to the crown\nuntil winter.', arms: { shape: 'round', division: 'pale', field: ['sable', 'or'], charge: 'axe', chargeTincture: 'argent', count: 1 } });
    paintFiefClaims(w, 100, 90, 6, h.id);
    refreshTerritory(w);
    const back = await deserializeProject(JSON.parse(JSON.stringify(await serializeProject(w))));
    const got = back.world.political.houses!.find((o) => o.id === h.id)!;
    expect(got).toEqual(h);
    expect(back.world.fiefClaims?.some((v) => v)).toBe(hasPaintedFiefs(w));
    expect([...back.world.political.fiefTerritory!]).toEqual([...w.political.fiefTerritory!]);
    checkInvariants(back.world, 'reopened');
  });

  it('an older file without houses opens, gets the same houses every time, and nothing saved is changed', async () => {
    const file = JSON.parse(JSON.stringify(await serializeProject(fresh())));
    delete file.houses;
    const before = JSON.stringify({ s: file.settlements, k: file.kingdoms });
    const a = await deserializeProject(JSON.parse(JSON.stringify(file)));
    const b = await deserializeProject(JSON.parse(JSON.stringify(file)));
    checkInvariants(a.world, 'old file');
    expect(JSON.stringify(a.world.political.houses)).toBe(JSON.stringify(b.world.political.houses));
    expect(JSON.stringify({ s: file.settlements, k: file.kingdoms })).toBe(before);
    expect(a.world.political.kingdoms.map((k) => k.name)).toEqual(base.political.kingdoms.map((k) => k.name));
    expect(a.world.political.settlements.map((s) => s.name)).toEqual(base.political.settlements.map((s) => s.name));
  });

  it('damaged house entries are dropped and repaired, never fatal', async () => {
    const file = JSON.parse(JSON.stringify(await serializeProject(fresh())));
    file.houses = [{ id: 'x' }, null, { id: 5, kingdom: 99, seat: 1, name: 'Lost' }, { ...file.houses[0], seat: 999999 }, { ...file.houses[1], arms: 'bad', rank: 7, color: -3 }];
    const back = await deserializeProject(file);
    checkInvariants(back.world, 'damaged');
    expect(back.world.political.houses!.some((h) => h.name === 'Lost')).toBe(false);
  });
});

describe('fief land on a huge map', () => {
  it('the fiefs are worked out fast enough to run on every edit', () => {
    const big = generateWorld({ ...DEFAULT_PARAMS, seed: 'northern-shore-7583', width: 1024, height: 683 });
    const t0 = performance.now();
    refreshTerritory(big);
    const ms = performance.now() - t0;
    checkInvariants(big as World, 'huge');
    // Realms alone take about 0.2 s here; the fiefs must not double it.
    expect(ms).toBeLessThan(1500);
  }, 60000);
});

// A house is the whole record of a fief: keep the type honest.
const _h: House = { id: 0, kingdom: 0, seat: 0, name: 'a', leader: 'b' };
void _h;
