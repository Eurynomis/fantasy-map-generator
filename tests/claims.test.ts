import { describe, expect, it } from 'vitest';
import { MapDoc } from '../src/edit/history';
import { deleteSettlement, foundKingdom, hasPaintedBorders, paintClaims, refreshTerritory, resetClaims, setSettlementKind } from '../src/edit/political-edit';
import { applyBrush } from '../src/edit/terrain-tools';
import { LAND } from '../src/gen/hydrology';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { rerollWorld } from '../src/gen/reroll';
import { generateWorld, rederiveWorld, type World } from '../src/gen/world';
import { deserializeProject, serializeProject } from '../src/io/project';

const params = { ...DEFAULT_PARAMS, seed: 'winter-crown-1228', width: 192, height: 128 };
const W = params.width;
const base = generateWorld(params);

/** A realm, a town that belongs to another realm, and a spot of dry land around that town. */
function scene(world: World = structuredClone(base)) {
  const towns = world.political.settlements.filter((s) => s.kind !== 'capital' && s.kingdom >= 0);
  const town = towns[0];
  const from = town.kingdom;
  const to = world.political.kingdoms.find((k) => k.id !== from)!.id;
  return { world, town, from, to };
}
const area = (w: World, k: number) => {
  let n = 0;
  for (let c = 0; c < w.political.territory.length; c++) if (w.political.territory[c] === k && w.hydro.water[c] === LAND) n++;
  return n;
};
const paint = (w: World, x: number, y: number, r: number, owner: number) => {
  const res = paintClaims(w, x, y, r, owner);
  refreshTerritory(w);
  return res;
};

