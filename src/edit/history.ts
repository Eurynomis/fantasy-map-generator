import type { Kingdom, Settlement } from '../gen/political';
import type { House } from '../gen/houses';
import type { FeatureName } from '../gen/features';
import type { Notes } from '../gen/notes';
import type { MapParams } from '../gen/params';
import { rederiveWorld, retarget, type World } from '../gen/world';

/** How much of the world a change touched, so the UI can refresh only what's needed. */
export type ChangeKind = 'all' | 'political' | 'meta';

type NumArray = Float32Array | Uint8Array | Int8Array | Int16Array;

/** Sparse diff of a typed array, or a full copy when the size changed / most cells changed. */
interface ArrayDiff<T extends NumArray> {
  idx: Int32Array | null;
  before: T;
  after: T;
}

interface Meta {
  params: MapParams;
  title: string;
  titleTh?: string;
  springs: number[];
  lakeSeeds: number[];
  political: string;
  /** Names the user gave to ranges, woods, seas… (JSON). */
  featureNames: string;
  /** Pins, area names, grid and legend (JSON). */
  notes: string;
  /** The "My maps" entry: undoing past a Generate goes back to the old map's slot. */
  mapId?: string;
}

interface Entry {
  label: string;
  heights: ArrayDiff<Float32Array> | null;
  biome: ArrayDiff<Uint8Array> | null;
  /** Cells the user shaped by hand (World.sculpt). */
  sculpt: ArrayDiff<Uint8Array> | null;
  /** Painted borders (World.claims). */
  claims: ArrayDiff<Int8Array> | null;
  /** Locked ground (World.locks). */
  locks: ArrayDiff<Uint8Array> | null;
  /** Painted fief borders (World.fiefClaims). */
  fiefClaims: ArrayDiff<Int16Array> | null;
  before: Meta;
  after: Meta;
  bytes: number;
}

interface Snapshot {
  heights: Float32Array;
  biome: Uint8Array;
  sculpt: Uint8Array | undefined;
  claims: Int8Array | undefined;
  locks: Uint8Array | undefined;
  fiefClaims: Int16Array | undefined;
  meta: Meta;
}

const MAX_ENTRIES = 80;
const MAX_BYTES = 160 * 1024 * 1024;

function meta(world: World): Meta {
  return {
    params: { ...world.params },
    title: world.title,
    titleTh: world.titleTh,
    springs: [...world.springs],
    lakeSeeds: [...(world.lakeSeeds ?? [])],
    political: JSON.stringify({ settlements: world.political.settlements, kingdoms: world.political.kingdoms, houses: world.political.houses }),
    featureNames: JSON.stringify(world.featureNames ?? []),
    notes: JSON.stringify(world.notes ?? null),
    mapId: world.mapId,
  };
}

function diff<T extends NumArray>(before: T, after: T): ArrayDiff<T> | null {
  if (before.length !== after.length) return { idx: null, before, after: after.slice() as T };
  const changed: number[] = [];
  for (let i = 0; i < after.length; i++) if (before[i] !== after[i]) changed.push(i);
  if (changed.length === 0) return null;
  if (changed.length > after.length / 3) return { idx: null, before, after: after.slice() as T };
  const idx = Int32Array.from(changed);
  const Ctor = after.constructor as { new (n: number): T };
  const b = new Ctor(idx.length);
  const a = new Ctor(idx.length);
  for (let i = 0; i < idx.length; i++) {
    b[i] = before[idx[i]];
    a[i] = after[idx[i]];
  }
  return { idx, before: b, after: a };
}

function apply<T extends NumArray>(target: T, d: ArrayDiff<T>, which: 'before' | 'after'): T {
  const values = d[which];
  if (!d.idx) return values.slice() as T;
  for (let i = 0; i < d.idx.length; i++) target[d.idx[i]] = values[i];
  return target;
}

const sizeOf = (d: ArrayDiff<NumArray> | null) =>
  d ? (d.idx ? d.idx.byteLength : 0) + d.before.byteLength + d.after.byteLength : 0;

/**
 * Owns the current World and its undo/redo history. Every user action is
 * `begin()` → mutate the world → `commit(label)`. History stores sparse diffs
 * of the heightmap and biome paint plus small JSON snapshots of everything
 * else, so long editing sessions stay cheap in memory.
 */
export class MapDoc {
  private undoStack: Entry[] = [];
  private redoStack: Entry[] = [];
  private snapshot: Snapshot | null = null;
  private listeners: ((kind: ChangeKind) => void)[] = [];
  /**
   * True when the map holds work that a freshly generated map would not:
   * any edit, undo or redo since the last generate / file save / load.
   * Drives the "unsaved changes" warning and autosave.
   */
  modified = false;

