import '@fontsource/im-fell-english/400.css';
import '@fontsource/im-fell-english/400-italic.css';
import '@fontsource/cinzel/600.css';
import '@fontsource/cinzel/700.css';
import '@fontsource/alegreya-sans/400.css';
import '@fontsource/alegreya-sans/500.css';
import '@fontsource/alegreya-sans/700.css';
import './fonts-th.css';
import './styles.css';
import { detectLang, getLang, onLang, setLang, tr, type Lang } from './i18n';
import { watchDom } from './i18n/dom';
import { loadThaiFonts } from './render/fonts';
import { detectMapLang, getMapLang, onMapLang, placeName, realmName, setMapLang, titleName, type MapLang } from './i18n/mapnames';
import { randomSeed } from './core/random';
import { MapDoc, type ChangeKind } from './edit/history';
import { findHouse, hasPaintedBorders, rerollRealms } from './edit/political-edit';
import { BIOMES } from './gen/biomes';
import { BAND_LABEL, bandOf } from './gen/heightmap';
import { LAKE, LAND, OCEAN } from './gen/hydrology';
import { cultureById } from './gen/names';
import { DEFAULT_PARAMS, NEW_MAP_PARAMS, METERS_PER_UNIT_LAND, METERS_PER_UNIT_SEA, SIZE_PRESETS, normalizeTuning, type MapParams, type Tuning } from './gen/params';
import { generateTitle, placeholderWorld, type World } from './gen/world';
import { GRID_KM, notesOf, type GridType, type Notes } from './gen/notes';
import { buildHelp, runGuide, shouldShowGuide } from './ui/help';
import type { RenderBuild } from './render/build';
import { buildToAdopt } from './render/build-cache';
import { sketchChanged, type Sketch } from './gen/sketch';
import { hasPaintedWork, type RerollOptions } from './gen/reroll';
import { runPreviewJob, runRoadsJob, runWorldJob, type PreviewJob } from './worker/client';
import { MAX_EXPORT_PIXELS, POLITICAL_MODES, Renderer, type LayerVisibility, type PoliticalMode } from './render/renderer';
import { STYLES, THAI_FONTS, setThaiFont, styleById, thaiFontOf, type MapStyle, type ThaiFontId } from './render/style';
import { armsOf } from './gen/heraldry';
import { armsCanvas } from './render/heraldry';
import { BACKUP_FORMAT, isBackup, MapChangedElsewhere, MapLibrary, newMapId, whenEdited, type MapEntry } from './io/library';
import { roleCounts, type Role } from './gen/realm-info';
import { renderRoleFilter, renderRolePlaces } from './ui/role-list';
import { PlaceSearch } from './ui/search';
import { bestOrientation, buildPdf, printLayout, type Orientation, type Paper, type PrintLayout } from './io/pdf';
import { LibraryDialog } from './ui/library';
import { downloadBlob, slug } from './io/download';
import { encodeGray16Png, heightmapToUint16, type HeightRange } from './io/png16';
import { MAX_PROJECT_BYTES, parseProject, ProjectError, serializeProject } from './io/project';
import { attachCamera } from './ui/camera';
import { Inspector } from './ui/inspector';
import { Tools } from './ui/tools';
import { createTuningPanel } from './ui/tuning-panel';
import { hashChanges, initialPanelOpen, readHash, writeHash } from './ui/url';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const app = $('app');
const canvas = $<HTMLCanvasElement>('map');
const inAutoLakes = $<HTMLInputElement>('in-autolakes');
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

const fromHash = readHash(location.hash);
const renderer = new Renderer(canvas, styleById(fromHash.style ?? store.get('fmg.style') ?? 'vintage'));
renderer.roadsJob = runRoadsJob;
const initialParams: MapParams = fromHash.params ?? { seed: randomSeed(), ...DEFAULT_PARAMS, ...NEW_MAP_PARAMS };
// A cheap empty world stands in until the first real one arrives from the worker.
// A cheap stand-in until the first world arrives from the worker.
const doc = new MapDoc(placeholderWorld(initialParams));
let lastGenMs = 0;
let realmRolls = 0;

// ---------- busy indicator ----------
// Slow steps run one after another (a queue), so a second click can't start
// work on a world that is still being computed. Heavy work happens in a Web
// Worker, so the page — and the spinner — keep responding meanwhile.
let busyDepth = 0;
let busyQueue: Promise<void> = Promise.resolve();
function busy(text: string, fn: () => void | Promise<unknown>): void {
  busyDepth++;
  busyText.textContent = text;
  busyEl.hidden = false;
  busyQueue = busyQueue.then(
    () =>
      new Promise<void>((done) =>
        // Let the browser paint the spinner before any work on the page.
        requestAnimationFrame(() =>
          setTimeout(async () => {
            busyText.textContent = text;
            try {
              await fn();
            } catch (e) {
              console.error(e);
              toast(e instanceof Error && e.message ? `Something went wrong: ${e.message}` : 'Something went wrong.', 6000);
            } finally {
              if (--busyDepth === 0) busyEl.hidden = true;
              done();
            }
          }, 0),
        ),
      ),
  );
}

// ---------- world jobs (Web Worker) ----------
/** Render data computed with a world in the worker, picked up by the renderer when the doc switches to that world. */
const builds = new WeakMap<World, RenderBuild>();

async function worldJob(job: { op: 'generate' | 'blank'; params: MapParams } | { op: 'rederive'; world: World } | { op: 'sketch'; world: World; sketch: Sketch } | { op: 'reroll'; world: World; reroll: RerollOptions }): Promise<World> {
  const b = await runWorldJob({ ...job, styleId: renderer.style.id, mode: renderer.landMode });
  builds.set(b.world, b);
  return b.world;
}

/** Compute the render data for `world` itself (style change, loaded file) in the worker. */
async function renderInWorker(world: World, style = renderer.style): Promise<RenderBuild> {
  const b = await runWorldJob({ op: 'render', world, styleId: style.id, mode: renderer.landMode });
  // The worker sent back a copy; keep the document's own world object.
  b.world = world;
  builds.set(world, b);
  return b;
}

const deriveInWorker = (w: World) => worldJob({ op: 'rederive', world: w });

let toastTimer = 0;
function toast(msg: string, ms = 3200): void {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), ms);
}

// ---------- editing UI ----------
const inspector = new Inspector($('inspector'), doc, renderer);
const tools = new Tools(
  {
    doc,
    renderer,
    busy,
    toast,
    commitTerrain: (label, text) => busy(text, () => doc.commitAsync(label, deriveInWorker)),
    commitSketch: (sketch) =>
      busy(sketch.mode === 'add' ? 'Shaping the land…' : 'Letting the sea in…', async () => {
        const world = await worldJob({ op: 'sketch', world: doc.world, sketch });
        // Nothing to undo if nothing changed (a cut over open sea, an outline over land that is already there).
        if (!sketchChanged(doc.world, world)) {
          toast(sketch.mode === 'add' ? 'That outline is already land — nothing changed.' : 'There is no land to cut there — nothing changed.');
          return;
        }
        doc.replace(world, sketch.mode === 'add' ? 'Sketch land' : 'Cut sea', { edited: true });
      }),
    isBusy: () => busyDepth > 0,
    inspectSettlement: (id, x, y) => inspector.settlement(id, x, y),
    inspectKingdom: (id, x, y) => inspector.kingdom(id, x, y),
    inspectHouse: (id, x, y) => inspector.house(id, x, y),
    focusFief: (id) => focusFief(id),
    inspectTitle: (x, y) => inspector.title(x, y),
    inspectFeature: (id, x, y) => inspector.feature(id, x, y),
    inspectPin: (id, x, y) => inspector.pin(id, x, y),
    inspectText: (id, x, y) => inspector.text(id, x, y),
    inspectDecor: (kind, ox, oy, x, y) => inspector.decor(kind, ox, oy, x, y),
    closeInspector: () => inspector.close(),
    openSearch: () => search.toggle(),
  },
  $('toolbar'),
  $('tool-options'),
  () => undo(),
  () => redo(),
);