describe('Paint realm', () => {
  it('gives land to the chosen realm, moves the towns on it, and changes the areas', () => {
    const { world, town, from, to } = scene();
    const [a0, b0] = [area(world, from), area(world, to)];
    paint(world, town.x, town.y, 6, to);
    expect(world.political.territory[town.y * W + town.x]).toBe(to);
    expect(world.political.settlements.find((s) => s.id === town.id)!.kingdom).toBe(to);
    expect(area(world, from)).toBeLessThan(a0);
    expect(area(world, to)).toBeGreaterThan(b0);
    expect(hasPaintedBorders(world)).toBe(true);
  });

  it('"No owner" takes land out of every realm, and sea is never painted', () => {
    const { world, town } = scene();
    // A dab that reaches the sea.
    let sea = -1;
    for (let c = 0; c < world.heights.length && sea < 0; c++) if (world.hydro.water[c] !== LAND) sea = c;
    paint(world, town.x, town.y, 5, -1);
    expect(world.political.territory[town.y * W + town.x]).toBe(-1);
    expect(world.political.settlements.find((s) => s.id === town.id)!.kingdom).toBe(-1);
    paintClaims(world, sea % W, Math.floor(sea / W), 3, 1);
    expect(world.claims![sea]).toBe(0);
    expect(world.political.territory[sea]).toBe(-1);
  });

  it('a capital keeps its own ground, and says so', () => {
    const { world, to, from } = scene();
    const cap = world.political.settlements.find((s) => s.id === world.political.kingdoms[from].capital)!;
    const res = paint(world, cap.x, cap.y, 5, to);
    expect(res.skippedCapital).toBe(true);
    expect(world.political.territory[cap.y * W + cap.x]).toBe(from);
    expect(world.political.settlements.find((s) => s.id === cap.id)!.kingdom).toBe(from);
  });

  it('survives terrain edits, a re-derive, a terrain re-roll and moving a capital', () => {
    const { world, town, to, from } = scene();
    paint(world, town.x, town.y, 6, to);
    const at = town.y * W + town.x;
    // Terrain edit elsewhere, then the full re-derive history does.
    const doc = new MapDoc(world);
    doc.begin();
    applyBrush(doc.world.heights, W, params.height, 20, 20, 5, 1, 'raise');
    doc.commit('Raise', { rederive: true });
    expect(doc.world.political.territory[at]).toBe(to);
    expect(rederiveWorld(doc.world).political.territory[at]).toBe(to);
    expect(rerollWorld(doc.world, { terrain: true, climate: true, realms: false, key: 'k' }).political.territory[at]).toBe(to);
    // Moving a capital (another town of the realm takes over) recomputes borders but not the painted ones.
    const heir = doc.world.political.settlements.find((s) => s.kingdom === from && s.kind !== 'capital' && s.id !== town.id);
    if (heir) {
      setSettlementKind(doc.world, heir.id, 'capital');
      expect(doc.world.political.territory[at]).toBe(to);
    }
  });

  it('a realm founded on painted ground keeps its capital\'s cell', () => {
    const { world, town, to } = scene();
    paint(world, town.x, town.y, 4, to);
    const k = foundKingdom(world, town.id)!;
    refreshTerritory(world);
    expect(world.political.territory[town.y * W + town.x]).toBe(k.id);
  });

  it('an empty stretch painted with no town on it is still an undo step', () => {
    const { world, to } = scene();
    // Open land with no settlement near.
    let spot = -1;
    for (let c = 0; c < world.heights.length && spot < 0; c++) {
      const x = c % W;
      const y = Math.floor(c / W);
      if (x < 8 || y < 8 || x > W - 9 || y > params.height - 9 || world.hydro.water[c] !== LAND) continue;
      if (world.political.territory[c] === to) continue;
      if (world.political.settlements.every((s) => Math.hypot(s.x - x, s.y - y) > 8)) spot = c;
    }
    expect(spot).toBeGreaterThan(-1);
    const doc = new MapDoc(world);
    doc.begin();
    paintClaims(doc.world, spot % W, Math.floor(spot / W), 2, to);
    refreshTerritory(doc.world);
    expect(doc.commit('Paint realm', { kind: 'political' })).toBe(true);
    expect(doc.world.political.territory[spot]).toBe(to);
    doc.undo();
    expect(hasPaintedBorders(doc.world)).toBe(false);
    expect(doc.world.political.territory[spot]).not.toBe(to);
  });

  it('new realms (Towns and realms) clear the painted borders', () => {
    const { world, town, to } = scene();
    paint(world, town.x, town.y, 6, to);
    const next = rerollWorld(world, { terrain: false, climate: false, realms: true, key: 'k' });
    expect(hasPaintedBorders(next)).toBe(false);
  });

  it('painted borders follow the realm numbers when a realm disappears', () => {
    const { world } = scene();
    // The realm with the highest number is painted somewhere, then an earlier realm is dissolved.
    const last = world.political.kingdoms.length - 1;
    const victim = 0;
    const cap0 = world.political.kingdoms[victim].capital;
    // A town of another realm, painted over to the last realm.
    const lastTown = world.political.settlements.find((s) => s.kingdom !== last && s.kingdom !== victim && s.kind !== 'capital')!;
    paint(world, lastTown.x, lastTown.y, 4, last);
    expect(world.political.territory[lastTown.y * W + lastTown.x]).toBe(last);
    const lastName = world.political.kingdoms[last].name;
    // Dissolve realm 0: delete its capital when it has no other town.
    world.political.settlements = world.political.settlements.filter((s) => s.kingdom !== victim || s.id === cap0);
    refreshTerritory(world);
    deleteSettlement(world, cap0);
    const now = world.political.kingdoms.findIndex((k) => k.name === lastName);
    expect(now).toBe(last - 1);
    expect(world.political.territory[lastTown.y * W + lastTown.x]).toBe(now);
  });

  it('each stroke and each reset is one undo step that restores the borders exactly', () => {
    const { world, town, to, from } = scene();
    const doc = new MapDoc(world);
    const before = Int16Array.from(doc.world.political.territory);
    doc.begin();
    paintClaims(doc.world, town.x, town.y, 6, to);
    refreshTerritory(doc.world);
    expect(doc.commit('Paint realm', { kind: 'political' })).toBe(true);
    const painted = Int16Array.from(doc.world.political.territory);
    expect(painted).not.toEqual(before);
    doc.begin();
    resetClaims(doc.world);
    expect(doc.commit('Reset borders', { kind: 'political' })).toBe(true);
    expect(hasPaintedBorders(doc.world)).toBe(false);
    expect(Int16Array.from(doc.world.political.territory)).toEqual(before);
    doc.undo();
    expect(Int16Array.from(doc.world.political.territory)).toEqual(painted);
    expect(doc.world.political.settlements.find((s) => s.id === town.id)!.kingdom).toBe(to);
    doc.undo();
    expect(Int16Array.from(doc.world.political.territory)).toEqual(before);
    expect(hasPaintedBorders(doc.world)).toBe(false);
    expect(doc.world.political.settlements.find((s) => s.id === town.id)!.kingdom).toBe(from);
    doc.redo();
    expect(Int16Array.from(doc.world.political.territory)).toEqual(painted);
  });

  it('is saved in the project file, and older files without it open', async () => {
    const { world, town, to } = scene();
    paint(world, town.x, town.y, 6, to);
    paint(world, town.x + 12, town.y, 3, -1);
    const file = JSON.parse(JSON.stringify(await serializeProject(world)));
    const back = (await deserializeProject(file)).world;
    expect(Array.from(back.claims!)).toEqual(Array.from(world.claims!));
    expect(Int16Array.from(back.political.territory)).toEqual(Int16Array.from(world.political.territory));
    delete file.claims;
    expect((await deserializeProject(file)).world.claims).toBeUndefined();
    expect('claims' in (await serializeProject(base))).toBe(false);
    // A claim for a realm that is not there is dropped, not fatal.
    const bad = Int8Array.from(world.claims!, (v) => (v > 0 ? 100 : v));
    file.claims = (await serializeProject({ ...world, claims: bad })).claims;
    expect((await deserializeProject(file)).world.claims?.some((v) => v > 0) ?? false).toBe(false);
  });
});
