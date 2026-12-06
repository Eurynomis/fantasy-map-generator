import { t, tr } from '../i18n';
import { BIOMES, NO_OVERRIDE } from '../gen/biomes';
import type { FeatureKind, FeatureName } from '../gen/features';
import { CULTURES } from '../gen/names';
import { readArms } from '../gen/heraldry';
import { GOVERNMENTS, governmentOf, legacyTier, ROLES, TIERS, type Government, type Role } from '../gen/realm-info';
import { normalizeTuning, type MapParams, type Tuning } from '../gen/params';
import type { Kingdom, Settlement, SettlementKind } from '../gen/political';
import { DECOR_KINDS, emptyNotes, GRID_KM, MAX_DECOR_EDITS, PIN_KINDS, PIN_TITLES, type DecorEdit, type DecorKind, type Notes, type PinKind } from '../gen/notes';
import { deriveNatural, retarget, type World } from '../gen/world';
import { decodeFloat32, decodeInt16, decodeUint8, encodeFloat32, encodeInt16, encodeUint8 } from './codec';
import { MAX_HOUSES_PER_REALM, type House } from '../gen/houses';

export const PROJECT_FORMAT = 'fantasy-map-generator';
/** Bump when the layout changes and add a step to `migrate`. */
export const PROJECT_VERSION = 1;

export interface ProjectFile {
  format: typeof PROJECT_FORMAT;
  version: number;
  savedAt: string;
  /** Style id the map was saved with (a UI preference, optional). */
  style?: string;
  params: MapParams;
  title: string;
  /** The map name in Thai, when the user typed one. */
  titleTh?: string;
  /** Float32 heightmap, deflated and base64-encoded: lossless, so carved rivers survive. */
  heights: string;
  /** Painted biomes (255 = none), same encoding as bytes. */
  biomeOverride: string;
  /** Cells shaped by hand, as bytes (optional; absent: none, as in older files). */
  sculpt?: string;
  /** Painted borders per cell (0 worked out, 255 = -1 no owner, k+1 realm k), as bytes (optional). */
  claims?: string;
  locks?: string;
  /** Painted fief borders per cell (0 worked out, h + 1 = house h), Int16 bytes (optional). */
  fiefClaims?: string;
  springs: number[];
  /** Cells inside hand-drawn lakes (optional; older files have none). */
  lakeSeeds?: number[];
  settlements: Settlement[];
  kingdoms: Kingdom[];
  /** Noble houses, one per fief (optional: older files have none, and get them when opened). */
  houses?: House[];
  /** Names the user gave to mountain ranges, woods, seas… (optional). */
  featureNames?: FeatureName[];
  /** Pins, area names, grid and legend (optional; older files have none). */
  notes?: Notes;
}

export class ProjectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectError';
  }
}

export const MAX_PROJECT_BYTES = 80 * 1024 * 1024;
/**
 * What the editor allows (see `MAX_REALMS`, `MAX_SETTLEMENTS`) is well inside what a file may hold, so a map the editor
 * saved always opens; a file beyond even these limits is cut to them and the user is told.
 */
const FILE_MAX_REALMS = 126; // painted borders keep a realm as k + 1 in a signed byte
const FILE_MAX_SETTLEMENTS = 60000;
const MIN_SIDE = 64;
const MAX_SIDE = 2048;
const PALETTE = 10;
const KINDS: readonly SettlementKind[] = ['capital', 'town', 'village', 'fort'];

