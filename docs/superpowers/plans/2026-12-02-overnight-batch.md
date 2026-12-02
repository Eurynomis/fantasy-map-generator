# Overnight batch plan (Tasks 1–4)

> The user skipped plan approval for this batch: written and started straight away. Decisions made
> on the user's behalf are listed under **Rulings** and repeated in the final summary.

**Order:** 1 → 2 → 3 → 4, with commit + push + deploy at the end of each task. A task that gets stuck
is noted and skipped.

**Global constraints (CLAUDE.md):** both themes; tests for every feature, each shown failing on broken
code; pan/zoom fps on Huge measured before/after any drawing change; ≤ 3 screenshot rounds per task with
before/after images; README updated; heavy work in the worker or cached; new user data in undo history
and in the project file.

---

## Task 1 — Level tool (+ check 1.2–1.5)

**Files:** `src/edit/terrain-tools.ts` (`LevelStroke`), `src/ui/tools.ts` (tool `level`, key `E`,
eyedropper), `tests/edit-render.test.ts`, README.

- `LevelStroke(heights, W, H, radius, strength, target, water, lakeLevel)`: per cell the stroke keeps
  its starting height `b` and a progress `p = max(p, falloff·k(strength))`; `h = b + (target − b)·p`.
  Cells above the target come down to it, cells below go up to it; nothing ever crosses the target, so the
  tool cannot dig a pit. Lake cells start from their water level (as Raise does).
- Target: **Alt+click** or the **Pick height** button (next click samples); dragging without a target
  levels to the height where the drag starts. Sampling water is refused with a toast.
- Options bar: Size, Strength, the target as metres (`METERS_PER_UNIT_LAND`) and a swatch of the map
  colour at the sampled cell.
- Commit through `commitTerrain` (worker re-derive) so mountains, hills and their glyphs go.
- Tests: (a) a mountain levelled to the plain round it → no lake cells there, no mountain/hill glyphs
  there, every height ≥ target − ε; (b) levelling up never overshoots the target.
- 1.2–1.5: already shipped (`placeholderWorld` + two-step worker build; Vivid ripples; `realmLines`;
  `labelSize`); re-check in the app and report.

## Task 2 — ¾-view settlements, forts, culture roofs

**Reference:** `docs/references/town-style.md` + `town-style.png`.

**Files:** `src/render/sprites-places.ts` (new painters), `src/render/glyphs.ts` (kinds/variants),
`src/render/style.ts` (roof palettes per culture, both themes), `src/gen/political.ts` (forts),
`src/render/labels.ts` (draw sorted by y, fort labels), tests in `tests/places.test.ts`.

- A small ¾ drawing kit: `box` (front face + shaded side + top band), `roundTower` (cylinder +
  cone split light/dark), `house` (walls + pitched roof with lit/shaded slope), `wallRun` (with
  battlements), `groundShadow`. Light from the upper left, dark warm outline.
- Capital: polygonal curtain wall with 6–8 round towers, gatehouse, round keep, halls (4 variants).
  Town: 5–8 houses round a central tower (4 variants). Village: 3–5 houses (5 variants). Fort: grey keep,
  4 square corner towers, small red spires (3 variants). Pieces sorted back to front inside each sprite.
- Roof colour: culture → palette (red, purple/slate, blue, brown …); the atlas keys sprites by
  (kind, variant, roof). Vintage = muted wash; Vivid = saturated.
