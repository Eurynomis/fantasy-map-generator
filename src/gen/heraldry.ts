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

/** Tinctures as painted: vivid colours for the Vivid style, softer inks on Vintage parchment. */
export const PAINT: Record<'vivid' | 'muted', Record<Tincture, string>> = {
  vivid: { or: '#e2b23a', argent: '#f3f1ea', gules: '#c0282d', azure: '#2b5fb5', vert: '#2e8a43', sable: '#26231f', purpure: '#76399a' },
  muted: { or: '#d3a647', argent: '#efe7d2', gules: '#a83a2c', azure: '#3b5f93', vert: '#4a7442', sable: '#2f2a24', purpure: '#6c4371' },
};

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** WCAG contrast ratio of two tinctures, the lower of the two palettes (so it reads in both styles). */
export function tinctureContrast(a: Tincture, b: Tincture): number {
  let worst = Infinity;
  for (const p of [PAINT.vivid, PAINT.muted]) {
    const la = luminance(p[a]);
    const lb = luminance(p[b]);
    worst = Math.min(worst, (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05));
  }
  return worst;
}

/** A charge needs at least this much contrast with everything it lies on. */
export const MIN_CHARGE_CONTRAST = 2.2;

/** The field tinctures the central charge lies over: both halves of a divided field, only the first on a plain, chief or bordure one. */
export function underCharge(division: Division, field: readonly [Tincture, Tincture]): Tincture[] {
  return division === 'plain' || division === 'chief' || division === 'bordure' ? [field[0]] : [field[0], field[1]];
}

/** The worst contrast between a charge colour and what it lies on. */
export function chargeContrast(a: Pick<Arms, 'division' | 'field' | 'chargeTincture'>): number {
  return Math.min(...underCharge(a.division, a.field).map((t) => tinctureContrast(a.chargeTincture, t)));
}

/** Divisions the central emblem straddles, so it lies on both tinctures of the field. */
const STRADDLED: Division[] = ['pale', 'fess', 'bend', 'quarterly', 'chevron', 'saltire', 'cross'];

/** Below this a straddling emblem is counterchanged: dark on dark reads badly even above the minimum. */
export const COUNTERCHANGE_BELOW = 3.5;

/**
 * Whether the emblem is drawn counterchanged: each part of it takes the colour
 * of the opposite part of the field (a field is always one metal and one colour,
 * so this always stands out). Used whenever the chosen emblem colour would not.
 */
export function counterchanged(a: Pick<Arms, 'division' | 'field' | 'chargeTincture' | 'charge' | 'count'>): boolean {
  return a.charge !== 'none' && a.count === 1 && STRADDLED.includes(a.division) && a.field[0] !== a.field[1] && chargeContrast(a) < COUNTERCHANGE_BELOW;
}

/**
 * A colour for the charge that stands out from all it lies on: `preferred`
 * when it does, else one of those that do (picked with `pick`), else the best
 * there is.
 */
function legibleCharge(division: Division, field: [Tincture, Tincture], preferred: Tincture, pick: (n: number) => number, strict = false): Tincture | null {
  const under = underCharge(division, field);
  const score = (t: Tincture) => Math.min(...under.map((u) => tinctureContrast(t, u)));
  if (score(preferred) >= MIN_CHARGE_CONTRAST) return preferred;
  const ok = TINCTURE_IDS.filter((t) => score(t) >= MIN_CHARGE_CONTRAST);
  if (ok.length) return ok[pick(ok.length)];
  if (strict) return null;
  return [...TINCTURE_IDS].sort((a, b) => score(b) - score(a))[0];
}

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
  let field: [Tincture, Tincture] = colourField ? [colour, metal] : [metal, colour];
  let charge = pickW(pref.charges);
  if (coastal && rng.chance(0.35)) charge = 'ship';
  // A divided field already makes a pattern: keep the charge alone there.
  const count: 1 | 3 = division === 'plain' && rng.chance(0.25) ? 3 : 1;
  const wanted: Tincture = division === 'plain' || division === 'bordure' || division === 'chief' ? (colourField ? metal : colour) : rng.chance(0.5) ? metal : colour;
  // The picture of the heart of the shield must be readable on every part of the field it covers.
  const pick = (n: number) => Math.floor(rng.next() * n);
  let chargeTincture = legibleCharge(division, field, wanted, pick, true);
  if (!chargeTincture) {
    // Some pairs (purple and silver…) leave no colour that reads on both halves: use another colour for the field.
    for (const alt of ['azure', 'gules', 'vert', 'sable'] as Tincture[]) {
      const f: [Tincture, Tincture] = colourField ? [alt, metal] : [metal, alt];
      const t = legibleCharge(division, f, wanted, pick, true);
      if (t) {
        field = f;
        chargeTincture = t;
        break;
      }
    }
  }
  chargeTincture ??= legibleCharge(division, field, wanted, pick)!;
  return { shape, division, field, charge, chargeTincture, count };
}

/**
 * A house's arms made from its realm's: the same shield, pattern and field colours, with its own emblem
 * (another of the culture's charges, one or three, in a colour that reads on the field). Same inputs, same arms.
 */
export function cadetArms(parent: Arms, seed: string, culture: string): Arms {
  const rng = createRng(`${seed}/cadet`);
  const pref = CULTURE_ARMS[culture] ?? CULTURE_ARMS.saxon;
  const others = [...pref.charges, ...CHARGE_IDS.filter((c) => c !== 'none')].filter((c, i, a) => c !== parent.charge && a.indexOf(c) === i);
  const charge = others[Math.min(pref.charges.length - 1, Math.floor(rng.next() ** 1.2 * Math.max(1, pref.charges.length)))] ?? others[0];
  const count: 1 | 3 = parent.division === 'plain' && rng.chance(0.3) ? 3 : 1;
  const wanted = rng.chance(0.5) ? parent.chargeTincture : parent.field[rng.chance(0.5) ? 1 : 0];
  const pick = (n: number) => Math.floor(rng.next() * n);
  const chargeTincture = legibleCharge(parent.division, parent.field, wanted, pick)!;
  return { shape: parent.shape, division: parent.division, field: [parent.field[0], parent.field[1]], charge, chargeTincture, count };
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
