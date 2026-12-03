// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { MapDoc } from '../src/edit/history';
import { CULTURES } from '../src/gen/names';
import { DEFAULT_PARAMS } from '../src/gen/params';
import {
  defaultGovernment,
  GOV_NAME_FORM,
  GOVERNMENT_GROUPS,
  GOVERNMENT_IDS,
  GOVERNMENTS,
  governmentOf,
  nameForGovernment,
  nameLooksGenerated,
  realmCore,
} from '../src/gen/realm-info';
import { generateWorld } from '../src/gen/world';
import { deserializeProject, serializeProject } from '../src/io/project';
import type { Renderer } from '../src/render/renderer';
import { Inspector } from '../src/ui/inspector';

const world = generateWorld({ ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 96, height: 64 });

describe('governments', () => {
  it('has Kingdom (apart from Monarchy), Queendom and the fantasy governments', () => {
    for (const id of ['monarchy', 'kingdom', 'queendom', 'magocracy', 'elvenCourt', 'dwarvenHolds', 'necrocracy', 'dragonDominion', 'freeCities', 'tribalConfederation']) {
      expect(GOVERNMENT_IDS).toContain(id);
    }
    expect(GOVERNMENTS.kingdom).toBe('Kingdom');
    expect(GOVERNMENTS.queendom).toBe('Queendom');
    expect(GOVERNMENTS.monarchy).not.toBe(GOVERNMENTS.kingdom);
  });

  it('lists every government in exactly one group, in the five groups asked for', () => {
    const ids = GOVERNMENT_GROUPS.flatMap((g) => g.ids);
    expect([...ids].sort()).toEqual([...GOVERNMENT_IDS].sort());
    expect(new Set(ids).size).toBe(ids.length);
    expect(GOVERNMENT_GROUPS.map((g) => g.title)).toEqual(['Kings & emperors', 'Republics & councils', 'Faith', 'Tribes & warlords', 'Fantasy']);
    const fantasy = GOVERNMENT_GROUPS.find((g) => g.title === 'Fantasy')!.ids;
    expect(fantasy).toEqual(expect.arrayContaining(['magocracy', 'elvenCourt', 'dwarvenHolds', 'necrocracy', 'dragonDominion']));
  });

  it('reads the government from a name written in its own form', () => {
    for (const g of GOVERNMENT_IDS) {
      expect(defaultGovernment({ name: nameForGovernment('Line', g), culture: 'saxon' }), g).toBe(g);
    }
    expect(defaultGovernment({ name: 'Kingdom of Line', culture: 'saxon' })).toBe('kingdom');
    // A choice the user saved always wins, and an old "monarchy" stays one.
    expect(governmentOf({ name: 'Kingdom of Line', culture: 'saxon', government: 'monarchy' })).toBe('monarchy');
  });
});

describe('Update name to match', () => {
  it('writes the examples of the brief', () => {
    expect(nameForGovernment('Line', 'empire')).toBe('Empire of Line');
    expect(nameForGovernment('Line', 'kingdom')).toBe('Kingdom of Line');
    expect(nameForGovernment('Line', 'queendom')).toBe('Queendom of Line');
    expect(nameForGovernment('Empire of Line', 'kingdom')).toBe('Kingdom of Line');
    expect(nameForGovernment('Line Clans', 'dragonDominion')).toBe('Dragon Dominion of Line');
    expect(nameForGovernment('Kingdom of Line', 'clans')).toBe('Line Clans');
  });

  it('finds the bare name inside every form the generator writes', () => {
    for (const c of CULTURES) {
      for (const pattern of c.states) {
        const name = pattern.replace('{n}', 'Varmund');
        const { core, known } = realmCore(name);
        expect(core, name).toBe('Varmund');
        expect(known, name).toBe(true);
      }
    }
  });

  it('goes through every government and back without losing the name', () => {
    for (const a of GOVERNMENT_IDS) {
      for (const b of GOVERNMENT_IDS) {
        expect(realmCore(nameForGovernment(nameForGovernment('Line', a), b)).core, `${a}→${b}`).toBe('Line');
      }
    }
    for (const g of GOVERNMENT_IDS) expect(GOV_NAME_FORM[g].before || GOV_NAME_FORM[g].after).toBeTruthy();
  });

  it('treats a name of the generator\'s kind as generated, and the user\'s own as not', () => {
    expect(nameLooksGenerated({ name: 'Empire of Line' })).toBe(true);
    expect(nameLooksGenerated({ name: 'Line' })).toBe(true);
    expect(nameLooksGenerated({ name: 'The Silver Throne' })).toBe(false);
    expect(nameLooksGenerated({ name: 'Empire of Line', nameEdited: true })).toBe(false);
  });
});