export async function serializeProject(world: World, style?: string): Promise<ProjectFile> {
  // Everything is taken in this one synchronous stretch: compressing the layers takes a moment, and an edit made meanwhile
  // must not leave a file that mixes two states of the map (painted borders from before a realm was dissolved, realms from after).
  const bytes = (a: Int8Array) => new Uint8Array(a.buffer, a.byteOffset, a.length);
  const layers = Promise.all([
    encodeFloat32(world.heights),
    encodeUint8(world.biomeOverride),
    world.sculpt?.some((v) => v) ? encodeUint8(world.sculpt) : undefined,
    world.locks?.some((v) => v) ? encodeUint8(world.locks) : undefined,
    world.claims?.some((v) => v) ? encodeUint8(bytes(world.claims)) : undefined,
    world.fiefClaims?.some((v) => v) ? encodeInt16(world.fiefClaims) : undefined,
  ]);
  const rest = {
    savedAt: new Date().toISOString(),
    params: { ...world.params },
    title: world.title,
    springs: [...world.springs],
    lakeSeeds: [...world.lakeSeeds],
    settlements: world.political.settlements.map((s) => ({ ...s })),
    kingdoms: world.political.kingdoms.map((k) => ({ ...k })),
    houses: world.political.houses ? structuredClone(world.political.houses) : undefined,
    featureNames: world.featureNames?.length ? world.featureNames.map((n) => ({ ...n })) : undefined,
    notes: world.notes ? (JSON.parse(JSON.stringify(world.notes)) as Notes) : undefined,
    titleTh: world.titleTh,
  };
  const [heights, biomeOverride, sculpt, locks, claims, fiefClaims] = await layers;
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    savedAt: rest.savedAt,
    style,
    params: rest.params,
    title: rest.title,
    ...(rest.titleTh ? { titleTh: rest.titleTh } : {}),
    heights,
    biomeOverride,
    ...(sculpt ? { sculpt } : {}),
    ...(locks ? { locks } : {}),
    ...(claims ? { claims } : {}),
    ...(fiefClaims ? { fiefClaims } : {}),
    springs: rest.springs,
    lakeSeeds: rest.lakeSeeds,
    settlements: rest.settlements,
    kingdoms: rest.kingdoms,
    ...(rest.houses ? { houses: rest.houses } : {}),
    ...(rest.featureNames ? { featureNames: rest.featureNames } : {}),
    ...(rest.notes ? { notes: rest.notes } : {}),
  };
}

/** A project opened: the world, and what was wrong with the file and was put right on the way in. */
export interface OpenedProject {
  world: World;
  style?: string;
  savedAt?: string;
  /**
   * What was damaged in the file and was repaired while opening it, in plain words (empty for a healthy file). Nothing is
   * written back: the file or the kept map stays as it was until the user saves or edits.
   */
  repairs: string[];
}

/** Collects what was repaired, counting repeats ("3 settlements …") and keeping the list short enough to read. */
class Repairs {
  private notes = new Map<string, number>();
  add(message: string, count = 1): void {
    if (count > 0) this.notes.set(message, (this.notes.get(message) ?? 0) + count);
  }
  list(): string[] {
    const all = [...this.notes].map(([m, n]) => (n > 1 ? `${m} (${n}×)` : m));
    return all.length > 10 ? [...all.slice(0, 10), `…and ${all.length - 10} more repairs`] : all;
  }
}

/** A repair as the user reads it: the loader's English note (with its " (3×)" count) in the page language. */
export function repairText(note: string): string {
  const counted = /^(.*) \((\d+)×\)$/.exec(note);
  if (counted) return t('{0} ({1}×)', repairText(counted[1]), counted[2]);
  const more = /^…and (\d+) more repairs$/.exec(note);
  return more ? t('…and {0} more repairs', more[1]) : tr(note);
}

/** Parse + validate a project; throws ProjectError with a human-readable reason. */
export async function parseProject(text: string): Promise<OpenedProject> {
  if (text.length > MAX_PROJECT_BYTES) throw new ProjectError('The file is too large to be a map project.');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ProjectError('This file is not valid JSON.');
  }
  return deserializeProject(raw);
}

/**
 * Open a project. A file that is not a map, or whose ground cannot be read, is refused; anything smaller that is wrong
 * (a repeated number, a settlement outside the map, a layer that will not decode…) is put right, so one bad entry
 * never costs the whole map, and each repair is listed in `repairs`.
 */
