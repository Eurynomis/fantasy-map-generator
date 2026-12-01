import type { World } from '../gen/world';
import type { MapStyle } from './style';
import { renderTerrain, terrainScaleFor } from './terrain';
import { buildVectors, type VectorLayers } from './vectors';

/** screen = world * zoom + (x, y), in CSS pixels. */
export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface LayerVisibility {
  rivers: boolean;
  coastline: boolean;
}

/**
 * Draws a World onto a canvas. Expensive things (the terrain raster and the
 * vector paths) are cached per world/style; a frame is just one drawImage plus
 * strokes, so panning and zooming stay smooth.
 */
export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  camera: Camera = { x: 0, y: 0, zoom: 1 };
  layers: LayerVisibility = { rivers: true, coastline: true };
  world: World | null = null;
  style: MapStyle;
  private terrain: HTMLCanvasElement | null = null;
  private vectors: VectorLayers | null = null;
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

  /** Rebuild cached layers (after generation, an edit or a style change). */
  rebuild(): void {
    if (!this.world) return;
    this.terrain = renderTerrain(this.world, this.style, terrainScaleFor(this.world.params.width));
    this.vectors = buildVectors(this.world, this.style);
    this.requestDraw();
  }

  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    this.cssW = Math.max(1, rect.width);
    this.cssH = Math.max(1, rect.height);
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
  }

  /**
   * Draw the map in world coordinates onto any context whose transform is
   * already set. `pxPerUnit` is device pixels per cell, used to keep hairlines visible.
   */
  drawMap(ctx: CanvasRenderingContext2D, pxPerUnit: number): void {
    const world = this.world!;
    const { width: W, height: H } = world.params;
    const terrain = this.terrain!;
    const vec = this.vectors!;
    const style = this.style;
    const minLine = 1 / pxPerUnit; // one device pixel in world units

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(terrain, -0.5, -0.5, W, H);

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (this.layers.rivers) {
      ctx.strokeStyle = style.river.color;
      for (const s of vec.rivers) {
        ctx.lineWidth = Math.max(s.width, minLine * 0.8);
        ctx.stroke(s.path);
      }
    }

    if (this.layers.coastline) {
      ctx.strokeStyle = style.coast.color;
      ctx.lineWidth = Math.max(style.coast.width, minLine);
      ctx.stroke(vec.coast);
    }
  }
}
