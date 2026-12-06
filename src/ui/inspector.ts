import type { MapDoc } from '../edit/history';
import {
  addHouse,
  canMoveToFief,
  deleteHouse,
  deleteKingdom,
  deleteSettlement,
  findHouse,
  findSettlement,
  foundKingdom,
  planAddHouse,
  autoRanks,
  manualRankCount,
  moveTownToFief,
  realmHouses,
  refreshTerritory,
  suggestHouseName,
  renameRealmPlaces,
  sampleRealmNames,
  setSettlementKind,
  suggestKingdomName,
  suggestName,
} from '../edit/political-edit';
import { MAX_REALMS } from '../gen/limits';
import { BIOMES } from '../gen/biomes';
import { featureLabel, featureShown, makeFeatureName, renameFeature, userFeatureName, type FeatureKind } from '../gen/features';
import { featureTh, getMapLang, houseLabel, houseName, houseTh, personTh, placeName, placeTh, realmName, realmTh, titleTh } from '../i18n/mapnames';
import { CULTURES, cultureById, parseNameList, type NameMode } from '../gen/names';
import type { SettlementKind } from '../gen/political';
import { createRng } from '../core/random';
import { generateTitle } from '../gen/world';
import type { Renderer } from '../render/renderer';
import { translateTree } from '../i18n/dom';
import { DECOR_NAMES, setDecor, type DecorKind, deletePin, deleteText, findPin, findText, notesOf, PIN_KINDS, PIN_TITLES, type Notes, type PinKind } from '../gen/notes';
import { KM_PER_CELL } from '../gen/params';
import { armsOf, cadetArms, CHARGE_IDS, CHARGES, defaultArms, DIVISION_IDS, DIVISIONS, SHAPE_IDS, SHAPES, TINCTURE_IDS, TINCTURES, type Arms, type Tincture } from '../gen/heraldry';
import { defaultRole, roleLabel, formatPopulation, GOVERNMENT_GROUPS, GOVERNMENTS, governmentOf, nameForGovernment, nameLooksGenerated, realmStats, ROLE_IDS, ROLES, roleOf, type Government, type Role } from '../gen/realm-info';
import { armsCanvas, tinctureColor } from '../render/heraldry';
import { courtOf, domainName, domainTh, fiefAreas, fiefStats, houseArms, houseColor, LOWEST_TIER, shownDomain, shownLeaderLine, type House } from '../gen/houses';

/**
 * Floating editor card for whatever was clicked on the map: a settlement,
 * a kingdom or the map title. Every change is one undoable step.
 */
