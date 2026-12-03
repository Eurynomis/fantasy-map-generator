import { downloadBlob, slug } from '../io/download';
import { whenEdited, type MapEntry, type MapLibrary } from '../io/library';

export interface LibraryHost {
  library: MapLibrary;
  /** Id of the map on screen (it is marked in the list). */
  currentId(): string | undefined;
  /** True when the map on screen has edits not yet in the list. */
  pending(): boolean;
  open(id: string): void;
  /** Store the map on screen now (so it shows in the list). */
  saveCurrent(): Promise<void>;
  /** A map on screen was renamed in the list: rename it on screen too. */
  renamedCurrent(title: string): void;
  /** The map on screen was deleted from the list: it carries on as a new, unsaved map. */
  deletedCurrent(): void;
  newWorld(): void;
  openFile(): void;
  toast(msg: string, ms?: number): void;
}

/**
 * The "My maps" dialog: every map kept in this browser with its picture, name
 * and when it was last edited; open, rename, duplicate or delete each.
 */
export class LibraryDialog {
  constructor(
    private dialog: HTMLDialogElement,
    private host: LibraryHost,
  ) {
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close();
    });
  }

  async open(): Promise<void> {
    if (this.host.pending()) await this.host.saveCurrent().catch(() => undefined);
    await this.render();
    if (!this.dialog.open) this.dialog.showModal();
  }

  close(): void {
    if (this.dialog.open) this.dialog.close();
  }

  private async render(): Promise<void> {
    const d = this.dialog;
    const h = this.host;
    let maps: MapEntry[] = [];
    let error = '';
    try {
      maps = await h.library.list();
    } catch (e) {
      error = e instanceof Error ? e.message : 'the browser refused';
    }
    d.replaceChildren();
    const head = document.createElement('header');
    head.className = 'help-head';
    const title = document.createElement('h2');
    title.textContent = 'My maps';
    const close = document.createElement('button');
    close.className = 'btn-icon';
    close.textContent = '×';
    close.title = 'Close (Esc)';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => d.close());
    head.append(title, close);
    const intro = document.createElement('p');
    intro.className = 'field-help';
    intro.textContent = 'Every map you edit is kept here, in this browser, as you work. Download a project file to move a map to another computer or keep a backup.';
    const bar = document.createElement('div');
    bar.className = 'btn-row library-bar';
    const btn = (label: string, tip: string, fn: () => void, cls = 'btn') => {
      const b = document.createElement('button');
      b.className = cls;
      b.textContent = label;
      b.title = tip;
      b.addEventListener('click', fn);
      return b;
    };
    bar.append(
      btn('✦ New world', 'Generate a new map (the one on screen stays in this list)', () => {
        d.close();
        h.newWorld();
      }),
      btn('Open file…', 'Add a project file (.json) saved from this app, or a My maps backup', () => {
        d.close();
        h.openFile();
      }),
      btn('Download all maps', 'Save every map kept here as one backup file (open it with “Open file…” to get them back)', () => void this.downloadAll()),
    );
    d.append(head, intro, bar);
    if (error) {
      const p = document.createElement('p');
      p.className = 'note warn';
      p.textContent = `Maps can't be kept in this browser: ${error}. Use “Download project file” to keep your work.`;
      d.append(p);
      return;
    }
    if (!maps.length) {
      const p = document.createElement('p');
      p.className = 'library-empty';
      p.textContent = 'No maps yet. Edit a map (rename it, add a town, raise land…) and it is kept here.';
      d.append(p);
      return;
    }
    const list = document.createElement('ul');
    list.className = 'library-list';
    const cur = h.currentId();
    for (const m of maps) list.append(this.card(m, m.id === cur));
    d.append(list);
  }

  /** Every kept map in one file, each map's stored text untouched. */
  async downloadAll(): Promise<void> {
    try {
      const b = await this.host.library.backup();
      if (!b.maps.length) {
        this.host.toast('There are no kept maps to download yet.', 4000);
        return;
      }
      downloadBlob(new Blob([JSON.stringify(b)], { type: 'application/json' }), `my-maps-backup-${b.savedAt.slice(0, 10)}.json`);
      this.host.toast(`Downloaded a backup of ${b.maps.length} map${b.maps.length === 1 ? '' : 's'}.`, 5000);
    } catch (e) {
      this.host.toast(`Could not make the backup: ${e instanceof Error ? e.message : 'the browser refused'}.`, 7000);
    }
  }

  /**
   * A map would not open: say why, and offer its stored data as a file. The map
   * itself is left exactly as it is in this browser.
   */
  explainFailure(title: string, reason: string, json: string | null): void {
    const d = this.dialog;
    d.replaceChildren();
    const head = document.createElement('header');
    head.className = 'help-head';
    const h2 = document.createElement('h2');
    h2.textContent = 'This map could not be opened';
    const close = document.createElement('button');
    close.className = 'btn-icon';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => d.close());
    head.append(h2, close);
    const p = document.createElement('p');
    p.className = 'note warn';
    p.textContent = `“${title}” could not be read: ${reason}.`;
    const p2 = document.createElement('p');
    p2.className = 'field-help';
    p2.textContent = 'Nothing was changed or deleted: the map is still stored in this browser. Download its raw data so a copy exists, then send it for repair.';
    const row = document.createElement('div');
    row.className = 'btn-row library-bar';
    const raw = document.createElement('button');
    raw.className = 'btn btn-go';
    raw.textContent = 'Download raw data';
    raw.disabled = json === null;
    raw.title = json === null ? 'There is no stored data for this map' : 'Save the stored data of this map as a file';
    raw.addEventListener('click', () => downloadBlob(new Blob([json ?? ''], { type: 'application/json' }), `${slug(title)}.raw.fmg.json`));
    const all = document.createElement('button');
    all.className = 'btn';
    all.textContent = 'Download all maps';
    all.addEventListener('click', () => void this.downloadAll());
    const back = document.createElement('button');
    back.className = 'btn';
    back.textContent = 'Back to My maps';
    back.addEventListener('click', () => void this.open());
    row.append(raw, all, back);
    d.append(head, p, p2, row);
    if (!d.open) d.showModal();
  }

  private card(m: MapEntry, current: boolean): HTMLElement {
    const h = this.host;
    const li = document.createElement('li');
    li.className = 'library-card';
    if (current) li.classList.add('current');
    const pic = document.createElement('button');
    pic.className = 'library-thumb';
    pic.title = current ? 'This map is open' : `Open “${m.title}”`;
    if (m.thumb) {
      const img = document.createElement('img');
      img.src = m.thumb;
      img.alt = '';
      pic.append(img);
    } else {
      pic.textContent = '🗺';
    }
    pic.addEventListener('click', () => this.openMap(m, current));
    const name = document.createElement('div');
    name.className = 'library-name';
    const t = document.createElement('strong');
    t.textContent = m.title;
    t.title = m.title;
    const when = document.createElement('span');
    when.className = 'library-when';
    when.textContent = `${current ? 'Open now · ' : ''}edited ${whenEdited(m.updatedAt)} · ${m.size}`;
    when.title = new Date(m.updatedAt).toLocaleString();
    name.append(t, when);
    const actions = document.createElement('div');
    actions.className = 'library-actions';
    const act = (label: string, tip: string, fn: (b: HTMLButtonElement) => void, danger = false) => {
      const b = document.createElement('button');
      b.className = danger ? 'btn btn-danger' : 'btn';
      b.textContent = label;
      b.title = tip;
      b.addEventListener('click', () => fn(b));
      actions.append(b);
      return b;
    };
    act('Open', current ? 'This map is already open' : 'Open this map (the one on screen stays in the list)', () => this.openMap(m, current)).disabled = current;
    act('Rename', 'Give the map a new name', () => this.rename(li, m, current));
    act('Duplicate', 'Make a copy to try ideas on', async () => {
      try {
        await h.library.duplicate(m.id);
        await this.render();
      } catch {
        h.toast('Could not copy the map.', 5000);
      }
    });
    act(
      'Delete',
      'Remove the map from this browser (click twice)',
      async (b) => {
        if (b.dataset.armed !== '1') {
          b.dataset.armed = '1';
          b.textContent = 'Delete for good?';
          window.setTimeout(() => {
            if (b.isConnected) {
              b.dataset.armed = '';
              b.textContent = 'Delete';
            }
          }, 4000);
          return;
        }
        await h.library.remove(m.id);
        if (current) h.deletedCurrent();
        h.toast(`Deleted “${m.title}”.`);
        await this.render();
      },
      true,
    );
    li.append(pic, name, actions);
    return li;
  }

  private openMap(m: MapEntry, current: boolean): void {
    if (current) {
      this.dialog.close();
      return;
    }
    this.dialog.close();
    this.host.open(m.id);
  }

  private rename(li: HTMLElement, m: MapEntry, current: boolean): void {
    const name = li.querySelector('.library-name strong') as HTMLElement;
    const input = document.createElement('input');
    input.type = 'text';
    input.value = m.title;
    input.maxLength = 120;
    input.setAttribute('aria-label', 'Map name');
    name.replaceWith(input);
    input.focus();
    input.select();
    let finished = false;
    const finish = async (keep: boolean) => {
      if (finished) return;
      finished = true;
      const v = input.value.trim();
      if (keep && v && v !== m.title) {
        await this.host.library.rename(m.id, v);
        if (current) this.host.renamedCurrent(v);
      }
      await this.render();
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') void finish(true);
      if (e.key === 'Escape') {
        e.preventDefault();
        void finish(false);
      }
    });
    input.addEventListener('blur', () => void finish(true));
  }
}
