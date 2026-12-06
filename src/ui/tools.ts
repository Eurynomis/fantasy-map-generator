import { B, BIOMES, NO_OVERRIDE } from '../gen/biomes';
import type { MapDoc } from '../edit/history';
import { addSettlement, findHouse, findSettlement, hasPaintedBorders, hasPaintedFiefs, moveSettlement, paintClaims, paintFiefClaims, realmHouses, refreshTerritory, resetClaims, resetFiefClaims } from '../edit/political-edit';
import { MAX_SETTLEMENTS } from '../gen/limits';
import { fiefAreas, houseColor, shownDomain, shownLeaderLine } from '../gen/houses';
import { houseLabel, houseName, realmName } from '../i18n/mapnames';
import { hasLocks, paintLocks } from '../edit/lock-edit';
import { applyBrush, applyRidge, BrushStroke, carveRiver, digLake, drainLake, LevelStroke, paintBiome, unionRect, type Point, type Rect } from '../edit/terrain-tools';
import { KM_PER_CELL, METERS_PER_UNIT_LAND } from '../gen/params';
import { LAND } from '../gen/hydrology';
import { primeTerritory } from '../gen/world';
import { hitTitle } from '../render/decorations';
import type { Renderer } from '../render/renderer';
import { rgbToCss } from '../render/color';
import type { CameraHooks } from './camera';
import type { Sketch } from '../gen/sketch';
import { DECOR_NAMES, setDecor, type DecorKind, type DecorLook, addPin, addText, findPin, findText, reshapeText, textGrips, formatKm, notesOf, pathKm, PIN_KINDS, PIN_TITLES, TRAVEL, travelTime, type PinKind } from '../gen/notes';

export type ToolId = 'select' | 'sketch' | 'raise' | 'lower' | 'smooth' | 'level' | 'ridge' | 'river' | 'lake' | 'biome' | 'realm' | 'lock' | 'city' | 'pin' | 'text' | 'measure';

export interface ToolHost {
  doc: MapDoc;
  renderer: Renderer;
  /** Run a slow step behind the busy indicator (queued; may be async). */
  busy(text: string, fn: () => void | Promise<unknown>): void;
  /** Record the pending terrain edit and re-derive rivers, climate and borders off the page. */
  commitTerrain(label: string, text: string): void;
  /** Build land (or cut sea) inside a drawn outline, off the page, as one undo step. */
  commitSketch(sketch: Sketch): void;
  /** True while a queued slow step is running (editing is paused). */
  isBusy(): boolean;
  toast(msg: string): void;
  inspectSettlement(id: number, sx: number, sy: number): void;
  inspectKingdom(id: number, sx: number, sy: number): void;
  /** A noble house (click on its fief's name). */
  inspectHouse?(id: number, sx: number, sy: number): void;
  /** Fly to a fief, light its outline and open its house's card. */
  focusFief?(id: number): void;
  inspectTitle(sx: number, sy: number): void;
  inspectFeature(id: number, sx: number, sy: number): void;
  inspectPin(id: number, sx: number, sy: number): void;
  inspectText(id: number, sx: number, sy: number): void;
  /** A generated windmill, church, tower, ruin, ship or sea serpent, named by its kind and where it was generated. */
  inspectDecor(kind: DecorKind, ox: number, oy: number, sx: number, sy: number): void;
  closeInspector(): void;
  /** Open the place search (the rail's magnifier). */
  openSearch?(): void;
}

const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export type ToolGroup = 'select' | 'terrain' | 'water' | 'climate' | 'realms' | 'notes';

/** Tool groups in the order of the rail, with the name shown above each group. */
export const TOOL_GROUPS: { id: Exclude<ToolGroup, 'select'>; name: string; title: string }[] = [
  { id: 'terrain', name: 'Terrain', title: 'Shape the land' },
  { id: 'water', name: 'Water', title: 'Rivers and lakes' },
  { id: 'climate', name: 'Climate', title: 'Biomes' },
  { id: 'realms', name: 'Settlements', title: 'Settlements and realms' },
  { id: 'notes', name: 'Worldbuilding', title: 'Pins, area names and the ruler' },
];

export interface ToolDef {
  id: ToolId;
  /** Keyboard shortcut (a letter). */
  key: string;
  group: ToolGroup;
  name: string;
  /** One sentence: what the tool does and how to use it. */
  desc: string;
  icon: string;
}

export const TOOLS: ToolDef[] = [
  { id: 'select', key: 'V', group: 'select', name: 'Select and move', desc: 'Click a town, realm, pin or name to edit it; drag a town or pin to move it', icon: svg('<path d="M5 3l14 8-6 1.5L10 19z"/>') },
  { id: 'sketch', key: 'D', group: 'terrain', name: 'Sketch land', desc: 'Draw an outline and let go: it becomes land with a natural coast (or cut it out as sea)', icon: svg('<path d="M6 17c-2-3-1-8 3-10s9-2 10 2-1 7-4 9-7 2-9-1z"/><path d="M9 14l2-3 2 2 2-3" opacity=".6"/>') },
  { id: 'raise', key: 'R', group: 'terrain', name: 'Raise land', desc: 'Drag to lift the ground; out of the sea it makes new land', icon: svg('<path d="M12 4v12M7 9l5-5 5 5"/><path d="M4 20h16"/>') },
  { id: 'lower', key: 'L', group: 'terrain', name: 'Lower land', desc: 'Drag to sink the ground; below sea level it becomes sea', icon: svg('<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 20h16"/>') },
  { id: 'smooth', key: 'S', group: 'terrain', name: 'Smooth', desc: 'Drag to soften bumps and sharp edges', icon: svg('<path d="M3 14c3-4 5-4 9 0s6 4 9 0"/><path d="M3 9c3-4 5-4 9 0s6 4 9 0" opacity=".45"/>') },
  { id: 'level', key: 'E', group: 'terrain', name: 'Level ground', desc: 'Alt+click to pick a height, then drag to bring the ground to it', icon: svg('<path d="M3 17h18"/><path d="M5 13l4-6 3 4 2-2 3 4" opacity=".45"/><path d="M8 20h8"/>') },
  { id: 'lock', key: 'X', group: 'terrain', name: 'Lock area', desc: 'Paint over ground to keep: Re-roll leaves it as it is (heights and biomes). Faint lines show what is locked', icon: svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>') },
  { id: 'ridge', key: 'M', group: 'terrain', name: 'Mountain range', desc: 'Drag a line and a ridge of peaks rises along it', icon: svg('<path d="M2 19l6-10 4 6 3-4 7 8z"/>') },
  { id: 'river', key: 'I', group: 'water', name: 'River', desc: 'Drag from the source towards the sea; a channel is carved where needed', icon: svg('<path d="M5 3c4 3-2 6 2 9s-2 6 2 9"/><path d="M14 3c4 3-2 6 2 9s-2 6 2 9" opacity=".45"/>') },
  { id: 'lake', key: 'K', group: 'water', name: 'Lake', desc: 'Click a lake to drain it; click or drag on land to make one', icon: svg('<path d="M12 3c3 4.5 6 7.6 6 11a6 6 0 0 1-12 0c0-3.4 3-6.5 6-11z"/><path d="M9 15.5c1 1 2.4 1.4 4 1"/>') },
  { id: 'biome', key: 'B', group: 'climate', name: 'Paint biome', desc: 'Paint forest, desert, tundra and more over what the climate chose', icon: svg('<path d="M14 4l6 6-8 8H6v-6z"/><path d="M3 21h7"/>') },
  { id: 'realm', key: 'W', group: 'realms', name: 'Paint realm', desc: 'Drag to paint a realm’s land, or switch to Fiefs to paint a house’s fief inside a realm', icon: svg('<path d="M5 20V4"/><path d="M5 5h11l-2 3.5 2 3.5H5"/><path d="M9 20h11" opacity=".6"/>') },
  { id: 'city', key: 'C', group: 'realms', name: 'Add settlement', desc: 'Click on land to found a town or village, or build a fort', icon: svg('<path d="M4 20V10l5-4 5 4v10"/><path d="M14 20v-7h6v7"/><path d="M2 20h20"/>') },
  { id: 'pin', key: 'P', group: 'notes', name: 'Pin', desc: 'Mark ruins, a cave, a tower, a battlefield or a temple, with a note', icon: svg('<path d="M12 21s-6-5.6-6-10.5a6 6 0 0 1 12 0C18 15.4 12 21 12 21z"/><circle cx="12" cy="10.5" r="2.2"/>') },
  { id: 'text', key: 'T', group: 'notes', name: 'Area name', desc: 'Drag a curve along a plain or a sea route, then name it. Drag its dots later to reshape it', icon: svg('<path d="M4 17c4-5 12-5 16 0"/><path d="M8 5h8M12 5v8" opacity=".7"/>') },
  { id: 'measure', key: 'U', group: 'notes', name: 'Ruler', desc: 'Click the points of a route to see its length and travel time', icon: svg('<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>') },
];

const BRUSH_TOOLS = new Set<ToolId>(['raise', 'lower', 'smooth', 'level', 'biome']);
function readFlag(key: string, dflt: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? dflt : v === '1';
  } catch {
    return dflt;
  }
}
function writeFlag(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    /* private mode: the choice lasts for this visit only */
  }
}

const STROKE_TOOLS = new Set<ToolId>(['sketch', 'ridge', 'river', 'lake', 'text']);

const PAINTABLE = [
  B.GRASSLAND, B.TEMPERATE_FOREST, B.TEMPERATE_RAINFOREST, B.TAIGA, B.STEPPE, B.SAVANNA,
  B.DESERT, B.TROPICAL_FOREST, B.RAINFOREST, B.WETLAND, B.TUNDRA, B.ALPINE, B.GLACIER,
];

/**
 * The editing toolbar: tool selection and options, plus the pointer logic for
 * every tool. Brushes apply immediately with a fast preview; the expensive
 * rederive (rivers, climate, borders) runs once when the stroke ends, and the
 * whole stroke is one undo step.
 */
