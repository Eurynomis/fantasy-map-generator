# Art Direction, Settlements and Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the map look hand-drawn (ink, painted texture, dense ranges and woods), turn settlements into little pictures with bridges, ferries and landmarks, then fix five small UI issues.

**Architecture:** Smooth effects go into the terrain raster (`render/terrain.ts`, runs in the worker). Fine marks (stipple, slope hatching, foothills, landmarks) are world-space instances placed in pure modules (`render/symbols.ts`, new `render/landmarks.ts`) and stamped from the sprite atlas (`render/sprites*.ts`). Forest masses are a contour Path2D filled under the trees. Roads gain ferries and bridge sizes in `gen/roads.ts`.

**Tech Stack:** TypeScript, Canvas 2D, Vite, Vitest, Playwright (screenshots and fps only).

**Spec:** `docs/superpowers/specs/2026-12-02-art-direction-design.md`

## Global Constraints

- Test seed `ember-vale-5894` (Medium) for screenshots; fps on the Huge map with the three gestures in `CLAUDE.md`.
- Pan/zoom fps after ≥ before − 1 fps for every gesture; nothing new is drawn per gesture frame (gestures only move cached layers).
- Both themes for every visual change (`VINTAGE` and `VIVID` in `src/render/style.ts`).
- Settlement and feature labels are never covered by any new mark.
- Each new test is run once against a deliberately broken implementation and seen to fail.
- At most 3 screenshot rounds per part; before images are in `scratch/v8/before/`.
- Commit, push and confirm the Pages deploy after each task.

## Review Focus

1. Huge map full redraw after settling: more sprites (stipple, hatching, landmarks) must not make the settle redraw noticeably slower — cap counts per LOD; measured in Task 6.
2. Editing terrain with a brush: forest contours and new texture marks must follow the edited area (they are rebuilt with the symbols job) — checked by a test that rebuilds after editing biomes (Task 4).
3. A strait between two landmasses where neither side has a town: no ferry — test in Task 9.
4. Settlement pictures at the map edge or next to the title box: the label must still find a free side or be hidden, never overlap — test on pure label-layout function in Task 7.
5. Mobile first visit with a stored panel preference: the stored preference wins over the "collapsed on mobile" default — test in Task 10.

---

## Part 1 — Art direction

### Task 1: Terrain raster — less hillshade, vignette, coast shadow, near-shore sea

**Files:**
- Modify: `src/render/style.ts` (new `MapStyle` fields), `src/render/terrain.ts` (`windowFields`, `rasterTerrain`)
- Test: `tests/art.test.ts` (new)

**Interfaces:**
- Produces: `MapStyle.vignette: number` (edge darkening 0…1), `MapStyle.coastShadow: number` (inner-land shadow strength), `MapStyle.shoreTint: number` (near-shore sea darkening); `TerrainFields.coast: Float32Array` (distance to shoreline in cells, signed: + land, − sea, clamped to ±8).

- [ ] Step 1: tests in `tests/art.test.ts` using `rasterTerrain` on `generateWorld({seed:'ember-vale-5894', …medium})` at scale 2:
  - `hillshade is subtle`: `VINTAGE.hillshade <= 0.1`, `VIVID.hillshade <= 0.25`, and the luminance spread (p95−p5) of land pixels in the highest 5% of cells is < 0.6× the spread produced with the old values (0.45 / 0.9).
  - `sea is a little darker right by the shore`: mean luminance of sea pixels 1–2 cells offshore < mean of sea pixels 6–8 cells offshore (both themes).
  - `land is shadowed just inside the coast`: land pixels 0–1 cell inside are darker than 3–5 cells inside.
  - `map edge is vignetted`: mean luminance of the outer 3% border band < centre band by ≥ 4%.
- [ ] Step 2: run `npx vitest run tests/art.test.ts` → FAIL.
- [ ] Step 3: implement. Hillshade 0.08 (Vintage) / 0.22 (Vivid). `coast` field by two chamfer passes over `hydro.water` (ocean+lake vs land). Raster: `k *= 1 - coastShadow * smoothstep(1.6, 0, coast)` on land; sea `k *= 1 - shoreTint * smoothstep(3, 0.5, -coast)`; vignette on normalized distance to the map edge `k *= 1 - vignette * (1 - smoothstep(0, 0.12, edgeDist))²`. Vivid sea gradient flattened and desaturated (shallow `#5e9fbe`, deep `#2c5f8a`). Paper stains in Vintage stronger (stain ×1.5).
- [ ] Step 4: tests pass; `npm test`, `npm run typecheck` clean.
- [ ] Step 5: commit "Hand-drawn ground: subtle hillshade, coast shadow, vignette", push, deploy.

