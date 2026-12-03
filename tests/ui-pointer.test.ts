// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { MapDoc } from '../src/edit/history';
import { addText, findText, notesOf, textGrips } from '../src/gen/notes';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { generateWorld } from '../src/gen/world';
import { attachCamera } from '../src/ui/camera';
import { Tools, type ToolHost } from '../src/ui/tools';
import type { Renderer } from '../src/render/renderer';
import { VINTAGE } from '../src/render/style';

const world = generateWorld({ ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 96, height: 64 });

/** Just enough of a Renderer for the tools and the camera: a canvas at the page's corner, 4 px per cell. */
function fakeRenderer(): Renderer {
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  const r = {
    canvas,
    camera: { x: 0, y: 0, zoom: 4 },
    style: VINTAGE,
    landMode: 'biome',
    layers: { title: true },
    placed: [],
    placedNotes: [],
    placedFeatures: [],
    decorAt: (wx: number, wy: number) => (Math.hypot(wx - 30, wy - 20) < 2 ? { kind: 'windmill', ox: 30, oy: 20, x: 30, y: 20, box: { x0: 28, y0: 18, x1: 32, y1: 22 }, look: { variant: 1 } } : null),
    findDecor: () => ({ kind: 'windmill', ox: 30, oy: 20, x: 30, y: 20, box: { x0: 28, y0: 18, x1: 32, y1: 22 }, look: { variant: 1 } }),
    hidden: false,
    decorHiddenAt() {
      return (r as unknown as { hidden: boolean }).hidden;
    },
    highlightDecor: null,
    viewSize: { width: 800, height: 600 },
    fitZoom: () => 4,
    screenToWorld: (sx: number, sy: number) => [(sx - r.camera.x) / r.camera.zoom, (sy - r.camera.y) / r.camera.zoom],
    requestView() {},
    requestOverlay() {},
    requestDraw() {},
    previewTerrain() {},
  };
  return r as unknown as Renderer;
}

function setup(opts: { busy?: boolean } = {}) {
  document.body.replaceChildren();
  const doc = new MapDoc(structuredClone(world));
  const renderer = fakeRenderer();
  const toasts: string[] = [];
  const picked: string[] = [];
  const host: ToolHost = {
    doc,
    renderer,
    busy: (_t, fn) => void fn(),
    commitTerrain: (label) => doc.commit(label),
    commitSketch() {},
    isBusy: () => !!opts.busy,
    toast: (m) => toasts.push(m),
    inspectSettlement() {},
    inspectKingdom() {},
    inspectTitle() {},
    inspectFeature() {},
    inspectPin() {},
    inspectText() {},
    inspectDecor: (...a) => void picked.push(a.slice(0, 3).join(',')),
    closeInspector() {},
  };
  const optionsBar = document.createElement('div');
  document.body.append(optionsBar);
  const tools = new Tools(host, document.createElement('div'), optionsBar, () => {}, () => {});
  attachCamera(renderer, tools.hooks());
  const fire = (type: string, x: number, y: number, more: Partial<PointerEventInit> = {}) =>
    renderer.canvas.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, ...more }));
  return { doc, renderer, tools, toasts, fire, picked };
}

/** A screen point over dry land (the pin and town tools need none, the level tool does). */
function landPoint(): [number, number] {
  const W = world.params.width;
  for (let y = 10; y < world.params.height - 10; y++)
    for (let x = 10; x < W - 10; x++) {
      let ok = true;
      for (let d = -3; d <= 3 && ok; d++) if (world.hydro.water[(y + d) * W + x] !== 0 || world.hydro.water[y * W + x + d] !== 0) ok = false;
      if (ok) return [x * 4, y * 4];
    }
  throw new Error('no land');
}

beforeEach(() => document.body.replaceChildren());

