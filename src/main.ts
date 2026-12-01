import '@fontsource/im-fell-english/400.css';
import '@fontsource/im-fell-english/400-italic.css';
import '@fontsource/cinzel/600.css';
import '@fontsource/cinzel/700.css';
import './styles.css';
import { randomSeed } from './core/random';
import { MapDoc, type ChangeKind } from './edit/history';
import { rerollRealms } from './edit/political-edit';
import { BIOMES } from './gen/biomes';
import { BAND_LABEL, bandOf } from './gen/heightmap';
import { LAKE, LAND, OCEAN } from './gen/hydrology';
import { cultureById } from './gen/names';
import { DEFAULT_PARAMS, METERS_PER_UNIT_LAND, METERS_PER_UNIT_SEA, SIZE_PRESETS, type MapParams } from './gen/params';
import { blankWorld, generateTitle, generateWorld } from './gen/world';
import { Renderer, type LayerVisibility } from './render/renderer';
import { STYLES, styleById } from './render/style';
import { attachCamera } from './ui/camera';
import { Inspector } from './ui/inspector';
import { Tools } from './ui/tools';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const app = $('app');
const canvas = $<HTMLCanvasElement>('map');
const inSeed = $<HTMLInputElement>('in-seed');
const inSize = $<HTMLSelectElement>('in-size');
const inWater = $<HTMLInputElement>('in-water');
const inContinents = $<HTMLInputElement>('in-continents');
const inRivers = $<HTMLInputElement>('in-rivers');
const inKingdoms = $<HTMLInputElement>('in-kingdoms');
const inSettlements = $<HTMLInputElement>('in-settlements');
const inTitle = $<HTMLInputElement>('in-title');
const busyEl = $('busy');
const busyText = $('busy-text');
const statusHover = $('status-hover');
const statusInfo = $('status-info');

const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* storage unavailable */
    }
  },
};

const renderer = new Renderer(canvas, styleById(store.get('fmg.style') ?? 'vintage'));
const initialParams: MapParams = readParamsFromHash() ?? { seed: randomSeed(), ...DEFAULT_PARAMS };
const doc = new MapDoc(generateWorld(initialParams));
let lastGenMs = 0;
let realmRolls = 0;

// ---------- busy indicator ----------
let busyDepth = 0;
function busy(text: string, fn: () => void): void {
  busyDepth++;
  busyText.textContent = text;
  busyEl.hidden = false;
  // Let the browser paint the spinner before the synchronous work runs.
  requestAnimationFrame(() =>
    setTimeout(() => {
      try {
        fn();
      } finally {
        if (--busyDepth === 0) busyEl.hidden = true;
      }
    }, 16),
  );
}

let toastTimer = 0;
function toast(msg: string): void {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), 3200);
}

// ---------- editing UI ----------
const inspector = new Inspector($('inspector'), doc, renderer);
const tools = new Tools(
  {
    doc,
    renderer,
    busy,
    toast,
    inspectSettlement: (id, x, y) => inspector.settlement(id, x, y),
    inspectKingdom: (id, x, y) => inspector.kingdom(id, x, y),
    inspectTitle: (x, y) => inspector.title(x, y),
    closeInspector: () => inspector.close(),
  },
  $('toolbar'),
  $('tool-options'),
  () => undo(),
  () => redo(),
);

function undo(): void {
  if (!doc.canUndo) return;
  busy('Undoing…', () => doc.undo());
}

function redo(): void {
  if (!doc.canRedo) return;
  busy('Redoing…', () => doc.redo());
}

doc.onChange((kind: ChangeKind) => {
  const world = doc.world;
  const sizeChanged = renderer.world?.params.width !== world.params.width || renderer.world?.params.height !== world.params.height;
  if (kind === 'all' || renderer.world !== world) {
    renderer.setWorld(world);
  } else if (kind === 'political') {
    renderer.rebuildPolitical();
  } else {
    renderer.relayout();
  }
  if (sizeChanged) renderer.fit();
  syncControls();
  renderKingdomList();
  updateStatus();
  tools.refreshHistory();
  inspector.refresh();
});

// ---------- world controls ----------
for (const p of SIZE_PRESETS) {
  const opt = document.createElement('option');
  opt.value = p.id;
  opt.textContent = p.label;
  inSize.append(opt);
}

