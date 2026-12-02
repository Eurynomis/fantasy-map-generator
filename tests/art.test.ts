import { describe, expect, it } from 'vitest';
import { LAND } from '../src/gen/hydrology';
import type { MapParams } from '../src/gen/params';
import { generateWorld } from '../src/gen/world';
import { hexToRgb } from '../src/render/color';
import { type MapStyle, VINTAGE, VIVID } from '../src/render/style';
import { buildVectorData } from '../src/render/vectors';
import { clampedWidth, COAST_PX } from '../src/render/lines';
import { prepareTerrain, rasterTerrain } from '../src/render/terrain';

const params: MapParams = { seed: 'ember-vale-5894', width: 288, height: 192, waterRatio: 0.55, continents: 3, riverDensity: 1, kingdoms: 5, settlementDensity: 1 };
const world = generateWorld(params);
const { width: W, height: H } = params;
const S = 2;

function raster(style: MapStyle) {
  const f = prepareTerrain(world, style, 'biome');
  const r = rasterTerrain(world, style, f, S, W * S, H * S)!;
  const lum = new Float32Array(W * H);
  // Luminance of each cell's centre pixel (0…1).
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const o = ((y * S + 1) * W * S + x * S + 1) * 4;
      lum[y * W + x] = (0.2126 * r.data[o] + 0.7152 * r.data[o + 1] + 0.0722 * r.data[o + 2]) / 255;
    }
  return { lum, coast: f.coast };
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const spread = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length * 0.95)] - s[Math.floor(s.length * 0.05)];
};

describe.each([
  ['Vintage', VINTAGE, 0.45, 0.1],
  ['Vivid', VIVID, 0.9, 0.25],
] as const)('%s ground', (_name, style, oldShade, maxShade) => {
  const { lum, coast } = raster(style);

  it('keeps hillshading subtle', () => {
    expect(style.hillshade).toBeLessThanOrEqual(maxShade);
    const old = raster({ ...style, hillshade: oldShade }).lum;
    const hs = [...world.heights].filter((_, c) => world.hydro.water[c] === LAND).sort((a, b) => a - b);
    const cut = hs[Math.floor(hs.length * 0.95)];
    const high: number[] = [];
    const highOld: number[] = [];
    for (let c = 0; c < W * H; c++)
      if (world.hydro.water[c] === LAND && world.heights[c] >= cut) {
        high.push(lum[c]);
        highOld.push(old[c]);
      }
    expect(spread(high)).toBeLessThan(spread(highOld) * 0.6);
  });

  it('darkens the sea a little right by the shore', () => {
    const near: number[] = [];
    const far: number[] = [];
    for (let c = 0; c < W * H; c++) {
      if (world.hydro.water[c] === LAND) continue;
      const d = -coast[c];
      if (d >= 0.5 && d <= 1.6) near.push(lum[c]);
      else if (d >= 3.4) far.push(lum[c]);
    }
    expect(mean(near)).toBeLessThan(mean(far));
  });

  it('shades the land just inside the coast', () => {
    const edge: number[] = [];
    const inner: number[] = [];
    for (let c = 0; c < W * H; c++) {
      if (world.hydro.water[c] !== LAND) continue;
      if (coast[c] <= 0.6) edge.push(lum[c]);
      else if (coast[c] >= 2.5 && coast[c] <= 3.5) inner.push(lum[c]);
    }
    expect(mean(edge)).toBeLessThan(mean(inner) - 0.01);
  });

  it('fades the map edge with a vignette', () => {
    const plain = raster({ ...style, vignette: 0 }).lum;
    const rim: number[] = [];
    const mid: number[] = [];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const c = y * W + x;
        const e = Math.min(x / W, 1 - x / W, y / H, 1 - y / H);
        if (e < 0.02) rim.push(lum[c] / plain[c]);
        else if (e > 0.2) mid.push(lum[c] / plain[c]);
      }
    expect(mean(rim)).toBeLessThan(0.96);
    expect(mean(mid)).toBeGreaterThan(0.995);
  });
});

