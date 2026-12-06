import type { World } from '../gen/world';
import { parseProject, serializeProject } from './project';
import { writeHash } from '../ui/url';

/**
 * "My maps": every map the user has worked on, kept in this browser's
 * IndexedDB (far roomier than localStorage). Each map has a small entry
 * (title, dates, thumbnail) for the list and, stored apart, its whole project
 * file, so listing the maps never reads the heightmaps.
 */
export interface MapEntry {
  id: string;
  title: string;
  /** ms since epoch */
  createdAt: number;
  updatedAt: number;
  /** "576 × 384" */
  size: string;
  seed: string;
  /** Small JPEG as a data URL, or null when none was made yet. */
  thumb: string | null;
  style?: string;
  /** The generator settings the map was made from (`writeHash`): what "the same map" means for a seed link. */
  key?: string;
  /** False while the map is exactly what its seed and settings generate. Absent in entries made before this was kept. */
  edited?: boolean;
}

export const BACKUP_FORMAT = 'fantasy-map-generator/my-maps-backup';

export interface MapsBackup {
  format: typeof BACKUP_FORMAT;
  savedAt: string;
  maps: { entry: MapEntry; json: string | null }[];
}

export function isBackup(b: unknown): b is MapsBackup {
  return !!b && typeof b === 'object' && (b as MapsBackup).format === BACKUP_FORMAT && Array.isArray((b as MapsBackup).maps);
}

/**
 * Another tab (or window) saved this map after this one last read or wrote it. Saving over it would silently throw away
 * that tab's work, so the save is refused and the caller keeps its own work as a separate copy.
 */
export class MapChangedElsewhere extends Error {
  constructor(public entry: MapEntry) {
    super('this map was changed in another tab');
    this.name = 'MapChangedElsewhere';
  }
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

const DB_NAME = 'fmg-library';
const DB_VERSION = 1;
const META = 'meta';
const DATA = 'data';

export function newMapId(): string {
  const r = Math.random().toString(36).slice(2, 8);
  return `m-${Date.now().toString(36)}-${r}`;
}

/**
 * `edited` only ever goes from false to true. A kept map that is already
 * edited, or was kept before the flag existed (so may hold work), is never
 * written back as "untouched": that would make a seed link open it instead of
 * generating a new map.
 */
export function editedFlag(old: Pick<MapEntry, 'edited'> | null, next: boolean | undefined): { edited?: boolean } {
  if (old && old.edited !== false) return { edited: true };
  return next === undefined ? {} : { edited: next };
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('aborted'));
  });
}

export class MapLibrary {
  private db: Promise<IDBDatabase> | null = null;

  constructor(private idb: IDBFactory | undefined = typeof indexedDB === 'undefined' ? undefined : indexedDB) {}

  get available(): boolean {
    return !!this.idb;
  }

