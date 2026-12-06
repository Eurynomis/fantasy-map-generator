import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { addSettlement, deleteKingdom, foundKingdom, moveSettlement, paintClaims, refreshTerritory, setSettlementKind } from '../src/edit/political-edit';
import { MAX_REALMS, MAX_SETTLEMENTS } from '../src/gen/limits';
import { LAND } from '../src/gen/hydrology';
import type { MapParams } from '../src/gen/params';
import { sketchWorld } from '../src/gen/sketch';
import { generateWorld } from '../src/gen/world';
import { decodeUint8 } from '../src/io/codec';
import { MapChangedElsewhere, MapLibrary, newMapId } from '../src/io/library';
import { serializeProject } from '../src/io/project';

/** Ways the user's work could be lost or left unopenable, each held shut. */
const params: MapParams = { seed: 'data-safety', width: 128, height: 88, waterRatio: 0.5, continents: 2, riverDensity: 1, kingdoms: 5, settlementDensity: 1.4 };
const make = () => generateWorld(params);

describe('the map cannot grow past what a saved file can hold', () => {
  it('a new kingdom is refused at the realm limit, and nothing changes', () => {
    const w = make();
    const town = w.political.settlements.find((s) => s.kind === 'town')!;
    while (w.political.kingdoms.length < MAX_REALMS) w.political.kingdoms.push({ id: w.political.kingdoms.length, name: `Realm ${w.political.kingdoms.length}`, culture: 'saxon', capital: -1, color: 0, expansion: 1 });
    expect(foundKingdom(w, town.id)).toBeNull();
    expect(w.political.kingdoms.length).toBe(MAX_REALMS);
    expect(town.kind).toBe('town');
  });

  it('a new settlement is refused at the settlement limit', () => {
    const w = make();
    const land = w.hydro.water.findIndex((v) => v === LAND);
    const x = land % params.width;
    const y = Math.floor(land / params.width);
    const first = addSettlement(w, x, y, 'village');
    expect(first).not.toBeNull();
    const filler = w.political.settlements[0];
    while (w.political.settlements.length < MAX_SETTLEMENTS) w.political.settlements.push({ ...filler, id: 100000 + w.political.settlements.length });
    expect(addSettlement(w, x, y, 'village')).toBeNull();
    expect(w.political.settlements.length).toBe(MAX_SETTLEMENTS);
  });
});

describe('edits leave the map the way saving and opening it again would', () => {
  it('a town moved across a border belongs to the realm it now stands in', () => {
    const w = make();
    const [a, b] = w.political.kingdoms;
    const mover = w.political.settlements.find((s) => s.kingdom === a.id && s.kind !== 'capital')!;
    const target = w.political.settlements.find((s) => s.kingdom === b.id && s.kind !== 'capital' && w.political.territory[s.y * params.width + s.x] === b.id)!;
    expect(mover.kingdom).toBe(a.id);
    expect(moveSettlement(w, mover.id, target.x + 1, target.y)).toBe(true);
    expect(mover.kingdom).toBe(w.political.territory[mover.y * params.width + mover.x]);
  });

  it('a sketch that dissolves a realm leaves the old map’s painted borders alone (undo goes back to them)', () => {
    const w = make();
    // Paint a border for the last realm, then drown the whole map: every realm is dissolved and the numbers shift.
    const last = w.political.kingdoms.length - 1;
    const cap = w.political.settlements.find((s) => s.id === w.political.kingdoms[last].capital)!;
    paintClaims(w, cap.x + 3, cap.y, 4, last);
    refreshTerritory(w);
    const before = w.claims!.slice();
    expect(before.some((v) => v > 0)).toBe(true);
    const { width: W, height: H } = params;
    const sea = sketchWorld(w, { mode: 'cut', roughness: 0, spines: [], points: [[1, 1], [W - 2, 1], [W - 2, H - 2], [1, H - 2]] });
    expect(sea).not.toBe(w);
    expect(sea.political.kingdoms.length).toBeLessThan(w.political.kingdoms.length);
    expect(Array.from(w.claims!)).toEqual(Array.from(before));
  });

  it('a house’s seat made a fort moves the house to a town, never leaves it in a fort', () => {
    const w = make();
    const h = w.political.houses!.find((o) => !o.royal)!;
    const seat = w.political.settlements.find((s) => s.id === h.seat)!;
    setSettlementKind(w, seat.id, 'fort');
    const now = w.political.houses!.find((o) => o.id === h.id);
    const at = now ? w.political.settlements.find((s) => s.id === now.seat)! : null;
    expect(at === null || at.kind === 'town' || at.kind === 'village').toBe(true);
    expect(w.political.houses!.some((o) => o.seat === seat.id)).toBe(false);
  });

  it('a sketch of new land keeps the borders the user painted over the old land', () => {
    const w = generateWorld({ ...params, waterRatio: 0.72, seed: 'data-safety-sea' });
    const { width: W, height: H } = params;
    const town = w.political.settlements.find((s) => s.kind === 'town')!;
    paintClaims(w, town.x, town.y, 5, -1); // "no owner" over the ground round the town
    refreshTerritory(w);
    const painted = (town.y + 3) * W + town.x;
    expect(w.claims![painted]).toBe(-1);
    // A big open piece of sea to raise land in.
    let at: [number, number] | null = null;
    for (let y = 20; y < H - 20 && !at; y += 4)
      for (let x = 20; x < W - 20 && !at; x += 4) {
        let dry = false;
        for (let dy = -17; dy <= 17 && !dry; dy += 3) for (let dx = -17; dx <= 17; dx += 3) if (w.hydro.water[(y + dy) * W + x + dx] === LAND) dry = true;
        if (!dry) at = [x, y];
      }
    expect(at).not.toBeNull();
    const [cx, cy] = at!;
    const points: [number, number][] = Array.from({ length: 16 }, (_, i) => [cx + Math.cos((i / 16) * 6.2832) * 14, cy + Math.sin((i / 16) * 6.2832) * 14]);
    const next = sketchWorld(w, { mode: 'add', roughness: 0, spines: [], points });
    expect(next.heights).not.toEqual(w.heights);
    expect(next.political.territory[painted]).toBe(-1);
  });
});

