// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { MapDoc } from '../src/edit/history';
import { deleteHouse, freeSeats, realmHouses } from '../src/edit/political-edit';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { roleLabel, defaultRole } from '../src/gen/realm-info';
import { generateWorld } from '../src/gen/world';
import { fiefBorderChains } from '../src/render/fiefs';
import { DEFAULT_LAYERS, type Renderer } from '../src/render/renderer';
import { VINTAGE, VIVID } from '../src/render/style';
import { attachCamera } from '../src/ui/camera';
import { Inspector } from '../src/ui/inspector';
import { Tools, type ToolHost } from '../src/ui/tools';

// happy-dom has no Path2D; the paint wash only needs somewhere to put rectangles.
(globalThis as { Path2D?: unknown }).Path2D ??= class {
  rect(): void {}
};

const world = generateWorld({ ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 192, height: 128 });

function card(style = VINTAGE) {
  document.body.replaceChildren();
  const parent = document.createElement('div');
  parent.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1000, bottom: 700, width: 1000, height: 700, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  const el = document.createElement('div');
  parent.append(el);
  document.body.append(parent);
  const doc = new MapDoc(structuredClone(world));
  const renderer = { camera: { x: 0, y: 0, zoom: 4 }, style, requestDraw() {}, requestOverlay() {}, highlight: -1, highlightNote: null, highlightDecor: null } as unknown as Renderer;
  const inspector = new Inspector(el, doc, renderer);
  doc.onChange(() => inspector.refresh());
  return { el, doc, inspector };
}

const realmWithHouses = (w: typeof world) => w.political.kingdoms.find((k) => realmHouses(w, k.id).length >= 3)!;
/** A realm with 3+ houses, one of them dissolved first so a town is left outside every seat and a place is free for a new house. */
function roomyRealm(w: typeof world) {
  const k = realmWithHouses(w);
  const spare = realmHouses(w, k.id).find((h) => !h.royal)!;
  deleteHouse(w, spare.id);
  expect(freeSeats(w, k.id).length).toBeGreaterThan(0);
  return k;
}

