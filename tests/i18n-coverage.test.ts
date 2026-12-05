// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MapDoc } from '../src/edit/history';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { domainName, leaderLine } from '../src/gen/houses';
import { generateWorld } from '../src/gen/world';
import { setLang } from '../src/i18n';
import { translateTree } from '../src/i18n/dom';
import type { Renderer } from '../src/render/renderer';
import { VINTAGE } from '../src/render/style';
import { buildHelp, GUIDE_STEPS, runGuide } from '../src/ui/help';
import { Inspector } from '../src/ui/inspector';
import { TOOLS, Tools, type ToolHost } from '../src/ui/tools';
import { createTuningPanel } from '../src/ui/tuning-panel';

(globalThis as { Path2D?: unknown }).Path2D ??= class {
  rect(): void {}
};

const world = generateWorld({ ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 192, height: 128 });

/** Latin words that stay as they are in a Thai page: keys, units, file kinds. */
const KEEP = /\b(?:Ctrl|Shift|Alt|Esc|Enter|Space|Delete|Backspace|Tab|PNG|PDF|JSON|dpi|px|km|mm|cm|ISO|A[2-4]|WASD|Cinzel|glhts|Glantusk|Heights|IM|Fell|English|Alegreya|Sans|fmg|json|bit|MB|SELECT|INPUT|TEXTAREA)\b/g;

/** The names a world holds are data, not interface: in a card they stay as they are. */
function namesOf(w: typeof world): string[] {
  const p = w.political;
  const out: string[] = [...p.settlements.map((s) => s.name), ...p.kingdoms.map((k) => k.name)];
  for (const h of p.houses ?? []) {
    const k = p.kingdoms[h.kingdom];
    const seat = p.settlements.find((s) => s.id === h.seat);
    out.push(h.name, h.leader, domainName(k, h, seat), leaderLine(k, h));
  }
  return [...new Set(out)].filter((n) => n.length > 2).sort((a, b) => b.length - a.length);
}
const NAMES = namesOf(world);
const stripNames = (s: string) => NAMES.reduce((t, n) => t.split(n).join(' '), s);

/** Every text and attribute a person would read in `root` that still has English words in it. */
function english(root: Node): string[] {
  const found = new Set<string>();
  const check = (s: string | null | undefined) => {
    const t = stripNames(s ?? '').replace(KEEP, '').replace(/\{\d+\}/g, '');
    if (/[A-Za-z]{3,}/.test(t)) found.add((s ?? '').trim());
  };
  const walk = (n: Node): void => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) check((c as Text).data);
      else if (c.nodeType === 1) {
        const el = c as Element;
        if (el.getAttribute('translate') === 'no') continue;
        for (const a of ['title', 'placeholder', 'aria-label', 'alt']) check(el.getAttribute(a));
        if (!['SCRIPT', 'STYLE', 'CANVAS', 'TEXTAREA'].includes(el.tagName)) walk(el);
      }
    }
  };
  walk(root);
  return [...found].filter(Boolean);
}

const listing = new Set<string>();
function expectThai(root: Node, where: string): void {
  translateTree(root);
  const left = english(root);
  // FMG_LIST=1 collects every gap in one run instead of stopping at the first card.
  if (process.env.FMG_LIST) left.forEach((l) => listing.add(l));
  else expect(left, `English left in ${where}`).toEqual([]);
}

beforeAll(() => setLang('th'));
afterAll(() => {
  setLang('en');
  if (listing.size) console.log('GAPS\n' + [...listing].join('\n'));
});

describe('the Thai page has no English left', () => {
  it('the panel, header and footer (index.html)', () => {
    const html = readFileSync('index.html', 'utf8');
    document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script'));
    // The selects that main.ts fills in.
    expectThai(document.body, 'index.html');
  });

  it('the help page and the tour steps', () => {
    const dialog = document.createElement('dialog');
    document.body.replaceChildren(dialog);
    buildHelp(dialog, () => {});
    expectThai(dialog, 'help');
  });

  it('every step of the tour', () => {
    const card = document.createElement('div');
    document.body.replaceChildren(card);
    runGuide(card, () => {});
    for (let i = 0; i < GUIDE_STEPS.length; i++) {
      expectThai(card, `tour step ${i + 1}`);
      card.querySelector<HTMLButtonElement>('.btn-go')!.click();
    }
  });

  it('the Re-roll tuning strip', () => {
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    createTuningPanel(host, () => {});
    expectThai(host, 'tuning panel');
  });

  describe('tools', () => {
    const toolbar = document.createElement('div');
    const options = document.createElement('div');
    function setup() {
      const wrap = document.createElement('div');
      wrap.id = 'wrap';
      wrap.append(toolbar, options);
      document.body.replaceChildren(wrap);
      const canvas = document.createElement('canvas');
      const renderer = { canvas, camera: { x: 0, y: 0, zoom: 4 }, style: VINTAGE, layers: {}, requestOverlay() {}, requestView() {}, requestDraw() {}, fitZoom: () => 4 } as unknown as Renderer;
      const doc = new MapDoc(structuredClone(world));
      const host: ToolHost = {
        doc, renderer, busy: (_t, fn) => void fn(), commitTerrain() {}, commitSketch() {}, isBusy: () => false, toast() {},
        inspectSettlement() {}, inspectKingdom() {}, inspectTitle() {}, inspectFeature() {}, inspectPin() {}, inspectText() {}, inspectDecor() {}, closeInspector() {},
        openSearch() {},
      };
      return new Tools(host, toolbar, options, () => {}, () => {});
    }
    it('the tool rail and the option strip of every tool', () => {
      const tools = setup();
      expectThai(toolbar, 'tool rail');
      for (const t of TOOLS) {
        tools.setTool(t.id);
        expectThai(options, `the options of ${t.id}`);
        expectThai(toolbar, `the rail with ${t.id} active`);
      }
    });
  });

  describe('cards', () => {
    function card() {
      const parent = document.createElement('div');
      parent.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1000, bottom: 700, width: 1000, height: 700, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
      const el = document.createElement('div');
      parent.append(el);
      document.body.replaceChildren(parent);
      const doc = new MapDoc(structuredClone(world));
      const renderer = { camera: { x: 0, y: 0, zoom: 4 }, style: VINTAGE, requestDraw() {}, requestOverlay() {}, highlight: -1, highlightNote: null, highlightDecor: null } as unknown as Renderer;
      const inspector = new Inspector(el, doc, renderer);
      return { el, doc, inspector };
    }
    it('a town, a capital and a fort', () => {
      const { el, doc, inspector } = card();
      for (const kind of ['capital', 'town', 'village', 'fort'] as const) {
        const s = doc.world.political.settlements.find((x) => x.kind === kind);
        if (!s) continue;
        inspector.settlement(s.id, 100, 100);
        expectThai(el, `the ${kind} card`);
      }
    });
    it('a realm and a house', () => {
      const { el, doc, inspector } = card();
      const k = doc.world.political.kingdoms[0];
      inspector.kingdom(k.id, 100, 100);
      expectThai(el, 'the realm card');
      const h = doc.world.political.houses!.find((x) => x.kingdom === k.id)!;
      inspector.house(h.id, 100, 100);
      expectThai(el, 'the house card');
    });
  });
});
