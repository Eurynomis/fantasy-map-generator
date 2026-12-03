import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRng } from '../src/core/random';
import { MapDoc } from '../src/edit/history';
import { addSettlement, renameRealmPlaces, sampleRealmNames, suggestKingdomName, suggestName } from '../src/edit/political-edit';
import { NameBook, NameModel, parseNameList } from '../src/gen/names';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { generateWorld } from '../src/gen/world';

const params = { ...DEFAULT_PARAMS, seed: 'winter-crown-1228', width: 288, height: 192 };

/** Some names from one made-up language: two-syllable, soft, ending in -wyn / -ael / -oth. */
const LIST = [
  'Caerwyn', 'Eilowyn', 'Morvael', 'Tirnoth', 'Gwenael', 'Bryndoth', 'Lliswyn', 'Corrael', 'Dinoth', 'Maelwyn',
  'Ystrael', 'Penoth', 'Hafwyn', 'Talael', 'Rhydoth', 'Aberwyn', 'Llanael', 'Carnoth', 'Bedwyn', 'Glynael',
];

describe('pasted name lists', () => {
  it('splits on lines, commas and semicolons, trims and drops repeats', () => {
    expect(parseNameList(' Aldmere\nBrindle, Cothe;; brindle \r\n\n  Dun  Holt ')).toEqual(['Aldmere', 'Brindle', 'Cothe', 'Dun Holt']);
    expect(parseNameList('')).toEqual([]);
    expect(parseNameList(Array.from({ length: 50 }, (_, i) => `N${i}`).join(','), 10)).toHaveLength(10);
    expect(parseNameList('x'.repeat(100))[0]).toHaveLength(60);
  });
});

describe('names that sound like a list', () => {
  it('makes new names, never a copy, from the list’s beginnings and letters', () => {
    const model = new NameModel(LIST);
    const rng = createRng('model');
    const starts = new Set(LIST.map((n) => n.slice(0, 2).toLowerCase()));
    const letters = new Set(LIST.join('').toLowerCase());
    const made = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const n = model.make(rng);
      if (!n) continue;
      made.add(n);
      expect(LIST.map((x) => x.toLowerCase())).not.toContain(n.toLowerCase());
      expect(starts.has(n.slice(0, 2).toLowerCase())).toBe(true);
      for (const ch of n.toLowerCase()) expect(letters.has(ch)).toBe(true);
      expect(n[0]).toBe(n[0].toUpperCase());
      expect(n.length).toBeGreaterThanOrEqual(3);
      expect(n.length).toBeLessThanOrEqual(14);
    }
    // Plenty of different names, and most keep the list's endings.
    expect(made.size).toBeGreaterThan(15);
    const endings = [...made].filter((n) => /(wyn|ael|oth)$/.test(n)).length;
    expect(endings / made.size).toBeGreaterThan(0.6);
  });

  it('is the same for the same seed', () => {
    const a = new NameModel(LIST);
    const r1 = createRng('same');
    const r2 = createRng('same');
    expect(Array.from({ length: 8 }, () => a.make(r1))).toEqual(Array.from({ length: 8 }, () => a.make(r2)));
  });

  it('uses the list in order, skipping names already on the map, then makes new ones', () => {
    const book = new NameBook(createRng('book'));
    book.reserve('Eilowyn');
    expect(book.custom(['Caerwyn', 'Eilowyn', 'Morvael'], 'list')).toBe('Caerwyn');
    expect(book.custom(['Caerwyn', 'Eilowyn', 'Morvael'], 'list')).toBe('Morvael');
    const next = book.custom(LIST.slice(0, 3), 'list')!;
    expect(next).toBeTruthy();
    expect(['Caerwyn', 'Eilowyn', 'Morvael']).not.toContain(next);
    // 'similar' never hands out a name from the list itself.
    const fresh = new NameBook(createRng('b2'));
    for (let i = 0; i < 10; i++) expect(LIST).not.toContain(fresh.custom(LIST, 'similar'));
    expect(fresh.custom([], 'list')).toBeNull();
  });
});