### Task 2: Stipple and slope hatching sprites

**Files:**
- Modify: `src/render/glyphs.ts` (kinds `stipple`, `hatch`), `src/render/sprites.ts` (draw them), `src/render/symbols.ts` (placement), `src/render/style.ts` (`SymbolStyle.stipple`)
- Test: `tests/symbols.test.ts`

**Interfaces:**
- Produces: glyph kinds `'stipple'` (4 variants: cluster of 5–9 dots in a 1.4×1 box) and `'hatch'` (4 variants: 3–5 short parallel strokes falling to the south-east, 1.6×1.1 box); `Symbols.stats.stipple: number[]`, `stats.hatch: number[]` per LOD.

- [ ] Step 1: tests: `hatching sits on slopes facing away from the light` (every hatch instance stands on a land cell whose NW-light shade < 0 and height between 0.08 and `MOUNTAIN_LEVEL`); `stipple dots the open ground, more in deserts` (stipple per desert cell > 2× per grassland cell; none in water, none inside forest cells); `marks never in LOD 0` (stats.stipple[0] === 0 and stats.hatch[0] === 0), counts grow LOD1 < LOD2.
- [ ] Step 2: run → FAIL.
- [ ] Step 3: implement placement inside `placeLod` for LOD ≥ 1 on the existing hex grid (one roll each); draw sprites with `sym.hatch` / `sym.stipple` ink at ~0.55 alpha.
- [ ] Step 4: tests pass; full suite.
- [ ] Step 5: commit, push, deploy.

### Task 3: Continuous ranges and stepped foothills

**Files:** Modify `src/render/symbols.ts`. Test `tests/symbols.test.ts`.

**Interfaces:** Produces `stats.foothills: number`.

- [ ] Step 1: tests: `no lone mountains` (each big glyph at LOD 2 has another big glyph within 1.3× its width); `foothills step down from every range` (for ≥ 80% of mountain glyphs on the outer edge of a range, a hill glyph lies within 6 cells downhill); `foothills get smaller away from the range` (mean hill scale for cells with height in the upper third of [HILL_LEVEL, MOUNTAIN_LEVEL] > mean in the lower third).
- [ ] Step 2: run → FAIL.
- [ ] Step 3: implement: connected high-ground components (h > MOUNTAIN_LEVEL) smaller than 14 cells become hills; foothill rows on every row (not every 4th) in a band below MOUNTAIN_LEVEL with scale 0.6 + 0.7·t and spacing shrinking with t; keep the existing row-reveal rule.
- [ ] Step 4: tests pass (including the existing range-coverage test).
- [ ] Step 5: commit, push, deploy.

### Task 4: Solid woods with an edge; muted Vivid greens

**Files:**
- Modify: `src/render/symbols.ts` (export `forestOutline(world): Float32Array[]` polylines), `src/render/build.ts` (carry outline data), `src/render/renderer.ts` (fill + edge stroke before symbols), `src/render/style.ts` (`SymbolStyle.canopy: { fill: string; edge: string }`, Vivid tree colours)
- Test: `tests/symbols.test.ts`, `tests/art.test.ts`

**Interfaces:**
- Produces: `forestOutline(world: World): Float32Array[]` (closed polylines in cells, from marching squares on the 2×-blurred forest mask at 0.5, using `render/contours.ts`); `BuildResult.forest: Float32Array[]`.

- [ ] Step 1: tests: `every big wood has an outline` (each forest component ≥ 30 cells has its centroid inside some outline); `woods are closed inside` (LOD 1: ≥ 0.8 trees per (spacing²) inside cells ≥ 2.5 from the edge); `single trees only at the edge` (trees outside the forest mask lie within 3 cells of it); `outline follows a biome edit` (paint a 20×20 forest square with `biomeOverride`, re-derive, the new outline contains its centre); `vivid woods are muted` (HSL saturation of every Vivid tree colour ≤ 0.45).
- [ ] Step 2: run → FAIL.
- [ ] Step 3: implement: interior trees no longer skipped by the edge roll (roll threshold 1 inside d ≥ 2.5); canopy fill under trees at alpha 0.85 with a scalloped edge stroke (`setLineDash` off, lineWidth 0.25 cells, `canopy.edge` ink). Vivid tree palettes: conifer `['#7f9a6a','#4f6e4a','#2e4433']`, broadleaf `['#a9b97a','#77905a','#4b6440']`, jungle `['#8fa86b','#5b7c4b','#344f35']`, acacia `['#b8b47a','#8f8c58','#625f3c']`.
- [ ] Step 4: tests pass; full suite.
- [ ] Step 5: commit, push, deploy.

