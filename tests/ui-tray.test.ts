// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { MapDoc } from '../src/edit/history';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { generateWorld } from '../src/gen/world';
import type { Renderer } from '../src/render/renderer';
import { VINTAGE } from '../src/render/style';
import { TOOL_GROUPS, TOOLS, Tools, type ToolHost } from '../src/ui/tools';

const world = generateWorld({ ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 96, height: 64 });

function setup() {
  document.body.replaceChildren();
  const wrap = document.createElement('div');
  const toolbar = document.createElement('div');
  const options = document.createElement('div');
  wrap.append(toolbar, options);
  document.body.append(wrap);
  const canvas = document.createElement('canvas');
  const renderer = { canvas, camera: { x: 0, y: 0, zoom: 4 }, style: VINTAGE, layers: {}, requestOverlay() {}, requestView() {}, requestDraw() {}, fitZoom: () => 4 } as unknown as Renderer;
  const doc = new MapDoc(structuredClone(world));
  const host: ToolHost = {
    doc, renderer, busy: (_t, fn) => void fn(), commitTerrain() {}, commitSketch() {}, isBusy: () => false, toast() {},
    inspectSettlement() {}, inspectKingdom() {}, inspectTitle() {}, inspectFeature() {}, inspectPin() {}, inspectText() {}, inspectDecor() {}, closeInspector() {},
    openSearch() {},
  };
  const tools = new Tools(host, toolbar, options, () => {}, () => {});
  const tray = document.getElementById('rail-tray')!;
  return { tools, toolbar, tray, options };
}

describe('the phone tool tray', () => {
  it('has a named chip for each group and every tool can be reached through one', () => {
    const { toolbar, tray } = setup();
    const chips = [...toolbar.querySelectorAll<HTMLButtonElement>('.rail-chip')];
    expect(chips.map((c) => c.textContent)).toEqual(TOOL_GROUPS.map((g) => g.name));
    expect(tray.hidden).toBe(true);
    for (const t of TOOLS.filter((x) => x.group !== 'select')) {
      const chip = chips.find((c) => c.dataset.group === t.group)!;
      chip.click();
      expect(tray.hidden).toBe(false);
      const btn = tray.querySelector<HTMLButtonElement>(`[data-tool="${t.id}"]`);
      expect(btn, t.id).toBeTruthy();
      // Touch has no hover: the name is written on the button.
      expect(btn!.textContent).toContain(t.name);
      chip.click();
      expect(tray.hidden).toBe(true);
    }
  });

  it('closes when a tool is picked, and the tool takes effect', () => {
    const { tools, toolbar, tray } = setup();
    toolbar.querySelector<HTMLButtonElement>('.rail-chip[data-group=water]')!.click();
    expect(toolbar.querySelector('.rail-chip[data-group=water]')!.getAttribute('aria-expanded')).toBe('true');
    tray.querySelector<HTMLButtonElement>('[data-tool=river]')!.click();
    expect(tray.hidden).toBe(true);
    expect(toolbar.querySelector('.rail-chip[data-group=water]')!.getAttribute('aria-expanded')).toBe('false');
    expect(tools.hooks).toBeTruthy();
    expect(toolbar.querySelector('.rail-chip[data-group=water]')!.classList.contains('active')).toBe(true);
    expect(toolbar.querySelector('.rail-chip[data-group=terrain]')!.classList.contains('active')).toBe(false);
  });

  it('marks the tool in use, shows one group at a time, and keeps undo and redo outside the groups', () => {
    const { toolbar, tray } = setup();
    toolbar.querySelector<HTMLButtonElement>('.rail-chip[data-group=terrain]')!.click();
    toolbar.querySelector<HTMLButtonElement>('.rail-chip[data-group=notes]')!.click();
    const ids = [...tray.querySelectorAll<HTMLElement>('[data-tool]')].map((b) => b.dataset.tool);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids).toEqual(TOOLS.filter((t) => t.group === 'notes').map((t) => t.id));
    expect(toolbar.querySelector('.rail-foot')!.querySelectorAll('button')).toHaveLength(2);
    expect(toolbar.querySelector('.rail-chips')!.contains(toolbar.querySelector('.rail-foot'))).toBe(false);
  });
});