/** An inspector card on a copy of the test world; returns the card, the doc and the realm to edit. */
function cardFor(mutate?: (w: typeof world) => void) {
  document.body.replaceChildren();
  const parent = document.createElement('div');
  parent.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1000, bottom: 700, width: 1000, height: 700, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  const el = document.createElement('div');
  parent.append(el);
  document.body.append(parent);
  const w = structuredClone(world);
  const k = w.political.kingdoms[0];
  k.name = 'Empire of Line';
  delete k.government;
  mutate?.(w);
  const doc = new MapDoc(w);
  const renderer = {
    camera: { x: 0, y: 0, zoom: 4 },
    style: { id: 'vivid', political: { palette: ['#a00', '#0a0', '#00a'] } },
    requestDraw() {},
    requestOverlay() {},
    highlight: -1,
    highlightNote: null,
    highlightDecor: null,
  } as unknown as Renderer;
  const inspector = new Inspector(el, doc, renderer);
  // The page redraws the card after every change (see main.ts).
  doc.onChange(() => inspector.refresh());
  inspector.kingdom(0, 100, 100);
  return { el, doc, inspector, k: () => doc.world.political.kingdoms[0] };
}

function pick(el: HTMLElement, value: string): void {
  const sel = el.querySelector<HTMLSelectElement>('.gov-field select')!;
  sel.value = value;
  sel.dispatchEvent(new Event('change'));
}

describe('the government field on the realm card', () => {
  it('is grouped, and a generated name follows the government in one undo step', () => {
    const { el, doc, k } = cardFor();
    const groups = [...el.querySelectorAll('.gov-field optgroup')].map((g) => g.getAttribute('label'));
    expect(groups).toEqual(['Kings & emperors', 'Republics & councils', 'Faith', 'Tribes & warlords', 'Fantasy']);
    pick(el, 'kingdom');
    expect(k().government).toBe('kingdom');
    expect(k().name).toBe('Kingdom of Line');
    expect(k().nameEdited).toBeUndefined(); // the app renamed it, not the user
    doc.undo();
    expect(k().name).toBe('Empire of Line');
    expect(k().government).toBeUndefined();
  });

  it('asks before touching a name the user typed, and keeps it when they decline', () => {
    const { el, doc, k } = cardFor((w) => {
      w.political.kingdoms[0].name = 'The Silver Throne';
      w.political.kingdoms[0].nameEdited = true;
    });
    pick(el, 'queendom');
    expect(k().government).toBe('queendom');
    expect(k().name).toBe('The Silver Throne');
    const ask = el.querySelector('.gov-ask');
    expect(ask?.textContent).toContain('Queendom of The Silver Throne');
    const keep = [...ask!.querySelectorAll('button')].find((b) => b.textContent === 'Keep my name')!;
    keep.click();
    expect(el.querySelector('.gov-ask')).toBeNull();
    expect(k().name).toBe('The Silver Throne');
    // Asking again and accepting renames, as its own undo step.
    pick(el, 'empire');
    [...el.querySelectorAll('.gov-ask button')].find((b) => b.textContent === 'Rename')!.dispatchEvent(new Event('click'));
    expect(k().name).toBe('Empire of The Silver Throne');
    doc.undo();
    expect(k().name).toBe('The Silver Throne');
    expect(k().government).toBe('empire');
  });

  it('leaves the name alone when "Update name to match" is off', () => {
    const { el, k } = cardFor();
    const cb = el.querySelector<HTMLInputElement>('.gov-match input')!;
    cb.checked = false;
    cb.dispatchEvent(new Event('change'));
    pick(el, 'republic');
    expect(k().government).toBe('republic');
    expect(k().name).toBe('Empire of Line');
    expect(el.querySelector('.gov-ask')).toBeNull();
  });

  it('typing a name marks it as the user\'s own; the dice does not', () => {
    const { el, k } = cardFor();
    const input = el.querySelector<HTMLInputElement>('.realm-head input[type=text]')!;
    input.value = 'Home of the Free';
    input.dispatchEvent(new Event('change'));
    expect(k().name).toBe('Home of the Free');
    expect(k().nameEdited).toBe(true);
    const c2 = cardFor();
    c2.el.querySelector<HTMLButtonElement>('.realm-head .btn-icon')!.click();
    expect(c2.k().name).not.toBe('Empire of Line');
    expect(c2.k().nameEdited).toBeUndefined();
  });
});

describe('project files and the name mark', () => {
  it('saves and loads nameEdited and a new government, and old files without them still open', async () => {
    const w = structuredClone(world);
    w.political.kingdoms[0].nameEdited = true;
    w.political.kingdoms[0].government = 'dragonDominion';
    const back = await deserializeProject(JSON.parse(JSON.stringify(await serializeProject(w))));
    expect(back.world.political.kingdoms[0].nameEdited).toBe(true);
    expect(back.world.political.kingdoms[0].government).toBe('dragonDominion');
    const old = JSON.parse(JSON.stringify(await serializeProject(structuredClone(world))));
    for (const k of old.kingdoms) {
      delete k.nameEdited;
      k.government = 'monarchy';
    }
    const loaded = await deserializeProject(old);
    expect(loaded.world.political.kingdoms[0].government).toBe('monarchy');
    expect(loaded.world.political.kingdoms[0].nameEdited).toBeUndefined();
  });
});
