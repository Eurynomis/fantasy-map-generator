import { normalizeTuning, THEMES, TUNING_KEYS, type Tuning } from '../gen/params';

interface Row {
  key: (typeof TUNING_KEYS)[number];
  label: string;
  low: string;
  high: string;
  help: string;
  /** Only does something when the ground is drawn again. */
  terrain?: boolean;
}

const ROWS: readonly Row[] = [
  { key: 'mountains', label: 'Mountain amount', low: 'fewer', high: 'more', help: 'How much of the land is high ground. Needs “Mountains and ground inland”.', terrain: true },
  { key: 'ruggedness', label: 'Mountain height', low: 'low, smooth', high: 'tall, jagged', help: 'How tall and rugged the ranges are. Needs “Mountains and ground inland”.', terrain: true },
  { key: 'temperature', label: 'World temperature', low: 'cold', high: 'hot', help: 'Warms or cools every place by up to 10 °C: tundra and glaciers spread when cold, deserts and jungle when hot.' },
  { key: 'moisture', label: 'Moisture', low: 'dry', high: 'wet', help: 'How much rain falls: dry means desert and steppe, wet means forest and swamp.' },
  { key: 'rivers', label: 'Rivers and lakes', low: 'few', high: 'many', help: 'How many streams, rivers and lakes there are (shallower hollows fill with water when many).' },
  { key: 'forest', label: 'Forest density', low: 'sparse', high: 'dense', help: 'Whether in-between ground becomes grassland or forest.' },
];

export interface TuningPanel {
  get(): Tuning | undefined;
  set(t: Tuning | undefined): void;
  /** Mountain sliders only work when the ground is redrawn. */
  setTerrainEnabled(on: boolean): void;
}

/**
 * The Re-roll sliders, theme buttons and range-direction chips. The help text is always visible
 * (a tooltip would never show on a phone); the same text is also the tooltip.
 */
export function createTuningPanel(host: HTMLElement, onChange: () => void): TuningPanel {
  host.textContent = '';
  const state: Tuning = {};
  const inputs = new Map<string, HTMLInputElement>();
  const outs = new Map<string, HTMLOutputElement>();
  const rowEls: { row: Row; el: HTMLElement; input: HTMLInputElement }[] = [];

  const themes = document.createElement('div');
  themes.className = 'chip-group tune-themes';
  themes.setAttribute('role', 'group');
  themes.setAttribute('aria-label', 'Themes');
  for (const th of THEMES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = th.label;
    b.title = th.help;
    b.dataset.theme = th.id;
    b.addEventListener('click', () => {
      apply(th.tuning);
      onChange();
    });
    themes.append(b);
  }
  host.append(themes);
  const themeHelp = document.createElement('span');
  themeHelp.className = 'field-help';
  themeHelp.textContent = 'A theme sets the sliders below; change them freely afterwards.';
  host.append(themeHelp);

  for (const row of ROWS) {
    const label = document.createElement('label');
    label.className = 'field tune-row';
    label.title = row.help;
    const head = document.createElement('span');
    head.className = 'field-label';
    const name = document.createElement('span');
    name.textContent = row.label;
    const out = document.createElement('output');
    head.append(name, out);
    const help = document.createElement('span');
    help.className = 'field-help';
    help.textContent = row.help;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = '-100';
    input.max = '100';
    input.step = '5';
    input.value = '0';
    input.setAttribute('aria-label', `${row.label}: ${row.low} to ${row.high}`);
    const ends = document.createElement('span');
    ends.className = 'tune-ends';
    const lo = document.createElement('span');
    lo.textContent = row.low;
    const hi = document.createElement('span');
    hi.textContent = row.high;
    ends.append(lo, hi);
    label.append(head, help, input, ends);
    host.append(label);
    inputs.set(row.key, input);
    outs.set(row.key, out);
    rowEls.push({ row, el: label, input });
    input.addEventListener('input', () => {
      read();
      show();
      onChange();
    });
  }

  const dirWrap = document.createElement('div');
  dirWrap.className = 'field tune-row';
  dirWrap.title = 'Which way the main mountain ranges run';
  const dirHead = document.createElement('span');
  dirHead.className = 'field-label';
  dirHead.textContent = 'Main range direction';
  const dirHelp = document.createElement('span');
  dirHelp.className = 'field-help';
  dirHelp.textContent = 'Which way the main ranges run: any, north–south or east–west. Needs “Mountains and ground inland”.';
  const dirChips = document.createElement('div');
  dirChips.className = 'chip-group';
  dirChips.setAttribute('role', 'group');
  dirChips.setAttribute('aria-label', 'Main range direction');
  const dirBtns = new Map<string, HTMLButtonElement>();
  for (const [id, text] of [['any', 'Random'], ['ns', 'North–South'], ['ew', 'East–West']] as const) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.dataset.dir = id;
    b.addEventListener('click', () => {
      if (id === 'any') delete state.direction;
      else state.direction = id;
      show();
      onChange();
    });
    dirChips.append(b);
    dirBtns.set(id, b);
  }
  dirWrap.append(dirHead, dirHelp, dirChips);
  host.append(dirWrap);

  const volc = document.createElement('label');
  volc.className = 'check';
  volc.title = 'Draw mountains and highlands in dark volcanic rock';
  const volcBox = document.createElement('input');
  volcBox.type = 'checkbox';
  volc.append(volcBox, document.createTextNode(' Dark volcanic rock'));
  volcBox.addEventListener('change', () => {
    if (volcBox.checked) state.volcanic = true;
    else delete state.volcanic;
    onChange();
  });
  host.append(volc);

  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'btn btn-small';
  reset.textContent = 'Reset sliders';
  reset.addEventListener('click', () => {
    apply({});
    onChange();
  });
  host.append(reset);

  function read(): void {
    for (const row of ROWS) {
      const v = Number(inputs.get(row.key)!.value) / 100;
      if (v) state[row.key] = v;
      else delete state[row.key];
    }
  }
  function show(): void {
    for (const row of ROWS) {
      const v = Math.round((state[row.key] ?? 0) * 100);
      inputs.get(row.key)!.value = String(v);
      outs.get(row.key)!.textContent = v === 0 ? 'middle' : `${v > 0 ? '+' : ''}${v}`;
    }
    for (const [id, b] of dirBtns) b.setAttribute('aria-pressed', String((state.direction ?? 'any') === id));
    volcBox.checked = !!state.volcanic;
    for (const th of themes.querySelectorAll('button')) {
      const t = THEMES.find((x) => x.id === (th as HTMLElement).dataset.theme)!;
      th.setAttribute('aria-pressed', String(JSON.stringify(normalizeTuning(t.tuning) ?? {}) === JSON.stringify(normalizeTuning(state) ?? {})));
    }
  }
  function apply(t: Tuning | undefined): void {
    for (const k of Object.keys(state)) delete (state as Record<string, unknown>)[k];
    Object.assign(state, normalizeTuning(t) ?? {});
    show();
  }
  show();

  return {
    get: () => normalizeTuning(state),
    set: apply,
    setTerrainEnabled(on) {
      for (const { row, el, input } of rowEls) if (row.terrain) {
        input.disabled = !on;
        el.classList.toggle('disabled', !on);
      }
      for (const b of dirBtns.values()) b.disabled = !on;
      dirWrap.classList.toggle('disabled', !on);
    },
  };
}
