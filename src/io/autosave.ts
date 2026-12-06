import type { World } from '../gen/world';
import { t } from '../i18n';
import { MapChangedElsewhere, newMapId, type MapEntry, type MapLibrary } from './library';

/** What the autosave needs from the page: the map on screen, a picture of it, and a way to talk to the user. */
export interface AutosaveHost {
  library: Pick<MapLibrary, 'available' | 'save'>;
  /** The map on screen and whether it has edits since it was opened or generated. */
  doc: () => { world: World; modified: boolean };
  /** A picture of `world` when it is the one on screen (`draw`: render a fresh frame), else undefined. */
  thumbnail: (world: World, draw: boolean) => string | undefined;
  styleId: () => string;
  toast: (message: string, ms?: number) => void;
  /** Ask a yes/no question; true = yes. */
  confirm: (message: string) => boolean;
  /** The note, tab title and buttons should be redrawn. */
  changed: () => void;
  now?: () => number;
}

/**
 * Keeps the map on screen in My maps: one save at a time, in the order asked, noticing when another tab saved the same map
 * first (the work here then becomes a copy) and when the browser's store is full. Moved out of main.ts so tests can reach it.
 */
export class Autosave {
  /** Why the last save failed (empty when it did not). */
  error = '';
  /** The map on screen has edits that are not in My maps yet. */
  pending = false;
  lastSaved: Date | null = null;
  /** Map ids deleted from My maps in this session: never written again (an undo can bring one back). */
  readonly deleted = new Set<string>();
  /** Maps that already have a picture in My maps (a missing one is drawn on the next save). */
  readonly pictured = new Set<string>();
  /** What each kept map's `updatedAt` was when this tab last read or wrote it: a different value means another tab saved it since. */
  readonly known = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Saves go one at a time, in the order asked: a slow earlier one must never land after a newer one and put older work back. */
  private queue: Promise<unknown> = Promise.resolve();
  /** Counts edits, so a save can tell whether something changed while it was being written. */
  private editSeq = 0;
  /** The world last seen by the change handler, to flush its edits when another map replaces it. */
  private lastWorld: World | null = null;

  constructor(
    private readonly host: AutosaveHost,
    private readonly delayMs = 1500,
  ) {}

  /** Store `world` in My maps now (with a fresh picture when it is the one on screen). */
  store(world: World, edited?: boolean): Promise<boolean> {
    const d = this.host.doc();
    const flag = edited ?? (world !== d.world || d.modified);
    const run = this.queue.then(
      () => this.storeNow(world, flag),
      () => this.storeNow(world, flag),
    );
    this.queue = run;
    return run;
  }

  private async storeNow(world: World, edited: boolean): Promise<boolean> {
    const { library } = this.host;
    if (!library.available) {
      this.error = 'this browser keeps no storage for pages';
      return false;
    }
    if (!world.mapId || this.deleted.has(world.mapId)) world.mapId = newMapId();
    const id = world.mapId;
    const thumb = this.host.thumbnail(world, !this.pictured.has(id));
    const now = this.host.now ?? Date.now;
    try {
      let e: MapEntry;
      try {
        e = await library.save(id, world, this.host.styleId(), thumb, now(), edited, this.known.get(id));
      } catch (err) {
        if (!(err instanceof MapChangedElsewhere)) throw err;
        // Another tab saved this map after this one opened it. Its version is left alone; the work here becomes a copy.
        world.mapId = newMapId();
        e = await library.save(world.mapId, world, this.host.styleId(), thumb, now(), true);
        this.host.toast(
          `“${world.title}” was changed in another tab, so your edits here were kept as a separate copy in My maps. The other tab's version was left as it was.`,
          10000,
        );
      }
      this.known.set(world.mapId, e.updatedAt);
      if (e.thumb) this.pictured.add(world.mapId);
      this.lastSaved = new Date(e.updatedAt);
      this.error = '';
      return true;
    } catch (e) {
      console.error('Could not keep the map in My maps:', e);
      const quota = e instanceof DOMException && e.name === 'QuotaExceededError';
      this.error = quota ? 'the browser storage is full' : 'browser storage is unavailable';
      return false;
    }
  }

  /** Save the map on screen now. */
  async saveNow(): Promise<void> {
    clearTimeout(this.timer);
    const world = this.host.doc().world;
    const seq = this.editSeq;
    const ok = await this.store(world);
    // An edit made while this was being written is not in it: the map stays pending (its own timer is already running).
    if (this.host.doc().world === world) this.pending = !ok || seq !== this.editSeq;
    this.host.changed();
  }

  /**
   * Before the map on screen is replaced by another (Generate, Blank, Open…): its edits are kept in My maps, or the user has
   * agreed to lose them. A full or unavailable browser store must not make "kept in My maps" quietly untrue.
   */
  async safeToLeave(): Promise<boolean> {
    if (!this.host.doc().modified && !this.pending) return true;
    // An edit made while a save was being written needs one more (a few tries at most).
    for (let i = 0; i < 3; i++) {
      await this.saveNow();
      if (!this.pending || this.error) break;
    }
    if (!this.pending && !this.error) return true;
    const why = this.error || 'it is still saving';
    return this.host.confirm(
      t(
        'Your latest edits could not be kept in this browser ({0}).\n\nDownload a project file first if you want them. Leave this map anyway and lose those edits?',
        t(why),
      ),
    );
  }

  /** The map on screen changed (or was replaced): save it soon, and first keep the edits of the map it replaced. */
  schedule(): void {
    const { world, modified } = this.host.doc();
    this.editSeq++;
    // Another map replaced the one that had edits waiting: keep those first.
    if (this.lastWorld && this.lastWorld !== world && this.lastWorld.mapId !== world.mapId && this.pending) {
      const prev = this.lastWorld;
      clearTimeout(this.timer);
      void this.store(prev);
    }
    this.lastWorld = world;
    this.pending = modified;
    clearTimeout(this.timer);
    if (!this.pending) return;
    this.timer = setTimeout(() => void this.saveNow(), this.delayMs);
  }

  /** The map on screen was deleted from My maps: it gets a new id and is no longer waiting to be saved. */
  forgetCurrent(): void {
    const w = this.host.doc().world;
    if (w.mapId) this.deleted.add(w.mapId);
    w.mapId = newMapId();
    this.lastSaved = null;
    this.pending = false;
  }
}
