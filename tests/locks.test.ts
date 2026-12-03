import { describe, expect, it } from 'vitest';
import { hasLocks, paintLocks } from '../src/edit/lock-edit';
import { MapDoc } from '../src/edit/history';
import { B, NO_OVERRIDE } from '../src/gen/biomes';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { rerollWorld } from '../src/gen/reroll';
import { generateWorld, rederiveWorld, type World } from '../src/gen/world';
import { deserializeProject, serializeProject } from '../src/io/project';

const params = { ...DEFAULT_PARAMS, seed: 'winter-crown-1228', width: 192, height: 128 };
const W = params.width;
const H = params.height;
const base = generateWorld(params);
const opts = (o: Record<string, unknown> = {}) => ({ terrain: true, climate: false, realms: false, key: 'lk', ...o });

/** Locks a block of land, the way the tool does: 1 + the biome shown. */
const lockBlock = (w: World, x0: number, y0: number, x1: number, y1: number): number[] => {
  const cells: number[] = [];
  w.locks ??= new Uint8Array(W * H);
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const c = y * W + x;
      if (w.heights[c] < 0) continue;
      w.locks[c] = w.biome[c] > B.LAKE ? w.biome[c] + 2 : 1;
      cells.push(c);
    }
  return cells;
};
const landBlock = (() => {
  // The block of the most land, found once.
  let best = { x: 0, y: 0, n: 0 };
  for (let y = 0; y + 30 < H; y += 10)
    for (let x = 0; x + 30 < W; x += 10) {
      let n = 0;
      for (let j = y; j < y + 30; j++) for (let i = x; i < x + 30; i++) if (base.heights[j * W + i] >= 0) n++;
      if (n > best.n) best = { x, y, n };
    }
  return best;
})();
const locked = () => {
  const w = structuredClone(base);
  const cells = lockBlock(w, landBlock.x, landBlock.y, landBlock.x + 30, landBlock.y + 30);
  return { w, cells };
};

describe('Lock area', () => {
  it('locked ground keeps exactly its heights through a re-roll, even at the extreme sliders', () => {
    const { w, cells } = locked();
    expect(cells.length).toBeGreaterThan(300);
    for (const tuning of [undefined, { mountains: 1, ruggedness: 1 }, { mountains: -1, direction: 'ns' as const }]) {
      const next = rerollWorld(w, opts({ tuning }));
      for (const c of cells) expect(next.heights[c]).toBe(base.heights[c]);
      // ...while ground outside it really moved.
      let moved = 0;
      for (let c = 0; c < next.heights.length; c++) if (!w.locks![c] && base.heights[c] >= 0 && next.heights[c] !== base.heights[c]) moved++;
      expect(moved).toBeGreaterThan(1000);
      // The coast is still exact.
      for (let c = 0; c < next.heights.length; c++) expect(next.heights[c] < 0).toBe(base.heights[c] < 0);
    }
  });

  it('locked ground blends into its surroundings instead of leaving a cliff', () => {
    const { w, cells } = locked();
    const next = rerollWorld(w, opts());
    const set = new Set(cells);
    const free = rerollWorld(base, opts());
    // A free cell next to the lock is pulled towards its old height (the same softening hand-shaped ground gets).
    let pulled = 0;
    let n = 0;
    for (const c of cells) {
      for (const d of [1, -1, W, -W]) {
        const o = c + d;
        if (set.has(o) || base.heights[o] < 0) continue;
        n++;
        if (Math.abs(next.heights[o] - base.heights[o]) < 0.5 * Math.abs(free.heights[o] - base.heights[o]) + 1e-6) pulled++;
      }
    }
    expect(n).toBeGreaterThan(20);
    expect(pulled / n).toBeGreaterThan(0.5);
  });

  it('locking every mountain leaves none of their heights to be dealt out again to the free ground', () => {
    const w = structuredClone(base);
    w.locks = new Uint8Array(W * H);
    for (let c = 0; c < w.heights.length; c++) if (w.heights[c] > 0.5) w.locks[c] = 1;
    const high = w.locks.reduce((a, v) => a + v, 0);
    expect(high).toBeGreaterThan(50);
    const next = rerollWorld(w, opts());
    // Free land well away from the locked peaks never reaches their heights.
    let dup = 0;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const c = y * W + x;
        if (w.locks[c] || base.heights[c] < 0) continue;
        let near = false;
        for (let dy = -6; dy <= 6 && !near; dy++) for (let dx = -6; dx <= 6; dx++) if (w.locks[Math.min(H - 1, Math.max(0, y + dy)) * W + Math.min(W - 1, Math.max(0, x + dx))]) { near = true; break; }
        if (!near && next.heights[c] > 0.5001) dup++;
      }
    expect(dup).toBe(0);
  });

  it('locked ground keeps its biomes when the climate is re-rolled and the world turned hot and dry', () => {
    const { w, cells } = locked();
    const before = cells.map((c) => w.biome[c]);
    const next = rerollWorld(w, opts({ climate: true, tuning: { temperature: 1, moisture: -1 } }));
    cells.forEach((c, i) => {
      // Cells that stayed land keep the biome they were locked with.
      if (next.hydro.water[c] === 0) expect(next.biome[c]).toBe(before[i]);
    });
    // The free land around really changed.
    let changed = 0;
    for (let c = 0; c < next.biome.length; c++) if (!w.locks![c] && next.biome[c] !== base.biome[c]) changed++;
    expect(changed).toBeGreaterThan(1000);
  });

  it('locks win over "Keep what I painted" off: painted biomes elsewhere go, the locked ground stays', () => {
    const { w, cells } = locked();
    const outside = base.heights.findIndex((h, c) => h > 0.02 && !w.locks![c]);
    w.biomeOverride[outside] = B.DESERT;
    w.biomeOverride[cells[0]] = B.DESERT; // painted inside the lock: the lock already holds what was shown
    const next = rerollWorld(w, opts({ keep: false }));
    expect(next.biomeOverride[outside]).toBe(NO_OVERRIDE);
    for (const c of cells) expect(next.heights[c]).toBe(base.heights[c]);
    expect(next.locks).toBe(w.locks);
    expect(next.biome[cells[1]]).toBe(base.biome[cells[1]]);
  });

  it('rederiving keeps the locks and the frozen biomes', () => {
    const { w, cells } = locked();
    const again = rederiveWorld(w);
    expect(again.locks).toBe(w.locks);
    for (const c of cells.slice(0, 50)) expect(again.biome[c]).toBe(base.biome[c]);
  });

  it('locks are one undo step, redo brings them back, and an unlocked map has none', () => {
    const doc = new MapDoc(structuredClone(base));
    expect(doc.world.locks).toBeUndefined();
    doc.begin();
    const cells = lockBlock(doc.world, landBlock.x, landBlock.y, landBlock.x + 20, landBlock.y + 20);
    expect(doc.commit('Lock area', { kind: 'meta' })).toBe(true);
    expect(doc.world.locks!.filter((v) => v).length).toBe(cells.length);
    doc.undo();
    expect(doc.world.locks).toBeUndefined();
    doc.redo();
    expect(doc.world.locks!.filter((v) => v).length).toBe(cells.length);
    // Unlocking part of it is a step of its own.
    doc.begin();
    for (const c of cells.slice(0, 10)) doc.world.locks![c] = 0;
    doc.commit('Unlock area', { kind: 'meta' });
    expect(doc.world.locks!.filter((v) => v).length).toBe(cells.length - 10);
    doc.undo();
    expect(doc.world.locks!.filter((v) => v).length).toBe(cells.length);
  });

  it('undoing a re-roll leaves the locks as they were, and a re-roll is still one step', () => {
    const doc = new MapDoc(structuredClone(base));
    doc.begin();
    const cells = lockBlock(doc.world, landBlock.x, landBlock.y, landBlock.x + 20, landBlock.y + 20);
    doc.commit('Lock area', { kind: 'meta' });
    doc.replace(rerollWorld(doc.world, opts()), 'Re-roll terrain', { edited: true, sculpt: false });
    expect(doc.world.locks!.filter((v) => v).length).toBe(cells.length);
    doc.undo();
    for (const c of cells) expect(doc.world.heights[c]).toBe(base.heights[c]);
    expect(doc.world.locks!.filter((v) => v).length).toBe(cells.length);
  });

  it('survives saving: frozen biomes included, junk values and wrong sizes ignored', async () => {
    const { w, cells } = locked();
    const file = JSON.parse(JSON.stringify(await serializeProject(w)));
    const back = (await deserializeProject(file)).world;
    expect(Array.from(back.locks!)).toEqual(Array.from(w.locks!));
    expect(back.biome[cells[0]]).toBe(base.biome[cells[0]]);
    expect('locks' in (await serializeProject(base))).toBe(false);
    file.locks = 'not a mask';
    expect((await deserializeProject(file)).world.locks).toBeUndefined();
  });
});

