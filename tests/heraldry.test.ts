import { describe, expect, it } from 'vitest';
import { MapDoc } from '../src/edit/history';
import { armsKey, armsOf, chargeContrast, defaultArms, MIN_CHARGE_CONTRAST, counterchanged, readArms, TINCTURES, type Arms } from '../src/gen/heraldry';
import { DEFAULT_PARAMS } from '../src/gen/params';
import {
  defaultGovernment,
  defaultRole,
  formatPopulation,
  governmentOf,
  realmStats,
  roleOf,
} from '../src/gen/realm-info';
import { generateWorld } from '../src/gen/world';
import { parseProject, serializeProject } from '../src/io/project';

const CULTURES = ['sylvan', 'nordic', 'imperial', 'desert', 'eastern', 'saxon', 'dwarven', 'dark'];
const params = { ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 288, height: 192 };
const world = generateWorld(params);

describe('coats of arms', () => {
  it('are the same for the same seed, realm and culture, and differ between realms', () => {
    expect(defaultArms('ember-vale-5894', 3, 'nordic')).toEqual(defaultArms('ember-vale-5894', 3, 'nordic'));
    const keys = new Set<string>();
    for (let id = 0; id < 12; id++) keys.add(armsKey(defaultArms('ember-vale-5894', id, 'saxon')));
    expect(keys.size).toBeGreaterThan(8);
  });

  it('follow the rule of tincture: a plain field and its charge are never both metal or both colour', () => {
    for (const culture of CULTURES)
      for (let id = 0; id < 40; id++) {
        const a = defaultArms(`seed-${id}`, id, culture);
        if (a.charge === 'none') continue;
        if (a.division === 'plain' || a.division === 'bordure' || a.division === 'chief')
          expect(TINCTURES[a.chargeTincture].metal, `${culture} ${armsKey(a)}`).not.toBe(TINCTURES[a.field[0]].metal);
        // A divided field always pairs a metal with a colour.
        expect(TINCTURES[a.field[0]].metal).not.toBe(TINCTURES[a.field[1]].metal);
      }
  });

  it('always show the emblem in a colour that stands out from every part of the field under it', () => {
    // The Varorith case: a crescent in the blue of the blue half of its field.
    expect(chargeContrast({ division: 'pale', field: ['or', 'azure'], chargeTincture: 'azure' })).toBeLessThan(MIN_CHARGE_CONTRAST);
    let divided = 0;
    for (const culture of CULTURES)
      for (let id = 0; id < 150; id++) {
        const a = defaultArms(`clash-${id % 17}`, id, culture, id % 3 === 0);
        if (a.charge === 'none') continue;
        if (a.division !== 'plain' && a.division !== 'chief' && a.division !== 'bordure') divided++;
        expect(chargeContrast(a), `${culture} ${armsKey(a)}`).toBeGreaterThanOrEqual(MIN_CHARGE_CONTRAST);
      }
    expect(divided).toBeGreaterThan(300);
  });

  it('counterchange an emblem lying across two tinctures, never on a plain field', () => {
    const base: Arms = { shape: 'heater', division: 'pale', field: ['or', 'azure'], charge: 'crescent', chargeTincture: 'azure', count: 1 };
    expect(counterchanged(base)).toBe(true);
    expect(counterchanged({ ...base, chargeTincture: 'sable' })).toBe(true); // black on blue is too close
    for (const division of ['fess', 'bend', 'quarterly', 'chevron', 'saltire', 'cross'] as const) expect(counterchanged({ ...base, division })).toBe(true);
    expect(counterchanged({ ...base, division: 'plain' })).toBe(false);
    expect(counterchanged({ ...base, division: 'chief' })).toBe(false);
    expect(counterchanged({ ...base, charge: 'none' })).toBe(false);
    expect(counterchanged({ ...base, count: 3 })).toBe(false);
  });

  it('look like their culture', () => {
    const tally = (culture: string) => {
      const shapes: Record<string, number> = {};
      const charges: Record<string, number> = {};
      for (let id = 0; id < 200; id++) {
        const a = defaultArms('s', id, culture);
        shapes[a.shape] = (shapes[a.shape] ?? 0) + 1;
        charges[a.charge] = (charges[a.charge] ?? 0) + 1;
      }
      return { shapes, charges };
    };
    const nordic = tally('nordic');
    const desert = tally('desert');
    const dwarven = tally('dwarven');
    expect(nordic.shapes.round).toBeGreaterThan(100);
    expect(nordic.charges.crescent ?? 0).toBe(0);
    expect((desert.charges.crescent ?? 0) + (desert.charges.sun ?? 0)).toBeGreaterThan(80);
    expect((dwarven.charges.hammer ?? 0) + (dwarven.charges.axe ?? 0)).toBeGreaterThan(80);
    expect(dwarven.shapes.heater ?? 0).toBe(0);
  });

  it('use the realm’s own arms once the user has changed them', () => {
    const own: Arms = { shape: 'banner', division: 'pale', field: ['gules', 'or'], charge: 'key', chargeTincture: 'argent', count: 1 };
    expect(armsOf('s', { id: 1, culture: 'saxon', arms: own })).toBe(own);
    expect(armsOf('s', { id: 1, culture: 'saxon' })).toEqual(defaultArms('s', 1, 'saxon'));
  });

  it('read back from a damaged file without breaking', () => {
    expect(readArms(null)).toBeUndefined();
    expect(readArms('x')).toBeUndefined();
    const a = readArms({ shape: 'hexagon', division: 'pale', field: ['gules', 'rainbow'], charge: 'dragon', chargeTincture: 7, count: 9 });
    expect(a).toEqual({ shape: 'heater', division: 'pale', field: ['gules', 'or'], charge: 'none', chargeTincture: 'or', count: 1 });
  });
});