// ---------- find a place ----------
const toolOptions = $('tool-options');
let optionsWereShown = false;
inspector.focusFief = (id) => focusFief(id);
/** Fly to a fief so it fills the screen, light its outline and open its house's card. */
function focusFief(id: number): void {
  if (!findHouse(doc.world, id)) return;
  const r = canvas.getBoundingClientRect();
  const wide = r.width > 900;
  // Open the card first, at the right edge on a wide screen, then frame the fief in what the card leaves free.
  inspector.house(id, wide ? r.width - 8 : r.width / 2, wide ? r.height / 2 : r.height);
  const card = document.querySelector('.inspector')?.getBoundingClientRect();
  const right = wide && card ? Math.max(0, r.right - card.left + 12) : 0;
  const bottom = !wide && card ? Math.min(r.height * 0.85, Math.max(0, r.bottom - card.top + 8)) : 0;
  renderer.flyToFief(id, 700, right, bottom);
}
const search = new PlaceSearch($('search'), {
  renderer,
  focusFief,
  world: () => doc.world,
  onOpenChange: (open) => {
    // The search card takes the options card's place beside the rail while it is open.
    if (open) {
      optionsWereShown = !toolOptions.hidden;
      toolOptions.hidden = true;
    } else if (optionsWereShown) toolOptions.hidden = false;
    $('btn-search')?.setAttribute('aria-pressed', String(open));
  },
});

function undo(): void {
  if (!doc.canUndo) return;
  busy('Undoing…', () => doc.undoAsync(deriveInWorker));
}

function redo(): void {
  if (!doc.canRedo) return;
  busy('Redoing…', () => doc.redoAsync(deriveInWorker));
}

doc.onChange((kind: ChangeKind) => {
  const world = doc.world;
  const sizeChanged = renderer.world?.params.width !== world.params.width || renderer.world?.params.height !== world.params.height;
  const sameTerrain = !!renderer.world && renderer.world.heights === world.heights && renderer.world.hydro === world.hydro && !sizeChanged;
  if (kind !== 'all' && renderer.world !== world && sameTerrain) {
    renderer.swapWorld(world);
  } else if (kind === 'all' && renderer.world === world) {
    // Edited in place (biome paint): the old build is stale. The brush preview already
    // shows the new colours; terrain, trees and names are rebuilt off the page.
    builds.delete(world);
    renderInWorker(world)
      .then((b) => {
        if (doc.world === world) renderer.adopt(b);
      })
      .catch(() => renderer.setWorld(world));
  } else if (kind === 'all' || renderer.world !== world) {
    const b = buildToAdopt(builds, renderer.world, world);
    if (b) renderer.adopt(b);
    else renderer.setWorld(world);
  } else if (kind === 'political') {
    renderer.rebuildPolitical();
  } else {
    renderer.relayout();
  }
  if (sizeChanged) renderer.fit();
  search.invalidate();
  if (kind === 'all') renderer.clearMark();
  scheduleAutosave();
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
  inAutoLakes.checked = params.autoLakes !== false;
  if (document.activeElement !== inTitle) inTitle.value = shownTitle();
  const notes = doc.world.notes;
  inGrid.value = notes?.grid.type ?? 'none';
  if (document.activeElement !== inGridKm) inGridKm.value = String(notes?.grid.km ?? 100);
  inGridKm.disabled = inGrid.value === 'none';
  inLegend.checked = !!notes?.legend;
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
    autoLakes: inAutoLakes.checked,
    ...NEW_MAP_PARAMS,
  };
}

/**
 * A seed link (or Generate with settings you already used) should not pile up copies: if My maps already
 * holds a map made from exactly these settings and not edited since, open that one instead of making a new one.
 */
async function openPristine(params: MapParams): Promise<boolean> {
  if (!library.available) return false;
  try {
    const hit = await library.findPristine(writeHash(params, ''));
    if (!hit) return false;
    const got = await library.load(hit.id);
    if (!got || got.repairs.length) return false; // a map that needed repairs is opened from My maps, where the user is told
    known.set(hit.id, hit.updatedAt);
    await showWorld(got.world, got.style, `Open ${got.world.title}`);
    if (!hit.thumb) window.setTimeout(() => void pictureOpenMap(got.world), 1800);
    lastAutosave = null;
    toast(`Opened “${got.world.title}” from My maps: you already have this seed and these settings.`, 5000);
    return true;
  } catch {
    return false;
  }
}