### Task 5: Coastline ink, layered ripples, line hierarchy, roads ≠ borders

**Files:** Modify `src/render/style.ts`, `src/render/vectors.ts` (ripple count/offsets), `src/render/renderer.ts` (border band + road casing). Test `tests/art.test.ts`.

**Interfaces:** Produces `MapStyle.political.border: { color; width; dash; band: string; bandWidth: number }` (a wide soft band under the dashed border line); `MapStyle.roads.dash: number[]`.

- [ ] Step 1: tests: `coast is heavy ink` (Vintage coast width ≥ 0.75, Vivid ≥ 0.55; coast colour luminance < 0.2); `3–4 ripple lines` (`ripples.count` in [3,4] both themes, and `buildVectorData` returns that many ripple paths); `roads and borders differ` (for each theme: colour distance between `roads.color` and `political.border.color` ≥ 120 in RGB, the road dash has 2 entries and the border dash ≥ 4 (dash-dot), and the border has a band wider than 3× the road width).
- [ ] Step 2: run → FAIL.
- [ ] Step 3: implement. Vintage roads red-ochre `#a8432c` short dashes; borders dark sepia dash-dot over a translucent kingdom-colour band. Vivid roads `#b03a2a`, borders near-black dash-dot `rgba(30,30,40,0.85)` over the band. Coast Vintage `#2a1a0e` 0.8, Vivid `#14202c` 0.6. Ripples 4 (Vintage) / 3 (Vivid), alpha stepping 1, 0.7, 0.45, 0.25.
- [ ] Step 4: tests pass.
- [ ] Step 5: commit, push, deploy.

### Task 6: Part 1 review — screenshots, fps, README

- [ ] Run `scratch/v7.cjs` into `scratch/v8/p1-rN/` (≤ 3 rounds), adjust values only.
- [ ] fps on Huge: baseline from a worktree of `151d9ac` and after; settle redraw time from `renderer.lastDrawMs` if present, else a timed `drawFull` loop.
- [ ] README "Map dressing" section updated; commit, push, deploy; send before/after images.

## Part 2 — Settlements, bridges, landmarks

### Task 7: Settlement pictures that grow with zoom

**Files:**
- Modify: `src/render/sprites-places.ts` (new drawings), `src/render/glyphs.ts` (variants: castle 4, walled 4, village 5, new `pier` 2), `src/render/labels.ts` (sizing, variant pick, label sides), `src/render/renderer.ts` (keep-out radius)
- Test: `tests/places.test.ts`

**Interfaces:**
- Produces: `settlementUnit(kind: SettlementKind, zoomRatio: number, ui: number): number` (px per glyph unit; capital > town > village at every zoom; capital box width at zoomRatio 6 between 60·ui and 90·ui); `pickVariant(seed: string, id: number, n: number): number` (hash, not `id % n`); `labelSpot(icon: Box, text: {w:number;h:number}, avoid: Box[], bounds?: Box): Box | null` (pure, tries right, left, above, below).

