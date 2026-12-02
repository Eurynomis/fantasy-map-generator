import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { LABEL_SIZE, labelSize } from '../src/render/labels';
import { hashChanges, initialPanelOpen, readHash, writeHash } from '../src/ui/url';

const params = { ...DEFAULT_PARAMS, seed: 'ember-vale-5894', autoLakes: true };

describe('URL hash', () => {
  it('round-trips the settings and the style', () => {
    const h = writeHash(params, 'vivid');
    expect(h).toContain('style=vivid');
    const back = readHash(`#${h}`);
    expect(back.style).toBe('vivid');
    expect(back.params).toEqual(params);
    expect(readHash(writeHash(params, 'vintage')).style).toBe('vintage');
  });

  it('ignores an unknown or missing style', () => {
    expect(readHash('#seed=x&style=neon').style).toBeNull();
    expect(readHash('#seed=x').style).toBeNull();
    expect(readHash('#style=vivid')).toEqual({ params: null, style: 'vivid' });
  });
});

describe('first visit', () => {
  it('starts with the panel folded away on a phone, open on a desktop', () => {
    expect(initialPanelOpen(null, 390)).toBe(false);
    expect(initialPanelOpen(null, 1400)).toBe(true);
    // A phone turned sideways is still a phone; a small laptop is not.
    expect(initialPanelOpen(null, 844, 390)).toBe(false);
    expect(initialPanelOpen(null, 1280, 720)).toBe(true);
  });

  it('keeps a choice the visitor made before', () => {
    expect(initialPanelOpen('1', 390)).toBe(true);
    expect(initialPanelOpen('0', 1400)).toBe(false);
  });
});

describe('village names', () => {
  it('are a little larger than before (10.5 px) but smaller than towns', () => {
    expect(LABEL_SIZE.village).toBeGreaterThanOrEqual(11.5);
    expect(LABEL_SIZE.village).toBeLessThan(LABEL_SIZE.town);
  });
});

describe('editing the URL while the map is open', () => {
  const now = { params, style: 'vintage' };

  it('switches the style when only style= changed', () => {
    expect(hashChanges(now, '#' + writeHash(params, 'vivid'))).toEqual({ style: 'vivid' });
  });

  it('makes a new map when the seed or a setting changed', () => {
    const next = { ...params, seed: 'winter-crown-1228' };
    expect(hashChanges(now, '#' + writeHash(next, 'vintage'))).toEqual({ params: next });
    const both = hashChanges(now, '#' + writeHash({ ...params, kingdoms: 9 }, 'vivid'));
    expect(both.style).toBe('vivid');
    expect(both.params?.kingdoms).toBe(9);
  });

  it('does nothing when the hash matches the map (our own updates)', () => {
    expect(hashChanges(now, '#' + writeHash(params, 'vintage'))).toEqual({});
    expect(hashChanges(now, '#style=neon')).toEqual({});
  });
});

describe('settlement names', () => {
  it('grow a little as you zoom in, so village names are readable up close', () => {
    expect(labelSize('village', 6, 1.8)).toBeGreaterThanOrEqual(15);
    expect(labelSize('village', 1.7, 1.8)).toBeCloseTo(LABEL_SIZE.village, 5);
    for (const z of [1, 2.5, 6, 14]) {
      expect(labelSize('capital', z, 1.8)).toBeGreaterThan(labelSize('town', z, 1.8));
      expect(labelSize('town', z, 1.8)).toBeGreaterThan(labelSize('village', z, 1.8));
    }
    expect(labelSize('capital', 14, 1.8)).toBeLessThanOrEqual(LABEL_SIZE.capital * 2);
  });

  it('keep up with the castle at the closest zoom, without outgrowing it', () => {
    // At 14× a capital's castle is ~430 px wide: its name is at least 26 px, still well under the picture.
    expect(labelSize('capital', 14, 1.8)).toBeGreaterThanOrEqual(26);
    expect(labelSize('village', 14, 1.8)).toBeGreaterThanOrEqual(19);
    let prev = 0;
    for (const z of [1.7, 3, 6, 10, 14, 20]) {
      const v = labelSize('town', z, 1.8);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });

  it('are smaller on a phone, where the whole map is small', () => {
    const desk = labelSize('capital', 1, 1.8);
    const phone = labelSize('capital', 1, 0.6);
    expect(phone).toBeLessThanOrEqual(desk * 0.85);
    expect(phone).toBeGreaterThanOrEqual(desk * 0.7);
  });
});
