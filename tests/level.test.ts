import { describe, expect, it } from 'vitest';
import { LAKE, LAND } from '../src/gen/hydrology';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { blankWorld, rederiveWorld } from '../src/gen/world';
import { LevelStroke, levelPull } from '../src/edit/terrain-tools';
import { buildSymbols } from '../src/render/symbols';
import { GLYPHS } from '../src/render/glyphs';

const W = 288;
const H = 192;
const CX = 144;
const CY = 96;

/** An island whose plain falls gently to the coast, with a mountain in the middle. */
function islandWithMountain() {
  const w = blankWorld({ ...DEFAULT_PARAMS, seed: 'level-test', width: W, height: H });
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const d = Math.hypot(x - CX, y - CY);
      if (d > 60) continue;
      let h = 0.14 - (d / 60) * 0.11; // plain: 0.14 in the middle down to 0.03 at the coast
      if (d < 12) h += 0.55 * (1 - d / 12); // the mountain
      w.heights[y * W + x] = h;
    }
  return rederiveWorld(w);
}

function reliefNear(world: ReturnType<typeof rederiveWorld>, r: number) {
  let n = 0;
  for (const level of [0, 1] as const) {
    const l = buildSymbols(world).lod(level);
    for (let i = 0; i < l.n; i++) {
      const k = GLYPHS[l.g[i]].kind;
      if ((k === 'mountain' || k === 'mountainSnow' || k === 'hill') && Math.hypot(l.x[i] - CX, l.y[i] - CY) < r) n++;
    }
  }
  return n;
}