function regenerate(next: MapParams, _label = 'Generate world'): void {
  inspector.close();
  busy('Shaping the world…', async () => {
    const hadWork = doc.modified;
    if (!(await safeToLeave())) {
      syncControls();
      return;
    }
    if (await openPristine(next)) {
      updateStatus();
      return;
    }
    const t0 = performance.now();
    const world = await worldJob({ op: 'generate', params: next });
    lastGenMs = performance.now() - t0;
    // A new world is a new map: the one on screen keeps its own place in My maps.
    world.mapId = newMapId();
    doc.reset(world);
    if (hadWork && !autosaveError) toast('The map you edited is kept in My maps (press O to open it again).', 6000);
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
// Auto lakes re-derives this map (keeping every edit) rather than generating a new one.
inAutoLakes.addEventListener('change', () => {
  const on = inAutoLakes.checked;
  busy(on ? 'Filling basins…' : 'Draining natural lakes…', async () => {
    doc.begin();
    doc.world.params = { ...doc.world.params, autoLakes: on };
    await doc.commitAsync(on ? 'Auto lakes on' : 'Auto lakes off', deriveInWorker);
  });
});

$('btn-blank').addEventListener('click', () => {
  inspector.close();
  busy('Clearing the seas…', async () => {
    const hadWork = doc.modified;
    if (!(await safeToLeave())) return;
    const blank = await worldJob({ op: 'blank', params: { ...readControls() } });
    blank.mapId = newMapId();
    doc.reset(blank, { edited: true });
    tools.setTool('raise');
    toast(
      hadWork && !autosaveError
        ? 'Blank map ready. Your previous map is kept in My maps.'
        : 'Blank map: paint land with Raise (R), add ranges (M) and rivers (I). Then “Re-roll realms”.',
      hadWork ? 6000 : 5000,
    );
  });
});

// ---------- re-roll terrain on this coastline ----------
const rerollBoxes = { terrain: $<HTMLInputElement>('rr-terrain'), climate: $<HTMLInputElement>('rr-climate'), realms: $<HTMLInputElement>('rr-realms') };
const rerollKeep = $<HTMLInputElement>('rr-keep');
const keepNote = $('rr-keep-note');
const rerollBtn = $<HTMLButtonElement>('btn-reroll-terrain');
const rerollNote = $('rr-claims-note');
// The sliders always show what the current map was drawn with (undo and opening a map move them back).
const tuningPanel = createTuningPanel($('rr-tune'), () => syncRerollBtn());
let seenTuning = '';
/** The sliders as they will be applied: ground-only sliders keep the map's own values when the ground is not redrawn. */
const effectiveTuning = (): Tuning | undefined => {
  const t = { ...(tuningPanel.get() ?? {}) };
  if (!rerollBoxes.terrain.checked) {
    const own = doc.world.params.tuning;
    for (const k of ['mountains', 'ruggedness'] as const) {
      if (own?.[k]) t[k] = own[k];
      else delete t[k];
    }
    if (own?.direction) t.direction = own.direction;
    else delete t.direction;
  }
  return normalizeTuning(t);
};
const syncRerollBtn = () => {
  const mapTuning = JSON.stringify(doc.world.params.tuning ?? null);
  if (mapTuning !== seenTuning) {
    seenTuning = mapTuning;
    tuningPanel.set(doc.world.params.tuning);
  }
  tuningPanel.setTerrainEnabled(rerollBoxes.terrain.checked);
  clearOptions();
  const slidersDiffer = JSON.stringify(effectiveTuning() ?? null) !== mapTuning;
  rerollBtn.disabled = !(rerollBoxes.terrain.checked || rerollBoxes.climate.checked || rerollBoxes.realms.checked || slidersDiffer);
  // Painted borders belong to the old realms: ticking "Towns and realms" clears them, so say so first.
  rerollNote.hidden = !(rerollBoxes.realms.checked && hasPaintedBorders(doc.world));
  keepNote.hidden = rerollKeep.checked || !hasPaintedWork(doc.world);
};
rerollKeep.addEventListener('change', syncRerollBtn);
doc.onChange(syncRerollBtn);
for (const b of Object.values(rerollBoxes)) b.addEventListener('change', syncRerollBtn);
const rollBase = Math.random().toString(36).slice(2, 8);
let terrainRolls = 0;
const currentReroll = (key: string): RerollOptions => ({ terrain: rerollBoxes.terrain.checked, climate: rerollBoxes.climate.checked, realms: rerollBoxes.realms.checked, keep: rerollKeep.checked, tuning: effectiveTuning() ?? {}, key });
rerollBtn.addEventListener('click', () => applyReroll(`${rollBase}-${++terrainRolls}`));

// "Show 4 options": small pictures from four different keys, drawn in a worker of their own.
const optionsEl = $('rr-options');
const previewBtn = $<HTMLButtonElement>('btn-reroll-preview');
let optionsJob: PreviewJob | null = null;
let previewRolls = 0;
/** Pictures drawn against another map, other sliders or another look are no longer the truth: drop them. */
function clearOptions(): void {
  optionsJob?.cancel();
  optionsJob = null;
  optionsEl.hidden = true;
  optionsEl.textContent = '';
  previewBtn.disabled = false;
}
syncRerollBtn();
previewBtn.addEventListener('click', () => {
  clearOptions();
  const keys = [0, 1, 2, 3].map((i) => `${rollBase}-p${++previewRolls}-${i}`);
  optionsEl.hidden = false;
  const slots = keys.map((key, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.disabled = true;
    b.textContent = 'Drawing…';
    b.setAttribute('aria-label', `Option ${i + 1}`);
    b.addEventListener('click', () => applyReroll(key));
    optionsEl.append(b);
    return b;
  });
  const { key: _unused, ...opts } = currentReroll('');
  void _unused;
  const t0 = performance.now();
  const job = runPreviewJob({ styleId: renderer.style.id, world: doc.world, reroll: opts, keys }, (i, image) => {
    const cv = document.createElement('canvas');
    cv.width = image.w;
    cv.height = image.h;
    cv.getContext('2d')!.putImageData(new ImageData(image.rgba as Uint8ClampedArray<ArrayBuffer>, image.w, image.h), 0, 0);
    const no = document.createElement('span');
    no.className = 'opt-no';
    no.textContent = String(i + 1);
    slots[i].textContent = '';
    slots[i].append(cv, no);
    slots[i].disabled = false;
    optionsEl.dataset.ms = String(Math.round(performance.now() - t0));
  });
  optionsJob = job;
  previewBtn.disabled = true;
  job.done.then(
    () => {
      if (optionsJob === job) previewBtn.disabled = false;
    },
    (e) => {
      if (optionsJob !== job) return;
      clearOptions();
      toast(`Could not draw the options: ${e instanceof Error ? e.message : String(e)}`, 6000);
    },
  );
});

function applyReroll(key: string): void {
  inspector.close();
  const reroll = currentReroll(key);
  if (rerollBtn.disabled) return;
  clearOptions();
  busy('Drawing the land again…', async () => {
    const hadPaint = reroll.realms && hasPaintedBorders(doc.world);
    const clears = reroll.keep === false && hasPaintedWork(doc.world);
    const world = await worldJob({ op: 'reroll', world: doc.world, reroll });
    // One undo step; the new ground is generated, not hand-shaped, so a later re-roll may change it again.
    doc.replace(world, 'Re-roll terrain', { edited: true, sculpt: false, clearSculpt: reroll.keep === false });
    const what = ([reroll.terrain && 'ground', reroll.climate && 'climate', reroll.realms && 'realms'].filter(Boolean) as string[]).map(tr).join(', ') || tr('sliders');
    const cleared = clears ? ' The biomes you painted and the ground you shaped were cleared.' : '';
    toast(
      hadPaint ? `Re-rolled the ${what} on the same coastline. The borders you painted were cleared with the old realms.${cleared} Ctrl+Z brings them back.` : `Re-rolled the ${what} on the same coastline.${cleared} Ctrl+Z undoes it.`,
      hadPaint || clears ? 7000 : 4500,
    );
  });
}

$('btn-reroll').addEventListener('click', () => {
  inspector.close();
  busy('Founding kingdoms…', () => {
    doc.begin();
    doc.world.params = { ...doc.world.params, kingdoms: Number(inKingdoms.value), settlementDensity: Number(inSettlements.value) };
    const hadPaint = hasPaintedBorders(doc.world);
    rerollRealms(doc.world, ++realmRolls);
    if (hadPaint) toast('New realms were founded; the borders you painted were cleared. Ctrl+Z brings them back.', 7000);
    doc.commit('Re-roll realms', { kind: 'political' });
    if (doc.world.political.settlements.length === 0) toast('No habitable land yet — raise some land first.');
  });
});

// ---------- style & title ----------
const styleSwitch = $('style-switch');
const styleButtons = new Map<string, HTMLButtonElement>();
function markStyleButtons(id: string): void {
  for (const [sid, b] of styleButtons) b.setAttribute('aria-checked', String(sid === id));
}
for (const s of STYLES) {
  const b = document.createElement('button');
  b.textContent = s.name;
  b.setAttribute('role', 'radio');
  b.setAttribute('aria-checked', String(renderer.style.id === s.id));
  b.addEventListener('click', () => switchStyle(s));
  styleSwitch.append(b);
  styleButtons.set(s.id, b);
}
/** Switch style and repaint the current map in it. */
function switchStyle(s: MapStyle): void {
  if (renderer.style.id === s.id) return;
  markStyleButtons(s.id);
  clearOptions();
  store.set('fmg.style', s.id);
  renderer.style = s;
  warmFonts();
  writeParamsToHash(doc.world.params);
  busy('Repainting…', async () => {
    const b = await renderInWorker(doc.world, s);
    if (doc.world === b.world) renderer.adopt(b, s);
    else renderer.setStyle(s);
    renderKingdomList();
  });
}

// ---------- interface language ----------
const langSwitch = $('lang-switch');
const langButtons = new Map<Lang, HTMLButtonElement>();
const LANG_NAME: Record<Lang, string> = { th: 'ไทย', en: 'English' };
function markLang(): void {
  for (const [l, b] of langButtons) b.setAttribute('aria-checked', String(l === getLang()));
}
for (const l of ['th', 'en'] as const) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = LANG_NAME[l];
  b.lang = l;
  b.setAttribute('role', 'radio');
  b.addEventListener('click', () => {
    store.set('fmg.lang', l);
    setLang(l);
  });
  langSwitch.append(b);
  langButtons.set(l, b);
}
setLang(detectLang(store.get('fmg.lang'), navigator.language));
markLang();
onLang(() => {
  markLang();
  renderKingdomList();
  updateStatus();
  warmFonts();
});

// ---------- map language (the names written on the map; apart from the interface language) ----------
const mapLangSwitch = $('maplang-switch');
const mapLangButtons = new Map<MapLang, HTMLButtonElement>();
const MAP_LANG_NAME: Record<MapLang, string> = { en: 'English', th: 'ไทย' };
for (const l of ['en', 'th'] as const) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = MAP_LANG_NAME[l];
  b.lang = l;
  b.setAttribute('role', 'radio');
  b.addEventListener('click', () => {
    store.set('fmg.mapLang', l);
    setMapLang(l);
  });
  mapLangSwitch.append(b);
  mapLangButtons.set(l, b);
}
const thaiFontField = $('thaifont-field');
const inThaiFont = $('in-thaifont') as HTMLSelectElement;
for (const f of THAI_FONTS) {
  const o = document.createElement('option');
  o.value = f.id;
  o.textContent = f.label;
  inThaiFont.append(o);
}
for (const st of STYLES) {
  const saved = store.get(`fmg.thaiFont.${st.id}`);
  if (THAI_FONTS.some((f) => f.id === saved)) setThaiFont(st, saved as ThaiFontId);
}
function markMapLang(): void {
  for (const [l, b] of mapLangButtons) b.setAttribute('aria-checked', String(l === getMapLang()));
  thaiFontField.hidden = getMapLang() !== 'th';
  inThaiFont.value = thaiFontOf(renderer.style);
  if (document.activeElement !== inTitle) inTitle.value = shownTitle();
}
inThaiFont.addEventListener('change', () => {
  const id = inThaiFont.value as ThaiFontId;
  setThaiFont(renderer.style, id);
  store.set(`fmg.thaiFont.${renderer.style.id}`, id);
  warmFonts();
});
setMapLang(detectMapLang(store.get('fmg.mapLang'), navigator.language));
onMapLang(() => {
  markMapLang();
  renderKingdomList();
  updateStatus();
  warmFonts();
  if (getMapLang() !== 'th') redrawNames();
});
function redrawNames(): void {
  renderer.relayout();
  renderer.rebuildPolitical();
  renderer.requestDraw();
}
/** Thai letters on the canvas need their face loaded first (see render/fonts.ts); lay the map out again when it is. */
function warmFonts(): void {
  if (getLang() !== 'th' && getMapLang() !== 'th') return;
  void loadThaiFonts(renderer.style).then(redrawNames);
}
markMapLang();
warmFonts();
watchDom();

// The address bar edited by hand (style=, seed=, size=…): follow it without a reload.
window.addEventListener('hashchange', () => {
  const ask = hashChanges({ params: doc.world.params, style: renderer.style.id }, location.hash);
  if (ask.params) {
    if (ask.style) adoptStyle(styleById(ask.style));
    regenerate(ask.params, 'Map from link');
  } else if (ask.style) switchStyle(styleById(ask.style));
});

/** Switch style without repainting (the caller is about to load a world, which repaints). */
function adoptStyle(style: MapStyle): void {
  renderer.style = style;
  warmFonts();
  markStyleButtons(style.id);
  store.set('fmg.style', style.id);
  writeParamsToHash(doc.world.params);
}

/** The title as the Title box shows it: in the map language. */
function shownTitle(): string {
  return titleName(doc.world.title, doc.world.titleTh);
}
/** Typing in the Title box names the map in the map language; the other language's name is kept apart. */
function setTitle(v: string, fresh = false): void {
  const title = v.trim();
  doc.begin();
  if (fresh) {
    if (!title || title === doc.world.title) return void doc.cancel();
    doc.world.title = title;
    delete doc.world.titleTh;
  } else if (getMapLang() === 'th') {
    if (!title || title === shownTitle()) return void doc.cancel();
    doc.world.titleTh = title;
  } else {
    if (!title || title === doc.world.title) return void doc.cancel();
    doc.world.title = title;
  }
  doc.commit('Rename map', { kind: 'meta' });
}
inTitle.addEventListener('change', () => setTitle(inTitle.value));
inTitle.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') inTitle.blur();
});
$('btn-title-random').addEventListener('click', () => setTitle(generateTitle(`${doc.world.params.seed}/${Math.random()}`), true));