function syncControls(): void {
  const params = doc.world.params;
  inSeed.value = params.seed;
  const preset = SIZE_PRESETS.find((p) => p.width === params.width && p.height === params.height);
  inSize.value = preset?.id ?? 'medium';
  inWater.value = String(Math.round(params.waterRatio * 100));
  inContinents.value = String(params.continents);
  inRivers.value = String(params.riverDensity);
  inKingdoms.value = String(params.kingdoms);
  inSettlements.value = String(params.settlementDensity);
  if (document.activeElement !== inTitle) inTitle.value = doc.world.title;
  syncOutputs();
  writeParamsToHash(params);
}

function syncOutputs(): void {
  $('out-water').textContent = `${inWater.value}%`;
  $('out-continents').textContent = inContinents.value;
  $('out-rivers').textContent = `${Number(inRivers.value).toFixed(1)}×`;
  $('out-kingdoms').textContent = inKingdoms.value;
  $('out-settlements').textContent = `${Number(inSettlements.value).toFixed(1)}×`;
}

function readControls(): MapParams {
  const preset = SIZE_PRESETS.find((p) => p.id === inSize.value) ?? SIZE_PRESETS[1];
  return {
    seed: inSeed.value.trim() || randomSeed(),
    width: preset.width,
    height: preset.height,
    waterRatio: Number(inWater.value) / 100,
    continents: Number(inContinents.value),
    riverDensity: Number(inRivers.value),
    kingdoms: Number(inKingdoms.value),
    settlementDensity: Number(inSettlements.value),
  };
}

function regenerate(next: MapParams, label = 'Generate world'): void {
  inspector.close();
  busy('Shaping the world…', () => {
    const t0 = performance.now();
    const world = generateWorld(next);
    lastGenMs = performance.now() - t0;
    doc.replace(world, label);
  });
}

$('btn-generate').addEventListener('click', () => regenerate({ ...readControls(), seed: randomSeed() }));
$('btn-seed-apply').addEventListener('click', () => regenerate(readControls()));
inSeed.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') regenerate(readControls());
});

let sliderTimer = 0;
for (const el of [inWater, inContinents, inRivers, inKingdoms, inSettlements]) {
  el.addEventListener('input', () => {
    syncOutputs();
    clearTimeout(sliderTimer);
    sliderTimer = window.setTimeout(() => regenerate(readControls(), 'Change settings'), 300);
  });
}
inSize.addEventListener('change', () => regenerate(readControls(), 'Change map size'));

$('btn-blank').addEventListener('click', () => {
  inspector.close();
  busy('Clearing the seas…', () => {
    doc.replace(blankWorld({ ...readControls() }), 'Blank map');
    tools.setTool('raise');
    toast('Blank map: paint land with Raise (R), add ranges (M) and rivers (I). Then “Re-roll realms”.');
  });
});

$('btn-reroll').addEventListener('click', () => {
  inspector.close();
  busy('Founding kingdoms…', () => {
    doc.begin();
    doc.world.params = { ...doc.world.params, kingdoms: Number(inKingdoms.value), settlementDensity: Number(inSettlements.value) };
    rerollRealms(doc.world, ++realmRolls);
    doc.commit('Re-roll realms', { kind: 'political' });
    if (doc.world.political.settlements.length === 0) toast('No habitable land yet — raise some land first.');
  });
});

// ---------- style & title ----------
const styleSwitch = $('style-switch');
for (const s of STYLES) {
  const b = document.createElement('button');
  b.textContent = s.name;
  b.setAttribute('role', 'radio');
  b.setAttribute('aria-checked', String(renderer.style.id === s.id));
  b.addEventListener('click', () => {
    if (renderer.style.id === s.id) return;
    for (const x of styleSwitch.querySelectorAll('button')) x.setAttribute('aria-checked', String(x === b));
    store.set('fmg.style', s.id);
    busy('Repainting…', () => {
      renderer.setStyle(s);
      renderKingdomList();
    });
  });
  styleSwitch.append(b);
}

function setTitle(v: string): void {
  const title = v.trim();
  if (!title || title === doc.world.title) return;
  doc.begin();
  doc.world.title = title;
  doc.commit('Rename map', { kind: 'meta' });
}
inTitle.addEventListener('change', () => setTitle(inTitle.value));
inTitle.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') inTitle.blur();
});
$('btn-title-random').addEventListener('click', () => setTitle(generateTitle(`${doc.world.params.seed}/${Math.random()}`)));

