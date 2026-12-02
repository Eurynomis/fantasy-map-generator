import { describe, expect, it } from 'vitest';
import { MapDoc } from '../src/edit/history';
import { buildFeatures, featureLabel, renameFeature, WATER_KINDS } from '../src/gen/features';
import { LAND, OCEAN } from '../src/gen/hydrology';
import type { MapParams } from '../src/gen/params';
import { buildRoads, FERRY_MAX } from '../src/gen/roads';
import { buildLandmarks } from '../src/gen/landmarks';
import { B } from '../src/gen/biomes';
import { generateWorld } from '../src/gen/world';
import { parseProject, serializeProject } from '../src/io/project';
import { GLYPH_IDS, GLYPHS } from '../src/render/glyphs';
import { LANDMARK_SCALE } from '../src/render/scale';
import { buildSymbols } from '../src/render/symbols';
import { MOUNTAIN_BASE } from '../src/render/glyphs';
import { realmLines, drawKingdomLabels, pictureBoxes, drawSettlements, labelSpot, pickVariant, portSide, settlementUnit, type Box } from '../src/render/labels';
import { VINTAGE } from '../src/render/style';
import { buildKingdomShapes } from '../src/render/political';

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
    for (const kind of ['castle', 'walled', 'village', 'anchor', 'pier', 'ship', 'serpent'] as const) {
      expect(GLYPH_IDS[kind].length, kind).toBeGreaterThan(0);
      for (const id of GLYPH_IDS[kind]) expect(GLYPHS[id].kind).toBe(kind);
    }
  });
});

describe('settlement pictures on the map', () => {
  it('keeps every picture to one scale: castle > town > mountain > village ≈ ship > windmill, church > tree', () => {
    const cells = (kind: 'capital' | 'town' | 'village') =>
      settlementUnit(kind, 1) * GLYPHS[GLYPH_IDS[kind === 'capital' ? 'castle' : kind === 'town' ? 'walled' : 'village'][0]].w;
    const sym = buildSymbols(world);
    const mountains: number[] = [];
    const l2 = sym.lod(2);
    for (let i = 0; i < l2.n; i++) if (GLYPHS[l2.g[i]].big) mountains.push(l2.s[i] * MOUNTAIN_BASE);
    mountains.sort((a, b) => a - b);
    const mountain = mountains[Math.floor(mountains.length / 2)];
    const feats = buildFeatures(world);
    const ship = feats.decor.find((d) => d.kind === 'ship')!.size;
    const landmark = Math.max(...(['windmill', 'church'] as const).map((k) => GLYPHS[GLYPH_IDS[k][0]].w * LANDMARK_SCALE));
    // Widest tree at the levels of detail where landmarks show (1 and 2).
    const tree = Math.max(...[1, 2].map((li) => {
      const l = sym.lod(li as 1 | 2);
      let m = 0;
      for (let i = 0; i < l.n; i++) if (['conifer', 'broadleaf', 'jungle', 'acacia'].includes(GLYPHS[l.g[i]].kind)) m = Math.max(m, GLYPHS[l.g[i]].w * l.s[i]);
      return m;
    }));
    expect(cells('capital')).toBeGreaterThan(cells('town'));
    expect(cells('town')).toBeGreaterThan(mountain);
    expect(mountain).toBeGreaterThan(cells('village'));
    expect(ship / cells('village')).toBeGreaterThan(0.8);
    expect(ship / cells('village')).toBeLessThan(1.25);
    expect(cells('village')).toBeGreaterThan(landmark);
    expect(landmark).toBeGreaterThan(tree);
  });

  it('grows every picture with the zoom at the same rate as the map', () => {
    for (const kind of ['capital', 'town', 'village'] as const) {
      // Pixels per glyph unit are proportional to pixels per cell: the size in cells never changes.
      const k = settlementUnit(kind, 1);
      for (const pxPerCell of [0.6, 1.8, 6, 11, 25]) expect(settlementUnit(kind, pxPerCell) / pxPerCell).toBeCloseTo(k, 9);
    }
  });

  it('gives neighbouring settlements different pictures', () => {
    const villages = world.political.settlements.filter((s) => s.kind === 'village').slice(0, 30);
    for (let i = 0; i + 10 <= villages.length; i += 10) {
      const seen = new Set(villages.slice(i, i + 10).map((s) => pickVariant(params.seed, s.id, 5)));
      expect(seen.size).toBeGreaterThanOrEqual(3);
    }
    expect(pickVariant(params.seed, 7, 4)).toBe(pickVariant(params.seed, 7, 4));
  });

  it('sets a label beside the picture, never on it or on another label', () => {
    const icon: Box = { x0: 100, y0: 100, x1: 160, y1: 150 };
    const text = { w: 70, h: 14 };
    const free = labelSpot(icon, text, [])!;
    expect(free.x0).toBeGreaterThanOrEqual(icon.x1); // right side first
    const right: Box = { x0: 160, y0: 90, x1: 260, y1: 160 };
    const left = labelSpot(icon, text, [right])!;
    expect(left.x1).toBeLessThanOrEqual(icon.x0);
    const boxed = [right, { x0: 0, y0: 90, x1: 100, y1: 160 }, { x0: 60, y0: 0, x1: 200, y1: 100 }, { x0: 60, y0: 150, x1: 200, y1: 260 }];
    expect(labelSpot(icon, text, boxed)).toBeNull();
    const ov = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
    for (const avoid of [[], [right], boxed.slice(0, 2), boxed.slice(0, 3)]) {
      const spot = labelSpot(icon, text, avoid);
      if (!spot) continue;
      expect(ov(spot, icon)).toBe(false);
      for (const a of avoid) expect(ov(spot, a)).toBe(false);
    }
    // Kept inside the map.
    const edge = labelSpot({ x0: 950, y0: 100, x1: 990, y1: 140 }, text, [], { x0: 0, y0: 0, x1: 1000, y1: 800 })!;
    expect(edge.x1).toBeLessThanOrEqual(1000);
  });

  it('runs a jetty from each port towards the water', () => {
    const ports = world.political.settlements.filter((s) => s.port);
    expect(ports.length).toBeGreaterThan(3);
    for (const s of ports) {
      const a = portSide(world, s);
      expect(a, s.name).not.toBeNull();
      const x = Math.round(s.x + Math.cos(a!) * 2.5);
      const y = Math.round(s.y + Math.sin(a!) * 2.5);
      let wet = false;
      for (let r = 1; r <= 4 && !wet; r++) {
        const c = Math.round(s.y + Math.sin(a!) * r) * W + Math.round(s.x + Math.cos(a!) * r);
        if (world.hydro.water[c] !== LAND) wet = true;
      }
      expect(wet, `${s.name} ${x},${y}`).toBe(true);
    }
  });
});