// ---------- map notes: grid and legend (part of the map: undoable, saved, exported) ----------
const inGrid = $('in-grid') as HTMLSelectElement;
const inGridKm = $('in-grid-km') as HTMLInputElement;
const inLegend = $('in-legend') as HTMLInputElement;
function editNotes(label: string, fn: (n: Notes) => void): void {
  doc.begin();
  fn(notesOf(doc.world));
  if (!doc.commit(label, { kind: 'meta' })) syncControls();
}
inGrid.addEventListener('change', () => editNotes(inGrid.value === 'none' ? 'Hide grid' : `Show ${inGrid.value} grid`, (n) => (n.grid.type = inGrid.value as GridType)));
inGridKm.addEventListener('change', () => {
  const km = Math.round(Math.min(GRID_KM.max, Math.max(GRID_KM.min, Number(inGridKm.value) || 100)));
  editNotes(`Grid ${km} km`, (n) => (n.grid.km = km));
});
inGridKm.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') inGridKm.blur();
});
inLegend.addEventListener('change', () => editNotes(inLegend.checked ? 'Show legend' : 'Hide legend', (n) => (n.legend = inLegend.checked)));

// ---------- layers ----------
const LAYER_LABELS: Record<keyof LayerVisibility, string> = {
  biomes: 'Biomes',
  symbols: 'Symbols',
  rivers: 'Rivers',
  roads: 'Roads',
  coastline: 'Coastline',
  political: 'Realms',
  borders: 'Borders',
  fiefs: 'Fiefs (dashed lines and names)',
  settlements: 'Settlements',
  labels: 'Labels',
  places: 'Place names',
  seaDecor: 'Ships & monsters',
  decorations: 'Compass & scale',
  title: 'Title',
  notes: 'Pins, notes & grid',
  arms: 'Coats of arms',
};
const savedLayers = (() => {
  try {
    return JSON.parse(store.get('fmg.layers') ?? '{}') as Partial<LayerVisibility>;
  } catch {
    return {};
  }
})();
// What the political colour shows: realms, fiefs or nothing (F cycles).
const MODE_LABEL: Record<PoliticalMode, [string, string]> = {
  realms: ['Realms', 'Colour the map by realm'],
  fiefs: ['Fiefs', 'Colour the map by fief: each fief a different shade of its realm’s colour. Hover a fief for its name, house and size; click it to fly there'],
  off: ['Off', 'No colour wash (borders, names and lines stay)'],
};
const modeBox = $('political-mode');
const modeBtns = new Map<PoliticalMode, HTMLButtonElement>();
function setPoliticalMode(m: PoliticalMode, save = true): void {
  renderer.politicalMode = m;
  renderer.hoverFief = -1;
  for (const [id, b] of modeBtns) b.setAttribute('aria-checked', String(id === m));
  if (save) store.set('fmg.polmode', m);
  renderer.layersChanged();
}
for (const m of POLITICAL_MODES) {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('role', 'radio');
  b.textContent = MODE_LABEL[m][0];
  b.title = MODE_LABEL[m][1];
  b.addEventListener('click', () => setPoliticalMode(m));
  modeBtns.set(m, b);
  modeBox.append(b);
}
{
  const saved = store.get('fmg.polmode');
  setPoliticalMode(POLITICAL_MODES.includes(saved as PoliticalMode) ? (saved as PoliticalMode) : 'realms', false);
}
const layerChecks = $('layer-checks');
for (const key of Object.keys(LAYER_LABELS) as (keyof LayerVisibility)[]) {
  if (typeof savedLayers[key] === 'boolean') renderer.layers[key] = savedLayers[key]!;
  const label = document.createElement('label');
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = renderer.layers[key];
  cb.addEventListener('change', () => {
    const mode = renderer.landMode;
    renderer.layers[key] = cb.checked;
    store.set('fmg.layers', JSON.stringify(renderer.layers));
    if (renderer.landMode !== mode) {
      // Recolouring the terrain is slow: do it in the worker.
      busy('Repainting…', async () => {
        const b = await renderInWorker(doc.world);
        if (doc.world === b.world && renderer.landMode === b.mode) renderer.adopt(b);
        else renderer.layersChanged();
      });
    } else renderer.layersChanged();
  });
  label.append(cb, LAYER_LABELS[key]);
  layerChecks.append(label);
}

