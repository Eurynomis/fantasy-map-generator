import { LAKE, LAND, OCEAN } from '../gen/hydrology';
import type { World } from '../gen/world';
import { hexToRgb, rgbToCss } from './color';
import { drawDecorations, layoutDecorations, type DecorLayout } from './decorations';
import { drawKingdomLabels, drawSettlements, type PlacedSettlement, type ScreenView } from './labels';
import { buildKingdomShapes, type KingdomShape } from './political';
import type { LandColoring, MapStyle } from './style';
import { buildSymbols, TREE_KINDS, type Symbols } from './symbols';
import { paintTerrain, prepareTerrain, terrainScaleFor, type TerrainFields } from './terrain';
import { buildCoast, buildVectors, type VectorLayers } from './vectors';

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
  coastline: boolean;
  political: boolean;
  borders: boolean;
  settlements: boolean;
  labels: boolean;
  decorations: boolean;
  title: boolean;
}

export const DEFAULT_LAYERS: LayerVisibility = {
  biomes: true,
  symbols: true,
  rivers: true,
  coastline: true,
  political: true,
  borders: true,
  settlements: true,
  labels: true,
  decorations: true,
  title: true,
};

/** Keeps exports inside what browsers can allocate (and well under desktop limits). */
export const MAX_EXPORT_PIXELS = 64_000_000;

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
  private symbolKey = '';
  decor: DecorLayout | null = null;
  /** True while a terrain stroke is in progress: derived layers are stale and hidden. */
  previewing = false;
  private terrain: HTMLCanvasElement | null = null;
  private terrainScale = 2;
  private fields: TerrainFields | null = null;
  private terrainMode: LandColoring | null = null;
  private vectors: VectorLayers | null = null;
  private kingdoms: KingdomShape[] = [];
  private symbols: Symbols | null = null;
  private frame = 0;
  private cssW = 1;
  private cssH = 1;

  constructor(readonly canvas: HTMLCanvasElement, style: MapStyle) {
    this.ctx = canvas.getContext('2d')!;
    this.style = style;
  }

  setWorld(world: World): void {
    this.world = world;
    this.rebuild();
  }

  setStyle(style: MapStyle): void {
    this.style = style;
    this.rebuild();
  }

  /** Rebuild all cached layers (after generation, a terrain edit or a style change). */
  rebuild(): void {
    if (!this.world) return;
    this.previewing = false;
    this.rebuildTerrain();
    this.vectors = buildVectors(this.world, this.style);
    this.symbolKey = '';
    this.rebuildPolitical();
    this.relayout();
  }

  /** Borders / names / settlements changed (symbols keep clear of towns, so they follow). */
  rebuildPolitical(): void {
    if (!this.world) return;
    // Symbols keep clear of towns, so they only need rebuilding when a town moves, appears or goes.
    const key = this.world.political.settlements.map((t) => `${t.x},${t.y},${t.kind}`).join(';');
    if (key !== this.symbolKey || (this.symbols === null) !== (this.style.symbols === null)) {
      this.symbolKey = key;
      this.symbols = this.style.symbols ? buildSymbols(this.world) : null;
    }
    this.kingdoms = buildKingdomShapes(this.world);
    this.requestDraw();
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
    this.fields = prepareTerrain(w, this.style, this.terrainMode ?? 'biome');
    paintTerrain(this.terrain, w, this.style, this.fields, this.terrainScale, rect);
    if (opts.heights && this.vectors) this.vectors = { ...this.vectors, coast: buildCoast(w), ripples: [] };
    this.requestDraw();
  }

  /** Call after toggling layers. */
  layersChanged(): void {
    if (this.world && this.terrainMode !== (this.layers.biomes ? 'biome' : 'height')) this.rebuildTerrain();
    this.requestDraw();
  }

  resize(): void {
    const dpr = window.devicePixelRatio || 1;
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
  fitZoom(): number {
    if (!this.world) return 1;
    const { width: W, height: H } = this.world.params;
    return Math.min(this.cssW / (W + 8), this.cssH / (H + 8)) * 0.96;
  }

  fit(): void {
    if (!this.world) return;
    const { width: W, height: H } = this.world.params;
    const zoom = this.fitZoom();
    this.camera = {
      zoom,
      x: (this.cssW - W * zoom) / 2 + 0.5 * zoom,
      y: (this.cssH - H * zoom) / 2 + 0.5 * zoom,
    };
    this.requestDraw();
  }

  screenToWorld(sx: number, sy: number): [number, number] {
    const { x, y, zoom } = this.camera;
    return [(sx - x) / zoom, (sy - y) / zoom];
  }

  requestDraw(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  draw(): void {
    const ctx = this.ctx;
    const dpr = this.canvas.width / this.cssW;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.style.background;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (!this.world || !this.terrain || !this.vectors) return;
    const { x, y, zoom } = this.camera;
    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * x, dpr * y);
    const [vx0, vy0] = this.screenToWorld(0, 0);
    const [vx1, vy1] = this.screenToWorld(this.cssW, this.cssH);
    this.drawMap(ctx, zoom * dpr, { x0: vx0, y0: vy0, x1: vx1, y1: vy1 });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const placed = this.drawOverlay(ctx, {
      scale: zoom * dpr,
      ox: x * dpr,
      oy: y * dpr,
      width: this.canvas.width,
      height: this.canvas.height,
      ui: dpr,
      zoomRatio: zoom / this.fitZoom(),
      bounds: this.mapBounds(zoom * dpr, x * dpr, y * dpr),
    });
    // Store hit-test data in CSS pixels.
    this.placed = placed.map((p) => ({
      ...p,
      sx: p.sx / dpr,
      sy: p.sy / dpr,
      r: p.r / dpr,
      label: p.label && { x0: p.label.x0 / dpr, y0: p.label.y0 / dpr, x1: p.label.x1 / dpr, y1: p.label.y1 / dpr },
    }));
    if (this.toolOverlay) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.toolOverlay(ctx, dpr);
    }
  }

  /**
   * Draw the map in world coordinates onto any context whose transform is
   * already set. `pxPerUnit` is device pixels per cell (keeps hairlines
   * visible); `view` is the visible world rectangle, used to cull symbols.
   */
  drawMap(ctx: CanvasRenderingContext2D, pxPerUnit: number, view: CellRect, terrain?: HTMLCanvasElement | null): void {
    const world = this.world!;
    const { width: W, height: H } = world.params;
    const vec = this.vectors!;
    const style = this.style;
    const L = this.layers;
    const minLine = 1 / pxPerUnit; // one device pixel in world units
    const stale = this.previewing;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // `terrain === null` means the caller already painted the ground (high-res export).
    const ground = terrain === undefined ? this.terrain : terrain;
    if (ground) ctx.drawImage(ground, -0.5, -0.5, W, H);

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (L.coastline && vec.ripples.length) {
      ctx.strokeStyle = style.ripples.color;
      vec.ripples.forEach((p, i) => {
        ctx.globalAlpha = 1 - i * 0.25;
        ctx.lineWidth = Math.max(style.ripples.width, minLine * 0.7);
        ctx.stroke(p);
      });
      ctx.globalAlpha = 1;
    }

    if ((L.political || L.borders) && !stale) {
      ctx.save();
      ctx.clip(vec.coast, 'evenodd'); // land only
      const pol = style.political;
      for (const sh of this.kingdoms) {
        const k = world.political.kingdoms[sh.id];
        if (!k) continue;
        const color = hexToRgb(pol.palette[k.color % pol.palette.length]);
        if (L.political) {
          ctx.fillStyle = rgbToCss(color, pol.fillAlpha);
          ctx.fill(sh.path, 'evenodd');
          // Inner colour band hugging the border.
          ctx.save();
          ctx.clip(sh.path, 'evenodd');
          ctx.strokeStyle = rgbToCss(color, pol.bandAlpha);
          ctx.lineWidth = pol.bandWidth;
          ctx.stroke(sh.path);
          ctx.restore();
        }
      }
      ctx.restore();
    }

    if (L.symbols && this.symbols && !stale) this.drawSymbols(ctx, view, minLine);

    if (L.rivers && !stale) {
      // Rivers are cut to the shoreline in the geometry; clipping to land also
      // guarantees that stroke width and round caps never spill into the sea.
      ctx.save();
      ctx.clip(vec.coast, 'evenodd');
      ctx.strokeStyle = style.river.color;
      for (const s of vec.rivers) {
        ctx.lineWidth = Math.max(s.width, minLine * 0.8);
        ctx.stroke(s.path);
      }
      ctx.restore();
    }

    if (L.coastline) {
      ctx.strokeStyle = style.coast.color;
      ctx.lineWidth = Math.max(style.coast.width, minLine);
      ctx.stroke(vec.coast);
    }

    if (L.borders && !stale) {
      ctx.save();
      ctx.clip(vec.coast, 'evenodd');
      ctx.strokeStyle = style.political.border.color;
      ctx.lineWidth = Math.max(style.political.border.width, minLine);
      ctx.setLineDash(style.political.border.dash);
      for (const sh of this.kingdoms) ctx.stroke(sh.path);
      ctx.setLineDash([]);
      ctx.restore();
    }

    if (this.decor && (L.decorations || L.title)) {
      drawDecorations(ctx, world, style, this.decor, {
        compass: L.decorations,
        scale: L.decorations,
        frame: L.decorations,
        title: L.title,
      });
    }
  }

  private drawSymbols(ctx: CanvasRenderingContext2D, view: CellRect, minLine: number): void {
    const sym = this.symbols!;
    const s = this.style.symbols!;
    const px = 1 / minLine; // device pixels per cell
    // Too small to see detail: fills only, no outlines or shadows.
    const detail = px >= 4;
    if (s.trees) {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (const band of sym.treeBands) {
        if (band.y1 < view.y0 - 3 || band.y0 > view.y1 + 3) continue;
        for (const kind of TREE_KINDS) {
          const L = band.layers[kind];
          if (!L) continue;
          const col = s.tree[kind];
          if (detail) {
            ctx.fillStyle = s.groundShadow;
            ctx.fill(L.shadow);
          }
          if (detail) {
            ctx.fillStyle = col.dark;
            ctx.fill(L.under);
            ctx.fillStyle = col.lit;
            ctx.fill(L.lit);
          } else {
            // Overview: crowns are a couple of pixels wide, so one flat tone does.
            ctx.fillStyle = col.lit;
            ctx.fill(L.under);
          }
          if (detail) {
            ctx.strokeStyle = s.treeInk;
            ctx.lineWidth = Math.max(0.07, minLine * 0.75);
            ctx.stroke(L.ink);
            if (s.hatch && px >= 8) {
              ctx.lineWidth = Math.max(0.045, minLine * 0.55);
              ctx.stroke(L.hatch);
            }
          }
        }
      }
      if (detail) {
        ctx.strokeStyle = s.ink;
        ctx.lineWidth = Math.max(0.14, minLine * 0.6);
        ctx.stroke(sym.marsh);
      }
    }
    if (s.mountains) {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      const lw = Math.max(0.11, minLine * 0.75);
      for (const g of sym.mountains) {
        if (g.x + g.r < view.x0 || g.x - g.r > view.x1 || g.y < view.y0 || g.y - g.h > view.y1) continue;
        for (const part of g.parts) {
          ctx.fillStyle = g.hill ? s.hill.lit : s.peak.lit;
          ctx.fill(part.body);
          ctx.fillStyle = g.hill ? s.hill.shade : s.peak.shade;
          ctx.fill(part.shade);
          if (part.snowLit && part.snowShade) {
            ctx.fillStyle = s.peak.snow;
            ctx.fill(part.snowLit);
            ctx.fillStyle = s.peak.snowShade;
            ctx.fill(part.snowShade);
          }
          if (!detail) continue; // overview: tone only, no pen work
          ctx.strokeStyle = s.ink;
          ctx.lineWidth = lw;
          ctx.stroke(part.ink);
          if (s.hatch) {
            ctx.lineWidth = lw * 0.6;
            ctx.stroke(part.hatch);
          }
        }
      }
    }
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
    opts: { villages: boolean; onProgress?: (fraction: number) => void },
  ): Promise<HTMLCanvasElement> {
    const w = this.world;
    if (!w || !this.vectors) throw new Error('No map to export');
    const { width: W, height: H } = w.params;
    let scale = targetWidth / W;
    const maxPixels = MAX_EXPORT_PIXELS;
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
      ctx.setTransform(scale, 0, 0, scale, 0.5 * scale, 0.5 * scale);
      this.drawMap(ctx, scale, { x0: -1, y0: -1, x1: W + 1, y1: H + 1 }, null);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      // Label sizes are designed in screen pixels; scale them as if the map were
      // shown at a typical "fit to window" zoom, so exports look like the screen.
      const nominalFit = Math.min(1100 / (W + 8), 700 / (H + 8)) * 0.96;
      this.drawOverlay(ctx, {
        scale,
        ox: 0.5 * scale,
        oy: 0.5 * scale,
        width: PW,
        height: PH,
        ui: scale / nominalFit,
        zoomRatio: opts.villages ? 2 : 1,
        bounds: this.mapBounds(scale, 0.5 * scale, 0.5 * scale),
      });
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
    if (this.previewing) return [];
    if (L.labels && L.political) avoid.push(...drawKingdomLabels(ctx, world, this.kingdoms, this.style, view));
    if (!L.settlements && !L.labels) return [];
    return drawSettlements(ctx, world, this.style, view, {
      icons: L.settlements,
      labels: L.labels,
      avoid,
      highlight: this.highlight,
    });
  }
}
