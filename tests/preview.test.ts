// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { rerollNatural, rerollWorld } from '../src/gen/reroll';
import { generateWorld } from '../src/gen/world';
import { previewImage } from '../src/render/preview';
import { VINTAGE, VIVID } from '../src/render/style';
import { runPreviewJob } from '../src/worker/client';
import { previewOption } from '../src/worker/preview';

const base = generateWorld({ ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 192, height: 128 });
const reroll = { terrain: true, climate: true, realms: false, tuning: { mountains: 0.4 } };
const sum = (a: Uint8ClampedArray) => a.reduce((s, v) => (s * 31 + v) >>> 0, 7);

describe('re-roll options preview', () => {
  it('draws a small picture in the current look, with sea, land and different results per key', () => {
    for (const style of [VINTAGE, VIVID]) {
      const a = previewOption({ world: base, reroll, styleId: style.id }, 'k1');
      expect(a.w).toBeLessThanOrEqual(168);
      expect(a.rgba.length).toBe(a.w * a.h * 4);
      expect(a.rgba.every((v, i) => i % 4 !== 3 || v === 255)).toBe(true);
      const b = previewOption({ world: base, reroll, styleId: style.id }, 'k2');
      expect(sum(b.rgba)).not.toBe(sum(a.rgba));
      expect(sum(previewOption({ world: base, reroll, styleId: style.id }, 'k1').rgba)).toBe(sum(a.rgba));
    }
    expect(sum(previewOption({ world: base, reroll, styleId: 'vintage' }, 'k1').rgba)).not.toBe(sum(previewOption({ world: base, reroll, styleId: 'vivid' }, 'k1').rgba));
  });

  it('what a thumbnail shows is exactly what clicking it applies', () => {
    const full = rerollWorld(base, { ...reroll, key: 'k3' });
    const shown = previewOption({ world: base, reroll, styleId: 'vivid' }, 'k3');
    // The picture of the applied world is the same picture.
    expect(sum(previewImage(full, VIVID).rgba)).toBe(sum(shown.rgba));
    const n = rerollNatural(base, { ...reroll, key: 'k3' }).natural;
    expect(Array.from(n.heights)).toEqual(Array.from(full.heights));
    expect(Array.from(n.biome)).toEqual(Array.from(full.biome));
  });

  it('leaves the map alone', () => {
    const before = sum(new Uint8ClampedArray(base.heights.buffer.slice(0)));
    previewOption({ world: base, reroll, styleId: 'vintage' }, 'k9');
    expect(sum(new Uint8ClampedArray(base.heights.buffer.slice(0)))).toBe(before);
  });

  it('delivers pictures one by one in order, and stops when cancelled', async () => {
    const got: number[] = [];
    const job = runPreviewJob({ styleId: 'vintage', world: base, reroll, keys: ['a', 'b', 'c', 'd'] }, (i) => got.push(i));
    await job.done;
    expect(got).toEqual([0, 1, 2, 3]);
    const later: number[] = [];
    const j2 = runPreviewJob({ styleId: 'vintage', world: base, reroll, keys: ['a', 'b', 'c', 'd'] }, (i) => later.push(i));
    j2.cancel();
    await j2.done;
    await new Promise((r) => setTimeout(r, 30));
    expect(later.length).toBeLessThan(4);
  });
});
