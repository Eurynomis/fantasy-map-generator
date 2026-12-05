import { afterEach, describe, expect, it } from 'vitest';
import { buildFeatures } from '../src/gen/features';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { ROLES, roleCounts, roleOf, settlementsByRole } from '../src/gen/realm-info';
import { placeIndex, ROLE_LIMIT, searchPlaces } from '../src/gen/search';
import { generateWorld } from '../src/gen/world';
import { setLang } from '../src/i18n';

const world = generateWorld({ ...DEFAULT_PARAMS, seed: 'northern-shore-7583', width: 288, height: 192 });
const features = buildFeatures(world);
const realms = world.political.kingdoms.map((k) => {
  const cap = world.political.settlements.find((s) => s.id === k.capital) ?? world.political.settlements[0];
  return { id: k.id, labelX: cap.x, labelY: cap.y, area: 400 };
});
const index = () => placeIndex(world, features, realms);
afterEach(() => setLang('en'));

describe('search by role', () => {
  it('"port" lists the harbours, automatic roles included', () => {
    const harbours = world.political.settlements.filter((s) => roleOf(world, s) === 'port');
    expect(harbours.length).toBeGreaterThan(0);
    const hits = searchPlaces(index(), 'port');
    for (const s of harbours) expect(hits.some((p) => p.ref === s.id && p.kind === s.kind), s.name).toBe(true);
  });

  it('"market" and the role name ("Market town") find the market towns', () => {
    const market = world.political.settlements.filter((s) => roleOf(world, s) === 'market');
    expect(market.length).toBeGreaterThan(0);
    for (const q of ['market', 'Market town']) {
      const hits = searchPlaces(index(), q).filter((p) => p.detail.endsWith(ROLES.market));
      expect(hits.length, q).toBe(Math.min(market.length, ROLE_LIMIT));
    }
  });

  it('a role a user chose beats the one read from the map', () => {
    const w = structuredClone(world);
    const s = w.political.settlements.find((x) => roleOf(w, x) === 'farming')!;
    s.role = 'holy';
    const hit = searchPlaces(placeIndex(w, features, realms), 'holy').find((p) => p.ref === s.id && p.kind === s.kind);
    expect(hit?.detail.endsWith(ROLES.holy)).toBe(true);
    expect(searchPlaces(placeIndex(w, features, realms), 'farming', ROLE_LIMIT).some((p) => p.ref === s.id && p.kind === s.kind)).toBe(false);
  });

  it('a name that matches stays above the places that only match by role', () => {
    const s = world.political.settlements[0];
    const hits = searchPlaces(index(), s.name);
    expect(hits[0].name).toBe(s.name);
  });

  it('a place whose name starts with the word comes before places that only have the role', () => {
    const w = structuredClone(world);
    const s = w.political.settlements.find((x) => roleOf(w, x) === 'farming')!;
    s.name = 'Portmouth';
    const hits = searchPlaces(placeIndex(w, features, realms), 'port');
    expect(hits[0].ref).toBe(s.id);
    expect(hits.length).toBeGreaterThan(1);
  });

  it('is found in Thai too, in a Thai interface', () => {
    setLang('th');
    const harbours = world.political.settlements.filter((s) => roleOf(world, s) === 'port');
    const hits = searchPlaces(index(), 'ท่าเรือ');
    for (const s of harbours) expect(hits.some((p) => p.ref === s.id && p.kind === s.kind)).toBe(true);
  });
});

describe('places grouped by role (the Realms filter)', () => {
  it('counts and groups agree, every place has exactly one role, groups follow the realm order', () => {
    const counts = roleCounts(world);
    let total = 0;
    for (const [role, n] of counts) {
      const groups = settlementsByRole(world, role, [...world.political.kingdoms].reverse().map((k) => k.id));
      expect(groups.reduce((a, g) => a + g.settlements.length, 0)).toBe(n);
      for (const g of groups) for (const s of g.settlements) expect(roleOf(world, s)).toBe(role);
      total += n;
    }
    expect(total).toBe(world.political.settlements.length);
    const order = [...world.political.kingdoms].reverse().map((k) => k.id);
    const g = settlementsByRole(world, 'seat', order).map((x) => order.indexOf(x.kingdom));
    expect(g).toEqual([...g].sort((a, b) => a - b));
  });

  it('puts the biggest place first in a realm', () => {
    for (const role of roleCounts(world).keys())
      for (const g of settlementsByRole(world, role)) {
        const pops = g.settlements.map((s) => s.population);
        expect(pops).toEqual([...pops].sort((a, b) => b - a));
      }
  });
});