describe('pin tool', () => {
  it('places a pin where a click lands even when the mouse never moved over the map first', () => {
    const { doc, tools, fire } = setup();
    tools.setTool('pin');
    fire('pointerdown', 200, 120);
    fire('pointerup', 200, 120);
    const pins = doc.world.notes?.pins ?? [];
    expect(pins).toHaveLength(1);
    expect(pins[0].x).toBeCloseTo(50, 0);
    expect(pins[0].y).toBeCloseTo(30, 0);
  });

  it('places a pin on a tap (touch has no hover at all)', () => {
    const { doc, tools, fire } = setup();
    tools.setTool('pin');
    fire('pointerdown', 120, 80, { pointerType: 'touch', pointerId: 5 });
    fire('pointerup', 120, 80, { pointerType: 'touch', pointerId: 5 });
    expect(doc.world.notes?.pins).toHaveLength(1);
  });

  it('places nothing when a second finger turns the tap into a pinch', () => {
    const { doc, tools, fire } = setup();
    tools.setTool('pin');
    fire('pointerdown', 120, 80, { pointerType: 'touch', pointerId: 5 });
    fire('pointerdown', 220, 80, { pointerType: 'touch', pointerId: 6 });
    expect(doc.world.notes?.pins ?? []).toHaveLength(0);
  });
});

describe('level tool', () => {
  it('levels (and does not pan) on the drag after an Alt+click whose release never arrived', () => {
    const { doc, renderer, tools, fire } = setup();
    tools.setTool('level');
    const [x, y] = landPoint();
    // Alt+click: the press arrives, the window manager keeps the release.
    fire('pointerdown', x, y, { altKey: true });
    expect(tools.levelTarget).not.toBeNull();
    const cam = { ...renderer.camera };
    fire('pointerdown', x, y);
    for (let i = 1; i <= 8; i++) fire('pointermove', x + i * 6, y + i * 3);
    fire('pointerup', x + 48, y + 24);
    expect(renderer.camera).toEqual(cam);
    // The stroke is one undo step (it used to be dropped: the lost release left the pick pending).
    expect(doc.undoLabel).toBe('Level ground');
  });

  it('does not pan when the map is still updating from the last stroke', () => {
    const { renderer, tools, toasts, fire } = setup({ busy: true });
    tools.setTool('level');
    const [x, y] = landPoint();
    const cam = { ...renderer.camera };
    fire('pointerdown', x, y);
    for (let i = 1; i <= 8; i++) fire('pointermove', x + i * 6, y + i * 3);
    fire('pointerup', x + 48, y + 24);
    expect(renderer.camera).toEqual(cam);
    expect(toasts.join()).toMatch(/still updating/);
  });

  it('still pans with the select tool while the map updates', () => {
    const { renderer, tools, fire } = setup({ busy: true });
    tools.setTool('select');
    fire('pointerdown', 300, 300);
    fire('pointermove', 340, 320);
    fire('pointerup', 340, 320);
    expect(renderer.camera.x).toBe(40);
  });
});

describe('reshaping an area name', () => {
  const curve = (): [number, number][] => Array.from({ length: 21 }, (_, i) => [20 + i * 2, 30] as [number, number]);

  it('drags a grip in one undo step that restores the curve exactly', () => {
    const { doc, renderer, tools, fire } = setup();
    doc.begin();
    const t = addText(notesOf(doc.world), curve())!;
    doc.commit('Add area name', { kind: 'meta' });
    const before = t.pts.map(([x, y]) => [x, y]);
    const steps = doc.undoLabel;
    renderer.highlightNote = { kind: 'text', id: t.id };
    tools.setTool('select');
    // The middle grip sits at the curve's centre: (40, 30) cells = (160, 120) px.
    const mid = textGrips(t.pts)[Math.floor(textGrips(t.pts).length / 2)];
    const [sx, sy] = [mid[0] * 4, mid[1] * 4];
    fire('pointerdown', sx, sy);
    for (let i = 1; i <= 6; i++) fire('pointermove', sx, sy + i * 10);
    fire('pointerup', sx, sy + 60);
    const bent = findText(doc.world.notes, t.id)!.pts;
    expect(Math.max(...bent.map((p) => p[1]))).toBeGreaterThan(40);
    expect(bent[0]).toEqual(before[0]);
    expect(bent[bent.length - 1]).toEqual(before[before.length - 1]);
    expect(doc.undoLabel).toBe('Reshape area name');
    doc.undo();
    expect(findText(doc.world.notes, t.id)!.pts).toEqual(before);
    expect(doc.undoLabel).toBe(steps);
  });

  it('does nothing to the curve (and adds no undo step) on a plain click on a grip', () => {
    const { doc, renderer, tools, fire } = setup();
    doc.begin();
    const t = addText(notesOf(doc.world), curve())!;
    doc.commit('Add area name', { kind: 'meta' });
    renderer.highlightNote = { kind: 'text', id: t.id };
    tools.setTool('select');
    const g = textGrips(t.pts)[1];
    fire('pointerdown', g[0] * 4, g[1] * 4);
    fire('pointerup', g[0] * 4, g[1] * 4);
    expect(doc.undoLabel).toBe('Add area name');
  });
});