describe('a realm’s own names on the map', () => {
  afterEach(() => vi.restoreAllMocks());
  it('names a new town from the realm’s list', () => {
    const w = generateWorld(params);
    const k = w.political.kingdoms[0];
    k.customNames = ['Zarakhel', 'Quorwen'];
    k.nameMode = 'list';
    const cap = w.political.settlements.find((s) => s.id === k.capital)!;
    const cell = cap.y * w.params.width + cap.x;
    expect(suggestName(w, cell)).toBe('Zarakhel');
    expect(sampleRealmNames(w, k, 2)).toEqual(['Zarakhel', 'Quorwen']);
    expect(suggestKingdomName(w, k)).toMatch(/Zarakhel|Quorwen/);
    // A town founded in the realm takes the next free name.
    let s = null;
    for (let d = 2; d < 30 && !s; d++) {
      for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d]]) {
        const x = cap.x + dx;
        const y = cap.y + dy;
        if (w.political.territory[y * w.params.width + x] === k.id && (s = addSettlement(w, x, y, 'village'))) break;
      }
    }
    expect(s?.name).toBe('Zarakhel');
  });

  it('renames all of a realm’s places in one undo step, capital first, forts kept as forts', () => {
    const doc = new MapDoc(generateWorld(params));
    const w = doc.world;
    const k = w.political.kingdoms.find((kk) => w.political.settlements.filter((s) => s.kingdom === kk.id).length >= 3)!;
    const before = w.political.settlements.map((s) => s.name);
    doc.begin();
    k.customNames = LIST;
    k.nameMode = 'list';
    const n = renameRealmPlaces(w, k.id);
    expect(doc.commit('Rename', { kind: 'political' })).toBe(true);
    const own = doc.world.political.settlements.filter((s) => s.kingdom === k.id);
    expect(n).toBe(own.length);
    expect(own.find((s) => s.kind === 'capital')!.name).toBe(LIST[0]);
    for (const s of own) {
      const bare = s.kind === 'fort' ? s.name.replace(/^Fort /, '') : s.name;
      if (s.kind === 'fort') expect(s.name.startsWith('Fort ')).toBe(true);
      expect(bare.length).toBeGreaterThan(2);
    }
    // Other realms keep their names.
    doc.world.political.settlements.forEach((s, i) => {
      if (s.kingdom !== k.id) expect(s.name).toBe(before[i]);
    });
    doc.undo();
    expect(doc.world.political.settlements.map((s) => s.name)).toEqual(before);
    expect(doc.world.political.kingdoms[k.id].customNames).toBeUndefined();
  });

  it('names in the realm’s language when it changes', () => {
    // New names are drawn from a clock-seeded generator; a fixed clock keeps this statistical check repeatable.
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    const w = generateWorld(params);
    const k = w.political.kingdoms[0];
    k.culture = 'dwarven';
    const dwarven = sampleRealmNames(w, k, 12);
    k.culture = 'sylvan';
    const sylvan = sampleRealmNames(w, k, 12);
    // Different phonologies: the two sets share no names and differ in their letters.
    expect(dwarven.filter((n) => sylvan.includes(n))).toEqual([]);
    const share = (names: string[], re: RegExp) => names.filter((n) => re.test(n)).length;
    expect(share(sylvan, /(iel|orn|ion|wen|dor|las|ar|ith|anor|aeth|iath|onde)$/)).toBeGreaterThan(share(dwarven, /(iel|orn|ion|wen|dor|las|ar|ith|anor|aeth|iath|onde)$/));
  });
});

describe('pronounceable made-up names', () => {
  it('opens with at most two consonant sounds, unless the list does', () => {
    const rng = createRng('open');
    const m = new NameModel(LIST);
    for (let i = 0; i < 200; i++) {
      const n = m.make(rng);
      if (n) expect(n.toLowerCase().replace(/th|sh|ch|kh|ph|ll|rh|gw|dd|ff/g, 'T')).not.toMatch(/^[^aeiouy]{3}/);
    }
    const str = new NameModel(['Strand', 'Strathmore', 'Strelling', 'Stromhold']);
    const made = Array.from({ length: 20 }, () => str.make(rng)).filter(Boolean) as string[];
    expect(made.some((n) => n.startsWith('Str'))).toBe(true);
  });
});
