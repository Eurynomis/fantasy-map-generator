import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { blankWorld, generateWorld } from '../src/gen/world';
import { applySketch, type Sketch } from '../src/gen/sketch';

const W = 288;
const H = 192;
const params = { ...DEFAULT_PARAMS, seed: 'sketch-test', width: W, height: H };
type P = [number, number];

const circle = (cx: number, cy: number, r: number, n = 64): P[] => Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * Math.PI * 2) * r, cy + Math.sin((i / n) * Math.PI * 2) * r]);
const triangle: P[] = [
  [60, 160],
  [144, 28],
  [228, 160],
];
/** A thick C opening to the right. */
const cShape = (() => {
  const pts: P[] = [];
  const a0 = (40 * Math.PI) / 180;
  const a1 = (320 * Math.PI) / 180;
  for (let i = 0; i <= 40; i++) {
    const a = a0 + ((a1 - a0) * i) / 40;
    pts.push([144 + Math.cos(a) * 75, 96 + Math.sin(a) * 75]);
  }
  for (let i = 40; i >= 0; i--) {
    const a = a0 + ((a1 - a0) * i) / 40;
    pts.push([144 + Math.cos(a) * 38, 96 + Math.sin(a) * 38]);
  }
  return pts;
})();

const sketch = (points: P[], extra: Partial<Sketch> = {}): Sketch => ({ points, mode: 'add', roughness: 0.5, spines: [], ...extra });

const inside = (poly: P[], x: number, y: number) => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
const distToPoly = (poly: P[], x: number, y: number) => {
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j];
    const [bx, by] = poly[i];
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    d = Math.min(d, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return d;
};

/** Distance (cells, 4-connected steps) from each land cell to the nearest sea cell. */
function shoreDistance(h: Float32Array): Int32Array {
  const d = new Int32Array(W * H).fill(-1);
  const q: number[] = [];
  for (let c = 0; c < W * H; c++) if (h[c] < 0) (d[c] = 0), q.push(c);
  for (let i = 0; i < q.length; i++) {
    const c = q[i];
    const x = c % W;
    for (const n of [x > 0 ? c - 1 : -1, x < W - 1 ? c + 1 : -1, c - W, c + W]) if (n >= 0 && n < W * H && d[n] < 0) (d[n] = d[c] + 1), q.push(n);
  }
  return d;
}
/** Land/sea boundary length (edges between 4-neighbours). */
const shoreLength = (h: Float32Array) => {
  let n = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = y * W + x;
      if (x < W - 1 && h[c] >= 0 !== h[c + 1] >= 0) n++;
      if (y < H - 1 && h[c] >= 0 !== h[c + W] >= 0) n++;
    }
  return n;
};
const blankHeights = () => blankWorld(params).heights.slice();

