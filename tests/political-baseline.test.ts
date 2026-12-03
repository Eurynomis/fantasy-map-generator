import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cyrb128 } from '../src/core/random';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { generateWorld } from '../src/gen/world';

/**
 * The same seed must keep giving the same realms, towns and names whatever is added to the political layer
 * (noble houses and fiefs use their own random streams). The fixture was made before houses existed.
 */
const FILE = new URL('./fixtures/political-baseline.json', import.meta.url);
const SEEDS = ['winter-crown-1228', 'ember-vale-5894'];

function summary(seed: string) {
  const w = generateWorld({ ...DEFAULT_PARAMS, seed });
  const json = JSON.stringify({ settlements: w.political.settlements, kingdoms: w.political.kingdoms });
  return {
    hash: cyrb128(json).join('-'),
    settlements: w.political.settlements.length,
    kingdoms: w.political.kingdoms.map((k) => k.name),
    firstTowns: w.political.settlements.slice(0, 6).map((s) => `${s.name}@${s.x},${s.y}:${s.population}`),
  };
}

describe('political layer baseline', () => {
  it('realms, towns and their names are unchanged for the test seeds', () => {
    const got = Object.fromEntries(SEEDS.map((s) => [s, summary(s)]));
    if (!existsSync(FILE) || process.env.UPDATE_BASELINE) {
      writeFileSync(FILE, JSON.stringify(got, null, 1));
      return;
    }
    expect(got).toEqual(JSON.parse(readFileSync(FILE, 'utf8')));
  });
});
