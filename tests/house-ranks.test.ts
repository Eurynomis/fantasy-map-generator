import { describe, expect, it } from 'vitest';
import { MapDoc } from '../src/edit/history';
import { addHouse, autoRanks, manualRankCount, planAddHouse, realmHouseCapacity, refreshTerritory } from '../src/edit/political-edit';
import { assignTiers, fiefMetrics, houseCapacity, type House } from '../src/gen/houses';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { GOV_TITLES, GOVERNMENT_IDS, governmentOf, legacyTier } from '../src/gen/realm-info';
import { generateWorld, type World } from '../src/gen/world';
import { deserializeProject, serializeProject } from '../src/io/project';

const params = { ...DEFAULT_PARAMS, seed: 'winter-crown-1228', width: 288, height: 192 };
const base = generateWorld(params);
const fresh = (): World => structuredClone(base);
const other = generateWorld({ ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 288, height: 192 });
const input = (w: World) => ({ width: w.params.width, height: w.params.height, territory: w.political.territory, fief: w.political.fiefTerritory!, settlements: w.political.settlements, houses: w.political.houses! });
const vassals = (w: World, k: number) => w.political.houses!.filter((h) => h.kingdom === k && !h.royal);
const realmsWithVassals = (w: World) => w.political.kingdoms.filter((k) => vassals(w, k.id).length >= 3);

describe('five ranks', () => {
  it('every government has five distinct ranks and five lands, and the English ladder is Duke > Marquess > Count > Viscount > Baron', () => {
    expect(GOV_TITLES.kingdom.ladder).toEqual(['Duke', 'Marquess', 'Count', 'Viscount', 'Baron']);
    for (const g of GOVERNMENT_IDS) {
      expect(new Set(GOV_TITLES[g].ladder).size, g).toBe(5);
      expect(new Set(GOV_TITLES[g].domain).size, g).toBe(5);
    }
  });

  it('every house gets a tier and the royal house none', () => {
    for (const h of base.political.houses!) {
      if (h.royal) expect(h.tier).toBeUndefined();
      else expect(h.tier).toBeGreaterThanOrEqual(0), expect(h.tier).toBeLessThanOrEqual(4);
    }
  });
});

