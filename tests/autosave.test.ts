import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { generateWorld } from '../src/gen/world';
import type { World } from '../src/gen/world';
import { Autosave, type AutosaveHost } from '../src/io/autosave';
import { MapLibrary, newMapId } from '../src/io/library';

const base = generateWorld({ seed: 'autosave', width: 96, height: 64, waterRatio: 0.5, continents: 2, riverDensity: 1, kingdoms: 4, settlementDensity: 1.2 });
const clone = (title: string): World => ({ ...structuredClone(base), title, mapId: newMapId() });

/** One clock for every tab, so two saves never carry the same stamp. */
let clock = 1000;

/** One browser tab: its own screen state and Autosave, on a store that may be shared with other tabs. */
function tab(idb: IDBFactory, lib: Pick<MapLibrary, 'available' | 'save'> = new MapLibrary(idb), answer = false) {
  const screen = { world: clone('Map'), modified: false };
  const log = { toasts: [] as string[], confirms: [] as string[], changed: 0 };
  const host: AutosaveHost = {
    library: lib,
    doc: () => screen,
    thumbnail: () => undefined,
    styleId: () => 'vintage',
    toast: (m) => log.toasts.push(m),
    confirm: (m) => (log.confirms.push(m), answer),
    changed: () => log.changed++,
    now: () => (clock += 10),
  };
  return { screen, log, auto: new Autosave(host, 50), lib: new MapLibrary(idb) };
}

/** fake-indexeddb runs on real timers, so these tests wait in real (short) time. */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Autosave', () => {
  it('keeps an edited map after the delay and not before', async () => {
    const t = tab(new IDBFactory());
    t.screen.modified = true;
    t.auto.schedule();
    expect(t.auto.pending).toBe(true);
    await sleep(20);
    expect(await t.lib.list()).toHaveLength(0);
    await sleep(300);
    expect((await t.lib.list()).map((m) => m.id)).toEqual([t.screen.world.mapId]);
    expect(t.auto.pending).toBe(false);
    expect(t.auto.lastSaved).not.toBeNull();
  });

  it('an untouched map is never scheduled', async () => {
    const t = tab(new IDBFactory());
    t.auto.schedule();
    expect(t.auto.pending).toBe(false);
    await sleep(150);
    expect(await t.lib.list()).toHaveLength(0);
  });

  it('an edit made while a save is being written leaves the map pending', async () => {
    const idb = new IDBFactory();
    const lib = new MapLibrary(idb);
    const real = lib.save.bind(lib);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    lib.save = async (...a: Parameters<MapLibrary['save']>) => (await gate, real(...a));
    const t = tab(idb, lib);
    t.screen.modified = true;
    const saving = t.auto.saveNow();
    t.auto.schedule(); // an edit arrives mid-write
    release();
    await saving;
    expect(t.auto.pending).toBe(true);
  });

  it('saves go in the order asked: the newest edit is what is kept', async () => {
    const idb = new IDBFactory();
    const lib = new MapLibrary(idb);
    const real = lib.save.bind(lib);
    let n = 0;
    lib.save = async (...a: Parameters<MapLibrary['save']>) => {
      if (n++ === 0) await new Promise((r) => setTimeout(r, 200)); // the first save is slow
      return real(...a);
    };
    const t = tab(idb, lib);
    t.screen.modified = true;
    const first = t.auto.store({ ...t.screen.world, title: 'old' });
    const second = t.auto.store({ ...t.screen.world, title: 'new' });
    await Promise.all([first, second]);
    expect((await t.lib.load(t.screen.world.mapId!))?.world.title).toBe('new');
  });

  it('a map another tab saved first is not overwritten: the work here becomes a copy, with a toast', async () => {
    const idb = new IDBFactory();
    const a = tab(idb);
    const b = tab(idb);
    const w = a.screen.world;
    a.screen.modified = true;
    expect(await a.auto.store(w)).toBe(true);
    // Tab B opens that map and edits it.
    b.screen.world = { ...structuredClone(w), title: 'Edited in B' };
    b.auto.known.set(w.mapId!, a.auto.known.get(w.mapId!)!);
    b.screen.modified = true;
    expect(await b.auto.store(b.screen.world)).toBe(true);
    // Tab A, still on the first version, edits and saves.
    const id = w.mapId!;
    w.title = 'Edited in A';
    expect(await a.auto.store(w)).toBe(true);
    expect(w.mapId).not.toBe(id);
    const titles = (await a.lib.list()).map((m) => m.title).sort();
    expect(titles).toEqual(['Edited in A', 'Edited in B']);
    expect((await a.lib.load(id))?.world.title).toBe('Edited in B');
    expect(a.log.toasts.join()).toContain('was changed in another tab');
  });

  it('a full store sets the error and, on leaving, asks before the edits are lost', async () => {
    const idb = new IDBFactory();
    const lib = new MapLibrary(idb);
    lib.save = () => Promise.reject(new DOMException('full', 'QuotaExceededError'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const t = tab(idb, lib, false);
    t.screen.modified = true;
    expect(await t.auto.safeToLeave()).toBe(false);
    expect(t.auto.error).toBe('the browser storage is full');
    expect(t.log.confirms).toHaveLength(1);
    expect(t.log.confirms[0]).toContain('the browser storage is full');
    // The user may agree to lose them.
    const yes = tab(idb, lib, true);
    yes.screen.modified = true;
    expect(await yes.auto.safeToLeave()).toBe(true);
  });

  it('leaving a saved map asks nothing, and a clean map is not saved at all', async () => {
    const t = tab(new IDBFactory());
    expect(await t.auto.safeToLeave()).toBe(true);
    t.screen.modified = true;
    expect(await t.auto.safeToLeave()).toBe(true);
    expect(t.log.confirms).toHaveLength(0);
    expect(await t.lib.list()).toHaveLength(1);
  });

  it('a browser without storage is reported, not thrown', async () => {
    const t = tab(new IDBFactory(), new MapLibrary(undefined));
    t.screen.modified = true;
    expect(await t.auto.store(t.screen.world)).toBe(false);
    expect(t.auto.error).toBe('this browser keeps no storage for pages');
  });

  it('the edits of a map that another replaces are kept first, and a deleted map is never written back under its old id', async () => {
    const t = tab(new IDBFactory());
    const first = t.screen.world;
    t.screen.modified = true;
    t.auto.schedule();
    t.screen.world = clone('Second');
    t.screen.modified = false;
    t.auto.schedule();
    await sleep(300);
    expect((await t.lib.list()).map((m) => m.id)).toEqual([first.mapId]);
    // Delete the current map from My maps: the next save gets a new id.
    const old = first.mapId!;
    t.screen.world = first;
    t.auto.forgetCurrent();
    expect(first.mapId).not.toBe(old);
    expect(t.auto.pending).toBe(false);
    first.mapId = old; // an undo brings the old id back
    await t.auto.store(first);
    expect(first.mapId).not.toBe(old);
  });
});