  constructor(public world: World) {}

  /** Call after the project was written to a file. */
  markSaved(): void {
    this.modified = false;
    this.emit('meta');
  }

  onChange(fn: (kind: ChangeKind) => void): void {
    this.listeners.push(fn);
  }

  emit(kind: ChangeKind): void {
    for (const fn of this.listeners) fn(kind);
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoLabel(): string | undefined {
    return this.undoStack[this.undoStack.length - 1]?.label;
  }

  get redoLabel(): string | undefined {
    return this.redoStack[this.redoStack.length - 1]?.label;
  }

  get editing(): boolean {
    return this.snapshot !== null;
  }

  /** Remember the current state; call before mutating the world. */
  begin(): void {
    if (this.snapshot) return;
    this.snapshot = { heights: this.world.heights.slice(), biome: this.world.biomeOverride.slice(), sculpt: this.world.sculpt?.slice(), claims: this.world.claims?.slice(), locks: this.world.locks?.slice(), fiefClaims: this.world.fiefClaims?.slice(), meta: meta(this.world) };
  }

  /** Abandon the pending edit without recording it (the world keeps its changes). */
  cancel(): void {
    this.snapshot = null;
  }

  /**
   * Record the edit since `begin()`. `rederive` rebuilds climate, rivers,
   * biomes and borders (needed after terrain changes).
   */
  commit(label: string, opts: { rederive?: boolean; kind?: ChangeKind } = {}): boolean {
    if (!this.record(label)) return false;
    if (opts.rederive) this.world = rederiveWorld(this.world);
    this.emit(opts.kind ?? (this.undoStack[this.undoStack.length - 1].heights || this.undoStack[this.undoStack.length - 1].biome ? 'all' : 'political'));
    return true;
  }

  /**
   * Like `commit(label, { rederive: true })`, with the re-derivation done by
   * `derive` (e.g. in a Web Worker) so the page keeps responding meanwhile.
   */
  async commitAsync(label: string, derive: (w: World) => Promise<World>): Promise<boolean> {
    if (!this.record(label)) return false;
    this.world = await this.derived(this.world, derive);
    this.emit('all');
    return true;
  }

  /**
   * `derive` (a Web Worker) did not deliver: the same work is done here, slower. The ground has already changed by now, so
   * the map must never be left with rivers, climate and biomes from before it.
   */
  private async derived(w: World, derive: (w: World) => Promise<World>): Promise<World> {
    try {
      return await derive(w);
    } catch (e) {
      console.error('Re-deriving the map off the page failed; doing it here instead:', e);
      return rederiveWorld(w);
    }
  }

  /** Push the edit since `begin()` onto the undo stack (no rederive, no event). */
  private record(label: string): boolean {
    const snap = this.snapshot;
    this.snapshot = null;
    if (!snap) return false;
    const after = meta(this.world);
    const heights = diff(snap.heights, this.world.heights);
    const biome = diff(snap.biome, this.world.biomeOverride);
    const metaChanged = JSON.stringify(after) !== JSON.stringify(snap.meta);
    const claims = this.claimsDiff(snap);
    const locks = this.locksDiff(snap);
    const fiefClaims = this.fiefClaimsDiff(snap);
    if (!heights && !biome && !metaChanged && !claims && !locks && !fiefClaims) return false;
    const sculpt = this.markSculpt(snap, true);
    const bytes = sizeOf(heights) + sizeOf(biome) + sizeOf(sculpt) + sizeOf(claims) + sizeOf(locks) + sizeOf(fiefClaims) + after.political.length * 4 + 512;
    this.undoStack.push({ label, heights, biome, sculpt, claims, locks, fiefClaims, before: snap.meta, after, bytes });
    this.redoStack = [];
    this.trim();
    this.modified = true;
    return true;
  }

  /**
   * Replace the whole world (generate / blank / load) as one undoable step.
   * `edited` says whether the new world counts as user work (a blank canvas or
   * a loaded file does not need a warning on close; a hand-drawn one does).
   */
  replace(world: World, label: string, opts: { edited?: boolean; sculpt?: boolean; clearSculpt?: boolean } = {}): void {
    this.begin();
    const snap = this.snapshot!;
    this.snapshot = null;
    const after = meta(world);
    const heights = diff(snap.heights, world.heights);
    const biome = diff(snap.biome, world.biomeOverride);
    // Cells this step changed count as shaped by hand (a sketch does); a re-roll of generated terrain does not.
    this.world = world;
    const sculpt = this.markSculpt(snap, opts.sculpt ?? true, opts.clearSculpt);
    const claims = this.claimsDiff(snap);
    const locks = this.locksDiff(snap);
    const fiefClaims = this.fiefClaimsDiff(snap);
    const bytes = sizeOf(heights) + sizeOf(biome) + sizeOf(sculpt) + sizeOf(claims) + sizeOf(locks) + sizeOf(fiefClaims) + after.political.length * 4 + 512;
    this.undoStack.push({ label, heights, biome, sculpt, claims, locks, fiefClaims, before: snap.meta, after, bytes });
    this.redoStack = [];
    this.trim();
    this.world = world;
    this.modified = opts.edited ?? false;
    this.emit('all');
  }

  /**
   * Switch to another map (generate, blank, open): all history is forgotten,
   * undo and redo both, because steps of one map must never be applied to another.
   * `edited` says whether the new map counts as user work.
   */
  reset(world: World, opts: { edited?: boolean } = {}): void {
    this.undoStack = [];
    this.redoStack = [];
    this.snapshot = null;
    this.world = world;
    this.modified = opts.edited ?? false;
    this.emit('all');
  }

  undo(): boolean {
    const e = this.undoStack.pop();
    if (!e) return false;
    this.modified = true;
    this.restore(e, 'before');
    this.redoStack.push(e);
    return true;
  }

  redo(): boolean {
    const e = this.redoStack.pop();
    if (!e) return false;
    this.modified = true;
    this.restore(e, 'after');
    this.undoStack.push(e);
    return true;
  }

  /** `undo()` with any terrain re-derivation done by `derive` (off the page). */
  async undoAsync(derive: (w: World) => Promise<World>): Promise<boolean> {
    const e = this.undoStack.pop();
    if (!e) return false;
    this.modified = true;
    this.redoStack.push(e);
    await this.restoreAsync(e, 'before', derive);
    return true;
  }

  async redoAsync(derive: (w: World) => Promise<World>): Promise<boolean> {
    const e = this.redoStack.pop();
    if (!e) return false;
    this.modified = true;
    this.undoStack.push(e);
    await this.restoreAsync(e, 'after', derive);
    return true;
  }

  private async restoreAsync(e: Entry, which: 'before' | 'after', derive: (w: World) => Promise<World>): Promise<void> {
    const { next, terrain } = this.restored(e, which);
    if (terrain) {
      this.world = await this.derived(next, derive);
      this.emit('all');
    } else this.finishPolitical(e, next);
  }

  private restore(e: Entry, which: 'before' | 'after'): void {
    const { next, terrain } = this.restored(e, which);
    if (terrain) {
      this.world = rederiveWorld(next);
      this.emit('all');
    } else this.finishPolitical(e, next);
  }

  private finishPolitical(e: Entry, next: World): void {
    // Locking ground changes nothing about the realms, so undoing it needs no new borders.
    const lockOnly = !!e.locks && !e.claims && !e.fiefClaims && e.before.political === e.after.political;
    if (!lockOnly) next.political = retarget(next, next.political);
    this.world = next;
    this.emit(e.before.political === e.after.political && !e.claims && !e.fiefClaims ? 'meta' : 'political');
  }

  /** The world as it was before / after entry `e`, and whether its terrain must be re-derived. */
  private restored(e: Entry, which: 'before' | 'after'): { next: World; terrain: boolean } {
    const m = e[which];
    const w = this.world;
    const heights = e.heights ? apply(w.heights, e.heights, which) : w.heights;
    const biomeOverride = e.biome ? apply(w.biomeOverride, e.biome, which) : w.biomeOverride;
    let sculpt = w.sculpt;
    if (e.sculpt) sculpt = apply(sculpt && sculpt.length === heights.length ? sculpt : new Uint8Array(heights.length), e.sculpt, which);
    let locks = w.locks;
    if (e.locks) locks = apply(locks && locks.length === heights.length ? locks : new Uint8Array(heights.length), e.locks, which);
    let claims = w.claims;
    if (e.claims) claims = apply(claims && claims.length === heights.length ? claims : new Int8Array(heights.length), e.claims, which);
    let fiefClaims = w.fiefClaims;
    if (e.fiefClaims) fiefClaims = apply(fiefClaims && fiefClaims.length === heights.length ? fiefClaims : new Int16Array(heights.length), e.fiefClaims, which);
    const pol = JSON.parse(m.political) as { settlements: Settlement[]; kingdoms: Kingdom[]; houses?: House[] };
    const sizeOrTerrain = e.heights || e.biome || JSON.stringify(m.params) !== JSON.stringify(w.params) || m.springs.join() !== w.springs.join() || m.lakeSeeds.join() !== (w.lakeSeeds ?? []).join();
    const next: World = {
      ...w,
      params: { ...m.params },
      title: m.title,
      titleTh: m.titleTh,
      heights,
      biomeOverride,
      sculpt: sculpt && sculpt.some((v) => v) ? sculpt : undefined,
      claims: claims && claims.some((v) => v) ? claims : undefined,
      fiefClaims: fiefClaims && fiefClaims.some((v) => v) ? fiefClaims : undefined,
      locks: locks && locks.some((v) => v) ? locks : undefined,
      springs: [...m.springs],
      lakeSeeds: [...m.lakeSeeds],
      political: { ...w.political, settlements: pol.settlements, kingdoms: pol.kingdoms, houses: pol.houses },
      featureNames: JSON.parse(m.featureNames ?? '[]') as FeatureName[],
      notes: (JSON.parse(m.notes ?? 'null') as Notes | null) ?? undefined,
      mapId: m.mapId,
    };
    return { next, terrain: !!sizeOrTerrain };
  }

  /**
   * Cells whose height changed since `snap` are now "shaped by hand" (when `mark`); returns the diff of
   * World.sculpt for undo. The mask is created on first use and carried unchanged otherwise.
   */
  private markSculpt(snap: Snapshot, mark: boolean, clear = false): ArrayDiff<Uint8Array> | null {
    const w = this.world;
    const N = w.heights.length;
    const before = snap.sculpt && snap.sculpt.length === N ? snap.sculpt : new Uint8Array(N);
    if (clear) {
      // The new world starts with no hand-shaped ground; undo brings the old mask back.
      w.sculpt = undefined;
      return snap.sculpt ? diff(before, new Uint8Array(N)) : null;
    }
    if (!mark || snap.heights.length !== N) {
      // Same-size maps carry the mask; a different size (never from a re-roll) starts clean.
      w.sculpt = w.sculpt && w.sculpt.length === N ? w.sculpt : snap.heights.length === N && snap.sculpt ? snap.sculpt.slice() : undefined;
      return w.sculpt ? diff(before, w.sculpt) : null;
    }
    const next = (w.sculpt && w.sculpt.length === N ? w.sculpt : before).slice();
    let any = false;
    for (let i = 0; i < N; i++) {
      if (snap.heights[i] !== w.heights[i] && next[i] === 0) {
        next[i] = 1;
        any = true;
      }
    }
    if (!any && !snap.sculpt) {
      w.sculpt = undefined;
      return null;
    }
    w.sculpt = next;
    return diff(before, next);
  }

  /** What changed in the painted borders since `snap` (null: nothing). */
  private claimsDiff(snap: Snapshot): ArrayDiff<Int8Array> | null {
    const N = this.world.heights.length;
    const now = this.world.claims && this.world.claims.length === N ? this.world.claims : new Int8Array(N);
    const was = snap.claims && snap.claims.length === N ? snap.claims : new Int8Array(N);
    return diff(was, now);
  }

  /** What changed in the painted fief borders since `snap` (null: nothing). */
  private fiefClaimsDiff(snap: Snapshot): ArrayDiff<Int16Array> | null {
    const N = this.world.heights.length;
    const now = this.world.fiefClaims && this.world.fiefClaims.length === N ? this.world.fiefClaims : new Int16Array(N);
    const was = snap.fiefClaims && snap.fiefClaims.length === N ? snap.fiefClaims : new Int16Array(N);
    return diff(was, now);
  }

  /** What changed in the locked ground since `snap` (null: nothing). */
  private locksDiff(snap: Snapshot): ArrayDiff<Uint8Array> | null {
    const N = this.world.heights.length;
    const now = this.world.locks && this.world.locks.length === N ? this.world.locks : new Uint8Array(N);
    const was = snap.locks && snap.locks.length === N ? snap.locks : new Uint8Array(N);
    return diff(was, now);
  }

  private trim(): void {
    let total = this.undoStack.reduce((a, e) => a + e.bytes, 0);
    while (this.undoStack.length > MAX_ENTRIES || (total > MAX_BYTES && this.undoStack.length > 1)) {
      total -= this.undoStack.shift()!.bytes;
    }
  }
}
