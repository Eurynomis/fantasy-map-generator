import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { MapDoc } from '../src/edit/history';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { generateWorld } from '../src/gen/world';
import { MapLibrary, newMapId, whenEdited } from '../src/io/library';
import { serializeProject } from '../src/io/project';

const world = generateWorld({ ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 96, height: 64 });
const fresh = () => new MapLibrary(new IDBFactory());

describe('My maps (IndexedDB)', () => {
  it('keeps several maps, each with its own name, picture and dates, newest first', async () => {
    const lib = fresh();
    const a = newMapId();
    const b = newMapId();
    await lib.save(a, { ...world, title: 'First' }, 'vintage', 'data:image/jpeg;base64,AAA', 1000);
    await lib.save(b, { ...world, title: 'Second' }, 'vivid', null, 2000);
    const list = await lib.list();
    expect(list.map((m) => m.title)).toEqual(['Second', 'First']);
    expect(list[1]).toMatchObject({ id: a, size: '96 × 64', seed: 'ember-vale-5894', thumb: 'data:image/jpeg;base64,AAA', createdAt: 1000, updatedAt: 1000 });
    // Saving again updates the date, keeps the creation date and (when none is given) the picture.
    await lib.save(a, { ...world, title: 'First, edited' }, 'vintage', undefined, 3000);
    const again = await lib.entry(a);
    expect(again).toMatchObject({ title: 'First, edited', createdAt: 1000, updatedAt: 3000, thumb: 'data:image/jpeg;base64,AAA' });
    expect((await lib.list())[0].id).toBe(a);
  });

  it('gives back the same map, carrying its id', async () => {
    const lib = fresh();
    const id = newMapId();
    const w = structuredClone(world);
    w.title = 'Round trip';
    w.political.settlements[0].name = 'Renamed Town';
    await lib.save(id, w, 'vivid');
    const got = await lib.load(id);
    expect(got?.style).toBe('vivid');
    expect(got?.world.mapId).toBe(id);
    expect(got?.world.title).toBe('Round trip');
    expect(got?.world.political.settlements[0].name).toBe('Renamed Town');
    expect(Array.from(got!.world.heights.slice(0, 50))).toEqual(Array.from(w.heights.slice(0, 50)));
    expect(await lib.load('nope')).toBeNull();
  });

  it('renames (in the list and inside the map), duplicates and deletes', async () => {
    const lib = fresh();
    const id = newMapId();
    await lib.save(id, world, 'vintage', 'data:x', 1000);
    await lib.rename(id, '  The Isles  ');
    expect((await lib.entry(id))?.title).toBe('The Isles');
    expect((await lib.load(id))?.world.title).toBe('The Isles');
    const copy = await lib.duplicate(id, 5000);
    expect(copy?.id).not.toBe(id);
    expect(copy?.title).toBe('The Isles (copy)');
    expect(copy?.thumb).toBe('data:x');
    expect((await lib.load(copy!.id))?.world.title).toBe('The Isles (copy)');
    expect(await lib.list()).toHaveLength(2);
    await lib.remove(id);
    const left = await lib.list();
    expect(left.map((m) => m.id)).toEqual([copy!.id]);
    expect(await lib.load(id)).toBeNull();
  });

  it('turns the old single recovery copy into a map in the list, once', async () => {
    const lib = fresh();
    const store = new Map<string, string>();
    const file = await serializeProject({ ...world, title: 'Left behind' }, 'vintage');
    store.set('fmg.autosave.v1', JSON.stringify(file));
    const storage = { getItem: (k: string) => store.get(k) ?? null, removeItem: (k: string) => void store.delete(k) };
    const e = await lib.adoptLegacyAutosave(storage);
    expect(e?.title).toBe('Left behind');
    expect(store.has('fmg.autosave.v1')).toBe(false);
    expect(await lib.adoptLegacyAutosave(storage)).toBeNull();
    expect(await lib.list()).toHaveLength(1);
    // A damaged copy is left alone rather than added.
    store.set('fmg.autosave.v1', '{"format":"fantasy-map-generator","version":1}');
    expect(await lib.adoptLegacyAutosave(storage)).toBeNull();
    expect(await lib.list()).toHaveLength(1);
  });

  it('says when a map was edited in plain words', () => {
    const now = Date.UTC(2026, 11, 3, 12, 0);
    expect(whenEdited(now - 20_000, now)).toBe('just now');
    expect(whenEdited(now - 5 * 60_000, now)).toBe('5 minutes ago');
    expect(whenEdited(now - 400 * 86400_000, now)).toMatch(/2025/);
  });
});