export class Tools {
  tool: ToolId = 'select';
  size = 8;
  /** Sketch tool: add land or cut sea, coast roughness 0…1, spine lines waiting for the next outline. */
  sketchMode: 'add' | 'cut' = 'add';
  roughness = 0.5;
  spineMode = false;
  spines: Point[][] = [];
  strength = 0.5;
  biome: number = B.TEMPERATE_FOREST;
  cityKind: 'town' | 'village' | 'fort' = 'town';
  /** Paint realm: the realm being painted (-1: No owner), and whether the stroke ran into a capital. */
  realmId = 0;
  /** Paint realm has two modes: realm borders, or the fiefs inside one realm (`fiefHouse`: the house whose fief is painted). */
  realmMode: 'realm' | 'fief' = 'realm';
  fiefHouse = -1;
  private realmSkipped = false;
  private fiefOther = false;
  private fiefSeat = false;
  /** The cells painted by the stroke so far, drawn as a light wash while dragging (the real borders are rebuilt when you let go). */
  private realmWash: Path2D | null = null;
  /** Lock area: painting locks or unlocks, and the picture of the locked cells (drawn once per change, never per frame). */
  lockMode: 'lock' | 'unlock' = 'lock';
  private lockLayer: HTMLCanvasElement | null = null;
  private lockDirty = true;
  private lockPat: CanvasPattern | null = null;
  /** Level tool: the height picked with Alt+click (null until one is picked), and the cell it came from. */
  levelTarget: number | null = null;
  private levelCell = -1;
  /** Level tool: the next click picks a height instead of levelling. */
  private picking = false;
  /** Level tool: cut a drainage channel from a flat that would fill with water (off: it becomes a lake). */
  levelDrain = readFlag('fmg.levelDrain', true);
  /** The current press only picked a height (nothing to commit on release). */
  private sampled = false;
  /** Pin tool: the kind of the next pin. */
  pinKind: PinKind = 'ruins';
  /** Ruler: the points of the route being measured (cells), and whether it is finished. */
  measurePts: [number, number][] = [];
  private measureDone = false;
  /** A pin being dragged (select or pin tool). */
  /** Dragging a grip of the selected area name: its curve as it was, and which grip. */
  private gripDrag: { id: number; grip: number; orig: [number, number][]; moved: boolean; sx: number; sy: number } | null = null;
  /** Dragging a windmill, ship…: the ghost follows the pointer, the move is made on release. */
  private decorDrag: { kind: DecorKind; look: DecorLook; ox: number; oy: number; gx: number; gy: number; sx: number; sy: number; moved: boolean; to: [number, number] } | null = null;
  private pinDrag: { id: number; moved: boolean; sx: number; sy: number } | null = null;
  private spaceDown = false;
  private mouse: { x: number; y: number } | null = null;
  private stroke: Point[] = [];
  private lastDab: Point | null = null;
  private dirty: Rect | null = null;
  /** The raise / lower stroke in progress (max-of-stroke, see BrushStroke). */
  private brushStroke: BrushStroke | LevelStroke | null = null;
  private previewQueued = false;
  private drag: { id: number; moved: boolean; sx: number; sy: number; realm: number } | null = null;
  private active = false;
  private buttons = new Map<ToolId, HTMLButtonElement>();
  private undoBtn!: HTMLButtonElement;
  private chips = new Map<string, HTMLButtonElement>();
  private tray!: HTMLElement;
  private trayGroup: string | null = null;
  private redoBtn!: HTMLButtonElement;

