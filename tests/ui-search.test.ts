// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { generateWorld } from '../src/gen/world';
import type { Renderer } from '../src/render/renderer';
import { PlaceSearch } from '../src/ui/search';

const world = generateWorld({ ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 192, height: 128 });

function setup() {
  document.body.replaceChildren();
  const el = document.createElement('div');
  el.hidden = true;
  document.body.append(el);
  const flights: [number, number, number][] = [];
  const marks: [number, number][] = [];
  const renderer = {
    features: null,
    realmShapes: () => [],
    fiefShapes: () => [],
    zoomForSpan: (span: number) => 400 / span,
    flyTo: (x: number, y: number, z: number) => flights.push([x, y, z]),
    markPlace: (x: number, y: number) => marks.push([x, y]),
  } as unknown as Renderer;
  const opened: boolean[] = [];
  const search = new PlaceSearch(el, { renderer, world: () => world, onOpenChange: (o) => opened.push(o) });
  const input = el.querySelector('input')!;
  const type = (v: string) => {
    input.value = v;
    input.dispatchEvent(new Event('input'));
  };
  const key = (k: string) => input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  return { el, search, input, type, key, flights, marks, opened };
}

describe('the find-a-place box', () => {
  it('lists matches as you type and flies to the one chosen with the keyboard', () => {
    const { el, search, type, key, flights, marks, opened } = setup();
    search.open();
    expect(el.hidden).toBe(false);
    expect(opened).toEqual([true]);
    const towns = world.political.settlements.filter((s) => s.kind !== 'village');
    const target = towns[3];
    type(target.name);
    const items = el.querySelectorAll('li[role=option]');
    expect(items.length).toBeGreaterThan(0);
    expect(items[0].textContent).toContain(target.name);
    expect(items[0].getAttribute('aria-selected')).toBe('true');
    key('Enter');
    expect(flights).toHaveLength(1);
    expect(flights[0].slice(0, 2)).toEqual([target.x, target.y]);
    expect(marks[0]).toEqual([target.x, target.y]);
    // Choosing closes the box.
    expect(el.hidden).toBe(true);
    expect(opened).toEqual([true, false]);
  });

  it('moves through the list with the arrow keys, and Esc closes without moving the map', () => {
    const { el, search, type, key, flights } = setup();
    search.open();
    type('ar');
    const n = el.querySelectorAll('li').length;
    expect(n).toBeGreaterThan(1);
    key('ArrowDown');
    expect(el.querySelectorAll('li')[1].getAttribute('aria-selected')).toBe('true');
    key('ArrowUp');
    key('ArrowUp');
    expect(el.querySelectorAll('li')[n - 1].getAttribute('aria-selected')).toBe('true');
    key('Escape');
    expect(el.hidden).toBe(true);
    expect(flights).toHaveLength(0);
  });

  it('says so when nothing matches', () => {
    const { el, search, type } = setup();
    search.open();
    type('zzqqxx');
    expect(el.querySelectorAll('li')).toHaveLength(0);
    expect(el.textContent).toContain('Nothing on this map is called');
  });

  it('sees a rename after the map changes', () => {
    const { el, search, type } = setup();
    search.open();
    const s = world.political.settlements[0];
    const old = s.name;
    s.name = 'Quillmarsh';
    search.invalidate();
    type('quillm');
    expect(el.querySelector('li')?.textContent).toContain('Quillmarsh');
    s.name = old;
  });
});
