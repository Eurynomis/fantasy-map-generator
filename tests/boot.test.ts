import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS, SIZE_PRESETS } from '../src/gen/params';
import { placeholderWorld } from '../src/gen/world';

describe('first load', () => {
  it('stands in for the map with a world that costs next to nothing to make', () => {
    const huge = SIZE_PRESETS.find((s) => s.id === 'huge')!;
    const params = { ...DEFAULT_PARAMS, seed: 'northern-shore-7583', width: huge.width, height: huge.height };
    placeholderWorld(params); // warm up
    const t0 = performance.now();
    const w = placeholderWorld(params);
    expect(performance.now() - t0).toBeLessThan(15);
    // It carries the real settings (the panel and the URL show them), with no places yet.
    expect(w.params).toEqual(params);
    expect(w.political.settlements).toHaveLength(0);
  });
});

describe('two-step build', () => {
  it('sends the ground first and everything on top of it second, together the full build', async () => {
    const { generateWorld } = await import('../src/gen/world');
    const { buildRender, buildRenderBase, buildRenderExtras } = await import('../src/render/build');
    const { VINTAGE } = await import('../src/render/style');
    const world = generateWorld({ ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 192, height: 128 });
    const base = buildRenderBase(world, VINTAGE, 'biome');
    expect(base.symbols).toBeNull();
    expect(base.roads).toBeNull();
    expect(base.features).toBeNull();
    expect(base.terrain.data.length).toBeGreaterThan(0);
    const extras = buildRenderExtras(world, VINTAGE);
    const full = buildRender(world, VINTAGE, 'biome');
    expect(extras.symbols!.lods[1].n).toBe(full.symbols!.lods[1].n);
    expect(extras.roads.lines.length).toBe(full.roads!.lines.length);
    expect(extras.features.features.map((f) => f.name)).toEqual(full.features!.features.map((f) => f.name));
    expect(Array.from(base.terrain.data.slice(0, 4000))).toEqual(Array.from(full.terrain.data.slice(0, 4000)));
  });
});