- Forts: new `Settlement.kind = 'fort'`, placed by generation on border cells with high travel cost
  (mountain passes) or on long borders far from towns; at most ~1 per realm pair; no territory of their
  own; editable like other settlements (rename, move, delete; add via the City tool's chips).
  Project files migrate (old files have no forts; nothing to change).
- Settlements drawn in y order. Scale unchanged (`render/scale.ts`).
- Tests: forts exist on a seed, sit on/near a border or pass, not on water; sprites differ by culture
  roof colour; variant pick stable; back-to-front order of settlement drawing; fail-first.

## Task 3 — Worldbuilding

**Files:** new `src/gen/annotations.ts` (types + pure helpers), `src/render/annotations.ts`
(drawing), `src/ui/annotate.ts` (tools), `src/edit/history.ts`, `src/io/project.ts`, `src/main.ts`,
`index.html`, styles, tests `tests/annotations.test.ts`.

- `world.notes = { pins: Pin[], texts: AreaText[] }` (source data: undo meta + project file + export).
  `Pin { id, kind: ruins|cave|tower|battlefield|temple, x, y, name, note }`.
  `AreaText { id, text, points (curve), size }`.
- Grid overlay: square or hex, size in km (`KM_PER_CELL`), layer toggle + settings saved with the
  project (`world.grid`). Drawn in screen space from the camera (cheap: lines only, culled).
- Measure tool: multi-point path, total km, travel time on foot (30 km/day), horse (60), ship (120 over
  water); Esc/double-click finishes; not saved (a tool, not map data).
- Legend: corner box listing the symbols present (settlement kinds, fort, roads, borders, pins), toggle
  in Layers; avoided by labels like the compass.
- Pins: tool `pin` (place, drag, delete in the card), inspector card with name/note; icons drawn as sprites.
- Free text: tool `text`: drag a curve, type the name; drawn with the curved-label code.
- All in PNG export (they draw in `drawMap`/`drawOverlay`, which export uses).
- Tests: undo/redo of each note kind; project round-trip; grid geometry; travel time maths; legend
  lists what is on the map.

## Task 4 — UI redesign

Use `frontend-design` (+ `design:design-critique` after).
- Theme: parchment/ink palette, readable sans for UI with a display serif for headings.
- Toolbar grouped (terrain / water / climate / settlements & realms / worldbuilding) with group labels;
  each tool: name, hover description, shortcut.
- Options bar: every value labelled with a short explanation.
- Left panel: collapsible sections; advanced generation options folded away.
- `?` button → help dialog with all shortcuts; first-run guide (3–4 steps, skippable, remembered).
- Mobile: tools in a scrollable bar, 44 px targets, panel as a sheet.

## Rulings (decisions taken on the user's behalf)

Kept in the final summary; added to as work goes on.

- **Task 1:** the Level tool's key is **E** (L, the obvious letter, was already Lower). A drag with
  nothing picked levels to the height where it starts. Picking on water is refused (toast). When the
  levelled ground ends up below the ground round it (a closed bowl), a narrow outlet is cut through the
  lowest point of the rim, so the water drains out as a river and no lake forms; the flat itself is left
  at the target.
- **Task 2:** roof colours by culture: imperial/eastern → red, sylvan/dark → purple slate,
  nordic/dwarven → blue slate, saxon/desert/unclaimed → brown. A quarter of town roofs and 40% of village
  roofs use a second colour (brown, or red for brown realms) for variety. Forts: one per pair of
  neighbouring realms at the cheapest crossing between their capitals (two on a border longer than 140
  cells × size), never within 6 cells of a settlement or 24 of another fort, named "Fort …", connected by
  minor roads, never chosen as a realm's new seat while it has a town or village. On small maps, where
  realms often don't touch, there may be no forts. The pictures are drawn into the sprite sheet on demand
  and in idle time, as drawing all ¾ pictures at once cost up to 160 ms.
- **Task 3:** keys **P** (pin), **T** (area name), **U** (ruler; R and M were taken). Travel speeds:
  foot 30 km/day, horse 60, ship 150, with a 10-hour travelling day. Hex size is measured across the flat
  sides (wargame convention), pointy-top hexes. The grid and the legend are map data (undoable, saved,
  exported); the ruler is a tool and is not saved. The legend goes in the corner the title, compass and
  scale bar leave free and is drawn over everything; it can cover a pin or area name the user put in that
  corner. Area names are drawn first and every other name makes way for them. Pins keep their exact spot;
  their names try right, left, above, below. A new **Map notes** panel section holds grid and legend
  (Task 4 may move it). Also fixed: tool shortcuts were ignored while a checkbox had focus.
- **Task 4:** design tokens: leather chrome (#221c16, rule #463a2d, vellum text #efe4cf, brass #d4a24c)
  and vellum slips for everything lying on the map (options card, tooltips, inspector, help, tour);
  Alegreya Sans (self-hosted via @fontsource) for the UI in sentence case, Cinzel only for the wordmark.
  Tools moved from a wrapping top strip to a two-column rail on the map's left (the map is fitted beside
  it); group names: Terrain, Water, Climate, Settlements, Worldbuilding. Panel sections renamed for what
  people do: World, Realms, Look (was Style), Grid and legend, Layers, Save and export; advanced settings
  under "More options" (water, continents, rivers, auto lakes; kingdoms, settlements; heightmap export).
  Tour: 4 steps, shown once after the first map appears; finishing, skipping or Esc ends it for good;
  it can be replayed from the help. The options card folds by clicking its title (asked for by the design
  critique, for phones). Panel buttons renamed: "Generate a world", "Start from a blank sea".
