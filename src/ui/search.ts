import { placeIndex, searchPlaces, type Place, type PlaceKind } from '../gen/search';
import type { World } from '../gen/world';
import type { Renderer } from '../render/renderer';

/**
 * "Find a place": a search box beside the tool rail (Ctrl+F or /). Typing
 * lists the towns, realms, landforms, seas, pins and area names that match;
 * choosing one flies the map there and rings it.
 */

export interface SearchHost {
  /** Fly to a fief, light it and open its house (a house or fief found by name). */
  focusFief?(id: number): void;
  renderer: Renderer;
  world(): World | null;
  /** Hide the tool options card while searching (and bring it back after). */
  onOpenChange?(open: boolean): void;
}

/** One small mark per kind of place, so a list of names reads at a glance. */
const MARK: Record<PlaceKind, string> = {
  capital: '♛',
  town: '●',
  village: '○',
  fort: '■',
  realm: '⚑',
  house: '♜',
  fief: '⛶',
  range: '▲',
  forest: '♣',
  desert: '∴',
  lake: '◍',
  ocean: '≈',
  sea: '≈',
  bay: '≈',
  pin: '⌖',
  area: '✎',
};

export class PlaceSearch {
  private input: HTMLInputElement;
  private list: HTMLUListElement;
  private hint: HTMLParagraphElement;
  private results: Place[] = [];
  private active = 0;
  private index: Place[] | null = null;
  private indexFor: unknown = null;

  constructor(
    private el: HTMLElement,
    private host: SearchHost,
  ) {
    el.replaceChildren();
    el.setAttribute('role', 'search');
    const head = document.createElement('div');
    head.className = 'search-head';
    this.input = document.createElement('input');
    this.input.type = 'search';
    this.input.id = 'in-search';
    this.input.placeholder = 'Find a town, realm, sea, pin…';
    this.input.autocomplete = 'off';
    this.input.spellcheck = false;
    this.input.setAttribute('aria-label', 'Find a place on the map');
    this.input.setAttribute('role', 'combobox');
    this.input.setAttribute('aria-controls', 'search-results');
    this.input.setAttribute('aria-expanded', 'false');
    const close = document.createElement('button');
    close.className = 'close';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Close search');
    close.title = 'Close (Esc)';
    close.addEventListener('click', () => this.close());
    head.append(this.input, close);
    this.list = document.createElement('ul');
    this.list.id = 'search-results';
    this.list.className = 'search-results';
    this.list.setAttribute('role', 'listbox');
    this.hint = document.createElement('p');
    this.hint.className = 'field-help';
    el.append(head, this.list, this.hint);

    this.input.addEventListener('input', () => this.update());
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!this.results.length) return;
        this.active = (this.active + (e.key === 'ArrowDown' ? 1 : -1) + this.results.length) % this.results.length;
        this.paint();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const p = this.results[this.active];
        if (p) this.go(p);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
    });
  }

  get isOpen(): boolean {
    return !this.el.hidden;
  }

  open(): void {
    const was = this.isOpen;
    this.el.hidden = false;
    if (!was) this.host.onOpenChange?.(true);
    this.update();
    this.input.focus();
    this.input.select();
  }

  close(): void {
    if (!this.isOpen) return;
    this.el.hidden = true;
    this.input.setAttribute('aria-expanded', 'false');
    this.host.onOpenChange?.(false);
    if (document.activeElement === this.input) this.input.blur();
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  /** The map changed (an edit, a rename, another map): build the list again when next needed. */
  invalidate(): void {
    this.index = null;
    if (this.isOpen) this.update();
  }

  private places(): Place[] {
    const w = this.host.world();
    if (!w) return [];
    const r = this.host.renderer;
    // Rebuilt when the world, its features or its realm shapes are new objects.
    const key = [w, r.features, r.realmShapes(), r.fiefShapes()];
    const same = Array.isArray(this.indexFor) && key.every((k, i) => (this.indexFor as unknown[])[i] === k);
    if (!this.index || !same) {
      this.index = placeIndex(w, r.features, r.realmShapes(), r.fiefShapes());
      this.indexFor = key;
    }
    return this.index;
  }

  private update(): void {
    const q = this.input.value;
    this.results = q.trim() ? searchPlaces(this.places(), q, 12) : [];
    this.active = 0;
    if (!q.trim()) this.hint.textContent = 'Type part of a name: towns, realms, noble houses, fiefs, mountains, woods, seas, pins and area names. ↑ ↓ to choose, Enter to go there.';
    else if (!this.results.length) this.hint.textContent = `Nothing on this map is called “${q.trim()}”.`;
    else this.hint.textContent = '';
    this.hint.hidden = !this.hint.textContent;
    this.paint();
  }

  private paint(): void {
    this.list.replaceChildren();
    this.input.setAttribute('aria-expanded', String(this.results.length > 0));
    this.results.forEach((p, i) => {
      const li = document.createElement('li');
      li.id = `search-r${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(i === this.active));
      li.className = `kind-${p.kind}`;
      const mark = document.createElement('span');
      mark.className = 'search-mark';
      mark.textContent = MARK[p.kind];
      mark.setAttribute('aria-hidden', 'true');
      const text = document.createElement('span');
      text.className = 'search-text';
      const name = document.createElement('strong');
      name.textContent = p.name;
      const detail = document.createElement('small');
      detail.textContent = p.detail;
      text.append(name, detail);
      li.append(mark, text);
      // pointerdown, not click: the list must not lose the press to the input's blur.
      li.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.active = i;
        this.go(p);
      });
      li.addEventListener('pointerenter', (e) => {
        if (e.pointerType !== 'mouse' || this.active === i) return;
        this.active = i;
        for (const el of this.list.children) el.setAttribute('aria-selected', String(el === li));
        this.input.setAttribute('aria-activedescendant', li.id);
      });
      this.list.append(li);
    });
    const act = this.results[this.active] ? `search-r${this.active}` : '';
    if (act) this.input.setAttribute('aria-activedescendant', act);
    else this.input.removeAttribute('aria-activedescendant');
    this.list.children[this.active]?.scrollIntoView?.({ block: 'nearest' });
  }

  /** Fly to a place and ring it. */
  go(p: Place): void {
    const r = this.host.renderer;
    if ((p.kind === 'house' || p.kind === 'fief') && this.host.focusFief) {
      this.close();
      this.host.focusFief(p.ref);
      return;
    }
    // The place fills about half the free screen; a town is shown with its surroundings.
    r.flyTo(p.x, p.y, r.zoomForSpan(p.span));
    const point = p.kind === 'capital' || p.kind === 'town' || p.kind === 'village' || p.kind === 'fort' || p.kind === 'pin';
    r.markPlace(p.x, p.y, point ? p.span * 0.16 : p.span * 0.6);
    this.close();
  }
}