describe('the realm card lists its houses', () => {
  for (const style of [VINTAGE, VIVID]) {
    it(`one row per house, the royal house first, and a click opens its card (${style.id})`, () => {
      const { el, doc, inspector } = card(style);
      const k = realmWithHouses(doc.world);
      const list = realmHouses(doc.world, k.id);
      inspector.kingdom(k.id, 100, 100);
      const rows = [...el.querySelectorAll<HTMLButtonElement>('.houses-list .house-row')];
      expect(rows).toHaveLength(list.length);
      expect(rows[0].textContent).toContain(`House ${list[0].name}`);
      expect(list[0].royal).toBe(true);
      rows[1].click();
      expect(el.textContent).toContain('Noble house');
      expect(el.querySelector<HTMLInputElement>('.realm-head input')!.value).toBe(list[1].name);
    });
  }

  it('adds a house in one undo step and dissolves it again, but never the royal house', () => {
    const { el, doc, inspector } = card();
    const k = roomyRealm(doc.world);
    const before = realmHouses(doc.world, k.id).length;
    inspector.kingdom(k.id, 100, 100);
    const add = [...el.querySelectorAll<HTMLButtonElement>('.houses-head button')].find((b) => b.textContent?.includes('Add house'))!;
    expect(add.disabled, 'this seed leaves a free place for a new house').toBe(false);
    add.click();
    expect(realmHouses(doc.world, k.id)).toHaveLength(before + 1);
    // The new house's card is open; it can be dissolved.
    const dissolve = [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Dissolve house')!;
    expect(dissolve.disabled).toBe(false);
    dissolve.click();
    expect(realmHouses(doc.world, k.id)).toHaveLength(before);
    doc.undo();
    expect(realmHouses(doc.world, k.id)).toHaveLength(before + 1);
    doc.undo();
    expect(realmHouses(doc.world, k.id)).toHaveLength(before);
    inspector.house(realmHouses(doc.world, k.id)[0].id, 100, 100);
    expect([...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Dissolve house')!.disabled).toBe(true);
  });
});

describe('the house card', () => {
  it('renames a house, changes its rank and its fief name, each as one undo step', () => {
    const { el, doc, inspector } = card();
    const k = realmWithHouses(doc.world);
    const h = { ...realmHouses(doc.world, k.id).find((x) => !x.royal)! };
    inspector.house(h.id, 100, 100);
    const name = el.querySelector<HTMLInputElement>('.realm-head input')!;
    name.value = 'Valmoor';
    name.dispatchEvent(new Event('change'));
    expect(doc.world.political.houses!.find((x) => x.id === h.id)!.name).toBe('Valmoor');
    const rank = [...el.querySelectorAll<HTMLSelectElement>('select')].find((s) => s.closest('label')?.textContent?.includes('Rank'))!;
    rank.value = '0';
    rank.dispatchEvent(new Event('change'));
    expect(doc.world.political.houses!.find((x) => x.id === h.id)!.tier).toBe(0);
    expect(doc.world.political.houses!.find((x) => x.id === h.id)!.tierSet).toBe(true);
    const fief = [...el.querySelectorAll<HTMLInputElement>('input[type=text]')].find((i) => i.closest('label')?.textContent?.includes('Fief name'))!;
    fief.value = 'The Marches of Dusk';
    fief.dispatchEvent(new Event('change'));
    expect(doc.world.political.houses!.find((x) => x.id === h.id)!.domain).toBe('The Marches of Dusk');
    doc.undo();
    doc.undo();
    doc.undo();
    const back = doc.world.political.houses!.find((x) => x.id === h.id)!;
    expect(back.name).toBe(h.name);
    expect(back.tier).toBe(h.tier);
    expect(back.tierSet).toBe(h.tierSet);
    expect(back.domain).toBe(h.domain);
  });

  it('gives a house its own colour, one undo step', () => {
    const { el, doc, inspector } = card();
    const k = realmWithHouses(doc.world);
    const h = { ...realmHouses(doc.world, k.id).find((x) => !x.royal)! };
    inspector.house(h.id, 100, 100);
    const swatches = el.querySelectorAll<HTMLButtonElement>('.swatches button');
    expect(swatches.length).toBeGreaterThan(3);
    const pick = [...swatches].find((b) => b.getAttribute('aria-pressed') !== 'true')!;
    pick.click();
    expect(doc.world.political.houses!.find((x) => x.id === h.id)!.color).toBeDefined();
    doc.undo();
    expect(doc.world.political.houses!.find((x) => x.id === h.id)!.color).toBe(h.color);
  });
});

describe('a town card shows its fief', () => {
  it('names the fief and house, and moving the town to another fief is one undo step', () => {
    const { el, doc, inspector } = card();
    const w = doc.world;
    const k = roomyRealm(w);
    const houses = realmHouses(w, k.id);
    const seats = new Set(houses.map((h) => h.seat));
    const town = w.political.settlements.find((s) => s.kingdom === k.id && !seats.has(s.id));
    expect(town, 'this seed has a town that is not a seat').toBeDefined();
    if (!town) return;
    inspector.settlement(town.id, 100, 100);
    const info = el.querySelector('.fief-info')!;
    expect(info.textContent).toMatch(/House /);
    const sel = [...el.querySelectorAll<HTMLSelectElement>('select')].find((s) => s.closest('label')?.textContent?.includes('Fief'))!;
    const here = sel.value;
    const other = [...sel.options].find((o) => o.value !== here && !o.disabled);
    expect(other, 'a second fief to move to').toBeDefined();
    if (!other) return;
    sel.value = other.value;
    sel.dispatchEvent(new Event('change'));
    const at = town.y * w.params.width + town.x;
    expect(w.political.fiefTerritory![at]).toBe(Number(other.value));
    doc.undo();
    expect(doc.world.political.fiefTerritory![at]).toBe(Number(here));
  });

  it('a seat shows "Seat of House …" as its role, and the capital the royal one', () => {
    const w = world;
    const k = realmWithHouses(w);
    const houses = realmHouses(w, k.id);
    const lord = houses.find((h) => !h.royal)!;
    const seat = w.political.settlements.find((s) => s.id === lord.seat)!;
    expect(defaultRole(w, seat)).toBe('houseSeat');
    expect(roleLabel(w, seat, 'houseSeat')).toBe(`Seat of House ${lord.name}`);
    const cap = w.political.settlements.find((s) => s.id === k.capital)!;
    expect(roleLabel(w, cap, defaultRole(w, cap))).toMatch(/House /);
  });
});

describe('fief borders', () => {
  it('trace every shared edge once, never along a realm border or the coast', () => {
    const fief = world.political.fiefTerritory!;
    const terr = world.political.territory;
    const { width: W, height: H } = world.params;
    let expected = 0;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        for (const j of [x + 1 < W ? i + 1 : -1, y + 1 < H ? i + W : -1]) {
          if (j < 0) continue;
          if (fief[i] >= 0 && fief[j] >= 0 && fief[i] !== fief[j] && terr[i] === terr[j]) expected++;
        }
      }
    expect(expected).toBeGreaterThan(20);
    const chains = fiefBorderChains(world);
    expect(chains.length).toBeGreaterThan(0);
    // Chains are polylines of cell-edge corners (before smoothing), so their segment count equals the shared edges.
    let segs = 0;
    for (const c of chains) segs += c.points.length - 1;
    expect(segs).toBe(expected);
  });

  it('a world without fiefs draws none', () => {
    const w = structuredClone(world);
    w.political.fiefTerritory = undefined;
    expect(fiefBorderChains(w)).toEqual([]);
  });
});

describe('the Fiefs layer', () => {
  it('is a layer, on by default, with its own colour in both themes', () => {
    for (const s of [VINTAGE, VIVID]) {
      expect(s.political.fief.dash.length).toBeGreaterThan(0);
      expect(s.political.fief.width).toBeGreaterThan(0);
      expect(s.political.fief.color).toBeTruthy();
    }
    expect(VINTAGE.political.fief.color).not.toBe(VIVID.political.fief.color);
    expect(DEFAULT_LAYERS.fiefs).toBe(true);
  });
});

/** Paint realm in fief mode on a canvas stand-in. */
function paintSetup() {
  document.body.replaceChildren();
  const frames: (() => void)[] = [];
  const doc = new MapDoc(structuredClone(world));
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  const renderer = {
    canvas,
    camera: { x: 0, y: 0, zoom: 4 },
    style: VINTAGE,
    landMode: 'biome',
    layers: {},
    placed: [],
    placedNotes: [],
    placedFeatures: [],
    placedFiefs: [],
    decorAt: () => null,
    decorHiddenAt: () => false,
    highlightDecor: null,
    viewSize: { width: 800, height: 600 },
    fitZoom: () => 4,
    screenToWorld: (sx: number, sy: number) => [sx / 4, sy / 4],
    requestView() {},
    requestOverlay() {},
    requestDraw() {},
    previewTerrain() {},
    // The page redraws the borders a little at a time: this stand-in lets a test decide when that frame is shown.
    afterPoliticalFrame: (f: () => void) => void frames.push(f),
  } as unknown as Renderer;
  const toasts: string[] = [];
  const host: ToolHost = {
    doc,
    renderer,
    busy: (_t, fn) => void fn(),
    commitTerrain: (label) => doc.commit(label),
    commitSketch() {},
    isBusy: () => false,
    toast: (m) => toasts.push(m),
    inspectSettlement() {},
    inspectKingdom() {},
    inspectTitle() {},
    inspectFeature() {},
    inspectPin() {},
    inspectText() {},
    inspectDecor() {},
    closeInspector() {},
  };
  const bar = document.createElement('div');
  document.body.append(bar);
  const tools = new Tools(host, document.createElement('div'), bar, () => {}, () => {});
  attachCamera(renderer, tools.hooks());
  const fire = (type: string, x: number, y: number) =>
    canvas.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true }));
  return { doc, tools, bar, toasts, fire, frames };
}