  private open(): Promise<IDBDatabase> {
    if (!this.idb) return Promise.reject(new Error('this browser keeps no local storage for pages'));
    this.db ??= new Promise((resolve, reject) => {
      const r = this.idb!.open(DB_NAME, DB_VERSION);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(DATA)) db.createObjectStore(DATA, { keyPath: 'id' });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new Error('the map store is busy in another tab'));
    });
    return this.db;
  }

  /** Every map, the most recently edited first. */
  async list(): Promise<MapEntry[]> {
    const db = await this.open();
    const all = await req(db.transaction(META).objectStore(META).getAll() as IDBRequest<MapEntry[]>);
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async entry(id: string): Promise<MapEntry | null> {
    const db = await this.open();
    return ((await req(db.transaction(META).objectStore(META).get(id))) as MapEntry | undefined) ?? null;
  }

  /**
   * Store `world` as map `id` (new or existing). `thumb` undefined keeps the
   * stored picture; null clears it.
   */
  async save(id: string, world: World, style?: string, thumb?: string | null, now = Date.now(), edited = true, expect?: number): Promise<MapEntry> {
    const project = await serializeProject(world, style);
    return this.put(id, JSON.stringify(project), { title: world.title, size: `${world.params.width} × ${world.params.height}`, seed: world.params.seed, style, key: writeHash(world.params, ''), edited }, thumb, now, expect);
  }

  /**
   * Store a project file's text as map `id` (used for imports and old autosaves). With `expect` (the `updatedAt` this
   * caller last saw or wrote), a map that has been saved by anyone else since is left alone and `MapChangedElsewhere`
   * is thrown. The check and the write are one transaction, so two tabs cannot both pass it.
   */
  async put(id: string, json: string, info: Pick<MapEntry, 'title' | 'size' | 'seed' | 'key' | 'edited'> & { style?: string }, thumb?: string | null, now = Date.now(), expect?: number): Promise<MapEntry> {
    const db = await this.open();
    const tx = db.transaction([META, DATA], 'readwrite');
    const finished = done(tx);
    finished.catch(() => undefined); // an abort below is reported by the throw, not twice
    const meta = tx.objectStore(META);
    const old = ((await req(meta.get(id))) as MapEntry | undefined) ?? null;
    if (expect !== undefined && old && old.updatedAt !== expect) {
      tx.abort();
      throw new MapChangedElsewhere(old);
    }
    const entry: MapEntry = {
      id,
      title: info.title,
      createdAt: old?.createdAt ?? now,
      updatedAt: now,
      size: info.size,
      seed: info.seed,
      thumb: thumb === undefined ? (old?.thumb ?? null) : thumb,
      ...(info.style ? { style: info.style } : {}),
      ...(info.key ? { key: info.key } : {}),
      ...editedFlag(old, info.edited),
    };
    meta.put(entry);
    tx.objectStore(DATA).put({ id, json });
    await finished;
    return entry;
  }

  /** A kept map made from exactly these generator settings (`writeHash`) and not edited since, if there is one. */
  async findPristine(key: string): Promise<MapEntry | null> {
    return (await this.list()).find((e) => e.key === key && e.edited === false) ?? null;
  }

  /** The map's world (with its id set), or null if it is gone or unreadable. */
  async load(id: string): Promise<{ world: World; style?: string; repairs: string[] } | null> {
    const r = await this.tryLoad(id);
    return r.ok ? { world: r.world, style: r.style, repairs: r.repairs } : null;
  }

  /** Like `load`, but says why a map could not be opened, and hands back its stored text so it can be saved. Reads only. */
  async tryLoad(id: string): Promise<{ ok: true; world: World; style?: string; repairs: string[]; json: string } | { ok: false; reason: string; json: string | null }> {
    let json: string | null = null;
    try {
      json = await this.rawJson(id);
    } catch (e) {
      return { ok: false, reason: `the browser could not read it from storage (${errText(e)})`, json: null };
    }
    if (json === null) return { ok: false, reason: 'its data is missing from this browser’s storage (only the list entry is left)', json: null };
    try {
      const { world, style, repairs } = await parseProject(json);
      world.mapId = id;
      return { ok: true, world, style, repairs, json };
    } catch (e) {
      return { ok: false, reason: errText(e), json };
    }
  }

  /** The stored project text exactly as kept, or null if there is none. */
  async rawJson(id: string): Promise<string | null> {
    const db = await this.open();
    const row = (await req(db.transaction(DATA).objectStore(DATA).get(id))) as { json?: unknown } | undefined;
    return row && typeof row.json === 'string' ? row.json : null;
  }

  /** Every kept map as one backup file: the stored text of each, untouched, so even maps this version cannot open are saved. */
  async backup(now = Date.now()): Promise<MapsBackup> {
    const maps: MapsBackup['maps'] = [];
    for (const entry of await this.list()) maps.push({ entry, json: await this.rawJson(entry.id) });
    return { format: BACKUP_FORMAT, savedAt: new Date(now).toISOString(), maps };
  }

  /** Put the maps of a backup file back as new maps (existing ones are never overwritten). Returns how many were added. */
  async restore(b: unknown, now = Date.now()): Promise<number> {
    if (!isBackup(b)) throw new Error('This is not a My maps backup file.');
    let n = 0;
    for (const m of b.maps) {
      if (typeof m.json !== 'string' || !m.entry) continue;
      const e = m.entry;
      await this.put(newMapId(), m.json, { title: String(e.title ?? 'Restored map').slice(0, 120), size: String(e.size ?? '?'), seed: String(e.seed ?? ''), style: e.style, key: e.key, edited: e.edited === false ? true : e.edited }, e.thumb ?? null, now + n);
      n++;
    }
    return n;
  }

  /**
   * Give a map its picture without counting as an edit: `updatedAt` stays, so
   * the list order and "edited …" do not change. Does nothing if the map is gone.
   */
  async setThumb(id: string, thumb: string): Promise<boolean> {
    const db = await this.open();
    const tx = db.transaction(META, 'readwrite');
    const store = tx.objectStore(META);
    const e = (await req(store.get(id))) as MapEntry | undefined;
    if (!e) return false;
    store.put({ ...e, thumb });
    await done(tx);
    return true;
  }

  async rename(id: string, title: string): Promise<void> {
    const t = title.trim().slice(0, 120);
    if (!t) return;
    const db = await this.open();
    const tx = db.transaction([META, DATA], 'readwrite');
    const meta = tx.objectStore(META);
    const data = tx.objectStore(DATA);
    const e = (await req(meta.get(id))) as MapEntry | undefined;
    const row = (await req(data.get(id))) as { id: string; json: string } | undefined;
    if (e) meta.put({ ...e, title: t });
    if (row) {
      // The title lives in the project too: it is what the map shows when opened.
      const o = JSON.parse(row.json) as { title?: string };
      o.title = t;
      data.put({ id, json: JSON.stringify(o) });
    }
    await done(tx);
  }

  /** A copy under a new id, titled "… (copy)". */
  async duplicate(id: string, now = Date.now()): Promise<MapEntry | null> {
    const db = await this.open();
    const e = await this.entry(id);
    const row = (await req(db.transaction(DATA).objectStore(DATA).get(id))) as { json: string } | undefined;
    if (!e || !row) return null;
    const title = `${e.title} (copy)`.slice(0, 120);
    const o = JSON.parse(row.json) as { title?: string };
    o.title = title;
    const copy = newMapId();
    await this.put(copy, JSON.stringify(o), { title, size: e.size, seed: e.seed, style: e.style }, e.thumb, now);
    const made = (await this.entry(copy))!;
    return made;
  }

  async remove(id: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction([META, DATA], 'readwrite');
    tx.objectStore(META).delete(id);
    tx.objectStore(DATA).delete(id);
    await done(tx);
  }

  /**
   * The single recovery copy older versions kept in localStorage becomes an
   * ordinary map in the list (once), so nothing is lost on upgrade.
   */
  async adoptLegacyAutosave(storage: Pick<Storage, 'getItem' | 'removeItem'> | null, key = 'fmg.autosave.v1'): Promise<MapEntry | null> {
    if (!storage) return null;
    let raw: string | null = null;
    try {
      raw = storage.getItem(key);
    } catch {
      return null;
    }
    if (!raw) return null;
    try {
      const o = JSON.parse(raw) as { title?: unknown; savedAt?: unknown; params?: { width?: number; height?: number; seed?: string }; style?: string };
      // Check it opens before keeping it.
      await parseProject(raw);
      const at = typeof o.savedAt === 'string' ? Date.parse(o.savedAt) : NaN;
      const e = await this.put(
        newMapId(),
        raw,
        { title: typeof o.title === 'string' ? o.title : 'Recovered map', size: `${o.params?.width ?? '?'} × ${o.params?.height ?? '?'}`, seed: o.params?.seed ?? '', style: o.style },
        null,
        Number.isFinite(at) ? at : Date.now(),
      );
      storage.removeItem(key);
      return e;
    } catch {
      return null;
    }
  }
}

/** "just now", "5 minutes ago", "yesterday 14:05", "3 Dec 2026". */
export function whenEdited(t: number, now = Date.now()): string {
  const s = Math.max(0, (now - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) {
    const m = Math.round(s / 60);
    return `${m} minute${m === 1 ? '' : 's'} ago`;
  }
  const d = new Date(t);
  const today = new Date(now);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(d, today)) return `today ${time}`;
  const y = new Date(now - 86400000);
  if (sameDay(d, y)) return `yesterday ${time}`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