describe('landmarks', () => {
  const marks = buildLandmarks(world);
  const S = world.political.settlements;
  const dTo = (m: { x: number; y: number }, kinds: string[]) => Math.min(...S.filter((s) => kinds.includes(s.kind)).map((s) => Math.hypot(s.x - m.x, s.y - m.y)));

  it('is the same every time', () => {
    expect(buildLandmarks(world)).toEqual(marks);
  });

  it('has windmills, churches, lone towers and ruins, but not too many', () => {
    for (const k of ['windmill', 'church', 'tower', 'ruin'] as const) expect(marks.some((m) => m.kind === k), k).toBe(true);
    expect(marks.length).toBeLessThanOrEqual(S.length * 0.6);
  });

  it('puts each kind where it belongs', () => {
    for (const m of marks) {
      const c = cell(m.x, m.y);
      expect(world.hydro.water[c]).toBe(LAND);
      expect(world.hydro.riverId[c]).toBeLessThan(0);
      expect(dTo(m, ['capital', 'town', 'village'])).toBeGreaterThan(2.5);
      if (m.kind === 'windmill') {
        expect([B.GRASSLAND, B.STEPPE, B.SAVANNA]).toContain(world.biome[c]);
        expect(world.heights[c]).toBeLessThan(0.2);
      }
      if (m.kind === 'church') expect(dTo(m, ['capital', 'town'])).toBeLessThanOrEqual(6);
      if (m.kind === 'ruin') expect(dTo(m, ['capital', 'town', 'village'])).toBeGreaterThanOrEqual(10);
    }
    // Spread out, never in a heap.
    for (let i = 0; i < marks.length; i++) for (let j = i + 1; j < marks.length; j++) expect(Math.hypot(marks[i].x - marks[j].x, marks[i].y - marks[j].y)).toBeGreaterThanOrEqual(4);
  });

  it('comes with the roads (they follow the settlements), never standing on one', () => {
    const r = buildRoads(world);
    expect(r.landmarks.length).toBeGreaterThan(5);
    for (const m of r.landmarks)
      for (const l of r.lines)
        for (let i = 0; i < l.pts.length; i += 2) expect(Math.hypot(l.pts[i] - m.x, l.pts[i + 1] - m.y)).toBeGreaterThan(0.7);
  });
});

