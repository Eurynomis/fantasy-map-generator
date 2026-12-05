import { isThaiMap, houseTh, placeTh, realmName, realmTh } from '../i18n/mapnames';
import { domainName, domainTh, houseLabel } from './houses';
import { featureLabel, featureShownTh, type FeatureData, type FeatureKind } from './features';
import { CULTURES } from './names';
import { ROLES, roleOf, roleTerms } from './realm-info';
import { tr } from '../i18n';
import { PIN_TITLES } from './notes';
import type { World } from './world';

/**
 * Finding a place by name: every name on the map (towns, realms, mountain
 * ranges, seas, pins, area names) in one list, ranked against what was typed.
 * Pure data, so it runs in tests; the search box is in ui/search.ts.
 */

export type PlaceKind = 'capital' | 'town' | 'village' | 'fort' | 'realm' | 'house' | 'fief' | FeatureKind | 'pin' | 'area';

export interface Place {
  kind: PlaceKind;
  /** In the map language. */
  name: string;
  /** The same name in the other language (English when the map is Thai and the other way round), so both are found. */
  alt?: string;
  /** Second line: "Town · Kingdom of Varorith", "Mountain range"… */
  detail: string;
  /** Words of the town's role (id, English and Thai names): a search for a role finds the places that have it. */
  roleTerms?: string[];
  /** Where to look (cells) and roughly how big it is (cells across). */
  x: number;
  y: number;
  span: number;
  /** The thing itself, for highlighting: a settlement, kingdom, pin or area-name id, or a feature index. */
  ref: number;
}

const KIND_TITLE: Record<PlaceKind, string> = {
  capital: 'Capital',
  town: 'Town',
  village: 'Village',
  fort: 'Fort',
  realm: 'Realm',
  house: 'Noble house',
  fief: 'Fief',
  range: 'Mountain range',
  forest: 'Forest',
  desert: 'Desert',
  lake: 'Lake',
  ocean: 'Ocean',
  sea: 'Sea',
  bay: 'Bay',
  pin: 'Pin',
  area: 'Area name',
};

/** Ties in the ranking go to the bigger kind of place. */
const KIND_ORDER: Record<PlaceKind, number> = {
  realm: 0,
  house: 0.5,
  fief: 0.6,
  capital: 1,
  ocean: 2,
  sea: 3,
  range: 4,
  town: 5,
  forest: 6,
  desert: 7,
  lake: 8,
  bay: 9,
  area: 10,
  pin: 11,
  fort: 12,
  village: 13,
};

export interface RealmAnchor {
  id: number;
  labelX: number;
  labelY: number;
  area: number;
}

/** Where a fief's name is drawn (`render/fiefs.ts` makes these); without them houses and fiefs are found at their seats. */
export interface FiefAnchor {
  /** House id. */
  id: number;
  labelX: number;
  labelY: number;
  area: number;
}

export function placeIndex(world: World, features: FeatureData | null, realms: readonly RealmAnchor[], fiefs: readonly FiefAnchor[] = []): Place[] {
  const out: Place[] = [];
  const { kingdoms, settlements } = world.political;
  const thai = isThaiMap();
  /** [shown, other] for a name that has an English and a Thai form. */
  const pair = (en: string, th: string): { name: string; alt: string } => (thai ? { name: th, alt: en } : { name: en, alt: th });
  const realmOf = (id: number) => (id >= 0 && kingdoms[id] ? realmName(kingdoms[id]) : undefined);
  for (const r of realms) {
    const k = kingdoms[r.id];
    if (!k) continue;
    const culture = CULTURES.find((c) => c.id === k.culture)?.name;
    out.push({ kind: 'realm', ...pair(k.name, realmTh(k)), detail: culture ? `Realm · ${culture}` : 'Realm', x: r.labelX, y: r.labelY, span: Math.sqrt(r.area) * 1.3, ref: k.id });
  }
  for (const s of settlements) {
    const realm = realmOf(s.kingdom);
    const role = roleOf(world, s);
    out.push({ kind: s.kind, ...pair(s.name, placeTh(s)), detail: `${KIND_TITLE[s.kind]}${realm ? ` · ${realm}` : ''} · ${ROLES[role]}`, roleTerms: roleTerms(role, tr(ROLES[role])), x: s.x, y: s.y, span: s.kind === 'capital' ? 64 : s.kind === 'village' ? 36 : 48, ref: s.id });
  }
  for (const h of world.political.houses ?? []) {
    const k = kingdoms[h.kingdom];
    const seat = settlements.find((s) => s.id === h.seat);
    if (!k || !seat) continue;
    const a = fiefs.find((f) => f.id === h.id);
    const x = a?.labelX ?? seat.x;
    const y = a?.labelY ?? seat.y;
    const span = a ? Math.max(24, Math.sqrt(a.area) * 1.3) : 48;
    out.push({ kind: 'house', ...pair(houseLabel(h), `ตระกูล ${houseTh(h)}`), detail: `${h.royal ? 'Royal house' : 'Noble house'} · ${realmName(k)}`, x, y, span, ref: h.id });
    out.push({ kind: 'fief', ...pair(domainName(k, h, seat), domainTh(k, h, seat)), detail: `Fief · ${realmName(k)}`, x, y, span, ref: h.id });
  }
  if (features) {
    features.features.forEach((f, i) => {
      const n = f.spine.length / 2;
      const mid = Math.floor(n / 2);
      const x = n ? f.spine[mid * 2] : f.ax;
      const y = n ? f.spine[mid * 2 + 1] : f.ay;
      // The name runs along the spine: show all of it.
      let len = 0;
      for (let j = 1; j < n; j++) len += Math.hypot(f.spine[j * 2] - f.spine[j * 2 - 2], f.spine[j * 2 + 1] - f.spine[j * 2 - 1]);
      out.push({ kind: f.kind, ...pair(featureLabel(world, features, f), featureShownTh(world, features, f)), detail: KIND_TITLE[f.kind], x, y, span: Math.max(len * 1.4, Math.sqrt(f.area), 12), ref: i });
    });
  }
  for (const p of world.notes?.pins ?? []) {
    out.push({ kind: 'pin', name: p.name || PIN_TITLES[p.kind], detail: `Pin · ${PIN_TITLES[p.kind]}`, x: p.x, y: p.y, span: 40, ref: p.id });
  }
  for (const t of world.notes?.texts ?? []) {
    if (!t.pts.length) continue;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const [x, y] of t.pts) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    out.push({ kind: 'area', name: t.text, detail: 'Area name', x: (x0 + x1) / 2, y: (y0 + y1) / 2, span: Math.max(x1 - x0, y1 - y0, 10) * 1.3, ref: t.id });
  }
  return out.filter((p) => p.name.trim());
}

