import { BIOMES } from './biomes';
import { LAND } from './hydrology';
import { KM_PER_CELL } from './params';
import type { Kingdom, Settlement } from './political';
import type { World } from './world';

/**
 * Facts about realms and settlements shown on their cards: the form of
 * government, an estimate of the population, a settlement's role (harbour,
 * fortress, market town…). A value the user picked is stored on the kingdom or
 * settlement; until then it is worked out from the map, so it is never empty.
 */

export const GOVERNMENTS = {
  monarchy: 'Monarchy',
  kingdom: 'Kingdom',
  queendom: 'Queendom',
  empire: 'Empire',
  dynasty: 'Imperial dynasty',
  principality: 'Principality',
  duchy: 'Duchy',
  sultanate: 'Sultanate',
  shogunate: 'Shogunate',
  republic: 'Republic',
  oligarchy: 'Merchant oligarchy',
  council: 'Council of elders',
  freeCities: 'Free Cities',
  theocracy: 'Theocracy',
  clans: 'Clan council',
  jarldom: 'Jarldom',
  thanedom: 'Thanedom',
  khanate: 'Khanate',
  horde: 'Warband horde',
  tyranny: 'Tyranny',
  tribalConfederation: 'Tribal Confederation',
  magocracy: 'Magocracy',
  elvenCourt: 'Elven High Court',
  dwarvenHolds: 'Dwarven Holds',
  necrocracy: 'Necrocracy',
  dragonDominion: 'Dragon Dominion',
} as const;
export type Government = keyof typeof GOVERNMENTS;
export const GOVERNMENT_IDS = Object.keys(GOVERNMENTS) as Government[];

/** The government list as the realm card shows it: grouped, every government in exactly one group. */
export const GOVERNMENT_GROUPS: { title: string; ids: Government[] }[] = [
  { title: 'Kings & emperors', ids: ['monarchy', 'kingdom', 'queendom', 'empire', 'dynasty', 'principality', 'duchy', 'sultanate', 'shogunate'] },
  { title: 'Republics & councils', ids: ['republic', 'oligarchy', 'council', 'freeCities'] },
  { title: 'Faith', ids: ['theocracy'] },
  { title: 'Tribes & warlords', ids: ['clans', 'jarldom', 'thanedom', 'khanate', 'horde', 'tyranny', 'tribalConfederation'] },
  { title: 'Fantasy', ids: ['magocracy', 'elvenCourt', 'dwarvenHolds', 'necrocracy', 'dragonDominion'] },
];

/** Words in a realm's name that say how it is ruled ("Sultanate of …", "… Clans"). Specific forms first. */
const BY_NAME: [RegExp, Government][] = [
  [/\bdragon dominion\b/i, 'dragonDominion'],
  [/\bfree cit(?:y|ies)\b/i, 'freeCities'],
  [/\btribal confederation\b|\bconfederation\b/i, 'tribalConfederation'],
  [/\belven(?:hold| high court| court)\b|\bhigh court\b/i, 'elvenCourt'],
  [/\bmagocracy\b/i, 'magocracy'],
  [/\bnecrocracy\b/i, 'necrocracy'],
  [/\btheocracy\b/i, 'theocracy'],
  [/\bmerchant league\b/i, 'oligarchy'],
  [/\bcouncil of\b/i, 'council'],
  [/\bqueendom\b/i, 'queendom'],
  [/\bempire\b|\bimperium\b/i, 'empire'],
  [/\brepublic\b/i, 'republic'],
  [/\bsultanate\b|\bcaliphate\b|\bemirate\b/i, 'sultanate'],
  [/\bkhanate\b/i, 'khanate'],
  [/\bjarldom\b/i, 'jarldom'],
  [/\bclans\b/i, 'clans'],
  [/\bshogunate\b/i, 'shogunate'],
  [/\bdynasty\b|\bcelestial\b/i, 'dynasty'],
  [/\bprincipality\b/i, 'principality'],
  [/\bduchy\b|\bcounty\b|shire\b/i, 'duchy'],
  [/\bthanedom\b/i, 'thanedom'],
  [/\bholds\b/i, 'dwarvenHolds'],
  [/\bdominion\b|\bdread\b/i, 'tyranny'],
  [/\bhorde\b|\bwarlands\b/i, 'horde'],
  [/\bkingdom\b/i, 'kingdom'],
  [/\brealm\b|mark\b/i, 'monarchy'],
];