/** CSS colour (hex or rgba) to [r, g, b]. */
const rgb = (css: string): [number, number, number] => {
  const m = css.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const [r, g, b] = m[1].split(',').map(Number);
    return [r, g, b];
  }
  return hexToRgb(css) as [number, number, number];
};
const luma = ([r, g, b]: [number, number, number]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

describe.each([
  ['Vintage', VINTAGE],
  ['Vivid', VIVID],
] as const)('%s linework', (_name, style) => {
  it('inks the coast heavily', () => {
    expect(style.coast.width).toBeGreaterThanOrEqual(0.55);
    expect(luma(rgb(style.coast.color))).toBeLessThan(0.2);
  });

  it('keeps the coastline between a hairline and a firm stroke at every zoom', () => {
    for (const dpr of [1, 2]) {
      for (const pxPerUnit of [0.8, 1.8, 4, 11, 25, 50].map((p) => p * dpr)) {
        const px = clampedWidth(style.coast.width, pxPerUnit, COAST_PX.min * dpr, COAST_PX.max * dpr) * pxPerUnit;
        expect(px).toBeGreaterThanOrEqual(COAST_PX.min * dpr - 1e-9);
        expect(px).toBeLessThanOrEqual(COAST_PX.max * dpr + 1e-9);
      }
    }
    // It still thickens a little between the overview and a close view.
    const at = (p: number) => clampedWidth(style.coast.width, p, COAST_PX.min, COAST_PX.max) * p;
    expect(at(4)).toBeGreaterThan(at(1.8));
  });

  it('draws ripple lines that stand out from the water by the shore', () => {
    // The ripple colour laid over the shore band of the sea, against the bare sea there (WCAG ratio).
    const sea = style.waterColor(0.05).map((v) => v * (1 - style.shoreTint * 0.6));
    const [r, g, b, a] = style.ripples.color.match(/rgba\(([^)]+)\)/)![1].split(',').map(Number);
    const over = [r * a + sea[0] * (1 - a), g * a + sea[1] * (1 - a), b * a + sea[2] * (1 - a)];
    const lin = (v: number) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const L = (c: number[]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    const [hi, lo] = [L(over), L(sea)].sort((p, q) => q - p);
    // Vivid's old dark ripples were 1.57 (lost in the blue); Vintage's read well at 2.3.
    expect((hi + 0.05) / (lo + 0.05)).toBeGreaterThanOrEqual(2);
    expect(style.ripples.count).toBe(4);
  });

  it('rings the coast with 3–4 ripple lines', () => {
    expect(style.ripples.count).toBeGreaterThanOrEqual(3);
    expect(style.ripples.count).toBeLessThanOrEqual(4);
    expect(buildVectorData(world, style).ripples).toHaveLength(style.ripples.count);
  });

  it('tells roads and borders apart at a glance', () => {
    const road = rgb(style.roads.color);
    const border = rgb(style.political.border.color);
    expect(Math.hypot(road[0] - border[0], road[1] - border[1], road[2] - border[2])).toBeGreaterThan(110);
    // Roads are plain dashes, borders dash-dot, and darker.
    expect(style.roads.dash).toHaveLength(2);
    expect(style.political.border.dash.length).toBeGreaterThanOrEqual(4);
    expect(luma(border)).toBeLessThan(luma(road) - 0.1);
  });
});

/** WCAG contrast of an rgba() text colour laid over an opaque halo colour. */
const contrast = (fg: string, bg: string) => {
  const m = fg.match(/rgba?\(([^)]+)\)/);
  const [r, g, b, a = 1] = m ? m[1].split(',').map(Number) : [...hexToRgb(fg), 1];
  const [br, bgc, bb] = rgb(bg);
  const mixc = [r * a + br * (1 - a), g * a + bgc * (1 - a), b * a + bb * (1 - a)];
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const L = (c: number[]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const [hi, lo] = [L(mixc), L([br, bgc, bb])].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
};

describe('realm names', () => {
  it('stand out clearly on their halo in both styles', () => {
    for (const st of [VINTAGE, VIVID]) {
      const alpha = Number(st.labels.kingdomColor.match(/rgba\([^)]*,\s*([\d.]+)\)/)?.[1] ?? 1);
      expect(alpha, st.id).toBeGreaterThanOrEqual(0.88);
      expect(contrast(st.labels.kingdomColor, st.labels.kingdomHalo), st.id).toBeGreaterThanOrEqual(7);
      expect(rgb(st.labels.kingdomHalo).length).toBe(3);
    }
  });
});
