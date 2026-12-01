import { describe, expect, it } from 'vitest';
import { BrushStroke, digLake, drainLake, type Point } from '../src/edit/terrain-tools';
import { LAKE, LAKE_MIN_DEPTH, LAND, lakeMinArea } from '../src/gen/hydrology';
import type { MapParams } from '../src/gen/params';
import { blankWorld, generateWorld, rederiveWorld, type World } from '../src/gen/world';

const params: MapParams = { seed: 'lakes', width: 300, height: 200, waterRatio: 0.55, continents: 2, riverDensity: 1, kingdoms: 4, settlementDensity: 1 };
const W = params.width;
const H = params.height;

/** Drag a raise/lower stroke along a polyline, dabbing like the UI does. */
function drag(w: World, mode: 'raise' | 'lower', path: Point[], size: number, strength: number): void {
  const s = new BrushStroke(w.heights, W, H, mode, size, strength, w.hydro.water, w.hydro.filled);
  let last: Point | null = null;
  for (const p of path) {
    if (!last) {
      s.dab(p[0], p[1]);
      last = p;
      continue;
    }
    const d = Math.hypot(p[0] - last[0], p[1] - last[1]);
    const n = Math.floor(d / s.spacing);
    for (let i = 1; i <= n; i++) {
      const t = (i * s.spacing) / d;
      s.dab(last[0] + (p[0] - last[0]) * t, last[1] + (p[1] - last[1]) * t);
    }
    if (n > 0) last = [last[0] + ((p[0] - last[0]) * n * s.spacing) / d, last[1] + ((p[1] - last[1]) * n * s.spacing) / d];
  }
}

const lakeCells = (w: World) => w.hydro.water.reduce((a, v) => a + (v === LAKE ? 1 : 0), 0);

describe('raise brush on a blank map', () => {
  it('overlapping raise strokes never leave lakes behind', () => {
    let w = blankWorld(params);
    // Paint a continent like a person would: overlapping zigzag strokes, crossings,
    // repeated passes, at the same strength.
    // Rows overlap (spacing < brush radius), go back and forth, and cross each
    // other; several passes over the same area at the same strength.
    for (let pass = 0; pass < 3; pass++) {
      for (let k = 0; k < 9; k++) {
        const y = 55 + k * 10 + pass * 3;
        const row: Point[] = k % 2 ? [[230, y], [150, y + 5], [70, y - 3]] : [[70, y], [150, y + 6], [230, y - 4]];
        drag(w, 'raise', row, 14, 0.3);
      }
      drag(w, 'raise', [[85, 60], [215, 135]], 12, 0.3);
      drag(w, 'raise', [[215, 60], [85, 135]], 12, 0.3);
      drag(w, 'raise', [[150, 50], [150, 140]], 16, 0.3);
      w = rederiveWorld(w);
    }
    expect(w.hydro.water.reduce((a, v) => a + (v === LAND ? 1 : 0), 0)).toBeGreaterThan(8000);
    expect(w.hydro.lakes.length).toBe(0);
    expect(lakeCells(w)).toBe(0);
  });

  it('dabbing the same spot within one stroke does not pile up into a bump', () => {
    const w = blankWorld(params);
    const once = w.heights.slice();
    new BrushStroke(once, W, H, 'raise', 10, 0.5).dab(150, 100);
    const many = w.heights.slice();
    const s = new BrushStroke(many, W, H, 'raise', 10, 0.5);
    for (let i = 0; i < 30; i++) s.dab(150, 100);
    expect(Array.from(many)).toEqual(Array.from(once));
    // A second stroke still adds.
    new BrushStroke(many, W, H, 'raise', 10, 0.5).dab(150, 100);
    expect(many[100 * W + 150]).toBeGreaterThan(once[100 * W + 150]);
  });

  it('a stroke along a line has no dips between dabs', () => {
    const w = blankWorld(params);
    w.heights.fill(0.1);
    drag(w, 'raise', [[50, 100], [250, 100]], 8, 0.5);
    // Along the centre line the height is constant (max of overlapping soft dabs).
    const row = Array.from({ length: 150 }, (_, i) => w.heights[100 * W + 75 + i]);
    expect(Math.max(...row) - Math.min(...row)).toBeLessThan(0.002);
  });
});