// ---------- kingdom list ----------
/** The role chosen in the filter above the list: null shows the realms, a role shows the places that have it. */
let roleFilter: Role | null = null;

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
  if (roleFilter && !roleCounts(world).has(roleFilter)) roleFilter = null;
  renderRoleFilter($('role-filter'), world, roleFilter, (r) => {
    roleFilter = r;
    renderKingdomList();
  });
  if (roleFilter) {
    renderRolePlaces(list, world, roleFilter, sorted.map((k) => k.id), palette, (s) => {
      const z = Math.max(renderer.camera.zoom, renderer.fitZoom() * 2.5);
      const { width, height } = renderer.viewSize;
      renderer.camera = { zoom: z, x: width / 2 - s.x * z, y: height / 2 - s.y * z };
      renderer.requestView();
      inspector.settlement(s.id, width / 2, height / 2);
    });
    return;
  }
  for (const k of sorted) {
    const li = document.createElement('li');
    const sw = document.createElement('span');
    sw.className = 'swatch';
    sw.style.background = palette[k.color % palette.length];
    const capS = world.political.settlements.find((s) => s.id === k.capital);
    const arms = armsCanvas(armsOf(world.params.seed, k, !!capS?.port), 20, renderer.style.id === 'vintage');
    const name = document.createElement('span');
    name.className = 'kname';
    name.textContent = realmName(k);
    name.translate = false;
    const cap = world.political.settlements.find((s) => s.id === k.capital);
    name.title = `${realmName(k)}\nCapital: ${cap ? placeName(cap) : '—'}\nCulture: ${cultureById(k.culture).name}\nClick for the realm's card: arms, government, people, history`;
    const meta = document.createElement('span');
    meta.className = 'kmeta';
    meta.textContent = `${Math.round(((area.get(k.id) ?? 0) * 16) / 1000)}k km²`;
    li.append(sw, arms, name, meta);
    li.addEventListener('click', () => {
      if (!cap) return;
      const z = Math.max(renderer.camera.zoom, renderer.fitZoom() * 2.5);
      const { width, height } = renderer.viewSize;
      renderer.camera = { zoom: z, x: width / 2 - cap.x * z, y: height / 2 - cap.y * z };
      renderer.requestView();
      inspector.kingdom(k.id, width / 2, height / 2);
    });
    list.append(li);
  }
}

function updateStatus(): void {
  const w = doc.world;
  const time = lastGenMs ? ` · ${(lastGenMs / 1000).toFixed(2)} s` : '';
  statusInfo.replaceChildren(`${w.params.width}×${w.params.height} · ${w.political.settlements.length} settlements${time}`);
  if (pendingSave) {
    const u = document.createElement('span');
    u.className = 'unsaved';
    u.textContent = ' · ● saving…';
    statusInfo.append(u);
  }
  document.title = `${pendingSave ? '● ' : ''}${titleName(w.title, w.titleTh)} — ${tr('Fantasy Map Generator')}`;
  updateAutosaveNote();
}

// ---------- My maps: every edited map kept in this browser (IndexedDB) ----------
const library = new MapLibrary();
const autosaveNote = $('autosave-note');
let autosaveTimer = 0;
let lastAutosave: Date | null = null;
let autosaveError = '';
/** The map on screen has edits that are not in My maps yet. */
let pendingSave = false;
/** Map ids deleted from My maps in this session: never written again (an undo can bring one back). */
const deletedIds = new Set<string>();
/** Maps that already have a picture in My maps (a missing one is drawn on the next save). */
const pictured = new Set<string>();
/** The world last seen by the change handler, to flush its edits when another map replaces it. */
let lastWorld: World | null = null;

const clock = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function updateAutosaveNote(): void {
  autosaveNote.classList.toggle('warn', !!autosaveError);
  if (autosaveError) {
    autosaveNote.textContent = `Not kept in this browser: ${autosaveError}. Use “Download project file”.`;
  } else if (pendingSave) {
    autosaveNote.textContent = 'Keeping your changes in My maps…';
  } else if (lastAutosave && doc.world.mapId) {
    autosaveNote.textContent = `Kept in My maps at ${clock(lastAutosave)}.`;
  } else {
    autosaveNote.textContent = 'A map is kept in My maps as soon as you edit it.';
  }
}

/** What each kept map's `updatedAt` was when this tab last read or wrote it: a different value means another tab saved it since. */
const known = new Map<string, number>();
/** Saves go one at a time, in the order asked: a slow earlier one must never land after a newer one and put older work back. */
let saveQueue: Promise<unknown> = Promise.resolve();
/** Counts edits, so a save can tell whether something changed while it was being written. */
let editSeq = 0;

/** Store `world` in My maps now (with a fresh picture when it is the one on screen). */
function storeWorld(world: World, edited = world !== doc.world || doc.modified): Promise<boolean> {
  const run = saveQueue.then(
    () => storeNow(world, edited),
    () => storeNow(world, edited),
  );
  saveQueue = run;
  return run;
}

async function storeNow(world: World, edited: boolean): Promise<boolean> {
  if (!library.available) {
    autosaveError = 'this browser keeps no storage for pages';
    return false;
  }
  if (!world.mapId || deletedIds.has(world.mapId)) world.mapId = newMapId();
  const id = world.mapId;
  const thumb = renderer.world === world ? (renderer.thumbnail({ draw: !pictured.has(id) }) ?? undefined) : undefined;
  try {
    let e: MapEntry;
    try {
      e = await library.save(id, world, renderer.style.id, thumb, Date.now(), edited, known.get(id));
    } catch (err) {
      if (!(err instanceof MapChangedElsewhere)) throw err;
      // Another tab saved this map after this one opened it. Its version is left alone; the work here becomes a copy.
      world.mapId = newMapId();
      e = await library.save(world.mapId, world, renderer.style.id, thumb, Date.now(), true);
      toast(`“${world.title}” was changed in another tab, so your edits here were kept as a separate copy in My maps. The other tab's version was left as it was.`, 10000);
    }
    known.set(world.mapId, e.updatedAt);
    if (e.thumb) pictured.add(world.mapId);
    lastAutosave = new Date(e.updatedAt);
    autosaveError = '';
    return true;
  } catch (e) {
    console.error('Could not keep the map in My maps:', e);
    const quota = e instanceof DOMException && e.name === 'QuotaExceededError';
    autosaveError = quota ? 'the browser storage is full' : 'browser storage is unavailable';
    return false;
  }
}

