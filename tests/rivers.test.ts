import { describe, expect, it } from 'vitest';
import { sampleBilinear } from '../src/core/grid';
import { carveRiver } from '../src/edit/terrain-tools';
import { rederiveWorld, generateWorld } from '../src/gen/world';
import type { MapParams } from '../src/gen/params';
import { riverLines } from '../src/render/vectors';
import { shorelineField } from '../src/render/terrain';
import { STYLES } from '../src/render/style';

const base: MapParams = { seed: 'river-sea', width: 240, height: 160, waterRatio: 0.55, continents: 3, riverDensity: 2, kingdoms: 4, settlementDensity: 1 };

/** Count sampled points (incl. between vertices) that lie in the sea or a lake. */
function wetSamples(world: ReturnType<typeof generateWorld>, style: (typeof STYLES)[number], trim: boolean) {
  const { width: W, height: H } = world.params;
  const field = shorelineField(world);
  let wet = 0, total = 0, worst = 0;
  for (const line of riverLines(world, style.river, field, trim)) {
    for (let i = 0; i < line.pts.length - 1; i++) {
      const [x0, y0] = line.pts[i], [x1, y1] = line.pts[i + 1];
      for (let k = 0; k <= 4; k++) {
        const t = k / 4;
        const v = sampleBilinear(field, W, H, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
        total++;
        if (v < -1e-4) { wet++; worst = Math.min(worst, v); }
      }
    }
  }
  return { wet, total, worst };
}

describe('rivers stop at the shoreline', () => {
  for (const seed of ['river-sea', 'alpha', 'zeta-9', 'Saedor']) {
    for (const style of STYLES) {
      it(`${seed} / ${style.id}: no river point in water`, () => {
        const world = generateWorld({ ...base, seed });
        const r = wetSamples(world, style, true);
        expect(r.total).toBeGreaterThan(100);
        expect(r.wet).toBe(0);
      });
    }
  }

  it('untrimmed lines do reach the sea (documents the original bug)', () => {
    const world = generateWorld(base);
    expect(wetSamples(world, STYLES[0], false).wet).toBeGreaterThan(0);
  });

  it('rivers still reach the coast (mouth within a cell of the shoreline)', () => {
    const world = generateWorld(base);
    const field = shorelineField(world);
    const { width: W, height: H } = world.params;
    let mouths = 0, near = 0;
    for (const line of riverLines(world, STYLES[0].river, field)) {
      if (!line.flare) continue;
      mouths++;
      const p = line.pts[line.pts.length - 1];
      const v = sampleBilinear(field, W, H, p[0], p[1]);
      if (v >= -1e-4 && v < 0.06) near++;
    }
    expect(mouths).toBeGreaterThan(3);
    expect(near / mouths).toBeGreaterThan(0.9);
  });

  it('a hand-drawn river that runs on into the sea ends at the coast', () => {
    const world = generateWorld({ ...base, riverDensity: 0.3 });
    const { width: W, height: H } = world.params;
    // Find a land cell and aim a long stroke straight towards the nearest ocean.
    let start = -1;
    for (let c = 0; c < world.heights.length && start < 0; c++) if (world.heights[c] > 0.15 && world.hydro.water[c] === 0) start = c;
    const sx = start % W, sy = Math.floor(start / W);
    const stroke: [number, number][] = [];
    for (let i = 0; i <= 80; i++) stroke.push([Math.min(W - 1, sx + i), sy]);
    const heights = Float32Array.from(world.heights);
    const carved = carveRiver(heights, W, H, world.hydro.water, stroke);
    expect(carved).not.toBeNull();
    const next = rederiveWorld({ ...world, heights, springs: [...world.springs, carved!.spring] });
    for (const style of STYLES) expect(wetSamples(next, style, true).wet).toBe(0);
  });
});