describe('Lock area brush', () => {
  const at = (() => {
    const c = base.heights.findIndex((h, i) => h > 0.02 && i % W > 20 && i % W < W - 20 && Math.floor(i / W) > 20 && Math.floor(i / W) < H - 20);
    return { x: c % W, y: Math.floor(c / W) };
  })();

  it('locks land in a round dab together with the biome shown, and never the sea', () => {
    const w = structuredClone(base);
    const cells = paintLocks(w, at.x, at.y, 8, true);
    expect(cells.length).toBeGreaterThan(20);
    for (const c of cells) {
      expect(w.heights[c]).toBeGreaterThanOrEqual(0);
      expect(w.locks![c]).toBe(w.biome[c] > B.LAKE ? w.biome[c] + 2 : 1);
      expect(Math.hypot((c % W) + 0.5 - at.x, Math.floor(c / W) + 0.5 - at.y)).toBeLessThanOrEqual(8);
    }
    // A big dab over the coast never takes sea.
    const sea = base.heights.findIndex((h) => h < 0);
    paintLocks(w, sea % W, Math.floor(sea / W), 30, true);
    for (let c = 0; c < w.locks!.length; c++) if (w.heights[c] < 0) expect(w.locks![c]).toBe(0);
  });

  it('keeps the biome from the first lock when painted over again, and Unlock frees the cells', () => {
    const w = structuredClone(base);
    const first = paintLocks(w, at.x, at.y, 6, true);
    const snapshot = Array.from(w.locks!);
    expect(paintLocks(w, at.x, at.y, 6, true)).toEqual([]);
    expect(Array.from(w.locks!)).toEqual(snapshot);
    const freed = paintLocks(w, at.x, at.y, 3, false);
    expect(freed.length).toBeGreaterThan(5);
    expect(freed.length).toBeLessThan(first.length);
    for (const c of freed) expect(w.locks![c]).toBe(0);
    expect(hasLocks(w)).toBe(true);
    paintLocks(w, at.x, at.y, 20, false);
    expect(hasLocks(w)).toBe(false);
  });

  it('painting on a map with no locks leaves it without a mask until something is locked', () => {
    const w = structuredClone(base);
    expect(paintLocks(w, at.x, at.y, 5, false)).toEqual([]);
    expect(w.locks).toBeUndefined();
  });
});
