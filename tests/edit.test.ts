import { describe, expect, it } from 'vitest';
import { B, NO_OVERRIDE } from '../src/gen/biomes';
import { LAND } from '../src/gen/hydrology';
import type { MapParams } from '../src/gen/params';
import { blankWorld, generateWorld, rederiveWorld } from '../src/gen/world';
import { MapDoc } from '../src/edit/history';
import { applyBrush, applyRidge, carveRiver, paintBiome, strokeCells, type Point } from '../src/edit/terrain-tools';
import { addSettlement, deleteSettlement, foundKingdom, setSettlementKind } from '../src/edit/political-edit';

const params: MapParams = {
  seed: 'edit-test',
  width: 200,
  height: 140,
  waterRatio: 0.55,
  continents: 2,
  riverDensity: 1,
  kingdoms: 4,
  settlementDensity: 1,
};
const W = params.width;
const H = params.height;

describe('terrain tools', () => {
  it('raise brush turns blank sea into land', () => {
    const world = blankWorld(params);
    expect(world.heights.every((h) => h < 0)).toBe(true);
    for (let i = 0; i < 40; i++) applyBrush(world.heights, W, H, 100, 70, 12, 1, 'raise');
    const next = rederiveWorld(world);
    expect(next.hydro.water[70 * W + 100]).toBe(LAND);
  });

  it('lower brush sinks land', () => {
    const world = generateWorld(params);
    const c = world.heights.findIndex((h) => h > 0.2);
    const x = c % W, y = Math.floor(c / W);
    for (let i = 0; i < 60; i++) applyBrush(world.heights, W, H, x, y, 6, 1, 'lower');
    expect(world.heights[c]).toBeLessThan(0);
  });

  it('ridge tool raises a mountain line', () => {
    const world = blankWorld(params);
    applyRidge(world.heights, W, H, [[50, 70], [150, 70]], 10, 1);
    expect(world.heights[70 * W + 100]).toBeGreaterThan(0.3);
    expect(world.heights[30 * W + 100]).toBeLessThan(0);
  });

  it('stroke rasterisation is 8-connected without repeats', () => {
    const cells = strokeCells([[10, 10], [30, 25], [12, 40]], W, H);
    expect(new Set(cells).size).toBe(cells.length);
    for (let i = 1; i < cells.length; i++) {
      const dx = Math.abs((cells[i] % W) - (cells[i - 1] % W));
      const dy = Math.abs(Math.floor(cells[i] / W) - Math.floor(cells[i - 1] / W));
      expect(Math.max(dx, dy)).toBe(1);
    }
  });

  it('drawn river carves a downhill channel that hydrology follows — even uphill', () => {
    // Build a raised island with a ridge across the drawn path so the line must cut through it.
    const world = blankWorld(params);
    for (let i = 0; i < 60; i++) applyBrush(world.heights, W, H, 100, 70, 45, 1, 'raise');
    applyRidge(world.heights, W, H, [[100, 35], [100, 105]], 6, 1);
    let w = rederiveWorld(world);
    const stroke: Point[] = [[70, 70], [95, 72], [130, 68], [175, 70]];
    const carved = carveRiver(w.heights, W, H, w.hydro.water, stroke)!;
    expect(carved).not.toBeNull();
    for (let i = 1; i < carved.cells.length; i++) {
      expect(w.heights[carved.cells[i]]).toBeLessThan(w.heights[carved.cells[i - 1]]);
    }
    w.springs.push(carved.spring);
    w = rederiveWorld(w);
    let followed = 0;
    for (let i = 0; i < carved.cells.length - 1; i++) if (w.hydro.downstream[carved.cells[i]] === carved.cells[i + 1]) followed++;
    expect(followed / (carved.cells.length - 1)).toBeGreaterThan(0.9);
    const asRiver = carved.cells.filter((c) => w.hydro.riverId[c] >= 0).length;
    expect(asRiver / carved.cells.length).toBeGreaterThan(0.9);
  });

  it('biome paint overrides the climate and survives rederive', () => {
    const world = generateWorld(params);
    const c = world.hydro.water.findIndex((v, i) => v === LAND && world.biome[i] !== B.DESERT);
    const x = c % W, y = Math.floor(c / W);
    paintBiome(world.biomeOverride, world.biome, world.hydro.water, W, H, x, y, 3, B.DESERT);
    const next = rederiveWorld(world);
    expect(next.biome[c]).toBe(B.DESERT);
    paintBiome(next.biomeOverride, next.biome, next.hydro.water, W, H, x, y, 3, NO_OVERRIDE);
    expect(rederiveWorld(next).biome[c]).not.toBe(B.DESERT);
  });
});