describe('sketching land', () => {
  it.each([
    ['triangle', triangle],
    ['circle', circle(144, 96, 70)],
    ['C shape', cShape],
  ] as const)('fills a drawn %s with land, and nothing far outside it', (_name, shape) => {
    const h = blankHeights();
    expect(applySketch(h, W, H, sketch(shape as P[]), 'seed-a')).not.toBeNull();
    let inN = 0;
    let inLand = 0;
    let outN = 0;
    let outLand = 0;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const d = distToPoly(shape as P[], x, y);
        if (inside(shape as P[], x, y) && d >= 3) {
          inN++;
          if (h[y * W + x] >= 0) inLand++;
        } else if (!inside(shape as P[], x, y) && d >= 6) {
          outN++;
          if (h[y * W + x] >= 0) outLand++;
        }
      }
    expect(inLand / inN).toBeGreaterThanOrEqual(0.85);
    expect(outLand / outN).toBeLessThanOrEqual(0.03);
  });

  it('makes a natural coast with bays and capes, smoother when asked', () => {
    const rough = blankHeights();
    const smooth = blankHeights();
    applySketch(rough, W, H, sketch(circle(144, 96, 70), { roughness: 0.6 }), 'seed-a');
    applySketch(smooth, W, H, sketch(circle(144, 96, 70), { roughness: 0 }), 'seed-a');
    expect(shoreLength(smooth)).toBeGreaterThan(300);
    expect(shoreLength(rough)).toBeGreaterThanOrEqual(shoreLength(smooth) * 1.2);
  });

  it('puts the mountains inland, high on a big shape', () => {
    const h = blankHeights();
    applySketch(h, W, H, sketch(circle(144, 96, 70)), 'seed-a');
    const d = shoreDistance(h);
    let deep = 0;
    let deepN = 0;
    let coast = 0;
    let coastN = 0;
    let max = 0;
    for (let c = 0; c < W * H; c++) {
      if (h[c] < 0) continue;
      max = Math.max(max, h[c]);
      if (d[c] >= 8) (deep += h[c]), deepN++;
      else if (d[c] <= 2) (coast += h[c]), coastN++;
    }
    expect(deep / deepN).toBeGreaterThan(2 * (coast / coastN));
    expect(max).toBeGreaterThan(0.45);
  });

  it('raises the main range along a drawn spine', () => {
    const shape = circle(144, 96, 70);
    const h = blankHeights();
    applySketch(h, W, H, sketch(shape, { spines: [[[100, 110], [190, 80]]] }), 'seed-a');
    let on = 0;
    let onN = 0;
    let off = 0;
    let offN = 0;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (!inside(shape, x, y) || h[y * W + x] < 0) continue;
        const d = distToPoly([[100, 110], [190, 80], [190, 80]], x, y);
        if (d <= 2) (on += h[y * W + x]), onN++;
        else if (d > 12) (off += h[y * W + x]), offN++;
      }
    expect(on / onN).toBeGreaterThan(1.5 * (off / offN));
  });

  it('cuts sea out of existing land', () => {
    const world = generateWorld(params);
    // The middle of the biggest stretch of land.
    let best: P = [0, 0];
    let bestN = -1;
    for (let y = 30; y < H - 30; y += 4)
      for (let x = 30; x < W - 30; x += 4) {
        let n = 0;
        for (let dy = -20; dy <= 20; dy += 2) for (let dx = -20; dx <= 20; dx += 2) if (world.heights[(y + dy) * W + x + dx] >= 0) n++;
        if (n > bestN) (bestN = n), (best = [x, y]);
      }
    const shape = circle(best[0], best[1], 18);
    const h = world.heights.slice();
    applySketch(h, W, H, sketch(shape, { mode: 'cut' }), 'seed-a');
    let n = 0;
    let wet = 0;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (inside(shape, x, y) && distToPoly(shape, x, y) >= 3) {
          n++;
          if (h[y * W + x] < 0) wet++;
        }
    expect(wet / n).toBeGreaterThanOrEqual(0.85);
  });

  it('gives the same land for the same shape and seed', () => {
    const a = blankHeights();
    const b = blankHeights();
    applySketch(a, W, H, sketch(triangle), 'seed-a');
    applySketch(b, W, H, sketch(triangle), 'seed-a');
    expect(Array.from(a)).toEqual(Array.from(b));
    const c = blankHeights();
    applySketch(c, W, H, sketch(triangle), 'seed-b');
    expect(Array.from(c)).not.toEqual(Array.from(a));
  });

  it('copes with shapes off the map, scribbles and dots', () => {
    for (const pts of [circle(5, 5, 40), circle(W + 10, H / 2, 30), [[10, 10], [12, 11], [11, 12]], [[50, 50], [100, 100], [100, 50], [50, 100]], [[30, 30]], []] as P[][]) {
      const h = blankHeights();
      expect(() => applySketch(h, W, H, sketch(pts), 'seed-a')).not.toThrow();
      expect(h.every((v) => Number.isFinite(v) && v >= -1 && v <= 1)).toBe(true);
    }
  });

  it('never lowers land with a second Add over the first', () => {
    const h = blankHeights();
    applySketch(h, W, H, sketch(circle(120, 96, 60)), 'seed-a');
    const before = h.slice();
    expect(before.filter((v) => v >= 0).length).toBeGreaterThan(5000);
    applySketch(h, W, H, sketch(circle(170, 96, 60)), 'seed-b');
    for (let c = 0; c < h.length; c++) if (before[c] >= 0) expect(h[c]).toBeGreaterThanOrEqual(before[c]);
  });
});