describe('Level tool', () => {
  it('levels a mountain to the plain round it: no lake, no mountain left', () => {
    const before = islandWithMountain();
    expect(reliefNear(before, 10), 'the test island has a mountain to start with').toBeGreaterThan(0);
    // Picked from the plain just outside the mountain.
    const target = before.heights[CY * W + CX + 16];
    const start = before.heights.slice();
    const s = new LevelStroke(before.heights, W, H, 15, 0.5, target, before.hydro.water, before.hydro.filled);
    // A short scrub over the mountain, as in the app.
    for (let dx = -4; dx <= 4; dx += 0.5) s.dab(CX + dx, CY + dx * 0.3);
    const after = rederiveWorld(before);
    for (let y = CY - 16; y <= CY + 16; y++)
      for (let x = CX - 16; x <= CX + 16; x++) {
        const c = y * W + x;
        if (Math.hypot(x - CX, y - CY) > 16) continue;
        expect(after.hydro.water[c], `water at ${x},${y}`).toBe(LAND);
        // Ground above the target came down to it at most, never below.
        if (start[c] >= target) expect(after.heights[c]).toBeGreaterThanOrEqual(target - 1e-6);
      }
    expect(reliefNear(after, 10), 'mountain and hill pictures over the levelled ground').toBe(0);
    let lakes = 0;
    for (let c = 0; c < W * H; c++) if (after.hydro.water[c] === LAKE) lakes++;
    expect(lakes).toBe(0);
  });

  it('levelling inside a ring of hills leaves a way out for the water, not a lake', () => {
    // The case seen in the app: a peak in a range levelled to low ground beside it makes a bowl.
    const w = islandWithMountain();
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const d = Math.hypot(x - CX, y - CY);
        if (d > 18 && d < 26) w.heights[y * W + x] = Math.max(w.heights[y * W + x], 0.38 - Math.abs(d - 22) * 0.04);
      }
    const before = rederiveWorld(w);
    const target = 0.1;
    const s = new LevelStroke(before.heights, W, H, 14, 0.5, target, before.hydro.water, before.hydro.filled);
    for (let dx = -3; dx <= 3; dx += 0.5) s.dab(CX + dx, CY);
    const outlet = s.finish(before.hydro.water, before.hydro.filled);
    expect(outlet, 'an outlet was cut through the ring').not.toBeNull();
    const after = rederiveWorld(before);
    let lakes = 0;
    for (let c = 0; c < W * H; c++) if (after.hydro.water[c] === LAKE) lakes++;
    expect(lakes).toBe(0);
    // The flat itself stays at the target: only the outlet is cut, outside it.
    for (let y = CY - 4; y <= CY + 4; y++) for (let x = CX - 4; x <= CX + 4; x++) expect(after.heights[y * W + x]).toBeCloseTo(target, 5);
    // The ring is kept apart from one narrow cut.
    let ringKept = 0;
    for (let a = 0; a < 72; a++) {
      const x = Math.round(CX + Math.cos((a / 72) * Math.PI * 2) * 22);
      const y = Math.round(CY + Math.sin((a / 72) * Math.PI * 2) * 22);
      if (after.heights[y * W + x] > 0.3) ringKept++;
    }
    expect(ringKept).toBeGreaterThan(64);
  });

  it('with the drainage channel off, a levelled bowl stays and becomes a lake seeded in it', () => {
    const ring = () => {
      const w = islandWithMountain();
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const d = Math.hypot(x - CX, y - CY);
          if (d > 18 && d < 26) w.heights[y * W + x] = Math.max(w.heights[y * W + x], 0.38 - Math.abs(d - 22) * 0.04);
        }
      return rederiveWorld(w);
    };
    const lakeCells = (world: ReturnType<typeof rederiveWorld>) => {
      let n = 0;
      for (let c = 0; c < W * H; c++) if (world.hydro.water[c] === LAKE) n++;
      return n;
    };
    const stroke = (before: ReturnType<typeof rederiveWorld>) => {
      const s = new LevelStroke(before.heights, W, H, 14, 0.5, 0.1, before.hydro.water, before.hydro.filled);
      for (let dx = -3; dx <= 3; dx += 0.5) s.dab(CX + dx, CY);
      return s;
    };
    // Off: nothing is cut, and a seed names a cell of the flat.
    const off = ring();
    const sOff = stroke(off);
    const flat = off.heights.slice();
    expect(sOff.finish(off.hydro.water, off.hydro.filled, false)).toBeNull();
    expect(sOff.basinSeed).not.toBeNull();
    expect(Array.from(off.heights)).toEqual(Array.from(flat));
    expect(Math.hypot((sOff.basinSeed! % W) - CX, Math.floor(sOff.basinSeed! / W) - CY)).toBeLessThan(6);
    const lake = rederiveWorld({ ...off, lakeSeeds: [sOff.basinSeed!] });
    expect(lakeCells(lake)).toBeGreaterThan(20);
    // On (the default): the channel is cut and there is no lake, as before.
    const on = ring();
    const sOn = stroke(on);
    expect(sOn.finish(on.hydro.water, on.hydro.filled)).not.toBeNull();
    expect(sOn.basinSeed).toBeNull();
    expect(lakeCells(rederiveWorld(on))).toBe(0);
  });

  it('cuts nothing when the levelled ground already drains', () => {
    const w = islandWithMountain();
    const target = w.heights[CY * W + CX + 16];
    const s = new LevelStroke(w.heights, W, H, 15, 0.5, target, w.hydro.water, w.hydro.filled);
    s.dab(CX, CY);
    expect(s.finish(w.hydro.water, w.hydro.filled)).toBeNull();
  });

  it('raises low ground up to the target and never past it', () => {
    const heights = new Float32Array(40 * 40).fill(0.05);
    const s = new LevelStroke(heights, 40, 40, 8, 1, 0.2);
    for (let i = 0; i < 5; i++) s.dab(20, 20);
    expect(heights[20 * 40 + 20]).toBeCloseTo(0.2, 6);
    for (const h of heights) expect(h).toBeLessThanOrEqual(0.2 + 1e-6);
    // Repeated dabs of one stroke don't creep further: the edge stays a soft ramp.
    expect(heights[20 * 40 + 27]).toBeLessThan(0.2);
    expect(heights[20 * 40 + 27]).toBeGreaterThan(0.05);
  });

  it('lowers high ground down to the target and never below it', () => {
    const heights = new Float32Array(40 * 40).fill(0.6);
    const s = new LevelStroke(heights, 40, 40, 8, 1, 0.1);
    s.dab(20, 20);
    s.dab(21, 20);
    expect(heights[20 * 40 + 20]).toBeCloseTo(0.1, 6);
    for (const h of heights) expect(h).toBeGreaterThanOrEqual(0.1 - 1e-6);
  });

  it('pulls harder with more strength', () => {
    expect(levelPull(0.5, 0.2)).toBeLessThan(levelPull(0.5, 0.8));
    expect(levelPull(0, 1)).toBe(0);
    expect(levelPull(1, 0.05)).toBe(1);
  });
});