describe('history', () => {
  it('undo and redo restore terrain exactly', () => {
    const doc = new MapDoc(generateWorld(params));
    const original = doc.world.heights.slice();
    doc.begin();
    applyBrush(doc.world.heights, W, H, 100, 70, 10, 1, 'raise');
    doc.commit('Raise', { rederive: true });
    const edited = doc.world.heights.slice();
    expect(edited).not.toEqual(original);
    expect(doc.undo()).toBe(true);
    expect(doc.world.heights).toEqual(original);
    expect(doc.redo()).toBe(true);
    expect(doc.world.heights).toEqual(edited);
    expect(doc.canRedo).toBe(false);
  });

  it('undo restores political edits and whole-world replacement', () => {
    const doc = new MapDoc(generateWorld(params));
    const names = doc.world.political.settlements.map((s) => s.name);
    doc.begin();
    doc.world.political.settlements[0].name = 'Renamed';
    doc.commit('Rename');
    doc.undo();
    expect(doc.world.political.settlements.map((s) => s.name)).toEqual(names);

    doc.replace(blankWorld(params), 'Blank');
    expect(doc.world.political.settlements.length).toBe(0);
    doc.undo();
    expect(doc.world.political.settlements.map((s) => s.name)).toEqual(names);
  });

  it('an edit with no change records nothing', () => {
    const doc = new MapDoc(generateWorld(params));
    doc.begin();
    expect(doc.commit('Nothing')).toBe(false);
    expect(doc.canUndo).toBe(false);
  });
});

describe('political edits', () => {
  it('add, promote, found and delete', () => {
    const world = generateWorld(params);
    const land = world.hydro.water.findIndex((v, i) => v === LAND && world.political.territory[i] >= 0 && !world.political.settlements.some((s) => s.y * W + s.x === i));
    const s = addSettlement(world, land % W, Math.floor(land / W), 'town')!;
    expect(s).not.toBeNull();
    expect(s.name.length).toBeGreaterThan(2);

    const before = world.political.kingdoms.length;
    const k = foundKingdom(world, s.id)!;
    expect(world.political.kingdoms.length).toBe(before + 1);
    expect(world.political.territory[s.y * W + s.x]).toBe(k.id);

    // Deleting a capital hands the crown to another settlement or dissolves the realm.
    const cap = world.political.settlements.find((o) => o.kind === 'capital' && o.id !== s.id)!;
    const kid = cap.kingdom;
    const towns = world.political.settlements.filter((o) => o.kingdom === kid && o.kind !== 'capital').length;
    deleteSettlement(world, cap.id);
    if (towns > 0) expect(world.political.kingdoms.some((kk) => kk.capital !== cap.id && world.political.settlements.find((o) => o.id === kk.capital)?.kind === 'capital')).toBe(true);
    for (const kk of world.political.kingdoms) expect(world.political.settlements.find((o) => o.id === kk.capital)?.kind).toBe('capital');

    setSettlementKind(world, s.id, 'village');
    expect(world.political.kingdoms.some((kk) => kk.capital === s.id)).toBe(false);
  });
});

describe('the sea takes a capital', () => {
  const sink = (world: ReturnType<typeof generateWorld>, x: number, y: number) => {
    for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) world.heights[(y + dy) * W + x + dx] = -0.5;
  };

  it('passes the seat to the realm\'s biggest remaining town, and the map still saves and opens', async () => {
    const { serializeProject, deserializeProject } = await import('../src/io/project');
    const world = generateWorld(params);
    const k = world.political.kingdoms.find((kk) => world.political.settlements.some((s) => s.kingdom === kk.id && s.kind !== 'capital'))!;
    const cap = world.political.settlements.find((s) => s.id === k.capital)!;
    sink(world, cap.x, cap.y);
    const next = rederiveWorld(world);
    expect(next.political.settlements.some((s) => s.id === cap.id)).toBe(false);
    const newCap = next.political.settlements.find((s) => s.id === next.political.kingdoms[k.id].capital);
    expect(newCap).toBeDefined();
    expect(newCap!.kind).toBe('capital');
    expect(next.political.settlements.filter((s) => s.kind === 'capital')).toHaveLength(next.political.kingdoms.filter((kk) => kk.capital >= 0).length);
    const back = await deserializeProject(JSON.parse(JSON.stringify(await serializeProject(next))));
    expect(back.world.political.kingdoms.length).toBe(next.political.kingdoms.length);
  });

  it('a realm with nobody left has no seat (-1), never a missing settlement, and the map still opens', async () => {
    const { serializeProject, deserializeProject } = await import('../src/io/project');
    const world = generateWorld(params);
    const k = world.political.kingdoms[0];
    // Leave the realm with only its capital, then sink that.
    world.political.settlements = world.political.settlements.filter((s) => s.kingdom !== k.id || s.id === k.capital);
    const cap = world.political.settlements.find((s) => s.id === k.capital)!;
    sink(world, cap.x, cap.y);
    const next = rederiveWorld(world);
    expect(next.political.kingdoms[0].capital).toBe(-1);
    const back = await deserializeProject(JSON.parse(JSON.stringify(await serializeProject(next))));
    expect(back.world.political.kingdoms[0].capital).toBe(-1);
  });
});