describe('Paint realm, fief mode', () => {
  beforeEach(() => document.body.replaceChildren());

  it('has a Realm borders / Fiefs switch, and lists the houses of the chosen realm', () => {
    const { tools, bar } = paintSetup();
    tools.setTool('realm');
    const modes = [...bar.querySelectorAll<HTMLButtonElement>('.realm-mode button')];
    expect(modes.map((b) => b.textContent)).toEqual(['Realm borders', 'Fiefs']);
    expect(bar.querySelector('.house-chips')).toBeNull();
    modes[1].click();
    const chips = bar.querySelectorAll('.house-chips button');
    expect(chips.length).toBe(realmHouses(world, 0).length);
    expect(bar.textContent).toContain('Reset fief borders');
    expect(bar.textContent).not.toContain('No owner');
  });

  it('switching to Fiefs after "No owner" falls back to the first realm and lists its houses', () => {
    const { tools, bar } = paintSetup();
    tools.setTool('realm');
    tools.realmId = -1;
    [...bar.querySelectorAll<HTMLButtonElement>('.realm-mode button')][1].click();
    expect(tools.realmId).toBe(0);
    expect(bar.querySelectorAll('.house-chips button').length).toBe(realmHouses(world, 0).length);
    expect(bar.querySelector('.realm-chips button[aria-pressed=true]')).not.toBeNull();
  });

  it('paints a house’s fief with one undo step per stroke, and the land stays in its own realm', () => {
    const { doc, tools, bar, fire } = paintSetup();
    tools.setTool('realm');
    tools.size = 9;
    [...bar.querySelectorAll<HTMLButtonElement>('.realm-mode button')][1].click();
    const w = doc.world;
    const k = w.political.kingdoms[0];
    const houses = realmHouses(w, k.id);
    const target = houses[houses.length - 1];
    [...bar.querySelectorAll<HTMLButtonElement>('.house-chips button')].at(-1)!.click();
    // Drag across the royal seat's neighbourhood: the capital cell and other realms are not taken.
    const cap = w.political.settlements.find((s) => s.id === k.capital)!;
    const x = cap.x * 4;
    const y = cap.y * 4;
    fire('pointerdown', x, y);
    for (let i = 1; i <= 6; i++) fire('pointermove', x + i * 8, y + i * 4);
    fire('pointerup', x + 48, y + 24);
    expect(doc.undoLabel).toBe('Paint fief');
    const claims = doc.world.fiefClaims!;
    expect(claims.some((v) => v === target.id + 1)).toBe(true);
    for (let i = 0; i < claims.length; i++) if (claims[i]) expect(doc.world.political.territory[i]).toBe(k.id);
    // Seats keep their own ground.
    for (const h of realmHouses(doc.world, k.id)) {
      const s = doc.world.political.settlements.find((t) => t.id === h.seat)!;
      expect(doc.world.political.fiefTerritory![s.y * w.params.width + s.x]).toBe(h.id);
    }
    // Realm borders were not touched.
    expect(doc.world.claims?.some((v) => v) ?? false).toBe(false);
    doc.undo();
    expect(doc.world.fiefClaims?.some((v) => v) ?? false).toBe(false);
  });

  it('Reset fief borders forgets the painting in one undo step', () => {
    const { doc, tools, bar, fire } = paintSetup();
    tools.setTool('realm');
    tools.size = 9;
    [...bar.querySelectorAll<HTMLButtonElement>('.realm-mode button')][1].click();
    [...bar.querySelectorAll<HTMLButtonElement>('.house-chips button')].at(-1)!.click();
    const cap = doc.world.political.settlements.find((s) => s.id === doc.world.political.kingdoms[0].capital)!;
    fire('pointerdown', cap.x * 4, cap.y * 4);
    fire('pointermove', cap.x * 4 + 20, cap.y * 4 + 8);
    fire('pointerup', cap.x * 4 + 20, cap.y * 4 + 8);
    expect(doc.world.fiefClaims?.some((v) => v)).toBe(true);
    const reset = [...bar.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Reset fief borders')!;
    expect(reset.disabled).toBe(false);
    reset.click();
    expect(doc.world.fiefClaims?.some((v) => v) ?? false).toBe(false);
    doc.undo();
    expect(doc.world.fiefClaims?.some((v) => v)).toBe(true);
  });
});

describe('the painted cells while the borders are rebuilt', () => {
  const stroke = (setup: ReturnType<typeof paintSetup>) => {
    const { doc, tools, bar, fire } = setup;
    tools.setTool('realm');
    tools.size = 9;
    const w = doc.world;
    const k = w.political.kingdoms[0];
    const cap = w.political.settlements.find((o) => o.id === k.capital)!;
    const other = w.political.kingdoms[1].id;
    tools.realmId = other;
    [...bar.querySelectorAll<HTMLButtonElement>('.realm-chips button')].find((b) => b.getAttribute('aria-pressed') === 'true')?.click();
    fire('pointerdown', cap.x * 4 + 24, cap.y * 4);
    fire('pointermove', cap.x * 4 + 60, cap.y * 4 + 8);
    fire('pointerup', cap.x * 4 + 60, cap.y * 4 + 8);
    return tools as unknown as { realmWash: Path2D | null };
  };

  it('stay on show as a wash until the frame with the new borders is up, then go', () => {
    const setup = paintSetup();
    const t = stroke(setup);
    expect(setup.doc.canUndo).toBe(true); // it did paint
    expect(setup.frames).toHaveLength(1);
    expect(t.realmWash).not.toBeNull(); // the frame on show is still the old one: its borders would undo the stroke
    setup.frames[0]();
    expect(t.realmWash).toBeNull();
  });
});

