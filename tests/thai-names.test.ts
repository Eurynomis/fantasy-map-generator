import { afterEach, describe, expect, it } from 'vitest';
import { MapDoc } from '../src/edit/history';
import { buildFeatures, featureShown, renameFeature } from '../src/gen/features';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { fold, placeIndex, searchPlaces } from '../src/gen/search';
import { generateWorld } from '../src/gen/world';
import { houseLabel, placeName, realmName, setMapLang, thaiFeature, thaiPlace, thaiRealm, thaiTitle, titleName } from '../src/i18n/mapnames';
import { thaiName } from '../src/i18n/translit';
import { CULTURES, makeName } from '../src/gen/names';
import { createRng } from '../src/core/random';
import { renameRealmPlaces } from '../src/edit/political-edit';
import { parseProject, serializeProject } from '../src/io/project';
import { drawFeatureLabels } from '../src/render/feature-labels';
import { VINTAGE } from '../src/render/style';
import { graphemes } from '../src/render/text';

const params = { ...DEFAULT_PARAMS, seed: 'winter-crown-1228', width: 288, height: 192 };
const world = generateWorld(params);
afterEach(() => setMapLang('en'));

const THAI_NAME = /^[ก-๙ ’'\-.]+$/;

describe('English names written in Thai', () => {
  it('spells a name by its sounds, as the user asked', () => {
    expect(thaiName('Gozkaikadur')).toBe('กอซไกคาดูร์');
    expect(thaiName('Hejeisheto')).toBe('เฮเจเชโท');
  });

  it('puts the Thai title words in front: kingdom, empire, sultanate, house, lake, mountains', () => {
    expect(thaiRealm('Kingdom of Varorith')).toMatch(/^ราชอาณาจักร/);
    expect(thaiRealm('Valena Empire')).toMatch(/^จักรวรรดิ/);
    expect(thaiRealm('Sultanate of Dubad')).toMatch(/^รัฐสุลต่าน/);
    expect(thaiFeature('Lake Skagor')).toMatch(/^ทะเลสาบ/);
    expect(thaiFeature('The Ember Mountains')).toMatch(/^เทือกเขา/);
    expect(thaiFeature('Sea of Storms')).toMatch(/^ทะเล/);
  });

  it('every generated name comes out as clean Thai: only Thai letters, no mark without its consonant', () => {
    const data = buildFeatures(world);
    const names = [
      ...world.political.kingdoms.map((k) => thaiRealm(k.name)),
      ...world.political.settlements.map((s) => thaiPlace(s.name)),
      ...data.features.map((f) => thaiFeature(f.name)),
      thaiTitle(world.title),
    ];
    expect(names.length).toBeGreaterThan(30);
    for (const n of names) {
      expect(n, n).toMatch(THAI_NAME);
      for (const g of graphemes(n)) expect(/^[\p{M}ำ]/u.test(g), `“${n}”: a cluster starts with a mark`).toBe(false);
      expect(/([่้๊๋]){2}/.test(n), `“${n}”: two tone marks in a row`).toBe(false);
    }
  });
});

describe('the map language is a setting of its own', () => {
  it('shows the English name until the map is Thai, and the Thai one after', () => {
    const k = { name: 'Kingdom of Varorith' };
    expect(realmName(k)).toBe('Kingdom of Varorith');
    setMapLang('th');
    expect(realmName(k)).toMatch(/^ราชอาณาจักร/);
    expect(placeName({ name: 'Gozkaikadur' })).toBe('กอซไกคาดูร์');
    expect(houseLabel({ name: 'Aldermere' })).toMatch(/^ตระกูล /);
  });

  it('a Thai name the user typed wins over the rule, and the English name stays as it was', () => {
    const s = { name: 'Gozkaikadur', nameTh: 'นครสวรรค์' };
    setMapLang('th');
    expect(placeName(s)).toBe('นครสวรรค์');
    setMapLang('en');
    expect(placeName(s)).toBe('Gozkaikadur');
    expect(titleName('The Continent of Mapam', 'แผ่นดินมาปัม')).toBe('The Continent of Mapam');
    setMapLang('th');
    expect(titleName('The Continent of Mapam', 'แผ่นดินมาปัม')).toBe('แผ่นดินมาปัม');
  });
});

describe('searching in Thai', () => {
  const features = buildFeatures(world);
  const realms = world.political.kingdoms.map((k) => {
    const cap = world.political.settlements.find((s) => s.id === k.capital) ?? world.political.settlements.find((s) => s.kingdom === k.id)!;
    return { id: k.id, labelX: cap.x, labelY: cap.y, area: 400 };
  });
  it('finds a town by its Thai spelling, and still by its English one', () => {
    setMapLang('th');
    const s = world.political.settlements.find((x) => x.kind === 'capital')!;
    const index = placeIndex(world, features, realms);
    const thai = thaiPlace(s.name);
    const byThai = searchPlaces(index, thai).find((p) => p.kind === 'capital' && p.ref === s.id);
    expect(byThai?.name).toBe(thai);
    const byLatin = searchPlaces(index, fold(s.name)).find((p) => p.kind === 'capital' && p.ref === s.id);
    expect(byLatin?.name).toBe(thai);
  });

  it('finds a place by the Thai name the user typed', () => {
    const w = structuredClone(world);
    const s = w.political.settlements.find((x) => x.kind === 'town')!;
    s.nameTh = 'เวียงทองคำ';
    setMapLang('th');
    const hit = searchPlaces(placeIndex(w, buildFeatures(w), realms), 'เวียงทอง').find((p) => p.ref === s.id && p.kind === 'town');
    expect(hit?.name).toBe('เวียงทองคำ');
  });
});

describe('Thai names are kept: undo, redo and the project file', () => {
  it('the Thai name of a town, a house and the map title survive undo, redo and save/open', async () => {
    const w = structuredClone(world);
    const doc = new MapDoc(w);
    const s = doc.world.political.settlements[0];
    doc.begin();
    s.nameTh = 'นครไทยงาม';
    doc.world.titleTh = 'แผนที่ทดสอบ';
    const h = doc.world.political.houses![0];
    h.nameTh = 'บ้านแสนสุข';
    h.leaderTh = 'ขุนศึก';
    h.domainTh = 'แคว้นเหนือ';
    doc.commit('Thai names', { kind: 'political' });

    const file = JSON.parse(JSON.stringify(await serializeProject(doc.world)));
    const back = (await parseProject(JSON.stringify(file))).world;
    expect(back.titleTh).toBe('แผนที่ทดสอบ');
    expect(back.political.settlements.find((x) => x.id === s.id)?.nameTh).toBe('นครไทยงาม');
    const bh = back.political.houses!.find((x) => x.id === h.id)!;
    expect([bh.nameTh, bh.leaderTh, bh.domainTh]).toEqual(['บ้านแสนสุข', 'ขุนศึก', 'แคว้นเหนือ']);

    doc.undo();
    expect(doc.world.titleTh).toBeUndefined();
    expect(doc.world.political.settlements.find((x) => x.id === s.id)?.nameTh).toBeUndefined();
    doc.redo();
    expect(doc.world.titleTh).toBe('แผนที่ทดสอบ');
    expect(doc.world.political.settlements.find((x) => x.id === s.id)?.nameTh).toBe('นครไทยงาม');
  });

  it('a feature keeps its Thai name when only the English name changes, and loses it when cleared', () => {
    const w = structuredClone(world);
    const data = buildFeatures(w);
    const f = data.features.find((x) => x.kind === 'forest')!;
    renameFeature(w, data, f, 'Old Weald', 'ป่าศักดิ์สิทธิ์');
    renameFeature(w, data, f, 'Elder Weald');
    expect(w.featureNames).toHaveLength(1);
    expect(w.featureNames![0]).toMatchObject({ name: 'Elder Weald', nameTh: 'ป่าศักดิ์สิทธิ์' });
    renameFeature(w, data, f, 'Elder Weald', null);
    expect(w.featureNames![0].nameTh).toBeUndefined();
  });

  it('a malformed Thai name in a file is dropped, not fatal', async () => {
    const file = JSON.parse(JSON.stringify(await serializeProject(world)));
    file.settlements[0].nameTh = { evil: true };
    file.titleTh = 42;
    const back = (await parseProject(JSON.stringify(file))).world;
    expect(back.political.settlements.find((x) => x.id === file.settlements[0].id)?.nameTh).toBeUndefined();
    expect(back.titleTh).toBeUndefined();
  });
});

/** A canvas that only records what is drawn. */
function recorder() {
  const drawn: { text: string; font: string }[] = [];
  const ctx: { font: string } & Record<string, unknown> = {
    font: '',
    measureText: (s: string) => ({ width: s.length * 7 }),
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    strokeText() {},
    fillText(text: string) {
      drawn.push({ text, font: ctx.font });
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, drawn };
}

describe('curved Thai names on the map', () => {
  for (const th of ['ป่าศักดิ์สิทธิ์', 'ทุ่งน้ำค้าง']) {
    it(`“${th}” is drawn cluster by cluster along the curve, upright and without spacing`, () => {
      const w = structuredClone(world);
      const data = buildFeatures(w);
      // The biggest region of its kind carries the name; zoomed in, so that it is certainly drawn.
      const f = [...data.features].filter((x) => x.kind === (th.startsWith('ป่า') ? 'forest' : 'desert')).sort((a, b) => b.area - a.area)[0] ?? data.features.filter((x) => x.kind === 'range')[0];
      renameFeature(w, data, f, 'Test Name', th);
      setMapLang('th');
      expect(featureShown(w, data, f)).toBe(th);
      const { ctx, drawn } = recorder();
      const view = { width: 1400, height: 900, scale: 5, ox: -f.ax * 5 + 700, oy: -f.ay * 5 + 450, ui: 1 };
      const placed = drawFeatureLabels(ctx, w, data, VINTAGE, view as never, []);
      expect(placed.some((p) => p.id === f.id)).toBe(true);
      const letters = drawn.map((d) => d.text);
      const want = graphemes(th);
      const at = letters.join('|').indexOf(want.join('|'));
      expect(at, `clusters of ${th} not drawn in order`).toBeGreaterThanOrEqual(0);
      // Marks are never alone on the canvas, and Thai is not set in italics.
      for (const d of drawn.filter((d) => d.text.length)) expect(/^[\p{M}ำ]/u.test(d.text), `“${d.text}” drawn alone`).toBe(false);
      expect(drawn.some((d) => /italic/.test(d.font) && /[ก-ฮ]/.test(d.text))).toBe(false);
    });
  }
});

describe('the Siamese culture', () => {
  const siam = CULTURES.find((c) => c.id === 'siam')!;
  const FIRST = /^(นคร|เวียง|กรุง|เมือง|เชียง)/;
  const LAST = /(บุรี|ปุระ|นคร)$/;

  it('is there to pick, and the generator never picks it on its own', () => {
    expect(siam).toBeTruthy();
    expect(siam.manual).toBe(true);
    for (const seed of ['winter-crown-1228', 'northern-shore-7583', 'ember-vale-5894']) {
      const w = generateWorld({ ...DEFAULT_PARAMS, seed, width: 288, height: 192 });
      expect(w.political.kingdoms.some((k) => k.culture === 'siam'), seed).toBe(false);
    }
  });

  it('makes names that read as old Siamese places: นคร…, เวียง…, …บุรี, …ปุระ', () => {
    const rng = createRng('siam-names');
    const th = Array.from({ length: 200 }, () => thaiPlace(makeName(siam, rng)));
    for (const n of th) expect(n).toMatch(THAI_NAME);
    expect(th.some((n) => FIRST.test(n))).toBe(true);
    expect(th.some((n) => LAST.test(n))).toBe(true);
    expect(th.some((n) => /บุรี$/.test(n))).toBe(true);
    expect(th.some((n) => /ปุระ$/.test(n))).toBe(true);
    expect(new Set(th).size).toBeGreaterThan(60);
  });

  it('a realm switched to it gets Siamese names for its places, in Thai too', () => {
    const w = structuredClone(world);
    const k = w.political.kingdoms[0];
    k.culture = 'siam';
    expect(renameRealmPlaces(w, k.id)).toBeGreaterThan(0);
    const mine = w.political.settlements.filter((s) => s.kingdom === k.id);
    setMapLang('th');
    const shown = mine.map((s) => placeName(s).replace(/^ป้อม/, ''));
    expect(shown.filter((n) => FIRST.test(n) || LAST.test(n) || /[ก-ฮ]/.test(n)).length).toBe(shown.length);
    expect(shown.some((n) => FIRST.test(n) || LAST.test(n))).toBe(true);
  });

  it('its realm names take the Thai forms: กรุง…, นคร…, ราชอาณาจักร…', () => {
    expect(thaiRealm('Krung Kaewburi')).toBe('กรุงแก้วบุรี');
    expect(thaiRealm('Nakhon Sawan')).toBe('นครสวรรค์');
    expect(thaiRealm('Kingdom of Thongburi')).toBe('ราชอาณาจักรทองบุรี');
  });
});
