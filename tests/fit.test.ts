import { describe, expect, it } from 'vitest';
import { fitCamera } from '../src/render/fit';

const W = 576;
const H = 384;

describe('fitting the map to the screen', () => {
  it('shows the whole map on a desktop', () => {
    const c = fitCamera(1100, 900, W, H, { top: 40, bottom: 40 }, false);
    expect(c.x - 0.5 * c.zoom).toBeGreaterThanOrEqual(0);
    expect(c.x + (W - 0.5) * c.zoom).toBeLessThanOrEqual(1100);
    expect(c.y - 0.5 * c.zoom).toBeGreaterThanOrEqual(40);
    expect(c.y + (H - 0.5) * c.zoom).toBeLessThanOrEqual(900 - 40);
  });

  it('fills the height of a phone held upright, centred on the map', () => {
    const insets = { top: 56, bottom: 56 };
    const c = fitCamera(390, 844, W, H, insets, true);
    const mapH = H * c.zoom;
    expect(mapH).toBeGreaterThan((844 - 112) * 0.9);
    expect(mapH).toBeLessThanOrEqual(844 - 112);
    // The middle of the map is in the middle of the screen.
    expect(c.x + (W / 2 - 0.5) * c.zoom).toBeCloseTo(390 / 2, 0);
  });

  it('does not over-zoom when the map already fills the screen', () => {
    const a = fitCamera(844, 390, W, H, { top: 10, bottom: 50 }, true);
    const b = fitCamera(844, 390, W, H, { top: 10, bottom: 50 }, false);
    expect(a.zoom).toBeCloseTo(b.zoom, 6);
  });

  it('keeps the whole map clear of the tool rail on the left', () => {
    const W = 576, H = 384;
    const c = fitCamera(1100, 900, W, H, { top: 30, bottom: 30, left: 110 }, false);
    // The map's left edge (cell -0.5) is right of the rail, its right edge on screen.
    expect(c.x - 0.5 * c.zoom).toBeGreaterThanOrEqual(110);
    expect(c.x + (W - 0.5) * c.zoom).toBeLessThanOrEqual(1100);
  });
});