describe('a saved file is one moment of the map', () => {
  it('an edit made while the layers are being compressed is not half in the file', async () => {
    const w = make();
    const last = w.political.kingdoms.length - 1;
    const cap = w.political.settlements.find((s) => s.id === w.political.kingdoms[last].capital)!;
    paintClaims(w, cap.x + 3, cap.y, 4, last);
    refreshTerritory(w);
    const realms = w.political.kingdoms.length;
    const claims = w.claims!.slice();
    const pending = serializeProject(w);
    // Straight away, before the first await has returned: dissolve a realm (renumbers the painted borders in place).
    deleteKingdom(w, 0);
    expect(w.political.kingdoms.length).toBe(realms - 1);
    const file = await pending;
    expect(file.kingdoms.length).toBe(realms);
    const saved = await decodeUint8(file.claims!, claims.length);
    expect(Array.from(saved, (b) => (b << 24) >> 24)).toEqual(Array.from(claims));
  });
});

describe('two tabs on one map never silently overwrite each other', () => {
  it('a save made after another tab saved is refused and leaves the other tab’s version as it was', async () => {
    const idb = new IDBFactory();
    const tabA = new MapLibrary(idb);
    const tabB = new MapLibrary(idb);
    const id = newMapId();
    const w = make();
    const first = await tabA.save(id, { ...w, title: 'Original' }, 'vintage', null, 1000);
    // Tab B opens the map, edits, saves.
    const second = await tabB.save(id, { ...w, title: 'Edited in B' }, 'vintage', undefined, 2000, true, first.updatedAt);
    expect(second.updatedAt).toBe(2000);
    // Tab A, still holding the first version, edits and saves.
    await expect(tabA.save(id, { ...w, title: 'Edited in A' }, 'vintage', undefined, 3000, true, first.updatedAt)).rejects.toBeInstanceOf(MapChangedElsewhere);
    expect((await tabA.load(id))?.world.title).toBe('Edited in B');
    expect((await tabA.entry(id))?.updatedAt).toBe(2000);
    // A's work can still be kept, as a copy.
    const copy = newMapId();
    await tabA.save(copy, { ...w, title: 'Edited in A' }, 'vintage', undefined, 3000);
    expect((await tabA.list()).map((m) => m.title).sort()).toEqual(['Edited in A', 'Edited in B']);
  });

  it('a normal sequence of saves from one tab is never refused', async () => {
    const lib = new MapLibrary(new IDBFactory());
    const id = newMapId();
    const w = make();
    let stamp: number | undefined;
    for (let i = 0; i < 4; i++) {
      const e = await lib.save(id, { ...w, title: `Edit ${i}` }, 'vintage', undefined, 1000 + i * 10, true, stamp);
      stamp = e.updatedAt;
    }
    expect((await lib.load(id))?.world.title).toBe('Edit 3');
  });

  it('two saves racing from different tabs: exactly one gets through', async () => {
    const idb = new IDBFactory();
    const a = new MapLibrary(idb);
    const b = new MapLibrary(idb);
    const id = newMapId();
    const w = make();
    const first = await a.save(id, w, 'vintage', null, 1000);
    const results = await Promise.allSettled([a.save(id, { ...w, title: 'A' }, 'vintage', undefined, 2000, true, first.updatedAt), b.save(id, { ...w, title: 'B' }, 'vintage', undefined, 2001, true, first.updatedAt)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
  });
});

describe('a worker that fails never leaves the map half re-derived', () => {
  it('commit, undo and redo fall back to doing the work on the page', async () => {
    const { MapDoc } = await import('../src/edit/history');
    const { applyBrush } = await import('../src/edit/terrain-tools');
    const { rederiveWorld } = await import('../src/gen/world');
    const dead = async () => {
      throw new Error('the worker died');
    };
    const doc = new MapDoc(make());
    const { width: W, height: H } = params;
    const before = doc.world.heights.slice();
    doc.begin();
    for (let i = 0; i < 40; i++) applyBrush(doc.world.heights, W, H, 60, 40, 10, 1, 'raise');
    expect(await doc.commitAsync('Raise', dead)).toBe(true);
    // The derived layers belong to the new ground, not the old.
    expect(doc.world.hydro.water).toEqual(rederiveWorld(doc.world).hydro.water);
    expect(await doc.undoAsync(dead)).toBe(true);
    expect(Array.from(doc.world.heights)).toEqual(Array.from(before));
    expect(doc.world.hydro.water).toEqual(rederiveWorld(doc.world).hydro.water);
    expect(await doc.redoAsync(dead)).toBe(true);
    expect(doc.world.hydro.water).toEqual(rederiveWorld(doc.world).hydro.water);
    expect(doc.canUndo).toBe(true);
  });
});