// ---------- layers ----------
const LAYER_LABELS: Record<keyof LayerVisibility, string> = {
  biomes: 'Biomes',
  symbols: 'Symbols',
  rivers: 'Rivers',
  coastline: 'Coastline',
  political: 'Realms',
  borders: 'Borders',
  settlements: 'Settlements',
  labels: 'Labels',
  decorations: 'Compass & scale',
  title: 'Title',
};
const savedLayers = (() => {
  try {
    return JSON.parse(store.get('fmg.layers') ?? '{}') as Partial<LayerVisibility>;
  } catch {
    return {};
  }
})();
const layerChecks = $('layer-checks');
for (const key of Object.keys(LAYER_LABELS) as (keyof LayerVisibility)[]) {
  if (typeof savedLayers[key] === 'boolean') renderer.layers[key] = savedLayers[key]!;
  const label = document.createElement('label');
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = renderer.layers[key];
  cb.addEventListener('change', () => {
    renderer.layers[key] = cb.checked;
    store.set('fmg.layers', JSON.stringify(renderer.layers));
    renderer.layersChanged();
  });
  label.append(cb, LAYER_LABELS[key]);
  layerChecks.append(label);
}

// ---------- kingdom list ----------
function renderKingdomList(): void {
  const list = $('kingdom-list');
  list.replaceChildren();
  const world = doc.world;
  const area = new Map<number, number>();
  for (let c = 0; c < world.political.territory.length; c++) {
    const k = world.political.territory[c];
    if (k >= 0 && world.hydro.water[c] === LAND) area.set(k, (area.get(k) ?? 0) + 1);
  }
  const palette = renderer.style.political.palette;
  const sorted = [...world.political.kingdoms].sort((a, b) => (area.get(b.id) ?? 0) - (area.get(a.id) ?? 0));
  for (const k of sorted) {
    const li = document.createElement('li');
    const sw = document.createElement('span');
    sw.className = 'swatch';
    sw.style.background = palette[k.color % palette.length];
    const name = document.createElement('span');
    name.className = 'kname';
    name.textContent = k.name;
    const cap = world.political.settlements.find((s) => s.id === k.capital);
    name.title = `${k.name}\nCapital: ${cap?.name ?? '—'}\nCulture: ${cultureById(k.culture).name}\nClick to view and edit`;
    const meta = document.createElement('span');
    meta.className = 'kmeta';
    meta.textContent = `${Math.round(((area.get(k.id) ?? 0) * 16) / 1000)}k km²`;
    li.append(sw, name, meta);
    li.addEventListener('click', () => {
      if (!cap) return;
      const z = Math.max(renderer.camera.zoom, renderer.fitZoom() * 2.5);
      const { width, height } = renderer.viewSize;
      renderer.camera = { zoom: z, x: width / 2 - cap.x * z, y: height / 2 - cap.y * z };
      renderer.requestDraw();
      inspector.kingdom(k.id, width / 2, height / 2);
    });
    list.append(li);
  }
}

function updateStatus(): void {
  const w = doc.world;
  const time = lastGenMs ? ` · ${(lastGenMs / 1000).toFixed(2)} s` : '';
  statusInfo.textContent = `${w.params.width}×${w.params.height} · ${w.political.settlements.length} settlements${time}`;
}

// ---------- panel ----------
const panelBtn = $('btn-panel');
function setPanel(open: boolean): void {
  app.classList.toggle('panel-collapsed', !open);
  panelBtn.setAttribute('aria-expanded', String(open));
  panelBtn.title = open ? 'Hide panel' : 'Show panel';
  store.set('fmg.panel', open ? '1' : '0');
}
panelBtn.addEventListener('click', () => setPanel(app.classList.contains('panel-collapsed')));
if (store.get('fmg.panel') === '0') setPanel(false);