describe('realm facts', () => {
  it('reads the form of government from the name, then the culture', () => {
    expect(defaultGovernment({ name: 'Sultanate of Haara', culture: 'saxon' })).toBe('sultanate');
    expect(defaultGovernment({ name: 'Purea Empire', culture: 'nordic' })).toBe('empire');
    expect(defaultGovernment({ name: 'County of Ceabroton', culture: 'nordic' })).toBe('duchy');
    expect(defaultGovernment({ name: 'Varorith', culture: 'dwarven' })).toBe('thanedom');
    expect(governmentOf({ name: 'Purea Empire', culture: 'imperial', government: 'republic' })).toBe('republic');
  });

  it('estimates population from towns and farmland', () => {
    const k = world.political.kingdoms[0];
    const st = realmStats(world, k.id);
    const own = world.political.settlements.filter((s) => s.kingdom === k.id);
    expect(st.urban).toBe(own.reduce((n, s) => n + s.population, 0));
    expect(st.towns + st.villages + st.forts).toBe(own.length);
    expect(st.area).toBeGreaterThan(0);
    expect(st.rural).toBeGreaterThan(0);
    expect(st.population).toBe(st.urban + st.rural);
    // Bigger realms are not emptier per km² by orders of magnitude.
    expect(st.population / st.area).toBeLessThan(200);
  });

  it('formats populations for reading', () => {
    expect(formatPopulation(1_234_567)).toBe('≈ 1.2 million');
    expect(formatPopulation(345_678)).toBe('≈ 350,000');
    expect(formatPopulation(4_520)).toBe('≈ 4,500');
  });

  it('gives each settlement a role from where it stands', () => {
    for (const s of world.political.settlements) {
      const r = defaultRole(world, s);
      if (s.kind === 'fort') expect(r).toBe('fortress');
      else if (s.kind === 'capital') expect(r).toBe('seat');
      else if (world.political.houses?.some((h) => h.seat === s.id)) expect(r).toBe('houseSeat');
      else if (s.port) expect(['port', 'fishing']).toContain(r);
      else expect(['mining', 'market', 'farming']).toContain(r);
    }
    const s = world.political.settlements.find((x) => x.kind === 'town')!;
    expect(roleOf(world, { ...s, role: 'holy' })).toBe('holy');
  });
});

describe('realm and town details in files and undo', () => {
  it('survive saving and opening a project', async () => {
    const w = generateWorld(params);
    const k = w.political.kingdoms[1];
    k.arms = { shape: 'kite', division: 'chevron', field: ['azure', 'argent'], charge: 'ship', chargeTincture: 'or', count: 1 };
    k.government = 'republic';
    k.notes = 'Founded by sailors.';
    k.customNames = ['Aldmere', 'Brindle'];
    k.nameMode = 'similar';
    const s = w.political.settlements.find((x) => x.kind === 'town')!;
    s.role = 'holy';
    s.notes = 'A shrine on the hill.';
    const back = (await parseProject(JSON.stringify(await serializeProject(w)))).world;
    const k2 = back.political.kingdoms[1];
    expect(k2.arms).toEqual(k.arms);
    expect(k2.government).toBe('republic');
    expect(k2.notes).toBe('Founded by sailors.');
    expect(k2.customNames).toEqual(['Aldmere', 'Brindle']);
    expect(k2.nameMode).toBe('similar');
    const s2 = back.political.settlements.find((x) => x.id === s.id)!;
    expect(s2.role).toBe('holy');
    expect(s2.notes).toBe('A shrine on the hill.');
  });

  it('drops malformed details instead of refusing the file', async () => {
    const w = generateWorld(params);
    const o = JSON.parse(JSON.stringify(await serializeProject(w)));
    const k = o.political?.kingdoms?.[0] ?? o.kingdoms?.[0];
    expect(k).toBeTruthy();
    Object.assign(k, { government: 'anarchy', notes: 5, customNames: 'nope', arms: { shape: 'blob' } });
    const back = (await parseProject(JSON.stringify(o))).world.political.kingdoms[0];
    expect(back.government).toBeUndefined();
    expect(back.notes).toBeUndefined();
    expect(back.customNames).toBeUndefined();
    expect(back.arms?.shape).toBe('heater');
  });

  it('undoes a change of arms, government and notes', () => {
    const doc = new MapDoc(generateWorld(params));
    const k = doc.world.political.kingdoms[0];
    doc.begin();
    k.arms = { ...defaultArms(params.seed, k.id, k.culture), charge: 'crown' };
    k.government = 'theocracy';
    k.notes = 'Ruled by priests.';
    expect(doc.commit('Change arms', { kind: 'political' })).toBe(true);
    doc.undo();
    const k1 = doc.world.political.kingdoms[0];
    expect(k1.arms).toBeUndefined();
    expect(k1.government).toBeUndefined();
    expect(k1.notes).toBeUndefined();
    doc.redo();
    expect(doc.world.political.kingdoms[0].arms?.charge).toBe('crown');
    expect(doc.world.political.kingdoms[0].notes).toBe('Ruled by priests.');
  });
});
