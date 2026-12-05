import { describe, expect, it } from 'vitest';
import { hexToRgb } from '../src/render/color';

import { VINTAGE, VIVID } from '../src/render/style';

/** The land of the Vintage map: its parchment ground, grass, steppe, desert, hills and forest, as laid under the wash. */
const LAND = ['#f2ece0', '#dcd4b6', '#c6c59c', '#e4d5a3', '#dfd6a4', '#cbc89a', '#bcc093', '#efd9a1', '#e6d39d', '#c4c3a2', '#d6c9aa', '#e2d2a6', '#d3c29c'].map(hexToRgb);
/** Hue 0…1 and saturation 0…1 of an rgb colour. */
function hueSat([r, g, b]: number[]): [number, number] {
  const mx = Math.max(r, g, b) / 255;
  const mn = Math.min(r, g, b) / 255;
  const d = mx - mn;
  if (d === 0) return [0, 0];
  const l = (mx + mn) / 2;
  const s = d / (1 - Math.abs(2 * l - 1));
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const h = mx === R ? ((G - B) / d + 6) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [h / 6, s];
}
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The colour a realm shows at the wash's strength over some land. */
const washed = (hex: string, land: number[], alpha: number) => hexToRgb(hex).map((v, i) => land[i] * (1 - alpha) + v * alpha);

describe('Vintage realm colours', () => {
  it('no realm colour is olive, ochre or brown: the hues the land itself has', () => {
    for (const hex of VINTAGE.political.palette) {
      const [h, s] = hueSat(hexToRgb(hex));
      const earthy = h >= 0.08 && h <= 0.22 && s < 0.6; // yellow-orange-green, muted: tan, ochre, olive, brown
      expect(earthy, hex).toBe(false);
    }
  });

  it('every realm colour, washed over any land, changes it clearly (not just a tint of the ground)', () => {
    for (const hex of VINTAGE.political.palette)
      for (const land of LAND) expect(dist(washed(hex, land, VINTAGE.political.fillAlpha), land), `${hex} over ${land}`).toBeGreaterThan(19);
  });

  it('the colours stay apart from each other', () => {
    const p = VINTAGE.political.palette.map(hexToRgb);
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) expect(dist(p[i], p[j]), `${i}/${j}`).toBeGreaterThan(40);
  });

  it('the inner band fades: several strokes, each narrower than the last, so it is strongest on the border', () => {
    expect(VINTAGE.political.bandLayers).toBeGreaterThanOrEqual(3);
    expect(VINTAGE.political.bandAlpha * VINTAGE.political.bandLayers!).toBeLessThan(0.9);
    expect(VIVID.political.bandLayers ?? 1).toBe(1); // Vivid keeps its flat band
  });

  it('the realm border is firmer than before', () => {
    expect(VINTAGE.political.border.width).toBeGreaterThanOrEqual(0.5);
  });
});