describe('sketching on a map', () => {
  it('is one undo step, and redo gives the same map', async () => {
    const { MapDoc } = await import('../src/edit/history');
    const { sketchWorld } = await import('../src/gen/sketch');
    const world = generateWorld(params);
    const doc = new MapDoc(world);
    const before = { heights: world.heights.slice(), towns: JSON.stringify(world.political.settlements) };
    const next = sketchWorld(world, sketch(circle(60, 60, 40)));
    expect(next).not.toBe(world);
    doc.replace(next, 'Sketch continent', { edited: true });
    const after = doc.world.heights.slice();
    expect(Array.from(after)).not.toEqual(Array.from(before.heights));
    expect(doc.undo()).toBe(true);
    expect(Array.from(doc.world.heights)).toEqual(Array.from(before.heights));
    expect(JSON.stringify(doc.world.political.settlements)).toBe(before.towns);
    expect(doc.redo()).toBe(true);
    expect(Array.from(doc.world.heights)).toEqual(Array.from(after));
  });

  it('re-derives rivers, lakes and biomes on the new land', async () => {
    const { sketchWorld } = await import('../src/gen/sketch');
    const world = blankWorld(params);
    const next = sketchWorld(world, sketch(circle(144, 96, 70)));
    let land = 0;
    for (let c = 0; c < next.heights.length; c++) if (next.hydro.water[c] === 0) land++;
    expect(land).toBeGreaterThan(10000);
    expect(next.hydro.rivers.length).toBeGreaterThan(3);
    expect(new Set(Array.from(next.biome)).size).toBeGreaterThan(3);
    // The original world is untouched.
    expect(world.heights.filter((h) => h >= 0).length).toBe(0);
  });
});