async function saveNow(): Promise<void> {
  clearTimeout(autosaveTimer);
  const world = doc.world;
  const seq = editSeq;
  const ok = await storeWorld(world);
  // An edit made while this was being written is not in it: the map stays pending (its own timer is already running).
  if (doc.world === world) pendingSave = !ok || seq !== editSeq;
  updateStatus();
}

/**
 * Before the map on screen is replaced by another (Generate, Blank, Open…): its edits are kept in My maps, or the user has
 * agreed to lose them. A full or unavailable browser store must not make "kept in My maps" quietly untrue.
 */
async function safeToLeave(): Promise<boolean> {
  if (!doc.modified && !pendingSave) return true;
  // An edit made while a save was being written needs one more (a few tries at most).
  for (let i = 0; i < 3; i++) {
    await saveNow();
    if (!pendingSave || autosaveError) break;
  }
  if (!pendingSave && !autosaveError) return true;
  return window.confirm(`Your latest edits could not be kept in this browser (${autosaveError || 'it is still saving'}).\n\nDownload a project file first if you want them. Leave this map anyway and lose those edits?`);
}

function scheduleAutosave(): void {
  const world = doc.world;
  editSeq++;
  // Another map replaced the one that had edits waiting: keep those first.
  if (lastWorld && lastWorld !== world && lastWorld.mapId !== world.mapId && pendingSave) {
    const prev = lastWorld;
    clearTimeout(autosaveTimer);
    void storeWorld(prev);
  }
  lastWorld = world;
  pendingSave = doc.modified;
  clearTimeout(autosaveTimer);
  if (!pendingSave) return;
  autosaveTimer = window.setTimeout(() => void saveNow(), 1500);
}

// Closing the tab right after an edit: keep it if the browser lets us, warn otherwise.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && pendingSave) void saveNow();
});
window.addEventListener('beforeunload', (e) => {
  if (!pendingSave) return;
  e.preventDefault();
  e.returnValue = '';
});

// ---------- project files (download / open) ----------
async function downloadProject(): Promise<void> {
  const file = await serializeProject(doc.world, renderer.style.id);
  const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
  const name = `${slug(doc.world.title)}.fmg.json`;
  downloadBlob(blob, name);
  toast(`Downloaded ${name}`);
}

/** Show a world that came from My maps or a file (it is its own map, with its own id). */
async function showWorld(world: World, style: string | undefined, _label: string, edited = false): Promise<void> {
  inspector.close();
  if (style) adoptStyle(styleById(style));
  await renderInWorker(world);
  doc.reset(world, { edited });
  renderer.fit();
}

/** Tell the user what was put right while a map opened (the saved copy itself is untouched until they save or edit). */
function reportRepairs(title: string, repairs: string[]): void {
  if (!repairs.length) return;
  console.warn(`Repairs made while opening “${title}”:`, repairs);
  toast(`“${title}” had problems and was repaired while opening: ${repairs.join(' ')}`, 14000);
}

/**
 * A kept map that needed repairs is opened repaired but left as it is in storage; the first edit saves the repaired map over it.
 * So the text as it was kept is first put aside as its own map, once, in case a repair removed something that mattered.
 */
async function keepBeforeRepair(entry: MapEntry | null, json: string, title: string): Promise<void> {
  try {
    const name = `${title} (before repair)`.slice(0, 120);
    if ((await library.list()).some((m) => m.title === name && m.seed === (entry?.seed ?? ''))) return;
    await library.put(newMapId(), json, { title: name, size: entry?.size ?? '?', seed: entry?.seed ?? '', style: entry?.style, edited: true }, entry?.thumb ?? null);
  } catch (e) {
    console.warn('Could not put the unrepaired copy aside:', e);
  }
}

async function openProjectText(text: string, label: string): Promise<void> {
  try {
    if (text.includes(BACKUP_FORMAT)) {
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        /* a project that merely mentions it: fall through */
      }
      if (isBackup(parsed)) {
        const n = await library.restore(parsed);
        toast(`Added ${n} map${n === 1 ? '' : 's'} from the backup to My maps. Open My maps to see them.`, 6000);
        return;
      }
    }
    const { world, style, repairs } = await parseProject(text);
    if (!(await safeToLeave())) return;
    world.mapId = newMapId();
    await showWorld(world, style, `Open ${label}`, true);
    // An opened file goes into My maps straight away.
    await saveNow();
    if (repairs.length) reportRepairs(world.title, repairs);
    else toast(`Opened “${world.title}” — it is now in My maps too.`, 4500);
  } catch (e) {
    toast(e instanceof ProjectError ? `Couldn’t open the file: ${e.message}` : 'Couldn’t open the file.', 7000);
  }
}

async function openProjectFile(file: File): Promise<void> {
  if (file.size > MAX_PROJECT_BYTES) {
    toast('That file is too large to be a map project.', 6000);
    return;
  }
  busy('Opening project…', async () => openProjectText(await file.text(), file.name));
}

async function pictureOpenMap(world: World, tries = 0): Promise<void> {
  const id = world.mapId;
  if (!id || doc.world !== world || pictured.has(id)) return;
  const thumb = renderer.thumbnail({ draw: true });
  if (!thumb) {
    // Busy panning or previewing: try again a little later.
    if (tries < 3) window.setTimeout(() => void pictureOpenMap(world, tries + 1), 2500);
    return;
  }
  if (await library.setThumb(id, thumb).catch(() => false)) pictured.add(id);
}

function openFromLibrary(id: string): void {
  hideResume();
  busy('Opening map…', async () => {
    if (!(await safeToLeave())) return;
    // Read the stamp before the map: if another tab saves in between, the next save here finds a newer map and keeps its work as a copy.
    const entry = await library.entry(id).catch(() => null);
    const got = await library.tryLoad(id);
    if (!got.ok) {
      libraryDialog.explainFailure(entry?.title ?? 'This map', got.reason, got.json);
      return;
    }
    if (entry) known.set(id, entry.updatedAt);
    await showWorld(got.world, got.style, `Open ${got.world.title}`);
    if (got.repairs.length) {
      await keepBeforeRepair(entry, got.json, got.world.title);
      reportRepairs(got.world.title, got.repairs);
    }
    // A map moved over from the old autosave has no picture yet: take one once its first full frame is up.
    if (entry && !entry.thumb) window.setTimeout(() => void pictureOpenMap(got.world), 1800);
    lastAutosave = null;
    updateStatus();
  });
}

$('btn-save').addEventListener('click', () => busy('Preparing file…', downloadProject));
$('btn-save-now').addEventListener('click', () =>
  busy('Saving…', async () => {
    await saveNow();
    if (!autosaveError) toast(`“${doc.world.title}” is kept in My maps.`);
  }),
);
const fileInput = $<HTMLInputElement>('file-open');
$('btn-open').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  const f = fileInput.files?.[0];
  fileInput.value = ''; // allow re-opening the same file
  if (f) void openProjectFile(f);
});
// Drop a project file anywhere on the page.
window.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
});
window.addEventListener('drop', (e) => {
  const f = e.dataTransfer?.files?.[0];
  if (!f) return;
  e.preventDefault();
  if (/\.json$/i.test(f.name) || f.type === 'application/json') void openProjectFile(f);
  else toast('Drop a project file (.json) saved from this app.', 5000);
});

