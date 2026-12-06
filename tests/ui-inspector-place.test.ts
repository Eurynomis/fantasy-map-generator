// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { MapDoc } from '../src/edit/history';
import { addText, notesOf } from '../src/gen/notes';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { generateWorld } from '../src/gen/world';
import type { Renderer } from '../src/render/renderer';
import { VINTAGE } from '../src/render/style';
import { Inspector } from '../src/ui/inspector';

(globalThis as { Path2D?: unknown }).Path2D ??= class {
  rect(): void {}
};

const world = generateWorld({ ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 96, height: 64 });
const bigWorld = generateWorld({ ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 192, height: 128 });

/** A card in a 1000 × 700 map area, 300 × 200 px, with the camera at 4 px per cell. */
function setup(curve: [number, number][], w = world) {
  document.body.replaceChildren();
  const parent = document.createElement('div');
  parent.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1000, bottom: 700, width: 1000, height: 700, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  const el = document.createElement('div');
  Object.defineProperty(el, 'offsetWidth', { value: 300 });
  Object.defineProperty(el, 'offsetHeight', { value: 200, configurable: true });
  parent.append(el);
  document.body.append(parent);
  const doc = new MapDoc(structuredClone(w));
  doc.begin();
  const t = addText(notesOf(doc.world), curve)!;
  doc.commit('Add area name', { kind: 'meta' });
  const renderer = { camera: { x: 0, y: 0, zoom: 4 }, requestDraw() {}, requestOverlay() {}, highlight: -1, highlightNote: null, highlightDecor: null, style: VINTAGE } as unknown as Renderer;
  const inspector = new Inspector(el, doc, renderer);
  return { el, inspector, t };
}

const box = (el: HTMLElement) => {
  const x = parseFloat(el.style.left);
  const y = parseFloat(el.style.top);
  return { x0: x, y0: y, x1: x + 300, y1: y + 200 };
};

describe('card beside an area name', () => {
  it('never covers the name or its grips, wherever the name is', () => {
    // Curves (cells) in the middle, left, right, top and bottom of a 250 × 175 cell-wide view.
    const curves: [number, number][][] = [
      [[100, 80], [150, 82], [200, 80]],
      [[8, 40], [40, 42], [70, 40]],
      [[170, 120], [200, 122], [235, 120]],
      [[100, 8], [150, 10], [200, 8]],
      [[100, 165], [150, 163], [200, 165]],
    ];
    for (const curve of curves) {
      const { el, inspector, t } = setup(curve);
      // Where the click landed: right on the name, the worst case for a card that follows the pointer.
      inspector.text(t.id, curve[1][0] * 4, curve[1][1] * 4);
      const c = box(el);
      const xs = curve.map((p) => p[0] * 4);
      const ys = curve.map((p) => p[1] * 4);
      const overlaps = c.x0 < Math.max(...xs) && c.x1 > Math.min(...xs) && c.y0 < Math.max(...ys) && c.y1 > Math.min(...ys);
      expect(overlaps, JSON.stringify(curve)).toBe(false);
      expect(c.x0).toBeGreaterThanOrEqual(8);
      expect(c.y0).toBeGreaterThanOrEqual(8);
      expect(c.x1).toBeLessThanOrEqual(1000);
      expect(c.y1).toBeLessThanOrEqual(700);
    }
  });
});

describe('card and the panel toggle (phones)', () => {
  const rect = (l: number, t: number, w: number, h: number) => ({ left: l, top: t, right: l + w, bottom: t + h, width: w, height: h, x: l, y: t, toJSON: () => ({}) }) as DOMRect;

  /** A 390 × 700 phone viewport with the panel toggle, 26 × 44 px, at its top left corner. */
  function phone() {
    const s = setup([[100, 80], [150, 82], [200, 80]], bigWorld);
    const parent = s.el.parentElement!;
    parent.getBoundingClientRect = () => rect(0, 0, 390, 700);
    const btn = document.createElement('button');
    btn.id = 'btn-panel';
    btn.getBoundingClientRect = () => rect(0, 14, 26, 44);
    document.body.append(btn);
    return s;
  }
  const overlapsToggle = (el: HTMLElement) => {
    const x = parseFloat(el.style.left);
    const y = parseFloat(el.style.top);
    return x < 26 && x + 300 > 0 && y < 58 && y + 200 > 14;
  };

  it('a realm card opened near the top left corner does not sit under the toggle', () => {
    const { el, inspector } = phone();
    inspector.kingdom(bigWorld.political.kingdoms[0].id, 5, 20);
    expect(overlapsToggle(el)).toBe(false);
    expect(parseFloat(el.style.left) + 300).toBeLessThanOrEqual(390);
  });

  it('a card elsewhere is left where it was', () => {
    const { el, inspector } = phone();
    inspector.kingdom(bigWorld.political.kingdoms[0].id, 60, 300);
    expect(parseFloat(el.style.left)).toBe(76);
    expect(parseFloat(el.style.top)).toBe(280);
  });

  it('on a narrower screen the card goes below the toggle instead', () => {
    const { el, inspector } = phone();
    el.parentElement!.getBoundingClientRect = () => rect(0, 0, 320, 700);
    inspector.kingdom(bigWorld.political.kingdoms[0].id, 5, 20);
    expect(overlapsToggle(el)).toBe(false);
  });

  it('a tall card on a very narrow screen goes below the toggle and is shortened to fit', () => {
    const { el, inspector } = phone();
    el.parentElement!.getBoundingClientRect = () => rect(0, 0, 320, 700);
    Object.defineProperty(el, 'offsetHeight', { value: 684 });
    inspector.kingdom(bigWorld.political.kingdoms[0].id, 5, 20);
    expect(parseFloat(el.style.top)).toBeGreaterThanOrEqual(58);
    expect(parseFloat(el.style.top) + parseFloat(el.style.maxHeight)).toBeLessThanOrEqual(700 - 8);
  });
});
