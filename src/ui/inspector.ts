import type { MapDoc } from '../edit/history';
import {
  deleteKingdom,
  deleteSettlement,
  findSettlement,
  foundKingdom,
  setSettlementKind,
  suggestKingdomName,
  suggestName,
} from '../edit/political-edit';
import { BIOMES } from '../gen/biomes';
import { featureLabel, makeFeatureName, renameFeature, type FeatureKind } from '../gen/features';
import { cultureById } from '../gen/names';
import type { SettlementKind } from '../gen/political';
import { createRng } from '../core/random';
import { generateTitle } from '../gen/world';
import type { Renderer } from '../render/renderer';
import { deletePin, deleteText, findPin, findText, notesOf, PIN_KINDS, PIN_TITLES, type Notes, type PinKind } from '../gen/notes';
import { KM_PER_CELL } from '../gen/params';

/**
 * Floating editor card for whatever was clicked on the map: a settlement,
 * a kingdom or the map title. Every change is one undoable step.
 */
export class Inspector {
  private target: { kind: 'settlement' | 'kingdom' | 'title' | 'feature' | 'pin' | 'text'; id: number } | null = null;
  private at = { x: 0, y: 0 };

  constructor(
    private el: HTMLElement,
    private doc: MapDoc,
    private renderer: Renderer,
  ) {}

  get open(): boolean {
    return !this.el.hidden;
  }

  close(): void {
    this.el.hidden = true;
    this.target = null;
    if (this.renderer.highlightNote) {
      this.renderer.highlightNote = null;
      this.renderer.requestDraw();
    }
    if (this.renderer.highlight !== -1) {
      this.renderer.highlight = -1;
      this.renderer.requestDraw();
    }
  }

  settlement(id: number, sx: number, sy: number): void {
    this.target = { kind: 'settlement', id };
    this.at = { x: sx, y: sy };
    this.render();
  }

  kingdom(id: number, sx: number, sy: number): void {
    this.target = { kind: 'kingdom', id };
    this.at = { x: sx, y: sy };
    this.render();
  }

  /** A named region: mountain range, wood, desert, lake, sea, bay or ocean. */
  feature(id: number, sx: number, sy: number): void {
    this.target = { kind: 'feature', id };
    this.at = { x: sx, y: sy };
    this.render();
  }

  /** A pin: name, kind, note. */
  pin(id: number, sx: number, sy: number): void {
    this.target = { kind: 'pin', id };
    this.at = { x: sx, y: sy };
    this.render();
  }

  /** A free area name: its text and letter size. */
  text(id: number, sx: number, sy: number): void {
    this.target = { kind: 'text', id };
    this.at = { x: sx, y: sy };
    this.render();
  }

  title(sx: number, sy: number): void {
    this.target = { kind: 'title', id: 0 };
    this.at = { x: sx, y: sy };
    this.render();
  }

  /** Re-render after undo/redo or other changes; closes if the target is gone. */
  refresh(): void {
    if (!this.target || this.el.hidden) return;
    const w = this.doc.world;
    if (this.target.kind === 'settlement' && !findSettlement(w, this.target.id)) return this.close();
    if (this.target.kind === 'kingdom' && !w.political.kingdoms[this.target.id]) return this.close();
    if (this.target.kind === 'feature' && !this.renderer.features?.features[this.target.id]) return this.close();
    if (this.target.kind === 'pin' && !findPin(w.notes, this.target.id)) return this.close();
    if (this.target.kind === 'text' && !findText(w.notes, this.target.id)) return this.close();
    this.render();
  }

  /** Delete the selected settlement (keyboard Delete). */
  deleteSelected(): boolean {
    const t = this.target;
    if (t?.kind === 'pin' || t?.kind === 'text') {
      this.editNotes(t.kind === 'pin' ? 'Delete pin' : 'Delete area name', (n) => (t.kind === 'pin' ? deletePin(n, t.id) : deleteText(n, t.id)));
      this.close();
      return true;
    }
    if (this.target?.kind !== 'settlement') return false;
    const id = this.target.id;
    this.edit('Delete settlement', () => deleteSettlement(this.doc.world, id));
    this.close();
    return true;
  }