- [ ] Step 1: tests: sizes as above at zoomRatio 1, 2.5, 6; `neighbouring settlements get different pictures` (over the test map's villages, ≥ 3 distinct variants among any 10); `labels never touch the picture` (`labelSpot` result never overlaps the icon box or any avoid box; returns null when boxed in on all sides); `ports have a pier facing the water` (glyph ids exist for `pier`, and `portSide(world, s)` returns the side whose neighbour cell is water).
- [ ] Step 2: run → FAIL.
- [ ] Step 3: implement drawings: castle = keep + 2–4 round towers with conical roofs and pennants, ringed by 5–8 houses; walled = curtain wall arc with gate + 1–2 towers + 4–6 houses; village = 2–4 gable houses at varied angles; pier = planks into water + anchor. Colours from `sym.town` (Vintage sepia ink; Vivid black ink, roofs red/brown alternating, walls grey/cream). Unit grows `∝ zoomRatio^0.75` clamped; keep-out radius for trees/mountains = 1.25 × picture box.
- [ ] Step 4: tests pass.
- [ ] Step 5: commit, push, deploy.

### Task 8: Landmarks — windmills, churches, lone towers, ruins

**Files:** Create `src/render/landmarks.ts`; modify `src/render/glyphs.ts` (kinds `windmill` 2, `church` 2, `tower` 2, `ruin` 3), `src/render/sprites-places.ts`, `src/render/build.ts`, `src/render/renderer.ts`. Test `tests/places.test.ts`.

**Interfaces:**
- Produces: `interface Landmark { x: number; y: number; kind: 'windmill' | 'church' | 'tower' | 'ruin'; variant: number }`; `buildLandmarks(world: World): Landmark[]`.

- [ ] Step 1: tests: deterministic; ≥ 1 of each kind on the test map; windmills only on grassland/steppe/savanna below height 0.2; churches within 6 cells of a town; nothing within 2.5 cells of a settlement or on water; total ≤ settlements × 0.6.
- [ ] Step 2: run → FAIL.
- [ ] Step 3: implement with a seeded rng fork `landmarks`; draw in `drawSymbols` order (sorted by y) at LOD ≥ 1, skipped when covering keep-out boxes.
- [ ] Step 4: tests pass.
- [ ] Step 5: commit, push, deploy.

### Task 9: Stone/wood bridges and ferries

**Files:** Modify `src/gen/roads.ts`, `src/render/renderer.ts`, `src/render/glyphs.ts` (`ferry` boat 1). Test `tests/places.test.ts`.

**Interfaces:**
- Produces: `Bridge.stone: boolean` (river flux at the crossing ≥ 4× river threshold), `Bridge.span: number` (cells); `interface Ferry { x0; y0; x1; y1: number }`; `Roads.ferries: Ferry[]`.

- [ ] Step 1: tests: `big rivers get stone bridges` (some stone and some wooden on the test map; every stone bridge's flux ≥ every wooden one's on the same river); `ferries cross narrow water only` (each ferry: length ≤ 8 cells, both ends on land of different landmasses, every sample point between is water, each end within 1.5 cells of a road); `no ferry without towns` (landmasses with no hub get no ferry end).
- [ ] Step 2: run → FAIL.
- [ ] Step 3: implement: after the per-landmass MST, BFS over water from each hub-bearing landmass's coast (max 8 steps) to find the shortest strait per landmass pair; link the cheaper of each pair into a spanning tree over landmasses; A* from each end to the nearest hub on its side as a major road. Draw ferries as a dotted line plus a small boat glyph at the middle; stone bridge = arch with parapets, wooden = planks + rails (existing).
- [ ] Step 4: tests pass.
- [ ] Step 5: commit, push, deploy.

### Task 10 (Part 2 review): screenshots ≤ 3 rounds, fps, README, send before/after.

## Part 3 — Polish

### Task 11: Mobile panel, style in URL, village labels, scale box, label recheck

**Files:** `src/main.ts`, `src/render/labels.ts`, `src/render/renderer.ts` (`fitZoom` bottom inset), `src/styles.css`. Test `tests/ui-url.test.ts` (new, pure helpers moved to `src/ui/url.ts`).

**Interfaces:**
- Produces (`src/ui/url.ts`): `writeHash(p: MapParams, style: string): string`; `readHash(hash: string): { params: MapParams | null; style: string | null }`; `initialPanelOpen(stored: string | null, viewportWidth: number): boolean` (stored wins; else open only when width > 640).

- [ ] Step 1: tests: hash round-trip including `style=vivid`; unknown style → null; `initialPanelOpen(null, 390) === false`, `(null, 1400) === true`, `('1', 390) === true`; village label font ≥ 12·ui (from an exported `LABEL_SIZE` table).
- [ ] Step 2: run → FAIL.
- [ ] Step 3: implement; `fitZoom` reserves the status bar height (36 px) at the bottom; villages still skipped when no label spot is free (already) and their picture is hidden too if its label cannot be placed at zoomRatio < 3.
- [ ] Step 4: Playwright check: scale box rect and `#status` rect do not intersect at 1400×900 and 390×844; label boxes from `renderer.placed` / `placedFeatures` have no pairwise overlaps in both themes.
- [ ] Step 5: commit, push, deploy; final screenshots and Thai summary.
