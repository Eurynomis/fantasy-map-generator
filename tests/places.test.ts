import { describe, expect, it } from 'vitest';
import { MapDoc } from '../src/edit/history';
import { buildFeatures, featureLabel, renameFeature, WATER_KINDS } from '../src/gen/features';
import { LAND, OCEAN } from '../src/gen/hydrology';
import type { MapParams } from '../src/gen/params';
import { buildRoads } from '../src/gen/roads';
import { generateWorld } from '../src/gen/world';
import { parseProject, serializeProject } from '../src/io/project';
import { GLYPH_IDS, GLYPHS } from '../src/render/glyphs';

const params: MapParams = {
  seed: 'places-test',
  width: 288,
  height: 192,
  waterRatio: 0.5,
  continents: 2,
  riverDensity: 1.2,
  kingdoms: 4,
  settlementDensity: 1,
};
const world = generateWorld(params);
const W = params.width;
const cell = (x: number, y: number) => Math.round(y) * W + Math.round(x);

describe('roads', () => {
  const roads = buildRoads(world);
  const pts = roads.lines.flatMap((l) => Array.from({ length: l.pts.length / 2 }, (_, i) => [l.pts[i * 2], l.pts[i * 2 + 1], l.kind === 'major' ? 1 : 0]));

  it('lays major and minor roads', () => {
    expect(roads.lines.some((l) => l.kind === 'major')).toBe(true);
    expect(roads.lines.some((l) => l.kind === 'minor')).toBe(true);
  });

  it('keeps off the sea', () => {
    const wet = pts.filter(([x, y]) => world.hydro.water[cell(x, y)] === OCEAN).length;
    expect(wet / pts.length).toBeLessThan(0.01);
  });

  it('goes around high mountains rather than over them', () => {
    let land = 0;
    let high = 0;
    for (let c = 0; c < world.heights.length; c++) {
      if (world.hydro.water[c] !== LAND) continue;
      land++;
      if (world.heights[c] > 0.45) high++;
    }
    const onHigh = pts.filter(([x, y]) => world.heights[cell(x, y)] > 0.45).length;
    // Far less of the road network is on high ground than of the land itself.
    expect(onHigh / pts.length).toBeLessThan((high / land) * 0.35 + 0.005);
  });

  it('reaches every capital and town', () => {
    for (const s of world.political.settlements) {
      if (s.kind === 'village') continue;
      const near = pts.some(([x, y]) => Math.hypot(x - s.x, y - s.y) < 2.5);
      // A town alone on its island has nobody to link to.
      const alone = !world.political.settlements.some((t) => t !== s && t.kind !== 'village' && Math.hypot(t.x - s.x, t.y - s.y) < 400 && sameLand(s, t));
      if (!alone) expect(near, s.name).toBe(true);
    }
  });

  it('crosses rivers on bridges', () => {
    expect(roads.bridges.length).toBeGreaterThan(0);
    for (const b of roads.bridges) {
      let river = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (world.hydro.riverId[cell(b.x + dx, b.y + dy)] >= 0) river = true;
      expect(river).toBe(true);
    }
  });

  it('is deterministic', () => {
    const again = buildRoads(world);
    expect(again.lines.length).toBe(roads.lines.length);
    expect(Array.from(again.lines[0].pts)).toEqual(Array.from(roads.lines[0].pts));
  });
});

/** Are two settlements on the same landmass? (flood fill over land) */
function sameLand(a: { x: number; y: number }, b: { x: number; y: number }): boolean {
  const seen = new Uint8Array(world.heights.length);
  const goal = cell(b.x, b.y);
  const stack = [cell(a.x, a.y)];
  seen[stack[0]] = 1;
  while (stack.length) {
    const c = stack.pop()!;
    if (c === goal) return true;
    const x = c % W;
    const y = (c - x) / W;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= params.height) continue;
      const d = ny * W + nx;
      if (!seen[d] && world.hydro.water[d] !== OCEAN) {
        seen[d] = 1;
        stack.push(d);
      }
    }
  }
  return false;
}

describe('named regions', () => {
  const data = buildFeatures(world);

  it('finds seas and land regions, each with a name', () => {
    const kinds = new Set(data.features.map((f) => f.kind));
    expect([...kinds].some((k) => WATER_KINDS.has(k) && k !== 'lake')).toBe(true);
    expect(kinds.has('range') || kinds.has('forest') || kinds.has('desert')).toBe(true);
    for (const f of data.features) {
      expect(f.name.length).toBeGreaterThan(2);
      expect(f.spine.length).toBeGreaterThanOrEqual(4);
      const grid = WATER_KINDS.has(f.kind) ? data.water : data.land;
      expect(grid[f.ay * W + f.ax], f.name).toBe(f.id);
    }
    expect(new Set(data.features.map((f) => f.name)).size).toBe(data.features.length);
  });

  it('names the same map the same way every time', () => {
    expect(buildFeatures(world).features.map((f) => f.name)).toEqual(data.features.map((f) => f.name));
  });

  it('keeps a name the user gave, and can go back to the generated one', () => {
    const w = { ...world };
    const f = data.features[0];
    renameFeature(w, data, f, 'The Teeth of Morning');
    expect(featureLabel(w, data, f)).toBe('The Teeth of Morning');
    expect(featureLabel(w, data, data.features[1])).toBe(data.features[1].name);
    renameFeature(w, data, f, 'Second Thoughts');
    expect(w.featureNames).toHaveLength(1);
    renameFeature(w, data, f, null);
    expect(featureLabel(w, data, f)).toBe(f.name);
  });

  it('puts ships and serpents in open sea only', () => {
    expect(data.decor.length).toBeGreaterThan(0);
    for (const d of data.decor) {
      for (let dy = -3; dy <= 3; dy++)
        for (let dx = -3; dx <= 3; dx++) {
          const x = Math.round(d.x) + dx;
          const y = Math.round(d.y) + dy;
          if (x < 0 || y < 0 || x >= W || y >= params.height) continue;
          expect(world.hydro.water[y * W + x]).toBe(OCEAN);
        }
    }
  });

  it('undoes a rename and saves names with the project', async () => {
    const doc = new MapDoc(generateWorld(params));
    const d = buildFeatures(doc.world);
    const f = d.features[0];
    doc.begin();
    renameFeature(doc.world, d, f, 'Mistmarch');
    expect(doc.commit('Rename', { kind: 'meta' })).toBe(true);
    const back = await parseProject(JSON.stringify(await serializeProject(doc.world)));
    expect(featureLabel(back.world, buildFeatures(back.world), f)).toBe('Mistmarch');
    doc.undo();
    expect(featureLabel(doc.world, d, f)).toBe(f.name);
    doc.redo();
    expect(featureLabel(doc.world, d, f)).toBe('Mistmarch');
  });
});

describe('settlement and sea pictures', () => {
  it('has sprites for every rank, ports and sea decorations', () => {
    for (const kind of ['castle', 'walled', 'village', 'anchor', 'ship', 'serpent'] as const) {
      expect(GLYPH_IDS[kind].length, kind).toBeGreaterThan(0);
      for (const id of GLYPH_IDS[kind]) expect(GLYPHS[id].kind).toBe(kind);
    }
  });
});