export async function deserializeProject(input: unknown): Promise<OpenedProject> {
  const o = migrate(input);
  const fix = new Repairs();
  const params = readParams(o.params, fix);
  const N = params.width * params.height;

  const heights = await decode(() => decodeFloat32(str(o.heights, 'heights'), N), 'heights');
  repairHeights(heights, params.width, params.height, fix);
  let override: Uint8Array;
  if (typeof o.biomeOverride === 'string' && o.biomeOverride) {
    try {
      override = await decodeUint8(o.biomeOverride, N);
    } catch {
      override = new Uint8Array(N).fill(NO_OVERRIDE);
      fix.add('The painted biomes were damaged and were dropped.');
    }
  } else {
    override = new Uint8Array(N).fill(NO_OVERRIDE);
    fix.add('The file held no painted biomes.');
  }
  let unknownBiomes = 0;
  for (let i = 0; i < N; i++)
    if (override[i] !== NO_OVERRIDE && override[i] >= BIOMES.length) {
      override[i] = NO_OVERRIDE;
      unknownBiomes++;
    }
  fix.add('Painted biomes of an unknown kind were cleared.', unknownBiomes ? 1 : 0);

  // Optional, and never fatal: without it a re-roll simply has nothing to protect.
  let sculpt: Uint8Array | undefined;
  if (typeof o.sculpt === 'string') {
    try {
      const m = await decodeUint8(o.sculpt, N);
      if (m.some((v) => v)) sculpt = m.map((v) => (v ? 1 : 0));
    } catch {
      sculpt = undefined;
      fix.add('The record of hand-shaped ground was damaged and was dropped.');
    }
  }

  const springs = cells(o.springs, N, 'drawn rivers', fix);
  const lakeSeeds = o.lakeSeeds === undefined ? [] : cells(o.lakeSeeds, N, 'drawn lakes', fix);
  const { settlements, kingdoms } = readPolitical(o, params, fix);

  // Painted borders: optional and never fatal; a claim for a realm that is not there is dropped.
  let locks: Uint8Array | undefined;
  if (typeof o.locks === 'string') {
    try {
      const m = await decodeUint8(o.locks, N);
      // 0 free, 1 locked, b + 2 locked with biome b; anything else is a damaged value.
      if (m.some((v) => v)) locks = m.map((v) => (v > 60 ? 1 : v));
    } catch {
      locks = undefined;
      fix.add('The locked areas were damaged and were dropped.');
    }
  }
  let claims: Int8Array | undefined;
  if (typeof o.claims === 'string') {
    try {
      const raw = Int8Array.from(await decodeUint8(o.claims, N), (b) => (b << 24) >> 24);
      let stray = 0;
      claims = raw.map((v) => {
        if (v === -1 || (v > 0 && v <= kingdoms.length) || v === 0) return v;
        stray++;
        return 0;
      });
      fix.add('Painted realm borders that pointed at realms which are not there were dropped.', stray ? 1 : 0);
      if (!claims.some((v) => v)) claims = undefined;
    } catch {
      claims = undefined;
      fix.add('The painted realm borders were damaged and were dropped.');
    }
  }

  // Painted fief borders: optional and never fatal; a claim for a house that is not there is simply not used.
  let fiefClaims: Int16Array | undefined;
  if (typeof o.fiefClaims === 'string') {
    try {
      const m = await decodeInt16(o.fiefClaims, N);
      fiefClaims = m.map((v) => (v > 0 ? v : 0));
      if (!fiefClaims.some((v) => v)) fiefClaims = undefined;
    } catch {
      fiefClaims = undefined;
      fix.add('The painted fief borders were damaged and were dropped.');
    }
  }

  const natural = deriveNatural(params, heights, override, springs, lakeSeeds, locks);
  // Houses missing from the file (an older one) are made now, from the realms, and the file itself is left as it was.
  const houses = readHouses(o.houses, kingdoms, fix);
  const political = retarget(natural, { settlements, kingdoms, houses }, claims, fiefClaims);
  // Settlements on water were dropped by retarget; reconcile capitals again.
  fix.add('Settlements that stood on water or an impossible spot were removed.', settlements.length - political.settlements.length > 0 ? 1 : 0);
  // Not reported: a capital the sea took (older versions saved maps in that state) passes to the realm's biggest town, or the realm
  // is kept without a seat. That is how the map has always opened, and nothing is lost by it.
  repairCapitals(political.settlements, political.kingdoms, fix);
  const title = typeof o.title === 'string' && o.title.trim() ? o.title.trim().slice(0, 120) : 'Untitled map';
  return {
    world: { ...natural, ...thaiTitle(o.titleTh), ...(sculpt ? { sculpt } : {}), ...(claims ? { claims } : {}), ...(fiefClaims ? { fiefClaims } : {}), title, political, featureNames: readFeatureNames(o.featureNames, params, fix), notes: readNotes(o.notes, params, fix) },
    style: typeof o.style === 'string' ? o.style : undefined,
    savedAt: typeof o.savedAt === 'string' ? o.savedAt : undefined,
    repairs: fix.list(),
  };
}

