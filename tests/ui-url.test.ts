import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { LABEL_SIZE } from '../src/render/labels';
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