describe('rank follows weight', () => {
  it('a heavier fief never has a lower rank, except that a border or fort Count may be a Marquess', () => {
    const w = fresh();
    const m = fiefMetrics(input(w));
    let checked = 0;
    for (const k of w.political.kingdoms) {
      const list = vassals(w, k.id);
      for (const a of list)
        for (const b of list) {
          if (m.get(a.id)!.weight <= m.get(b.id)!.weight) continue;
          const [ta, tb] = [a.tier!, b.tier!];
          const marchPair = (ta === 1 && tb === 2) || (ta === 2 && tb === 1);
          if (!marchPair) expect(ta, `${a.name} outweighs ${b.name}`).toBeLessThanOrEqual(tb);
          checked++;
        }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('the biggest vassal is the highest rank and a Baron never outweighs a Duke', () => {
    const w = fresh();
    const m = fiefMetrics(input(w));
    const realms = realmsWithVassals(w);
    expect(realms.length).toBeGreaterThan(0);
    for (const k of realms) {
      const list = vassals(w, k.id).sort((a, b) => m.get(b.id)!.weight - m.get(a.id)!.weight);
      expect(list[0].tier, `${k.name}: the heaviest is a Duke`).toBe(0);
      expect(list[list.length - 1].tier, `${k.name}: the lightest is a Baron`).toBe(4);
      for (const baron of list.filter((h) => h.tier === 4))
        for (const duke of list.filter((h) => h.tier === 0)) expect(m.get(baron.id)!.weight).toBeLessThanOrEqual(m.get(duke.id)!.weight);
    }
  });

  it('a Marquess holds a border or a fort', () => {
    const w = fresh();
    const m = fiefMetrics(input(w));
    for (const h of w.political.houses!) if (h.tier === 1) expect(m.get(h.id)!.border || m.get(h.id)!.fort).toBe(true);
  });

  it('a rank the user set is never changed, and the others are worked out around it', () => {
    const w = fresh();
    const k = realmsWithVassals(w)[0];
    const heaviest = vassals(w, k.id).find((h) => h.tier === 0)!;
    heaviest.tier = 4;
    heaviest.tierSet = true;
    assignTiers(input(w));
    expect(heaviest.tier).toBe(4);
    refreshTerritory(w);
    expect(w.political.houses!.find((h) => h.id === heaviest.id)!.tier).toBe(4);
  });

  it('is the same on every run of the same seed', () => {
    expect(JSON.stringify(generateWorld(params).political.houses)).toBe(JSON.stringify(base.political.houses));
  });
});

describe('Add house', () => {
  for (const [label, src] of [['winter-crown', base], ['ember-vale', other]] as const)
  it(`gives the new fief at least one town, seated at the biggest town there, with a rank by its weight (${label})`, () => {
    let added = 0;
    for (const k of src.political.kingdoms) {
      const w = structuredClone(src);
      const plan = planAddHouse(w, k.id);
      if (!plan.ok) continue;
      const h = addHouse(w, k.id)!;
      expect(h).toBeTruthy();
      added++;
      const { width: W } = w.params;
      const seat = w.political.settlements.find((s) => s.id === h.seat)!;
      expect(seat.kind).toBe('town');
      const inFief = w.political.settlements.filter((s) => w.political.fiefTerritory![s.y * W + s.x] === h.id);
      expect(inFief.filter((s) => s.kind === 'town' || s.kind === 'capital').length, 'a town in the new fief').toBeGreaterThanOrEqual(1);
      for (const s of inFief.filter((q) => q.kind === 'town')) expect(seat.population).toBeGreaterThanOrEqual(s.population);
      expect(h.tier).toBeGreaterThanOrEqual(0);
      expect(h.tierSet).toBeUndefined();
    }
    expect(added).toBeGreaterThan(0);
  });

  it('cuts the new fief out of the realm’s heaviest fief that has a free town', () => {
    const w = fresh();
    const k = base.political.kingdoms.find((q) => planAddHouse(w, q.id).ok)!;
    const plan = planAddHouse(w, k.id);
    if (!plan.ok) throw new Error('plan');
    const { width: W } = w.params;
    expect(w.political.fiefTerritory![plan.seat.y * W + plan.seat.x]).toBe(plan.donor.id);
    const m = fiefMetrics({ ...input(w), houses: w.political.houses!.filter((h) => h.kingdom === k.id) }, true);
    const taken = new Set(w.political.houses!.map((h) => h.seat));
    for (const s of w.political.settlements) {
      if (s.kingdom !== k.id || s.kind !== 'town' || taken.has(s.id)) continue;
      const f = w.political.fiefTerritory![s.y * W + s.x];
      if (m.has(f)) expect(m.get(f)!.weight).toBeLessThanOrEqual(m.get(plan.donor.id)!.weight);
    }
  });

  it('says why and creates nothing when a realm is too small to divide', () => {
    const w = fresh();
    const k = w.political.kingdoms[0];
    // Every town seats a house already.
    const taken = new Set(w.political.houses!.map((h) => h.seat));
    const spare = w.political.settlements.filter((s) => s.kingdom === k.id && s.kind === 'town' && !taken.has(s.id));
    const nextId = () => w.political.houses!.reduce((m, o) => Math.max(m, o.id), -1) + 1;
    for (const s of spare) w.political.houses!.push({ id: nextId(), kingdom: k.id, seat: s.id, name: `Fill${s.id}`, leader: 'x' });
    refreshTerritory(w);
    const n = w.political.houses!.length;
    const plan = planAddHouse(w, k.id);
    expect(plan.ok).toBe(false);
    expect(plan.ok ? '' : plan.reason).toMatch(/free|room/);
    expect(addHouse(w, k.id)).toBeNull();
    expect(w.political.houses!.length).toBe(n);
  });

  it('adds in one undo step', () => {
    const doc = new MapDoc(fresh());
    const k = base.political.kingdoms.find((q) => planAddHouse(doc.world, q.id).ok)!;
    const before = doc.world.political.houses!.length;
    doc.begin();
    addHouse(doc.world, k.id);
    doc.commit('Add house', { kind: 'political' });
    expect(doc.world.political.houses!.length).toBe(before + 1);
    doc.undo();
    expect(doc.world.political.houses!.length).toBe(before);
  });
});

describe('how many houses', () => {
  it('grows with the realm’s land and towns instead of stopping at twelve', () => {
    expect(houseCapacity(2000, 6, params)).toBeLessThan(houseCapacity(40000, 40, params));
    expect(houseCapacity(40000, 40, { ...params, width: 576, height: 384 })).toBeGreaterThan(12);
    expect(houseCapacity(40000, 3, { ...params, width: 576, height: 384 })).toBeLessThanOrEqual(6);
    expect(houseCapacity(0, 0, params)).toBeGreaterThanOrEqual(2);
  });

  it('a realm at its capacity cannot add, and is told why with the number', () => {
    const w = fresh();
    const k = w.political.kingdoms.find((q) => planAddHouse(w, q.id).ok)!;
    const cap = realmHouseCapacity(w, k.id);
    const have = w.political.houses!.filter((h) => h.kingdom === k.id).length;
    expect(cap).toBeGreaterThanOrEqual(have);
    // Make the realm full by filling it with extra houses at every town, then compare against its capacity.
    let guard = 0;
    while (planAddHouse(w, k.id).ok && guard++ < 60) addHouse(w, k.id);
    const now = w.political.houses!.filter((h) => h.kingdom === k.id).length;
    expect(now).toBeLessThanOrEqual(cap);
    const plan = planAddHouse(w, k.id);
    expect(plan.ok).toBe(false);
  });
});

describe('older files', () => {
  it('three-rank files open: ranks become the nearest of five (same title when it exists) and are kept as the user’s', async () => {
    const file = JSON.parse(JSON.stringify(await serializeProject(fresh())));
    const old = [0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2];
    let i = 0;
    for (const h of file.houses as Record<string, unknown>[]) {
      delete h.tier;
      delete h.tierSet;
      if (!h.royal) h.rank = old[i++ % old.length];
    }
    const snapshot = JSON.stringify(file);
    const back = await deserializeProject(file);
    expect(JSON.stringify(file), 'the file is read, not rewritten').toBe(snapshot);
    for (const h of back.world.political.houses! as House[]) {
      if (h.royal) continue;
      const src = (file.houses as { id: number; rank: number }[]).find((o) => o.id === h.id)!;
      const k = back.world.political.kingdoms[h.kingdom];
      expect(h.tierSet).toBe(true);
      expect(h.tier).toBe(legacyTier(governmentOf(k), src.rank));
    }
    // A kingdom's Duke / Count / Baron stay Duke / Count / Baron.
    expect([0, 1, 2].map((r) => legacyTier('kingdom', r))).toEqual([0, 2, 4]);
    expect([0, 1, 2].map((r) => legacyTier('sultanate', r))).toEqual([1, 2, 3]);
  });

  it('files with houses but no ranks get them worked out', async () => {
    const file = JSON.parse(JSON.stringify(await serializeProject(fresh())));
    for (const h of file.houses as Record<string, unknown>[]) {
      delete h.tier;
      delete h.tierSet;
    }
    const back = await deserializeProject(file);
    for (const h of back.world.political.houses!) if (!h.royal) expect(h.tier).toBeDefined();
  });

  it('a chosen rank survives a save and reopen', async () => {
    const w = fresh();
    const h = w.political.houses!.find((o) => !o.royal)!;
    h.tier = 1;
    h.tierSet = true;
    const back = await deserializeProject(JSON.parse(JSON.stringify(await serializeProject(w))));
    const got = back.world.political.houses!.find((o) => o.id === h.id)!;
    expect([got.tier, got.tierSet]).toEqual([1, true]);
  });
});

describe('set all ranks to automatic', () => {
  const realm = (w: World) => realmsWithVassals(w)[0];

  it('drops every hand-set rank in the realm and works them out from the weights again, as one undo step', () => {
    const doc = new MapDoc(fresh());
    const k = realm(doc.world);
    const mine = vassals(doc.world, k.id);
    const auto = mine.map((h) => h.tier);
    doc.begin();
    for (const h of mine) {
      h.tier = 4 - (h.tier ?? 0);
      h.tierSet = true;
    }
    doc.commit('Set ranks', { kind: 'political' });
    expect(manualRankCount(doc.world, k.id)).toBe(mine.length);
    const otherRealm = doc.world.political.kingdoms.find((q) => q.id !== k.id && vassals(doc.world, q.id).length)!;
    const o = vassals(doc.world, otherRealm.id)[0];
    doc.begin();
    o.tier = 0;
    o.tierSet = true;
    doc.commit('Set one elsewhere', { kind: 'political' });

    doc.begin();
    expect(autoRanks(doc.world, k.id)).toBe(mine.length);
    doc.commit('Automatic ranks', { kind: 'political' });
    const now = vassals(doc.world, k.id);
    expect(now.some((h) => h.tierSet)).toBe(false);
    expect(now.map((h) => h.tier)).toEqual(auto); // back to what the weights give
    expect(manualRankCount(doc.world, k.id)).toBe(0);
    // Another realm's hand-set rank is untouched.
    expect(vassals(doc.world, otherRealm.id).find((h) => h.id === o.id)!.tierSet).toBe(true);

    doc.undo();
    expect(manualRankCount(doc.world, k.id)).toBe(mine.length); // one step brings all of them back
  });

  it('does nothing when no rank was set by hand', () => {
    const w = fresh();
    const k = realm(w);
    expect(autoRanks(w, k.id)).toBe(0);
  });
});