// ------------------------------------------------------------------ validation

type Obj = Record<string, unknown>;

/** Upgrade older files step by step. There is only version 1 so far. */
function migrate(input: unknown): Obj {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ProjectError('This is not a map project file.');
  const o = input as Obj;
  if (o.format !== PROJECT_FORMAT) throw new ProjectError('This is not a Fantasy Map Generator project (wrong format).');
  if (typeof o.version !== 'number' || !Number.isInteger(o.version) || o.version < 1) throw new ProjectError('The project has no valid version number.');
  if (o.version > PROJECT_VERSION) {
    throw new ProjectError(`This project was saved by a newer version of the app (file version ${o.version}, supported ${PROJECT_VERSION}).`);
  }
  // Future: if (o.version === 1) { …convert to 2…; o.version = 2; }
  return o;
}

function readParams(v: unknown, fix: Repairs): MapParams {
  if (!v || typeof v !== 'object') throw new ProjectError('The project has no map settings.');
  const p = v as Obj;
  const num = (k: string, lo: number, hi: number, fallback?: number): number => {
    const x = p[k];
    if (x === undefined && fallback !== undefined) return fallback;
    if (typeof x !== 'number' || !Number.isFinite(x)) {
      // The size cannot be guessed; anything else has a sensible default.
      if (fallback === undefined) throw new ProjectError(`Invalid setting “${k}”.`);
      fix.add(`The setting “${k}” was damaged; its default was used.`);
      return fallback;
    }
    return Math.min(hi, Math.max(lo, x));
  };
  const width = Math.round(num('width', MIN_SIDE, MAX_SIDE));
  const height = Math.round(num('height', MIN_SIDE, MAX_SIDE));
  if (width * height > 1400 * 1000) throw new ProjectError('The map is larger than this app supports.');
  return {
    seed: typeof p.seed === 'string' ? p.seed.slice(0, 80) : 'imported',
    width,
    height,
    waterRatio: num('waterRatio', 0.05, 0.95, 0.6),
    continents: Math.round(num('continents', 1, 12, 3)),
    riverDensity: num('riverDensity', 0.1, 5, 1),
    kingdoms: Math.round(num('kingdoms', 1, 16, 7)),
    settlementDensity: num('settlementDensity', 0.1, 3, 1),
    // Stored only when off (the default is on), so older files round-trip unchanged.
    ...(p.autoLakes === false ? { autoLakes: false } : {}),
    ...tuningField(p.tuning),
    ...(p.climateModel === 2 ? { climateModel: 2 as const } : {}),
    ...(typeof p.climateRoll === 'number' && Number.isInteger(p.climateRoll) && p.climateRoll > 0 && p.climateRoll < 1e6 ? { climateRoll: p.climateRoll } : {}),
  };
}

/** Optional Re-roll sliders: unknown or out-of-range values are clamped or dropped, never fatal. */
function tuningField(v: unknown): { tuning?: Tuning } {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const t = normalizeTuning(v as Tuning);
  return t ? { tuning: t } : {};
}

/**
 * Heights must be finite and within -1…1. A few damaged cells are smoothed over from their neighbours (a hole in the
 * ground is better than a map that will not open); values just outside the range are clamped.
 */
function repairHeights(heights: Float32Array, W: number, H: number, fix: Repairs): void {
  const bad: number[] = [];
  let clamped = 0;
  for (let i = 0; i < heights.length; i++) {
    const h = heights[i];
    if (!Number.isFinite(h)) bad.push(i);
    else if (h < -1 || h > 1) {
      heights[i] = h < -1 ? -1 : 1;
      clamped++;
    }
  }
  if (bad.length > heights.length / 20) throw new ProjectError('The heightmap contains invalid values.');
  const isBad = new Set(bad);
  for (const i of bad) {
    const x = i % W;
    const y = (i - x) / W;
    let sum = 0;
    let n = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || isBad.has(ny * W + nx)) continue;
      sum += heights[ny * W + nx];
      n++;
    }
    heights[i] = n ? sum / n : -0.1;
  }
  fix.add('Damaged cells of the heightmap were smoothed over.', bad.length ? 1 : 0);
  fix.add('Heights outside the allowed range were clamped.', clamped ? 1 : 0);
}