const BY_CULTURE: Record<string, Government> = {
  sylvan: 'council',
  nordic: 'jarldom',
  imperial: 'empire',
  desert: 'sultanate',
  eastern: 'dynasty',
  saxon: 'kingdom',
  dwarven: 'thanedom',
  dark: 'tyranny',
};

export function defaultGovernment(k: Pick<Kingdom, 'name' | 'culture'>): Government {
  for (const [re, g] of BY_NAME) if (re.test(k.name)) return g;
  return BY_CULTURE[k.culture] ?? 'monarchy';
}

export function governmentOf(k: Pick<Kingdom, 'name' | 'culture' | 'government'>): Government {
  return k.government && k.government in GOVERNMENTS ? k.government : defaultGovernment(k);
}

// ------------------------------------------------------------------ names that match the government

/** How a realm's name is written under each government: "Empire of Line", "Line Clans". */
export const GOV_NAME_FORM: Record<Government, { before?: string; after?: string }> = {
  monarchy: { before: 'Realm of' },
  kingdom: { before: 'Kingdom of' },
  queendom: { before: 'Queendom of' },
  empire: { before: 'Empire of' },
  dynasty: { after: 'Dynasty' },
  principality: { before: 'Principality of' },
  duchy: { before: 'Duchy of' },
  sultanate: { before: 'Sultanate of' },
  shogunate: { before: 'Shogunate of' },
  republic: { before: 'Republic of' },
  oligarchy: { before: 'Merchant League of' },
  council: { before: 'Council of' },
  freeCities: { before: 'Free Cities of' },
  theocracy: { before: 'Theocracy of' },
  clans: { after: 'Clans' },
  jarldom: { before: 'Jarldom of' },
  thanedom: { before: 'Thanedom of' },
  khanate: { before: 'Khanate of' },
  horde: { after: 'Horde' },
  tyranny: { before: 'Dominion of' },
  tribalConfederation: { before: 'Tribal Confederation of' },
  magocracy: { before: 'Magocracy of' },
  elvenCourt: { before: 'High Court of' },
  dwarvenHolds: { after: 'Holds' },
  necrocracy: { before: 'Necrocracy of' },
  dragonDominion: { before: 'Dragon Dominion of' },
};

/** Forms the name generator itself uses (names.ts) that are not one of the above; removed to find the bare name. */
const OLD_BEFORE = ['Caliphate of', 'County of', 'Imperium of', 'Elvenhold of', 'Elven High Court of', 'Confederation of', 'Mountain Kingdom of', 'Under-realm of', 'Dread Realm of', 'Warlands of', 'Celestial'];
const OLD_AFTER = ['Emirate', 'Vale', 'Empire'];
const OLD_JOINED = ['mark', 'shire'];

const ALL_BEFORE = [...new Set([...Object.values(GOV_NAME_FORM).flatMap((f) => (f.before ? [f.before] : [])), ...OLD_BEFORE])].sort((a, b) => b.length - a.length);
const ALL_AFTER = [...new Set([...Object.values(GOV_NAME_FORM).flatMap((f) => (f.after ? [f.after] : [])), ...OLD_AFTER])].sort((a, b) => b.length - a.length);

/**
 * The bare name inside a realm's name ("Empire of Line" → "Line"), and whether the name was in a
 * form the generator or this editor writes (`known`). A single bare word counts as known too.
 */
export function realmCore(name: string): { core: string; known: boolean } {
  const n = name.trim().replace(/\s+/g, ' ');
  const low = n.toLowerCase();
  for (const b of ALL_BEFORE) {
    const p = `${b.toLowerCase()} `;
    if (low.startsWith(p) && n.length > p.length) return { core: n.slice(p.length), known: true };
  }
  for (const a of ALL_AFTER) {
    const s = ` ${a.toLowerCase()}`;
    if (low.endsWith(s) && n.length > s.length) return { core: n.slice(0, n.length - s.length), known: true };
  }
  for (const j of OLD_JOINED) {
    if (low.endsWith(j) && n.length > j.length + 2 && !n.includes(' ')) return { core: n.slice(0, n.length - j.length), known: true };
  }
  return { core: n, known: !n.includes(' ') };
}