describe('bridges and ferries', () => {
  const isles = generateWorld({ seed: 'places-test', width: 288, height: 192, waterRatio: 0.6, continents: 5, riverDensity: 1.2, kingdoms: 5, settlementDensity: 1 });
  const r = buildRoads(isles);
  const IW = 288;
  const flux = (x: number, y: number) => {
    let f = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const c = (Math.round(y) + dy) * IW + Math.round(x) + dx;
        if (isles.hydro.riverId[c] >= 0 && isles.hydro.water[c] === LAND) f = Math.max(f, isles.hydro.flux[c]);
      }
    return f;
  };

  it('builds stone bridges over big rivers and wooden ones over small', () => {
    const stone = r.bridges.filter((b) => b.stone);
    const wood = r.bridges.filter((b) => !b.stone);
    expect(stone.length).toBeGreaterThan(0);
    expect(wood.length).toBeGreaterThan(0);
    const minStone = Math.min(...stone.map((b) => flux(b.x, b.y)));
    const maxWood = Math.max(...wood.map((b) => flux(b.x, b.y)));
    expect(minStone).toBeGreaterThan(maxWood);
  });

  it('runs ferries across narrow straits between islands with towns', () => {
    expect(r.ferries.length).toBeGreaterThan(0);
    const roadPts = r.lines.flatMap((l) => Array.from({ length: l.pts.length / 2 }, (_, i) => [l.pts[i * 2], l.pts[i * 2 + 1]]));
    const land = (x: number, y: number) => isles.hydro.water[Math.round(y) * IW + Math.round(x)] === LAND;
    for (const f of r.ferries) {
      expect(Math.hypot(f.x1 - f.x0, f.y1 - f.y0)).toBeLessThanOrEqual(FERRY_MAX + 1);
      expect(land(f.x0, f.y0)).toBe(true);
      expect(land(f.x1, f.y1)).toBe(true);
      for (let t = 0.25; t <= 0.75; t += 0.05) expect(land(f.x0 + (f.x1 - f.x0) * t, f.y0 + (f.y1 - f.y0) * t)).toBe(false);
      for (const [x, y] of [[f.x0, f.y0], [f.x1, f.y1]]) expect(roadPts.some(([px, py]) => Math.hypot(px - x, py - y) < 1.5)).toBe(true);
    }
  });

  it('never lands a ferry on an island without a town', () => {
    const big = generateWorld({ ...isles.params, kingdoms: 1, settlementDensity: 0.2 });
    const rr = buildRoads(big);
    const hubs = big.political.settlements.filter((s) => s.kind !== 'village');
    // Every landing is on the same landmass as some capital or town (flood fill over land).
    for (const f of rr.ferries)
      for (const [x, y] of [[f.x0, f.y0], [f.x1, f.y1]]) {
        const seen = new Uint8Array(IW * 192);
        const stack = [y * IW + x];
        let found = false;
        while (stack.length && !found) {
          const c = stack.pop()!;
          if (seen[c]) continue;
          seen[c] = 1;
          if (hubs.some((h) => Math.round(h.y) * IW + Math.round(h.x) === c)) found = true;
          for (const n of [c - 1, c + 1, c - IW, c + IW]) if (n >= 0 && n < seen.length && !seen[n] && big.hydro.water[n] === LAND) stack.push(n);
        }
        expect(found).toBe(true);
      }
  });
});

describe('names and pictures together', () => {
  /** A canvas stand-in: text is 6.5 px per letter, drawing does nothing. */
  const fakeCtx = () =>
    new Proxy({} as Record<string, unknown>, {
      get: (t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 6.5 }) : k in t ? t[k as string] : () => undefined),
      set: (t, k, v) => ((t[k as string] = v), true),
    }) as unknown as CanvasRenderingContext2D;

  it('never sets a name on another place or another name, at any zoom', () => {
    // Stand-ins for the browser's canvas, so the picture layout runs as on the page.
    const g = globalThis as unknown as Record<string, unknown>;
    g.Path2D ??= function () {
      return new Proxy({}, { get: () => () => undefined });
    };
    g.document ??= { createElement: () => ({ width: 1, height: 1, getContext: () => fakeCtx() }) };
    const style = VINTAGE;
    const ov = (a: Box, b: Box) => a.x0 < b.x1 - 0.5 && a.x1 > b.x0 + 0.5 && a.y0 < b.y1 - 0.5 && a.y1 > b.y0 + 0.5;
    for (const zoom of [1, 2.5, 6]) {
      const scale = 1.6 * zoom;
      const view = { scale, ox: 0, oy: 0, width: W * scale, height: params.height * scale, ui: 1, zoomRatio: zoom };
      const placed = drawSettlements(fakeCtx(), world, style, view, { icons: true, labels: true, avoid: [] });
      expect(placed.length).toBeGreaterThan(10);
      for (const a of placed) {
        if (!a.label) continue;
        for (const b of placed) {
          if (b === a) continue;
          // The middle of each picture (r is the picture's half-size).
          expect(ov(a.label, { x0: b.sx - b.r * 0.7, y0: b.sy - b.r * 0.55, x1: b.sx + b.r * 0.7, y1: b.sy + b.r * 0.55 })).toBe(false);
          if (b.label) expect(ov(a.label, b.label)).toBe(false);
        }
      }
    }
  });
});

