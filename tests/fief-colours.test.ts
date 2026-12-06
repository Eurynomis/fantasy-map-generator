// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { MapDoc } from '../src/edit/history';
import { realmHouses } from '../src/edit/political-edit';
import { fiefAreas, domainName, rankTitle } from '../src/gen/houses';
import { DEFAULT_PARAMS, KM_PER_CELL } from '../src/gen/params';
import { generateWorld } from '../src/gen/world';
import { hexToRgb } from '../src/render/color';
import { assignShades, buildFiefs, fiefShade, SHADE_SLOTS } from '../src/render/fiefs';
import { POLITICAL_MODES, Renderer, type PoliticalMode } from '../src/render/renderer';
import { VINTAGE, VIVID } from '../src/render/style';
import { Inspector } from '../src/ui/inspector';
import { PlaceSearch } from '../src/ui/search';
import { Tools, type ToolHost } from '../src/ui/tools';

// happy-dom has no Path2D: the outlines only need somewhere to put their points.
(globalThis as { Path2D?: unknown }).Path2D ??= class {
  moveTo(): void {}
  lineTo(): void {}
  closePath(): void {}
  rect(): void {}
};

const SEEDS = ['winter-crown-1228', 'ember-vale-5894', 'northern-shore-7583'];
const worlds = SEEDS.map((seed) => generateWorld({ ...DEFAULT_PARAMS, seed, width: 288, height: 192 }));
const world = worlds[1];