/** A list of cell numbers: entries that are not cells of this map are dropped. */
function cells(v: unknown, N: number, what: string, fix: Repairs): number[] {
  if (!Array.isArray(v)) {
    fix.add(`The list of ${what} was missing; none was assumed.`);
    return [];
  }
  const out = v.filter((c): c is number => typeof c === 'number' && Number.isInteger(c) && c >= 0 && c < N);
  fix.add(`Entries of the list of ${what} that are not on the map were dropped.`, out.length < v.length ? 1 : 0);
  return out;
}

function readPolitical(o: Obj, params: MapParams, fix: Repairs): { settlements: Settlement[]; kingdoms: Kingdom[] } {
  const { width: W, height: H } = params;
  const rawSettlements = Array.isArray(o.settlements) ? o.settlements : [];
  const rawKingdoms = Array.isArray(o.kingdoms) ? o.kingdoms : [];
  if (!Array.isArray(o.settlements) || !Array.isArray(o.kingdoms)) fix.add('The list of settlements or realms was missing.');
  if (rawSettlements.length > FILE_MAX_SETTLEMENTS) fix.add(`The file held ${rawSettlements.length} settlements; only the first ${FILE_MAX_SETTLEMENTS} were kept.`);
  if (rawKingdoms.length > FILE_MAX_REALMS) fix.add(`The file held ${rawKingdoms.length} realms; only the first ${FILE_MAX_REALMS} were kept.`);
  const cultureIds = new Set(CULTURES.map((c) => c.id));
  const plain = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
  const whole = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

  const kingdoms: Kingdom[] = rawKingdoms.slice(0, FILE_MAX_REALMS).map((k, i) => {
    const e = plain(k);
    if (!e) {
      // Realms are known by their place in the list (painted borders and houses count them), so a broken one keeps its place.
      fix.add('A damaged realm was replaced by an empty one.');
      return { id: i, name: 'Lost realm', culture: CULTURES[0].id, capital: -1, color: i % PALETTE, expansion: 1 };
    }
    if (e.id !== i) fix.add('Realm numbers were out of order and were renumbered.');
    if (typeof e.name !== 'string') fix.add('A realm without a name was called “Unnamed realm”.');
    if (!whole(e.capital, -1, 1e9)) fix.add('A realm whose capital could not be read was kept without a seat.');
    if (!whole(e.color, 0, 1e6)) fix.add('A realm without a valid colour was given one.');
    return {
      id: i,
      name: typeof e.name === 'string' ? text(e.name) : 'Unnamed realm',
      culture: typeof e.culture === 'string' && cultureIds.has(e.culture) ? e.culture : CULTURES[0].id,
      capital: whole(e.capital, -1, 1e9) ? e.capital : -1,
      color: whole(e.color, 0, 1e6) ? e.color % PALETTE : i % PALETTE,
      expansion: typeof e.expansion === 'number' && Number.isFinite(e.expansion) ? Math.min(3, Math.max(0.3, e.expansion)) : 1,
      ...thaiOf(e.nameTh),
      ...realmExtras(e),
    };
  });

  // Numbers settlements already carry, so a new one never takes a number in use.
  let top = -1;
  for (const s of rawSettlements.slice(0, FILE_MAX_SETTLEMENTS)) {
    const e = plain(s);
    if (e && whole(e.id, 0, 1e9)) top = Math.max(top, e.id);
  }
  const ids = new Set<number>();
  const settlements: Settlement[] = [];
  let skipped = 0;
  let moved = 0;
  let renumbered = 0;
  let retyped = 0;
  for (const s of rawSettlements.slice(0, FILE_MAX_SETTLEMENTS)) {
    const e = plain(s);
    if (!e || typeof e.x !== 'number' || typeof e.y !== 'number' || !Number.isFinite(e.x) || !Number.isFinite(e.y)) {
      skipped++;
      continue;
    }
    const x = Math.min(W - 1, Math.max(0, Math.round(e.x)));
    const y = Math.min(H - 1, Math.max(0, Math.round(e.y)));
    if (x !== e.x || y !== e.y) moved++;
    let id = whole(e.id, 0, 1e9) ? e.id : -1;
    if (id < 0 || ids.has(id)) {
      id = ++top;
      renumbered++;
    }
    ids.add(id);
    const kind = KINDS.includes(e.kind as SettlementKind) ? (e.kind as SettlementKind) : 'village';
    if (kind !== e.kind) retyped++;
    settlements.push({
      id,
      name: typeof e.name === 'string' ? text(e.name) : 'Unnamed',
      kind,
      x,
      y,
      kingdom: -1, // recomputed from territory
      port: e.port === true,
      ...thaiOf(e.nameTh),
      population: typeof e.population === 'number' && Number.isFinite(e.population) ? Math.max(0, Math.round(e.population)) : 0,
      ...(typeof e.role === 'string' && e.role in ROLES ? { role: e.role as Role } : {}),
      ...(typeof e.notes === 'string' && e.notes ? { notes: e.notes.slice(0, MAX_NOTE) } : {}),
    });
  }
  fix.add('Settlements that were damaged beyond reading were skipped.', skipped);
  fix.add('Settlements outside the map were moved back onto it.', moved);
  fix.add('Settlements with a missing or repeated number were given a new one.', renumbered);
  fix.add('Settlements of an unknown kind became villages.', retyped);
  repairCapitals(settlements, kingdoms, fix);
  return { settlements, kingdoms };
}