  private edit(label: string, fn: () => void): void {
    this.doc.begin();
    fn();
    this.doc.commit(label, { kind: 'political' });
  }

  private editNotes(label: string, fn: (n: Notes) => void): void {
    this.doc.begin();
    fn(notesOf(this.doc.world));
    this.doc.commit(label, { kind: 'meta' });
  }

  private render(): void {
    const t = this.target;
    if (!t) return;
    const el = this.el;
    if (t.kind === 'pin' || t.kind === 'text') {
      el.replaceChildren();
      el.hidden = false;
      this.renderer.highlightNote = { kind: t.kind, id: t.id };
      this.renderer.requestDraw();
      if (t.kind === 'pin') this.renderPin(t.id);
      else this.renderText(t.id);
      this.place();
      return;
    }
    el.replaceChildren();
    el.hidden = false;
    const w = this.doc.world;
    if (t.kind === 'settlement') {
      const s = findSettlement(w, t.id);
      if (!s) return this.close();
      this.renderer.highlight = s.id;
      this.renderer.requestDraw();
      el.append(header({ capital: 'Capital', town: 'Town', village: 'Village', fort: 'Fort' }[s.kind], () => this.close()));
      el.append(
        nameRow(s.name, (v) => this.edit(`Rename ${s.name}`, () => (findSettlement(this.doc.world, t.id)!.name = v)), () => suggestName(w, s.y * w.params.width + s.x)),
      );
      const kinds: [SettlementKind, string][] = [
        ['capital', 'Capital'],
        ['town', 'Town'],
        ['village', 'Village'],
        ['fort', 'Fort'],
      ];
      const g = document.createElement('div');
      g.className = 'chip-group row';
      for (const [k, label] of kinds) {
        const b = document.createElement('button');
        b.textContent = label;
        b.setAttribute('aria-pressed', String(s.kind === k));
        b.title = k === 'capital' && s.kind !== 'capital' ? (s.kingdom >= 0 ? 'Move the realm’s capital here' : 'Found a new kingdom here') : '';
        b.addEventListener('click', () => this.edit(`Make ${s.name} a ${label.toLowerCase()}`, () => setSettlementKind(this.doc.world, t.id, k)));
        g.append(b);
      }
      el.append(g);
      const c = s.y * w.params.width + s.x;
      const realm = s.kingdom >= 0 ? w.political.kingdoms[s.kingdom]?.name : 'Unclaimed land';
      el.append(meta(`${realm} · ${BIOMES[w.biome[c]].name}${s.port ? ' · port' : ''} · pop. ${s.population.toLocaleString('en')}`));
      const actions = document.createElement('div');
      actions.className = 'actions';
      if (s.kind !== 'capital') {
        actions.append(button('Found kingdom', () => this.edit(`Found kingdom at ${s.name}`, () => foundKingdom(this.doc.world, t.id))));
      }
      actions.append(
        button(
          'Delete',
          () => {
            this.edit(`Delete ${s.name}`, () => deleteSettlement(this.doc.world, t.id));
            this.close();
          },
          true,
        ),
      );
      el.append(actions);
    } else if (t.kind === 'kingdom') {
      const k = w.political.kingdoms[t.id];
      if (!k) return this.close();
      el.append(header('Realm', () => this.close()));
      el.append(nameRow(k.name, (v) => this.edit(`Rename ${k.name}`, () => (this.doc.world.political.kingdoms[t.id].name = v)), () => suggestKingdomName(w, k)));
      const cap = findSettlement(w, k.capital);
      el.append(meta(`Capital: ${cap?.name ?? '—'} · ${cultureById(k.culture).name} culture`));
      const sw = document.createElement('div');
      sw.className = 'swatches row';
      this.renderer.style.political.palette.forEach((color, i) => {
        const b = document.createElement('button');
        b.style.background = color;
        b.title = `Colour ${i + 1}`;
        b.setAttribute('aria-pressed', String(k.color === i));
        b.addEventListener('click', () => this.edit(`Recolour ${k.name}`, () => (this.doc.world.political.kingdoms[t.id].color = i)));
        sw.append(b);
      });
      el.append(sw);
      const actions = document.createElement('div');
      actions.className = 'actions';
      actions.append(
        button(
          'Dissolve realm',
          () => {
            this.edit(`Dissolve ${k.name}`, () => deleteKingdom(this.doc.world, t.id));
            this.close();
          },
          true,
        ),
      );
      el.append(actions);
    } else if (t.kind === 'feature') {
      const data = this.renderer.features;
      const f = data?.features[t.id];
      if (!data || !f) return this.close();
      el.append(header(FEATURE_TITLES[f.kind], () => this.close()));
      el.append(
        nameRow(
          featureLabel(w, data, f),
          (v) => {
            this.doc.begin();
            renameFeature(this.doc.world, data, f, v);
            this.doc.commit(`Rename ${FEATURE_TITLES[f.kind].toLowerCase()}`, { kind: 'meta' });
          },
          () => makeFeatureName(f.kind, createRng(`${w.params.seed}/feature/${Math.random()}`), null),
        ),
      );
      if (f.name !== featureLabel(w, data, f)) {
        const actions = document.createElement('div');
        actions.className = 'actions';
        actions.append(
          button(`Use generated name (${f.name})`, () => {
            this.doc.begin();
            renameFeature(this.doc.world, data, f, null);
            this.doc.commit('Reset name', { kind: 'meta' });
          }),
        );
        el.append(actions);
      }
    } else {
      el.append(header('Map title', () => this.close()));
      el.append(
        nameRow(
          w.title,
          (v) => {
            this.doc.begin();
            this.doc.world.title = v;
            this.doc.commit('Rename map', { kind: 'meta' });
          },
          () => generateTitle(`${w.params.seed}/${Math.random()}`),
        ),
      );
    }
    this.place();
  }

