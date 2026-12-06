import { t } from '../i18n';
import { TOOL_GROUPS, TOOLS } from './tools';

/**
 * The help dialog (every tool and shortcut) and the short first-run guide.
 * Both are built from the tool catalogue, so a new tool shows up in them by itself.
 */

/** Shortcuts that are not tools. */
export const GENERAL_KEYS: [string, string][] = [
  ['G', 'Generate a new world'],
  ['Ctrl+Z', 'Undo'],
  ['Ctrl+Shift+Z or Ctrl+Y', 'Redo'],
  ['Ctrl+S', 'Keep the map in My maps now'],
  ['O', 'My maps: open, rename, copy or delete your maps'],
  ['F', 'Map colour: switch between Realms, Fiefs and Off'],
  ['Ctrl+F or /', 'Find a place by name and fly there'],
  ['Delete', 'Remove the selected town, pin or area name'],
  ['Esc', 'Close a card, or go back to Select'],
  ['[ and ]', 'Smaller or bigger brush'],
  ['Alt+click', 'Pick a height (Level ground)'],
  ['Space+drag', 'Pan with any tool'],
  ['Wheel, + and −', 'Zoom'],
  ['Arrow keys', 'Pan'],
  ['0', 'Fit the map to the screen'],
  ['?', 'This help'],
];

/** Short explanations of the features that are not tools (shown in the help, under the shortcuts). */
export const HELP_TOPICS: [string, string][] = [
  ['Find a place', 'Press Ctrl+F or / (or the magnifier at the top of the tool rail) and type part of a name: towns, realms, noble houses, fiefs, mountain ranges, woods, seas, pins and area names are all listed, best match first. Letters in order also match (“glhts” finds Glantusk Heights). Choose one and the map flies there and rings it.'],
  ['Realm and town cards', 'Click a realm’s name or a town to see its card: coat of arms, government, estimated population, capital, notes; a town’s role and population. Change anything there; each change is one undo step and is saved with the map. The Coats of arms layer shows or hides the small arms beside realm names.'],
  ['Governments', 'In a realm’s card, Government is a grouped list: kings and emperors (Kingdom, Queendom, Empire…), republics and councils, faith, tribes and warlords, and fantasy rulers (Magocracy, Elven High Court, Dwarven Holds, Necrocracy, Dragon Dominion…). With “Update name to match” ticked, a generated name follows the choice (Line + Empire → “Empire of Line”); if you typed the name yourself, the card asks before changing it.'],
  ['Noble houses and fiefs', 'Each realm is divided into a few fiefs, each held by a noble house (the royal house holds the land round the capital). Fiefs show as thin dashed lines inside the realm and, zoomed in, as small names; the Fiefs layer switches both off. Click a fief name, or a house in the realm’s card, to open the house: change its name, head, rank, fief name, colour, arms and notes, or dissolve it; a house in the card or in the search results flies there too. A town’s card shows its fief and can move the town to another fief. To redraw borders, choose Paint realm and switch to Fiefs: pick a realm, then a house, and drag (only that realm’s land is painted; Reset fief borders undoes the painting). Find a place also finds houses and fiefs.'],
  ['Map colour (F)', 'Press F to cycle the colour wash of the map, or choose it under Layers → Map colour: Realms (colour by realm), Fiefs (each fief a different shade of its realm’s colour, so neighbouring fiefs are easy to tell apart) and Off. The realm border band stays in every mode. In Fiefs mode, point at a fief for its name, house, rank, realm and size, and click it (or tap it) to fly there, light its outline and open its house.'],
  ['Ranks and fief weight', 'A noble house has one of five ranks, heaviest fief first: Duke, Marquess, Count, Viscount, Baron (the titles follow the realm’s government). An automatic rank comes from the fief’s weight: 40% its land, 30% its people and 30% its towns (a village counts for less than a town; a fort only marks the border). Among a realm’s houses about a fifth, the heaviest, are Dukes, then Counts, Viscounts and, lightest, Barons; a Count whose fief borders another realm or holds a fort is a Marquess (the march). The royal house stands above them all. Choose a rank in a house’s card and it is never changed again; “Automatic (by size)” hands it back. In a realm’s card, Set all ranks to automatic does that for every house of the realm at once and works the ranks out again from the weights (one undo step). “+ Add house” carves a new fief out of the realm’s biggest fief that still has a free town and seats the house in that town; a realm holds as many houses as its land and towns allow.'],
  ['Roles of places', 'Every town has a role: Seat of the realm, Harbour, Fortress, Market town, Farming town, Mining town, Fishing village, Holy site or Seat of a noble house. It is read from where the town stands until you choose one in its card (the automatic one is marked “(auto)”). In the panel, the chips above the Realms list filter by role: pick one to see every place with that role, grouped by realm (click a place to fly there and open its card); All goes back to the realms. Find a place also searches by role: type “harbour” or “mining” and the places with that role are listed too, below any name that matches as well.'],
  ['Names and languages', 'In a realm’s card, open Names: pick the language its new places are named in, or paste your own list of names. Use the list in order, or as a model for new names that sound like it. “Rename its places” renames every town, village and fort of the realm at once (one undo step). The dice beside any name suggests one in the realm’s language.'],
  ['Printing', 'Save and export → Print (PDF): choose A4, A3 or A2, landscape or portrait, and a white margin. The map is drawn again at 300 dpi to fill the sheet and saved as a one-page PDF. Print it at 100% (“actual size”), not “fit to page”.'],
  ['Tools on a phone', 'On a small screen the tool bar shows Select, Find and one chip per group of tools. Tap a group to open a tray of its tools with their names, tap a tool to use it; the group stays lit while one of its tools is active.'],
  ['Reshaping an area name', 'Click an area name (Select tool) and round dots appear along its curve. Drag a dot to bend the name there; the rest of the curve stays as you drew it. One drag is one undo step.'],
  ['Moving decorations', 'With the Select tool, click a windmill, church, tower, ruin, ship or sea serpent to delete it, or drag it to move it (windmills stay on land, ships on water). Each is one undo step; a moved one has a Put back button.'],
  ['Level ground and lakes', 'The Level tool (E) has a Dig a drainage channel option, on by default. On: ground levelled lower than its surroundings gets a narrow outlet, so the water runs off as a river. Off: no channel is cut and the flat fills into a lake. The choice is remembered in this browser.'],
  ['My maps', 'Opening a seed link, or generating with settings you already used, opens the kept map if it was never edited, instead of adding a copy. Every map you edit is kept in this browser as you work, each in its own place: generating or opening another map never overwrites one. Press O (or My maps in the panel) to open, rename, copy or delete them. Download a project file to back a map up or move it to another computer.'],
];