describe('realm names and town pictures', () => {
  it('sets realm names clear of every castle and town picture', () => {
    const fake = () =>
      new Proxy({} as Record<string, unknown>, {
        get: (t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 0.6 * (parseFloat(String(t.font).match(/(\d+(\.\d+)?)px/)?.[1] ?? '10')) }) : k in t ? t[k as string] : () => undefined),
        set: (t, k, v) => ((t[k as string] = v), true),
      }) as unknown as CanvasRenderingContext2D;
    const g = globalThis as unknown as Record<string, unknown>;
    g.Path2D ??= function () {
      return new Proxy({}, { get: () => () => undefined });
    };
    const shapes = buildKingdomShapes(world);
    const ov = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
    let n = 0;
    // A tiny map on a phone (0.9 px per cell), a desktop overview, and two close views.
    for (const [zoom, scale] of [[1, 0.9], [1, 2], [2.5, 5], [6, 12]]) {
      const view = { scale, ox: 0, oy: 0, width: W * scale, height: params.height * scale, ui: 1, zoomRatio: zoom };
      const bounds = { x0: 0, y0: 0, x1: W * scale, y1: params.height * scale };
      const pics = pictureBoxes(world, view);
      // A title box in the top left corner, as on the map.
      const title = { x0: 0, y0: 0, x1: W * scale * 0.5, y1: params.height * scale * 0.12 };
      const names = drawKingdomLabels(fake(), world, shapes, VINTAGE, { ...view, bounds }, [...pics, title]);
      n += names.length;
      for (const b of names) {
        for (const p of [...pics, title]) expect(ov(b, p)).toBe(false);
        expect(b.y0).toBeGreaterThanOrEqual(bounds.y0);
        expect(b.y1).toBeLessThanOrEqual(bounds.y1);
      }
    }
    expect(n).toBeGreaterThan(3);
  });

  it('never pushes a realm name off the map to find room', () => {
    const fake = () =>
      new Proxy({} as Record<string, unknown>, {
        get: (t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 6 }) : k in t ? t[k as string] : () => undefined),
        set: (t, k, v) => ((t[k as string] = v), true),
      }) as unknown as CanvasRenderingContext2D;
    const scale = 0.9;
    const view = { scale, ox: 0, oy: 0, width: W * scale, height: params.height * scale, ui: 1, zoomRatio: 1 };
    const bounds = { x0: 0, y0: 0, x1: W * scale, y1: params.height * scale };
    (globalThis as unknown as Record<string, unknown>).Path2D ??= function () {
      return new Proxy({}, { get: () => () => undefined });
    };
    // Everything inside the map is taken: the only "free" spots would be outside it.
    const full = { ...bounds };
    const names = drawKingdomLabels(fake(), world, buildKingdomShapes(world), VINTAGE, { ...view, bounds }, [full]);
    for (const b of names) {
      expect(b.y0).toBeGreaterThanOrEqual(0);
      expect(b.y1).toBeLessThanOrEqual(bounds.y1);
    }
  });
});

describe('long realm names', () => {
  // 0.7 em per capital plus letter spacing, like Cinzel.
  const measure = (s: string, px: number) => s.length * px * (0.7 + 0.18);

  it('stay on one line when they fit', () => {
    const r = realmLines('REALM OF NOSIAR', measure, 600, 30, 10);
    expect(r.lines).toEqual(['REALM OF NOSIAR']);
  });

  it('break at the word nearest the middle when too wide for the realm', () => {
    const r = realmLines('MOUNTAIN KINGDOM OF DRABIUM', measure, 200, 30, 10);
    expect(r.lines).toEqual(['MOUNTAIN KINGDOM', 'OF DRABIUM']);
    for (const l of r.lines) expect(measure(l, r.px)).toBeLessThanOrEqual(200 + 1e-6);
    expect(r.px).toBeGreaterThanOrEqual(8);
  });

  it('go on two lines when that makes a small one-line name clearly bigger', () => {
    // One line would be 12 px (fits, but small); two lines reach about 21 px.
    const budget = measure('MOUNTAIN KINGDOM OF DRABIUM', 12);
    const r = realmLines('MOUNTAIN KINGDOM OF DRABIUM', measure, budget, 30, 10);
    expect(r.lines).toHaveLength(2);
    expect(r.px).toBeGreaterThan(18);
  });

  it('shrink a little more rather than spill out of the realm', () => {
    const r = realmLines('MOUNTAIN KINGDOM OF DRABIUM', measure, 110, 30, 10);
    for (const l of r.lines) expect(measure(l, r.px)).toBeLessThanOrEqual(110 + 1e-6);
    expect(r.px).toBeGreaterThanOrEqual(7);
  });
});