  private renderPin(id: number): void {
    const el = this.el;
    const w = this.doc.world;
    const p = findPin(w.notes, id);
    if (!p) return this.close();
    el.append(header(`${PIN_TITLES[p.kind]} pin`, () => this.close()));
    el.append(
      nameRow(
        p.name,
        (v) => this.editNotes(`Rename ${p.name}`, (n) => (findPin(n, id)!.name = v)),
        () => `${PIN_PREFIX[p.kind]} ${suggestName(w, Math.round(p.y) * w.params.width + Math.round(p.x))}`,
      ),
    );
    const g = document.createElement('div');
    g.className = 'chip-group row wrap';
    for (const k of PIN_KINDS) {
      const b = document.createElement('button');
      b.textContent = PIN_TITLES[k];
      b.setAttribute('aria-pressed', String(p.kind === k));
      b.addEventListener('click', () => this.editNotes(`Make ${p.name} a ${PIN_TITLES[k].toLowerCase()}`, (n) => (findPin(n, id)!.kind = k)));
      g.append(b);
    }
    el.append(g);
    const note = document.createElement('textarea');
    note.className = 'note-field';
    note.rows = 4;
    note.placeholder = 'Notes: history, who lives here, what is hidden…';
    note.value = p.note;
    note.addEventListener('keydown', (e) => e.stopPropagation());
    note.addEventListener('change', () => {
      if (note.value !== findPin(this.doc.world.notes, id)?.note) this.editNotes('Edit pin note', (n) => (findPin(n, id)!.note = note.value.slice(0, 4000)));
    });
    el.append(note);
    const km = (x: number) => Math.round(x * KM_PER_CELL);
    el.append(meta(`${km(p.x)} km east, ${km(p.y)} km south of the map's corner · drag the pin to move it`));
    const actions = document.createElement('div');
    actions.className = 'actions';
    actions.append(button('Delete', () => (this.editNotes(`Delete ${p.name}`, (n) => deletePin(n, id)), this.close()), true));
    el.append(actions);
  }

