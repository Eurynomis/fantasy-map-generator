import { buildFeatures, type FeatureData } from '../gen/features';
import { LAKE, LAND, OCEAN } from '../gen/hydrology';
import { buildRoads, type Roads } from '../gen/roads';
import type { World } from '../gen/world';
import { hexToRgb, rgbToCss } from './color';
import { drawDecorations, layoutDecorations, type DecorLayout } from './decorations';
import { drawFeatureLabelsSteps, type PlacedFeature } from './feature-labels';
import { drawKingdomLabels, drawSettlementsSteps, pictureBoxes, settlementGlyph, type Box, type PlacedSettlement, type ScreenView } from './labels';
import { buildKingdomShapes, buildKingdomShapesSteps, type KingdomShape } from './political';
import { buildFiefs, buildFiefsSteps, drawFiefLabels, fiefShade, rgbToHex, type FiefFill, type FiefGeometry, type FiefShape, type PlacedFief } from './fiefs';
import { volcanicSymbols, type LandColoring, type MapStyle, type SymbolStyle } from './style';
import { GLYPH_IDS, GLYPHS, MAX_RISE, type GlyphDef } from './glyphs';
import { getAtlas, tierIndex, TIERS, warmAtlas, type Atlas } from './sprites';
import { applyDecor, type DecorKind, type DecorLook, type PlacedDecor } from '../gen/notes';

const lookOf = (d: { variant: number; size?: number; flip?: boolean }): DecorLook => ({ variant: d.variant, ...(d.size !== undefined ? { size: d.size } : {}), ...(d.flip !== undefined ? { flip: d.flip } : {}) });
import type { Landmark } from '../gen/landmarks';
import type { SeaDecor } from '../gen/features';
import { drawAreaTexts, drawGrid, drawLegend, drawPins, legendLayout, type PlacedNote } from './notes';
import { clampedWidth, COAST_PX, RIPPLE_PX } from './lines';
import { containZoom, fitCamera, type FitInsets } from './fit';
import { LANDMARK_SCALE } from './scale';
import { buildSymbols, lodFor, LOD_PX, symbolsFromData, type Symbols } from './symbols';
import { chaikin, marchingSquares, polylineToPath } from './contours';
import { paintTerrain, prepareTerrain, terrainScaleFor, updateTerrainFields, type TerrainFields } from './terrain';
import { buildVectors, vectorPaths, type VectorLayers } from './vectors';
import type { RenderBuild } from './build';
import { drain, SliceRunner, type Steps } from '../core/slices';

/** screen = world * zoom + (x, y), in CSS pixels. */
export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface LayerVisibility {
  biomes: boolean;
  symbols: boolean;
  rivers: boolean;
  roads: boolean;
  coastline: boolean;
  political: boolean;
  borders: boolean;
  /** Thin dashed borders between the fiefs of a realm, and the fiefs' names when zoomed in. */
  fiefs: boolean;
  settlements: boolean;
  labels: boolean;
  /** Names of mountain ranges, woods, deserts, lakes and seas. */
  places: boolean;
  /** Ships and sea serpents. */
  seaDecor: boolean;
  decorations: boolean;
  title: boolean;
  /** The worldbuilder's pins, area names, grid and legend. */
  notes: boolean;
  /** A small coat of arms beside each realm's name. */
  arms: boolean;
}

/** What the political colour shows: the realms (as before), the fiefs inside them (shades of the realm's colour), or nothing. */
export type PoliticalMode = 'realms' | 'fiefs' | 'off';
export const POLITICAL_MODES: readonly PoliticalMode[] = ['realms', 'fiefs', 'off'];

export const DEFAULT_LAYERS: LayerVisibility = {
  biomes: true,
  symbols: true,
  rivers: true,
  roads: true,
  coastline: true,
  political: true,
  borders: true,
  fiefs: true,
  settlements: true,
  labels: true,
  places: true,
  seaDecor: true,
  decorations: true,
  title: true,
  notes: true,
  arms: true,
};

/** Keeps exports inside what browsers can allocate (and well under desktop limits). */
export const MAX_EXPORT_PIXELS = 64_000_000;

/** The clearing left round towns and their names, in cells: for glyphs and for landmarks. */
export interface Keep {
  sym: CellRect[];
  landmark: CellRect[];
}

/**
 * What a frame drawn in steps needs besides the world: the clearing to keep
 * (otherwise the last one laid out), and a way to make the canvas finish what it
 * was asked to draw. Browsers put drawing off until it is needed, which would
 * make the cost of a step show up later, in a task of its own.
 */
export interface FrameEnv {
  keep?: Keep;
  /** `force`: always; otherwise only when a little time has passed since the last. */
  flush?: (force: boolean) => void;
}

export interface CellRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Draws a World onto a canvas. Expensive things (the terrain raster, vector
 * paths, symbols) are cached per world/style; a frame is one drawImage plus
 * strokes and text, so panning and zooming stay smooth. During a brush stroke
 * only the touched part of the raster is repainted.
 */
/** Quiet time after the last pan / zoom event before a sharp frame is drawn. */
const SETTLE_MS = 140;
/** Largest side of the low-resolution whole-map cache, in pixels. */
const WORLD_CACHE_MAX = 2048;
const MAX_DPR = 2;
/**
 * A sharp frame (and the whole-map image) is drawn in slices of about this many
 * milliseconds, so no single task blocks input for long. Smaller slices keep
 * the page more responsive and finish a frame a little later.
 */
const SLICE_MS = 5;

export interface DecorHit {
  kind: DecorKind;
  /** Where the generator put it, and where it stands now (cells). */
  ox: number;
  oy: number;
  x: number;
  y: number;
  box: { x0: number; y0: number; x1: number; y1: number };
  /** Its picture, to keep with a move. */
  look: DecorLook;
}