const libraryDialog = new LibraryDialog($('library') as HTMLDialogElement, {
  library,
  currentId: () => doc.world.mapId,
  pending: () => pendingSave,
  open: openFromLibrary,
  saveCurrent: saveNow,
  renamedCurrent: (title) => {
    doc.begin();
    doc.world.title = title;
    doc.commit('Rename map', { kind: 'meta' });
  },
  deletedCurrent: () => {
    if (doc.world.mapId) deletedIds.add(doc.world.mapId);
    doc.world.mapId = newMapId();
    lastAutosave = null;
    pendingSave = false;
    updateStatus();
  },
  newWorld: () => $('btn-generate').click(),
  openFile: () => fileInput.click(),
  toast,
});
const openLibrary = () => {
  hideResume();
  void libraryDialog.open();
};
$('btn-library').addEventListener('click', openLibrary);
$('btn-library-2').addEventListener('click', openLibrary);

// ---------- "continue where you left off" (bottom-left corner, hides itself) ----------
const resumeCard = $('resume');
let resumeTimer = 0;
function hideResume(): void {
  clearTimeout(resumeTimer);
  if (resumeCard.hidden) return;
  resumeCard.classList.add('leaving');
  window.setTimeout(() => {
    resumeCard.hidden = true;
    resumeCard.classList.remove('leaving');
  }, 400);
}
async function offerResume(): Promise<void> {
  if (!library.available) return;
  let storage: Storage | null = null;
  try {
    storage = localStorage;
  } catch {
    /* none */
  }
  await library.adoptLegacyAutosave(storage).catch(() => null);
  const maps = await library.list().catch(() => []);
  const last = maps.find((m) => m.id !== doc.world.mapId);
  if (!last) return;
  resumeCard.replaceChildren();
  const pic = last.thumb ? Object.assign(document.createElement('img'), { src: last.thumb, alt: '' }) : Object.assign(document.createElement('span'), { className: 'resume-pic' });
  const title = document.createElement('strong');
  title.textContent = `Continue “${last.title}”?`;
  title.title = last.title;
  const close = document.createElement('button');
  close.className = 'resume-close';
  close.textContent = '×';
  close.title = 'Hide';
  close.setAttribute('aria-label', 'Hide');
  close.addEventListener('click', hideResume);
  const when = document.createElement('span');
  when.className = 'resume-when';
  when.textContent = `Edited ${whenEdited(last.updatedAt)}${maps.length > 1 ? ` · ${maps.length} maps kept` : ''}`;
  const actions = document.createElement('div');
  actions.className = 'resume-actions';
  const open = Object.assign(document.createElement('button'), { className: 'btn btn-go', textContent: 'Open it' });
  open.addEventListener('click', () => openFromLibrary(last.id));
  const all = Object.assign(document.createElement('button'), { className: 'btn', textContent: 'My maps…' });
  all.addEventListener('click', openLibrary);
  actions.append(open, all);
  resumeCard.append(pic, title, close, when, actions);
  resumeCard.hidden = false;
  // It goes by itself; hovering or focusing it holds it.
  const arm = () => {
    clearTimeout(resumeTimer);
    resumeTimer = window.setTimeout(hideResume, 12000);
  };
  resumeCard.addEventListener('pointerenter', () => clearTimeout(resumeTimer));
  resumeCard.addEventListener('pointerleave', arm);
  resumeCard.addEventListener('focusin', () => clearTimeout(resumeTimer));
  arm();
}

// ---------- image & heightmap export ----------
const inPngSize = $<HTMLSelectElement>('in-png-size');
const inPngVillages = $<HTMLInputElement>('in-png-villages');

$('btn-png').addEventListener('click', () =>
  busy('Rendering PNG… 0%', async () => {
    await document.fonts?.ready;
    await loadThaiFonts(renderer.style);
    const want = Number(inPngSize.value);
    const canvas = await renderer.renderExport(want, {
      villages: inPngVillages.checked,
      onProgress: (f) => (busyText.textContent = `Rendering PNG… ${Math.round(f * 100)}%`),
    });
    busyText.textContent = 'Encoding PNG…';
    const { width, height } = canvas;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    canvas.width = canvas.height = 0; // release the pixels right away
    if (!blob) throw new Error('your browser could not create an image this large — choose a smaller size');
    downloadBlob(blob, `${slug(doc.world.title)}-${width}x${height}.png`);
    toast(width < want - 2 ? `PNG saved at ${width} × ${height} (limited from ${want} px for memory).` : `PNG saved — ${width} × ${height} px.`, 5000);
  }),
);

// ---------- print (PDF) ----------
const inPaper = $<HTMLSelectElement>('in-paper');
const inOrient = $<HTMLSelectElement>('in-orient');
const inMargin = $<HTMLSelectElement>('in-margin');
/** Phones and tablets refuse canvases much over 16 megapixels (iOS): print those at a lower dpi. */
const printMaxPixels = () => (matchMedia('(pointer: coarse)').matches ? 16_000_000 : MAX_EXPORT_PIXELS);

function currentPrintLayout(): PrintLayout {
  const { width, height } = doc.world.params;
  return printLayout(inPaper.value as Paper, inOrient.value as Orientation, Number(inMargin.value), width, height);
}

function updatePrintInfo(): void {
  const L = currentPrintLayout();
  const cm = (mm: number) => (mm / 10).toFixed(1);
  const fits = L.pxW * L.pxH <= printMaxPixels();
  const dpi = fits ? 300 : Math.floor(300 * Math.sqrt(printMaxPixels() / (L.pxW * L.pxH)));
  $('print-info').textContent =
    `${L.paper} ${L.orientation} (${L.pageW} × ${L.pageH} mm). The map prints ${cm(L.w)} × ${cm(L.h)} cm at ${dpi} dpi` +
    (fits ? ` (${L.pxW} × ${L.pxH} px).` : ' — this device cannot make a bigger picture; a computer prints it at 300 dpi.');
}
for (const el of [inPaper, inOrient, inMargin]) el.addEventListener('change', updatePrintInfo);
let orientChosen = false;
inOrient.addEventListener('change', () => (orientChosen = true));
$('print-box').addEventListener('toggle', () => {
  // A wide map prints bigger across the sheet, a tall one up it (until you choose).
  if (!orientChosen) inOrient.value = bestOrientation(doc.world.params.width, doc.world.params.height);
  updatePrintInfo();
});

$('btn-pdf').addEventListener('click', () =>
  busy('Rendering for print… 0%', async () => {
    await document.fonts?.ready;
    await loadThaiFonts(renderer.style);
    const L = currentPrintLayout();
    const canvas = await renderer.renderExport(L.pxW, {
      villages: inPngVillages.checked,
      maxPixels: printMaxPixels(),
      onProgress: (f) => (busyText.textContent = `Rendering for print… ${Math.round(f * 100)}%`),
    });
    busyText.textContent = 'Making the PDF…';
    const { width, height } = canvas;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    canvas.width = canvas.height = 0;
    if (!blob) throw new Error('your browser could not create a picture this large — try a smaller paper size');
    const jpeg = new Uint8Array(await blob.arrayBuffer());
    const pdf = buildPdf({ pageW: L.pageW, pageH: L.pageH, x: L.x, y: L.y, w: L.w, h: L.h, image: { jpeg, width, height }, title: shownTitle() });
    downloadBlob(new Blob([pdf as BlobPart], { type: 'application/pdf' }), `${slug(doc.world.title)}-${L.paper}-${L.orientation}.pdf`);
    const dpi = Math.round((width / L.w) * 25.4);
    toast(`PDF saved — ${L.paper} ${L.orientation}, map ${(L.w / 10).toFixed(1)} × ${(L.h / 10).toFixed(1)} cm at ${dpi} dpi. Print at 100% (“actual size”).`, 6000);
  }),
);