export function buildHelp(dialog: HTMLDialogElement, onGuide: () => void): void {
  dialog.replaceChildren();
  const head = document.createElement('header');
  const h = document.createElement('h2');
  h.textContent = 'Tools and shortcuts';
  const close = document.createElement('button');
  close.className = 'close';
  close.textContent = '×';
  close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', () => dialog.close());
  head.append(h, close);
  dialog.append(head);

  const body = document.createElement('div');
  body.className = 'help-body';
  const toolCol = document.createElement('div');
  const groups = [{ id: 'select', name: 'Select', title: '' }, ...TOOL_GROUPS];
  for (const g of groups) {
    const list = TOOLS.filter((t) => t.group === g.id);
    if (!list.length) continue;
    const h3 = document.createElement('h3');
    // "Terrain: shape the land"; a title that already starts with the name stands alone.
    h3.textContent = !g.title ? g.name : g.title.toLowerCase().startsWith(g.name.toLowerCase()) ? g.title : `${g.name}: ${g.title.toLowerCase()}`;
    const dl = document.createElement('dl');
    for (const t of list) {
      const dt = document.createElement('dt');
      const k = document.createElement('kbd');
      k.textContent = t.key;
      dt.append(k, ` ${t.name}`);
      const dd = document.createElement('dd');
      dd.textContent = t.desc;
      dl.append(dt, dd);
    }
    toolCol.append(h3, dl);
  }
  const keyCol = document.createElement('div');
  const h3 = document.createElement('h3');
  h3.textContent = 'Everywhere';
  const table = document.createElement('dl');
  table.className = 'keys';
  for (const [k, what] of GENERAL_KEYS) {
    const dt = document.createElement('dt');
    for (const [i, part] of k.split(' or ').entries()) {
      if (i) dt.append(' or ');
      const kb = document.createElement('kbd');
      kb.textContent = part;
      dt.append(kb);
    }
    const dd = document.createElement('dd');
    dd.textContent = what;
    table.append(dt, dd);
  }
  const again = document.createElement('button');
  again.className = 'btn';
  again.textContent = 'Show the getting-started tour';
  again.addEventListener('click', () => {
    dialog.close();
    onGuide();
  });
  const h3b = document.createElement('h3');
  h3b.textContent = 'How things work';
  const topics = document.createElement('dl');
  topics.className = 'topics';
  for (const [name, what] of HELP_TOPICS) {
    const dt = document.createElement('dt');
    dt.textContent = name;
    const dd = document.createElement('dd');
    dd.textContent = what;
    topics.append(dt, dd);
  }
  keyCol.append(h3, table, h3b, topics, again);
  body.append(toolCol, keyCol);
  dialog.append(body);
}

