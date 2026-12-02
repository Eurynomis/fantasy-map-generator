import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { LABEL_SIZE } from '../src/render/labels';
import { initialPanelOpen, readHash, writeHash } from '../src/ui/url';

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
