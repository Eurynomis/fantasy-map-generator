import { createRng } from '../core/random';

/**
 * Coats of arms for realms. A realm's arms are made from the map seed, the
 * realm and its culture (a Nordic jarldom gets a round shield with an axe or a
 * ship, a Desert sultanate a crescent or a sun, …) until the user edits them;
 * then the edited arms are stored on the kingdom and saved with the map.
 * Pure data, no drawing (see render/heraldry.ts).
 */

export const TINCTURES = {
  or: { name: 'Gold', metal: true },
  argent: { name: 'Silver', metal: true },
  gules: { name: 'Red', metal: false },
  azure: { name: 'Blue', metal: false },
  vert: { name: 'Green', metal: false },
  sable: { name: 'Black', metal: false },
  purpure: { name: 'Purple', metal: false },
} as const;
export type Tincture = keyof typeof TINCTURES;
export const TINCTURE_IDS = Object.keys(TINCTURES) as Tincture[];

export const SHAPES = {
  heater: 'Heater shield',
  round: 'Round shield',
  kite: 'Kite shield',
  banner: 'Banner',
  pavise: 'Square shield',
} as const;
export type ShieldShape = keyof typeof SHAPES;
export const SHAPE_IDS = Object.keys(SHAPES) as ShieldShape[];

export const DIVISIONS = {
  plain: 'Plain',
  pale: 'Split down the middle',
  fess: 'Split across',
  bend: 'Split diagonally',
  quarterly: 'Quartered',
  chevron: 'Chevron',
  saltire: 'Saltire (X)',
  cross: 'Cross',
  chief: 'Band at the top',
  bordure: 'Border',
} as const;
export type Division = keyof typeof DIVISIONS;
export const DIVISION_IDS = Object.keys(DIVISIONS) as Division[];

export const CHARGES = {
  none: 'Nothing',
  star: 'Star',
  mullet6: 'Six-pointed star',
  crescent: 'Crescent',
  sun: 'Sun',
  tower: 'Tower',
  crown: 'Crown',
  sword: 'Sword',
  axe: 'Axe',
  hammer: 'Hammer',
  tree: 'Tree',
  leaf: 'Leaf',
  mountain: 'Mountain',
  key: 'Key',
  ship: 'Ship',
  cross: 'Cross',
} as const;
export type Charge = keyof typeof CHARGES;
export const CHARGE_IDS = Object.keys(CHARGES) as Charge[];

export interface Arms {
  shape: ShieldShape;
  division: Division;
  /** The field: first and second tincture (the second is used by divisions). */
  field: [Tincture, Tincture];
  charge: Charge;
  chargeTincture: Tincture;
  /** One charge in the middle, or three (two over one). */
  count: 1 | 3;
}

/** What each culture tends to bear. Earlier entries are more likely. */
const CULTURE_ARMS: Record<string, { shapes: ShieldShape[]; charges: Charge[]; colours: Tincture[]; divisions: Division[] }> = {
  sylvan: { shapes: ['kite', 'heater'], charges: ['tree', 'leaf', 'star', 'crescent', 'mullet6'], colours: ['vert', 'azure', 'purpure'], divisions: ['plain', 'bordure', 'chevron', 'pale', 'bend'] },
  nordic: { shapes: ['round', 'round', 'kite'], charges: ['axe', 'ship', 'hammer', 'mountain', 'sun', 'star'], colours: ['azure', 'sable', 'gules'], divisions: ['plain', 'quarterly', 'saltire', 'fess', 'bordure'] },
  imperial: { shapes: ['banner', 'heater'], charges: ['crown', 'sword', 'tower', 'sun', 'star', 'key'], colours: ['gules', 'purpure', 'azure'], divisions: ['plain', 'chief', 'pale', 'quarterly', 'bordure'] },
  desert: { shapes: ['round', 'banner'], charges: ['crescent', 'sun', 'mullet6', 'star', 'tower', 'key'], colours: ['vert', 'gules', 'azure'], divisions: ['plain', 'bordure', 'chevron', 'fess'] },
  eastern: { shapes: ['round', 'banner'], charges: ['sun', 'mullet6', 'crescent', 'leaf', 'mountain'], colours: ['gules', 'sable', 'azure'], divisions: ['plain', 'plain', 'bordure', 'fess'] },
  saxon: { shapes: ['heater', 'heater', 'kite'], charges: ['tower', 'crown', 'cross', 'key', 'sword', 'tree'], colours: ['gules', 'azure', 'vert'], divisions: ['plain', 'quarterly', 'cross', 'bend', 'chevron', 'chief', 'pale'] },
  dwarven: { shapes: ['pavise', 'round'], charges: ['hammer', 'axe', 'mountain', 'crown', 'key'], colours: ['sable', 'gules', 'azure'], divisions: ['plain', 'chevron', 'chief', 'fess', 'bordure'] },
  dark: { shapes: ['kite', 'pavise', 'heater'], charges: ['axe', 'sword', 'crescent', 'mountain', 'star', 'tower'], colours: ['sable', 'gules', 'purpure'], divisions: ['plain', 'saltire', 'bend', 'chevron', 'bordure'] },
};