$('btn-height').addEventListener('click', () =>
  busy('Encoding heightmap…', async () => {
    const w = doc.world;
    const range = $<HTMLSelectElement>('in-hm-range').value as HeightRange;
    const scale = Number($<HTMLSelectElement>('in-hm-scale').value);
    const hm = heightmapToUint16(w.heights, w.params.width, w.params.height, range, scale);
    const png = await encodeGray16Png(hm.width, hm.height, hm.data, {
      Title: `${w.title} heightmap`,
      Software: 'Fantasy Map Generator',
      Description: hm.description,
      Seed: w.params.seed,
    });
    downloadBlob(new Blob([png as BlobPart], { type: 'image/png' }), `${slug(w.title)}-heightmap-16bit-${hm.width}x${hm.height}.png`);
    toast(`16-bit heightmap saved — ${hm.width} × ${hm.height}, sea level = ${hm.seaLevel}.`, 5000);
  }),
);

// ---------- panel ----------
const panelBtn = $('btn-panel');
function setPanel(open: boolean, remember = true): void {
  app.classList.toggle('panel-collapsed', !open);
  panelBtn.setAttribute('aria-expanded', String(open));
  panelBtn.title = open ? 'Hide panel' : 'Show panel';
  if (remember) store.set('fmg.panel', open ? '1' : '0');
}
panelBtn.addEventListener('click', () => setPanel(app.classList.contains('panel-collapsed')));
// First visit on a phone: the map first, the panel folded away (a choice made before wins).
if (!initialPanelOpen(store.get('fmg.panel'), window.innerWidth, window.innerHeight)) setPanel(false, false);

// ---------- help, first-run guide, folding sections ----------
const helpDialog = $('help') as HTMLDialogElement;
const guideCard = $('guide');
function openHelp(): void {
  buildHelp(helpDialog, () => runGuide(guideCard, store.set));
  helpDialog.showModal();
}
$('btn-help').addEventListener('click', openHelp);
// Click outside the dialog's box closes it.
helpDialog.addEventListener('click', (e) => {
  if (e.target === helpDialog) helpDialog.close();
});
// Sections remember whether they were open.
const sectionState = (() => {
  try {
    return JSON.parse(store.get('fmg.sections') ?? '{}') as Record<string, boolean>;
  } catch {
    return {};
  }
})();
for (const d of document.querySelectorAll<HTMLDetailsElement>('details[data-section]')) {
  const id = d.dataset.section!;
  if (typeof sectionState[id] === 'boolean') d.open = sectionState[id];
  d.addEventListener('toggle', () => {
    sectionState[id] = d.open;
    store.set('fmg.sections', JSON.stringify(sectionState));
  });
}

// ---------- keyboard ----------
window.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  const typing = t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button'].includes((t as HTMLInputElement).type));
  const mod = e.ctrlKey || e.metaKey;
  if (mod && (e.key === 's' || e.key === 'S')) {
    e.preventDefault();
    busy('Saving…', async () => {
      await saveNow();
      if (!autosaveError) toast(`“${doc.world.title}” is kept in My maps.`);
    });
    return;
  }
  // Ctrl+F finds a place on the map (the page has nothing else worth the browser's find); / too, when not typing.
  if ((mod && !e.altKey && (e.key === 'f' || e.key === 'F')) || (e.key === '/' && !typing && !mod)) {
    e.preventDefault();
    search.open();
    return;
  }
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
  if (e.key === 'o' || e.key === 'O') openLibrary();
  if ((e.key === 'f' || e.key === 'F') && !e.shiftKey) setPoliticalMode(POLITICAL_MODES[(POLITICAL_MODES.indexOf(renderer.politicalMode) + 1) % POLITICAL_MODES.length]);
  if (e.key === '?') openHelp();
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
      parts.push(k >= 0 && world.political.kingdoms[k] ? realmName(world.political.kingdoms[k]) : 'Unclaimed');
    }
    statusHover.textContent = parts.join(' · ');
  },
  onLeave() {
    toolHooks.onLeave?.();
    statusHover.textContent = '';
  },
});

// ---------- URL hash (shareable params and style) ----------
function writeParamsToHash(p: MapParams): void {
  history.replaceState(null, '', `#${writeHash(p, renderer.style.id)}`);
}

// ---------- the page itself never scrolls ----------
// The map and panel fill the window. If anything ever scrolls the document (a focus
// jump, find-in-page), put it back so no dark strip opens under the map.
const unscroll = () => {
  if (document.documentElement.scrollTop || document.body.scrollTop) document.documentElement.scrollTop = document.body.scrollTop = 0;
};
window.addEventListener('scroll', unscroll);
document.addEventListener('focusin', () => requestAnimationFrame(unscroll));

// ---------- boot ----------
// Fit the map clear of the status bar in the bottom corner (it can wrap to two lines on a phone).
const statusBar = $('status');
const phoneQuery = window.matchMedia('(max-width: 640px), (max-height: 500px)');
const toolbarWrap = document.querySelector('.toolbar-wrap') as HTMLElement;
const updateFitInset = () => {
  if (phoneQuery.matches) {
    // Phone: the panel button sits top left, the toolbar is docked at the bottom.
    // Upright, the map spans the width, so it starts below the panel button; sideways the
    // button sits beside the map and only a small margin is needed.
    const upright = window.innerHeight > window.innerWidth;
    renderer.fitInsets = { top: upright ? panelBtn.getBoundingClientRect().bottom + 6 : 10, bottom: toolbarWrap.offsetHeight + 16 };
    renderer.fillHeight = upright;
  } else {
    // Wide screen: the tool rail stands on the left edge of the map.
    const s = statusBar.offsetHeight + 14;
    const left = $('toolbar').getBoundingClientRect().right - canvas.getBoundingClientRect().left + 8;
    renderer.fitInsets = { top: s, bottom: s, left: Math.max(0, left) };
    renderer.fillHeight = false;
  }
};
updateFitInset();
new ResizeObserver(() => {
  updateFitInset();
  renderer.resize();
}).observe(canvas);
renderer.resize();
busy('Shaping the world…', async () => {
  if (fromHash.params && (await openPristine(initialParams))) {
    updateStatus();
    void offerResume();
    return;
  }
  const t0 = performance.now();
  const world = await worldJob({ op: 'generate', params: initialParams });
  lastGenMs = performance.now() - t0;
  world.mapId = newMapId();
  doc.reset(world);
  renderer.fit();
  void offerResume();
  // First visit: a four-step tour (skippable; never again once finished or skipped).
  if (shouldShowGuide(store.get)) window.setTimeout(() => runGuide(guideCard, store.set), 600);
});
syncControls();
renderKingdomList();
updateStatus();
// Web fonts change text metrics: lay out again once they're ready.
document.fonts?.ready.then(() => {
  renderer.relayout();
  renderer.rebuildPolitical();
});
Promise.all(['600 20px Cinzel', '700 20px Cinzel', '20px "IM Fell English"', 'italic 20px "IM Fell English"'].map((f) => document.fonts?.load(f))).then(() =>
  renderer.relayout(),
);

// Test hook: only exists in `vite dev`, stripped from production builds.
if (import.meta.env.DEV) (window as unknown as { __fmg: unknown }).__fmg = { renderer, doc, tools, inspector };
