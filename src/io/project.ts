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
const MIN_SIDE = 64;
const MAX_SIDE = 2048;
const PALETTE = 10;
const KINDS: readonly SettlementKind[] = ['capital', 'town', 'village', 'fort'];

export async function serializeProject(world: World, style?: string): Promise<ProjectFile> {
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    savedAt: new Date().toISOString(),
    style,
    params: { ...world.params },
    title: world.title,
    ...(world.titleTh ? { titleTh: world.titleTh } : {}),
    heights: await encodeFloat32(world.heights),
    biomeOverride: await encodeUint8(world.biomeOverride),
    ...(world.sculpt?.some((v) => v) ? { sculpt: await encodeUint8(world.sculpt) } : {}),
    ...(world.locks?.some((v) => v) ? { locks: await encodeUint8(world.locks) } : {}),
    ...(world.claims?.some((v) => v) ? { claims: await encodeUint8(new Uint8Array(world.claims.buffer, world.claims.byteOffset, world.claims.length)) } : {}),
    ...(world.fiefClaims?.some((v) => v) ? { fiefClaims: await encodeInt16(world.fiefClaims) } : {}),
    springs: [...world.springs],
    lakeSeeds: [...world.lakeSeeds],
    settlements: world.political.settlements.map((s) => ({ ...s })),
    kingdoms: world.political.kingdoms.map((k) => ({ ...k })),
    ...(world.political.houses ? { houses: structuredClone(world.political.houses) } : {}),
    ...(world.featureNames?.length ? { featureNames: world.featureNames.map((n) => ({ ...n })) } : {}),
    ...(world.notes ? { notes: JSON.parse(JSON.stringify(world.notes)) as Notes } : {}),
  };
}

/** Parse + validate a project; throws ProjectError with a human-readable reason. */
export async function parseProject(text: string): Promise<{ world: World; style?: string; savedAt?: string }> {
  if (text.length > MAX_PROJECT_BYTES) throw new ProjectError('The file is too large to be a map project.');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ProjectError('This file is not valid JSON.');
  }
  return deserializeProject(raw);
}