const thaiTitle = (v: unknown): { titleTh?: string } => thaiOf(v, 'titleTh');
const MAX_NOTE = 8000;

/** The Thai spelling the user gave a name (optional; anything but a short string is dropped). */
function thaiOf(v: unknown, key = 'nameTh'): Record<string, string> {
  const t = typeof v === 'string' ? v.trim().slice(0, 120) : '';
  return t ? { [key]: t } : {};
}

/**
 * Noble houses: undefined when the file has none (they are made when the map opens). Anything malformed is dropped,
 * never fatal; a house that points at a missing realm is dropped, and `reconcileHouses` repairs seats afterwards.
 */
function readHouses(v: unknown, kingdoms: Kingdom[], fix: Repairs): House[] | undefined {
  const realms = kingdoms.length;
  if (!Array.isArray(v)) return undefined;
  const out: House[] = [];
  const ids = new Set<number>();
  const perRealm = new Map<number, number>();
  const short = (s: unknown, max: number) => (typeof s === 'string' ? s.trim().slice(0, max) : '');
  let dropped = 0;
  for (const e of v.slice(0, FILE_MAX_REALMS * MAX_HOUSES_PER_REALM)) {
    const h = e && typeof e === 'object' ? (e as Obj) : null;
    const id = h?.id;
    const kingdom = h?.kingdom;
    const seat = h?.seat;
    const name = short(h?.name, 60);
    if (
      !h ||
      typeof id !== 'number' || !Number.isInteger(id) || id < 0 || id > 30000 || ids.has(id) ||
      typeof kingdom !== 'number' || !Number.isInteger(kingdom) || kingdom < 0 || kingdom >= realms ||
      typeof seat !== 'number' || !Number.isInteger(seat) || seat < 0 ||
      !name ||
      (perRealm.get(kingdom) ?? 0) >= MAX_HOUSES_PER_REALM
    ) {
      dropped++;
      continue;
    }
    ids.add(id);
    perRealm.set(kingdom, (perRealm.get(kingdom) ?? 0) + 1);
    const arms = readArms(h.arms);
    const note = typeof h.notes === 'string' ? h.notes.slice(0, MAX_NOTE) : '';
    const domain = short(h.domain, 80);
    out.push({
      id,
      kingdom,
      seat,
      name,
      leader: short(h.leader, 60) || name,
      ...(h.royal === true ? { royal: true } : {}),
      ...readTier(h, kingdoms[kingdom]),
      ...(domain ? { domain } : {}),
      ...thaiOf(h.nameTh),
      ...thaiOf(h.leaderTh, 'leaderTh'),
      ...thaiOf(h.domainTh, 'domainTh'),
      ...(arms ? { arms } : {}),
      ...(typeof h.color === 'number' && Number.isInteger(h.color) && h.color >= 0 ? { color: h.color % PALETTE } : {}),
      ...(note ? { notes: note } : {}),
    });
  }
  fix.add('Noble houses that were damaged were dropped (their realms get new ones).', dropped ? 1 : 0);
  return out;
}

