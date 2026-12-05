/**
 * The names written on the map, in the map's own language: English as generated, or Thai.
 *
 * The map language is a setting apart from the interface language (a Thai reader may want an English map, or the
 * other way round). Names are stored in English; the Thai form is made when a name is shown: from the Thai name
 * the user typed for it if there is one (`nameTh`), else by rule (translit.ts and the word lists in th/places.ts).
 */
import { thaiName, thaiWord } from './translit';
import { TITLE_WORDS } from './th/titles';
import { DESERT_ADJ, DESERT_END, FOREST_ADJ, FOREST_END, RANGE_END, RANGE_MID, RANGE_PRE, REALM_AFTER, REALM_BEFORE, TITLE_FORMS_TH, WATER_COL, WATER_LAKE, WATER_OF } from './th/places';

export type MapLang = 'en' | 'th';

let current: MapLang = 'en';
const listeners = new Set<(l: MapLang) => void>();

export function detectMapLang(saved: string | null | undefined, browser: string | undefined): MapLang {
  if (saved === 'en' || saved === 'th') return saved;
  return /^th\b/i.test(browser ?? '') ? 'th' : 'en';
}
export function getMapLang(): MapLang {
  return current;
}
export function setMapLang(l: MapLang): void {
  if (l === current) return;
  current = l;
  for (const fn of listeners) fn(l);
}
export function onMapLang(fn: (l: MapLang) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export const isThaiMap = (): boolean => current === 'th';

const THAI = /[฀-๿]/;
const has = (s: string) => THAI.test(s);

// ------------------------------------------------------------------ Thai forms by rule

/** A single proper name (a town, a family, a person). */
export function thaiPlace(name: string): string {
  if (has(name)) return name;
  const fort = /^Fort (.+)$/.exec(name);
  if (fort) return 'ป้อม' + thaiName(fort[1]);
  return thaiName(name);
}

const BEFORE = Object.entries(REALM_BEFORE).sort((a, b) => b[0].length - a[0].length);
const AFTER = Object.entries(REALM_AFTER).sort((a, b) => b[0].length - a[0].length);

/** "Kingdom of Varorith" → ราชอาณาจักรวาโรริธ. */
export function thaiRealm(name: string): string {
  if (has(name)) return name;
  const n = name.trim().replace(/\s+/g, ' ');
  for (const [en, th] of BEFORE) if (n.startsWith(en + ' ') && n.length > en.length + 1) return th + thaiRealm(n.slice(en.length + 1));
  for (const [en, th] of AFTER) if (n.endsWith(' ' + en) && n.length > en.length + 1) return th + thaiRealm(n.slice(0, n.length - en.length - 1));
  return thaiName(n);
}

/** The family name of a house (without "ตระกูล"). */
export const thaiHouse = thaiPlace;
/** A person: "Aldric". */
export const thaiPerson = thaiPlace;

const w = (map: Record<string, string>, k: string): string | undefined => map[k];

function mergeFirst(...maps: Record<string, string>[]): Record<string, string> {
  return Object.assign({}, ...maps.reverse());
}
const ANY_WORD = mergeFirst(RANGE_PRE, FOREST_ADJ, DESERT_ADJ, WATER_OF, WATER_COL, WATER_LAKE, RANGE_END, FOREST_END, DESERT_END);

function rangeTh(rest: string): string | null {
  const m = /^(\S+) (\S+)$/.exec(rest);
  if (!m) return null;
  const end = w(RANGE_END, m[2]);
  if (!end) return null;
  const pre = w(RANGE_PRE, m[1]);
  if (pre) return end + pre;
  // pre+mid: Ironfang
  for (const [p, pt] of Object.entries(RANGE_PRE))
    if (m[1].startsWith(p)) {
      const mid = w(RANGE_MID, m[1].slice(p.length));
      if (mid) return end + mid + pt;
    }
  return null;
}

/** A generated name of a mountain range, wood, desert, lake or sea; anything else, word by word. */
export function thaiFeature(name: string): string {
  if (has(name)) return name;
  const n = name.trim().replace(/\s+/g, ' ');
  const bare = n.replace(/^The /, '');
  let m: RegExpExecArray | null;
  const r = rangeTh(bare);
  if (r) return r;
  if ((m = /^(\S+) (\S+)$/.exec(bare))) {
    if (FOREST_END[m[2]] && (FOREST_ADJ[m[1]] || m[1] === 'Hunter’s')) return FOREST_END[m[2]] + FOREST_ADJ[m[1]];
    if (DESERT_END[m[2]] && DESERT_ADJ[m[1]]) return DESERT_END[m[2]] + DESERT_ADJ[m[1]];
    if (m[2] === 'Ocean' && WATER_COL[m[1]]) return 'มหาสมุทร' + WATER_COL[m[1]];
    if (m[2] === 'Sea' && WATER_COL[m[1]]) return 'ทะเล' + WATER_COL[m[1]];
    if (m[2] === 'Bay' && WATER_COL[m[1]]) return 'อ่าว' + WATER_COL[m[1]];
    if (m[2] === 'Lake' && WATER_LAKE[m[1]]) return 'ทะเลสาบ' + WATER_LAKE[m[1]];
    if (m[1] === 'Lake') return 'ทะเลสาบ' + thaiName(m[2]);
  }
  if ((m = /^(\S+)mere$/.exec(bare)) && WATER_LAKE[m[1]]) return 'ทะเลสาบ' + WATER_LAKE[m[1]];
  if ((m = /^Lake of (\S+)$/.exec(bare))) return 'ทะเลสาบแห่ง' + (WATER_OF[m[1]] ?? thaiName(m[1]));
  if ((m = /^Ocean of (\S+)$/.exec(bare))) return 'มหาสมุทรแห่ง' + (WATER_OF[m[1]] ?? thaiName(m[1]));
  if ((m = /^Sea of (\S+)$/.exec(bare))) return 'ทะเลแห่ง' + (WATER_OF[m[1]] ?? thaiName(m[1]));
  if ((m = /^Bay of (.+)$/.exec(bare))) return 'อ่าว' + (WATER_OF[m[1]] ?? thaiPlace(m[1]));
  if ((m = /^Gulf of (.+)$/.exec(bare))) return 'อ่าวใหญ่' + (WATER_OF[m[1]] ?? thaiPlace(m[1]));
  // Unknown: each word by its meaning if it is a known one, else by sound.
  return bare
    .split(' ')
    .map((x) => ANY_WORD[x] ?? thaiName(x))
    .join('');
}

/** "The Realms of Varo" → อาณาจักรแห่งวาโร. The name inside a form is written by sound. */
export function thaiTitle(title: string): string {
  if (has(title)) return title;
  for (const [form, th] of Object.entries(TITLE_FORMS_TH)) {
    if (!form.includes('{n}')) {
      if (title === form) return th;
      continue;
    }
    const [a, b] = form.split('{n}');
    if (title.startsWith(a) && title.endsWith(b) && title.length > a.length + b.length) return th.replace('{n}', thaiName(title.slice(a.length, title.length - b.length)));
  }
  return thaiName(title);
}

/** A land word and its seat's Thai name: plain words sit against the name (ดัชชีวัลมาร์), the royal lands are "of" it. */
export function domainThai(englishWord: string, seat: string): string {
  const word = TITLE_WORDS[englishWord] ?? englishWord;
  if (!seat) return word;
  const long = englishWord.includes(' ') || /Lands|Domain|District|Homeland|Hold|See|Hoard|Horde|Camp/.test(englishWord);
  return word + (long ? 'แห่ง' : '') + seat;
}

/** A rank or a title of a court ("Duke") in Thai. */
export function thaiRank(rank: string): string {
  return TITLE_WORDS[rank] ?? rank;
}

/** A fief's name: "Duchy of Valmar" → ดัชชีวัลมาร์; "Crown Lands of X" → ดินแดนราชบัลลังก์แห่งX. */
export function thaiDomain(name: string): string {
  if (has(name)) return name;
  const m = /^(.+?) of (.+)$/.exec(name);
  if (m && TITLE_WORDS[m[1]]) return domainThai(m[1], thaiPlace(m[2]));
  if (TITLE_WORDS[name]) return TITLE_WORDS[name];
  return thaiPlace(name);
}

// ------------------------------------------------------------------ the names as shown

type Named = { name: string; nameTh?: string };

// The Thai form of a name (the user's, else by rule), whatever the map language is.
export const realmTh = (k: Named): string => k.nameTh?.trim() || thaiRealm(k.name);
export const placeTh = (s: Named): string => s.nameTh?.trim() || thaiPlace(s.name);
export const houseTh = (h: Named): string => h.nameTh?.trim() || thaiHouse(h.name);
export const personTh = (h: { leader: string; leaderTh?: string }): string => h.leaderTh?.trim() || thaiPerson(h.leader);
export const featureTh = (en: string, th?: string): string => th?.trim() || thaiFeature(en);
export const titleTh = (title: string, th?: string): string => th?.trim() || thaiTitle(title);

/** A realm's name in the map language. */
export const realmName = (k: Named): string => (current === 'th' ? realmTh(k) : k.name);
/** A town's, village's or fort's name. */
export const placeName = (s: Named): string => (current === 'th' ? placeTh(s) : s.name);
/** A house's family name (no "House"). */
export const houseName = (h: Named): string => (current === 'th' ? houseTh(h) : h.name);
/** "House Aldor" / ตระกูล อัลดอร์. */
export const houseLabel = (h: Named): string => (current === 'th' ? `ตระกูล ${houseTh(h)}` : `House ${h.name}`);
export const personName = (h: { leader: string; leaderTh?: string }): string => (current === 'th' ? personTh(h) : h.leader);
/** A feature's name by its English text and, if the user gave one, its Thai text. */
export const featureName = (en: string, th?: string): string => (current === 'th' ? featureTh(en, th) : en);
export const titleName = (title: string, th?: string): string => (current === 'th' ? titleTh(title, th) : title);

/** The Thai spelling made by rule for any text (what a Thai name field starts from). */
export function suggestThai(kind: 'realm' | 'place' | 'house' | 'feature' | 'title' | 'domain' | 'person', en: string): string {
  switch (kind) {
    case 'realm':
      return thaiRealm(en);
    case 'feature':
      return thaiFeature(en);
    case 'title':
      return thaiTitle(en);
    case 'domain':
      return thaiDomain(en);
    default:
      return thaiPlace(en);
  }
}
export { thaiWord };
