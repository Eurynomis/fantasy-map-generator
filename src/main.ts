import './styles.css';
import { randomSeed } from './core/random';
import { BAND_LABEL, bandOf } from './gen/heightmap';
import { BIOMES } from './gen/biomes';
import { LAKE, LAND, OCEAN } from './gen/hydrology';
import { cultureById } from './gen/names';
import { DEFAULT_PARAMS, METERS_PER_UNIT_LAND, METERS_PER_UNIT_SEA, SIZE_PRESETS, type MapParams } from './gen/params';
import { generateWorld, type World } from './gen/world';
import { Renderer, type LayerVisibility } from './render/renderer';
import { VIVID } from './render/style';
import type { MapStyle } from './render/style';
import { attachCamera } from './ui/camera';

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
const busy = $('busy');
const statusHover = $('status-hover');
const statusInfo = $('status-info');

const renderer = new Renderer(canvas, VIVID);
let world: World | null = null;
let params: MapParams = readParamsFromHash() ?? { seed: randomSeed(), ...DEFAULT_PARAMS };

// ---------- controls ----------
for (const p of SIZE_PRESETS) {
  const opt = document.createElement('option');
  opt.value = p.id;
  opt.textContent = p.label;
  inSize.append(opt);
}

function syncControls(): void {
  inSeed.value = params.seed;
  const preset = SIZE_PRESETS.find((p) => p.width === params.width && p.height === params.height);
  inSize.value = preset?.id ?? 'medium';
  inWater.value = String(Math.round(params.waterRatio * 100));
  inContinents.value = String(params.continents);
  inRivers.value = String(params.riverDensity);
  inKingdoms.value = String(params.kingdoms);
  inSettlements.value = String(params.settlementDensity);
  syncOutputs();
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

const LAYER_LABELS: Record<keyof LayerVisibility, string> = {
  biomes: 'Biomes',
  rivers: 'Rivers',
  political: 'Realms',
  borders: 'Borders',
  settlements: 'Settlements',
  labels: 'Labels',
  coastline: 'Coastline',
};
const layerChecks = $('layer-checks');
for (const key of Object.keys(LAYER_LABELS) as (keyof LayerVisibility)[]) {
  const label = document.createElement('label');
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = renderer.layers[key];
  cb.addEventListener('change', () => {
    renderer.layers[key] = cb.checked;
    renderer.layersChanged();
  });
  label.append(cb, LAYER_LABELS[key]);
  layerChecks.append(label);
}

// ---------- generation ----------
let pending = 0;
function regenerate(next: MapParams): void {
  const token = ++pending;
  busy.hidden = false;
  // Let the browser paint the spinner before the (synchronous) generation runs.
  requestAnimationFrame(() =>
    setTimeout(() => {
      if (token !== pending) return;
      const sizeChanged = !world || world.params.width !== next.width || world.params.height !== next.height;
      const t0 = performance.now();
      params = next;
      world = generateWorld(params);
      renderer.setWorld(world);
      if (sizeChanged) renderer.fit();
      const ms = performance.now() - t0;
      busy.hidden = true;
      writeParamsToHash(params);
      syncControls();
      statusInfo.textContent = `${params.width}×${params.height} · ${world.political.settlements.length} settlements · ${(ms / 1000).toFixed(2)} s`;
      renderKingdomList();
    }, 16),
  );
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
    sliderTimer = window.setTimeout(() => regenerate(readControls()), 250);
  });
}
inSize.addEventListener('change', () => regenerate(readControls()));

// ---------- kingdom list ----------
function currentStyle(): MapStyle {
  return renderer.style;
}

function renderKingdomList(): void {
  const list = $('kingdom-list');
  list.replaceChildren();
  if (!world) return;
  const area = new Map<number, number>();
  for (let c = 0; c < world.political.territory.length; c++) {
    const k = world.political.territory[c];
    if (k >= 0 && world.hydro.water[c] === LAND) area.set(k, (area.get(k) ?? 0) + 1);
  }
  const palette = currentStyle().political.palette;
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
    name.title = `${k.name}\nCapital: ${cap?.name ?? '—'}\nCulture: ${cultureById(k.culture).name}`;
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
    });
    list.append(li);
  }
}

// ---------- panel ----------
const panelBtn = $('btn-panel');
function setPanel(open: boolean): void {
  app.classList.toggle('panel-collapsed', !open);
  panelBtn.setAttribute('aria-expanded', String(open));
  panelBtn.title = open ? 'Hide panel' : 'Show panel';
  try {
    localStorage.setItem('fmg.panel', open ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
}
panelBtn.addEventListener('click', () => setPanel(app.classList.contains('panel-collapsed')));
try {
  if (localStorage.getItem('fmg.panel') === '0') setPanel(false);
} catch {
  /* storage unavailable */
}

window.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  if (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA') return;
  if (e.key === 'g' || e.key === 'G') $('btn-generate').click();
});

// ---------- hover info ----------
attachCamera(renderer, {
  onHover(wx, wy) {
    if (!world) return;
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
    } else if (water === OCEAN) {
      parts.push(BAND_LABEL[bandOf(h)], `depth ${Math.round(-h * METERS_PER_UNIT_SEA)} m`);
    } else {
      parts.push(BIOMES[world.biome[c]].name);
      if (world.hydro.riverId[c] >= 0) parts.push('river');
      parts.push(BAND_LABEL[bandOf(h)].toLowerCase(), `${Math.round(h * METERS_PER_UNIT_LAND)} m`);
      parts.push(`${Math.round(world.climate.temperature[c])} °C`);
      const k = world.political.territory[c];
      parts.push(k >= 0 ? world.political.kingdoms[k].name : 'Unclaimed');
    }
    statusHover.textContent = parts.join(' · ');
  },
  onLeave() {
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
syncControls();
regenerate(params);