/**
 * A house's rank. New files hold `tier` (0–4) and `tierSet`; an older file holds `rank` (0–2, three ranks), which is
 * read as the nearest of the five and counts as chosen, so it is never re-worked. The file itself is not changed.
 */
function readTier(h: Obj, realm: Kingdom): Partial<House> {
  if (Number.isInteger(h.tier) && (h.tier as number) >= 0 && (h.tier as number) < TIERS) return { tier: h.tier as number, ...(h.tierSet === true ? { tierSet: true } : {}) };
  if (h.rank === 0 || h.rank === 1 || h.rank === 2) return { tier: legacyTier(governmentOf(realm), h.rank), tierSet: true };
  return {};
}

/** A realm's arms, government, notes and own names: optional, and dropped (not fatal) when malformed. */
function realmExtras(e: Obj): Partial<Kingdom> {
  const out: Partial<Kingdom> = {};
  const arms = readArms(e.arms);
  if (arms) out.arms = arms;
  if (typeof e.government === 'string' && e.government in GOVERNMENTS) out.government = e.government as Government;
  if (e.nameEdited === true) out.nameEdited = true;
  if (typeof e.notes === 'string' && e.notes) out.notes = e.notes.slice(0, MAX_NOTE);
  if (Array.isArray(e.customNames)) {
    const names = e.customNames.filter((n): n is string => typeof n === 'string').map((n) => n.trim().slice(0, 60)).filter(Boolean).slice(0, 1000);
    if (names.length) out.customNames = names;
  }
  if (e.nameMode === 'list' || e.nameMode === 'similar') out.nameMode = e.nameMode;
  return out;
}

const FEATURE_KINDS: readonly FeatureKind[] = ['range', 'forest', 'desert', 'lake', 'ocean', 'sea', 'bay'];

/** Optional; entries that do not make sense are dropped rather than failing the whole file. */
function readFeatureNames(v: unknown, params: MapParams, fix: Repairs): FeatureName[] {
  if (!Array.isArray(v)) return [];
  const out: FeatureName[] = [];
  let dropped = 0;
  for (const e of v.slice(0, 5000)) {
    const n = e && typeof e === 'object' ? (e as Obj) : null;
    const x = n?.x as number;
    const y = n?.y as number;
    if (
      !n ||
      !FEATURE_KINDS.includes(n.kind as FeatureKind) || typeof n.name !== 'string' || !n.name.trim() ||
      !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= params.width || y >= params.height
    ) {
      dropped++;
      continue;
    }
    out.push({ kind: n.kind as FeatureKind, x, y, name: (n.name as string).trim().slice(0, 80), ...thaiOf(n.nameTh) });
  }
  fix.add('Names of mountains, seas and woods that were damaged were skipped.', dropped ? 1 : 0);
  return out;
}