export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  camera: Camera = { x: 0, y: 0, zoom: 1 };
  layers: LayerVisibility = { ...DEFAULT_LAYERS };
  world: World | null = null;
  style: MapStyle;
  /** Settlement id to highlight (selection). */
  highlight = -1;
  /** Extra screen-space drawing (brush cursor, stroke preview). */
  toolOverlay: ((ctx: CanvasRenderingContext2D, dpr: number) => void) | null = null;
  /** Where settlements were drawn last frame, in CSS pixels (for hit-testing). */
  placed: PlacedSettlement[] = [];
  /** Where feature names were drawn last frame, in CSS pixels (for hit-testing). */
  placedFeatures: PlacedFeature[] = [];
  /** Where pins and area names were drawn last frame, in CSS pixels (for hit-testing). */
  placedNotes: PlacedNote[] = [];
  /** Pin or area name to highlight (selection). */
  /** The picked windmill, ship…, ringed by the tool overlay. */
  highlightDecor: { kind: DecorKind; ox: number; oy: number } | null = null;
  highlightNote: { kind: 'pin' | 'text'; id: number } | null = null;
  private overlayNotes: PlacedNote[] = [];
  /** Named regions (ranges, woods, seas…) and sea decorations. */
  features: FeatureData | null = null;
  /** Computes roads off the page (set by the app); roads are recomputed here otherwise. */
  roadsJob: ((w: World) => Promise<Roads>) | null = null;
  private roads: { data: Roads; major: Path2D; minor: Path2D } | null = null;
  /** Settlements the current roads were built for. */
  private roadsKey = '';
  private roadsPending = 0;
  private overlayFeatures: PlacedFeature[] = [];
  /** Cell rectangles that symbols must not cover (settlements and their labels). */
  /** Realm and region name boxes (screen px) from the last overlay layout. */
  private overlayNameBoxes: Box[] = [];
  /** Cells that landmarks keep clear of: towns, their names, and realm and region names. */
  private landmarkKeepOut: CellRect[] = [];
  private symbolKeepOut: { x0: number; y0: number; x1: number; y1: number }[] = [];
  private scratch?: HTMLCanvasElement;
  /** Sprites stamped in the last frame (for diagnostics). */
  lastSymbolCount = 0;
  decor: DecorLayout | null = null;
  /** True while a terrain stroke is in progress: derived layers are stale and hidden. */
  previewing = false;
  private terrain: HTMLCanvasElement | null = null;
  private terrainScale = 2;
  private fields: TerrainFields | null = null;
  private terrainMode: LandColoring | null = null;
  private vectors: VectorLayers | null = null;
  private kingdoms: KingdomShape[] = [];
  private fiefGeom: FiefGeometry = { lines: new Path2D(), shapes: [], fills: [] };
  /** What the political wash colours; the realms' borders, names and the fiefs' lines are separate layers. */
  politicalMode: PoliticalMode = 'realms';
  /** The fief under the pointer (house id, -1 none), washed lighter on the overlay. */
  hoverFief = -1;
  private flash: { id: number; t0: number } | null = null;
  private flashFrame = 0;
  /** Where the fiefs' names were drawn last frame, in CSS pixels (for hit-testing). */
  placedFiefs: PlacedFief[] = [];
  private symbols: Symbols | null = null;
  private volcanicSyms = new Map<string, SymbolStyle>();
  /** Woods' outlines as one path, for the symbols it was made from. */
  private forestPath: { of: Symbols; path: Path2D } | null = null;
  private frame = 0;
  /** Content changed since the snapshot was drawn. */
  private dirty = true;
  /** A pan / zoom gesture is in progress. */
  private interacting = false;
  private settleTimer = 0;
  /** Last sharp frame (map + labels, no tool overlay) and the camera it was drawn with. */
  private snap: HTMLCanvasElement | null = null;
  private snapCam: Camera | null = null;
  /** Spare buffer the next sharp frame is drawn into. */
  private back: HTMLCanvasElement | null = null;
  /** Whole map at low resolution, to fill areas a gesture uncovers. */
  private worldCache: { canvas: HTMLCanvasElement; margin: number; scale: number } | null = null;
  /** Display layers under the map canvas, used during gestures (see gestureFrame). */
  private layersEl: { snap: HTMLCanvasElement; under: HTMLCanvasElement } | null = null;
  private gesture = false;
  private worldCacheJob = 0;
  /** Cells changed by a brush since the last frame (redrawn on their own). */
  private pendingRegion: CellRect | null = null;
  private cssW = 1;
  private cssH = 1;
  /** Spreads the sharp frame and the whole-map image over many short tasks. Turn off to draw each in one go. */
  slicedFrames = true;
  private readonly slicer = new SliceRunner({ budget: SLICE_MS });
  /** Realm and fief outlines after a political edit (kept apart from `slicer`, which every redraw drops). */
  private readonly polSlicer = new SliceRunner({ budget: SLICE_MS });
  /** The content changed, but the last frame can stand in while the new one is drawn in slices. */
  private softDirty = false;
  private cacheWaiters: (() => void)[] = [];
  /** Counts the rebuilds of realm and fief outlines, so a caller can wait for a frame that shows the new ones. */
  private politicalGen = 0;
  private frameWaiters: { minGen: number; f: () => void }[] = [];
  /** The sharp frame being drawn in slices, and the camera it is for. */
  private frameJob: { cam: Camera } | null = null;
  /** The whole-map image is being drawn in slices. */
  private cacheBusy = false;

  constructor(readonly canvas: HTMLCanvasElement, style: MapStyle) {
    this.ctx = canvas.getContext('2d')!;
    this.style = style;
    const parent = canvas.parentElement;
    if (parent) {
      const layer = () => {
        const c = document.createElement('canvas');
        c.className = 'map-layer';
        c.setAttribute('aria-hidden', 'true');
        parent.insertBefore(c, canvas);
        return c;
      };
      // Order matters: the whole-map image goes under the last sharp frame.
      const under = layer();
      const snap = layer();
      this.layersEl = { snap, under };
    }
  }

  setWorld(world: World): void {
    this.world = world;
    this.rebuild();
  }

  /**
   * Same terrain, new political or naming state (an undo of a rename, a moved
   * town…): keep every terrain cache, refresh the realms and roads.
   */
  swapWorld(world: World): void {
    this.world = world;
    this.rebuildPolitical();
    this.relayout();
  }

  setStyle(style: MapStyle): void {
    this.style = style;
    this.rebuild();
  }

  /** Terrain colouring the current layers ask for. */
  get landMode(): LandColoring {
    return this.layers.biomes ? 'biome' : 'height';
  }

  /**
   * Take a world together with everything derived from it (computed in the
   * Web Worker), instead of rebuilding here. Falls back to a rebuild if the
   * build was made for another style or colouring.
   */
  adopt(build: RenderBuild, style = this.style): void {
    this.style = style;
    this.world = build.world;
    if (build.styleId !== style.id || build.mode !== this.landMode) {
      this.rebuild();
      return;
    }
    this.previewing = false;
    const canvas = document.createElement('canvas');
    canvas.width = build.terrain.w;
    canvas.height = build.terrain.h;
    canvas.getContext('2d')!.putImageData(new ImageData(build.terrain.data, build.terrain.w, build.terrain.h), 0, 0);
    this.terrain = canvas;
    this.terrainScale = build.scale;
    this.terrainMode = build.mode;
    this.fields = build.fields;
    this.vectors = vectorPaths(build.vectors);
    this.symbols = build.symbols ? symbolsFromData(build.symbols) : null;
    this.features = build.features;
    const key = settlementKey(build.world);
    if (build.roads) this.setRoads(build.roads, key);
    else {
      // The roads come with the build's second half; don't lay them again meanwhile.
      this.roads = null;
      this.roadsKey = key;
    }
    if (build.extras) {
      build.extras
        .then((x) => {
          if (this.world !== build.world || this.style !== style) return;
          this.symbols = x.symbols ? symbolsFromData(x.symbols) : null;
          this.features = x.features;
          if (settlementKey(build.world) === key) this.setRoads(x.roads, key);
          else this.refreshRoads();
          this.requestDraw();
        })
        .catch((e) => console.warn('The trees, roads and names could not be drawn in the background:', e));
    }
    this.rebuildPolitical();
    this.relayout();
  }

  /** Rebuild all cached layers (after generation, a terrain edit or a style change). */
  rebuild(): void {
    if (!this.world) return;
    this.previewing = false;
    this.rebuildTerrain();
    this.vectors = buildVectors(this.world, this.style);
    this.symbols = this.style.symbols ? buildSymbols(this.world) : null;
    this.features = buildFeatures(this.world);
    this.setRoads(buildRoads(this.world), settlementKey(this.world));
    this.rebuildPolitical();
    this.relayout();
  }

  private setRoads(data: Roads, key: string): void {
    const major = new Path2D();
    const minor = new Path2D();
    for (const l of data.lines) {
      const path = l.kind === 'major' ? major : minor;
      path.moveTo(l.pts[0], l.pts[1]);
      for (let i = 2; i < l.pts.length; i += 2) path.lineTo(l.pts[i], l.pts[i + 1]);
    }
    this.roads = { data, major, minor };
    this.roadsKey = key;
  }

  /** Settlements were added, moved, deleted or promoted: lay the roads again (off the page). */
  private refreshRoads(): void {
    const w = this.world;
    if (!w) return;
    const key = settlementKey(w);
    if (key === this.roadsKey) return;
    this.roadsKey = key;
    const job = ++this.roadsPending;
    const run = this.roadsJob ?? ((x: World) => Promise.resolve(buildRoads(x)));
    run(w)
      .then((roads) => {
        // Only if nothing changed meanwhile.
        if (job !== this.roadsPending || this.world !== w || settlementKey(w) !== key) return;
        this.setRoads(roads, key);
        this.requestDraw();
      })
      .catch((e) => console.warn('The roads could not be laid in the background:', e));
  }

  /** Borders, names or settlements changed. */
  rebuildPolitical(): void {
    this.polSlicer.abort();
    if (!this.world) return;
    this.kingdoms = buildKingdomShapes(this.world);
    this.fiefGeom = buildFiefs(this.world);
    this.afterPolitical();
  }

  /**
   * `rebuildPolitical` after an edit to realms or fiefs, spread over several short
   * tasks: the old outlines stay up while the new ones are made, then the map is
   * redrawn (also in slices). Same result as the blocking version.
   */
  rebuildPoliticalSliced(): void {
    const w = this.world;
    if (!w) return;
    if (!this.slicedFrames) {
      this.rebuildPolitical();
      return;
    }
    this.polSlicer.start({ steps: this.politicalSteps(w), done: () => undefined });
  }

  private *politicalSteps(w: World): Steps {
    const kingdoms = yield* buildKingdomShapesSteps(w);
    const fiefGeom = yield* buildFiefsSteps(w);
    if (this.world !== w) return;
    this.kingdoms = kingdoms;
    this.fiefGeom = fiefGeom;
    this.afterPolitical(true);
  }

  private afterPolitical(soft = false): void {
    this.politicalGen++;
    this.refreshRoads();
    // Draw the pictures of this map's settlements while the page is idle, before anyone zooms in.
    const sym = this.style.symbols;
    if (sym && typeof document !== 'undefined') {
      const w = this.world!;
      warmAtlas(this.style.id, sym, [...w.political.settlements.map((s) => settlementGlyph(w, s)), GLYPH_IDS.anchor[0], ...GLYPH_IDS.pier]);
    }
    this.requestDraw(soft);
  }

  /** Title text changed (or fonts finished loading). */
  relayout(): void {
    if (!this.world) return;
    this.decor = layoutDecorations(this.world, this.ctx, this.style);
    this.requestDraw();
  }

  private rebuildTerrain(): void {
    const w = this.world!;
    const mode: LandColoring = this.layers.biomes ? 'biome' : 'height';
    const scale = terrainScaleFor(w.params.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w.params.width * scale);
    canvas.height = Math.round(w.params.height * scale);
    this.fields = prepareTerrain(w, this.style, mode);
    paintTerrain(canvas, w, this.style, this.fields, scale);
    this.terrain = canvas;
    this.terrainScale = scale;
    this.terrainMode = mode;
  }

  /**
   * Fast feedback while sculpting: reclassify land/sea in the touched rect,
   * repaint that part of the raster and redraw the coastline. Rivers, biomes
   * and borders are recomputed when the stroke ends.
   */
  previewTerrain(rect: CellRect, opts: { heights: boolean }): void {
    const w = this.world;
    if (!w || !this.terrain) return;
    const { width: W } = w.params;
    if (opts.heights) {
      for (let y = rect.y0; y <= rect.y1; y++) {
        for (let x = rect.x0; x <= rect.x1; x++) {
          const c = y * W + x;
          const h = w.heights[c];
          const water = w.hydro.water[c];
          if (h < 0 && water === LAND) w.hydro.water[c] = OCEAN;
          else if (h >= 0 && water === OCEAN) w.hydro.water[c] = LAND;
          else if (h >= 0.02 && water === LAKE) w.hydro.water[c] = LAND;
        }
      }
      this.previewing = true;
    }
    // Only the fields and pixels around the dab are recomputed.
    const mode = this.terrainMode ?? 'biome';
    if (!this.fields) this.fields = prepareTerrain(w, this.style, mode);
    const changed = updateTerrainFields(this.fields, w, this.style, mode, rect);
    paintTerrain(this.terrain, w, this.style, this.fields, this.terrainScale, changed);
    this.worldCache = null;
    this.abortSlices();
    const p = this.pendingRegion;
    this.pendingRegion = p
      ? { x0: Math.min(p.x0, changed.x0), y0: Math.min(p.y0, changed.y0), x1: Math.max(p.x1, changed.x1), y1: Math.max(p.y1, changed.y1) }
      : changed;
    this.schedule();
  }

  /**
   * Redraw only the screen area over `r` (cells) into the snapshot. Used while
   * sculpting: the coastline there comes from a local contour of the updated
   * shoreline field, so nothing is rebuilt for the whole map.
   */
  private redrawRegion(snap: HTMLCanvasElement, r: CellRect): void {
    const w = this.world!;
    const ctx = snap.getContext('2d')!;
    const dpr = this.canvas.width / this.cssW;
    const { x, y, zoom } = this.camera;
    const sx0 = Math.max(0, Math.floor(dpr * (x + (r.x0 - 2) * zoom)) - 2);
    const sy0 = Math.max(0, Math.floor(dpr * (y + (r.y0 - 2) * zoom)) - 2);
    const sx1 = Math.min(snap.width, Math.ceil(dpr * (x + (r.x1 + 2) * zoom)) + 2);
    const sy1 = Math.min(snap.height, Math.ceil(dpr * (y + (r.y1 + 2) * zoom)) + 2);
    if (sx1 <= sx0 || sy1 <= sy0) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(sx0, sy0, sx1 - sx0, sy1 - sy0);
    ctx.clip();
    ctx.fillStyle = this.style.background;
    ctx.fillRect(sx0, sy0, sx1 - sx0, sy1 - sy0);
    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * x, dpr * y);
    const vec = this.vectors!;
    this.vectors = { ...vec, coast: this.localCoast(w, r), ripples: [] };
    try {
      this.drawMap(ctx, zoom * dpr, { x0: r.x0 - 3, y0: r.y0 - 3, x1: r.x1 + 3, y1: r.y1 + 3 });
    } finally {
      this.vectors = vec;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Names outside the stroke are still shown from the snapshot; redraw the
    // part that falls inside the region (the overlay normally pauses while sculpting).
    const wasPreviewing = this.previewing;
    this.previewing = false;
    this.drawOverlay(ctx, {
      scale: zoom * dpr,
      ox: x * dpr,
      oy: y * dpr,
      width: snap.width,
      height: snap.height,
      ui: dpr,
      zoomRatio: zoom / this.fitZoom(),
      bounds: this.mapBounds(zoom * dpr, x * dpr, y * dpr),
    });
    this.previewing = wasPreviewing;
    ctx.restore();
  }

  /** Coastline of a window around `r`, from the current shoreline field. */
  private localCoast(w: World, r: CellRect): Path2D {
    const { width: W, height: H } = w.params;
    const M = 6;
    const x0 = Math.max(0, r.x0 - M);
    const y0 = Math.max(0, r.y0 - M);
    const x1 = Math.min(W - 1, r.x1 + M);
    const y1 = Math.min(H - 1, r.y1 + M);
    const SW = x1 - x0 + 1;
    const SH = y1 - y0 + 1;
    const sub = new Float32Array(SW * SH);
    const wet = this.fields!.wet;
    for (let yy = 0; yy < SH; yy++) for (let xx = 0; xx < SW; xx++) sub[yy * SW + xx] = wet[(y0 + yy) * W + x0 + xx];
    // Where the window is cut inside the map, lines along its edge are an
    // artefact; they fall outside the clipped region, so they never show.
    const path = new Path2D();
    for (const l of marchingSquares(sub, SW, SH, 0, -1)) {
      if (l.points.length < 4) continue;
      const pts = chaikin(l.points, l.closed, 2).map(([px, py]) => [px + x0, py + y0] as [number, number]);
      polylineToPath(pts, l.closed, path);
    }
    return path;
  }


  /** Call after toggling layers. */
  layersChanged(): void {
    if (this.world && this.terrainMode !== (this.layers.biomes ? 'biome' : 'height')) this.rebuildTerrain();
    this.requestDraw();
  }

  resize(): void {
    // Beyond 2× the extra pixels cost a lot of fill time and are hard to see.
    const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    const rect = this.canvas.getBoundingClientRect();
    const oldW = this.cssW;
    const oldH = this.cssH;
    this.cssW = Math.max(1, rect.width);
    this.cssH = Math.max(1, rect.height);
    // Keep the view centred on the same point when the viewport changes size.
    this.camera.x += (this.cssW - oldW) / 2;
    this.camera.y += (this.cssH - oldH) / 2;
    this.canvas.width = Math.round(this.cssW * dpr);
    this.canvas.height = Math.round(this.cssH * dpr);
    this.requestDraw();
  }

  get viewSize(): { width: number; height: number } {
    return { width: this.cssW, height: this.cssH };
  }

  /** Zoom level at which the whole map fits the view with a margin. */
  /** CSS px kept clear above and below the map when it is fitted (toolbar, status bar). */
  fitInsets: FitInsets = { top: 0, bottom: 0 };
  /** Fill the screen's height instead of showing the whole map (a phone held upright). */
  fillHeight = false;

  /** Zoom at which the whole map shows; zoom levels elsewhere are measured against it. */
  fitZoom(): number {
    if (!this.world) return 1;
    const { width: W, height: H } = this.world.params;
    return containZoom(this.cssW, this.cssH, W, H, this.fitInsets);
  }

  fit(): void {
    if (!this.world) return;
    const { width: W, height: H } = this.world.params;
    this.camera = fitCamera(this.cssW, this.cssH, W, H, this.fitInsets, this.fillHeight);
    this.schedule();
  }

  /** Realm outlines and label anchors (for search). */
  realmShapes(): readonly KingdomShape[] {
    return this.kingdoms;
  }

  /** The colour a house's fief is washed with (its shade of the realm's colour), as #rrggbb; null if it has no fief. */
  fiefHex(id: number): string | null {
    const f = this.fiefGeom.fills.find((x) => x.id === id);
    const k = f && this.world?.political.kingdoms[f.kingdom];
    if (!f || !k) return null;
    const pal = this.style.political.palette;
    return rgbToHex(fiefShade(hexToRgb(pal[k.color % pal.length]), f.slot));
  }

  fiefFills(): readonly FiefFill[] {
    return this.fiefGeom.fills;
  }

  /** Pointer is over a fief (or left it): a soft light wash on the overlay, no redraw of the map. */
  setHoverFief(id: number): void {
    if (this.hoverFief === id) return;
    this.hoverFief = id;
    this.requestOverlay();
  }

  /** The fief's outline, lit for a moment (after a click or a search), then fading away. */
  flashFiefOutline(id: number): void {
    this.flash = { id, t0: performance.now() };
    cancelAnimationFrame(this.flashFrame);
    const tick = () => {
      if (!this.flash) return;
      if (performance.now() - this.flash.t0 > Renderer.FLASH_MS) this.flash = null;
      this.requestOverlay();
      if (this.flash) this.flashFrame = requestAnimationFrame(tick);
    };
    this.flashFrame = requestAnimationFrame(tick);
  }
  static readonly FLASH_MS = 2800;

  /** Glide to a fief so that it fills the free part of the screen, then light its outline. */
  flyToFief(id: number, ms = 700, reserveRight = 0, reserveBottom = 0): boolean {
    const f = this.fiefGeom.fills.find((x) => x.id === id);
    if (!f) return false;
    const w = f.x1 - f.x0 + 3;
    const h = f.y1 - f.y0 + 3;
    const ins = this.fitInsets;
    const freeW = this.cssW - (ins.left ?? 0) - reserveRight;
    const freeH = this.cssH - ins.top - ins.bottom - reserveBottom;
    const zoom = Math.min((Math.max(80, freeW) * 0.82) / w, (Math.max(80, freeH) * 0.82) / h);
    this.flyTo((f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2, zoom, ms, reserveRight, reserveBottom);
    this.flashFiefOutline(id);
    return true;
  }

  private drawFiefHighlight(ctx: CanvasRenderingContext2D): void {
    const fills = this.fiefGeom.fills;
    if (this.hoverFief < 0 && !this.flash) return;
    const { x, y, zoom } = this.camera;
    const vintage = this.style.id === 'vintage';
    const ink = vintage ? '138, 46, 28' : '214, 64, 40';
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(zoom, zoom);
    const land = this.vectors?.coast;
    if (land) ctx.clip(land, 'evenodd');
    if (this.hoverFief >= 0) {
      const f = fills.find((q) => q.id === this.hoverFief);
      if (f) {
        ctx.fillStyle = vintage ? 'rgba(255, 250, 232, 0.34)' : 'rgba(255, 255, 255, 0.3)';
        ctx.fill(f.path, 'evenodd');
        ctx.strokeStyle = `rgba(${ink}, 0.75)`;
        ctx.lineWidth = 2 / zoom;
        ctx.stroke(f.path);
      }
    }
    if (this.flash) {
      const f = fills.find((q) => q.id === this.flash!.id);
      const t = performance.now() - this.flash.t0;
      const fade = t > Renderer.FLASH_MS - 900 ? Math.max(0, (Renderer.FLASH_MS - t) / 900) : 1;
      if (f && fade > 0) {
        ctx.fillStyle = `rgba(255, 250, 235, ${0.2 * fade})`;
        ctx.fill(f.path, 'evenodd');
        ctx.lineJoin = 'round';
        ctx.strokeStyle = `rgba(255, 248, 230, ${0.9 * fade})`;
        ctx.lineWidth = 6 / zoom;
        ctx.stroke(f.path);
        ctx.strokeStyle = `rgba(${ink}, ${0.95 * fade})`;
        ctx.lineWidth = 2.6 / zoom;
        ctx.setLineDash([9 / zoom, 5 / zoom]);
        ctx.lineDashOffset = -t / 40 / zoom;
        ctx.stroke(f.path);
      }
    }
    ctx.restore();
  }

  /** Fief label anchors (for search). */
  fiefShapes(): readonly FiefShape[] {
    return this.fiefGeom.shapes;
  }

  /** The zoom at which `span` cells take about half of the free part of the screen. */
  zoomForSpan(span: number): number {
    const ins = this.fitInsets;
    const free = Math.min(this.cssW - (ins.left ?? 0), this.cssH - ins.top - ins.bottom);
    return (Math.max(80, free) * 0.5) / Math.max(4, span);
  }

  private flight = 0;

  /**
   * Glide the camera so that cell (x, y) sits in the middle of the free part of
   * the screen at `zoom` (`reserveRight`: CSS px on the right kept clear, for a card). Frames on the way are gesture frames (composited
   * snapshots), so the flight costs no drawing; one sharp frame at the end.
   */
  flyTo(x: number, y: number, zoom: number, ms = 600, reserveRight = 0, reserveBottom = 0): void {
    const ins = this.fitInsets;
    const cx = (ins.left ?? 0) + (this.cssW - (ins.left ?? 0) - reserveRight) / 2;
    const cy = ins.top + (this.cssH - ins.top - ins.bottom - reserveBottom) / 2;
    const fit = this.fitZoom();
    const z1 = Math.min(fit * 60, Math.max(fit, zoom));
    const a = { ...this.camera };
    // The world point now at the screen's centre, and the zoom: interpolated, so the target never swings off-screen.
    const ax = (cx - a.x) / a.zoom;
    const ay = (cy - a.y) / a.zoom;
    const set = (t: number) => {
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      const z = Math.exp(Math.log(a.zoom) + (Math.log(z1) - Math.log(a.zoom)) * e);
      const px = ax + (x - ax) * e;
      const py = ay + (y - ay) * e;
      this.camera = { x: cx - px * z, y: cy - py * z, zoom: z };
    };
    cancelAnimationFrame(this.flight);
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || ms <= 0) {
      set(1);
      this.requestView();
      return;
    }
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / ms);
      set(t);
      this.requestView();
      this.flight = t < 1 ? requestAnimationFrame(step) : 0;
    };
    this.flight = requestAnimationFrame(step);
  }

  /** A ring that marks a place found by search: cell (x, y), `r` cells across at least. */
  private marker: { x: number; y: number; r: number; t0: number } | null = null;
  private markerFrame = 0;
  static readonly MARK_MS = 4200;

  markPlace(x: number, y: number, r: number): void {
    this.marker = { x, y, r, t0: performance.now() };
    cancelAnimationFrame(this.markerFrame);
    const tick = () => {
      if (!this.marker) return;
      if (performance.now() - this.marker.t0 > Renderer.MARK_MS) this.marker = null;
      this.requestOverlay();
      if (this.marker) this.markerFrame = requestAnimationFrame(tick);
    };
    this.markerFrame = requestAnimationFrame(tick);
  }

  clearMark(): void {
    if (!this.marker) return;
    this.marker = null;
    this.requestOverlay();
  }

  private drawMarker(ctx: CanvasRenderingContext2D): void {
    const m = this.marker;
    if (!m) return;
    const t = performance.now() - m.t0;
    const { x, y, zoom } = this.camera;
    const sx = m.x * zoom + x;
    const sy = m.y * zoom + y;
    const r = Math.min(Math.max(16, m.r * zoom * 0.5), Math.min(this.cssW, this.cssH) * 0.42);
    const fade = t > Renderer.MARK_MS - 900 ? Math.max(0, (Renderer.MARK_MS - t) / 900) : 1;
    const ink = this.style.id === 'vintage' ? '138, 46, 28' : '214, 64, 40';
    ctx.save();
    ctx.lineCap = 'round';
    // Two rings ripple out from the place, then one stays a moment.
    for (let i = 0; i < 2; i++) {
      const p = ((t - i * 450) % 1500) / 1500;
      if (t < i * 450 || t > 3000) continue;
      ctx.strokeStyle = `rgba(${ink}, ${(1 - p) * 0.7 * fade})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(sx, sy, r * (0.6 + p * 0.9), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = `rgba(255, 248, 230, ${0.9 * fade})`;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = `rgba(${ink}, ${0.95 * fade})`;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([10, 6]);
    ctx.lineDashOffset = -t / 40;
    ctx.stroke();
    ctx.restore();
  }

  screenToWorld(sx: number, sy: number): [number, number] {
    const { x, y, zoom } = this.camera;
    return [(sx - x) / zoom, (sy - y) / zoom];
  }

  /** The map's content changed: redraw everything sharply on the next frame. */
  /**
   * The very first frame of a session leaves out the hand-drawn glyphs (the
   * slowest part: thousands of sprites plus building their atlas), so the map
   * shows at once; the full frame follows a moment later.
   */
  private firstPaint = true;
  private fullFrameMarked = false;
  private quickFrame = false;

  /**
   * `soft`: the change is one the last frame can wait for (borders after a
   * political edit): the new frame is drawn in slices while the old one stays up.
   */
  requestDraw(soft = false): void {
    this.abortSlices();
    if (soft && this.slicedFrames) this.softDirty = true;
    else this.dirty = true;
    this.worldCache = null;
    this.schedule();
  }

  /** Drop a frame or whole-map image that is half drawn: what it was drawing from has changed. */
  private abortSlices(): void {
    this.slicer.abort();
    this.frameJob = null;
  }

  /**
   * Only the camera moved (pan / zoom / pinch). While the gesture lasts, frames
   * are composed from cached bitmaps; a sharp frame is drawn once it settles.
   */
  requestView(): void {
    this.interacting = true;
    // A sharp frame for the old view is no use now (the whole-map image just waits, see its `ready`).
    if (this.frameJob) this.abortSlices();
    clearTimeout(this.settleTimer);
    this.settleTimer = window.setTimeout(() => {
      this.interacting = false;
      this.schedule();
    }, SETTLE_MS);
    this.schedule();
  }

  /** Only the tool overlay (brush cursor, stroke preview) changed. */
  requestOverlay(): void {
    this.schedule();
  }

  private schedule(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  draw(): void {
    if (!this.world || !this.terrain || !this.vectors) {
      this.drawFull();
      return;
    }
    const c = this.camera;
    const s = this.snapCam;
    const moved = !s || s.x !== c.x || s.y !== c.y || s.zoom !== c.zoom;
    const snap = this.snap;
    if (this.frameJob) {
      // A sharp frame for this view is being drawn in slices; its last slice shows it.
      const j = this.frameJob.cam;
      if (j.x === c.x && j.y === c.y && j.zoom === c.zoom && !this.dirty) {
        if (!this.interacting) this.overlayOverStale();
        return;
      }
      this.abortSlices();
    }
    const stale = this.softDirty;
    if (snap && !this.dirty && !stale && !moved && this.pendingRegion) {
      this.redrawRegion(snap, this.pendingRegion);
      this.pendingRegion = null;
      this.blit(() => this.ctx.drawImage(snap, 0, 0));
    } else if (snap && !this.dirty && !stale && !moved) {
      // Nothing changed under the overlay: reuse the last frame.
      this.blit(() => this.ctx.drawImage(snap, 0, 0));
    } else if (snap && !this.dirty && this.interacting && s && this.layersEl) {
      this.gestureFrame(s);
    } else if (this.canSlice(snap, s)) {
      this.startFrameJob(s!);
    } else {
      this.pendingRegion = null;
      this.softDirty = false;
      this.drawFull();
      this.saveSnapshot();
      if (this.flushFrameWaiters()) this.requestOverlay();
      if (!this.worldCache) this.scheduleWorldCache();
    }
  }

  private blit(paint: () => void): void {
    this.endGesture();
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.style.background;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    paint();
    this.drawToolOverlay();
  }

  /**
   * A frame during a gesture costs no drawing at all: the last sharp frame and
   * the low-resolution whole-map image sit in two canvases under the (now
   * transparent) map canvas, and only their CSS transforms change, which the
   * browser composites on the GPU.
   */
  private gestureFrame(s: Camera): void {
    const L = this.layersEl!;
    if (!this.gesture) {
      this.gesture = true;
      const snap = this.snap!;
      L.snap.width = snap.width;
      L.snap.height = snap.height;
      L.snap.style.width = `${this.cssW}px`;
      L.snap.style.height = `${this.cssH}px`;
      L.snap.getContext('2d')!.drawImage(snap, 0, 0);
      L.snap.style.visibility = 'visible';
      L.under.style.visibility = this.worldCache ? 'visible' : 'hidden';
      L.snap.style.willChange = L.under.style.willChange = 'transform';
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
    const { x, y, zoom } = this.camera;
    const k = zoom / s.zoom;
    L.snap.style.transform = `translate(${x - k * s.x}px, ${y - k * s.y}px) scale(${k})`;
    const wc = this.worldCache;
    if (wc) {
      L.under.style.visibility = 'visible';
      L.under.style.transform = `translate(${x - (wc.margin + 0.5) * zoom}px, ${y - (wc.margin + 0.5) * zoom}px) scale(${zoom / wc.scale})`;
    }
  }

  /** Back to drawing on the map canvas itself. */
  private endGesture(): void {
    if (!this.gesture) return;
    this.gesture = false;
    const L = this.layersEl!;
    for (const el of [L.snap, L.under]) {
      el.style.visibility = 'hidden';
      // Reset, so the next gesture starts from a 1:1 layer (a layer kept at an
      // old scale can be re-rasterised blurry by the compositor).
      el.style.transform = '';
      el.style.willChange = 'auto';
    }
  }

  /** The frame just drawn becomes the snapshot (double-buffered: no copy). */
  private saveSnapshot(): void {
    const drawn = this.back;
    this.back = this.snap;
    this.snap = drawn;
    this.snapCam = { ...this.camera };
    this.dirty = false;
  }

  /** Build the whole-map bitmap used to fill exposed areas mid-gesture, when the page is idle. */
  private scheduleWorldCache(): void {
    if (this.worldCacheJob) return;
    const run = () => {
      this.worldCacheJob = 0;
      if (!this.world || this.worldCache || this.dirty || this.softDirty || this.cacheBusy) return;
      // Never during a gesture, or while a sharp frame is being drawn: that is exactly when a long task would show.
      if (this.interacting || this.frameJob) {
        this.scheduleWorldCache();
        return;
      }
      if (!this.slicedFrames) {
        drain(this.worldCacheSteps());
        return;
      }
      this.slicer.start({ steps: this.worldCacheSteps(), done: () => undefined, ready: () => !this.interacting });
    };
    const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    this.worldCacheJob = ric ? ric(run, { timeout: 1500 }) : window.setTimeout(run, 300);
  }

  private flushPad: CanvasRenderingContext2D | null = null;

  /**
   * A function that makes `canvas` finish its pending drawing now. Reading one
   * pixel through a tiny canvas does it without keeping `canvas` itself in a
   * readback mode. Without `force` it does nothing if it ran a moment ago.
   */
  private flusher(canvas: HTMLCanvasElement): (force: boolean) => void {
    let last = performance.now();
    return (force) => {
      const now = performance.now();
      if (!force && now - last < 2) return;
      let pad = this.flushPad;
      if (!pad) {
        const c = document.createElement('canvas');
        c.width = c.height = 1;
        pad = this.flushPad = c.getContext('2d', { willReadFrequently: true });
        if (!pad) return;
      }
      pad.drawImage(canvas, 0, 0, 1, 1, 0, 0, 1, 1);
      pad.getImageData(0, 0, 1, 1);
      last = performance.now();
    };
  }

  /** The whole-map image, drawn into the layer under the map canvas. */
  private *worldCacheSteps(): Steps {
    const world = this.world!;
    this.cacheBusy = true;
    try {
      const { width: W, height: H } = world.params;
      const margin = 4;
      const scale = Math.max(1, Math.min(4, Math.floor(Math.min(WORLD_CACHE_MAX / (W + 2 * margin), WORLD_CACHE_MAX / (H + 2 * margin)))));
      const canvas = this.layersEl?.under ?? document.createElement('canvas');
      canvas.width = Math.round((W + 2 * margin) * scale);
      canvas.height = Math.round((H + 2 * margin) * scale);
      canvas.style.width = `${canvas.width}px`;
      canvas.style.height = `${canvas.height}px`;
      const cx = canvas.getContext('2d')!;
      cx.fillStyle = this.style.background;
      cx.fillRect(0, 0, canvas.width, canvas.height);
      cx.setTransform(scale, 0, 0, scale, (margin + 0.5) * scale, (margin + 0.5) * scale);
      yield;
      const env: FrameEnv = { keep: { sym: this.symbolKeepOut, landmark: this.landmarkKeepOut }, flush: this.flusher(canvas) };
      yield* this.drawMapSteps(cx, scale, { x0: -1, y0: -1, x1: W + 1, y1: H + 1 }, undefined, env);
      if (this.world !== world || this.dirty) return;
      this.worldCache = { canvas, margin, scale };
      const waiting = this.cacheWaiters.splice(0);
      for (const f of waiting) f();
    } finally {
      this.cacheBusy = false;
    }
  }

  /**
   * Run `f` just before the first frame that shows the next rebuild of realm and fief outlines goes up (or, when a
   * rebuild is not under way, the next frame). Until then the page shows the last frame, so a caller that painted
   * something on top of it keeps that on show and takes it away in `f`.
   */
  afterPoliticalFrame(f: () => void): void {
    this.frameWaiters.push({ minGen: this.politicalGen + 1, f });
  }

  private flushFrameWaiters(): boolean {
    if (!this.frameWaiters.length) return false;
    const ready = this.frameWaiters.filter((w) => this.politicalGen >= w.minGen);
    if (!ready.length) return false;
    this.frameWaiters = this.frameWaiters.filter((w) => !ready.includes(w));
    for (const w of ready) w.f();
    return true;
  }

  /** The tool overlay (brush ring, a painted wash) over the cleared map canvas, while a frame is being drawn in slices. */
  private overlayOverStale(): void {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.drawToolOverlay();
  }

  /** Run `f` once the whole-map image is ready (so a picture of the map can be cut from it cheaply). */
  whenWorldCacheReady(f: () => void): void {
    if (this.worldCache && !this.dirty) f();
    else this.cacheWaiters.push(f);
  }

  /**
   * A small picture of the whole map for "My maps" (a JPEG data URL), cut from
   * the low-resolution whole-map image the renderer keeps anyway, so it costs
   * one small drawImage. Without that image it is null, or with `draw` the map
   * is drawn small instead.
   */
  thumbnail(opts: { draw?: boolean } = {}, maxW = 320, maxH = 214): string | null {
    const w = this.world;
    if (!w || !this.terrain || !this.vectors || this.previewing || this.interacting) return null;
    const src = this.dirty ? null : this.worldCache;
    // Drawing the map small costs tens of ms on a big map: only when asked (a map with no picture yet).
    if (!src && !opts.draw) return null;
    const { width: W, height: H } = w.params;
    const k = Math.min(maxW / W, maxH / H);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(W * k));
    c.height = Math.max(1, Math.round(H * k));
    const cx = c.getContext('2d');
    if (!cx) return null;
    cx.imageSmoothingQuality = 'high';
    if (src) {
      cx.drawImage(src.canvas, src.margin * src.scale, src.margin * src.scale, W * src.scale, H * src.scale, 0, 0, c.width, c.height);
    } else {
      // No whole-map image yet (it is made when the page is idle): draw the map small.
      const keep = this.symbolKeepOut;
      cx.fillStyle = this.style.background;
      cx.fillRect(0, 0, c.width, c.height);
      cx.setTransform(k, 0, 0, k, 0.5 * k, 0.5 * k);
      this.drawMap(cx, k, { x0: -1, y0: -1, x1: W + 1, y1: H + 1 });
      this.symbolKeepOut = keep;
    }
    try {
      return c.toDataURL('image/jpeg', 0.8);
    } catch {
      return null;
    }
  }

  private drawToolOverlay(): void {
    if (!this.toolOverlay && !this.marker && this.hoverFief < 0 && !this.flash) return;
    const dpr = this.canvas.width / this.cssW;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.toolOverlay?.(this.ctx, dpr);
    this.drawFiefHighlight(this.ctx);
    this.drawMarker(this.ctx);
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  /** A complete, sharp frame: map, labels and tool overlay. */
  private drawFull(): void {
    if (this.canvas.parentElement) this.canvas.parentElement.style.background = this.style.background;
    // Draw the map into an offscreen layer, so it can be kept as the snapshot
    // without the tool overlay, then copy it to the screen.
    let layer = this.back;
    if (!layer || layer.width !== this.canvas.width || layer.height !== this.canvas.height) {
      layer = this.back = document.createElement('canvas');
      layer.width = this.canvas.width;
      layer.height = this.canvas.height;
    }
    const ctx = layer.getContext('2d')!;
    const dpr = this.canvas.width / this.cssW;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.style.background;
    ctx.fillRect(0, 0, layer.width, layer.height);
    if (this.world && this.terrain && this.vectors) {
      const { x, y, zoom } = this.camera;
      ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * x, dpr * y);
      const [vx0, vy0] = this.screenToWorld(0, 0);
      const [vx1, vy1] = this.screenToWorld(this.cssW, this.cssH);
      const screen: ScreenView = {
        scale: zoom * dpr,
        ox: x * dpr,
        oy: y * dpr,
        width: layer.width,
        height: layer.height,
        ui: dpr,
        zoomRatio: zoom / this.fitZoom(),
        bounds: this.mapBounds(zoom * dpr, x * dpr, y * dpr),
      };
      this.quickFrame = this.firstPaint;
      if (this.layers.symbols && !this.quickFrame) this.computeKeepOut(screen);
      this.drawMap(ctx, zoom * dpr, { x0: vx0, y0: vy0, x1: vx1, y1: vy1 });
      this.quickFrame = false;
      // Marks for measuring start-up in the browser's Performance panel (or performance.getEntriesByType('mark')).
      if (!this.fullFrameMarked) {
        performance.mark(this.firstPaint ? 'fmg:first-quick-frame' : 'fmg:first-full-frame');
        this.fullFrameMarked = !this.firstPaint;
      }
      if (this.firstPaint) {
        this.firstPaint = false;
        // Let the browser show this frame, then draw the full one.
        window.setTimeout(() => this.requestDraw(), 30);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.publishFrame(this.drawOverlay(ctx, screen), dpr);
    }
    this.blit(() => this.ctx.drawImage(layer, 0, 0));
  }

  /** Where this frame's towns and names stand, in CSS pixels, for hit tests (the overlay fields are already set). */
  private publishFrame(placed: PlacedSettlement[], dpr: number): void {
    this.placedFeatures = this.overlayFeatures.map((f) => ({
      id: f.id,
      boxes: f.boxes.map((b) => ({ x0: b.x0 / dpr, y0: b.y0 / dpr, x1: b.x1 / dpr, y1: b.y1 / dpr })),
    }));
    this.placedFiefs = this.placedFiefs.map((f) => ({ id: f.id, box: { x0: f.box.x0 / dpr, y0: f.box.y0 / dpr, x1: f.box.x1 / dpr, y1: f.box.y1 / dpr } }));
    this.placedNotes = this.overlayNotes.map((n) => ({ ...n, boxes: n.boxes.map((b) => ({ x0: b.x0 / dpr, y0: b.y0 / dpr, x1: b.x1 / dpr, y1: b.y1 / dpr })) }));
    // Store hit-test data in CSS pixels.
    this.placed = placed.map((p) => ({
      ...p,
      sx: p.sx / dpr,
      sy: p.sy / dpr,
      r: p.r / dpr,
      label: p.label && { x0: p.label.x0 / dpr, y0: p.label.y0 / dpr, x1: p.label.x1 / dpr, y1: p.label.y1 / dpr },
    }));
  }

  /** Is this the moment to draw the sharp frame in slices: a view that has settled, with the last frame still up to be shown meanwhile? */
  private canSlice(snap: HTMLCanvasElement | null, s: Camera | null): boolean {
    return (
      this.slicedFrames &&
      !!snap &&
      !!s &&
      !!this.layersEl &&
      !this.dirty &&
      !this.interacting &&
      !this.firstPaint &&
      snap.width === this.canvas.width &&
      snap.height === this.canvas.height
    );
  }

  /**
   * Draw the sharp frame for the current view in slices. Until it is ready the
   * last frame goes on showing (as the gesture's composited layers), so the page
   * never stalls; a new gesture or an edit drops the half-drawn frame.
   */
  private startFrameJob(s: Camera): void {
    const cam = { ...this.camera };
    this.pendingRegion = null;
    this.softDirty = false;
    this.gestureFrame(s);
    this.overlayOverStale();
    this.frameJob = { cam };
    this.slicer.start({
      steps: this.frameSteps(cam),
      done: () => {
        this.frameJob = null;
        if (!this.worldCache) this.scheduleWorldCache();
      },
    });
  }

  /** `drawFull` for a settled view, as steps. Everything the page can see changes in one go, at the end. */
  private *frameSteps(cam: Camera): Steps {
    if (this.canvas.parentElement) this.canvas.parentElement.style.background = this.style.background;
    let layer = this.back;
    if (!layer || layer.width !== this.canvas.width || layer.height !== this.canvas.height) {
      layer = this.back = document.createElement('canvas');
      layer.width = this.canvas.width;
      layer.height = this.canvas.height;
    }
    const ctx = layer.getContext('2d')!;
    const dpr = this.canvas.width / this.cssW;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.style.background;
    ctx.fillRect(0, 0, layer.width, layer.height);
    yield;
    const { x, y, zoom } = cam;
    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * x, dpr * y);
    const screen: ScreenView = {
      scale: zoom * dpr,
      ox: x * dpr,
      oy: y * dpr,
      width: layer.width,
      height: layer.height,
      ui: dpr,
      zoomRatio: zoom / this.fitZoom(),
      bounds: this.mapBounds(zoom * dpr, x * dpr, y * dpr),
    };
    const env: FrameEnv = { flush: this.flusher(layer) };
    let laid: { sym: CellRect[]; landmark: CellRect[] | null } | null = null;
    if (this.layers.symbols) {
      laid = this.layOutKeepOut(screen);
      env.keep = { sym: laid.sym, landmark: laid.landmark ?? this.landmarkKeepOut };
      yield;
    }
    const view = { x0: -x / zoom, y0: -y / zoom, x1: (this.cssW - x) / zoom, y1: (this.cssH - y) / zoom };
    yield* this.drawMapSteps(ctx, zoom * dpr, view, undefined, env);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const overlay = yield* this.overlaySteps(ctx, screen, env);
    env.flush!(true);
    yield;
    const c = this.camera;
    if (c.x !== cam.x || c.y !== cam.y || c.zoom !== cam.zoom || this.dirty) {
      this.schedule();
      return;
    }
    if (laid) {
      this.symbolKeepOut = laid.sym;
      if (laid.landmark) this.landmarkKeepOut = laid.landmark;
    }
    this.publishOverlay(overlay);
    this.publishFrame(overlay.placed, dpr);
    this.flushFrameWaiters();
    this.blit(() => this.ctx.drawImage(layer!, 0, 0));
    this.saveSnapshot();
  }

  /**
   * Draw the map in world coordinates onto any context whose transform is
   * already set. `pxPerUnit` is device pixels per cell (keeps hairlines
   * visible); `view` is the visible world rectangle, used to cull symbols.
   */
  drawMap(ctx: CanvasRenderingContext2D, pxPerUnit: number, view: CellRect, terrain?: HTMLCanvasElement | null): void {
    drain(this.drawMapSteps(ctx, pxPerUnit, view, terrain));
  }

  /**
   * `drawMap` as steps: the same operations in the same order, with a `yield`
   * between them (and every few dozen sprites), so a caller can spread a frame
   * over many short tasks. See `FrameEnv`.
   */
  *drawMapSteps(ctx: CanvasRenderingContext2D, pxPerUnit: number, view: CellRect, terrain?: HTMLCanvasElement | null, env?: FrameEnv): Steps {
    const world = this.world!;
    const settle = () => env?.flush?.(true);
    const { width: W, height: H } = world.params;
    const vec = this.vectors!;
    const style = this.style;
    const L = this.layers;
    const minLine = 1 / pxPerUnit; // one device pixel in world units
    const stale = this.previewing;
    // Device pixels per CSS pixel on screen (1 when drawing elsewhere, e.g. the world cache).
    const dpr = this.cssW && ctx.canvas.width === this.canvas.width ? this.canvas.width / this.cssW : 1;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // `terrain === null` means the caller already painted the ground (high-res export).
    const ground = terrain === undefined ? this.terrain : terrain;
    if (ground) ctx.drawImage(ground, -0.5, -0.5, W, H);
    settle();
    yield;

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (L.coastline && vec.ripples.length) {
      ctx.strokeStyle = style.ripples.color;
      try {
        for (let i = 0; i < vec.ripples.length; i++) {
          ctx.globalAlpha = [1, 0.7, 0.45, 0.25][i] ?? 0.2;
          ctx.lineWidth = clampedWidth(style.ripples.width, pxPerUnit, RIPPLE_PX.min * dpr, RIPPLE_PX.max * dpr);
          ctx.stroke(vec.ripples[i]);
          settle();
    yield;
        }
      } finally {
        ctx.globalAlpha = 1;
      }
    }

    if ((L.political || L.borders) && !stale) {
      ctx.save();
      try {
        ctx.clip(vec.coast, 'evenodd'); // land only
        const pol = style.political;
        const fiefWash = L.political && this.politicalMode === 'fiefs' && this.fiefGeom.fills.length > 0;
        if (fiefWash) {
          for (const f of this.fiefGeom.fills) {
            const k = world.political.kingdoms[f.kingdom];
            if (!k) continue;
            ctx.fillStyle = rgbToCss(fiefShade(hexToRgb(pol.palette[k.color % pol.palette.length]), f.slot), Math.min(1, pol.fiefAlpha * (pol.gain?.[k.color % pol.palette.length] ?? 1)));
            ctx.fill(f.path, 'evenodd');
            settle();
    yield;
          }
        }
        for (const sh of this.kingdoms) {
          const k = world.political.kingdoms[sh.id];
          if (!k) continue;
          const color = hexToRgb(pol.palette[k.color % pol.palette.length]);
          const gain = pol.gain?.[k.color % pol.palette.length] ?? 1;
          if (L.political && this.politicalMode !== 'off') {
            if (!fiefWash) {
              ctx.fillStyle = rgbToCss(color, Math.min(1, pol.fillAlpha * gain));
              ctx.fill(sh.path, 'evenodd');
              settle();
    yield;
            }
            // Inner colour band hugging the border.
            ctx.save();
            try {
              ctx.clip(sh.path, 'evenodd');
              ctx.strokeStyle = rgbToCss(color, Math.min(1, pol.bandAlpha * gain));
              // Stacked strokes, each narrower than the last: densest on the border, fading inwards.
              const layers = pol.bandLayers ?? 1;
              for (let n = 0; n < layers; n++) {
                ctx.lineWidth = pol.bandWidth * (1 - n / layers);
                ctx.stroke(sh.path);
                settle();
    yield;
              }
            } finally {
              ctx.restore();
            }
          }
        }
      } finally {
        ctx.restore();
      }
    }

    if (L.rivers && !stale) {
      // Rivers are cut to the shoreline in the geometry; clipping to land also
      // guarantees that stroke width and round caps never spill into the sea.
      ctx.save();
      try {
        ctx.clip(vec.coast, 'evenodd');
        ctx.strokeStyle = style.river.color;
        let n = 0;
        for (const s of vec.rivers) {
          ctx.lineWidth = Math.max(s.width, minLine * 0.8);
          ctx.stroke(s.path);
          if ((++n & 31) === 0) {
            settle();
            yield;
          }
        }
      } finally {
        ctx.restore();
      }
      settle();
    yield;
    }

    if (L.coastline) {
      ctx.strokeStyle = style.coast.color;
      // Heavy ink, but a firm stroke rather than a black band when zoomed right in.
      ctx.lineWidth = clampedWidth(style.coast.width, pxPerUnit, COAST_PX.min * dpr, COAST_PX.max * dpr);
      ctx.stroke(vec.coast);
      settle();
    yield;
    }

    const sparse = this.quickFrame; // first frame of the session: glyphs follow in the next one
    if (L.seaDecor && this.features && style.symbols && !stale && !sparse) yield* this.drawSeaDecor(ctx, view, pxPerUnit, env);

    // Each wood is one mass of canopy under its trees, with a soft shadow on its south-east edge.
    if (L.symbols && this.symbols && style.symbols && !stale) yield* this.drawCanopy(ctx, vec.coast, minLine, env);

    // Hand-drawn relief and woods sit on top of rivers and coast (nearer peaks hide
    // what is behind them), under borders and labels.
    if (L.symbols && this.symbols && !stale && !sparse) yield* this.drawSymbols(ctx, view, pxPerUnit, env?.keep?.sym ?? this.symbolKeepOut, env);

    if (L.symbols && this.roads && style.symbols && !stale && !sparse && pxPerUnit >= LOD_PX[0]) yield* this.drawLandmarks(ctx, view, pxPerUnit, env?.keep?.landmark ?? this.landmarkKeepOut, env);

    if (L.roads && this.roads && !stale) yield* this.drawRoads(ctx, pxPerUnit, env);

    if (L.fiefs && !stale) {
      // The fiefs of a realm: a thin dashed line, under the realm's own border.
      ctx.save();
      try {
        ctx.strokeStyle = style.political.fief.color;
        ctx.lineWidth = Math.max(style.political.fief.width, minLine);
        ctx.setLineDash(style.political.fief.dash);
        ctx.stroke(this.fiefGeom.lines);
        ctx.setLineDash([]);
      } finally {
        ctx.restore();
      }
      settle();
    yield;
    }

    if (L.borders && !stale) {
      ctx.save();
      try {
        ctx.clip(vec.coast, 'evenodd');
        ctx.strokeStyle = style.political.border.color;
        ctx.lineWidth = Math.max(style.political.border.width, minLine);
        ctx.setLineDash(style.political.border.dash);
        for (const sh of this.kingdoms) {
          ctx.stroke(sh.path);
          settle();
    yield;
        }
        ctx.setLineDash([]);
      } finally {
        ctx.restore();
      }
    }

    if (L.notes && !stale) drawGrid(ctx, world.notes, style, pxPerUnit, view, W, H);

    if (this.decor && (L.decorations || L.title)) {
      drawDecorations(ctx, world, style, this.decor, {
        compass: L.decorations,
        scale: L.decorations,
        frame: L.decorations,
        title: L.title,
      });
    }

  }

  /**
   * Roads: dashed major roads, dotted minor ones (only once zoomed in a bit),
   * and plank bridges where they cross rivers. Widths and dashes are set in
   * screen pixels, growing gently with the zoom.
   */
  private *drawRoads(ctx: CanvasRenderingContext2D, pxPerUnit: number, env?: FrameEnv): Steps {
    const r = this.roads!;
    const rs = this.style.roads;
    const grow = Math.sqrt(Math.max(1, pxPerUnit / 3));
    const px = 1 / pxPerUnit;
    const major = 1.6 * grow * px;
    ctx.save();
    try {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const showMinor = pxPerUnit >= 2.6;
      if (showMinor) {
        const w = major * 0.75;
        ctx.strokeStyle = rs.minor;
        ctx.lineWidth = w;
        ctx.setLineDash([0.001, w * 2.6]);
        ctx.stroke(r.minor);
        env?.flush?.(true);
      yield;
      }
      ctx.strokeStyle = rs.color;
      ctx.lineWidth = major;
      ctx.setLineDash([major * rs.dash[0], major * rs.dash[1]]);
      ctx.stroke(r.major);
      ctx.setLineDash([]);
      env?.flush?.(true);
      yield;
      // Ferries: a dotted crossing over the strait with a little boat half way.
      if (r.data.ferries.length) {
        const w = major * 0.85;
        ctx.strokeStyle = rs.color;
        ctx.lineWidth = w;
        ctx.setLineDash([0.001, w * 2.4]);
        ctx.beginPath();
        for (const f of r.data.ferries) {
          ctx.moveTo(f.x0, f.y0);
          ctx.lineTo(f.x1, f.y1);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        env?.flush?.(true);
      yield;
        const sea = this.style.symbols?.sea;
        const ink = this.style.symbols?.town.ink ?? rs.color;
        const k = Math.max(0.9, 7 * grow * px);
        for (const f of r.data.ferries) {
          ctx.save();
          ctx.translate((f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2);
          const boat = new Path2D();
          boat.moveTo(-k * 0.6, -k * 0.12);
          boat.lineTo(k * 0.6, -k * 0.12);
          boat.quadraticCurveTo(k * 0.45, k * 0.22, 0, k * 0.22);
          boat.quadraticCurveTo(-k * 0.45, k * 0.22, -k * 0.6, -k * 0.12);
          ctx.fillStyle = sea?.hull ?? rs.bridge;
          ctx.fill(boat);
          ctx.strokeStyle = ink;
          ctx.lineWidth = Math.max(px, k * 0.07);
          ctx.stroke(boat);
          ctx.beginPath();
          ctx.moveTo(0, -k * 0.12);
          ctx.lineTo(0, -k * 0.75);
          ctx.stroke();
          ctx.fillStyle = sea?.sail ?? rs.bridge;
          ctx.beginPath();
          ctx.moveTo(k * 0.04, -k * 0.72);
          ctx.lineTo(k * 0.42, -k * 0.2);
          ctx.lineTo(k * 0.04, -k * 0.2);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }
      // Bridges across the road's line: stone arches over big rivers, planks and rails over small ones.
      if (pxPerUnit >= 2.2 && this.layers.rivers) {
        const len = Math.max(1.6, 12 * grow * px);
        const wid = Math.max(0.8, 5 * grow * px);
        const ink = this.style.symbols?.town.ink ?? rs.color;
        const stoneFill = this.style.symbols?.town.wall ?? rs.bridge;
        let nb = 0;
        for (const b of r.data.bridges) {
          if (!b.major && !showMinor) continue;
          if ((++nb & 31) === 0) {
            env?.flush?.(false);
            yield;
          }
          ctx.save();
          ctx.translate(b.x, b.y);
          ctx.rotate(b.angle);
          if (b.stone) {
            const L = len * 1.35;
            const Wd = wid * 1.1;
            ctx.fillStyle = stoneFill;
            ctx.fillRect(-L / 2, -Wd / 2, L, Wd);
            ctx.strokeStyle = ink;
            ctx.lineWidth = Math.max(px * 1.2, Wd * 0.16);
            ctx.strokeRect(-L / 2, -Wd / 2, L, Wd);
            // Arches seen on the downstream face.
            ctx.lineWidth = Math.max(px, Wd * 0.12);
            ctx.beginPath();
            const n = 3;
            for (let i = 0; i < n; i++) {
              const cx = -L / 2 + (L * (i + 0.5)) / n;
              ctx.moveTo(cx - L / (n * 2.6), Wd / 2);
              ctx.arc(cx, Wd / 2, L / (n * 2.6), Math.PI, 0);
            }
            ctx.stroke();
          } else {
            ctx.fillStyle = rs.bridge;
            ctx.fillRect(-len / 2, -wid / 2, len, wid);
            ctx.strokeStyle = rs.color;
            ctx.lineWidth = Math.max(px * 1.2, wid * 0.22);
            ctx.beginPath();
            ctx.moveTo(-len / 2, -wid / 2);
            ctx.lineTo(len / 2, -wid / 2);
            ctx.moveTo(-len / 2, wid / 2);
            ctx.lineTo(len / 2, wid / 2);
            ctx.stroke();
            // Planks.
            ctx.lineWidth = Math.max(px * 0.6, wid * 0.08);
            ctx.beginPath();
            for (let x = -len / 2 + len / 6; x < len / 2; x += len / 6) {
              ctx.moveTo(x, -wid / 2);
              ctx.lineTo(x, wid / 2);
            }
            ctx.stroke();
          }
          ctx.restore();
        }
      }
    } finally {
      ctx.restore();
    }
  }

  private *drawCanopy(ctx: CanvasRenderingContext2D, coast: Path2D, minLine: number, env?: FrameEnv): Steps {
    const sym = this.symbols!;
    if (this.forestPath?.of !== sym) {
      const path = new Path2D();
      for (const f of sym.forest) {
        path.moveTo(f[0], f[1]);
        for (let i = 2; i < f.length; i += 2) path.lineTo(f[i], f[i + 1]);
        path.closePath();
      }
      this.forestPath = { of: sym, path };
    }
    const { path } = this.forestPath;
    const c = this.style.symbols!.canopy;
    // Three passes over every wood: the shadow, the canopy, its outline.
    yield* this.banded(ctx, env, 3, () => {
      ctx.save();
      try {
        ctx.clip(coast, 'evenodd');
        ctx.save();
        ctx.translate(0.3, 0.4);
        ctx.fillStyle = c.shade;
        ctx.fill(path, 'evenodd');
        ctx.restore();
        ctx.fillStyle = c.fill;
        ctx.globalAlpha = 0.9;
        ctx.fill(path, 'evenodd');
        ctx.globalAlpha = 1;
        ctx.strokeStyle = c.shade;
        ctx.lineWidth = Math.max(0.12, minLine);
        ctx.stroke(path);
      } finally {
        ctx.restore();
      }
    });
  }

  /**
   * Run `draw` once, or (when drawing in slices) once for each of `n` bands of
   * the canvas, with the drawing clipped to the band. A pixel lies in one band
   * only and gets the same operations in the same order, so the result is the
   * same; the point is that one big shape no longer takes one long step.
   */
  private *banded(ctx: CanvasRenderingContext2D, env: FrameEnv | undefined, n: number, draw: () => void): Steps {
    if (!env?.flush) {
      draw();
      return;
    }
    const { width: W, height: H } = ctx.canvas;
    const m = ctx.getTransform();
    for (let i = 0; i < n; i++) {
      ctx.save();
      try {
        // The clip is set in device pixels, on whole pixels: no soft edge between bands.
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.beginPath();
        const y0 = Math.round((H * i) / n);
        ctx.rect(0, y0, W, Math.round((H * (i + 1)) / n) - y0);
        ctx.clip();
        ctx.setTransform(m);
        draw();
      } finally {
        ctx.restore();
      }
      env.flush(true);
      yield;
    }
  }

  private decorMemo: { edits: unknown; marks: unknown; sea: unknown; landmarks: PlacedDecor<Landmark>[]; seaList: PlacedDecor<SeaDecor>[] } | null = null;

  /** Generated windmills, churches, towers and ruins with the user's moves and deletions applied, back to front. */
  private placedLandmarks(): PlacedDecor<Landmark>[] {
    this.refreshDecor();
    return this.decorMemo!.landmarks;
  }

  /** Generated ships and sea serpents with the user's moves and deletions applied. */
  private placedSea(): PlacedDecor<SeaDecor>[] {
    this.refreshDecor();
    return this.decorMemo!.seaList;
  }

  private refreshDecor(): void {
    const edits = this.world?.notes?.decor;
    const marks = this.roads?.data.landmarks;
    const sea = this.features?.decor;
    const m = this.decorMemo;
    if (m && m.edits === edits && m.marks === marks && m.sea === sea) return;
    this.decorMemo = {
      edits,
      marks,
      sea,
      landmarks: applyDecor([...(marks ?? [])], edits, ['windmill', 'church', 'tower', 'ruin']).sort((p, q) => p.y - q.y),
      seaList: applyDecor([...(sea ?? [])], edits, ['ship', 'serpent']),
    };
  }

  /** The screen box of a landmark, or a ship or serpent, in cells. */
  decorBox(d: PlacedDecor<Landmark> | PlacedDecor<SeaDecor>): { x0: number; y0: number; x1: number; y1: number } {
    const g = GLYPHS[GLYPH_IDS[d.kind][d.variant % GLYPH_IDS[d.kind].length]];
    const k = d.kind === 'ship' || d.kind === 'serpent' ? (d as PlacedDecor<SeaDecor>).size / g.w : LANDMARK_SCALE;
    const x0 = d.x - g.ax * k;
    const y0 = d.y - g.ay * k;
    return { x0, y0, x1: x0 + g.w * k, y1: y0 + g.h * k };
  }

  /** Can decorations be seen (and so picked) at this zoom, with these layers on? */
  private decorVisible(sea: boolean): boolean {
    if (!this.style.symbols || this.quickFrame) return false;
    const px = this.camera.zoom * (this.canvas.width / this.cssW);
    return sea ? this.layers.seaDecor && !!this.features : this.layers.symbols && !!this.roads && px >= LOD_PX[0];
  }

  /** Would a decoration of this kind and look, standing at (x, y), be left out of the picture (under a name, a town, the title…)? */
  decorHiddenAt(kind: DecorKind, look: DecorLook, x: number, y: number): boolean {
    const sea = kind === 'ship' || kind === 'serpent';
    if (sea ? !this.decorVisible(true) : !this.decorVisible(false)) return false;
    const b = this.decorBox({ kind, x, y, variant: look.variant, size: look.size ?? 6, flip: look.flip ?? false, ox: x, oy: y } as unknown as PlacedDecor<SeaDecor>);
    return sea ? this.seaDecorHidden(b) : this.landmarkKeepOut.some((k) => k.x0 < b.x1 && k.x1 > b.x0 && k.y0 < b.y1 && k.y1 > b.y0);
  }

  /** Would a ship or serpent in this box be left out of the picture (title, compass, scale bar)? */
  private seaDecorHidden(b: { x0: number; y0: number; x1: number; y1: number }): boolean {
    const d = this.decor;
    if (!d) return false;
    const w = b.x1 - b.x0;
    const h = b.y1 - b.y0;
    const hit = (x: number, y: number, bw: number, bh: number) => x < b.x0 + w && x + bw > b.x0 && y < b.y0 + h && y + bh > b.y0;
    return (
      (this.layers.title && hit(d.title.x, d.title.y, d.title.w, d.title.h)) ||
      (this.layers.decorations && hit(d.compass.x - d.compass.r * 1.3, d.compass.y - d.compass.r * 1.3, d.compass.r * 2.6, d.compass.r * 2.6)) ||
      (this.layers.decorations && hit(d.scale.x, d.scale.y, d.scale.len, d.scale.h))
    );
  }

  /** The decoration under a map point (cells), if one is drawn there; the nearest in front wins. */
  decorAt(wx: number, wy: number): DecorHit | null {
    let hit: DecorHit | null = null;
    let best = Infinity;
    const test = (list: (PlacedDecor<Landmark> | PlacedDecor<SeaDecor>)[], sea: boolean) => {
      for (const d of list) {
        const b = this.decorBox(d);
        // Not drawn (it would cover a name or a town, the title or the compass), so not pickable.
        if (sea ? this.seaDecorHidden(b) : this.landmarkKeepOut.some((k) => k.x0 < b.x1 && k.x1 > b.x0 && k.y0 < b.y1 && k.y1 > b.y0)) continue;
        if (wx < b.x0 || wx > b.x1 || wy < b.y0 || wy > b.y1) continue;
        const dist = Math.hypot(wx - d.x, wy - (b.y0 + b.y1) / 2);
        if (dist < best) {
          best = dist;
          hit = { kind: d.kind as DecorKind, ox: d.ox, oy: d.oy, x: d.x, y: d.y, box: b, look: lookOf(d) };
        }
      }
    };
    if (this.decorVisible(false)) test(this.placedLandmarks(), false);
    if (this.decorVisible(true)) test(this.placedSea(), true);
    return hit;
  }

  /** Is the decoration at its generated spot still made by the generator (so \"put back\" has somewhere to go)? */
  hasGeneratedDecor(kind: DecorKind, ox: number, oy: number): boolean {
    this.refreshDecor();
    const list: { kind: string; x: number; y: number }[] = [...(this.roads?.data.landmarks ?? []), ...(this.features?.decor ?? [])];
    return list.some((d) => d.kind === kind && Math.abs(d.x - ox) < 0.5 && Math.abs(d.y - oy) < 0.5);
  }

  /** A decoration by kind and generated spot, wherever it stands now (null if it is gone). */
  findDecor(kind: DecorKind, ox: number, oy: number): DecorHit | null {
    for (const d of [...this.placedLandmarks(), ...this.placedSea()] as (PlacedDecor<Landmark> | PlacedDecor<SeaDecor>)[])
      if (d.kind === kind && Math.abs(d.ox - ox) < 0.5 && Math.abs(d.oy - oy) < 0.5) return { kind, ox: d.ox, oy: d.oy, x: d.x, y: d.y, box: this.decorBox(d), look: lookOf(d) };
    return null;
  }

  /** Windmills, churches, towers and ruins (once zoomed in a little), kept off every name. */
  private *drawLandmarks(ctx: CanvasRenderingContext2D, view: CellRect, pxPerUnit: number, keep: CellRect[], env?: FrameEnv): Steps {
    const sym = this.style.symbols!;
    const S = LANDMARK_SCALE;
    ctx.save();
    try {
      ctx.imageSmoothingQuality = 'low';
      const a = getAtlas(this.style.id, sym, TIERS[tierIndex(pxPerUnit * S)], 'town');
      const list = this.placedLandmarks();
      let n = 0;
      for (const m of list) {
        if ((++n & 31) === 0) {
          env?.flush?.(false);
          yield;
        }
        const ids = GLYPH_IDS[m.kind];
        const g = GLYPHS[ids[m.variant % ids.length]];
        const x0 = m.x - g.ax * S;
        const y0 = m.y - g.ay * S;
        const w = g.w * S;
        const h = g.h * S;
        if (x0 > view.x1 || x0 + w < view.x0 || y0 > view.y1 || y0 + h < view.y0) continue;
        if (keep.some((k) => k.x0 < x0 + w && k.x1 > x0 && k.y0 < y0 + h && k.y1 > y0)) continue;
        a.ensure(g.id);
        const r = g.id * 4;
        ctx.drawImage(a.canvas, a.rects[r], a.rects[r + 1], a.rects[r + 2], a.rects[r + 3], x0, y0, w, h);
      }
    } finally {
      ctx.restore();
    }
    env?.flush?.(true);
    yield;
  }

  /** Ships and sea serpents, from the big sprite atlas, kept off the title and compass. */
  private *drawSeaDecor(ctx: CanvasRenderingContext2D, view: CellRect, pxPerUnit: number, env?: FrameEnv): Steps {
    const style = this.style.symbols!;
    const d = this.decor;
    ctx.save();
    try {
      ctx.imageSmoothingQuality = 'low';
      let n = 0;
      for (const s of this.placedSea()) {
        if ((++n & 31) === 0) {
          env?.flush?.(false);
          yield;
        }
        const g = GLYPHS[GLYPH_IDS[s.kind][s.variant % GLYPH_IDS[s.kind].length]];
        const k = s.size / g.w;
        const x0 = s.x - g.ax * k;
        const y0 = s.y - g.ay * k;
        const w = g.w * k;
        const h = g.h * k;
        if (x0 > view.x1 || x0 + w < view.x0 || y0 > view.y1 || y0 + h < view.y0) continue;
        if (d) {
          const hit = (x: number, y: number, bw: number, bh: number) => x < x0 + w && x + bw > x0 && y < y0 + h && y + bh > y0;
          if (this.layers.title && hit(d.title.x, d.title.y, d.title.w, d.title.h)) continue;
          if (this.layers.decorations && hit(d.compass.x - d.compass.r * 1.3, d.compass.y - d.compass.r * 1.3, d.compass.r * 2.6, d.compass.r * 2.6)) continue;
          if (this.layers.decorations && hit(d.scale.x, d.scale.y, d.scale.len, d.scale.h)) continue;
        }
        const a = getAtlas(this.style.id, style, TIERS[tierIndex(pxPerUnit * k)], 'big');
        const r = g.id * 4;
        if (s.flip) {
          ctx.save();
          ctx.translate(s.x, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(a.canvas, a.rects[r], a.rects[r + 1], a.rects[r + 2], a.rects[r + 3], -g.ax * k, y0, w, h);
          ctx.restore();
        } else ctx.drawImage(a.canvas, a.rects[r], a.rects[r + 1], a.rects[r + 2], a.rects[r + 3], x0, y0, w, h);
      }
    } finally {
      ctx.restore();
    }
    env?.flush?.(true);
    yield;
  }

  /**
   * Stamp glyph sprites, back to front. The level of detail and the atlas
   * resolution follow the zoom; glyphs that would cover a settlement or its
   * label (`symbolKeepOut`, in cells) are skipped.
   */
  private *drawSymbols(ctx: CanvasRenderingContext2D, view: CellRect, pxPerUnit: number, keep: CellRect[], env?: FrameEnv): Steps {
    const sym = this.symbols!;
    const volcanic = !!this.world?.params.tuning?.volcanic;
    const style = volcanic ? (this.volcanicSyms.get(this.style.id) ?? this.volcanicSyms.set(this.style.id, volcanicSymbols(this.style.symbols!)).get(this.style.id)!) : this.style.symbols!;
    // A separate atlas for dark rock, or the sprites drawn for the ordinary look would keep showing.
    const atlasId = volcanic ? `${this.style.id}+volcanic` : this.style.id;
    const list = sym.lod(lodFor(pxPerUnit));
    // Each sprite comes from the atlas whose resolution is just above what it needs
    // on screen, so it is never shrunk by more than ~2× and plain bilinear sampling
    // stays crisp (much cheaper than high-quality smoothing).
    const atlases: (Atlas | undefined)[] = [];
    const atlasFor = (big: boolean, need: number): Atlas => {
      const ti = tierIndex(need);
      const k = ti * 2 + (big ? 1 : 0);
      return (atlases[k] ??= getAtlas(atlasId, style, TIERS[ti], big ? 'big' : 'small'));
    };
    ctx.save();
    try {
      ctx.imageSmoothingQuality = 'low';
      // Base y range that can reach the view (glyphs rise above their base).
      const yMin = view.y0 - 0.5;
      const yMax = view.y1 + MAX_RISE * list.maxScale;
      let lo = 0;
      let hi = list.n;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (list.y[mid] < yMin) lo = mid + 1;
        else hi = mid;
      }
      let drawn = 0;
      // Does a glyph's drawn body (not its padded box: a mountain's sides slope
      // away, so only its middle counts) cover a settlement or a label?
      const covers = (d: GlyphDef, x0: number, y0: number, w: number, h: number, base: number) => {
        const m = d.big ? 0.22 : 0.13;
        const cx0 = x0 + w * m;
        const cx1 = x0 + w * (1 - m);
        const cy0 = y0 + h * (d.big ? 0.3 : 0.12);
        for (const k of keep) if (k.x0 < cx1 && k.x1 > cx0 && k.y0 < base && k.y1 > cy0) return true;
        return false;
      };
      for (let i = lo; i < list.n; i++) {
        if ((i & 127) === 127) {
          env?.flush?.(false);
          yield;
        }
        const y = list.y[i];
        if (y > yMax) break;
        const d = GLYPHS[list.g[i]];
        let s = list.s[i];
        let x0 = list.x[i] - d.ax * s;
        let y0 = y - d.ay * s;
        let w = d.w * s;
        let h = d.h * s;
        if (x0 > view.x1 || x0 + w < view.x0 || y0 > view.y1) continue;
        if (keep.length && covers(d, x0, y0, w, h, y)) {
          // A big mountain next to a town shrinks to a small peak rather than
          // leaving a hole in the range; anything else is left out.
          if (!d.big) continue;
          s *= 0.45;
          x0 = list.x[i] - d.ax * s;
          y0 = y - d.ay * s;
          w = d.w * s;
          h = d.h * s;
          if (covers(d, x0, y0, w, h, y)) continue;
        }
        const a = atlasFor(d.big, pxPerUnit * s);
        const r = d.id * 4;
        ctx.drawImage(a.canvas, a.rects[r], a.rects[r + 1], a.rects[r + 2], a.rects[r + 3], x0, y0, w, h);
        drawn++;
      }
      this.lastSymbolCount = drawn;
    } finally {
      ctx.restore();
    }
    env?.flush?.(true);
    yield;
  }

  /**
   * Lay the labels out without drawing them (on a scratch canvas), so the
   * symbols drawn underneath can keep clear of every settlement and its name.
   */
  private computeKeepOut(view: ScreenView): void {
    const k = this.layOutKeepOut(view);
    this.symbolKeepOut = k.sym;
    if (k.landmark) this.landmarkKeepOut = k.landmark;
  }

  /**
   * Where the names and towns of `view` fall, as clearings in cells. Touches no
   * state a hit test or a drop check reads: the overlay fields are put back, so
   * a frame drawn in slices can lay this out first and publish it with the rest.
   * `landmark` is null when there was nothing to lay out.
   */
  private layOutKeepOut(view: ScreenView): { sym: CellRect[]; landmark: CellRect[] | null } {
    if (!this.world || !(this.layers.settlements || this.layers.labels)) return { sym: [], landmark: null };
    const scratch = (this.scratch ??= document.createElement('canvas'));
    scratch.width = scratch.height = 1;
    const saved = { notes: this.overlayNotes, names: this.overlayNameBoxes, features: this.overlayFeatures, fiefs: this.placedFiefs };
    let placed: PlacedSettlement[];
    let nameBoxes: Box[];
    try {
      placed = this.drawOverlay(scratch.getContext('2d')!, view);
      nameBoxes = this.overlayNameBoxes;
    } finally {
      this.overlayNotes = saved.notes;
      this.overlayNameBoxes = saved.names;
      this.overlayFeatures = saved.features;
      this.placedFiefs = saved.fiefs;
    }
    const sym: CellRect[] = [];
    const pad = 3 * view.ui; // px around each box
    const toCells = (x0: number, y0: number, x1: number, y1: number) => ({
      x0: (x0 - pad - view.ox) / view.scale,
      y0: (y0 - pad - view.oy) / view.scale,
      x1: (x1 + pad - view.ox) / view.scale,
      y1: (y1 + pad - view.oy) / view.scale,
    });
    for (const p of placed) {
      // Woods and mountains keep a clearing a little wider than the picture itself.
      const r = p.r * 1.25;
      sym.push(toCells(p.sx - r, p.sy - r, p.sx + r, p.sy + r));
      if (p.label) sym.push(toCells(p.label.x0, p.label.y0, p.label.x1, p.label.y1));
    }
    return { sym, landmark: [...sym, ...nameBoxes.map((b) => toCells(b.x0, b.y0, b.x1, b.y1))] };
  }

  /**
   * Render the whole map to a new canvas about `targetWidth` px wide, using
   * the current style and layer visibility. The terrain is painted in bands
   * straight into the output (no second full-size canvas), vectors are drawn
   * at the output resolution so lines and text stay sharp, and the event loop
   * is released between bands so the page keeps responding.
   */
  async renderExport(
    targetWidth: number,
    opts: { villages: boolean; onProgress?: (fraction: number) => void; maxPixels?: number },
  ): Promise<HTMLCanvasElement> {
    const w = this.world;
    if (!w || !this.vectors) throw new Error('No map to export');
    const { width: W, height: H } = w.params;
    let scale = targetWidth / W;
    const maxPixels = Math.min(MAX_EXPORT_PIXELS, opts.maxPixels ?? Infinity);
    if (W * H * scale * scale > maxPixels) scale = Math.sqrt(maxPixels / (W * H));
    const PW = Math.round(W * scale);
    const PH = Math.round(H * scale);
    const canvas = document.createElement('canvas');
    canvas.width = PW;
    canvas.height = PH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('The browser could not create an image this large');

    const fields = prepareTerrain(w, this.style, this.terrainMode ?? 'biome');
    const bandRows = Math.max(4, Math.floor(3_000_000 / (PW * scale)));
    for (let y = 0; y < H; y += bandRows) {
      paintTerrain(canvas, w, this.style, fields, scale, { x0: 0, y0: y, x1: W - 1, y1: Math.min(H - 1, y + bandRows - 1) });
      opts.onProgress?.(Math.min(0.9, (y / H) * 0.9));
      await new Promise((r) => setTimeout(r, 0));
    }

    const wasPreviewing = this.previewing;
    this.previewing = false;
    try {
      // Label sizes are designed in screen pixels; scale them as if the map were
      // shown at a typical "fit to window" zoom, so exports look like the screen.
      const nominalFit = Math.min(1100 / (W + 8), 700 / (H + 8)) * 0.96;
      const screen: ScreenView = {
        scale,
        ox: 0.5 * scale,
        oy: 0.5 * scale,
        width: PW,
        height: PH,
        ui: scale / nominalFit,
        zoomRatio: opts.villages ? 2 : 1,
        bounds: this.mapBounds(scale, 0.5 * scale, 0.5 * scale),
      };
      if (this.layers.symbols) this.computeKeepOut(screen);
      ctx.setTransform(scale, 0, 0, scale, 0.5 * scale, 0.5 * scale);
      this.drawMap(ctx, scale, { x0: -1, y0: -1, x1: W + 1, y1: H + 1 }, null);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.drawOverlay(ctx, screen);
    } finally {
      this.previewing = wasPreviewing;
    }
    opts.onProgress?.(1);
    return canvas;
  }

  /** Map rectangle in pixels, inset a little so labels never touch the frame. */
  private mapBounds(scale: number, ox: number, oy: number): { x0: number; y0: number; x1: number; y1: number } {
    const { width: W, height: H } = this.world!.params;
    const inset = 2.5 * scale;
    return { x0: -0.5 * scale + ox + inset, y0: -0.5 * scale + oy + inset, x1: (W - 0.5) * scale + ox - inset, y1: (H - 0.5) * scale + oy - inset };
  }

  /** Screen-space overlay: kingdom names, settlement icons and labels. */
  drawOverlay(ctx: CanvasRenderingContext2D, view: ScreenView): PlacedSettlement[] {
    const r = drain(this.overlaySteps(ctx, view));
    this.publishOverlay(r);
    return r.placed;
  }

  /** What an overlay pass found, where hit tests will look for it. Fields left out are left as they were. */
  private publishOverlay(r: OverlayResult): void {
    if (r.notes) this.overlayNotes = r.notes;
    if (r.names) this.overlayNameBoxes = r.names;
    if (r.features) this.overlayFeatures = r.features;
    if (r.fiefs) this.placedFiefs = r.fiefs;
  }

  /**
   * The overlay as steps. It lays everything out into its result and touches no
   * renderer state, so a frame spread over many tasks publishes it all at once.
   */
  private *overlaySteps(ctx: CanvasRenderingContext2D, view: ScreenView, env?: FrameEnv): Steps<OverlayResult> {
    const world = this.world!;
    const L = this.layers;
    const avoid = [];
    // Keep labels off the title, compass and scale bar.
    if (this.decor) {
      const toScreen = (x: number, y: number, w: number, h: number) => ({
        x0: x * view.scale + view.ox,
        y0: y * view.scale + view.oy,
        x1: (x + w) * view.scale + view.ox,
        y1: (y + h) * view.scale + view.oy,
      });
      const d = this.decor;
      if (L.title) avoid.push(toScreen(d.title.x, d.title.y, d.title.w, d.title.h));
      if (L.decorations) {
        avoid.push(toScreen(d.compass.x - d.compass.r * 1.2, d.compass.y - d.compass.r * 1.3, d.compass.r * 2.4, d.compass.r * 2.5));
        avoid.push(toScreen(d.scale.x - d.scale.h * 0.35, d.scale.y, d.scale.len + d.scale.h * 0.7, d.scale.h));
      }
    }
    // The legend is drawn last, over everything; names keep clear of it.
    const legend = L.notes && this.decor ? legendLayout(world, this.decor, !!this.roads) : null;
    if (legend) avoid.push({ x0: legend.rect.x * view.scale + view.ox, y0: legend.rect.y * view.scale + view.oy, x1: (legend.rect.x + legend.rect.w) * view.scale + view.ox, y1: (legend.rect.y + legend.rect.h) * view.scale + view.oy });
    const drawLegendOnTop = () => {
      if (!legend) return;
      ctx.save();
      ctx.setTransform(view.scale, 0, 0, view.scale, view.ox, view.oy);
      drawLegend(ctx, this.style, legend, view.scale);
      ctx.restore();
    };
    const res: OverlayResult = { placed: [], notes: [] };
    if (this.previewing) {
      drawLegendOnTop();
      return res;
    }
    // The worldbuilder's own names and pins come first; everything else makes way for them.
    if (L.notes && world.notes) {
      const hl = this.highlightNote;
      const texts = drawAreaTexts(ctx, world.notes, this.style, view, hl?.kind === 'text' ? hl.id : -1);
      for (const t of texts) avoid.push(...t.boxes);
      const pins = drawPins(ctx, world.notes, this.style, view, avoid, hl?.kind === 'pin' ? hl.id : -1);
      for (const p of pins) avoid.push(...p.boxes);
      res.notes = [...texts, ...pins];
    }
    env?.flush?.(true);
    yield;
    const pictures = L.settlements ? pictureBoxes(world, view) : [];
    // Realm names keep clear of the pictures and of the title, compass and scale bar too.
    const realmBoxes = L.labels && L.political ? drawKingdomLabels(ctx, world, this.kingdoms, this.style, view, [...pictures, ...avoid], { arms: L.arms }) : [];
    avoid.push(...realmBoxes);
    const names: Box[] = [...realmBoxes];
    res.names = names;
    res.features = [];
    if (!L.settlements && !L.labels && !L.places) {
      drawLegendOnTop();
      return res;
    }
    env?.flush?.(true);
    yield;
    const pace = () => env?.flush?.(false);
    const placed =
      L.settlements || L.labels
        ? yield* drawSettlementsSteps(
            ctx,
            world,
            this.style,
            view,
            {
              icons: L.settlements,
              labels: L.labels,
              avoid,
              highlight: this.highlight,
            },
            pace,
          )
        : [];
    res.placed = placed;
    env?.flush?.(true);
    yield;
    // Region names go last and keep clear of every town, its picture and its name.
    if (L.places && this.features) {
      const taken = [...avoid];
      for (const p of placed) {
        taken.push({ x0: p.sx - p.r, y0: p.sy - p.r, x1: p.sx + p.r, y1: p.sy + p.r });
        if (p.label) taken.push(p.label);
      }
      res.features = yield* drawFeatureLabelsSteps(ctx, world, this.features, this.style, view, taken, pace);
      for (const f of res.features) names.push(...f.boxes);
    }
    env?.flush?.(true);
    yield;
    // Fief names are the quietest names: they take what room is left.
    res.fiefs = [];
    if (L.fiefs && L.political && this.fiefGeom.shapes.length) {
      const taken = [...avoid, ...names];
      for (const p of placed) {
        taken.push({ x0: p.sx - p.r, y0: p.sy - p.r, x1: p.sx + p.r, y1: p.sy + p.r });
        if (p.label) taken.push(p.label);
      }
      res.fiefs = drawFiefLabels(ctx, world, this.fiefGeom.shapes, this.style, view, taken);
    }
    drawLegendOnTop();
    return res;
  }
}

/** What one overlay pass placed. A field that is absent was not worked out (the pass ended early). */
interface OverlayResult {
  placed: PlacedSettlement[];
  notes?: PlacedNote[];
  names?: Box[];
  features?: PlacedFeature[];
  fiefs?: PlacedFief[];
}

/** Everything about the settlements that the road network depends on. */
function settlementKey(w: World): string {
  return w.political.settlements.map((s) => `${s.id}:${s.x},${s.y}:${s.kind[0]}`).join('|') + `#${w.params.width}x${w.params.height}`;
}
