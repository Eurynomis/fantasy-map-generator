import './styles.css';
import { randomSeed } from './core/random';
import { BAND_LABEL, bandOf } from './gen/heightmap';
import { LAKE } from './gen/hydrology';
import { DEFAULT_PARAMS, METERS_PER_UNIT_LAND, METERS_PER_UNIT_SEA, SIZE_PRESETS, type MapParams } from './gen/params';
import { generateWorld, type World } from './gen/world';
import { Renderer, type LayerVisibility } from './render/renderer';
import { VIVID } from './render/style';
import { attachCamera } from './ui/camera';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const app = $('app');
const canvas = $<HTMLCanvasElement>('map');
const inSeed = $<HTMLInputElement>('in-seed');
const inSize = $<HTMLSelectElement>('in-size');
const inWater = $<HTMLInputElement>('in-water');
const inContinents = $<HTMLInputElement>('in-continents');
const inRivers = $<HTMLInputElement>('in-rivers');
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
  syncOutputs();
}

function syncOutputs(): void {
  $('out-water').textContent = `${inWater.value}%`;
  $('out-continents').textContent = inContinents.value;
  $('out-rivers').textContent = `${Number(inRivers.value).toFixed(1)}×`;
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
  };
}

const LAYER_LABELS: Record<keyof LayerVisibility, string> = {
  rivers: 'Rivers',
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
    renderer.requestDraw();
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
      statusInfo.textContent = `${params.width}×${params.height} · ${world.hydro.rivers.length} rivers · ${world.hydro.lakes.length} lakes · ${(ms / 1000).toFixed(2)} s`;
    }, 16),
  );
}

$('btn-generate').addEventListener('click', () => regenerate({ ...readControls(), seed: randomSeed() }));
$('btn-seed-apply').addEventListener('click', () => regenerate(readControls()));
inSeed.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') regenerate(readControls());
});

let sliderTimer = 0;
for (const el of [inWater, inContinents, inRivers]) {
  el.addEventListener('input', () => {
    syncOutputs();
    clearTimeout(sliderTimer);
    sliderTimer = window.setTimeout(() => regenerate(readControls()), 250);
  });
}
inSize.addEventListener('change', () => regenerate(readControls()));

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
    if (world.hydro.water[c] === LAKE) {
      parts.push('Lake');
    } else {
      parts.push(BAND_LABEL[bandOf(h)]);
      if (world.hydro.riverId[c] >= 0) parts.push('river');
    }
    if (world.hydro.water[c] !== LAKE) parts.push(h >= 0 ? `${Math.round(h * METERS_PER_UNIT_LAND)} m` : `depth ${Math.round(-h * METERS_PER_UNIT_SEA)} m`);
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
  };
}

// ---------- boot ----------
new ResizeObserver(() => renderer.resize()).observe(canvas);
renderer.resize();
syncControls();
regenerate(params);
