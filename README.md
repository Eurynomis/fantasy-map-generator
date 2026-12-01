# Fantasy Map Generator

Generate fantasy world maps for novels and game worldbuilding: one click gives you a complete, believable map that you can then edit and export.

**Live demo:** https://eurynomis.github.io/fantasy-map-generator/

## Features

| Phase | Status | What it does |
| --- | --- | --- |
| 1 — Terrain | ✅ | Seeded heightmap (same seed → same map), map size, water ratio, continent count, elevation bands (deep sea → peaks), rivers that always flow downhill to the sea, lakes |
| 2 — Biomes & details | ✅ | Temperature/rainfall climate model, 13 biomes, capitals / towns / villages placed by rivers and coasts, fantasy names from 8 cultures, kingdoms with borders and colours |
| 3 — Styles & editing | ⏳ | Parchment and vivid styles, rename / add / delete cities, terrain brush, compass, scale bar, title |
| 4 — Export | ⏳ | High-res PNG, 16-bit heightmap PNG, save / load project JSON |

## Getting started

Requires **Node.js 20+** (22 recommended).

```bash
npm install
npm run dev        # http://localhost:5173
```

Other scripts:

```bash
npm test           # unit tests (vitest)
npm run build      # type-check + production build into dist/
npm run preview    # serve the production build
```

## Controls

| Action | Input |
| --- | --- |
| New world | **Generate** button or <kbd>G</kbd> |
| Rebuild with a typed seed | type the seed, press <kbd>Enter</kbd> or ↻ |
| Zoom | mouse wheel / pinch / <kbd>+</kbd> <kbd>−</kbd> |
| Pan | drag / arrow keys |
| Fit map to screen | <kbd>0</kbd> |
| Jump to a kingdom | click it in the Realms list |

The current seed and settings are kept in the URL hash, so you can bookmark or share a map link.

## How it works

The project is Vite + TypeScript with no UI framework. All generation code in `src/gen/` is pure (no DOM) and unit-tested.

```
src/
  core/      random (seeded PRNG), grid helpers, priority queue
  gen/       heightmap, hydrology, climate, biomes, names, political, world pipeline (pure functions)
  render/    terrain raster, contour lines, rivers, borders, labels, renderer
  ui/        pan / zoom / pointer handling
  main.ts    wires the panel to the generator and renderer
tests/       vitest specs (determinism, water ratio, river correctness)
```

**Why Canvas and not SVG?** The terrain is coloured and hill-shaded per pixel, which SVG can't do efficiently. A full map would also need tens of thousands of SVG nodes, which makes panning, zooming and brush edits slow. Canvas also makes high-resolution PNG export trivial. Rivers, coastlines and (later) borders and labels are still vector paths, drawn on top every frame, so they stay sharp when you zoom.

**Determinism.** The text seed is hashed with `cyrb128` into an `sfc32` PRNG. Each stage uses its own forked stream (`rng.fork('terrain')`, `rng.fork('rain')`, …), so changes to one stage never shift another stage's random numbers.

**Heightmap.**
- Continent centres are placed by best-candidate sampling.
- Each cell's position is domain-warped with noise, and the cell takes the strongest continent "cone". This gives ragged coastlines.
- fBm simplex noise adds detail, and ridged noise adds mountain chains inside landmasses.
- Sea level is the water-ratio percentile, so the requested water percentage is exact.

**Rivers and lakes.**
1. *Priority-Flood* (Barnes et al. 2014) fills every closed depression up to its spill point, so every cell can drain to the sea.
2. Each cell drains to its steepest neighbour on the filled surface.
3. Deep, large filled basins become lakes.
4. Flow accumulation follows rainfall; cells above a flux threshold are rivers.
5. Rivers are traced so the larger branch is always the main stem, then smoothed (Chaikin) and given a slight meander.

**Climate and biomes.**
- Temperature depends on latitude (each world covers a random band of latitudes) and drops 6.5 °C per km of altitude.
- Rainfall comes from prevailing winds that follow real circulation cells: trade winds, westerlies and polar easterlies. Each row of the map is swept in the wind direction, carrying moisture.
  - The ocean refills the air with moisture, and land slowly rains it out.
  - Rising terrain wrings out heavy rain, which leaves dry *rain shadows* behind mountain ranges.
  - A dry subtropical belt sits around 26°.
- Biomes follow a Whittaker-style temperature × moisture table. Altitude overrides it (alpine, glacier), and flat, wet, river-fed lowlands become wetlands.

**Settlements.**
- Every land cell gets a suitability score:
  - Habitability of its biome.
  - Fresh water, scored higher for bigger rivers. Desert rivers become oases.
  - Coast, with bonuses for sheltered bays and river mouths.
  - Lake shores.
  - Penalties for altitude and steep slopes.
- Capitals, towns and villages are then picked greedily from the best sites, with a minimum spacing for each tier.

**Kingdoms.**
- Territory grows from the capitals with a multi-source Dijkstra over travel cost. Hard biomes, climbs, big rivers and sea crossings cost more, so borders settle along ridges, rivers and straits. Remote land stays unclaimed.
- Colours come from greedy graph colouring, so neighbouring kingdoms never share a colour.
- Borders are smooth contours (marching squares) of each kingdom's territory, clipped to the coastline.

**Names.** Each kingdom picks a culture that fits its capital's surroundings (Nordic in the cold, Desert in arid lands, Dwarven in highlands, …). Each culture has its own onsets, vowels, codas, endings and state titles, so every town in a realm sounds like the same language.

## Deployment

`.github/workflows/deploy.yml` runs the tests, builds, and publishes `dist/` to GitHub Pages on every push to `main`.

One-time setup: in the GitHub repo, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
