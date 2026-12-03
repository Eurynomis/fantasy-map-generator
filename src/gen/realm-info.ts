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
  empire: 'Empire',
  republic: 'Republic',
  theocracy: 'Theocracy',
  sultanate: 'Sultanate',
  khanate: 'Khanate',
  jarldom: 'Jarldom',
  clans: 'Clan council',
  shogunate: 'Shogunate',
  dynasty: 'Imperial dynasty',
  principality: 'Principality',
  duchy: 'Duchy',
  oligarchy: 'Merchant oligarchy',
  council: 'Council of elders',
  thanedom: 'Thanedom',
  tyranny: 'Tyranny',
  horde: 'Warband horde',
} as const;
export type Government = keyof typeof GOVERNMENTS;
export const GOVERNMENT_IDS = Object.keys(GOVERNMENTS) as Government[];

/** Words in a realm's name that say how it is ruled ("Sultanate of …", "… Clans"). */
const BY_NAME: [RegExp, Government][] = [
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
  [/\bthanedom\b|\bholds\b/i, 'thanedom'],
  [/\bdominion\b|\bdread\b/i, 'tyranny'],
  [/\bhorde\b|\bwarlands\b/i, 'horde'],
  [/\belvenhold\b/i, 'council'],
  [/\bkingdom\b|\brealm\b|mark\b/i, 'monarchy'],
];

const BY_CULTURE: Record<string, Government> = {
  sylvan: 'council',
  nordic: 'jarldom',
  imperial: 'empire',
  desert: 'sultanate',
  eastern: 'dynasty',
  saxon: 'monarchy',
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