/** Pairs of fiefs of one realm that share an edge, worked out straight from the grid (not from the code under test). */
function touchingPairs(w: (typeof worlds)[number]): [number, number][] {
  const fief = w.political.fiefTerritory!;
  const terr = w.political.territory;
  const { width: W, height: H } = w.params;
  const seen = new Set<string>();
  const out: [number, number][] = [];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      for (const j of [x + 1 < W ? i + 1 : -1, y + 1 < H ? i + W : -1]) {
        if (j < 0 || fief[i] < 0 || fief[j] < 0 || fief[i] === fief[j] || terr[i] !== terr[j]) continue;
        const key = `${Math.min(fief[i], fief[j])}-${Math.max(fief[i], fief[j])}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push([fief[i], fief[j]]);
        }
      }
    }
  return out;
}

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('fief shades', () => {
  it('assignShades: neighbours never share a slot, even in a ring of five', () => {
    const ring = [0, 1, 2, 3, 4].map((id) => ({ id, kingdom: 0 }));
    const nb = new Map<number, Set<number>>(ring.map(({ id }) => [id, new Set([(id + 1) % 5, (id + 4) % 5])]));
    const slots = assignShades(ring, nb);
    for (const [a, set] of nb) for (const b of set) expect(slots.get(a)).not.toBe(slots.get(b));
  });

  it('assignShades avoids the neighbour’s slot even when another slot is less used', () => {
    // Seven fiefs: the seventh would take slot 0 (used once, least) but touches the first, which holds it.
    const seven = Array.from({ length: SHADE_SLOTS.length + 1 }, (_, id) => ({ id, kingdom: 0 }));
    const last = seven.length - 1;
    const nb = new Map<number, Set<number>>(seven.map(({ id }) => [id, new Set<number>()]));
    nb.get(last)!.add(0);
    nb.get(0)!.add(last);
    const slots = assignShades(seven, nb);
    expect(slots.get(0)).toBe(0);
    expect(slots.get(last)).not.toBe(slots.get(0));
  });

  it('assignShades still answers when there are more neighbours than slots (least used slot)', () => {
    const star = Array.from({ length: SHADE_SLOTS.length + 2 }, (_, id) => ({ id, kingdom: 0 }));
    const nb = new Map<number, Set<number>>(star.map(({ id }) => [id, new Set(star.filter((o) => o.id !== id).map((o) => o.id))]));
    const slots = assignShades(star, nb);
    expect(slots.size).toBe(star.length);
    for (const s of slots.values()) expect(s).toBeLessThan(SHADE_SLOTS.length);
  });

  for (const [i, seed] of SEEDS.entries()) {
    it(`touching fiefs of a realm get different shades on the real map (${seed})`, () => {
      const w = worlds[i];
      const pairs = touchingPairs(w);
      expect(pairs.length).toBeGreaterThan(3);
      const geo = buildFiefs(w);
      const slot = new Map(geo.fills.map((f) => [f.id, f.slot]));
      for (const [a, b] of pairs) expect(slot.get(a), `fiefs ${a} and ${b}`).not.toBe(slot.get(b));
    });
  }

  it('every fief has an outline, inside its own bounding box', () => {
    const geo = buildFiefs(world);
    const ids = new Set(world.political.fiefTerritory!);
    ids.delete(-1);
    expect(new Set(geo.fills.map((f) => f.id))).toEqual(ids);
    for (const f of geo.fills) {
      expect(f.x1).toBeGreaterThanOrEqual(f.x0);
      expect(f.y1).toBeGreaterThanOrEqual(f.y0);
      expect(world.political.houses!.find((h) => h.id === f.id)!.kingdom).toBe(f.kingdom);
    }
  });

  // What counts is what shows on the map: the shade laid at the theme's wash strength over typical land colours.
  const LAND: [string, number[]][] = [['parchment', [226, 208, 160]], ['dry grass', [170, 175, 130]], ['steppe', [200, 205, 130]], ['meadow', [120, 160, 90]]];
  for (const style of [VINTAGE, VIVID]) {
    it(`the shades of one realm stay clearly apart on the map, over any land colour (${style.id})`, () => {
      for (const [landName, land] of LAND) {
        for (const hex of style.political.palette) {
          const a = style.political.fiefAlpha;
          const on = SHADE_SLOTS.map((_, s) => fiefShade(hexToRgb(hex), s).map((v, i) => land[i] * (1 - a) + v * a));
          for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) expect(dist(on[i], on[j]), `${hex} slots ${i}/${j} over ${landName}`).toBeGreaterThan(18);
        }
      }
    });
    it(`shade 0 stays near the realm's own colour (${style.id})`, () => {
      for (const hex of style.political.palette) expect(dist(fiefShade(hexToRgb(hex), 0), hexToRgb(hex))).toBeLessThan(70);
    });
  }

  it('the fief wash is stronger than the realm wash (the shades must stay apart) but not opaque, in both themes', () => {
    for (const s of [VINTAGE, VIVID]) {
      expect(s.political.fiefAlpha).toBeGreaterThan(s.political.fillAlpha);
      expect(s.political.fiefAlpha).toBeLessThan(0.6);
      // The fief line stays thinner than the realm border.
      expect(s.political.fief.width).toBeLessThan(s.political.border.width);
      expect(s.political.fief.width).toBeGreaterThan(0.2);
    }
  });

  it('fiefAreas adds up to the land held, in km²', () => {
    const areas = fiefAreas(world);
    const cells = world.political.fiefTerritory!.reduce((n, v) => n + (v >= 0 ? 1 : 0), 0);
    let km2 = 0;
    for (const v of areas.values()) km2 += v;
    expect(areas.size).toBe(world.political.houses!.length);
    expect(km2 / cells).toBeCloseTo(KM_PER_CELL * KM_PER_CELL, 5);
    expect([...areas.values()].every((v) => v > 0)).toBe(true);
  });
});

describe('the map colour mode', () => {
  it('has Realms (as before), Fiefs and Off, and starts on Realms', () => {
    expect(POLITICAL_MODES).toEqual(['realms', 'fiefs', 'off']);
    const r = Object.create(Renderer.prototype) as Renderer;
    // A fresh renderer colours by realm: the field's initialiser.
    const probe = new (Renderer as unknown as new (c: HTMLCanvasElement, s: typeof VINTAGE) => Renderer)(document.createElement('canvas'), VINTAGE);
    expect(probe.politicalMode).toBe('realms' satisfies PoliticalMode);
    expect(r).toBeTruthy();
  });
});

/** A renderer stand-in with the parts the pointer code and the cards use. */
function stub(w: typeof world, mode: PoliticalMode = 'fiefs') {
  document.body.replaceChildren();
  const parent = document.createElement('div');
  const canvas = document.createElement('canvas');
  parent.append(canvas);
  document.body.append(parent);
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  const hover: number[] = [];
  const renderer = {
    canvas,
    camera: { x: 0, y: 0, zoom: 4 },
    style: VINTAGE,
    politicalMode: mode,
    layers: { political: true },
    placed: [] as { id: number; sx: number; sy: number; r: number }[],
    placedNotes: [],
    placedFeatures: [],
    placedFiefs: [],
    decorAt: () => null,
    decorHiddenAt: () => false,
    highlight: -1,
    highlightNote: null,
    highlightDecor: null,
    fiefHex: (id: number) => `#00${(id % 200).toString(16).padStart(2, '0')}00`,
    setHoverFief: (id: number) => hover.push(id),
    screenToWorld: (sx: number, sy: number) => [sx / 4, sy / 4],
    requestView() {},
    requestOverlay() {},
    requestDraw() {},
  } as unknown as Renderer & { placed: { id: number; sx: number; sy: number; r: number }[]; politicalMode: PoliticalMode };
  const doc = new MapDoc(structuredClone(w));
  return { renderer, doc, canvas, parent, hover };
}