describe('lake criteria and drainage', () => {
  /** Land sloping gently to a sea on the left, with a basin dug at (200,100). */
  const slope = (pitDepth: number, pitRadius: number): World => {
    const w = blankWorld(params);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const c = y * W + x;
        let h = x < 20 ? -0.2 : 0.02 + (x - 20) * 0.0008;
        const d = Math.hypot(x - 200, y - 100) / pitRadius;
        if (d < 1) h -= pitDepth * (1 - d * d);
        w.heights[c] = h;
      }
    return rederiveWorld(w);
  };

  it('drains a shallow depression through a shallow outlet instead of making a lake', () => {
    const w = slope(LAKE_MIN_DEPTH * 0.5, 12);
    expect(w.hydro.lakes.length).toBe(0);
    // Water from the basin reaches the sea: follow the drainage from the pit.
    let c = 100 * W + 200;
    for (let i = 0; i < 2000 && w.hydro.downstream[c] >= 0; i++) c = w.hydro.downstream[c];
    expect(c % W).toBeLessThan(25);
  });

  it('drains a small basin even if it is deep', () => {
    const w = slope(0.1, 1.2); // 5 cells
    expect(lakeMinArea(W * H)).toBeGreaterThan(5);
    expect(w.hydro.lakes.length).toBe(0);
  });

  it('keeps a deep, wide basin as a lake', () => {
    const w = slope(0.12, 12);
    expect(w.hydro.lakes.length).toBe(1);
    expect(w.hydro.water[100 * W + 200]).toBe(LAKE);
  });

  it('with Auto lakes off only hand-made lakes hold water', () => {
    const w = slope(0.12, 12);
    w.params = { ...w.params, autoLakes: false };
    let off = rederiveWorld(w);
    expect(off.hydro.lakes.length).toBe(0);
    off.lakeSeeds = [100 * W + 200];
    off = rederiveWorld(off);
    expect(off.hydro.lakes.length).toBe(1);
  });

  it('a generated world still has natural lakes, and none when Auto lakes is off', () => {
    let some = 0;
    for (const seed of ['lakes-a', 'lakes-b', 'lakes-c']) {
      const w = generateWorld({ ...params, seed });
      some += w.hydro.lakes.length;
      for (const l of w.hydro.lakes) expect(l.size).toBeGreaterThanOrEqual(lakeMinArea(W * H));
      expect(generateWorld({ ...params, seed, autoLakes: false }).hydro.lakes.length).toBe(0);
    }
    expect(some).toBeGreaterThan(0);
  });
});

describe('lake tool', () => {
  it('drains a lake with a click and digs one on land', () => {
    const base = blankWorld(params);
    for (let c = 0; c < base.heights.length; c++) base.heights[c] = (c % W) < 20 ? -0.2 : 0.05 + ((c % W) - 20) * 0.0006;
    let w = rederiveWorld(base);
    expect(w.hydro.lakes.length).toBe(0);
    // Dig: a click, even with Auto lakes off.
    w.params = { ...w.params, autoLakes: false };
    const dug = digLake(w.heights, W, H, w.hydro.water, [[150, 100]], 6);
    expect(dug).not.toBeNull();
    w.lakeSeeds = [dug!.seed];
    w = rederiveWorld(w);
    expect(w.hydro.lakes.length).toBe(1);
    expect(w.hydro.water[100 * W + 150]).toBe(LAKE);
    // Drain it with a click on the water.
    const drained = drainLake(w.heights, W, w.hydro.lakeId, w.hydro.filled, 100 * W + 150);
    expect(drained).not.toBeNull();
    const gone = new Set(drained!.cells);
    w.lakeSeeds = w.lakeSeeds.filter((c) => !gone.has(c));
    w.params = { ...w.params, autoLakes: true };
    w = rederiveWorld(w);
    expect(w.hydro.lakes.length).toBe(0);
  });

  it('raising land over a lake removes it', () => {
    const w0 = (() => {
      const b = blankWorld(params);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const d = Math.hypot(x - 200, y - 100) / 14;
          b.heights[y * W + x] = (x < 20 ? -0.2 : 0.05 + (x - 20) * 0.0006) - (d < 1 ? 0.12 * (1 - d * d) : 0);
        }
      return rederiveWorld(b);
    })();
    expect(w0.hydro.lakes.length).toBe(1);
    const w = w0;
    // Paint across the whole lake at a modest strength.
    for (let y = 84; y <= 116; y += 6) drag(w, 'raise', [[184, y], [216, y]], 8, 0.25);
    const after = rederiveWorld(w);
    expect(after.hydro.lakes.length).toBe(0);
  });
});