describe('level tool drainage option', () => {
  it('is on by default, can be turned off from its panel and is remembered', () => {
    localStorage.removeItem('fmg.levelDrain');
    const a = setup();
    expect(a.tools.levelDrain).toBe(true);
    a.tools.setTool('level');
    const cb = document.querySelector<HTMLInputElement>('.level-drain input')!;
    expect(cb.checked).toBe(true);
    cb.checked = false;
    cb.dispatchEvent(new Event('change'));
    expect(a.tools.levelDrain).toBe(false);
    expect(localStorage.getItem('fmg.levelDrain')).toBe('0');
    expect(setup().tools.levelDrain).toBe(false);
    localStorage.removeItem('fmg.levelDrain');
  });
});

describe('moving a generated decoration', () => {
  it('opens its card on a click and changes nothing', () => {
    const { doc, tools, fire, picked } = setup();
    tools.setTool('select');
    fire('pointerdown', 120, 80);
    fire('pointerup', 120, 80);
    expect(picked).toEqual(['windmill,30,20']);
    expect(doc.undoLabel).toBeUndefined();
  });

  it('moves it with one undo step, and undo puts it back', () => {
    const { doc, tools, fire, picked, toasts } = setup();
    tools.setTool('select');
    fire('pointerdown', 120, 80);
    const [lx, ly] = landPoint();
    for (let i = 1; i <= 6; i++) fire('pointermove', 120 + ((lx - 120) * i) / 6, 80 + ((ly - 80) * i) / 6);
    fire('pointerup', lx, ly);
    expect(picked).toEqual([]);
    expect(toasts).toEqual([]);
    expect(doc.undoLabel).toBe('Move windmill');
    expect(doc.world.notes?.decor).toEqual([{ kind: 'windmill', ox: 30, oy: 20, x: lx / 4, y: ly / 4, v: 1 }]);
    doc.undo();
    expect(doc.world.notes?.decor ?? []).toHaveLength(0);
  });

  it('does not drop a windmill into the sea, and says why', () => {
    const { doc, tools, fire, toasts } = setup();
    tools.setTool('select');
    const W = world.params.width;
    let sea: [number, number] | null = null;
    for (let y = 2; y < world.params.height - 2 && !sea; y++) for (let x = 2; x < W - 2; x++) if (world.hydro.water[y * W + x] !== 0) { sea = [x, y]; break; }
    fire('pointerdown', 120, 80);
    for (let i = 1; i <= 6; i++) fire('pointermove', 120 + ((sea![0] * 4 - 120) * i) / 6, 80 + ((sea![1] * 4 - 80) * i) / 6);
    fire('pointerup', sea![0] * 4, sea![1] * 4);
    expect(doc.undoLabel).toBeUndefined();
    expect(toasts.join()).toMatch(/dry land/);
  });

  it('does not drop it where a name or a town would hide it, and says why', () => {
    const { doc, renderer, tools, fire, toasts } = setup();
    (renderer as unknown as { hidden: boolean }).hidden = true;
    tools.setTool('select');
    const [lx, ly] = landPoint();
    fire('pointerdown', 120, 80);
    for (let i = 1; i <= 6; i++) fire('pointermove', 120 + ((lx - 120) * i) / 6, 80 + ((ly - 80) * i) / 6);
    fire('pointerup', lx, ly);
    expect(doc.undoLabel).toBeUndefined();
    expect(toasts.join()).toMatch(/in the way/);
  });
});