function toolsFor(w: typeof world, mode: PoliticalMode = 'fiefs') {
  const s = stub(w, mode);
  const calls = { focus: [] as number[], settlement: [] as number[], kingdom: [] as number[], house: [] as number[] };
  const host: ToolHost = {
    doc: s.doc,
    renderer: s.renderer,
    busy: (_t, fn) => void fn(),
    commitTerrain: (l) => s.doc.commit(l),
    commitSketch() {},
    isBusy: () => false,
    toast() {},
    inspectSettlement: (id) => calls.settlement.push(id),
    inspectKingdom: (id) => calls.kingdom.push(id),
    inspectHouse: (id) => calls.house.push(id),
    focusFief: (id) => calls.focus.push(id),
    inspectTitle() {},
    inspectFeature() {},
    inspectPin() {},
    inspectText() {},
    inspectDecor() {},
    closeInspector() {},
  };
  const tools = new Tools(host, document.createElement('div'), document.createElement('div'), () => {}, () => {});
  return { ...s, tools, calls, hooks: tools.hooks() };
}

/** A land cell in a fief, away from towns, with the screen point (4 px a cell) it sits at. */
function fiefCell(w: typeof world, houseIndex: number) {
  const { width: W } = w.params;
  const fief = w.political.fiefTerritory!;
  const h = w.political.houses![houseIndex];
  const seat = w.political.settlements.find((s) => s.id === h.seat)!;
  // The seat itself is a town; walk to a cell of the fief a few cells away from every settlement.
  for (let c = 0; c < fief.length; c++) {
    if (fief[c] !== h.id || w.hydro.water[c] !== 0) continue;
    const x = c % W;
    const y = Math.floor(c / W);
    if (w.political.settlements.some((s) => Math.hypot(s.x - x, s.y - y) < 6)) continue;
    return { house: h, x, y, sx: x * 4, sy: y * 4, seat };
  }
  throw new Error('no free cell');
}

const click = (hooks: ReturnType<Tools['hooks']>, x: number, y: number) =>
  hooks.onClick!(x / 4, y / 4, new PointerEvent('pointerup', { clientX: x, clientY: y, pointerId: 1, pointerType: 'touch', button: 0 }));