/** The realm's name written the way government `g` writes it: "Line" + empire → "Empire of Line". */
export function nameForGovernment(name: string, g: Government): string {
  const { core } = realmCore(name);
  const f = GOV_NAME_FORM[g];
  return f.before ? `${f.before} ${core}` : `${core} ${f.after}`;
}

/**
 * Whether a realm's name is still the generated kind, so it may follow the government without asking:
 * not once the user typed one (`nameEdited`), and for older maps (no mark) only when it has a known form.
 */
export function nameLooksGenerated(k: Pick<Kingdom, 'name' | 'nameEdited'>): boolean {
  return !k.nameEdited && realmCore(k.name).known;
}

export interface RealmStats {
  /** km² of land. */
  area: number;
  /** People in towns and villages. */
  urban: number;
  /** Rough rural population: farmland feeds more people than tundra. */
  rural: number;
  population: number;
  towns: number;
  villages: number;
  forts: number;
}

/** About this many people live on a km² of the best farmland (a medieval countryside). */
const RURAL_PER_KM2 = 28;

export function realmStats(world: World, id: number): RealmStats {
  const { territory } = world.political;
  const water = world.hydro.water;
  const cellKm2 = KM_PER_CELL * KM_PER_CELL;
  let cells = 0;
  let hab = 0;
  for (let c = 0; c < territory.length; c++) {
    if (territory[c] !== id || water[c] !== LAND) continue;
    cells++;
    hab += BIOMES[world.biome[c]]?.habitability ?? 0;
  }
  let urban = 0;
  let towns = 0;
  let villages = 0;
  let forts = 0;
  for (const s of world.political.settlements) {
    if (s.kingdom !== id) continue;
    urban += s.population;
    if (s.kind === 'village') villages++;
    else if (s.kind === 'fort') forts++;
    else towns++;
  }
  const rural = Math.round(hab * cellKm2 * RURAL_PER_KM2);
  return { area: cells * cellKm2, urban, rural, population: urban + rural, towns, villages, forts };
}

/** "≈ 1.2 million", "≈ 340,000", "≈ 4,500". */
export function formatPopulation(n: number): string {
  if (n >= 1e6) return `≈ ${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)} million`;
  const r = n >= 1e5 ? Math.round(n / 1e4) * 1e4 : n >= 1e4 ? Math.round(n / 1e3) * 1e3 : Math.round(n / 100) * 100;
  return `≈ ${r.toLocaleString('en')}`;
}

// ------------------------------------------------------------------ settlements

export const ROLES = {
  seat: 'Seat of the realm',
  port: 'Harbour',
  fortress: 'Fortress',
  market: 'Market town',
  farming: 'Farming town',
  mining: 'Mining town',
  fishing: 'Fishing village',
  holy: 'Holy site',
} as const;
export type Role = keyof typeof ROLES;
export const ROLE_IDS = Object.keys(ROLES) as Role[];

/** What a settlement is for, from where it stands: forts guard, ports trade by sea, hill towns mine. */
export function defaultRole(world: World, s: Settlement): Role {
  if (s.kind === 'fort') return 'fortress';
  if (s.kind === 'capital') return 'seat';
  if (s.port) return s.kind === 'village' ? 'fishing' : 'port';
  const { width: W } = world.params;
  const c = s.y * W + s.x;
  // Hill and mountain country (heights 0…1 on land; hills start near 0.3).
  if (world.heights[c] > 0.32) return 'mining';
  if (s.kind === 'village') return 'farming';
  // A town on a river trades; elsewhere it is a farming town.
  let river = false;
  for (let dy = -2; dy <= 2 && !river; dy++)
    for (let dx = -2; dx <= 2 && !river; dx++) {
      const n = c + dy * W + dx;
      if (n >= 0 && n < world.hydro.riverId.length && world.hydro.riverId[n] >= 0) river = true;
    }
  return river ? 'market' : 'farming';
}

export function roleOf(world: World, s: Settlement): Role {
  return s.role && s.role in ROLES ? s.role : defaultRole(world, s);
}