/** Pins, area names, grid and legend: anything malformed is skipped, never fatal. */
function readNotes(v: unknown, params: MapParams, fix: Repairs): Notes | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Obj;
  const n = emptyNotes();
  // A pin, a name's curve or a moved decoration dragged past the map's edge is brought back to the edge, never dropped.
  const finite = (x: unknown, y: unknown) => typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y);
  const cx = (v: number) => Math.min(params.width, Math.max(0, v));
  const cy = (v: number) => Math.min(params.height, Math.max(0, v));
  const inMap = (x: unknown, y: unknown) => typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0 && x <= params.width && y <= params.height;
  const str = (s: unknown, max: number) => (typeof s === 'string' ? s.slice(0, max) : '');
  const ids = new Set<number>();
  let dropped = 0;
  for (const e of Array.isArray(o.pins) ? o.pins.slice(0, 5000) : []) {
    const p = e as Obj;
    if (!p || !PIN_KINDS.includes(p.kind as PinKind) || !finite(p.x, p.y) || !Number.isInteger(p.id) || ids.has(p.id as number)) {
      dropped++;
      continue;
    }
    ids.add(p.id as number);
    n.pins.push({ id: p.id as number, kind: p.kind as PinKind, x: cx(p.x as number), y: cy(p.y as number), name: str(p.name, 120) || PIN_TITLES[p.kind as PinKind], note: str(p.note, 4000) });
  }
  ids.clear();
  for (const e of Array.isArray(o.texts) ? o.texts.slice(0, 2000) : []) {
    const t = e as Obj;
    if (!t || !Number.isInteger(t.id) || ids.has(t.id as number) || typeof t.text !== 'string' || !t.text.trim() || !Array.isArray(t.pts)) {
      dropped++;
      continue;
    }
    const pts = (t.pts as unknown[]).filter((q): q is [number, number] => Array.isArray(q) && finite(q[0], q[1])).slice(0, 500).map((q) => [cx(q[0]), cy(q[1])] as [number, number]);
    if (pts.length < 2) {
      dropped++;
      continue;
    }
    const size = typeof t.size === 'number' && Number.isFinite(t.size) ? Math.min(60, Math.max(1, t.size)) : 6;
    ids.add(t.id as number);
    n.texts.push({ id: t.id as number, text: t.text.trim().slice(0, 120), pts, size });
  }
  const g = o.grid as Obj | undefined;
  if (g && typeof g === 'object') {
    if (g.type === 'square' || g.type === 'hex' || g.type === 'none') n.grid.type = g.type;
    if (typeof g.km === 'number' && Number.isFinite(g.km)) n.grid.km = Math.min(GRID_KM.max, Math.max(GRID_KM.min, g.km));
  }
  n.legend = o.legend === true;
  const decor: DecorEdit[] = [];
  for (const e of Array.isArray(o.decor) ? o.decor.slice(0, MAX_DECOR_EDITS) : []) {
    const d = e as Obj;
    const moved = !!d && (d.x !== undefined || d.y !== undefined);
    if (!d || !DECOR_KINDS.includes(d.kind as DecorKind) || !inMap(d.ox, d.oy) || (moved && !finite(d.x, d.y))) {
      dropped++;
      continue;
    }
    const base = { kind: d.kind as DecorKind, ox: d.ox as number, oy: d.oy as number };
    if (!moved) {
      decor.push(base);
      continue;
    }
    const look: Partial<DecorEdit> = {};
    if (Number.isInteger(d.v) && (d.v as number) >= 0 && (d.v as number) < 20) look.v = d.v as number;
    if (typeof d.s === 'number' && Number.isFinite(d.s)) look.s = Math.min(40, Math.max(1, d.s));
    if (typeof d.f === 'boolean') look.f = d.f;
    decor.push({ ...base, x: cx(d.x as number), y: cy(d.y as number), ...look });
  }
  n.decor = decor;
  fix.add('Pins, area names and moved map decorations that were damaged were skipped.', dropped ? 1 : 0);
  return n;
}

/**
 * Every capital is the capital of exactly one realm, and every realm's capital is a settlement that exists. A realm whose
 * capital is gone (or taken by another realm) is kept without a seat and without land, as it was on screen, rather than
 * making the whole map unreadable.
 */
function repairCapitals(settlements: Settlement[], kingdoms: Kingdom[], fix?: Repairs): void {
  const byId = new Map(settlements.map((s) => [s.id, s]));
  const seen = new Set<number>();
  for (const k of kingdoms) {
    // A capital that is not there (older versions left it so when the sea took it) is the quiet, legal "no seat" state.
    if (k.capital >= 0 && !byId.has(k.capital)) k.capital = -1;
    // Two realms claiming one town is damage.
    if (k.capital >= 0 && seen.has(k.capital)) {
      fix?.add(`“${k.name}” claimed a capital that belongs to another realm and is kept without a seat.`);
      k.capital = -1;
    }
    if (k.capital >= 0) seen.add(k.capital);
  }
  for (const s of settlements) if (s.kind === 'capital' && !seen.has(s.id)) s.kind = 'town';
  for (const k of kingdoms) if (k.capital >= 0) byId.get(k.capital)!.kind = 'capital';
}

function str(v: unknown, what: string): string {
  if (typeof v !== 'string' || v.length === 0) throw new ProjectError(`Missing or invalid “${what}”.`);
  return v;
}

function text(v: string): string {
  return v.trim().slice(0, 80) || '?';
}

async function decode<T>(fn: () => Promise<T>, what: string): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    // Browser error text ("Failed to fetch", …) means nothing to a user; only our own length check is useful.
    const detail = e instanceof Error && /^expected \d+ bytes/.test(e.message) ? ' (the size does not match the map)' : '';
    throw new ProjectError(`The ${what} data is damaged${detail}.`);
  }
}