describe('pointing at and clicking a fief', () => {
  beforeEach(() => document.body.replaceChildren());

  it('hovering lights the fief and shows its name, house, rank, realm and km² (a tap works the same: tap = click)', () => {
    const { hooks, hover, parent, doc } = toolsFor(world);
    const w = doc.world;
    for (const i of [0, 1, 2]) {
      const c = fiefCell(w, i);
      hooks.onHover!(c.sx / 4, c.sy / 4);
      expect(hover.at(-1)).toBe(c.house.id);
      const tip = parent.querySelector<HTMLElement>('.fief-tip')!;
      expect(tip.hidden).toBe(false);
      const k = w.political.kingdoms[c.house.kingdom];
      expect(tip.textContent).toContain(domainName(k, c.house, c.seat));
      expect(tip.textContent).toContain(`House ${c.house.name}`);
      expect(tip.textContent).toContain(rankTitle(k, c.house));
      expect(tip.textContent).toContain(k.name);
      const km2 = Math.round(fiefAreas(w).get(c.house.id)!);
      expect(tip.textContent).toContain(`${km2.toLocaleString('en-US')} km²`);
    }
  });

  it('shows nothing in Realms or Off mode, over the sea, or over a town', () => {
    for (const mode of ['realms', 'off'] as const) {
      const { hooks, hover, parent, doc } = toolsFor(world, mode);
      const c = fiefCell(doc.world, 0);
      hooks.onHover!(c.sx / 4, c.sy / 4);
      expect(hover.at(-1) ?? -1).toBe(-1);
      expect(parent.querySelector('.fief-tip')).toBeNull();
    }
    const { hooks, hover, parent, doc, renderer } = toolsFor(world);
    const c = fiefCell(doc.world, 0);
    hooks.onHover!(c.sx / 4, c.sy / 4);
    expect(parent.querySelector<HTMLElement>('.fief-tip')!.hidden).toBe(false);
    // A town sits under the pointer: its own card wins, no fief tip.
    renderer.placed.push({ id: 1, sx: c.sx, sy: c.sy, r: 8 });
    hooks.onHover!(c.sx / 4, c.sy / 4);
    expect(hover.at(-1)).toBe(-1);
    expect(parent.querySelector<HTMLElement>('.fief-tip')!.hidden).toBe(true);
    hooks.onLeave!();
    expect(hover.at(-1)).toBe(-1);
  });

  it('clicking a fief flies to it (Fiefs mode, Select tool); clicking a town still opens the town', () => {
    const { hooks, calls, doc, renderer } = toolsFor(world);
    const c = fiefCell(doc.world, 1);
    click(hooks, c.sx, c.sy);
    expect(calls.focus).toEqual([c.house.id]);
    expect(calls.kingdom).toEqual([]);
    // The tip goes away when the map starts to fly.
    // A town on the same spot comes first.
    renderer.placed.push({ id: 7, sx: c.sx, sy: c.sy, r: 8 });
    click(hooks, c.sx, c.sy);
    expect(calls.settlement).toEqual([7]);
    expect(calls.focus).toEqual([c.house.id]);
  });

  it('in Realms mode a click still opens the realm, as before', () => {
    const { hooks, calls, doc } = toolsFor(world, 'realms');
    const c = fiefCell(doc.world, 1);
    click(hooks, c.sx, c.sy);
    expect(calls.focus).toEqual([]);
    expect(calls.kingdom).toEqual([c.house.kingdom]);
  });

  it('clicking a fief’s name on the map flies there too', () => {
    const { hooks, calls, doc, renderer } = toolsFor(world, 'realms');
    const c = fiefCell(doc.world, 1);
    (renderer as unknown as { placedFiefs: unknown[] }).placedFiefs.push({ id: c.house.id, box: { x0: c.sx - 20, y0: c.sy - 5, x1: c.sx + 20, y1: c.sy + 5 } });
    click(hooks, c.sx, c.sy);
    expect(calls.focus).toEqual([c.house.id]);
  });

  it('another tool is not disturbed: no tip, no flight', () => {
    const { hooks, calls, hover, tools, doc } = toolsFor(world);
    tools.setTool('raise');
    const c = fiefCell(doc.world, 1);
    hooks.onHover!(c.sx / 4, c.sy / 4);
    expect(hover.at(-1)).toBe(-1);
    click(hooks, c.sx, c.sy);
    expect(calls.focus).toEqual([]);
  });
});

describe('the realm card lists its houses with shade and size, biggest first', () => {
  for (const style of [VINTAGE, VIVID]) {
    it(`rows are ordered by rank then km², show the fief's dot and size, and a click flies there (${style.id})`, () => {
      const { renderer, doc } = stub(world);
      (renderer as unknown as { style: typeof style }).style = style;
      const el = document.createElement('div');
      document.body.append(el);
      const inspector = new Inspector(el, doc, renderer);
      const flown: number[] = [];
      inspector.focusFief = (id) => flown.push(id);
      const w = doc.world;
      const k = w.political.kingdoms.find((q) => realmHouses(w, q.id).length >= 3)!;
      inspector.kingdom(k.id, 100, 100);
      const rows = [...el.querySelectorAll<HTMLButtonElement>('.houses-list .house-row')];
      const areas = fiefAreas(w);
      const expected = [...realmHouses(w, k.id)].sort((a, b) => Number(!!b.royal) - Number(!!a.royal) || (a.tier ?? 4) - (b.tier ?? 4) || areas.get(b.id)! - areas.get(a.id)!);
      expect(rows.length).toBe(expected.length);
      const shown = rows.map((r) => Number(r.querySelector('.house-size span:last-child')!.textContent!.replace(/[^\d]/g, '')));
      // Rank first (the crown, then Duke … Baron), land within a rank.
      for (let i = 1; i < shown.length; i++) {
        const [a, b] = [expected[i - 1], expected[i]];
        if (!a.royal && (a.tier ?? 4) === (b.tier ?? 4)) expect(shown[i - 1]).toBeGreaterThanOrEqual(shown[i]);
      }
      expect(shown[0]).toBe(Math.round(areas.get(expected[0].id)!));
      rows.forEach((r, i) => {
        expect(r.textContent).toContain(`House ${expected[i].name}`);
        expect(r.querySelector<HTMLElement>('.fief-dot')!.style.background).not.toBe('');
      });
      rows[1].click();
      expect(flown).toEqual([expected[1].id]);
    });
  }
});

