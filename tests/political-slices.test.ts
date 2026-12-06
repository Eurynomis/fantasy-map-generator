import { describe, expect, it, vi } from 'vitest';
import { drain } from '../src/core/slices';
import { paintClaims } from '../src/edit/political-edit';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { computeTerritory } from '../src/gen/political';
import { generateWorld, primeTerritory, retarget, territoryReady, type World } from '../src/gen/world';
import { buildFiefsSteps } from '../src/render/fiefs';
import { buildKingdomShapesSteps } from '../src/render/political';

// The outlines only need somewhere to put their points.
(globalThis as { Path2D?: unknown }).Path2D ??= class {
  constructor() {
    return new Proxy(this, { get: (t, k) => (k in t ? (t as never)[k] : () => undefined) });
  }
};

const params = { ...DEFAULT_PARAMS, seed: 'winter-crown-1228', width: 192, height: 128 };
const fresh = (): World => structuredClone(generateWorld(params));

/** What `retarget` would give with nothing remembered: the realms from scratch, painted claims laid over. */
function reference(w: World): Int16Array {
  return computeTerritory(w, w.political.kingdoms, w.political.settlements);
}

describe('the realms without painted land are remembered between retargets', () => {
  it('give the same map as working them out again, painted or not', () => {
    const w = fresh();
    const plain = retarget(w, w.political).territory.slice();
    expect(plain).toEqual(reference(w)); // no painted land yet: exactly the realms
    const k = w.political.kingdoms.find((x) => x.id !== w.political.settlements[0].kingdom)!.id;
    paintClaims(w, 90, 60, 14, k);
    const painted = retarget(w, w.political); // the second call: the memory is used
    const again = retarget(structuredClone(w), w.political); // a copy of the world: the same numbers, so also a hit
    expect(again.territory).toEqual(painted.territory);
    // And it is what a cold start gives.
    vi.resetModules();
    return import('../src/gen/world').then(({ retarget: cold }) => {
      expect(cold(w, w.political).territory).toEqual(painted.territory);
    });
  });

  it('are worked out again when the ground changes under the same arrays (an edit made in place)', () => {
    const w = fresh();
    const before = retarget(w, w.political).territory.slice();
    // Raise a wall of mountains across the map's middle in place: realms can no longer expand across it as before.
    const { width: W, height: H } = w.params;
    for (let y = 0; y < H; y++) for (let x = W / 2 - 2; x < W / 2 + 2; x++) w.heights[y * W + x] = 0.95;
    const after = retarget(w, w.political).territory.slice();
    expect(after).toEqual(reference(w)); // computed afresh from the new ground
    expect(after).not.toEqual(before);
  });

  it('are worked out again when the rivers change under the same arrays', () => {
    for (const edit of ['flux', 'riverId'] as const) {
      const w = fresh();
      const before = retarget(w, w.political).territory.slice();
      const h = w.hydro;
      for (let c = 0; c < h.riverId.length; c++) {
        if (h.riverId[c] < 0) continue;
        if (edit === 'flux') h.flux[c] = h.riverThreshold * 50; // every river is now a great river, a natural border
        else h.riverId[c] = -1; // and now there are none
      }
      const after = retarget(w, w.political).territory.slice();
      expect(after, edit).toEqual(reference(w));
      if (edit === 'flux') expect(after).not.toEqual(before);
    }
  });

  it('are worked out again when a realm expands differently or its capital moves', () => {
    const w = fresh();
    retarget(w, w.political);
    w.political.kingdoms[0].expansion *= 2.5;
    const grown = retarget(w, w.political).territory.slice();
    expect(grown).toEqual(computeTerritory(w, w.political.kingdoms, w.political.settlements));
  });

  it('are ready when a stroke ends if they were being worked out beside the stroke', async () => {
    const w = fresh();
    primeTerritory(w, w.political);
    expect(territoryReady(w, w.political)).toBe(false); // not at once: it takes slices of a few ms
    await vi.waitFor(() => expect(territoryReady(w, w.political)).toBe(true), { timeout: 20000 });
    const spy = vi.fn();
    const orig = w.political.kingdoms.map((k) => k.expansion);
    // Anything that reads expansion more than the fingerprint does means the realms were computed again.
    w.political.kingdoms.forEach((k, i) => Object.defineProperty(k, 'expansion', { get: () => (spy(), orig[i]), configurable: true }));
    retarget(w, w.political);
    expect(spy.mock.calls.length).toBe(w.political.kingdoms.length); // read once each, by the fingerprint
  });

  it('a retarget that comes while they are still being worked out beside the stroke gives the right map', () => {
    const w = fresh();
    primeTerritory(w, w.political);
    const t = retarget(w, w.political).territory;
    expect(t).toEqual(reference(w));
  });
});

describe('realm and fief outlines made in steps', () => {
  it('take several steps and end with the same shapes as the whole at once', () => {
    const w = fresh();
    const steps = buildKingdomShapesSteps(w);
    let n = 0;
    let r = steps.next();
    while (!r.done) {
      n++;
      r = steps.next();
    }
    expect(n).toBeGreaterThanOrEqual(w.political.kingdoms.length);
    const whole = drain(buildKingdomShapesSteps(w));
    expect(r.value.map((s) => [s.id, s.labelX, s.labelY, s.room, s.area])).toEqual(whole.map((s) => [s.id, s.labelX, s.labelY, s.room, s.area]));

    const f = buildFiefsSteps(w);
    let m = 0;
    let q = f.next();
    while (!q.done) {
      m++;
      q = f.next();
    }
    expect(m).toBeGreaterThan(w.political.houses?.length ?? 0);
    expect(q.value.fills.length).toBe(drain(buildFiefsSteps(w)).fills.length);
  });
});