// ---------- keyboard ----------
window.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  const typing = t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA';
  const mod = e.ctrlKey || e.metaKey;
  if (mod && (e.key === 'z' || e.key === 'Z') && !typing) {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
    return;
  }
  if (mod && (e.key === 'y' || e.key === 'Y') && !typing) {
    e.preventDefault();
    redo();
    return;
  }
  if (typing || mod) return;
  if (e.key === 'g' || e.key === 'G') $('btn-generate').click();
  if ((e.key === 'Delete' || e.key === 'Backspace') && inspector.open) {
    if (inspector.deleteSelected()) e.preventDefault();
  }
});

// ---------- camera, hover info ----------
const toolHooks = tools.hooks();
attachCamera(renderer, {
  ...toolHooks,
  onHover(wx, wy) {
    toolHooks.onHover?.(wx, wy);
    const world = doc.world;
    const { width: W, height: H } = world.params;
    const x = Math.round(wx);
    const y = Math.round(wy);
    if (x < 0 || y < 0 || x >= W || y >= H) {
      statusHover.textContent = '';
      return;
    }
    const c = y * W + x;
    const h = world.heights[c];
    const parts: string[] = [];
    const water = world.hydro.water[c];
    if (water === LAKE) {
      parts.push('Lake');
    } else if (water === OCEAN || h < 0) {
      parts.push(BAND_LABEL[bandOf(h)], `depth ${Math.round(-h * METERS_PER_UNIT_SEA)} m`);
    } else {
      parts.push(BIOMES[world.biome[c]]?.name ?? 'Land');
      if (world.hydro.riverId[c] >= 0) parts.push('river');
      parts.push(BAND_LABEL[bandOf(h)].toLowerCase(), `${Math.round(h * METERS_PER_UNIT_LAND)} m`);
      parts.push(`${Math.round(world.climate.temperature[c])} °C`);
      const k = world.political.territory[c];
      parts.push(k >= 0 && world.political.kingdoms[k] ? world.political.kingdoms[k].name : 'Unclaimed');
    }
    statusHover.textContent = parts.join(' · ');
  },
  onLeave() {
    toolHooks.onLeave?.();
    statusHover.textContent = '';
  },
});

// ---------- URL hash (shareable params) ----------
function writeParamsToHash(p: MapParams): void {
  const preset = SIZE_PRESETS.find((s) => s.width === p.width && s.height === p.height)?.id ?? 'medium';
  const q = new URLSearchParams({
    seed: p.seed,
    size: preset,
    water: String(Math.round(p.waterRatio * 100)),
    continents: String(p.continents),
    rivers: String(p.riverDensity),
    kingdoms: String(p.kingdoms),
    settlements: String(p.settlementDensity),
  });
  history.replaceState(null, '', `#${q}`);
}

function readParamsFromHash(): MapParams | null {
  if (!location.hash) return null;
  const q = new URLSearchParams(location.hash.slice(1));
  const seed = q.get('seed');
  if (!seed) return null;
  const preset = SIZE_PRESETS.find((s) => s.id === q.get('size')) ?? SIZE_PRESETS[1];
  const num = (k: string, d: number, lo: number, hi: number) => {
    const v = Number(q.get(k));
    return Number.isFinite(v) && q.has(k) ? Math.min(hi, Math.max(lo, v)) : d;
  };
  return {
    seed,
    width: preset.width,
    height: preset.height,
    waterRatio: num('water', DEFAULT_PARAMS.waterRatio * 100, 30, 85) / 100,
    continents: Math.round(num('continents', DEFAULT_PARAMS.continents, 1, 8)),
    riverDensity: num('rivers', DEFAULT_PARAMS.riverDensity, 0.3, 3),
    kingdoms: Math.round(num('kingdoms', DEFAULT_PARAMS.kingdoms, 1, 16)),
    settlementDensity: num('settlements', DEFAULT_PARAMS.settlementDensity, 0.2, 2.5),
  };
}

// ---------- boot ----------
new ResizeObserver(() => renderer.resize()).observe(canvas);
renderer.resize();
renderer.setWorld(doc.world);
renderer.fit();
syncControls();
renderKingdomList();
updateStatus();
// Web fonts change text metrics: lay out again once they're ready.
document.fonts?.ready.then(() => {
  renderer.relayout();
  renderer.rebuildPolitical();
});
Promise.all(['600 20px Cinzel', '20px "IM Fell English"', 'italic 20px "IM Fell English"'].map((f) => document.fonts?.load(f))).then(() =>
  renderer.relayout(),
);