/** Lower case, without accents: "Æthel Ríð" → "aethel rid". */
export function fold(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/æ/gi, 'ae')
    .replace(/œ/gi, 'oe')
    .replace(/ð/gi, 'd')
    .replace(/þ/gi, 'th')
    .replace(/ø/gi, 'o')
    .replace(/ß/g, 'ss')
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .trim();
}

/**
 * How well `name` matches `q` (both folded); 0 is no match. A whole name beats
 * its start, the start of a word beats the middle of one, and letters in order
 * with gaps ("glntsk" → "Glantusk Heights") still count, but least.
 */
export function matchScore(name: string, q: string): number {
  if (!q) return 0;
  if (name === q) return 100;
  if (name.startsWith(q)) return 80 - Math.min(10, (name.length - q.length) / 4);
  const words = name.split(/[\s\-]+/);
  // "of" and "the" are not where anybody starts typing a name.
  const at = words.findIndex((w, i) => i > 0 && w.startsWith(q));
  if (at > 0) return 65 - Math.min(10, at);
  const i = name.indexOf(q);
  if (i >= 0 && q.length >= 2) return 45 - Math.min(10, i / 3);
  // Letters in order, gaps allowed: only for three or more letters, starting at a word's first letter.
  if (q.length < 3) return 0;
  let j = 0;
  let gaps = 0;
  let prev = -1;
  for (let c = 0; c < name.length && j < q.length; c++) {
    if (name[c] === q[j]) {
      if (j === 0 && c > 0 && name[c - 1] !== ' ') continue;
      if (prev >= 0 && c > prev + 1) gaps++;
      prev = c;
      j++;
    }
  }
  return j === q.length ? Math.max(5, 30 - gaps * 4) : 0;
}

/** The best `limit` places for `query`, best first. */
export const ROLE_LIMIT = 40;

export function searchPlaces(index: readonly Place[], query: string, limit = 12): Place[] {
  const q = fold(query);
  if (!q) return [];
  const scored: { p: Place; s: number }[] = [];
  let byRole = false;
  for (const p of index) {
    const named = Math.max(matchScore(fold(p.name), q), p.alt ? matchScore(fold(p.alt), q) * 0.95 : 0);
    // A role matches below any name that matches as well as it does; a whole-word role ("port") beats a loose one.
    let role = 0;
    if (p.roleTerms && q.length >= 2) for (const t of p.roleTerms) role = Math.max(role, matchScore(fold(t), q) * 0.5);
    if (role > named) byRole = true;
    const s = Math.max(named, role);
    if (s > 0) scored.push({ p, s });
  }
  scored.sort((a, b) => b.s - a.s || KIND_ORDER[a.p.kind] - KIND_ORDER[b.p.kind] || a.p.name.localeCompare(b.p.name));
  return scored.slice(0, byRole ? Math.max(limit, ROLE_LIMIT) : limit).map((x) => x.p);
}

export function placeKindTitle(kind: PlaceKind): string {
  return KIND_TITLE[kind];
}