describe('a picture for a map that has none', () => {
  it('is added without changing when the map was last edited', async () => {
    const lib = new MapLibrary(new IDBFactory());
    await lib.save('a', world, 'vintage', null, 1000);
    await lib.save('b', world, 'vintage', null, 2000);
    expect((await lib.list()).map((e) => e.id)).toEqual(['b', 'a']);
    expect(await lib.setThumb('a', 'data:image/jpeg;base64,xx')).toBe(true);
    const a = (await lib.list()).find((e) => e.id === 'a')!;
    expect(a.thumb).toBe('data:image/jpeg;base64,xx');
    expect(a.updatedAt).toBe(1000);
    expect((await lib.list()).map((e) => e.id)).toEqual(['b', 'a']);
    expect(await lib.setThumb('gone', 'x')).toBe(false);
  });
});

describe('switching maps forgets the history', () => {
  const edited = () => {
    const doc = new MapDoc({ ...structuredClone(world), mapId: 'old' });
    doc.begin();
    doc.world.title = 'Edited';
    doc.commit('New arms for Kingdom of Varorith', { kind: 'meta' });
    doc.undo();
    return doc;
  };

  it('clears undo and redo, and tells the listeners, when another map is opened', () => {
    const doc = edited();
    expect(doc.canRedo).toBe(true);
    expect(doc.redoLabel).toContain('New arms');
    let fired = 0;
    doc.onChange(() => fired++);
    doc.reset({ ...structuredClone(world), mapId: 'other' });
    expect(fired).toBe(1);
    expect(doc.canUndo).toBe(false);
    expect(doc.canRedo).toBe(false);
    expect(doc.redoLabel).toBeUndefined();
    expect(doc.world.mapId).toBe('other');
    expect(doc.undo()).toBe(false);
    expect(doc.redo()).toBe(false);
    expect(doc.modified).toBe(false);
  });

  it('a blank map counts as work but has no history', () => {
    const doc = edited();
    doc.reset({ ...structuredClone(world), mapId: 'blank' }, { edited: true });
    expect(doc.canUndo || doc.canRedo).toBe(false);
    expect(doc.modified).toBe(true);
  });
});

describe('one kept copy per seed link', () => {
  it('finds a kept map made from the same settings that was not edited, and nothing else', async () => {
    const { writeHash } = await import('../src/ui/url');
    const lib = fresh();
    const key = writeHash(world.params, '');
    const a = newMapId();
    const b = newMapId();
    await lib.save(a, world, 'vintage', null, 1000, false);
    expect((await lib.findPristine(key))?.id).toBe(a);
    // Different settings (another seed, or another water ratio) are another map.
    expect(await lib.findPristine(writeHash({ ...world.params, seed: 'other' }, ''))).toBeNull();
    expect(await lib.findPristine(writeHash({ ...world.params, waterRatio: world.params.waterRatio + 0.1 }, ''))).toBeNull();
    // Once edited, it is no longer "the same map": a fresh one may be made.
    await lib.save(a, world, 'vintage', undefined, 2000, true);
    expect(await lib.findPristine(key)).toBeNull();
    // Maps kept before the flag existed are never taken for pristine.
    await lib.put(b, JSON.stringify(await serializeProject(world)), { title: 'Old', size: '96 × 64', seed: world.params.seed });
    expect(await lib.findPristine(key)).toBeNull();
  });
});