const METALS: Tincture[] = ['or', 'argent'];

/**
 * The arms a realm bears until the user changes them: the same seed, realm and
 * culture always give the same arms. Follows the rule of tincture (metal on
 * colour or colour on metal), so the charge always stands out.
 */
export function defaultArms(seed: string, kingdomId: number, culture: string, coastal = false): Arms {
  const rng = createRng(`${seed}/arms/${kingdomId}/${culture}`);
  const pref = CULTURE_ARMS[culture] ?? CULTURE_ARMS.saxon;
  const pickW = <T>(list: T[]): T => list[Math.min(list.length - 1, Math.floor(rng.next() ** 1.4 * list.length))];
  const shape = pickW(pref.shapes);
  const division = pickW(pref.divisions);
  const colour = rng.chance(0.85) ? pickW(pref.colours) : rng.pick(['gules', 'azure', 'vert', 'sable', 'purpure'] as Tincture[]);
  const metal = rng.pick(METALS);
  // Half the time the field is a colour with a metal charge, half the other way round.
  const colourField = rng.chance(0.6);
  const field: [Tincture, Tincture] = colourField ? [colour, metal] : [metal, colour];
  let charge = pickW(pref.charges);
  if (coastal && rng.chance(0.35)) charge = 'ship';
  // A divided field already makes a pattern: keep the charge alone there.
  const count: 1 | 3 = division === 'plain' && rng.chance(0.25) ? 3 : 1;
  const chargeTincture: Tincture = division === 'plain' || division === 'bordure' || division === 'chief' ? (colourField ? metal : colour) : rng.chance(0.5) ? metal : colour;
  return { shape, division, field, charge, chargeTincture, count };
}

/** The arms to show for a realm: its own, or the default ones. */
export function armsOf(seed: string, k: { id: number; culture: string; arms?: Arms }, coastal = false): Arms {
  return k.arms ?? defaultArms(seed, k.id, k.culture, coastal);
}

/** Arms read from a file: anything unknown is replaced, so a damaged entry never breaks the map. */
export function readArms(v: unknown): Arms | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const tin = (t: unknown, d: Tincture): Tincture => (typeof t === 'string' && t in TINCTURES ? (t as Tincture) : d);
  const f = Array.isArray(o.field) ? o.field : [];
  return {
    shape: typeof o.shape === 'string' && o.shape in SHAPES ? (o.shape as ShieldShape) : 'heater',
    division: typeof o.division === 'string' && o.division in DIVISIONS ? (o.division as Division) : 'plain',
    field: [tin(f[0], 'azure'), tin(f[1], 'or')],
    charge: typeof o.charge === 'string' && o.charge in CHARGES ? (o.charge as Charge) : 'none',
    chargeTincture: tin(o.chargeTincture, 'or'),
    count: o.count === 3 ? 3 : 1,
  };
}

/** A key that changes whenever the picture would (for caches). */
export function armsKey(a: Arms): string {
  return `${a.shape}|${a.division}|${a.field[0]}|${a.field[1]}|${a.charge}|${a.chargeTincture}|${a.count}`;
}