  constructor(
    private host: ToolHost,
    private toolbar: HTMLElement,
    private options: HTMLElement,
    private onUndo: () => void,
    private onRedo: () => void,
  ) {
    this.buildToolbar();
    this.setTool('select');
    host.renderer.toolOverlay = (ctx) => this.drawOverlay(ctx);
    // The Clear / Reset buttons follow what is painted, after strokes, undo and redo alike.
    host.doc.onChange(() => {
      this.lockDirty = true;
      if (this.tool === 'lock') host.renderer.requestOverlay();
      if ((this.tool === 'biome' || this.tool === 'realm' || this.tool === 'lock') && !this.active) this.buildOptions();
    });
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') this.spaceDown = false;
      if (e.key === 'Alt' && this.tool === 'level') e.preventDefault();
    });
    // Space let go in another window: forget it, or every drag would pan.
    window.addEventListener('blur', () => (this.spaceDown = false));
  }

  // ------------------------------------------------------------------ UI

  private buildToolbar(): void {
    const tb = this.toolbar;
    const grid = (cls = '') => {
      const g = document.createElement('div');
      g.className = `rail-grid ${cls}`.trim();
      return g;
    };
    const add = (g: HTMLElement, t: ToolDef) => {
      const b = document.createElement('button');
      b.innerHTML = t.icon;
      b.setAttribute('aria-label', `${t.name} (${t.key})`);
      b.setAttribute('aria-keyshortcuts', t.key);
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => this.setTool(t.id));
      this.tip(b, () => ({ name: t.name, key: t.key, desc: t.desc }));
      g.append(b);
      this.buttons.set(t.id, b);
    };
    const top = grid();
    add(top, TOOLS[0]);
    if (this.host.openSearch) {
      const find = iconButton(svg('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>'), 'Find a place (Ctrl+F or /)', () => this.host.openSearch?.());
      find.id = 'btn-search';
      find.addEventListener('click', () => this.closeTray());
      find.setAttribute('aria-keyshortcuts', 'Control+F /');
      this.tip(find, () => ({ name: 'Find a place', key: 'Ctrl+F or /', desc: 'Type a name: towns, realms, mountains, seas, pins. The map flies there' }));
      top.append(find);
    }
    tb.append(top);
    for (const grp of TOOL_GROUPS) {
      const head = document.createElement('div');
      head.className = 'rail-group';
      head.textContent = grp.name;
      head.title = grp.title;
      const g = grid();
      g.setAttribute('role', 'group');
      g.setAttribute('aria-label', grp.title);
      for (const t of TOOLS) if (t.group === grp.id) add(g, t);
      tb.append(head, g);
    }
    // Phone layout (styles.css hides the group grids): one chip per group opens a tray of labelled buttons.
    const chips = document.createElement('div');
    chips.className = 'rail-chips';
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', 'Tool groups');
    for (const grp of TOOL_GROUPS) {
      const chip = document.createElement('button');
      chip.className = 'rail-chip';
      chip.textContent = grp.name;
      chip.title = grp.title;
      chip.dataset.group = grp.id;
      chip.setAttribute('aria-expanded', 'false');
      chip.setAttribute('aria-controls', 'rail-tray');
      chip.addEventListener('click', () => this.toggleTray(grp.id));
      chips.append(chip);
      this.chips.set(grp.id, chip);
    }
    tb.append(chips);
    const tray = document.createElement('div');
    tray.id = 'rail-tray';
    tray.className = 'rail-tray';
    tray.setAttribute('role', 'group');
    tray.hidden = true;
    this.tray = tray;
    tb.after(tray);
    this.undoBtn = iconButton(svg('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-3"/>'), 'Undo', this.onUndo);
    this.redoBtn = iconButton(svg('<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 000 10h3"/>'), 'Redo', this.onRedo);
    const d = this.host.doc;
    this.tip(this.undoBtn, () => ({ name: d.canUndo ? `Undo: ${d.undoLabel}` : 'Nothing to undo', key: 'Ctrl+Z', desc: 'Every edit can be undone, one step at a time' }));
    this.tip(this.redoBtn, () => ({ name: d.canRedo ? `Redo: ${d.redoLabel}` : 'Nothing to redo', key: 'Ctrl+Shift+Z', desc: 'Puts back what you undid' }));
    const foot = grid('rail-foot');
    foot.append(this.undoBtn, this.redoBtn);
    tb.append(foot);
    this.refreshHistory();
  }

  /** Show a tooltip (name, shortcut, what it does) beside a rail button on hover or keyboard focus. */
  private tip(el: HTMLElement, content: () => { name: string; key: string; desc: string }): void {
    const tipEl = document.getElementById('tooltip');
    if (!tipEl) return;
    const show = () => {
      const c = content();
      tipEl.replaceChildren();
      const head = document.createElement('div');
      head.className = 'tip-head';
      const n = document.createElement('strong');
      n.textContent = c.name;
      head.append(n);
      if (c.key) {
        const k = document.createElement('kbd');
        k.textContent = c.key;
        head.append(k);
      }
      const p = document.createElement('p');
      p.textContent = c.desc;
      tipEl.append(head, p);
      tipEl.hidden = false;
      const r = el.getBoundingClientRect();
      const host = tipEl.parentElement!.getBoundingClientRect();
      if (window.matchMedia('(max-width: 640px), (max-height: 500px)').matches) {
        // Docked at the bottom on a phone: above the button.
        tipEl.style.left = `${Math.max(8, Math.min(host.width - tipEl.offsetWidth - 8, r.left - host.left + r.width / 2 - tipEl.offsetWidth / 2))}px`;
        tipEl.style.top = `${r.top - host.top - tipEl.offsetHeight - 10}px`;
      } else {
        tipEl.style.left = `${r.right - host.left + 10}px`;
        tipEl.style.top = `${Math.max(8, Math.min(host.height - tipEl.offsetHeight - 8, r.top - host.top + r.height / 2 - tipEl.offsetHeight / 2))}px`;
      }
    };
    const hide = () => (tipEl.hidden = true);
    el.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') show();
    });
    el.addEventListener('pointerleave', hide);
    el.addEventListener('focus', () => {
      if (el.matches(':focus-visible')) show();
    });
    el.addEventListener('blur', hide);
    el.addEventListener('click', hide);
  }

  refreshHistory(): void {
    const d = this.host.doc;
    this.undoBtn.disabled = !d.canUndo;
    this.redoBtn.disabled = !d.canRedo;
    this.undoBtn.setAttribute('aria-label', d.canUndo ? `Undo ${d.undoLabel}` : 'Nothing to undo');
    this.redoBtn.setAttribute('aria-label', d.canRedo ? `Redo ${d.redoLabel}` : 'Nothing to redo');
  }

  /** The phone tray: labelled buttons for one group of tools (icons alone do not say what a tool is without hover). */
  toggleTray(group: string): void {
    if (this.trayGroup === group) return this.closeTray();
    this.trayGroup = group;
    const grp = TOOL_GROUPS.find((g) => g.id === group);
    this.tray.replaceChildren();
    this.tray.setAttribute('aria-label', grp?.title ?? '');
    for (const t of TOOLS) {
      if (t.group !== group) continue;
      const b = document.createElement('button');
      b.className = 'tray-tool';
      b.dataset.tool = t.id;
      b.setAttribute('aria-pressed', String(t.id === this.tool));
      b.title = t.desc;
      const ic = document.createElement('span');
      ic.className = 'tray-icon';
      ic.innerHTML = t.icon;
      const nm = document.createElement('span');
      nm.textContent = t.name;
      b.append(ic, nm);
      b.addEventListener('click', () => this.setTool(t.id));
      this.tray.append(b);
    }
    this.tray.hidden = false;
    for (const [id, c] of this.chips) c.setAttribute('aria-expanded', String(id === group));
    this.refreshChips();
  }

  closeTray(): void {
    this.trayGroup = null;
    this.tray.hidden = true;
    for (const c of this.chips.values()) c.setAttribute('aria-expanded', 'false');
  }

  /** A chip is lit when the tool in use belongs to its group. */
  private refreshChips(): void {
    const g = TOOLS.find((t) => t.id === this.tool)?.group;
    for (const [id, c] of this.chips) {
      c.classList.toggle('active', id === g);
      // The lit chip never hides off the end of the row.
      if (id === g) c.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }

  setTool(id: ToolId): void {
    this.tool = id;
    this.showFiefTip(-1, 0, 0);
    this.closeTray();
    this.refreshChips();
    for (const [tid, b] of this.buttons) b.setAttribute('aria-pressed', String(tid === id));
    const canvas = this.host.renderer.canvas;
    canvas.classList.remove('tool-brush', 'tool-crosshair', 'tool-select');
    canvas.classList.add(BRUSH_TOOLS.has(id) || id === 'realm' || id === 'lock' ? 'tool-brush' : id === 'select' ? 'tool-select' : 'tool-crosshair');
    if (id !== 'select') this.host.closeInspector();
    this.buildOptions();
    this.host.renderer.requestOverlay();
  }

  private buildOptions(): void {
    const o = this.options;
    o.replaceChildren();
    const t = this.tool;
    if (t === 'select') {
      o.hidden = true;
      return;
    }
    o.hidden = false;
    // Title: the tool's name and key, then how to use it (filled in below).
    const def = TOOLS.find((x) => x.id === t)!;
    const head = document.createElement('div');
    head.className = 'opt-head';
    const title = document.createElement('strong');
    title.textContent = def.name;
    const key = document.createElement('kbd');
    key.textContent = def.key;
    key.title = `Shortcut: ${def.key}`;
    head.append(title, key);
    // The title folds the card away (useful on a phone, where it covers the map).
    head.setAttribute('role', 'button');
    head.tabIndex = 0;
    head.title = 'Fold or unfold these options';
    const fold = () => o.classList.toggle('folded');
    head.addEventListener('click', fold);
    head.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fold();
      }
    });
    const how = document.createElement('p');
    how.className = 'hint';
    o.append(head, how);
    if (t === 'sketch') {
      const g = document.createElement('div');
      g.className = 'chip-group';
      const chip = (label: string, pressed: boolean, on: () => void, title = '') => {
        const b = document.createElement('button');
        b.textContent = label;
        if (title) b.title = title;
        b.setAttribute('aria-pressed', String(pressed));
        b.addEventListener('click', () => {
          on();
          this.buildOptions();
          this.host.renderer.requestOverlay();
        });
        return b;
      };
      g.append(
        chip('Add land', this.sketchMode === 'add' && !this.spineMode, () => ((this.sketchMode = 'add'), (this.spineMode = false))),
        chip('Cut sea', this.sketchMode === 'cut' && !this.spineMode, () => ((this.sketchMode = 'cut'), (this.spineMode = false))),
        chip('Mountain spine', this.spineMode, () => (this.spineMode = !this.spineMode), 'Draw the main range first; the next outline puts its mountains along it'),
      );
      o.append(optGroup('Mode', g, 'Spines are drawn before the outline; they set where the main range runs'));
      o.append(slider('Coast roughness', 0, 100, 5, Math.round(this.roughness * 100), (v) => (this.roughness = v / 100), '%', 'Low keeps your line; high adds bays and capes'));
      if (this.spines.length) {
        const clear = document.createElement('button');
        clear.className = 'btn';
        clear.textContent = `Clear spines (${this.spines.length})`;
        clear.addEventListener('click', () => {
          this.spines = [];
          this.buildOptions();
          this.host.renderer.requestOverlay();
        });
        o.append(clear);
      }
    }
    if ((BRUSH_TOOLS.has(t) || STROKE_TOOLS.has(t) || t === 'realm' || t === 'lock') && t !== 'sketch') {
      o.append(
        slider(
          t === 'river' ? 'Valley' : t === 'text' ? 'Brush' : 'Size',
          1,
          40,
          1,
          this.size,
          (v) => {
            this.size = v;
            this.host.renderer.requestOverlay();
          },
          '',
          t === 'river' ? 'How wide a valley is softened round the river' : t === 'lake' ? 'Width of a lake you drag out' : `Brush radius in cells (${KM_PER_CELL} km each) · [ and ] change it`,
        ),
      );
    }
    if (t === 'level') o.append(this.levelPanel());
    if (t === 'raise' || t === 'lower' || t === 'smooth' || t === 'level' || t === 'ridge') {
      const help = {
        raise: 'How far one stroke lifts the ground',
        lower: 'How far one stroke sinks the ground',
        smooth: 'How strongly bumps are evened out',
        level: 'How quickly the ground reaches the picked height',
        ridge: 'How tall the peaks of the range are',
      }[t];
      o.append(slider(t === 'ridge' ? 'Height' : 'Strength', 5, 100, 5, Math.round(this.strength * 100), (v) => (this.strength = v / 100), '%', help));
    }
    if (t === 'biome') {
      const sw = document.createElement('div');
      sw.className = 'biome-swatches';
      const style = this.host.renderer.style;
      const fakeWorld = this.host.doc.world;
      const swatch = (value: number, label: string, color: string, text = '') => {
        const b = document.createElement('button');
        b.style.background = color;
        b.title = label;
        b.textContent = text;
        b.setAttribute('aria-pressed', String(this.biome === value));
        b.addEventListener('click', () => {
          this.biome = value;
          for (const x of sw.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
        });
        sw.append(b);
      };
      for (const id of PAINTABLE) {
        // Colour of the biome in the current style, ignoring altitude tints.
        const col = biomeSwatch(style, fakeWorld, id);
        swatch(id, BIOMES[id].name, col);
      }
      swatch(NO_OVERRIDE, 'Eraser — back to the natural biome', '#2b333e', '⌫');
      o.append(optGroup('Biome', sw, 'Hover a swatch for its name; the last one wipes your paint'));
      const clear = document.createElement('button');
      clear.className = 'btn';
      clear.textContent = 'Clear painted biomes';
      const any = this.host.doc.world.biomeOverride.some((v) => v !== NO_OVERRIDE);
      clear.disabled = !any;
      clear.title = any ? 'Wipe all the biomes you painted, on the whole map (one undo step)' : 'No biomes are painted yet';
      clear.addEventListener('click', () => {
        const { doc } = this.host;
        doc.begin();
        doc.world.biomeOverride.fill(NO_OVERRIDE);
        this.host.commitTerrain('Clear painted biomes', 'Clearing painted biomes…');
        this.host.toast('Painted biomes cleared. Ctrl+Z brings them back.');
        this.buildOptions();
      });
      o.append(clear);
    }
    if (t === 'realm') o.append(...this.realmPanel());
    if (t === 'lock') o.append(...this.lockPanel());
    if (t === 'pin') {
      const g = document.createElement('div');
      g.className = 'chip-group';
      for (const k of PIN_KINDS) {
        const b = document.createElement('button');
        b.textContent = PIN_TITLES[k];
        b.setAttribute('aria-pressed', String(this.pinKind === k));
        b.addEventListener('click', () => {
          this.pinKind = k;
          for (const x of g.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
        });
        g.append(b);
      }
      o.append(optGroup('Kind', g, 'The icon on the map; you can change it later'));
    }
    if (t === 'measure') o.append(this.measurePanel());
    if (t === 'city') {
      const g = document.createElement('div');
      g.className = 'chip-group';
      for (const k of ['town', 'village', 'fort'] as const) {
        const b = document.createElement('button');
        b.textContent = { town: 'Town', village: 'Village', fort: 'Fort' }[k];
        b.setAttribute('aria-pressed', String(this.cityKind === k));
        b.addEventListener('click', () => {
          this.cityKind = k;
          for (const x of g.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
        });
        g.append(b);
      }
      o.append(optGroup('Kind', g, 'A fort guards a border; towns and villages get names in the local culture'));
    }
    how.textContent = {
      raise: 'Drag to raise land · [ ] resize',
      lower: 'Drag to lower land into sea · [ ] resize',
      smooth: 'Drag to soften terrain',
      level: 'Alt+click (or Pick height) takes the height under the cursor · drag to bring ground up or down to it',
      sketch: this.spineMode
        ? 'Drag lines where the main ranges should run, then switch back and draw the outline'
        : this.sketchMode === 'add'
          ? 'Drag round the shape of a continent or island; let go to build it'
          : 'Drag round the water to cut: a bay, a strait, an inland sea',
      ridge: 'Drag a line to raise a mountain range',
      river: 'Drag from the source towards the sea — a channel is carved if needed',
      lake: 'Click a lake to drain it · click or drag on land to make one',
      biome: 'Drag to paint · ⌫ restores the climate biome',
      realm: 'Drag over land to give it to the chosen realm (or house, in Fiefs mode) · a capital keeps its own ground · [ ] resize',
      lock: 'Drag over land to lock it against Re-roll · faint lines show locked ground · [ ] resize',
      city: 'Click on land to found a town or village, or build a fort',
      pin: 'Click the map to place a pin · drag a pin to move it · click it to name it and write a note',
      text: 'Drag along the area, left to right; the name follows your curve',
      measure: this.measureDone ? 'Click to start a new route · Esc clears' : 'Click each point of the route · double-click or Enter to finish · Esc clears',
      select: '',
    }[t];
  }

  // ------------------------------------------------------------------ keyboard

  private onKey(e: KeyboardEvent): void {
    const target = e.target as HTMLElement;
    // Typing in a field never triggers a tool; a ticked checkbox or a slider with focus doesn't block them.
    const typing = target && (target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || (target.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button'].includes((target as HTMLInputElement).type)));
    if (typing) return;
    // Alt+click picks the Level height: keep the Alt key from opening the browser's menu bar
    // (Windows, Linux), which takes the focus away from the map.
    if (e.key === 'Alt' && this.tool === 'level') e.preventDefault();
    if (e.code === 'Space') {
      this.spaceDown = true;
      if (e.target === document.body) e.preventDefault();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toUpperCase();
    const t = TOOLS.find((x) => x.key === k);
    if (t) {
      this.setTool(t.id);
      return;
    }
    if (e.key === '[' || e.key === ']') {
      this.size = Math.max(1, Math.min(40, this.size + (e.key === ']' ? 2 : -2)));
      this.buildOptions();
      this.host.renderer.requestOverlay();
    }
    if (this.tool === 'measure' && this.measurePts.length && (e.key === 'Escape' || e.key === 'Enter')) {
      if (e.key === 'Escape') this.measurePts = [];
      this.measureDone = e.key === 'Enter' && this.measurePts.length > 1;
      this.buildOptions();
      this.host.renderer.requestOverlay();
      return;
    }
    if (e.key === 'Escape') {
      this.host.closeInspector();
      this.setTool('select');
    }
  }

  // ------------------------------------------------------------------ pointer

  hooks(): CameraHooks {
    return {
      onHover: (wx, wy) => {
        const r = this.host.renderer;
        const { x, y, zoom } = r.camera;
        this.mouse = { x: wx * zoom + x, y: wy * zoom + y };
        if (this.tool !== 'select') r.requestOverlay();
        this.hoverFief(wx, wy);
      },
      onLeave: () => {
        this.mouse = null;
        this.showFiefTip(-1, 0, 0);
        this.host.renderer.requestOverlay();
      },
      onPointerDown: (wx, wy, e) => this.down(wx, wy, e),
      onPointerDrag: (wx, wy) => this.move(wx, wy),
      onPointerUp: (e) => this.up(e),
      onPointerCancel: (e) => this.up(e, true),
      onClick: (wx, wy, e) => this.click(wx, wy, e),
    };
  }

  // ------------------------------------------------------------------ fief hover

  private fiefTip: HTMLElement | null = null;
  private areaCache: { src: Int16Array; areas: Map<number, number> } | null = null;

  /** The house whose fief lies under a world point, when the map is showing fiefs and the Select tool is up. */
  fiefUnder(wx: number, wy: number): number {
    const r = this.host.renderer;
    if (this.tool !== 'select' || r.politicalMode !== 'fiefs' || !r.layers.political) return -1;
    const w = this.host.doc.world;
    const fief = w.political.fiefTerritory;
    if (!fief) return -1;
    const { width: W, height: H } = w.params;
    const x = Math.round(wx);
    const y = Math.round(wy);
    if (x < 0 || y < 0 || x >= W || y >= H) return -1;
    return w.hydro.water[y * W + x] === 0 ? fief[y * W + x] : -1;
  }

  private hoverFief(wx: number, wy: number): void {
    const r = this.host.renderer;
    let id = this.fiefUnder(wx, wy);
    const { x, y, zoom } = r.camera;
    const sx = wx * zoom + x;
    const sy = wy * zoom + y;
    // Towns, pins and names keep their own meaning: no fief tip over them.
    if (id >= 0 && (this.hitSettlement(sx, sy) >= 0 || this.hitNote(sx, sy, 'pin') >= 0 || this.hitNote(sx, sy, 'text') >= 0)) id = -1;
    this.showFiefTip(id, sx, sy);
  }

  private showFiefTip(id: number, sx: number, sy: number): void {
    const r = this.host.renderer;
    r.setHoverFief?.(id);
    if (id < 0) {
      if (this.fiefTip) this.fiefTip.hidden = true;
      return;
    }
    const w = this.host.doc.world;
    const h = w.political.houses?.find((q) => q.id === id);
    const k = h && w.political.kingdoms[h.kingdom];
    const parent = r.canvas.parentElement;
    if (!h || !k || !parent) return;
    let tip = this.fiefTip;
    if (!tip) {
      tip = this.fiefTip = document.createElement('div');
      tip.className = 'fief-tip';
      tip.setAttribute('role', 'tooltip');
      parent.append(tip);
    }
    if (tip.dataset.id !== String(id)) {
      tip.dataset.id = String(id);
      if (!this.areaCache || this.areaCache.src !== w.political.fiefTerritory) this.areaCache = { src: w.political.fiefTerritory!, areas: fiefAreas(w) };
      const seat = w.political.settlements.find((s) => s.id === h.seat);
      const km2 = Math.round(this.areaCache.areas.get(id) ?? 0);
      const dot = document.createElement('i');
      dot.style.background = r.fiefHex(id) ?? '#999';
      const name = document.createElement('strong');
      name.textContent = shownDomain(k, h, seat);
      const l2 = document.createElement('span');
      l2.textContent = `${houseLabel(h)} · ${shownLeaderLine(k, h)}`;
      const l3 = document.createElement('span');
      l3.textContent = `${realmName(k)} · ${km2.toLocaleString('en-US')} km²`;
      const head = document.createElement('div');
      head.className = 'fief-tip-head';
      head.append(dot, name);
      tip.replaceChildren(head, l2, l3);
    }
    tip.hidden = false;
    // Beside the pointer, kept inside the map.
    const pw = parent.clientWidth || 800;
    const ph = parent.clientHeight || 600;
    const tw = tip.offsetWidth || 220;
    const th = tip.offsetHeight || 64;
    tip.style.left = `${Math.max(4, Math.min(pw - tw - 4, sx + 16))}px`;
    tip.style.top = `${Math.max(4, Math.min(ph - th - 4, sy + 18))}px`;
  }

  private local(e: PointerEvent): { x: number; y: number } {
    const r = this.host.renderer.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private down(wx: number, wy: number, e: PointerEvent): boolean {
    this.sampled = false;
    if (this.spaceDown) return false;
    // While the world is being re-derived, edits wait. The press is still the tool's,
    // so the map does not slide away under a brush (Space+drag or the select tool pan).
    if (this.host.isBusy()) {
      if (this.tool === 'select' || this.tool === 'measure') return false;
      this.host.toast('One moment: the map is still updating from your last edit.');
      this.sampled = true;
      return true;
    }
    const { doc } = this.host;
    if (this.tool === 'select' || this.tool === 'text') {
      const p = this.local(e);
      const hit = this.hitGrip(p.x, p.y, e.pointerType === 'touch');
      if (hit) {
        const t = findText(doc.world.notes, hit.id)!;
        this.gripDrag = { id: hit.id, grip: hit.grip, orig: t.pts.map(([x, y]) => [x, y]), moved: false, sx: p.x, sy: p.y };
        return true;
      }
    }
    if (this.tool === 'select' || this.tool === 'pin') {
      const p = this.local(e);
      const pin = this.hitNote(p.x, p.y, 'pin');
      if (pin >= 0) {
        this.pinDrag = { id: pin, moved: false, sx: p.x, sy: p.y };
        return true;
      }
    }
    if (this.tool === 'select') {
      const p = this.local(e);
      const id = this.hitSettlement(p.x, p.y);
      if (id < 0) {
        const [wx0, wy0] = this.host.renderer.screenToWorld(p.x, p.y);
        const d = this.hostDecorAt(wx0, wy0);
        if (!d) return false;
        this.decorDrag = { kind: d.kind, look: d.look, ox: d.ox, oy: d.oy, gx: wx0 - d.x, gy: wy0 - d.y, sx: p.x, sy: p.y, moved: false, to: [d.x, d.y] };
        return true;
      }
      this.drag = { id, moved: false, sx: p.x, sy: p.y, realm: findSettlement(doc.world, id)?.kingdom ?? -1 };
      return true;
    }
    if (this.tool === 'city' || this.tool === 'pin') return true;
    if (this.tool === 'measure') {
      if (this.measureDone) {
        this.measurePts = [];
        this.measureDone = false;
      }
      const last = this.measurePts[this.measurePts.length - 1];
      // A double-click finishes the route (its second click lands on the last point).
      if (last && e.detail >= 2) {
        this.measureDone = this.measurePts.length > 1;
      } else this.measurePts.push([wx, wy]);
      this.buildOptions();
      this.host.renderer.requestOverlay();
      return true;
    }
    if (this.tool === 'level' && (e.altKey || this.picking || this.levelTarget === null)) {
      // Pick the height here. With nothing picked yet, a plain drag levels to where it starts.
      const onlyPick = e.altKey || this.picking;
      const picked = this.pickHeight(wx, wy);
      if (onlyPick || !picked) {
        this.sampled = true;
        return true;
      }
    }
    this.active = true;
    if (this.tool === 'realm') {
      doc.begin();
      this.realmWash = null;
      // While the stroke goes on, the realms without painted land are worked out beside it (the end of the stroke needs them).
      primeTerritory(doc.world, doc.world.political);
      this.lastDab = null;
      this.realmSkipped = false;
      this.fiefOther = false;
      this.fiefSeat = false;
      this.realmDab(wx, wy);
      return true;
    }
    if (this.tool === 'lock') {
      doc.begin();
      this.lastDab = null;
      this.lockDab(wx, wy);
      return true;
    }
    if (BRUSH_TOOLS.has(this.tool)) {
      doc.begin();
      this.lastDab = null;
      this.dirty = null;
      const w = doc.world;
      this.brushStroke =
        this.tool === 'raise' || this.tool === 'lower'
          ? new BrushStroke(w.heights, w.params.width, w.params.height, this.tool, this.size, this.strength, w.hydro.water, w.hydro.filled)
          : this.tool === 'level' && this.levelTarget !== null
            ? new LevelStroke(w.heights, w.params.width, w.params.height, this.size, this.strength, this.levelTarget, w.hydro.water, w.hydro.filled)
            : null;
      this.dab(wx, wy);
      return true;
    }
    this.stroke = [[wx, wy]];
    return true;
  }

  private hostDecorAt(wx: number, wy: number) {
    return this.host.renderer.decorAt(wx, wy);
  }

  private move(wx: number, wy: number): void {
    if (this.decorDrag) {
      const r = this.host.renderer;
      const { x, y, zoom } = r.camera;
      const d = this.decorDrag;
      if (!d.moved && Math.hypot(wx * zoom + x - d.sx, wy * zoom + y - d.sy) < 4) return;
      if (!d.moved) this.host.closeInspector();
      d.moved = true;
      const w = this.host.doc.world;
      d.to = [Math.max(0, Math.min(w.params.width - 1, wx - d.gx)), Math.max(0, Math.min(w.params.height - 1, wy - d.gy))];
      r.requestOverlay();
      return;
    }
    if (this.gripDrag) {
      const r = this.host.renderer;
      const { x, y, zoom } = r.camera;
      const d = this.gripDrag;
      if (!d.moved && Math.hypot(wx * zoom + x - d.sx, wy * zoom + y - d.sy) < 4) return;
      const w = this.host.doc.world;
      const t = findText(w.notes, d.id);
      if (!t) return;
      if (!d.moved) {
        this.host.doc.begin();
        d.moved = true;
      }
      t.pts = reshapeText(d.orig, d.grip, [wx, wy], w.params.width, w.params.height);
      r.requestDraw();
      return;
    }
    if (this.pinDrag) {
      const r = this.host.renderer;
      const { x, y, zoom } = r.camera;
      const d = this.pinDrag;
      if (!d.moved && Math.hypot(wx * zoom + x - d.sx, wy * zoom + y - d.sy) < 4) return;
      const w = this.host.doc.world;
      const pin = findPin(w.notes, d.id);
      if (!pin) return;
      if (!d.moved) {
        this.host.doc.begin();
        d.moved = true;
        this.host.closeInspector();
      }
      pin.x = Math.max(0, Math.min(w.params.width - 1, Math.round(wx * 10) / 10));
      pin.y = Math.max(0, Math.min(w.params.height - 1, Math.round(wy * 10) / 10));
      r.highlightNote = { kind: 'pin', id: d.id };
      r.requestDraw();
      return;
    }
    if (this.drag) {
      const r = this.host.renderer;
      const { x, y, zoom } = r.camera;
      const sx = wx * zoom + x;
      const sy = wy * zoom + y;
      if (!this.drag.moved && Math.hypot(sx - this.drag.sx, sy - this.drag.sy) < 4) return;
      if (!this.drag.moved) {
        this.host.doc.begin();
        this.drag.moved = true;
        this.host.closeInspector();
      }
      if (moveSettlement(this.host.doc.world, this.drag.id, wx, wy)) {
        r.highlight = this.drag.id;
        r.requestDraw();
      }
      return;
    }
    if (!this.active) return;
    if (this.tool === 'realm') {
      this.realmDab(wx, wy);
    } else if (this.tool === 'lock') {
      this.lockDab(wx, wy);
    } else if (BRUSH_TOOLS.has(this.tool)) {
      this.dab(wx, wy);
    } else if (STROKE_TOOLS.has(this.tool)) {
      this.stroke.push([wx, wy]);
      this.host.renderer.requestOverlay();
    }
  }

  private up(e?: PointerEvent, cancelled = false): void {
    const { doc, renderer } = this.host;
    // Where the button came up. Not the last hover position: a click with no mouse
    // movement before it (or a tap on a touch screen) has none.
    const at = e ? this.local(e) : this.mouse;
    if (this.sampled) {
      this.sampled = false;
      return;
    }
    if (this.decorDrag) {
      const d = this.decorDrag;
      this.decorDrag = null;
      renderer.requestOverlay();
      if (!d.moved) this.host.inspectDecor(d.kind, d.ox, d.oy, d.sx, d.sy);
      else if (!cancelled) {
        // Windmills, churches, towers and ruins stand on dry land; ships and sea serpents float.
        const w = doc.world;
        const onLand = w.hydro.water[Math.round(d.to[1]) * w.params.width + Math.round(d.to[0])] === 0;
        if (onLand === (d.kind === 'ship' || d.kind === 'serpent')) {
          this.host.toast(onLand ? 'Ships and sea creatures belong on the water.' : 'Put it on dry land.');
          renderer.requestOverlay();
          return;
        }
        if (renderer.decorHiddenAt(d.kind, d.look, d.to[0], d.to[1])) {
          this.host.toast('A name or a town is in the way there: it would be hidden. Drop it in a clear spot.');
          renderer.requestOverlay();
          return;
        }
        doc.begin();
        setDecor(notesOf(doc.world), d.kind, d.ox, d.oy, d.to, d.look);
        doc.commit(`Move ${DECOR_NAMES[d.kind].toLowerCase()}`, { kind: 'meta' });
      }
      return;
    }
    if (this.gripDrag) {
      const d = this.gripDrag;
      this.gripDrag = null;
      if (d.moved) {
        if (cancelled) doc.cancel();
        else doc.commit('Reshape area name', { kind: 'meta' });
        renderer.requestDraw();
      }
      return;
    }
    if (this.pinDrag) {
      const d = this.pinDrag;
      this.pinDrag = null;
      if (d.moved) doc.commit('Move pin', { kind: 'meta' });
      else this.host.inspectPin(d.id, d.sx, d.sy);
      return;
    }
    if (this.tool === 'pin') {
      if (!at || cancelled) return;
      const [wx, wy] = renderer.screenToWorld(at.x, at.y);
      const { width: W, height: H } = doc.world.params;
      if (wx < 0 || wy < 0 || wx > W - 1 || wy > H - 1) return;
      doc.begin();
      const pin = addPin(notesOf(doc.world), this.pinKind, Math.round(wx * 10) / 10, Math.round(wy * 10) / 10);
      doc.commit(`Add ${PIN_TITLES[pin.kind].toLowerCase()} pin`, { kind: 'meta' });
      this.host.inspectPin(pin.id, at.x, at.y);
      return;
    }
    if (this.tool === 'measure') return;
    if (this.drag) {
      const d = this.drag;
      this.drag = null;
      if (!d.moved) {
        this.host.inspectSettlement(d.id, d.sx, d.sy);
        return;
      }
      const s = findSettlement(doc.world, d.id);
      // Borders follow a capital; a house follows its seat; a town dropped across a border changes realm: all of them need
      // the realms and fiefs worked out again so nothing is left pointing at the old arrangement.
      if (s && (s.kind === 'capital' || s.kingdom !== d.realm || (doc.world.political.houses ?? []).some((h) => h.seat === s.id))) refreshTerritory(doc.world);
      doc.commit(`Move ${s?.name ?? 'settlement'}`, { kind: 'political' });
      return;
    }
    if (this.tool === 'city') {
      if (!at || cancelled) return;
      const [wx, wy] = renderer.screenToWorld(at.x, at.y);
      doc.begin();
      const s = addSettlement(doc.world, wx, wy, this.cityKind);
      if (!s) {
        doc.cancel();
        this.host.toast(doc.world.political.settlements.length >= MAX_SETTLEMENTS ? `A map holds at most ${MAX_SETTLEMENTS} settlements.` : 'Settlements need dry land.');
        return;
      }
      doc.commit(`Add ${s.name}`, { kind: 'political' });
      renderer.highlight = s.id;
      this.host.inspectSettlement(s.id, at.x, at.y);
      return;
    }
    if (!this.active) return;
    this.active = false;
    const tool = this.tool;
    if (tool === 'realm') {
      this.finishRealm();
      return;
    }
    if (tool === 'lock') {
      this.finishLock();
      return;
    }
    if (BRUSH_TOOLS.has(tool)) {
      // A levelled flat below the ground round it gets an outlet, so it doesn't fill into a lake.
      if (this.brushStroke instanceof LevelStroke) {
        const ls = this.brushStroke;
        ls.finish(doc.world.hydro.water, doc.world.hydro.filled, this.levelDrain);
        // No channel wanted: the basin stays, as a lake seeded inside it (same undo step).
        if (ls.basinSeed !== null && !doc.world.lakeSeeds.includes(ls.basinSeed)) doc.world.lakeSeeds = [...doc.world.lakeSeeds, ls.basinSeed];
      }
      this.brushStroke = null;
      const label = { raise: 'Raise land', lower: 'Lower land', smooth: 'Smooth terrain', level: 'Level ground', biome: 'Paint biome' }[tool as 'raise'];
      // Every terrain edit is re-derived in the worker into a new world (biome paint too:
      // forest changes how far realms reach), so the screen always shows the edited map
      // and redo gives exactly the same result.
      this.host.commitTerrain(label, tool === 'biome' ? 'Painting…' : 'Updating rivers and climate…');
      return;
    }
    const stroke = this.stroke;
    this.stroke = [];
    renderer.requestOverlay();
    if (tool === 'lake') {
      this.lake(stroke);
      return;
    }
    if (tool === 'sketch') {
      this.finishSketch(stroke);
      return;
    }
    if (tool === 'text') {
      doc.begin();
      // A curve dragged past the map's edge ends at the edge: the saved file keeps names inside the map.
      const { width: tw, height: th } = doc.world.params;
      const t = addText(notesOf(doc.world), stroke.map(([x, y]) => [Math.min(tw, Math.max(0, x)), Math.min(th, Math.max(0, y))] as [number, number]));
      if (!t) {
        doc.cancel();
        this.host.toast('Drag a longer curve along the area to name it.');
        return;
      }
      doc.commit('Add area name', { kind: 'meta' });
      if (at) this.host.inspectText(t.id, at.x, at.y);
      return;
    }
    if (stroke.length < 2) return;
    const w = doc.world;
    const { width: W, height: H } = w.params;
    if (tool === 'ridge') {
      doc.begin();
      applyRidge(w.heights, W, H, stroke, Math.max(3, this.size), this.strength);
      this.host.commitTerrain('Mountain range', 'Raising mountains…');
    } else if (tool === 'river') {
      doc.begin();
      const carved = carveRiver(w.heights, W, H, w.hydro.water, stroke);
      if (!carved) {
        doc.cancel();
        this.host.toast('Start the river on dry land and drag towards lower ground or the sea.');
        return;
      }
      // Wider valley on request: soften the banks around the channel.
      if (this.size > 2) {
        for (let i = 0; i < carved.cells.length; i += 2) {
          const c = carved.cells[i];
          applyBrush(w.heights, W, H, c % W, Math.floor(c / W), Math.min(this.size, 12) * 0.5, 0.25, 'smooth');
        }
        // Smoothing must not break the channel: carve again on the same line.
        carveRiver(w.heights, W, H, w.hydro.water, carved.cells.map((c) => [c % W, Math.floor(c / W)] as Point));
      }
      w.springs.push(carved.spring);
      this.host.commitTerrain('Draw river', 'Carving the river…');
    }
  }

  /** A spine line is kept for the next outline; an outline closes itself and is built. */
  private finishSketch(stroke: Point[]): void {
    if (this.spineMode) {
      if (stroke.length >= 2) this.spines.push(stroke);
      this.buildOptions();
      this.host.renderer.requestOverlay();
      return;
    }
    let area = 0;
    for (let i = 0, j = stroke.length - 1; i < stroke.length; j = i++) area += (stroke[j][0] + stroke[i][0]) * (stroke[j][1] - stroke[i][1]);
    if (stroke.length < 3 || Math.abs(area / 2) < 9) {
      this.host.toast('Draw a bigger outline — drag all the way round the shape.');
      return;
    }
    this.host.commitSketch({ points: stroke.map(([x, y]) => [x, y]), mode: this.sketchMode, roughness: this.roughness, spines: this.sketchMode === 'add' ? this.spines : [] });
    if (this.sketchMode === 'add') this.spines = [];
    this.buildOptions();
  }

  private click(wx: number, wy: number, e: PointerEvent): void {
    if (this.tool !== 'select') return;
    const { doc, renderer } = this.host;
    const p = this.local(e);
    const text = this.hitNote(p.x, p.y, 'text');
    if (text >= 0) {
      this.host.inspectText(text, p.x, p.y);
      return;
    }
    const id = this.hitSettlement(p.x, p.y);
    if (id >= 0) {
      this.host.inspectSettlement(id, p.x, p.y);
      return;
    }
    const dec = renderer.decorAt(wx, wy);
    if (dec) {
      this.host.inspectDecor(dec.kind, dec.ox, dec.oy, p.x, p.y);
      return;
    }
    if (renderer.decor && renderer.layers.title && hitTitle(renderer.decor, wx, wy)) {
      this.host.inspectTitle(p.x, p.y);
      return;
    }
    // A mountain range, wood, desert, lake or sea name.
    for (const f of renderer.placedFeatures) {
      if (f.boxes.some((b) => p.x >= b.x0 - 2 && p.x <= b.x1 + 2 && p.y >= b.y0 - 2 && p.y <= b.y1 + 2)) {
        this.host.inspectFeature(f.id, p.x, p.y);
        return;
      }
    }
    // A fief's name opens its house.
    for (const f of renderer.placedFiefs) {
      if (p.x >= f.box.x0 - 2 && p.x <= f.box.x1 + 2 && p.y >= f.box.y0 - 2 && p.y <= f.box.y1 + 2 && this.host.inspectHouse) {
        if (this.host.focusFief) this.host.focusFief(f.id);
        else this.host.inspectHouse(f.id, p.x, p.y);
        return;
      }
    }
    // With the map washed by fief, the ground itself is the fief: fly to it and open its house.
    const fiefId = this.fiefUnder(wx, wy);
    if (fiefId >= 0 && this.host.focusFief) {
      this.showFiefTip(-1, 0, 0);
      this.host.focusFief(fiefId);
      return;
    }
    const { width: W, height: H } = doc.world.params;
    const x = Math.round(wx);
    const y = Math.round(wy);
    if (x >= 0 && y >= 0 && x < W && y < H) {
      const k = doc.world.political.territory[y * W + x];
      if (k >= 0 && doc.world.hydro.water[y * W + x] === 0) {
        this.host.inspectKingdom(k, p.x, p.y);
        return;
      }
    }
    this.host.closeInspector();
  }

  /** The grip of the selected area name under a screen point (CSS px), if any. */
  hitGrip(sx: number, sy: number, touch = false): { id: number; grip: number } | null {
    const r = this.host.renderer;
    const hl = r.highlightNote;
    if (hl?.kind !== 'text') return null;
    const t = findText(this.host.doc.world.notes, hl.id);
    if (!t) return null;
    const { x, y, zoom } = r.camera;
    const reach = touch ? 22 : 11;
    let best: { id: number; grip: number } | null = null;
    let bestD = reach;
    textGrips(t.pts).forEach(([gx, gy], i) => {
      const d = Math.hypot(gx * zoom + x - sx, gy * zoom + y - sy);
      if (d <= bestD) {
        bestD = d;
        best = { id: t.id, grip: i };
      }
    });
    return best;
  }

  /** Pin or area name under a screen point (CSS px), or -1. */
  hitNote(sx: number, sy: number, kind: 'pin' | 'text'): number {
    for (const n of this.host.renderer.placedNotes) {
      if (n.kind !== kind) continue;
      if (n.boxes.some((b) => sx >= b.x0 - 3 && sx <= b.x1 + 3 && sy >= b.y0 - 3 && sy <= b.y1 + 3)) return n.id;
    }
    return -1;
  }

  /** Ruler readout: length of the route and how long it takes on foot, on horse and by ship. */
  private measurePanel(): HTMLElement {
    const box = document.createElement('div');
    box.className = 'measure-readout';
    const km = pathKm(this.measurePts);
    if (this.measurePts.length < 2) {
      box.textContent = 'Click the start of the route';
      return box;
    }
    const total = document.createElement('strong');
    total.textContent = formatKm(km);
    total.title = `${this.measurePts.length} points`;
    box.append(total);
    for (const t of TRAVEL) {
      const s = document.createElement('span');
      s.textContent = `${t.label}: ${travelTime(km, t.kmPerDay)}`;
      s.title = `${t.kmPerDay} km a day`;
      box.append(s);
    }
    const clear = document.createElement('button');
    clear.className = 'btn';
    clear.textContent = 'Clear';
    clear.addEventListener('click', () => {
      this.measurePts = [];
      this.measureDone = false;
      this.buildOptions();
      this.host.renderer.requestOverlay();
    });
    box.append(clear);
    return box;
  }

  /** Settlement under a screen point (icon or label), or -1. */
  hitSettlement(sx: number, sy: number): number {
    let best = -1;
    let bestD = Infinity;
    for (const p of this.host.renderer.placed) {
      const d = Math.hypot(p.sx - sx, p.sy - sy);
      if (d <= p.r + 6 && d < bestD) {
        best = p.id;
        bestD = d;
      } else if (p.label && sx >= p.label.x0 && sx <= p.label.x1 && sy >= p.label.y0 && sy <= p.label.y1 && bestD > 1000) {
        best = p.id;
        bestD = 1000;
      }
    }
    return best;
  }

  // ------------------------------------------------------------------ level tool

  /** Take the height under (wx, wy) as the Level target. Water can't be picked. */
  private pickHeight(wx: number, wy: number): boolean {
    const w = this.host.doc.world;
    const { width: W, height: H } = w.params;
    const x = Math.round(wx);
    const y = Math.round(wy);
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    const c = y * W + x;
    if (w.hydro.water[c] !== LAND) {
      this.host.toast('Pick the height from dry land.');
      return false;
    }
    this.levelTarget = w.heights[c];
    this.levelCell = c;
    this.picking = false;
    this.buildOptions();
    this.host.renderer.requestOverlay();
    return true;
  }

  /** Options-bar block: the picked height (metres and its map colour) and the Pick button. */
  private levelPanel(): HTMLElement {
    const box = document.createElement('div');
    box.className = 'level-target';
    const sw = document.createElement('span');
    sw.className = 'level-swatch';
    const text = document.createElement('span');
    const w = this.host.doc.world;
    if (this.levelTarget !== null) {
      const m = Math.round((this.levelTarget * METERS_PER_UNIT_LAND) / 10) * 10;
      text.textContent = `Level to ${m.toLocaleString('en')} m`;
      const c = this.levelCell >= 0 && this.levelCell < w.heights.length ? this.levelCell : 0;
      const r = this.host.renderer;
      sw.style.background = rgbToCss(r.style.landColor(w, c, r.landMode));
      box.title = 'The height new ground is brought to. Alt+click the map to pick another.';
    } else {
      text.textContent = 'No height picked';
      sw.classList.add('empty');
      box.title = 'Alt+click the map (or press Pick height, then click) to choose the height to level to.';
    }
    const pick = document.createElement('button');
    pick.className = 'btn';
    pick.textContent = this.picking ? 'Click the map…' : 'Pick height';
    pick.setAttribute('aria-pressed', String(this.picking));
    pick.title = 'Then click the map to take the height there (same as Alt+click)';
    pick.addEventListener('click', () => {
      this.picking = !this.picking;
      this.buildOptions();
      this.host.renderer.requestOverlay();
    });
    box.append(sw, text, pick);
    const drain = document.createElement('label');
    drain.className = 'level-drain';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = this.levelDrain;
    cb.addEventListener('change', () => {
      this.levelDrain = cb.checked;
      writeFlag('fmg.levelDrain', cb.checked);
    });
    drain.append(cb, document.createTextNode(' Dig a drainage channel'));
    drain.title = 'On: a flat lower than the ground round it gets a narrow outlet, so its water runs off as a river. Off: it is left to fill and becomes a lake.';
    box.append(drain);
    return box;
  }

  // ------------------------------------------------------------------ brushing

  /** Lake tool: a click on a lake drains it; a click or drag on land digs one. */
  private lake(stroke: Point[]): void {
    const { doc } = this.host;
    if (stroke.length === 0) return;
    const w = doc.world;
    const { width: W, height: H } = w.params;
    const [sx, sy] = stroke[0];
    const cell = Math.round(sy) * W + Math.round(sx);
    const dragged = stroke.some(([x, y]) => Math.hypot(x - sx, y - sy) > 1.5);
    if (!dragged && cell >= 0 && cell < W * H && w.hydro.lakeId[cell] >= 0) {
      doc.begin();
      const drained = drainLake(w.heights, W, w.hydro.lakeId, w.hydro.filled, cell);
      if (!drained) {
        doc.cancel();
        return;
      }
      const gone = new Set(drained.cells);
      w.lakeSeeds = w.lakeSeeds.filter((c) => !gone.has(c));
      this.host.commitTerrain('Drain lake', 'Draining the lake…');
      return;
    }
    doc.begin();
    const dug = digLake(w.heights, W, H, w.hydro.water, stroke, Math.max(2, this.size));
    if (!dug) {
      doc.cancel();
      this.host.toast('Lakes go on land: click or drag on dry ground (click a lake to drain it).');
      return;
    }
    w.lakeSeeds = [...w.lakeSeeds, dug.seed];
    this.host.commitTerrain('Make lake', 'Filling the lake…');
  }

  private dab(wx: number, wy: number): void {
    const { doc } = this.host;
    const w = doc.world;
    const { width: W, height: H } = w.params;
    // Dense dabs: the stroke reads as one smooth shape, not a row of stamps.
    const spacing = this.brushStroke ? this.brushStroke.spacing : Math.max(0.4, this.size * 0.25);
    const from = this.lastDab ?? [wx, wy];
    const dist = Math.hypot(wx - from[0], wy - from[1]);
    const steps = this.lastDab ? Math.floor(dist / spacing) : 1;
    for (let i = 1; i <= steps; i++) {
      const t = this.lastDab ? (i * spacing) / dist : 1;
      const x = from[0] + (wx - from[0]) * t;
      const y = from[1] + (wy - from[1]) * t;
      let rect: Rect;
      if (this.tool === 'biome') {
        rect = paintBiome(w.biomeOverride, w.biome, w.hydro.water, W, H, x, y, this.size, this.biome);
      } else if (this.brushStroke) {
        rect = this.brushStroke.dab(x, y);
      } else {
        rect = applyBrush(w.heights, W, H, x, y, this.size, this.strength, 'smooth');
      }
      this.dirty = unionRect(this.dirty, rect);
      this.lastDab = [x, y];
    }
    this.queuePreview();
  }

  // ------------------------------------------------------------------ lock area

  private lockDab(wx: number, wy: number): void {
    const w = this.host.doc.world;
    const { width: W, height: H } = w.params;
    const spacing = Math.max(0.4, this.size * 0.3);
    const from = this.lastDab ?? [wx, wy];
    const dist = Math.hypot(wx - from[0], wy - from[1]);
    const steps = this.lastDab ? Math.floor(dist / spacing) : 1;
    const lock = this.lockMode === 'lock';
    const r = this.size;
    let any = false;
    for (let i = 1; i <= steps; i++) {
      const t = this.lastDab ? (i * spacing) / dist : 1;
      const x = from[0] + (wx - from[0]) * t;
      const y = from[1] + (wy - from[1]) * t;
      for (const c of paintLocks(w, x, y, r, lock)) {
        this.paintLockCell(c % W, Math.floor(c / W), W, H, lock);
        any = true;
      }
      this.lastDab = [x, y];
    }
    if (any) this.host.renderer.requestOverlay();
  }

  private finishLock(): void {
    const { doc } = this.host;
    if (doc.world.locks && !doc.world.locks.some((v) => v)) doc.world.locks = undefined;
    if (!doc.commit(this.lockMode === 'lock' ? 'Lock area' : 'Unlock area', { kind: 'meta' })) doc.cancel();
    this.buildOptions();
  }

  private lockPanel(): HTMLElement[] {
    const w = this.host.doc.world;
    const g = document.createElement('div');
    g.className = 'chip-group';
    for (const [id, label, title] of [['lock', 'Lock', 'Paint ground to keep'], ['unlock', 'Unlock', 'Paint over locked ground to free it']] as const) {
      const b = document.createElement('button');
      b.textContent = label;
      b.title = title;
      b.setAttribute('aria-pressed', String(this.lockMode === id));
      b.addEventListener('click', () => {
        this.lockMode = id;
        for (const x of g.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
      });
      g.append(b);
    }
    const clear = document.createElement('button');
    clear.className = 'btn';
    clear.textContent = 'Clear locks';
    const any = hasLocks(w);
    clear.disabled = !any;
    clear.title = any ? 'Unlock everything (one undo step)' : 'Nothing is locked yet';
    clear.addEventListener('click', () => {
      const { doc } = this.host;
      doc.begin();
      doc.world.locks = undefined;
      if (!doc.commit('Clear locks', { kind: 'meta' })) doc.cancel();
      this.host.toast('Everything is unlocked. Ctrl+Z locks it again.');
      this.buildOptions();
    });
    const note = document.createElement('small');
    note.className = 'note';
    note.textContent = 'Locked ground keeps its heights and biomes when you re-roll the ground or the climate. Rivers can still change, and “Towns and realms” ignores locks.';
    return [optGroup('Mode', g, 'Lock keeps ground safe from Re-roll; Unlock frees it'), clear, note];
  }

  /** The hatch picture of the locked cells: a canvas two pixels per cell, drawn here cell by cell and blitted per frame. */
  private ensureLockLayer(): HTMLCanvasElement | null {
    const w = this.host.doc.world;
    const { width: W, height: H } = w.params;
    const S = 2;
    let cv = this.lockLayer;
    if (!cv || cv.width !== W * S || cv.height !== H * S) {
      cv = document.createElement('canvas');
      cv.width = W * S;
      cv.height = H * S;
      this.lockLayer = cv;
      this.lockPat = null;
      this.lockDirty = true;
    }
    if (!this.lockDirty) return cv;
    this.lockDirty = false;
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, cv.width, cv.height);
    const locks = w.locks;
    if (!locks) return cv;
    ctx.fillStyle = this.lockPat ??= lockPattern(ctx);
    for (let y = 0; y < H; y++) {
      let x = 0;
      while (x < W) {
        if (!locks[y * W + x]) {
          x++;
          continue;
        }
        const x0 = x;
        while (x < W && locks[y * W + x]) x++;
        ctx.fillRect(x0 * S, y * S, (x - x0) * S, S);
      }
    }
    return cv;
  }

  private paintLockCell(cx: number, cy: number, W: number, H: number, on: boolean): void {
    const S = 2;
    const cv = this.lockLayer;
    if (!cv || cv.width !== W * S || cv.height !== H * S || this.lockDirty) {
      // Not built yet (or stale): the next overlay builds it whole from the mask.
      this.lockDirty = true;
      return;
    }
    const ctx = cv.getContext('2d')!;
    if (on) {
      ctx.fillStyle = this.lockPat ??= lockPattern(ctx);
      ctx.fillRect(cx * S, cy * S, S, S);
    } else ctx.clearRect(cx * S, cy * S, S, S);
  }

  // ------------------------------------------------------------------ paint realm

  /** The realm being painted, or -1 for No owner; falls back to the first realm if it no longer exists. */
  private realmTarget(): number {
    const n = this.host.doc.world.political.kingdoms.length;
    if (this.realmId >= n) this.realmId = n ? 0 : -1;
    return this.realmId;
  }

  /** The house whose fief is painted: the chosen one if it still belongs to the chosen realm, else the realm's first house (royal). */
  private fiefTarget(): number {
    const w = this.host.doc.world;
    const k = this.realmTarget();
    const list = realmHouses(w, k);
    if (!list.length) return (this.fiefHouse = -1);
    const cur = findHouse(w, this.fiefHouse);
    if (!cur || cur.kingdom !== k) this.fiefHouse = list[0].id;
    return this.fiefHouse;
  }

  private houseHex(k: { color: number }, h: Parameters<typeof houseColor>[1]): string {
    const pal = this.host.renderer.style.political.palette;
    return pal[houseColor(k, h, pal.length) % pal.length];
  }

  private realmColour(): string {
    if (this.realmMode === 'fief') {
      const w = this.host.doc.world;
      const h = findHouse(w, this.fiefTarget());
      const k = h && w.political.kingdoms[h.kingdom];
      return h && k ? this.houseHex(k, h) : '#ffffff';
    }
    const id = this.realmTarget();
    const pal = this.host.renderer.style.political.palette;
    const k = this.host.doc.world.political.kingdoms[id];
    return k ? pal[k.color % pal.length] : '#ffffff';
  }

  private realmDab(wx: number, wy: number): void {
    const w = this.host.doc.world;
    const owner = this.realmTarget();
    const spacing = Math.max(0.4, this.size * 0.3);
    const from = this.lastDab ?? [wx, wy];
    const dist = Math.hypot(wx - from[0], wy - from[1]);
    const steps = this.lastDab ? Math.floor(dist / spacing) : 1;
    const { width: W } = w.params;
    let any = false;
    for (let i = 1; i <= steps; i++) {
      const t = this.lastDab ? (i * spacing) / dist : 1;
      const x = from[0] + (wx - from[0]) * t;
      const y = from[1] + (wy - from[1]) * t;
      let r: { cells: number[]; skippedCapital?: boolean };
      if (this.realmMode === 'fief') {
        const f = paintFiefClaims(w, x, y, this.size, this.fiefTarget());
        if (f.otherRealm) this.fiefOther = true;
        if (f.skippedSeat) this.fiefSeat = true;
        r = f;
      } else r = paintClaims(w, x, y, this.size, owner);
      if (r.skippedCapital) this.realmSkipped = true;
      if (r.cells.length) {
        this.realmWash ??= new Path2D();
        for (const c of r.cells) this.realmWash.rect(c % W, Math.floor(c / W), 1, 1);
        any = true;
      }
      this.lastDab = [x, y];
    }
    // Redrawing the borders costs a quarter of a second on a big map: while you drag, the painted cells show as a wash.
    if (any) this.host.renderer.requestOverlay();
  }

  private finishRealm(): void {
    const { doc } = this.host;
    const wash = this.realmWash;
    // Towns follow the land they stand on, and borders are worked out with the painted ones laid over.
    refreshTerritory(doc.world);
    const erasing = this.realmMode === 'realm' && this.realmTarget() < 0;
    const label = this.realmMode === 'fief' ? 'Paint fief' : erasing ? 'Remove realm land' : 'Paint realm';
    // The painted cells stay on show as the wash until a frame with the new borders replaces the old one: the borders are
    // rebuilt a little at a time, and meanwhile the last frame (from before the stroke) is what the page shows.
    const clearWash = () => {
      if (this.realmWash === wash) this.realmWash = null;
      this.host.renderer.requestOverlay();
    };
    if (wash) {
      this.host.renderer.afterPoliticalFrame(clearWash); // before the commit: it starts the rebuild
      window.setTimeout(clearWash, 8000); // never leave it up if no frame comes
    }
    const changed = doc.commit(label, { kind: 'political' });
    if (!changed) doc.cancel();
    if (!changed || !wash) clearWash();
    if (this.realmSkipped) this.host.toast('A capital keeps its own ground. To move a capital, change another town into one.');
    else if (this.fiefOther) this.host.toast('A fief stays inside its own realm. Land of other realms was left alone; switch to Realm borders to move them.');
    else if (this.fiefSeat) this.host.toast('A house keeps the ground its seat stands on.');
    this.realmSkipped = false;
    this.fiefOther = false;
    this.fiefSeat = false;
    this.buildOptions();
  }

  private realmPanel(): HTMLElement[] {
    const w = this.host.doc.world;
    const pal = this.host.renderer.style.political.palette;
    const modes = document.createElement('div');
    modes.className = 'chip-group realm-mode';
    for (const [id, label, tip] of [
      ['realm', 'Realm borders', 'Paint land into a realm, or take it out of every realm'],
      ['fief', 'Fiefs', 'Paint the fiefs inside one realm: pick a realm, then a house, and drag'],
    ] as const) {
      const b = document.createElement('button');
      b.textContent = label;
      b.title = tip;
      b.setAttribute('aria-pressed', String(this.realmMode === id));
      b.addEventListener('click', () => {
        this.realmMode = id;
        // Fiefs belong to a realm: "No owner" has none, so fall back to the first realm.
        if (id === 'fief' && this.realmId < 0 && w.political.kingdoms.length) this.realmId = 0;
        this.buildOptions();
        this.host.renderer.requestOverlay();
      });
      modes.append(b);
    }
    const fief = this.realmMode === 'fief';
    const g = document.createElement('div');
    g.className = 'chip-group realm-chips';
    const current = this.realmTarget();
    const chip = (id: number, label: string, colour: string | null) => {
      const b = document.createElement('button');
      b.setAttribute('aria-pressed', String(current === id));
      if (colour) {
        const sw = document.createElement('span');
        sw.className = 'swatch';
        sw.style.background = colour;
        b.append(sw);
      }
      b.append(label);
      b.title = id < 0 ? 'Land painted this way belongs to no realm' : fief ? `Show the houses of ${label}` : `Paint ${label}`;
      b.addEventListener('click', () => {
        this.realmId = id;
        if (fief) this.buildOptions();
        else for (const x of g.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
        this.host.renderer.requestOverlay();
      });
      g.append(b);
    };
    for (const k of w.political.kingdoms) chip(k.id, realmName(k), pal[k.color % pal.length]);
    if (!fief) chip(-1, 'No owner', null);
    const out: HTMLElement[] = [optGroup('Paint', modes, 'Realm borders move land between realms; Fiefs only divide a realm among its houses')];
    out.push(optGroup('Realm', g, fief ? 'The realm whose fiefs you paint' : 'Pick the realm to paint with, or No owner to take land out of every realm'));
    if (fief) {
      const hs = document.createElement('div');
      hs.className = 'chip-group house-chips';
      const list = current >= 0 ? realmHouses(w, current) : [];
      const target = this.fiefTarget();
      for (const h of list) {
        const b = document.createElement('button');
        b.setAttribute('aria-pressed', String(h.id === target));
        const sw = document.createElement('span');
        sw.className = 'swatch';
        sw.style.background = this.houseHex(w.political.kingdoms[current], h);
        b.append(sw, houseName(h));
        b.title = `Paint the fief of ${houseName(h)}`;
        b.addEventListener('click', () => {
          this.fiefHouse = h.id;
          for (const x of hs.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
          this.host.renderer.requestOverlay();
        });
        hs.append(b);
      }
      if (!list.length) {
        const none = document.createElement('p');
        none.className = 'hint';
        none.textContent = 'This realm has no houses yet. Open its card and add one.';
        hs.append(none);
      }
      out.push(optGroup('House', hs, 'Land you paint joins this house’s fief, inside its own realm only'));
    }
    const reset = document.createElement('button');
    reset.className = 'btn';
    const painted = fief ? hasPaintedFiefs(w) : hasPaintedBorders(w);
    reset.textContent = fief ? 'Reset fief borders' : 'Reset borders';
    reset.disabled = !painted;
    reset.title = painted
      ? fief ? 'Forget every fief border you painted; fiefs spread from their seats again (one undo step)' : 'Forget every border you painted; realms reach as far as the terrain lets them (one undo step)'
      : fief ? 'No fief borders are painted yet' : 'No borders are painted yet';
    reset.addEventListener('click', () => {
      const { doc } = this.host;
      doc.begin();
      if (fief) resetFiefClaims(doc.world);
      else resetClaims(doc.world);
      if (!doc.commit(fief ? 'Reset fief borders' : 'Reset borders', { kind: 'political' })) doc.cancel();
      this.host.toast(fief ? 'Fiefs spread from their seats again. Ctrl+Z brings your painting back.' : 'Borders are worked out from the terrain again. Ctrl+Z brings your painting back.');
      this.buildOptions();
    });
    out.push(reset);
    return out;
  }

  private queuePreview(): void {
    if (this.previewQueued) return;
    this.previewQueued = true;
    requestAnimationFrame(() => {
      this.previewQueued = false;
      if (!this.dirty) return;
      this.host.renderer.previewTerrain(this.dirty, { heights: this.tool !== 'biome' });
      this.dirty = null;
    });
  }

  // ------------------------------------------------------------------ overlay

  private drawOverlay(ctx: CanvasRenderingContext2D): void {
    const r = this.host.renderer;
    const { x, y, zoom } = r.camera;
    const line = (pts: Point[]) => {
      ctx.beginPath();
      pts.forEach(([wx, wy], i) => (i ? ctx.lineTo(wx * zoom + x, wy * zoom + y) : ctx.moveTo(wx * zoom + x, wy * zoom + y)));
    };
    if (this.tool === 'sketch' && this.spines.length) {
      // Spines waiting for the next outline.
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const sp of this.spines) {
        line(sp);
        ctx.strokeStyle = 'rgba(120, 85, 50, 0.35)';
        ctx.lineWidth = 9;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(60, 40, 20, 0.95)';
        ctx.lineWidth = 2;
        ctx.setLineDash([7, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }
    if (this.decorDrag?.moved) {
      // Where the picked decoration will stand: a dashed box the size of its picture.
      const d = this.decorDrag;
      const cur = r.findDecor(d.kind, d.ox, d.oy);
      if (cur) {
        const dx = d.to[0] - cur.x;
        const dy = d.to[1] - cur.y;
        ctx.save();
        ctx.strokeStyle = 'rgba(60, 40, 20, 0.9)';
        ctx.fillStyle = 'rgba(255, 242, 204, 0.4)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        const bx = (cur.box.x0 + dx) * zoom + x;
        const by = (cur.box.y0 + dy) * zoom + y;
        const bw = (cur.box.x1 - cur.box.x0) * zoom;
        const bh = (cur.box.y1 - cur.box.y0) * zoom;
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeRect(bx, by, bw, bh);
        ctx.restore();
      }
    }
    if (r.highlightDecor && this.tool === 'select' && !this.decorDrag?.moved) {
      const cur = r.findDecor(r.highlightDecor.kind, r.highlightDecor.ox, r.highlightDecor.oy);
      if (cur) {
        ctx.save();
        ctx.strokeStyle = 'rgba(60, 40, 20, 0.9)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        const pad = 2;
        ctx.strokeRect(cur.box.x0 * zoom + x - pad, cur.box.y0 * zoom + y - pad, (cur.box.x1 - cur.box.x0) * zoom + pad * 2, (cur.box.y1 - cur.box.y0) * zoom + pad * 2);
        ctx.restore();
      }
    }
    const hl = r.highlightNote;
    if (hl?.kind === 'text' && (this.tool === 'select' || this.tool === 'text')) {
      const t = findText(this.host.doc.world.notes, hl.id);
      if (t) {
        // Round grips along the curve: drag one to bend the name.
        ctx.save();
        for (const [gx, gy] of textGrips(t.pts)) {
          ctx.beginPath();
          ctx.arc(gx * zoom + x, gy * zoom + y, 6, 0, Math.PI * 2);
          ctx.fillStyle = '#fff2cc';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = 'rgba(60, 40, 20, 0.9)';
          ctx.stroke();
        }
        ctx.restore();
      }
    }
    if (this.stroke.length > 1) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      line(this.stroke);
      if (this.tool === 'sketch' && !this.spineMode) {
        // The outline closes itself: show the shape it will make.
        ctx.closePath();
        ctx.fillStyle = this.sketchMode === 'add' ? 'rgba(214, 190, 130, 0.35)' : 'rgba(70, 140, 200, 0.35)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.strokeStyle = this.sketchMode === 'add' ? '#fff2cc' : '#cfe9ff';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([8, 5]);
        ctx.stroke();
      } else if (this.tool === 'sketch') {
        ctx.strokeStyle = 'rgba(60, 40, 20, 0.95)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([7, 5]);
        ctx.stroke();
      } else if (this.tool === 'ridge') {
        ctx.strokeStyle = 'rgba(120, 85, 50, 0.35)';
        ctx.lineWidth = Math.max(4, this.size * 2 * zoom * 0.6);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(60, 40, 20, 0.9)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
      } else if (this.tool === 'text') {
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.strokeStyle = '#fff2cc';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
      } else if (this.tool === 'lake') {
        ctx.strokeStyle = 'rgba(60, 140, 210, 0.45)';
        ctx.lineWidth = Math.max(4, this.size * 2 * zoom);
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(40, 110, 180, 0.9)';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.restore();
    }
    if (this.realmWash && this.tool === 'realm') {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(zoom, zoom);
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = this.realmColour();
      ctx.fill(this.realmWash);
      ctx.restore();
    }
    if (this.tool === 'lock') {
      const layer = this.ensureLockLayer();
      const w = this.host.doc.world;
      if (layer && w.locks) {
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(layer, x, y, w.params.width * zoom, w.params.height * zoom);
        ctx.restore();
      }
    }
    if (this.tool === 'measure' && this.measurePts.length) this.drawMeasure(ctx);
    if (!this.mouse || !(BRUSH_TOOLS.has(this.tool) || this.tool === 'lake' || this.tool === 'realm' || this.tool === 'lock')) return;
    const rad = Math.max(2, this.size * zoom);
    ctx.save();
    ctx.beginPath();
    ctx.arc(this.mouse.x, this.mouse.y, rad, 0, Math.PI * 2);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.stroke();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = this.tool === 'lower' || this.tool === 'lake' ? '#9fd3ff' : this.tool === 'biome' ? '#c8f7a0' : this.tool === 'realm' ? this.realmColour() : this.tool === 'lock' ? (this.lockMode === 'lock' ? '#ffe08a' : '#b8c4d0') : this.tool === 'level' ? '#ffd27a' : '#fff2cc';
    if (this.tool === 'level' && (this.picking || this.levelTarget === null)) ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(this.mouse.x, this.mouse.y, 1.5, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.restore();
  }

  /** The ruler's route: a dashed line through its points, the rubber band to the cursor, the total at the end. */
  private drawMeasure(ctx: CanvasRenderingContext2D): void {
    const r = this.host.renderer;
    const { x, y, zoom } = r.camera;
    const pts = this.measurePts.map(([wx, wy]) => [wx * zoom + x, wy * zoom + y] as [number, number]);
    const live = !this.measureDone && this.mouse ? [...pts, [this.mouse.x, this.mouse.y] as [number, number]] : pts;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    live.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = '#ffe08a';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const [px, py] of pts) {
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#ffe08a';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.stroke();
    }
    const route: [number, number][] = live.map(([px, py]) => [(px - x) / zoom, (py - y) / zoom]);
    if (route.length > 1) {
      const [lx, ly] = live[live.length - 1];
      const label = formatKm(pathKm(route));
      ctx.font = '600 13px system-ui, sans-serif';
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(20, 24, 30, 0.88)';
      ctx.beginPath();
      ctx.roundRect(lx + 10, ly - 22, tw + 14, 22, 5);
      ctx.fill();
      ctx.fillStyle = '#ffe08a';
      ctx.fillText(label, lx + 17, ly - 6.5);
    }
    ctx.restore();
    // The readout in the options bar follows the cursor while the route is open.
    if (!this.measureDone && route.length > 1) {
      const out = this.options.querySelector('.measure-readout strong');
      if (out) out.textContent = formatKm(pathKm(route));
    }
  }

}

function iconButton(icon: string, title: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.innerHTML = icon;
  b.setAttribute('aria-label', title);
  b.addEventListener('click', onClick);
  return b;
}

function slider(label: string, min: number, max: number, step: number, value: number, onInput: (v: number) => void, unit = '', help = ''): HTMLElement {
  const l = document.createElement('label');
  l.className = 'opt';
  const out = document.createElement('output');
  out.textContent = `${value}${unit}`;
  const input = document.createElement('input');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(value);
  input.addEventListener('input', () => {
    out.textContent = `${input.value}${unit}`;
    onInput(Number(input.value));
  });
  const name = document.createElement('span');
  name.className = 'opt-name';
  name.append(label, out);
  l.append(name, input);
  if (help) {
    const h = document.createElement('small');
    h.textContent = help;
    l.append(h);
  }
  return l;
}

/** A named group of options (chips, swatches) with a short explanation. */
function optGroup(label: string, body: HTMLElement, help = ''): HTMLElement {
  const g = document.createElement('div');
  g.className = 'opt';
  const name = document.createElement('span');
  name.className = 'opt-name';
  name.textContent = label;
  g.append(name, body);
  if (help) {
    const h = document.createElement('small');
    h.textContent = help;
    g.append(h);
  }
  return g;
}

function biomeSwatch(style: Renderer['style'], world: MapDoc['world'], id: number): string {
  // Evaluate the style's land colour on a fake mid-height cell of that biome.
  const fake = {
    ...world,
    heights: Float32Array.of(0.15),
    biome: Uint8Array.of(id),
    biomeOverride: Uint8Array.of(id),
    climate: { ...world.climate, coastDist: Int32Array.of(99), temperature: Float32Array.of(10) },
  };
  return rgbToCss(style.landColor(fake as MapDoc['world'], 0, 'biome'));
}

/** Faint diagonal lines (dark and light, so they read on every land colour). Built once, shared. */
let lockTile: HTMLCanvasElement | null = null;
function lockPattern(ctx: CanvasRenderingContext2D): CanvasPattern {
  if (!lockTile) {
    lockTile = document.createElement('canvas');
    lockTile.width = lockTile.height = 8;
    const t = lockTile.getContext('2d')!;
    t.fillStyle = 'rgba(255, 255, 255, 0.10)';
    t.fillRect(0, 0, 8, 8);
    t.lineWidth = 1.4;
    t.strokeStyle = 'rgba(20, 16, 30, 0.55)';
    t.beginPath();
    t.moveTo(-1, 9);
    t.lineTo(9, -1);
    t.moveTo(-1, 5);
    t.lineTo(5, -1);
    t.moveTo(3, 9);
    t.lineTo(9, 3);
    t.stroke();
    t.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    t.beginPath();
    t.moveTo(-1, 7);
    t.lineTo(7, -1);
    t.moveTo(1, 9);
    t.lineTo(9, 1);
    t.stroke();
  }
  return ctx.createPattern(lockTile, 'repeat')!;
}
