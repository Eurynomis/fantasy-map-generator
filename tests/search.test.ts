import { describe, expect, it } from 'vitest';
import { buildFeatures } from '../src/gen/features';
import { addPin, addText, notesOf } from '../src/gen/notes';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { fold, matchScore, placeIndex, searchPlaces, type Place } from '../src/gen/search';
import { generateWorld } from '../src/gen/world';

const params = { ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 288, height: 192 };
const world = generateWorld(params);
const features = buildFeatures(world);
const realms = world.political.kingdoms.map((k) => {
  const cap = world.political.settlements.find((s) => s.id === k.capital) ?? world.political.settlements.find((s) => s.kingdom === k.id)!;
  return { id: k.id, labelX: cap.x, labelY: cap.y, area: 400 };
});

const place = (name: string, kind: Place['kind'] = 'town'): Place => ({ kind, name, detail: '', x: 0, y: 0, span: 10, ref: 0 });

describe('matching names', () => {
  it('folds case and accents', () => {
    expect(fold('Æthel Ríð')).toBe('aethel rid');
    expect(fold("  Ka'Thar ")).toBe('kathar');
  });

  it('ranks a whole name over its start, a word start over the middle, and letters in order last', () => {
    const exact = matchScore('varorith', 'varorith');
    const start = matchScore('varorith keep', 'varorith');
    const word = matchScore('kingdom of varorith', 'varorith');
    const middle = matchScore('kingdom of avarorith', 'varorith');
    const loose = matchScore('the glantusk heights', 'glhts');
    expect(exact).toBeGreaterThan(start);
    expect(start).toBeGreaterThan(word);
    expect(word).toBeGreaterThan(middle);
    expect(middle).toBeGreaterThan(loose);
    expect(loose).toBeGreaterThan(0);
    expect(matchScore('dunham', 'xq')).toBe(0);
    // One letter only matches the start of a name or a word.
    expect(matchScore('dunham', 'h')).toBe(0);
    expect(matchScore('dunham', 'd')).toBeGreaterThan(0);
  });

  it('lists the best matches first, bigger places first on a tie', () => {
    const idx = [place('Itheth Vale', 'village'), place('Itheth', 'capital'), place('Kingdom of Itheth', 'realm'), place('Abritheth')];
    const r = searchPlaces(idx, 'itheth');
    expect(r.map((p) => p.name)).toEqual(['Itheth', 'Itheth Vale', 'Kingdom of Itheth', 'Abritheth']);
    expect(searchPlaces(idx, '   ')).toEqual([]);
    expect(searchPlaces(idx, 'it', 2)).toHaveLength(2);
  });
});

describe('the place index', () => {
  it('holds every town, realm and named feature with a position on the map', () => {
    const idx = placeIndex(world, features, realms);
    const { width: W, height: H } = world.params;
    for (const s of world.political.settlements) expect(idx.some((p) => p.kind === s.kind && p.ref === s.id && p.name === s.name)).toBe(true);
    for (const k of world.political.kingdoms) expect(idx.some((p) => p.kind === 'realm' && p.ref === k.id && p.name === k.name)).toBe(true);
    expect(idx.filter((p) => p.kind === 'range' || p.kind === 'sea' || p.kind === 'ocean' || p.kind === 'forest').length).toBeGreaterThan(2);
    for (const p of idx) {
      expect(p.x).toBeGreaterThanOrEqual(-1);
      expect(p.x).toBeLessThanOrEqual(W + 1);
      expect(p.y).toBeGreaterThanOrEqual(-1);
      expect(p.y).toBeLessThanOrEqual(H + 1);
      expect(p.span).toBeGreaterThan(0);
    }
  });

  it('finds a town by name and gives its place', () => {
    const s = world.political.settlements.find((x) => x.kind === 'town')!;
    const [first] = searchPlaces(placeIndex(world, features, realms), s.name.slice(0, 5));
    expect(first).toBeTruthy();
    const hit = searchPlaces(placeIndex(world, features, realms), s.name).find((p) => p.ref === s.id && p.kind === 'town')!;
    expect([hit.x, hit.y]).toEqual([s.x, s.y]);
    expect(hit.detail).toContain('Town');
  });

  it('includes pins, area names and renamed features', () => {
    const w = generateWorld(params);
    const notes = notesOf(w);
    addPin(notes, 'cave', 40, 50).name = 'Wyrmhollow';
    addText(
      notes,
      [
        [10, 10],
        [30, 14],
      ],
      'The Ashen March',
    );
    const f = features.features.find((x) => x.kind === 'range') ?? features.features[0];
    w.featureNames = [{ kind: f.kind, x: f.ax, y: f.ay, name: 'Spine of Ulmar' }];
    const idx = placeIndex(w, buildFeatures(w), realms);
    const pin = searchPlaces(idx, 'wyrm')[0];
    expect(pin.kind).toBe('pin');
    expect([pin.x, pin.y]).toEqual([40, 50]);
    const area = searchPlaces(idx, 'ashen')[0];
    expect(area.kind).toBe('area');
    expect(area.x).toBe(20);
    expect(searchPlaces(idx, 'ulmar')[0]?.name).toBe('Spine of Ulmar');
  });
});