describe('finding a house or fief by name flies to the fief', () => {
  it('uses the fief flight (not a plain pan) when the page offers it', () => {
    document.body.replaceChildren();
    const el = document.createElement('div');
    el.hidden = true;
    document.body.append(el);
    const plain: number[] = [];
    const flown: number[] = [];
    const renderer = {
      features: null,
      realmShapes: () => [],
      fiefShapes: () => [],
      zoomForSpan: () => 5,
      flyTo: () => plain.push(1),
      markPlace: () => plain.push(1),
    } as unknown as Renderer;
    const search = new PlaceSearch(el, { renderer, world: () => world, focusFief: (id) => flown.push(id), onOpenChange: () => {} });
    const house = world.political.houses!.find((h) => !h.royal)!;
    search.open();
    const input = el.querySelector('input')!;
    input.value = `House ${house.name}`;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(flown).toEqual([house.id]);
    expect(plain).toEqual([]);
  });
});

describe('flying to a fief', () => {
  /** A renderer with just enough to run the camera maths (no canvas needed). */
  function flyer() {
    const r = Object.create(Renderer.prototype) as Renderer & Record<string, unknown>;
    Object.assign(r, {
      world,
      cssW: 1000,
      cssH: 700,
      fitInsets: { top: 0, bottom: 0, left: 300 },
      camera: { x: 0, y: 0, zoom: 1.2 },
      fiefGeom: buildFiefs(world),
      requestView() {},
      requestOverlay() {},
      requestDraw() {},
    });
    (r as unknown as { fitZoom: () => number }).fitZoom = () => 1.2;
    return r;
  }

  it('frames the whole fief inside the free part of the screen and lights its outline', () => {
    // Reduced motion: the camera jumps straight to the end of the flight.
    (globalThis as { matchMedia?: unknown }).matchMedia = () => ({ matches: true });
    const r = flyer();
    for (const f of buildFiefs(world).fills.slice(0, 5)) {
      expect(r.flyToFief(f.id)).toBe(true);
      const { x, y, zoom } = r.camera;
      const left = x + (f.x0 - 1) * zoom;
      const right = x + (f.x1 + 1) * zoom;
      const top = y + (f.y0 - 1) * zoom;
      const bottom = y + (f.y1 + 1) * zoom;
      expect(left).toBeGreaterThanOrEqual(300 - 1);
      expect(right).toBeLessThanOrEqual(1000 + 1);
      expect(top).toBeGreaterThanOrEqual(-1);
      expect(bottom).toBeLessThanOrEqual(700 + 1);
      // Big enough to be worth the trip: it fills a good part of one side.
      expect(Math.max((right - left) / 700, (bottom - top) / 700)).toBeGreaterThan(0.4);
    }
    expect((r as unknown as { flash: { id: number } | null }).flash).not.toBeNull();
    expect(r.flyToFief(99999)).toBe(false);
  });

  it('keeps the fief clear of a card on the right when asked', () => {
    (globalThis as { matchMedia?: unknown }).matchMedia = () => ({ matches: true });
    const r = flyer();
    for (const f of buildFiefs(world).fills) {
      r.flyToFief(f.id, 0, 320);
      const right = r.camera.x + (f.x1 + 1) * r.camera.zoom;
      expect(right, `fief ${f.id}`).toBeLessThanOrEqual(1000 - 320 + 1);
    }
  });

  it('keeps the fief clear of a card across the bottom (phone) when asked', () => {
    (globalThis as { matchMedia?: unknown }).matchMedia = () => ({ matches: true });
    const r = flyer();
    for (const f of buildFiefs(world).fills) {
      r.flyToFief(f.id, 0, 0, 350);
      const bottom = r.camera.y + (f.y1 + 1) * r.camera.zoom;
      expect(bottom, `fief ${f.id}`).toBeLessThanOrEqual(700 - 350 + 1);
    }
  });
});