describe('towns and realms after a sketch', () => {
  it('keeps every town that still stands on land, names and all', async () => {
    const { sketchWorld } = await import('../src/gen/sketch');
    const world = generateWorld(params);
    const next = sketchWorld(world, sketch(circle(40, 40, 30)));
    const W0 = world.params.width;
    for (const s of world.political.settlements) {
      if (next.hydro.water[s.y * W0 + s.x] !== 0) continue;
      const t = next.political.settlements.find((q) => q.id === s.id);
      expect(t, s.name).toBeDefined();
      expect(t!.name).toBe(s.name);
      expect([t!.x, t!.y, t!.kind]).toEqual([s.x, s.y, s.kind]);
    }
    expect(next.political.kingdoms.slice(0, world.political.kingdoms.length).map((k) => k.name)).toEqual(world.political.kingdoms.map((k) => k.name));
  });

  it('settles new land: a realm with towns on an island drawn on an empty sea', async () => {
    const { sketchWorld } = await import('../src/gen/sketch');
    const next = sketchWorld(blankWorld(params), sketch(circle(144, 96, 60)));
    const s = next.political.settlements;
    expect(s.filter((q) => q.kind === 'capital').length).toBeGreaterThanOrEqual(1);
    expect(s.length).toBeGreaterThanOrEqual(3);
    for (const q of s) expect(next.hydro.water[q.y * W + q.x]).toBe(0);
    expect(new Set(s.map((q) => q.id)).size).toBe(s.length);
    expect(s.every((q) => q.name.length > 1)).toBe(true);
  });

  it('gives a first island on an empty sea realms in proportion to a full map, not all of them', async () => {
    const { sketchWorld } = await import('../src/gen/sketch');
    // About a seventh of the land a whole map would have: one realm, perhaps two, not all five.
    const next = sketchWorld(blankWorld(params), sketch(circle(144, 96, 45)));
    expect(next.political.kingdoms.length).toBeGreaterThanOrEqual(1);
    expect(next.political.kingdoms.length).toBeLessThanOrEqual(2);
  });

  it('adds towns on new land next to old land without crowding the old ones', async () => {
    const { sketchWorld } = await import('../src/gen/sketch');
    const world = generateWorld(params);
    const ids = new Set(world.political.settlements.map((q) => q.id));
    let checked = 0;
    // New land drawn against the coast right beside several port towns.
    for (const port of world.political.settlements.filter((q) => q.port).slice(0, 6)) {
      let dir: P = [0, 0];
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const x = Math.round(port.x + Math.cos(a) * 3);
        const y = Math.round(port.y + Math.sin(a) * 3);
        if (world.hydro.water[y * W + x] === 1) dir = [Math.cos(a), Math.sin(a)];
      }
      const next = sketchWorld(world, sketch(circle(port.x + dir[0] * 17, port.y + dir[1] * 17, 20), { roughness: 0.2 }));
      const added = next.political.settlements.filter((q) => !ids.has(q.id));
      checked += added.length;
      for (const a of added) for (const o of world.political.settlements) expect(Math.hypot(a.x - o.x, a.y - o.y), `${a.name} by ${o.name}`).toBeGreaterThanOrEqual(4);
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('removes towns drowned by a cut, and no realm keeps a drowned capital', async () => {
    const { sketchWorld } = await import('../src/gen/sketch');
    const world = generateWorld(params);
    const cap = world.political.settlements.find((q) => q.kind === 'capital')!;
    const next = sketchWorld(world, sketch(circle(cap.x, cap.y, 14), { mode: 'cut' }));
    expect(next.political.settlements.some((q) => q.id === cap.id)).toBe(false);
    for (const q of next.political.settlements) expect(next.hydro.water[q.y * W + q.x]).toBe(0);
    const live = new Set(next.political.settlements.map((q) => q.id));
    for (const k of next.political.kingdoms) expect(k.capital === -1 || live.has(k.capital), k.name).toBe(true);
  });
});

describe('sketch speed', () => {
  it('builds a map-sized outline on a Huge map in a few seconds at most (was 7 s)', () => {
    const HW = 1024;
    const HH = 683;
    const h = blankWorld({ ...params, width: HW, height: HH }).heights.slice();
    // A wobbly freehand outline over most of the map, 400 points like a real drag.
    const pts = Array.from({ length: 400 }, (_, i) => {
      const a = (i / 400) * Math.PI * 2;
      const r = 280 + 30 * Math.sin(5 * a);
      return [512 + Math.cos(a) * r * 1.4, 340 + Math.sin(a) * r * 0.9] as P;
    });
    const t0 = performance.now();
    applySketch(h, HW, HH, sketch(pts, { spines: [[[300, 340], [700, 300]]] }), 'seed-a');
    // About 1.3 s here (2-3 s on CI); the old per-cell polygon distance took 6.6 s here.
    expect(performance.now() - t0).toBeLessThan(4500);
  }, 20000);
});

describe('tidying up after a sketch', () => {
  it('crowns the biggest town of a realm whose capital drowned, as Delete does', async () => {
    const { sketchWorld } = await import('../src/gen/sketch');
    const world = generateWorld(params);
    const cap = world.political.settlements.find((q) => q.kind === 'capital' && world.political.settlements.some((o) => o.kingdom === q.kingdom && o.kind === 'town' && Math.hypot(o.x - q.x, o.y - q.y) > 25))!;
    const k = world.political.kingdoms.find((kk) => kk.capital === cap.id)!;
    const next = sketchWorld(world, sketch(circle(cap.x, cap.y, 10), { mode: 'cut' }));
    expect(next.political.settlements.some((q) => q.id === cap.id)).toBe(false);
    const k2 = next.political.kingdoms.find((kk) => kk.name === k.name)!;
    expect(k2).toBeDefined();
    const heir = next.political.settlements.find((q) => q.id === k2.capital)!;
    expect(heir).toBeDefined();
    expect(heir.kind).toBe('capital');
    // The biggest town the realm had left.
    const towns = world.political.settlements.filter((o) => o.kingdom === cap.kingdom && o.kind === 'town' && next.political.settlements.some((q) => q.id === o.id));
    expect(heir.id).toBe(towns.sort((a, b) => b.population - a.population)[0].id);
    for (const kk of next.political.kingdoms) expect(kk.capital).toBeGreaterThanOrEqual(0);
  });

  it('dissolves a realm left with no towns at all', async () => {
    const { sketchWorld } = await import('../src/gen/sketch');
    // A small island realm, then the whole island cut away.
    const one = sketchWorld(blankWorld(params), sketch(circle(144, 96, 45)));
    expect(one.political.kingdoms.length).toBeGreaterThan(0);
    const gone = sketchWorld(one, sketch(circle(144, 96, 75), { mode: 'cut', roughness: 0 }));
    expect(gone.political.settlements.length).toBe(0);
    expect(gone.political.kingdoms.length).toBe(0);
  });

  it('reports a sketch that changed nothing (cut over open sea), so no undo step is made', async () => {
    const { sketchChanged, sketchWorld } = await import('../src/gen/sketch');
    const world = blankWorld(params);
    expect(sketchChanged(world, sketchWorld(world, sketch(circle(144, 96, 40), { mode: 'cut' })))).toBe(false);
    expect(sketchChanged(world, sketchWorld(world, sketch(circle(144, 96, 40))))).toBe(true);
  });

  it('gives a small island room for one village, and a speck none', async () => {
    const { sketchWorld } = await import('../src/gen/sketch');
    const isle = sketchWorld(blankWorld(params), sketch(circle(144, 96, 8), { roughness: 0.2 }));
    let land = 0;
    for (let c = 0; c < isle.heights.length; c++) if (isle.hydro.water[c] === 0) land++;
    expect(land).toBeLessThan(300);
    expect(isle.political.settlements.length).toBeGreaterThanOrEqual(1);
    expect(isle.political.settlements.every((q) => q.kind === 'village')).toBe(true);
    const speck = sketchWorld(blankWorld(params), sketch(circle(144, 96, 1.7, 16), { roughness: 0 }));
    expect(speck.hydro.water.every((v) => v !== 0)).toBe(true);
    expect(speck.political.settlements.length).toBe(0);
  });

  it('settles islands of under 30 cells with one village on the island, the same one every time', async () => {
    const { sketchWorld } = await import('../src/gen/sketch');
    for (const r of [1.9, 2.2, 2.6, 3]) {
      const isle = sketchWorld(blankWorld(params), sketch(circle(144, 96, r, 16), { roughness: 0 }));
      let land = 0;
      for (let c = 0; c < isle.heights.length; c++) if (isle.hydro.water[c] === 0) land++;
      expect(land, `r=${r}`).toBeGreaterThanOrEqual(8);
      expect(land, `r=${r}`).toBeLessThan(30);
      const towns = isle.political.settlements;
      expect(towns, `r=${r}`).toHaveLength(1);
      expect(towns[0].kind).toBe('village');
      expect(isle.hydro.water[towns[0].y * 288 + towns[0].x]).toBe(0);
      expect(Math.hypot(towns[0].x - 144, towns[0].y - 96)).toBeLessThan(r + 1);
      const again = sketchWorld(blankWorld(params), sketch(circle(144, 96, r, 16), { roughness: 0 }));
      // The place is the same every time (new places are named afresh, so not the name).
      expect(again.political.settlements.map((t) => [t.x, t.y, t.kind, t.port])).toEqual(towns.map((t) => [t.x, t.y, t.kind, t.port]));
    }
  });

  it('puts no second village on a tiny island beside one that already has one (no room)', async () => {
    const { sketchWorld } = await import('../src/gen/sketch');
    const one = sketchWorld(blankWorld(params), sketch(circle(144, 96, 2.6, 16), { roughness: 0 }));
    expect(one.political.settlements).toHaveLength(1);
    const two = sketchWorld(one, sketch(circle(150, 96, 2.6, 16), { roughness: 0 }));
    expect(two.political.settlements).toHaveLength(1);
  });

  it('puts no village on a one-cell spit of land', async () => {
    const { sketchWorld } = await import('../src/gen/sketch');
    const spit = sketchWorld(blankWorld(params), sketch([[130, 96.0], [150, 96.0], [150, 96.9], [130, 96.9]], { roughness: 0 }));
    let land = 0;
    for (let c = 0; c < spit.heights.length; c++) if (spit.hydro.water[c] === 0) land++;
    expect(land).toBeGreaterThanOrEqual(8);
    expect(land).toBeLessThan(30);
    expect(spit.political.settlements).toHaveLength(0);
  });
});

describe('small bumps on an existing coast', () => {
  it('get no village under 30 new cells, but an islet of the same size does', async () => {
    const { sketchWorld } = await import('../src/gen/sketch');
    const base = sketchWorld(blankWorld(params), sketch(circle(144, 96, 45)));
    const count = (w: typeof base) => w.political.settlements.length;
    // A small bump on the west coast: new land joined to the old.
    const R = 45;
    const bump = sketchWorld(base, sketch(circle(144 - R + 1, 96, 3.4, 16), { roughness: 0 }));
    let fresh = 0;
    for (let c = 0; c < bump.heights.length; c++) if (bump.hydro.water[c] === 0 && base.hydro.water[c] !== 0) fresh++;
    expect(fresh).toBeGreaterThanOrEqual(8);
    expect(fresh).toBeLessThan(30);
    expect(count(bump)).toBe(count(base));
    // The same size out at sea is an islet: a village.
    const isle = sketchWorld(base, sketch(circle(144 + R + 20, 96, 3.4, 16), { roughness: 0 }));
    expect(count(isle)).toBe(count(base) + 1);
  });
});
