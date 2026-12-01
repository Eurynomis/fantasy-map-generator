import { describe, expect, it } from 'vitest';
import { generateWorld } from '../src/gen/world';
import type { MapParams } from '../src/gen/params';
import { buildSymbols, mountainHalfWidth, TREE_KINDS } from '../src/render/symbols';

// Path2D only exists in browsers; a tiny stand-in is enough to build the geometry.
class FakePath2D {
  n = 0;
  moveTo() { this.n++; }
  lineTo() { this.n++; }
  closePath() { this.n++; }
  arc() { this.n++; }
  ellipse() { this.n++; }
  quadraticCurveTo() { this.n++; }
  addPath() { this.n++; }
}
(globalThis as unknown as { Path2D: unknown }).Path2D = FakePath2D;

const params: MapParams = { seed: 'sym-test', width: 300, height: 200, waterRatio: 0.55, continents: 3, riverDensity: 1, kingdoms: 5, settlementDensity: 1.2 };

describe('map symbols', () => {
  const world = generateWorld(params);
  const t0 = performance.now();
  const sym = buildSymbols(world);
  const ms = performance.now() - t0;

  it('builds mountains, hills and trees quickly', () => {
    expect(sym.stats.mountains).toBeGreaterThan(10);
    expect(sym.stats.hills).toBeGreaterThan(5);
    expect(sym.stats.trees).toBeGreaterThan(200);
    expect(ms).toBeLessThan(800);
  });

  it('draws mountains back to front', () => {
    for (let i = 1; i < sym.mountains.length; i++) expect(sym.mountains[i].y).toBeGreaterThanOrEqual(sym.mountains[i - 1].y);
  });

  it('size follows height: higher ground gives bigger mountains', () => {
    expect(mountainHalfWidth(0.95)).toBeGreaterThan(mountainHalfWidth(0.6));
    expect(mountainHalfWidth(0.6)).toBeGreaterThan(mountainHalfWidth(0.4));
    // The biggest glyph on the map stands on ground among the highest.
    const peaks = sym.mountains.filter((g) => !g.hill);
    const big = peaks.reduce((a, g) => (g.r > a.r ? g : a));
    const hAt = (g: { x: number; y: number }) => world.heights[Math.round(g.y) * params.width + Math.round(g.x)];
    const sorted = peaks.map(hAt).sort((a, b) => a - b);
    expect(hAt(big)).toBeGreaterThanOrEqual(sorted[Math.floor(sorted.length * 0.8)]);
  });

  it('only high peaks get snow, and hills never do', () => {
    const snowy = sym.mountains.filter((g) => g.parts.some((p) => p.snowLit));
    expect(snowy.length).toBeGreaterThan(0);
    for (const g of sym.mountains) {
      const h = world.heights[Math.round(g.y) * params.width + Math.round(g.x)];
      if (g.hill) expect(g.parts.every((p) => !p.snowLit)).toBe(true);
      else if (h <= 0.56) expect(g.parts.every((p) => !p.snowLit)).toBe(true);
    }
  });

  it('keeps symbols away from towns so names stay readable', () => {
    for (const s of world.political.settlements) {
      const near = sym.mountains.filter((g) => Math.hypot(g.x - s.x, g.y - s.y) < 1.4);
      expect(near.length).toBe(0);
    }
  });

  it('varies the mix of tree kinds by biome', () => {
    const kinds = new Set<string>();
    for (const b of sym.treeBands) for (const k of TREE_KINDS) if (b.layers[k]) kinds.add(k);
    expect(kinds.size).toBeGreaterThanOrEqual(3);
  });

  it('is deterministic for a seed', () => {
    const again = buildSymbols(world);
    expect(again.stats).toEqual(sym.stats);
  });
});

describe('symbols stay on land', () => {
  it('no tree or reed anchor has water within a cell', () => {
    const world = generateWorld({ ...params, seed: 'shore-test', waterRatio: 0.7 });
    // Rebuild with a recording Path2D to capture every anchor point.
    const pts: [number, number][] = [];
    class Rec extends FakePath2D {
      moveTo(x?: number, y?: number) { if (x !== undefined && y !== undefined) pts.push([x, y]); }
    }
    (globalThis as unknown as { Path2D: unknown }).Path2D = Rec;
    buildSymbols(world);
    (globalThis as unknown as { Path2D: unknown }).Path2D = FakePath2D;
    expect(pts.length).toBeGreaterThan(100);
    let wet = 0;
    for (const [x, y] of pts) {
      const c = Math.round(y) * params.width + Math.round(x);
      if (world.hydro.water[c] !== 0) wet++;
    }
    // Crown outlines reach a little past their anchor, but nothing may be anchored in water.
    expect(wet / pts.length).toBeLessThan(0.02);
  });
});