// ------------------------------------------------------------------ first-run guide

export interface GuideStep {
  /** CSS selector of the thing the step points at. */
  target: string;
  title: string;
  text: string;
}

export const GUIDE_STEPS: GuideStep[] = [
  { target: '.lead', title: 'Make a world', text: 'Generate a new world, or start from a blank sea and sketch your own continents.' },
  { target: '#toolbar', title: 'Edit with the tools', text: 'Tools are grouped by what they change. Hover one to see its name, its key and what it does; press ? for the full list.' },
  { target: '#map', title: 'Click anything on the map', text: 'Click a town, a realm, a name or the title to rename or change it. Every edit can be undone.' },
  { target: '[data-section="export"] summary', title: 'Keep your work', text: 'The map is kept in this browser as you go. Save a project file to keep it for good, or download a PNG.' },
];

export const GUIDE_KEY = 'fmg.guide';

/** The guide shows once, until it is finished or skipped. */
export function shouldShowGuide(get: (key: string) => string | null): boolean {
  return get(GUIDE_KEY) !== 'done';
}

/**
 * Show the guide: a card beside each step's target, with Back, Next and Skip.
 * Finishing or skipping records it so it never shows again by itself.
 */
export function runGuide(card: HTMLElement, set: (key: string, value: string) => void): void {
  let i = 0;
  let ring: HTMLElement | null = null;
  const end = () => {
    card.hidden = true;
    ring?.remove();
    set(GUIDE_KEY, 'done');
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      end();
    }
  };
  document.addEventListener('keydown', onKey, true);
  const show = () => {
    const step = GUIDE_STEPS[i];
    card.replaceChildren();
    const count = document.createElement('p');
    count.className = 'guide-count';
    count.textContent = t('{0} of {1}', i + 1, GUIDE_STEPS.length);
    const h = document.createElement('h2');
    h.textContent = step.title;
    const p = document.createElement('p');
    p.textContent = step.text;
    const nav = document.createElement('div');
    nav.className = 'guide-nav';
    const skip = document.createElement('button');
    skip.className = 'btn-link';
    skip.textContent = 'Skip the tour';
    skip.addEventListener('click', end);
    nav.append(skip);
    if (i > 0) {
      const back = document.createElement('button');
      back.className = 'btn';
      back.textContent = 'Back';
      back.addEventListener('click', () => {
        i--;
        show();
      });
      nav.append(back);
    }
    const next = document.createElement('button');
    next.className = 'btn btn-go';
    next.textContent = i === GUIDE_STEPS.length - 1 ? 'Start mapping' : 'Next';
    next.addEventListener('click', () => {
      if (i === GUIDE_STEPS.length - 1) end();
      else {
        i++;
        show();
      }
    });
    nav.append(next);
    card.append(count, h, p, nav);
    card.hidden = false;
    // Point at the target: a ring round it, the card beside it (or below, if there is no room).
    const target = document.querySelector(step.target) as HTMLElement | null;
    // The card and the ring are fixed to the window (the target may be in the side panel).
    const host = { left: 0, top: 0, right: window.innerWidth, width: window.innerWidth, height: window.innerHeight };
    ring?.remove();
    if (!target) return;
    const r = target.getBoundingClientRect();
    const big = r.width > host.width * 0.6;
    if (!big) {
      ring = document.createElement('div');
      ring.className = 'guide-ring';
      Object.assign(ring.style, { left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
      document.body.append(ring);
    }
    const w = card.offsetWidth;
    const h2 = card.offsetHeight;
    let x: number;
    let y: number;
    if (big) {
      x = (host.width - w) / 2;
      y = (host.height - h2) / 2;
    } else if (r.right + 14 + w < host.right) {
      x = r.right + 14 - host.left;
      y = r.top - host.top;
    } else {
      x = r.left - host.left;
      y = r.bottom + 14 - host.top;
    }
    card.style.left = `${Math.max(8, Math.min(host.width - w - 8, x))}px`;
    card.style.top = `${Math.max(8, Math.min(host.height - h2 - 8, y))}px`;
    next.focus();
  };
  show();
}
