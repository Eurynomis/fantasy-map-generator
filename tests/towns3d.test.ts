import { describe, expect, it } from 'vitest';
import { LAND } from '../src/gen/hydrology';
import { DEFAULT_PARAMS, type MapParams } from '../src/gen/params';
import { generateWorld } from '../src/gen/world';
import { addSettlement, deleteSettlement } from '../src/edit/political-edit';
import { parseProject, serializeProject } from '../src/io/project';
import { GLYPHS } from '../src/render/glyphs';
import { drawSettlements, settlementGlyph } from '../src/render/labels';
import { PLACE_CELLS } from '../src/render/scale';
import { DESIGNS, ROOF_COUNT, roofOfCulture, Scene, villageSpots } from '../src/render/sprites-oblique';
import { createRng } from '../src/core/random';
import { VINTAGE, VIVID } from '../src/render/style';

// The Medium test map: realms meet there (on small maps they often don't).
const params: MapParams = { ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 576, height: 384 };
const world = generateWorld(params);
const W = params.width;
const forts = world.political.settlements.filter((s) => s.kind === 'fort');

describe('forts', () => {
  it('are built where realms meet', () => {
    expect(forts.length).toBeGreaterThanOrEqual(2);
    const t = world.political.territory;
    for (const f of forts) {
      expect(world.hydro.water[f.y * W + f.x]).toBe(LAND);
      expect(f.name.startsWith('Fort ')).toBe(true);
      // A cell of another realm within two cells: the fort stands on the border.
      let border = false;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const k = t[(f.y + dy) * W + f.x + dx];
        if (k >= 0 && k !== t[f.y * W + f.x]) border = true;
      }
      expect(border, f.name).toBe(true);
    }
  });

  it('keep clear of towns and villages', () => {
    for (const f of forts)
      for (const s of world.political.settlements) if (s !== f) expect(Math.hypot(s.x - f.x, s.y - f.y), `${f.name} – ${s.name}`).toBeGreaterThanOrEqual(5.9);
  });

  it('come out the same for the same seed', () => {
    const again = generateWorld(params).political.settlements.filter((s) => s.kind === 'fort');
    expect(again.map((f) => [f.x, f.y, f.name])).toEqual(forts.map((f) => [f.x, f.y, f.name]));
  });

  it('stand well apart from each other', () => {
    for (const a of forts) for (const b of forts) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(23.9);
  });

  it('survive a save and reload, and can be added and removed by hand', async () => {
    const back = await parseProject(JSON.stringify(await serializeProject(world)));
    expect(back.world.political.settlements.filter((s) => s.kind === 'fort').length).toBe(forts.length);
    const w = generateWorld(params);
    const land = w.political.settlements.find((s) => s.kind === 'village')!;
    const f = addSettlement(w, land.x + 1, land.y, 'fort');
    expect(f?.kind).toBe('fort');
    expect(f?.name.startsWith('Fort ')).toBe(true);
    deleteSettlement(w, f!.id);
    expect(w.political.settlements.some((s) => s.id === f!.id)).toBe(false);
  });

  it('never take over a realm while it has a town or village', () => {
    const w = generateWorld(params);
    const k = w.political.kingdoms.find((q) => w.political.settlements.some((s) => s.kind === 'fort' && s.kingdom === q.id))!;
    deleteSettlement(w, k.capital);
    const seat = w.political.settlements.find((s) => s.id === w.political.kingdoms.find((q) => q.id === k.id)?.capital);
    expect(seat?.kind).toBe('capital');
    // The new seat was a town or village, not the fort.
    expect(seat?.name.startsWith('Fort ')).toBe(false);
  });
});

describe('roof colours by culture', () => {
  it('give each culture family its own roof colour', () => {
    const roofs = new Set(['imperial', 'sylvan', 'nordic', 'saxon'].map(roofOfCulture));
    expect(roofs.size).toBe(ROOF_COUNT);
  });

  it('dress every settlement in its realm’s roofs', () => {
    for (const s of world.political.settlements) {
      const g = GLYPHS[settlementGlyph(world, s)];
      const designs = DESIGNS[g.kind as keyof typeof DESIGNS];
      const k = world.political.kingdoms.find((q) => q.id === s.kingdom);
      expect(Math.floor(g.variant / designs), s.name).toBe(roofOfCulture(k?.culture));
    }
  });

  it('has a full roof palette in both themes', () => {
    for (const st of [VINTAGE, VIVID]) expect(st.symbols!.town.roofs.length).toBe(ROOF_COUNT);
  });
});

describe('villages', () => {
  it('have three to five houses in every design', () => {
    for (let v = 0; v < DESIGNS.village * ROOF_COUNT; v++) {
      const n = villageSpots(createRng(`glyph/village/${v}`), v % DESIGNS.village).length;
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(5);
    }
  });
});

describe('drawing order', () => {
  it('paints the pieces of a picture from the back to the front', () => {
    const order: string[] = [];
    const s = new Scene({ ctx: {} as CanvasRenderingContext2D, tier: 20, sym: VIVID.symbols! }, 0, 0, { next: () => 0.5, range: (a: number) => a } as never);
    s.add(Scene.depth(0, -1), () => order.push('front'));
    s.add(Scene.depth(0, 1), () => order.push('back'));
    s.add(Scene.depth(0, 0), () => order.push('middle'));
    s.render();
    expect(order).toEqual(['back', 'middle', 'front']);
  });

  it('draws settlement pictures from the top of the screen down', () => {
    const g = globalThis as unknown as Record<string, unknown>;
    const calls: number[][] = [];
    const fake = () =>
      new Proxy({} as Record<string, unknown>, {
        get: (t, k) =>
          k === 'measureText' ? (s: string) => ({ width: s.length * 6.5 }) : k === 'drawImage' ? (...a: number[]) => calls.push(a) : k in t ? t[k as string] : () => undefined,
        set: (t, k, v) => ((t[k as string] = v), true),
      }) as unknown as CanvasRenderingContext2D;
    g.Path2D ??= function () {
      return new Proxy({}, { get: () => () => undefined });
    };
    g.document ??= { createElement: () => ({ width: 1, height: 1, getContext: () => fake() }) };
    const scale = 6;
    const view = { scale, ox: 0, oy: 0, width: W * scale, height: params.height * scale, ui: 1, zoomRatio: 4 };
    drawSettlements(fake(), world, VIVID, view, { icons: true, labels: false, avoid: [] });
    // Picture calls are the ones as wide as a settlement (in cells × scale); recover each one's base y.
    const kinds = { castle: PLACE_CELLS.capital, walled: PLACE_CELLS.town, village: PLACE_CELLS.village, fort: PLACE_CELLS.fort };
    const ys: number[] = [];
    for (const a of calls) {
      const [dy, dw] = [a[6], a[7]];
      const kind = (Object.keys(kinds) as (keyof typeof kinds)[]).find((k) => Math.abs(dw - kinds[k] * scale) < 1e-6);
      if (!kind) continue;
      const glyph = GLYPHS.find((q) => q.kind === kind)!;
      ys.push(dy + glyph.ay * (dw / glyph.w));
    }
    expect(ys.length).toBeGreaterThan(20);
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThanOrEqual(ys[i - 1] - 1e-6);
  });
});