export async function deserializeProject(input: unknown): Promise<{ world: World; style?: string; savedAt?: string }> {
  const o = migrate(input);
  const params = readParams(o.params);
  const N = params.width * params.height;

  const heights = await decode(() => decodeFloat32(str(o.heights, 'heights'), N), 'heights');
  for (let i = 0; i < N; i++) {
    const h = heights[i];
    if (!Number.isFinite(h)) throw new ProjectError('The heightmap contains invalid values.');
    heights[i] = h < -1 ? -1 : h > 1 ? 1 : h;
  }
  const override = await decode(() => decodeUint8(str(o.biomeOverride, 'biomeOverride'), N), 'painted biomes');
  for (let i = 0; i < N; i++) if (override[i] !== NO_OVERRIDE && override[i] >= BIOMES.length) override[i] = NO_OVERRIDE;

  // Optional, and never fatal: without it a re-roll simply has nothing to protect.
  let sculpt: Uint8Array | undefined;
  if (typeof o.sculpt === 'string') {
    try {
      const m = await decodeUint8(o.sculpt, N);
      if (m.some((v) => v)) sculpt = m.map((v) => (v ? 1 : 0));
    } catch {
      sculpt = undefined;
    }
  }

  const springs = arr(o.springs, 'springs').map((v) => int(v, 'spring', 0, N - 1));
  const lakeSeeds = o.lakeSeeds === undefined ? [] : arr(o.lakeSeeds, 'lakeSeeds').map((v) => int(v, 'lake', 0, N - 1));
  const { settlements, kingdoms } = readPolitical(o, params);

  // Painted borders: optional and never fatal; a claim for a realm that is not there is dropped.
  let locks: Uint8Array | undefined;
  if (typeof o.locks === 'string') {
    try {
      const m = await decodeUint8(o.locks, N);
      // 0 free, 1 locked, b + 2 locked with biome b; anything else is a damaged value.
      if (m.some((v) => v)) locks = m.map((v) => (v > 60 ? 1 : v));
    } catch {
      locks = undefined;
    }
  }
  let claims: Int8Array | undefined;
  if (typeof o.claims === 'string') {
    try {
      const raw = Int8Array.from(await decodeUint8(o.claims, N), (b) => (b << 24) >> 24);
      claims = raw.map((v) => (v === -1 || (v > 0 && v <= kingdoms.length) ? v : 0));
      if (!claims.some((v) => v)) claims = undefined;
    } catch {
      claims = undefined;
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
    }
  }

  const natural = deriveNatural(params, heights, override, springs, lakeSeeds, locks);
  // Houses missing from the file (an older one) are made now, from the realms, and the file itself is left as it was.
  const houses = readHouses(o.houses, kingdoms);
  const political = retarget(natural, { settlements, kingdoms, houses }, claims, fiefClaims);
  // Settlements on water were dropped by retarget; reconcile capitals again.
  repairCapitals(political.settlements, political.kingdoms);
  const title = typeof o.title === 'string' && o.title.trim() ? o.title.trim().slice(0, 120) : 'Untitled map';
  return {
    world: { ...natural, ...thaiTitle(o.titleTh), ...(sculpt ? { sculpt } : {}), ...(claims ? { claims } : {}), ...(fiefClaims ? { fiefClaims } : {}), title, political, featureNames: readFeatureNames(o.featureNames, params), notes: readNotes(o.notes, params) },
    style: typeof o.style === 'string' ? o.style : undefined,
    savedAt: typeof o.savedAt === 'string' ? o.savedAt : undefined,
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

function readParams(v: unknown): MapParams {
  if (!v || typeof v !== 'object') throw new ProjectError('The project has no map settings.');
  const p = v as Obj;
  const num = (k: string, lo: number, hi: number, fallback?: number): number => {
    const x = p[k];
    if (x === undefined && fallback !== undefined) return fallback;
    if (typeof x !== 'number' || !Number.isFinite(x)) throw new ProjectError(`Invalid setting “${k}”.`);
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

function readPolitical(o: Obj, params: MapParams): { settlements: Settlement[]; kingdoms: Kingdom[] } {
  const { width: W, height: H } = params;
  const rawSettlements = arr(o.settlements, 'settlements');
  const rawKingdoms = arr(o.kingdoms, 'kingdoms');
  if (rawSettlements.length > 20000 || rawKingdoms.length > 64) throw new ProjectError('The project has too many settlements or kingdoms.');
  const cultureIds = new Set(CULTURES.map((c) => c.id));

  const kingdoms: Kingdom[] = rawKingdoms.map((k, i) => {
    const e = obj(k, `kingdom ${i + 1}`);
    if (e.id !== i) throw new ProjectError(`Kingdom ${i + 1} has an inconsistent id.`);
    return {
      id: i,
      name: text(e.name, `kingdom ${i + 1} name`),
      culture: typeof e.culture === 'string' && cultureIds.has(e.culture) ? e.culture : CULTURES[0].id,
      capital: int(e.capital, 'kingdom capital', -1, 1e9),
      color: ((int(e.color, 'kingdom colour', 0, 1e6) % PALETTE) + PALETTE) % PALETTE,
      expansion: typeof e.expansion === 'number' && Number.isFinite(e.expansion) ? Math.min(3, Math.max(0.3, e.expansion)) : 1,
      ...thaiOf(e.nameTh),
      ...realmExtras(e),
    };
  });

  const ids = new Set<number>();
  const settlements: Settlement[] = rawSettlements.map((s, i) => {
    const e = obj(s, `settlement ${i + 1}`);
    const id = int(e.id, 'settlement id', 0, 1e9);
    if (ids.has(id)) throw new ProjectError(`Two settlements share the id ${id}.`);
    ids.add(id);
    const kind = e.kind as SettlementKind;
    if (!KINDS.includes(kind)) throw new ProjectError(`Settlement “${String(e.name)}” has an unknown type.`);
    return {
      id,
      name: text(e.name, 'settlement name'),
      kind,
      x: int(e.x, 'settlement x', 0, W - 1),
      y: int(e.y, 'settlement y', 0, H - 1),
      kingdom: -1, // recomputed from territory
      port: e.port === true,
      ...thaiOf(e.nameTh),
      population: typeof e.population === 'number' && Number.isFinite(e.population) ? Math.max(0, Math.round(e.population)) : 0,
      ...(typeof e.role === 'string' && e.role in ROLES ? { role: e.role as Role } : {}),
      ...(typeof e.notes === 'string' && e.notes ? { notes: e.notes.slice(0, MAX_NOTE) } : {}),
    };
  });
  repairCapitals(settlements, kingdoms);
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
function readHouses(v: unknown, kingdoms: Kingdom[]): House[] | undefined {
  const realms = kingdoms.length;
  if (!Array.isArray(v)) return undefined;
  const out: House[] = [];
  const ids = new Set<number>();
  const perRealm = new Map<number, number>();
  const short = (s: unknown, max: number) => (typeof s === 'string' ? s.trim().slice(0, max) : '');
  for (const e of v.slice(0, 64 * MAX_HOUSES_PER_REALM)) {
    if (!e || typeof e !== 'object') continue;
    const h = e as Obj;
    const id = h.id;
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || id > 30000 || ids.has(id)) continue;
    const kingdom = h.kingdom;
    if (typeof kingdom !== 'number' || !Number.isInteger(kingdom) || kingdom < 0 || kingdom >= realms) continue;
    const seat = h.seat;
    if (typeof seat !== 'number' || !Number.isInteger(seat) || seat < 0) continue;
    const name = short(h.name, 60);
    if (!name) continue;
    if ((perRealm.get(kingdom) ?? 0) >= MAX_HOUSES_PER_REALM) continue;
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
function readFeatureNames(v: unknown, params: MapParams): FeatureName[] {
  if (!Array.isArray(v)) return [];
  const out: FeatureName[] = [];
  for (const e of v.slice(0, 5000)) {
    if (!e || typeof e !== 'object') continue;
    const n = e as Obj;
    const kind = n.kind as FeatureKind;
    if (!FEATURE_KINDS.includes(kind) || typeof n.name !== 'string' || !n.name.trim()) continue;
    if (!Number.isInteger(n.x) || !Number.isInteger(n.y)) continue;
    const x = n.x as number;
    const y = n.y as number;
    if (x < 0 || y < 0 || x >= params.width || y >= params.height) continue;
    out.push({ kind, x, y, name: n.name.trim().slice(0, 80), ...thaiOf(n.nameTh) });
  }
  return out;
}

/** Pins, area names, grid and legend: anything malformed is skipped, never fatal. */
function readNotes(v: unknown, params: MapParams): Notes | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Obj;
  const n = emptyNotes();
  const inMap = (x: unknown, y: unknown) => typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0 && x <= params.width && y <= params.height;
  const str = (s: unknown, max: number) => (typeof s === 'string' ? s.slice(0, max) : '');
  const ids = new Set<number>();
  for (const e of Array.isArray(o.pins) ? o.pins.slice(0, 5000) : []) {
    const p = e as Obj;
    if (!p || !PIN_KINDS.includes(p.kind as PinKind) || !inMap(p.x, p.y) || !Number.isInteger(p.id) || ids.has(p.id as number)) continue;
    ids.add(p.id as number);
    n.pins.push({ id: p.id as number, kind: p.kind as PinKind, x: p.x as number, y: p.y as number, name: str(p.name, 120) || PIN_TITLES[p.kind as PinKind], note: str(p.note, 4000) });
  }
  ids.clear();
  for (const e of Array.isArray(o.texts) ? o.texts.slice(0, 2000) : []) {
    const t = e as Obj;
    if (!t || !Number.isInteger(t.id) || ids.has(t.id as number) || typeof t.text !== 'string' || !t.text.trim() || !Array.isArray(t.pts)) continue;
    const pts = (t.pts as unknown[]).filter((q): q is [number, number] => Array.isArray(q) && inMap(q[0], q[1])).slice(0, 500).map((q) => [q[0], q[1]] as [number, number]);
    if (pts.length < 2) continue;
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
    if (!d || !DECOR_KINDS.includes(d.kind as DecorKind) || !inMap(d.ox, d.oy)) continue;
    const moved = d.x !== undefined || d.y !== undefined;
    if (moved && !inMap(d.x, d.y)) continue;
    const base = { kind: d.kind as DecorKind, ox: d.ox as number, oy: d.oy as number };
    if (!moved) {
      decor.push(base);
      continue;
    }
    const look: Partial<DecorEdit> = {};
    if (Number.isInteger(d.v) && (d.v as number) >= 0 && (d.v as number) < 20) look.v = d.v as number;
    if (typeof d.s === 'number' && Number.isFinite(d.s)) look.s = Math.min(40, Math.max(1, d.s));
    if (typeof d.f === 'boolean') look.f = d.f;
    decor.push({ ...base, x: d.x as number, y: d.y as number, ...look });
  }
  n.decor = decor;
  return n;
}

/** Every kingdom needs a capital settlement; every capital belongs to exactly one kingdom. */
function repairCapitals(settlements: Settlement[], kingdoms: Kingdom[]): void {
  const byId = new Map(settlements.map((s) => [s.id, s]));
  // A realm whose capital is gone (the sea took it before older versions passed the seat on) is kept
  // without a seat and without land, as it was on screen, rather than making the whole map unreadable.
  for (const k of kingdoms) if (!byId.has(k.capital)) k.capital = -1;
  const owned = new Set(kingdoms.map((k) => k.capital));
  for (const s of settlements) {
    if (s.kind === 'capital' && !owned.has(s.id)) s.kind = 'town';
  }
  for (const k of kingdoms) if (k.capital >= 0) byId.get(k.capital)!.kind = 'capital';
}

function obj(v: unknown, what: string): Obj {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ProjectError(`Invalid ${what}.`);
  return v as Obj;
}

function arr(v: unknown, what: string): unknown[] {
  if (!Array.isArray(v)) throw new ProjectError(`Missing or invalid “${what}”.`);
  return v;
}

function str(v: unknown, what: string): string {
  if (typeof v !== 'string' || v.length === 0) throw new ProjectError(`Missing or invalid “${what}”.`);
  return v;
}

function text(v: unknown, what: string): string {
  if (typeof v !== 'string') throw new ProjectError(`Invalid ${what}.`);
  return v.trim().slice(0, 80) || '?';
}

function int(v: unknown, what: string, lo: number, hi: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) throw new ProjectError(`Invalid ${what}.`);
  return v;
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