  private renderText(id: number): void {
    const el = this.el;
    const t = findText(this.doc.world.notes, id);
    if (!t) return this.close();
    el.append(header('Area name', () => this.close()));
    el.append(nameRow(t.text, (v) => this.editNotes(`Rename ${t.text}`, (n) => (findText(n, id)!.text = v.slice(0, 120))), () => t.text));
    const size = document.createElement('label');
    size.className = 'field';
    const out = document.createElement('output');
    out.textContent = `${t.size}`;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = '2';
    input.max = '30';
    input.step = '0.5';
    input.value = String(t.size);
    input.addEventListener('input', () => (out.textContent = input.value));
    input.addEventListener('change', () => this.editNotes('Resize area name', (n) => (findText(n, id)!.size = Number(input.value))));
    const lab = document.createElement('span');
    lab.className = 'field-label';
    lab.append('Letter height (cells) ', out);
    lab.title = 'How tall the letters are, in map cells: they grow and shrink with the map';
    size.append(lab, input);
    el.append(size);
    el.append(meta('To bend it differently, delete it and drag a new curve with the Area name tool (T).'));
    const actions = document.createElement('div');
    actions.className = 'actions';
    actions.append(button('Delete', () => (this.editNotes('Delete area name', (n) => deleteText(n, id)), this.close()), true));
    el.append(actions);
  }

  private place(): void {
    const el = this.el;
    const parent = el.parentElement!.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let x = this.at.x + 16;
    let y = this.at.y - 20;
    if (x + w > parent.width - 8) x = this.at.x - w - 16;
    if (y + h > parent.height - 8) y = parent.height - h - 8;
    el.style.left = `${Math.max(8, x)}px`;
    el.style.top = `${Math.max(8, y)}px`;
  }
}

const PIN_PREFIX: Record<PinKind, string> = {
  ruins: 'Ruins of',
  cave: 'Cave of',
  tower: 'Tower of',
  battlefield: 'Field of',
  temple: 'Temple of',
};

const FEATURE_TITLES: Record<FeatureKind, string> = {
  range: 'Mountain range',
  forest: 'Forest',
  desert: 'Desert',
  lake: 'Lake',
  ocean: 'Ocean',
  sea: 'Sea',
  bay: 'Bay',
};

function header(text: string, onClose: () => void): HTMLElement {
  const h = document.createElement('h3');
  h.textContent = text;
  const x = document.createElement('button');
  x.textContent = '×';
  x.title = 'Close (Esc)';
  x.addEventListener('click', onClose);
  h.append(x);
  return h;
}

function meta(text: string): HTMLElement {
  const p = document.createElement('p');
  p.className = 'meta';
  p.textContent = text;
  return p;
}

function button(text: string, onClick: () => void, danger = false): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = danger ? 'btn btn-danger' : 'btn';
  b.textContent = text;
  b.addEventListener('click', onClick);
  return b;
}

/** Text field + dice button; commits on Enter or blur. */
function nameRow(value: string, onCommit: (v: string) => void, suggest: () => string): HTMLElement {
  const row = document.createElement('div');
  row.className = 'row';
  const input = document.createElement('input');
  input.type = 'text';
  input.value = value;
  input.spellcheck = false;
  const commit = () => {
    const v = input.value.trim();
    if (v && v !== value) {
      value = v;
      onCommit(v);
    }
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      commit();
      input.blur();
    }
    if (e.key === 'Escape') {
      input.value = value;
      input.blur();
    }
    e.stopPropagation();
  });
  input.addEventListener('change', commit);
  const dice = document.createElement('button');
  dice.className = 'btn-icon';
  dice.textContent = '🎲';
  dice.title = 'Suggest a name';
  dice.addEventListener('click', () => {
    input.value = suggest();
    commit();
  });
  row.append(input, dice);
  return row;
}