export class Inspector {
  private target: { kind: 'settlement' | 'kingdom' | 'house' | 'title' | 'feature' | 'pin' | 'text'; id: number } | { kind: 'decor'; id: 0; what: DecorKind; ox: number; oy: number } | null = null;
  private at = { x: 0, y: 0 };
  /** "Update name to match" ticked: a new government renames a generated name. Kept across re-renders. */
  private matchName = true;
  /** A rename waiting for the user's answer (their own name, offered a government's form). Kept across re-renders. */
  private pendingRename: { kingdom: number; to: string } | null = null;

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
    this.pendingRename = null;
    if (this.renderer.highlightDecor) {
      this.renderer.highlightDecor = null;
      this.renderer.requestOverlay();
    }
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
    if (this.pendingRename && this.pendingRename.kingdom !== id) this.pendingRename = null;
    this.target = { kind: 'kingdom', id };
    this.at = { x: sx, y: sy };
    this.render();
  }

  /** A noble house and its fief. */
  house(id: number, sx: number, sy: number): void {
    this.target = { kind: 'house', id };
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

  /** A generated windmill, church, tower, ruin, ship or sea serpent: move it by dragging, or delete it. */
  decor(kind: DecorKind, ox: number, oy: number, sx: number, sy: number): void {
    this.target = { kind: 'decor', id: 0, what: kind, ox, oy };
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
    if (this.target.kind === 'house' && !findHouse(w, this.target.id)) return this.close();
    if (this.target.kind === 'feature' && !this.renderer.features?.features[this.target.id]) return this.close();
    if (this.target.kind === 'decor' && !this.renderer.findDecor(this.target.what, this.target.ox, this.target.oy)) return this.close();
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
    if (t?.kind === 'decor') {
      this.removeDecor(t.what, t.ox, t.oy);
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

  private removeDecor(kind: DecorKind, ox: number, oy: number): void {
    this.editNotes(`Delete ${DECOR_NAMES[kind].toLowerCase()}`, (n) => setDecor(n, kind, ox, oy, null));
    this.close();
  }

  private renderDecor(kind: DecorKind, ox: number, oy: number): void {
    const el = this.el;
    const cur = this.renderer.findDecor(kind, ox, oy);
    if (!cur) return this.close();
    el.append(header(DECOR_NAMES[kind], () => this.close()));
    el.append(meta('Drag it on the map to move it. Moves and deletions can be undone.'));
    const actions = document.createElement('div');
    actions.className = 'actions';
    actions.append(button('Delete', () => this.removeDecor(kind, ox, oy), true));
    const moved = Math.hypot(cur.x - cur.ox, cur.y - cur.oy) > 0.15;
    // An orphan (the generator no longer makes the original) has nothing to go back to.
    if (moved && this.renderer.hasGeneratedDecor(kind, ox, oy))
      actions.append(
        button('Put back', () => {
          this.editNotes(`Put back ${DECOR_NAMES[kind].toLowerCase()}`, (n) => setDecor(n, kind, ox, oy, [ox, oy]));
          this.close();
        }),
      );
    el.append(actions);
  }

  private render(): void {
    const t = this.target;
    if (!t) return;
    const el = this.el;
    if (t.kind === 'decor') {
      el.replaceChildren();
      el.hidden = false;
      this.renderer.highlightDecor = { kind: t.what, ox: t.ox, oy: t.oy };
      this.renderer.requestOverlay();
      this.renderDecor(t.what, t.ox, t.oy);
      this.place();
      return;
    }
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
        nameFields({
          en: s.name,
          th: s.nameTh,
          autoTh: placeTh({ name: s.name }),
          suggest: () => suggestName(w, s.y * w.params.width + s.x),
          onEn: (v) => this.edit(`Rename ${s.name}`, () => (findSettlement(this.doc.world, t.id)!.name = v)),
          onTh: (v) => this.edit(`Thai name of ${s.name}`, () => setTh(findSettlement(this.doc.world, t.id)!, v)),
        }),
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
        const noRoom = k === 'capital' && s.kingdom < 0 && w.political.kingdoms.length >= MAX_REALMS;
        b.title = noRoom ? `A map holds at most ${MAX_REALMS} realms` : k === 'capital' && s.kind !== 'capital' ? (s.kingdom >= 0 ? 'Move the realm’s capital here' : 'Found a new kingdom here') : '';
        b.disabled = noRoom;
        b.addEventListener('click', () => this.edit(`Make ${s.name} a ${label.toLowerCase()}`, () => setSettlementKind(this.doc.world, t.id, k)));
        g.append(b);
      }
      el.append(g);
      const c = s.y * w.params.width + s.x;
      const sk = s.kingdom >= 0 ? w.political.kingdoms[s.kingdom] : undefined;
      const realm = sk ? realmName(sk) : 'Unclaimed land';
      el.append(meta(`${realm} · ${BIOMES[w.biome[c]].name}${s.port ? ' · on the coast' : ''}`));
      const facts = document.createElement('div');
      facts.className = 'facts';
      const role = roleOf(w, s);
      facts.append(
        selectField('Role', ROLE_IDS.map((r) => [r, roleLabel(w, s, r) + (r === defaultRole(w, s) ? ' (auto)' : '')]), role, (v) =>
          this.edit(`Make ${s.name} a ${ROLES[v as Role].toLowerCase()}`, () => (findSettlement(this.doc.world, t.id)!.role = v as Role)),
          'What the place lives by. Until you choose, it is read from the map: coast, hills, rivers'),
        numberField('Population', s.population, 0, 5_000_000, (v) => this.edit(`Population of ${s.name}`, () => (findSettlement(this.doc.world, t.id)!.population = v)), 'People living in the town itself'),
      );
      el.append(facts);
      el.append(...this.fiefRow(s.id));
      el.append(notesField(s.notes ?? '', 'Notes: who rules here, trade, rumours, what travellers see…', (v) => this.edit(`Notes on ${s.name}`, () => setNote(findSettlement(this.doc.world, t.id)!, v))));
      const actions = document.createElement('div');
      actions.className = 'actions';
      if (s.kind !== 'capital') {
        const found = button('Found kingdom', () => this.edit(`Found kingdom at ${s.name}`, () => foundKingdom(this.doc.world, t.id)));
        if (w.political.kingdoms.length >= MAX_REALMS) {
          found.disabled = true;
          found.title = `A map holds at most ${MAX_REALMS} realms`;
        }
        actions.append(found);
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
      const cap = findSettlement(w, k.capital);
      const arms = armsOf(w.params.seed, k, !!cap?.port);
      const top = document.createElement('div');
      top.className = 'realm-top';
      const shield = armsCanvas(arms, 76, this.renderer.style.id === 'vintage');
      shield.title = 'The realm’s coat of arms (change it below)';
      const right = document.createElement('div');
      right.className = 'realm-head';
      right.append(
        nameFields({
          en: k.name,
          th: k.nameTh,
          autoTh: realmTh({ name: k.name }),
          suggest: () => suggestKingdomName(w, k),
          onEn: (v, dice) =>
            this.edit(`Rename ${k.name}`, () => {
              const kk = this.doc.world.political.kingdoms[t.id];
              kk.name = v;
              // A name made by the dice is still a generated one; only typing makes it the user's own.
              if (!dice) kk.nameEdited = true;
            }),
          onTh: (v) => this.edit(`Thai name of ${k.name}`, () => setTh(this.doc.world.political.kingdoms[t.id], v)),
        }),
      );
      right.append(this.governmentField(t.id, governmentOf(k)));
      top.append(shield, right);
      el.append(top);
      const st = realmStats(w, k.id);
      const facts = document.createElement('dl');
      facts.className = 'fact-list';
      const fact = (name: string, value: string, tip = '') => {
        const dt = document.createElement('dt');
        dt.textContent = name;
        const dd = document.createElement('dd');
        dd.textContent = value;
        if (tip) dd.title = tip;
        facts.append(dt, dd);
      };
      fact('Capital', cap ? placeName(cap) : '—');
      fact('Population', formatPopulation(st.population), `About ${st.urban.toLocaleString('en')} in towns and villages and ${st.rural.toLocaleString('en')} on the land around them (an estimate from the realm's size and how fertile it is)`);
      fact('Land', `${Math.round(st.area).toLocaleString('en')} km²`);
      fact('Places', `${st.towns} town${st.towns === 1 ? '' : 's'}, ${st.villages} village${st.villages === 1 ? '' : 's'}${st.forts ? `, ${st.forts} fort${st.forts === 1 ? '' : 's'}` : ''}`);
      fact('Culture', cultureById(k.culture).name);
      el.append(facts);
      el.append(this.housesList(t.id));
      el.append(this.armsEditor(t.id, arms));
      el.append(this.namesEditor(t.id));
      const sw = document.createElement('div');
      sw.className = 'swatches row';
      sw.title = 'The realm’s colour on the map';
      this.renderer.style.political.palette.forEach((color, i) => {
        const b = document.createElement('button');
        b.style.background = color;
        b.title = `Colour ${i + 1}`;
        b.setAttribute('aria-pressed', String(k.color === i));
        b.addEventListener('click', () => this.edit(`Recolour ${k.name}`, () => (this.doc.world.political.kingdoms[t.id].color = i)));
        sw.append(b);
      });
      el.append(sw);
      el.append(notesField(k.notes ?? '', 'History: how the realm was founded, its wars, its rulers…', (v) => this.edit(`History of ${k.name}`, () => setNote(this.doc.world.political.kingdoms[t.id], v))));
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
    } else if (t.kind === 'house') {
      this.renderHouse(t.id);
    } else if (t.kind === 'feature') {
      const data = this.renderer.features;
      const f = data?.features[t.id];
      if (!data || !f) return this.close();
      el.append(header(FEATURE_TITLES[f.kind], () => this.close()));
      el.append(
        nameFields({
          en: featureLabel(w, data, f),
          th: userFeatureName(w, data, f)?.nameTh,
          autoTh: featureTh(userFeatureName(w, data, f)?.name ?? f.name),
          suggest: () => makeFeatureName(f.kind, createRng(`${w.params.seed}/feature/${Math.random()}`), null),
          onEn: (v) => {
            this.doc.begin();
            renameFeature(this.doc.world, data, f, v);
            this.doc.commit(`Rename ${FEATURE_TITLES[f.kind].toLowerCase()}`, { kind: 'meta' });
          },
          onTh: (v) => {
            this.doc.begin();
            renameFeature(this.doc.world, data, f, featureLabel(this.doc.world, data, f), v);
            this.doc.commit(`Thai name of ${FEATURE_TITLES[f.kind].toLowerCase()}`, { kind: 'meta' });
          },
        }),
      );
      if (userFeatureName(w, data, f)) {
        const actions = document.createElement('div');
        actions.className = 'actions';
        actions.append(
          button(`Use generated name (${featureShown(w, data, { ...f, name: f.name })})`, () => {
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
        nameFields({
          en: w.title,
          th: w.titleTh,
          autoTh: titleTh(w.title),
          suggest: () => generateTitle(`${w.params.seed}/${Math.random()}`),
          onEn: (v) => {
            this.doc.begin();
            this.doc.world.title = v;
            this.doc.commit('Rename map', { kind: 'meta' });
          },
          onTh: (v) => {
            this.doc.begin();
            if (v) this.doc.world.titleTh = v;
            else delete this.doc.world.titleTh;
            this.doc.commit('Thai name of the map', { kind: 'meta' });
          },
        }),
      );
    }
    this.place();
  }

  /**
   * The Government list (grouped) with "Update name to match". Choosing a government renames a generated
   * name in the same undo step; a name the user made themselves is only offered the new form.
   */
  private governmentField(id: number, current: Government): HTMLElement {
    const box = document.createElement('div');
    box.className = 'gov-field';
    const sel = document.createElement('select');
    for (const g of GOVERNMENT_GROUPS) {
      const og = document.createElement('optgroup');
      og.label = g.title;
      for (const gid of g.ids) {
        const o = document.createElement('option');
        o.value = gid;
        o.textContent = GOVERNMENTS[gid];
        og.append(o);
      }
      sel.append(og);
    }
    sel.value = current;
    sel.addEventListener('change', () => this.setGovernment(id, sel.value as Government));
    box.append(labelled('Government', sel, 'How the realm is ruled. Until you choose, it is read from the realm’s name and culture'));
    const match = document.createElement('label');
    match.className = 'check gov-match';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = this.matchName;
    cb.addEventListener('change', () => {
      this.matchName = cb.checked;
      if (!cb.checked) this.pendingRename = null;
    });
    match.title = 'When you change the government, write the realm’s name to match it: “Empire of Line”, “Kingdom of Line”. A name you typed yourself is never changed without asking';
    match.append(cb, 'Update name to match');
    box.append(match);
    const p = this.pendingRename;
    const k = this.doc.world.political.kingdoms[id];
    if (p && p.kingdom === id && k && p.to !== k.name) {
      const ask = document.createElement('div');
      ask.className = 'gov-ask';
      ask.setAttribute('role', 'alert');
      const q = document.createElement('p');
      q.className = 'meta';
      q.textContent = `You named this realm yourself. Rename it to “${p.to}”?`;
      const row = document.createElement('div');
      row.className = 'actions';
      row.append(
        button('Rename', () => {
          this.pendingRename = null;
          this.edit(`Rename ${k.name} to match`, () => (this.doc.world.political.kingdoms[id].name = p.to));
        }),
        button('Keep my name', () => {
          this.pendingRename = null;
          this.refresh();
        }),
      );
      ask.append(q, row);
      box.append(ask);
    }
    return box;
  }

  private setGovernment(id: number, g: Government): void {
    const k = this.doc.world.political.kingdoms[id];
    if (!k) return;
    const proposed = this.matchName ? nameForGovernment(k.name, g) : k.name;
    const rename = proposed !== k.name;
    const auto = rename && nameLooksGenerated(k);
    this.pendingRename = rename && !auto ? { kingdom: id, to: proposed } : null;
    this.edit(`${k.name}: ${GOVERNMENTS[g].toLowerCase()}`, () => {
      const kk = this.doc.world.political.kingdoms[id];
      kk.government = g;
      if (auto) kk.name = proposed;
    });
  }

  /** The realm's noble houses: a row each (arms, name, who leads, what the fief is called) that opens the house's card. */
  /** Set by the page: fly to a fief, light it and open its house. */
  focusFief?: (id: number) => void;

  private housesList(kingdomId: number): HTMLElement {
    const w = this.doc.world;
    const k = w.political.kingdoms[kingdomId];
    const box = document.createElement('div');
    box.className = 'houses-list';
    const muted = this.renderer.style.id === 'vintage';
    const areas = fiefAreas(w);
    // The royal house first, then by rank (Duke … Baron) and, within a rank, by land.
    const list = [...realmHouses(w, kingdomId)].sort((a, b) => Number(!!b.royal) - Number(!!a.royal) || (a.tier ?? LOWEST_TIER) - (b.tier ?? LOWEST_TIER) || (areas.get(b.id) ?? 0) - (areas.get(a.id) ?? 0) || a.id - b.id);
    const head = document.createElement('div');
    head.className = 'row houses-head';
    const title = document.createElement('span');
    title.className = 'field-label';
    title.textContent = `Noble houses (${list.length})`;
    title.title = 'Each house holds a fief of the realm. The ruling house holds the land round the capital. Click one for its card';
    const add = button('+ Add house', () => {
      let added: House | null = null;
      this.edit(`Add a house to ${k.name}`, () => (added = addHouse(this.doc.world, kingdomId)));
      if (added) this.house((added as House).id, this.at.x, this.at.y);
    });
    const plan = planAddHouse(w, kingdomId);
    add.disabled = !plan.ok;
    add.title = plan.ok ? 'Carve a new fief out of the realm’s biggest fief that has a free town, seated at that town' : plan.reason;
    const manual = manualRankCount(w, kingdomId);
    const auto = button('Set all ranks to automatic', () => this.edit(`Automatic ranks for ${k.name}`, () => autoRanks(this.doc.world, kingdomId)));
    auto.disabled = manual === 0;
    auto.title = manual === 0 ? 'Every house already has an automatic rank' : 'Work every house’s rank out again from the weight of its fief, dropping the ranks you set by hand. One undo step';
    head.append(title, add, auto);
    box.append(head);
    if (!plan.ok) {
      const why = document.createElement('div');
      why.className = 'meta houses-note';
      why.textContent = plan.reason;
      box.append(why);
    }
    for (const h of list) {
      const seat = findSettlement(w, h.seat);
      const row = document.createElement('button');
      row.className = 'house-row';
      row.title = `Open House ${houseName(h)}’s card`;
      row.append(armsCanvas(houseArms(w.params.seed, k, h, !!seat?.port), 22, muted));
      const text = document.createElement('span');
      text.className = 'house-text';
      const name = document.createElement('strong');
      name.textContent = houseLabel(h);
      const sub = document.createElement('span');
      sub.className = 'meta';
      sub.textContent = `${shownLeaderLine(k, h)} · ${shownDomain(k, h, seat)}`;
      text.append(name, sub);
      row.append(text);
      // The fief's shade on the map and its size: the list is ordered by the latter.
      const km2 = areas.get(h.id);
      if (km2 !== undefined) {
        const size = document.createElement('span');
        size.className = 'house-size';
        const dot = document.createElement('i');
        dot.className = 'fief-dot';
        dot.style.background = this.renderer.fiefHex?.(h.id) ?? '';
        dot.title = 'This fief’s shade on the map';
        const num = document.createElement('span');
        num.textContent = `${Math.round(km2).toLocaleString('en-US')} km²`;
        size.append(dot, num);
        row.append(size);
      }
      row.addEventListener('click', () => (this.focusFief ? this.focusFief(h.id) : this.house(h.id, this.at.x, this.at.y)));
      box.append(row);
    }
    return box;
  }

  /** On a settlement's card: which fief (and house) it lies in, and a list to move it to another fief of its realm. */
  private fiefRow(settlementId: number): HTMLElement[] {
    const w = this.doc.world;
    const s = findSettlement(w, settlementId);
    const houses = w.political.houses;
    if (!s || !houses?.length || s.kingdom < 0) return [];
    const k = w.political.kingdoms[s.kingdom];
    const here = w.political.fiefTerritory?.[s.y * w.params.width + s.x] ?? -1;
    const holder = houses.find((h) => h.id === here);
    const seatOf = houses.find((h) => h.seat === s.id);
    const out: HTMLElement[] = [];
    const info = document.createElement('p');
    info.className = 'meta fief-info';
    info.textContent = holder ? `${shownDomain(k, holder, findSettlement(w, holder.seat))} · ${houseLabel(holder)}${seatOf ? ' (its seat)' : ''}` : 'Not in any fief';
    out.push(info);
    const mine = realmHouses(w, s.kingdom);
    if (mine.length > 1) {
      const sel = selectField(
        'Fief',
        mine.map((h) => [String(h.id), `${shownDomain(k, h, findSettlement(w, h.seat))} · ${houseLabel(h)}`]),
        String(here),
        (v) => {
          const id = Number(v);
          this.edit(`Move ${s.name} to another fief`, () => moveTownToFief(this.doc.world, settlementId, id));
        },
        seatOf ? 'A house’s seat always stays in its own fief' : 'Put this town into another fief of its realm: the ground round it is painted into that fief (one undo step)',
      );
      const select = sel.querySelector('select')!;
      select.disabled = !!seatOf;
      for (const o of select.options) if (!seatOf && !canMoveToFief(w, settlementId, Number(o.value)) && o.value !== String(here)) o.disabled = true;
      out.push(sel);
    }
    return out;
  }

  /** A noble house: who it is, what it holds, its arms, and what the user knows about it. */
  private renderHouse(id: number): void {
    const el = this.el;
    const w = this.doc.world;
    const h = findHouse(w, id);
    const k = h ? w.political.kingdoms[h.kingdom] : undefined;
    if (!h || !k) return this.close();
    const house = () => findHouse(this.doc.world, id)!;
    const seat = findSettlement(w, h.seat);
    const court = courtOf(k);
    const palette = this.renderer.style.political.palette;
    el.append(header(h.royal ? 'Ruling house' : 'Noble house', () => this.close()));
    const top = document.createElement('div');
    top.className = 'realm-top';
    const arms = houseArms(w.params.seed, k, h, !!seat?.port);
    const shield = armsCanvas(arms, 76, this.renderer.style.id === 'vintage');
    shield.title = h.royal ? 'The ruling house bears the realm’s arms' : 'A house bears its realm’s shield, pattern and colours with an emblem of its own (change it below)';
    const right = document.createElement('div');
    right.className = 'realm-head';
    right.append(
      labelled(
        'House',
        nameFields({
          en: h.name,
          th: h.nameTh,
          autoTh: houseTh({ name: h.name }),
          suggest: () => suggestHouseName(w, h.kingdom),
          onEn: (v) => this.edit(`Rename House ${h.name}`, () => (house().name = v)),
          onTh: (v) => this.edit(`Thai name of House ${h.name}`, () => setTh(house(), v)),
        }),
        'The family name, shown as “House …”',
      ),
      labelled(
        'Head of the house',
        nameFields({
          en: h.leader,
          th: h.leaderTh,
          autoTh: personTh({ leader: h.leader }),
          suggest: () => suggestHouseName(w, h.kingdom),
          onEn: (v) => this.edit(`New head of House ${h.name}`, () => (house().leader = v)),
          onTh: (v) => this.edit(`Thai name of the head of House ${h.name}`, () => setTh(house(), v, 'leaderTh')),
        }),
        shownLeaderLine(k, h),
      ),
    );
    top.append(shield, right);
    el.append(top);
    if (h.royal) {
      el.append(meta(`${court.ruler} of ${realmName(k)}. The ruling house cannot be dissolved.`));
    } else {
      el.append(
        selectField(
          'Rank',
          [['auto', 'Automatic (by size)'], ...court.ladder.map((t, i): [string, string] => [String(i), `${t} · ${court.domain[i]}`])],
          h.tierSet ? String(h.tier ?? LOWEST_TIER) : 'auto',
          (v) =>
            this.edit(`${h.name}: ${v === 'auto' ? 'automatic rank' : court.ladder[Number(v)]}`, () => {
              const hh = house();
              if (v === 'auto') {
                delete hh.tierSet;
                refreshTerritory(this.doc.world); // worked out from the land again
              }
              else {
                hh.tier = Number(v);
                hh.tierSet = true;
              }
            }),
          'The house’s rank, in the titles of the realm’s government. Automatic: by the weight of its land, people and towns (Duke is the heaviest, Baron the lightest); a rank you choose is never changed. Change the government and the titles follow',
        ),
      );
    }
    const fiefInput = (value: string, placeholder: string, lang: 'en' | 'th', save: (v: string) => void) => {
      const input = document.createElement('input');
      input.type = 'text';
      input.lang = lang;
      input.spellcheck = false;
      input.value = value;
      input.placeholder = placeholder;
      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') input.blur();
      });
      input.addEventListener('change', () => {
        const v = input.value.trim().slice(0, 80);
        if (v !== value) save(v);
      });
      return input;
    };
    const fiefEn = fiefInput(h.domain ?? '', domainName(k, { ...h, domain: undefined }, seat), 'en', (v) =>
      this.edit(`Name the fief of House ${h.name}`, () => {
        if (v) house().domain = v;
        else delete house().domain;
      }),
    );
    const fiefTh = fiefInput(h.domainTh ?? '', domainTh(k, { ...h, domain: undefined, domainTh: undefined }, seat), 'th', (v) =>
      this.edit(`Thai name of the fief of House ${h.name}`, () => setTh(house(), v || null, 'domainTh')),
    );
    const fiefBox = document.createElement('div');
    fiefBox.className = 'name-fields';
    const cap = (text: string) => {
      const c = document.createElement('small');
      c.className = 'name-cap';
      c.textContent = text;
      return c;
    };
    const fiefRows = [
      [fiefEn, cap('English name')],
      [fiefTh, cap('Thai name')],
    ];
    if (getMapLang() === 'th') fiefRows.reverse();
    for (const r of fiefRows) {
      const d = document.createElement('div');
      d.append(...r);
      fiefBox.append(d);
    }
    el.append(labelled('Fief name', fiefBox, 'The name of the land the house holds, shown on the map when zoomed in. Empty: made from the rank and the seat'));
    const st = fiefStats(w, h.id);
    const facts = document.createElement('dl');
    facts.className = 'fact-list';
    const fact = (name: string, value: string, tip = '') => {
      const dt = document.createElement('dt');
      dt.textContent = name;
      const dd = document.createElement('dd');
      dd.textContent = value;
      if (tip) dd.title = tip;
      facts.append(dt, dd);
    };
    fact('Realm', realmName(k));
    fact('Seat', seat ? `${placeName(seat)}${seat.kind === 'capital' ? ' (capital)' : ''}` : '—');
    fact('Land', `${Math.round(st.area).toLocaleString('en')} km²`);
    fact('Places', `${st.towns} town${st.towns === 1 ? '' : 's'}, ${st.villages} village${st.villages === 1 ? '' : 's'}`);
    el.append(facts);
    const sw = document.createElement('div');
    sw.className = 'swatches row';
    sw.title = 'The house’s colour: the dot beside its fief’s name on the map';
    const cur = houseColor(k, h, palette.length);
    palette.forEach((color, i) => {
      const b = document.createElement('button');
      b.style.background = color;
      b.title = `Colour ${i + 1}`;
      b.setAttribute('aria-pressed', String(cur === i));
      b.addEventListener('click', () => this.edit(`Recolour House ${h.name}`, () => (house().color = i)));
      sw.append(b);
    });
    const swLabel = document.createElement('span');
    swLabel.className = 'field-label';
    swLabel.textContent = 'Colour on the map';
    el.append(swLabel, sw);
    el.append(
      this.armsBox({
        arms,
        own: !!h.arms,
        set: (label, a) => this.edit(label, () => (house().arms = a)),
        reset: (label) => this.edit(label, () => delete house().arms),
        roll: () => ({ label: `New arms for House ${h.name}`, arms: cadetArms(armsOf(w.params.seed, k, !!seat?.port), `${w.params.seed}/house/${h.id}/${Math.random()}`, k.culture) }),
        resetText: h.royal ? 'Back to the realm’s arms' : 'Back to the realm’s arms with a difference',
      }),
    );
    el.append(notesField(h.notes ?? '', 'History, loyalties, rivals, enemies, marriages…', (v) => this.edit(`Notes on House ${h.name}`, () => setNote(house(), v))));
    const actions = document.createElement('div');
    actions.className = 'actions';
    actions.append(
      button('Back to the realm', () => this.kingdom(k.id, this.at.x, this.at.y)),
      (() => {
        const b = button(
          'Dissolve house',
          () => {
            this.edit(`Dissolve House ${h.name}`, () => deleteHouse(this.doc.world, id));
            this.kingdom(k.id, this.at.x, this.at.y);
          },
          true,
        );
        b.disabled = !!h.royal;
        b.title = h.royal ? 'The ruling house cannot be dissolved' : 'Its land passes to the neighbouring fiefs (one undo step)';
        return b;
      })(),
    );
    el.append(actions);
  }

  /** Whether the "Change the arms" section is open (kept across re-renders). */
  private armsOpen = false;

  /** Shape, division, colours and charge of a realm's arms; every change is one undo step. */
  private armsEditor(id: number, arms: Arms): HTMLElement {
    const kingdom = () => this.doc.world.political.kingdoms[id];
    return this.armsBox({
      arms,
      own: !!kingdom()?.arms,
      set: (label, a) => this.edit(label, () => (kingdom().arms = a)),
      reset: (label) => this.edit(label, () => delete kingdom().arms),
      roll: () => {
        const k = kingdom();
        const cap = findSettlement(this.doc.world, k.capital);
        return { label: `New arms for ${k.name}`, arms: defaultArms(`${this.doc.world.params.seed}/${Math.random()}`, k.id, k.culture, !!cap?.port) };
      },
      resetText: 'Back to the culture’s arms',
    });
  }

  /** The arms editor for anything that bears arms (a realm or a house): `own` says whether the arms are its own or made for it. */
  private armsBox(o: { arms: Arms; own: boolean; set: (label: string, a: Arms) => void; reset: (label: string) => void; roll: () => { label: string; arms: Arms }; resetText: string }): HTMLElement {
    const arms = o.arms;
    const box = document.createElement('details');
    box.className = 'more arms-editor';
    box.open = this.armsOpen;
    box.addEventListener('toggle', () => {
      this.armsOpen = box.open;
      // Taller now: keep the whole card on screen.
      this.place();
    });
    const sum = document.createElement('summary');
    sum.textContent = 'Change the coat of arms';
    box.append(sum);
    const set = (label: string, fn: (a: Arms) => void) => {
      const a: Arms = { ...arms, field: [...arms.field] as Arms['field'] };
      fn(a);
      o.set(label, a);
    };
    const muted = this.renderer.style.id === 'vintage';
    const tinctures = (label: string, value: Tincture, on: (t: Tincture) => void, help: string) => {
      const g = document.createElement('div');
      g.className = 'swatches tinctures';
      for (const tid of TINCTURE_IDS) {
        const b = document.createElement('button');
        b.style.background = tinctureColor(tid, muted);
        b.title = TINCTURES[tid].name;
        b.setAttribute('aria-label', `${label}: ${TINCTURES[tid].name}`);
        b.setAttribute('aria-pressed', String(value === tid));
        b.addEventListener('click', () => on(tid));
        g.append(b);
      }
      return labelled(label, g, help);
    };
    box.append(
      selectField('Shield', SHAPE_IDS.map((x) => [x, SHAPES[x]]), arms.shape, (v) => set('Change shield', (a) => (a.shape = v as Arms['shape']))),
      selectField('Pattern', DIVISION_IDS.map((x) => [x, DIVISIONS[x]]), arms.division, (v) => set('Change pattern', (a) => (a.division = v as Arms['division']))),
      tinctures('Field', arms.field[0], (x) => set('Change field colour', (a) => (a.field[0] = x)), 'The main colour'),
      tinctures('Pattern colour', arms.field[1], (x) => set('Change pattern colour', (a) => (a.field[1] = x)), 'Used by the pattern (split, cross, border…)'),
      selectField('Emblem', CHARGE_IDS.map((x) => [x, CHARGES[x]]), arms.charge, (v) => set('Change emblem', (a) => (a.charge = v as Arms['charge']))),
      tinctures('Emblem colour', arms.chargeTincture, (x) => set('Change emblem colour', (a) => (a.chargeTincture = x)), 'Gold or silver on a colour (or a colour on gold or silver) reads best'),
      selectField('How many', [['1', 'One emblem'], ['3', 'Three emblems']], String(arms.count), (v) => set('Change emblem count', (a) => (a.count = v === '3' ? 3 : 1))),
    );
    const actions = document.createElement('div');
    actions.className = 'actions';
    actions.append(
      button('🎲 New arms', () => {
        const r = o.roll();
        o.set(r.label, r.arms);
      }),
    );
    if (o.own) actions.append(button(o.resetText, () => o.reset('Reset arms')));
    box.append(actions);
    return box;
  }

  /** Whether the "Names" section is open (kept across re-renders). */
  private namesOpen = false;

  /**
   * The realm's language: the culture its names come from, or the user's own
   * list of names (used as they are, or as a model for new ones).
   */
  private namesEditor(id: number): HTMLElement {
    const w = this.doc.world;
    const k = w.political.kingdoms[id];
    const box = document.createElement('details');
    box.className = 'more names-editor';
    box.open = this.namesOpen;
    box.addEventListener('toggle', () => {
      this.namesOpen = box.open;
      this.place();
    });
    const sum = document.createElement('summary');
    const own = k.customNames?.length ?? 0;
    sum.textContent = own ? `Names: your list of ${own}` : `Names: ${cultureById(k.culture).name} language`;
    box.append(sum);
    const kingdom = () => this.doc.world.political.kingdoms[id];

    box.append(
      selectField('Language', CULTURES.map((c) => [c.id, c.name]), k.culture, (v) =>
        this.edit(`${k.name} speaks ${cultureById(v).name}`, () => {
          const kk = kingdom();
          // The realm keeps its look: arms and government stay as they were.
          kk.arms ??= armsOf(this.doc.world.params.seed, kk, !!findSettlement(this.doc.world, kk.capital)?.port);
          kk.government ??= governmentOf(kk);
          kk.culture = v;
        }),
        'The language new towns, villages and forts of this realm are named in (and their roof colours). Existing names stay until you rename them below'),
    );

    const list = document.createElement('textarea');
    list.className = 'note-field name-list';
    list.rows = 4;
    list.spellcheck = false;
    list.placeholder = 'Your own names: paste a list, one per line or separated by commas';
    list.value = (k.customNames ?? []).join('\n');
    list.addEventListener('keydown', (e) => e.stopPropagation());
    list.addEventListener('change', () => {
      const names = parseNameList(list.value);
      const before = (k.customNames ?? []).join('\n');
      if (names.join('\n') === before) return;
      this.edit(names.length ? `Name list for ${k.name}` : `Clear name list of ${k.name}`, () => {
        const kk = kingdom();
        if (names.length) kk.customNames = names;
        else {
          delete kk.customNames;
          delete kk.nameMode;
        }
      });
    });
    box.append(labelled('Your own names', list, 'Names from your world (a list from your notes, a real language, a book). With a list, new places in this realm are named from it instead of the language above'));

    if (own) {
      box.append(
        selectField(
          'Use the list',
          [
            ['list', 'In order, then new ones like them'],
            ['similar', 'As a model for new names'],
          ],
          k.nameMode ?? 'list',
          (v) => this.edit(`Name style of ${k.name}`, () => (kingdom().nameMode = v as NameMode)),
          'As it is: each new place takes the next unused name of your list. As a model: every new name is made up from the list’s letters, beginnings and endings, so it sounds like them but is new',
        ),
      );
    }

    const preview = document.createElement('p');
    preview.className = 'meta name-preview';
    const showPreview = () => {
      const names = document.createElement('span');
      names.setAttribute('translate', 'no');
      names.textContent = sampleRealmNames(this.doc.world, kingdom(), 5).join(', ');
      preview.replaceChildren('New places would be called: ', names);
      translateTree(preview);
    };
    showPreview();
    const again = document.createElement('button');
    again.className = 'btn-icon';
    again.textContent = '🎲';
    again.title = 'More examples';
    again.addEventListener('click', showPreview);
    const pv = document.createElement('div');
    pv.className = 'row name-preview-row';
    pv.append(preview, again);
    box.append(pv);

    const count = w.political.settlements.filter((s) => s.kingdom === id).length;
    if (count) {
      const actions = document.createElement('div');
      actions.className = 'actions';
      const b = button(`Rename its ${count} place${count === 1 ? '' : 's'}`, () =>
        this.edit(`Rename the places of ${kingdom().name}`, () => renameRealmPlaces(this.doc.world, id)),
      );
      b.title = 'Give every town, village and fort of this realm a new name in its language (one undo step)';
      actions.append(b);
      box.append(actions);
    }
    return box;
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
    el.append(meta('Drag the round dots along its curve to bend it.'));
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
    const keepClear = this.keepClear();
    if (keepClear) {
      // The card must not hide what it edits (an area name and its grips): try the corners of the map
      // on the far side of it first, and take the first spot that clears it.
      const mid = (keepClear.y0 + keepClear.y1) / 2;
      const rows = mid < parent.height / 2 ? [parent.height - h - 8, 8] : [8, parent.height - h - 8];
      const midX = (keepClear.x0 + keepClear.x1) / 2;
      // On a wide screen the tool rail stands on the left edge: keep clear of it too.
      const rail = document.getElementById('toolbar')?.getBoundingClientRect();
      const left = rail && rail.width < parent.width / 2 && rail.left - parent.left < 60 ? rail.right - parent.left + 8 : 8;
      const cols = midX < parent.width / 2 ? [parent.width - w - 8, left] : [left, parent.width - w - 8];
      const clear = (x: number, y: number) => x + w < keepClear.x0 - 6 || x > keepClear.x1 + 6 || y + h < keepClear.y0 - 6 || y > keepClear.y1 + 6;
      for (const y of rows) for (const x of cols) if (clear(x, y)) return this.moveTo(x, y);
      return this.moveTo(cols[0], rows[0]);
    }
    let x = this.at.x + 16;
    let y = this.at.y - 20;
    if (x + w > parent.width - 8) x = this.at.x - w - 16;
    if (y + h > parent.height - 8) y = parent.height - h - 8;
    this.moveTo(x, y);
  }

  private moveTo(x: number, y: number): void {
    let left = Math.max(8, x);
    let top = Math.max(8, y);
    // The panel toggle floats over the top left of the map (on a phone, where the panel is a drawer, it is always
    // there): a card's title and close button must not end up under it, so slide the card clear of it.
    const tog = document.getElementById('btn-panel')?.getBoundingClientRect();
    const parent = this.el.parentElement?.getBoundingClientRect();
    if (tog && parent && tog.width > 0) {
      const w = this.el.offsetWidth;
      const h = this.el.offsetHeight;
      const t = { l: tog.left - parent.left, r: tog.right - parent.left, t: tog.top - parent.top, b: tog.bottom - parent.top };
      const hits = left < t.r + 6 && left + w > t.l - 6 && top < t.b + 6 && top + h > t.t - 6;
      if (hits) {
        if (t.r + 8 + w <= parent.width - 8) left = t.r + 8;
        else {
          // Too narrow to go beside it: go below it, and shorten a tall card so it still fits (it scrolls).
          top = t.b + 8;
          this.el.style.maxHeight = `${Math.max(120, parent.height - top - 8)}px`;
        }
      }
    }
    if (top === Math.max(8, y)) this.el.style.maxHeight = '';
    this.el.style.left = `${left}px`;
    this.el.style.top = `${top}px`;
  }

  /** Screen box of what the open card edits and must not cover: an area name's whole curve, with room for its grips. */
  private keepClear(): { x0: number; y0: number; x1: number; y1: number } | null {
    const t = this.target;
    if (t?.kind !== 'text') return null;
    const text = findText(this.doc.world.notes, t.id);
    if (!text) return null;
    const { x, y, zoom } = this.renderer.camera;
    const pad = Math.max(12, text.size * zoom * 0.7);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [px, py] of text.pts) {
      x0 = Math.min(x0, px * zoom + x);
      x1 = Math.max(x1, px * zoom + x);
      y0 = Math.min(y0, py * zoom + y);
      y1 = Math.max(y1, py * zoom + y);
    }
    return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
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

interface NameFields {
  en: string;
  th?: string;
  /** What the rules spell in Thai while the user has typed no Thai name. */
  autoTh: string;
  suggest: () => string;
  onEn: (v: string, dice?: boolean) => void;
  /** `null`: clear the Thai name (the rule spells it again). */
  onTh: (v: string | null) => void;
}

/**
 * A name in both languages: the map language's field first (with the dice), the other below it. Typing a Thai name
 * is the user's own spelling; empty goes back to the transliteration shown as the placeholder.
 */
function nameFields(o: NameFields): HTMLElement {
  const box = document.createElement('div');
  box.className = 'name-fields';
  const en = document.createElement('div');
  en.className = 'name-en';
  const enRow = nameRow(o.en, o.onEn, o.suggest);
  enRow.querySelector('input')!.lang = 'en';
  enRow.querySelector('input')!.setAttribute('aria-label', 'English name');
  const enCap = document.createElement('small');
  enCap.className = 'name-cap';
  enCap.textContent = 'English name';
  en.append(enRow, enCap);
  const th = document.createElement('div');
  th.className = 'name-th';
  const input = document.createElement('input');
  input.type = 'text';
  input.lang = 'th';
  input.spellcheck = false;
  input.maxLength = 120;
  input.value = o.th ?? '';
  input.placeholder = o.autoTh;
  input.setAttribute('aria-label', 'Thai name');
  input.title = 'Your own Thai spelling. Left empty, the name is written in Thai automatically (shown in grey)';
  let value = input.value;
  const commit = () => {
    const v = input.value.trim().slice(0, 120);
    if (v === value) return;
    value = v;
    o.onTh(v || null);
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') input.blur();
    if (e.key === 'Escape') {
      input.value = value;
      input.blur();
    }
  });
  input.addEventListener('change', commit);
  const thCap = document.createElement('small');
  thCap.className = 'name-cap';
  thCap.textContent = 'Thai name';
  th.append(input, thCap);
  box.append(...(getMapLang() === 'th' ? [th, en] : [en, th]));
  return box;
}

function nameRow(value: string, onCommit: (v: string, dice?: boolean) => void, suggest: () => string): HTMLElement {
  const row = document.createElement('div');
  row.className = 'row';
  const input = document.createElement('input');
  input.type = 'text';
  input.value = value;
  input.spellcheck = false;
  const commit = (dice = false) => {
    const v = input.value.trim();
    if (v && v !== value) {
      value = v;
      onCommit(v, dice);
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
  input.addEventListener('change', () => commit());
  const dice = document.createElement('button');
  dice.className = 'btn-icon';
  dice.textContent = '🎲';
  dice.title = 'Suggest a name';
  dice.addEventListener('click', () => {
    input.value = suggest();
    commit(true);
  });
  row.append(input, dice);
  return row;
}

/** A labelled control with a one-line explanation (shown as a tooltip). */
function labelled(label: string, control: HTMLElement, help = ''): HTMLElement {
  const l = document.createElement('label');
  l.className = 'field';
  const name = document.createElement('span');
  name.className = 'field-label';
  name.textContent = label;
  if (help) l.title = help;
  l.append(name, control);
  return l;
}

function selectField(label: string, options: [string, string][], value: string, onChange: (v: string) => void, help = ''): HTMLElement {
  const sel = document.createElement('select');
  for (const [v, text] of options) {
    const o = document.createElement('option');
    o.value = v;
    o.textContent = text;
    sel.append(o);
  }
  sel.value = value;
  sel.addEventListener('change', () => onChange(sel.value));
  return labelled(label, sel, help);
}

function numberField(label: string, value: number, min: number, max: number, onChange: (v: number) => void, help = ''): HTMLElement {
  const input = document.createElement('input');
  input.type = 'number';
  input.min = String(min);
  input.max = String(max);
  input.step = '10';
  input.value = String(value);
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') input.blur();
  });
  input.addEventListener('change', () => {
    const v = Math.round(Math.min(max, Math.max(min, Number(input.value) || 0)));
    if (v !== value) onChange(v);
  });
  return labelled(label, input, help);
}

/** A notes box that records one undo step when you leave it. */
function notesField(value: string, placeholder: string, onCommit: (v: string) => void): HTMLElement {
  const note = document.createElement('textarea');
  note.className = 'note-field';
  note.rows = 3;
  note.placeholder = placeholder;
  note.value = value;
  note.addEventListener('keydown', (e) => e.stopPropagation());
  note.addEventListener('change', () => {
    if (note.value !== value) onCommit(note.value.slice(0, 8000));
  });
  return note;
}

/** Set a Thai spelling the user typed; `null` clears it (the rules spell the name again). */
function setTh(o: object, v: string | null, key: 'nameTh' | 'leaderTh' | 'domainTh' = 'nameTh'): void {
  const r = o as Record<string, string | undefined>;
  if (v) r[key] = v;
  else delete r[key];
}

function setNote(o: { notes?: string }, v: string): void {
  if (v.trim()) o.notes = v;
  else delete o.notes;
}
