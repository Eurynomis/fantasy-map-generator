import type { World } from '../gen/world';
import { rgbToCss, hexToRgb } from './color';
import { drawKingdomLabels, drawSettlements, type PlacedSettlement, type ScreenView } from './labels';
import { buildKingdomShapes, type KingdomShape } from './political';
import type { LandColoring, MapStyle } from './style';
import { renderTerrain, terrainScaleFor } from './terrain';
import { buildVectors, type VectorLayers } from './vectors';

/** screen = world * zoom + (x, y), in CSS pixels. */
export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface LayerVisibility {
  biomes: boolean;
  rivers: boolean;
  coastline: boolean;
  political: boolean;
  borders: boolean;
  settlements: boolean;
  labels: boolean;
}

export const DEFAULT_LAYERS: LayerVisibility = {
  biomes: true,
  rivers: true,
  coastline: true,
  political: true,
  borders: true,
  settlements: true,
  labels: true,
};

/**
 * Draws a World onto a canvas. Expensive things (the terrain raster and the
 * vector paths) are cached per world/style; a frame is just one drawImage plus
 * strokes and text, so panning and zooming stay smooth.
 */
export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  camera: Camera = { x: 0, y: 0, zoom: 1 };
  layers: LayerVisibility = { ...DEFAULT_LAYERS };
  world: World | null = null;
  style: MapStyle;
  /** Settlement id to highlight (selection). */
  highlight = -1;
  /** Where settlements were drawn last frame, in CSS pixels (for hit-testing). */
  placed: PlacedSettlement[] = [];
  private terrain: HTMLCanvasElement | null = null;
  private terrainMode: LandColoring | null = null;
  private vectors: VectorLayers | null = null;
  private kingdoms: KingdomShape[] = [];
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
    this.rebuildTerrain();
    this.vectors = buildVectors(this.world, this.style);
    this.rebuildPolitical();
  }

  /** Only borders/fills changed (e.g. a capital was added or removed). */
  rebuildPolitical(): void {
    if (!this.world) return;
    this.kingdoms = buildKingdomShapes(this.world);
    this.requestDraw();
  }

  private rebuildTerrain(): void {
    const mode: LandColoring = this.layers.biomes ? 'biome' : 'height';
    this.terrain = renderTerrain(this.world!, this.style, terrainScaleFor(this.world!.params.width), mode);
    this.terrainMode = mode;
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
    this.drawMap(ctx, zoom * dpr);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const placed = this.drawOverlay(ctx, {
      scale: zoom * dpr,
      ox: x * dpr,
      oy: y * dpr,
      width: this.canvas.width,
      height: this.canvas.height,
      ui: dpr,
      zoomRatio: zoom / this.fitZoom(),
    });
    // Store hit-test data in CSS pixels.
    this.placed = placed.map((p) => ({
      ...p,
      sx: p.sx / dpr,
      sy: p.sy / dpr,
      r: p.r / dpr,
      label: p.label && { x0: p.label.x0 / dpr, y0: p.label.y0 / dpr, x1: p.label.x1 / dpr, y1: p.label.y1 / dpr },
    }));
  }

  /**
   * Draw the map in world coordinates onto any context whose transform is
   * already set. `pxPerUnit` is device pixels per cell, used to keep hairlines visible.
   */
  drawMap(ctx: CanvasRenderingContext2D, pxPerUnit: number): void {
    const world = this.world!;
    const { width: W, height: H } = world.params;
    const vec = this.vectors!;
    const style = this.style;
    const L = this.layers;
    const minLine = 1 / pxPerUnit; // one device pixel in world units

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.terrain!, -0.5, -0.5, W, H);

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (L.political || L.borders) {
      ctx.save();
      ctx.clip(vec.coast, 'evenodd'); // land only
      const pol = style.political;
      for (const sh of this.kingdoms) {
        const k = world.political.kingdoms[sh.id];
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
      if (L.borders) {
        ctx.strokeStyle = pol.border.color;
        ctx.lineWidth = Math.max(pol.border.width, minLine);
        ctx.setLineDash(pol.border.dash);
        for (const sh of this.kingdoms) ctx.stroke(sh.path);
        ctx.setLineDash([]);
      }
      ctx.restore();
    }

    if (L.rivers) {
      ctx.strokeStyle = style.river.color;
      for (const s of vec.rivers) {
        ctx.lineWidth = Math.max(s.width, minLine * 0.8);
        ctx.stroke(s.path);
      }
    }

    if (L.coastline) {
      ctx.strokeStyle = style.coast.color;
      ctx.lineWidth = Math.max(style.coast.width, minLine);
      ctx.stroke(vec.coast);
    }
  }

  /** Screen-space overlay: kingdom names, settlement icons and labels. */
  drawOverlay(ctx: CanvasRenderingContext2D, view: ScreenView): PlacedSettlement[] {
    const world = this.world!;
    const L = this.layers;
    const avoid = L.labels && L.political ? drawKingdomLabels(ctx, world, this.kingdoms, this.style, view) : [];
    if (!L.settlements && !L.labels) return [];
    return drawSettlements(ctx, world, this.style, view, {
      icons: L.settlements,
      labels: L.labels,
      avoid,
      highlight: this.highlight,
    });
  }
}
