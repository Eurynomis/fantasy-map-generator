# Sketch Continent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Sketch tool: draw a rough outline (optionally mountain spines first) and get a natural landmass, or cut sea, as one undoable, deterministic edit.

**Architecture:** A pure module `gen/sketch.ts` turns an outline into heights blended into the map (signed distance field → noise-warped coast → inland-weighted ridged noise + spines). The tool sends the shape to the worker, which applies it, re-derives the world and returns a normal build. Settlements on new land are placed by a restricted run of the existing placement code.

**Tech Stack:** TypeScript, Canvas 2D, Vitest, Playwright for screenshots.

**Spec:** `docs/superpowers/specs/2026-12-02-sketch-continent-design.md`

## Global Constraints

- Test shapes: triangle, circle, C shape; on a Blank map and on `ember-vale-5894` (Medium); both themes.
- Pan/zoom fps unchanged (Huge, three gestures); all heavy work in the worker.
- Each new test is shown to fail with the code it guards broken.
- At most 3 screenshot rounds; before/after images sent.

## Review Focus

1. A shape drawn partly off the map: clipped to the map, no errors — test in Task 1.
2. A tiny or self-crossing scribble: becomes a small island or nothing, never an exception — test in Task 1.
3. Cut mode across a town: the town is removed, its realm stays valid — test in Task 3.
4. Undo after a sketch restores heights, biomes and towns exactly — test in Task 2.
5. Two overlapping Add sketches: the second never lowers land the first made — test in Task 1.

---

### Task 1: `gen/sketch.ts` — outline to heights

**Files:** Create `src/gen/sketch.ts`; Test `tests/sketch.test.ts`.

**Interfaces — Produces:**
`interface Sketch { points: [number, number][]; mode: 'add' | 'cut'; roughness: number; spines: [number, number][][] }`
`applySketch(heights: Float32Array, W: number, H: number, sketch: Sketch, seed: string): Rect | null` (mutates heights; returns the changed cells or null for a degenerate shape).

- [ ] Step 1: tests on a blank 288×192 world:
  - `fills the drawn shape with land` — triangle, circle, C: ≥ 85% of cells ≥ 3 cells inside the outline are land; ≤ 3% of cells ≥ 6 cells outside are land.
  - `makes a natural coast` — roughness 0.6: shoreline length ≥ 1.2 × polygon perimeter; roughness 0: ≤ 1.1 ×.
  - `puts mountains inland` — mean height of land ≥ 8 cells from the shore > 2 × mean of land ≤ 2 cells from it; max height > 0.45 for a shape ≥ 120 cells across.
  - `follows a drawn spine` — mean height within 2 cells of the spine > 1.5 × mean elsewhere inside.
  - `cuts sea` — cut circle on generated land: ≥ 85% of inner cells water afterwards.
  - `same input, same land`; `off-map and scribbles don't throw`; `a second Add never lowers land`.
- [ ] Step 2: run → FAIL. Step 3: implement (algorithm in the spec). Step 4: PASS. Step 5: commit, push.

### Task 2: Worker job, undo, rederive

**Files:** Modify `src/worker/protocol.ts`, `src/worker/world.worker.ts`, `src/worker/client.ts`, `src/edit/history.ts` (no change expected: heights + political are already in the diff), `src/main.ts`. Test `tests/sketch.test.ts`.

**Interfaces — Produces:** worker op `{ op: 'sketch'; world; sketch; styleId; mode }` → build; `sketchWorld(world, sketch): World` (apply + rederive + towns on new land).

- [ ] Tests: `one sketch is one undo step` (MapDoc begin → sketch → commit; undo restores heights byte for byte and settlement list; redo re-applies identically). Fail first, implement, pass, commit.

### Task 3: Towns and realms on the new land

**Files:** Modify `src/gen/political.ts` (`placeSettlementsIn(input, region: Uint8Array, existing: Political, seed)`), `src/gen/sketch.ts`. Test `tests/sketch.test.ts`.

- [ ] Tests: `existing towns stay` (all ids on remaining land kept, names unchanged); `new land gets towns` (a 120-cell circle on a blank map gets ≥ 1 capital and ≥ 3 settlements); `cut removes drowned towns` (no settlement on water; every kingdom capital id valid or -1).

### Task 4: Tool, options bar, previews

**Files:** Modify `src/ui/tools.ts` (`sketch` tool, freehand stroke, spine strokes, dashed previews), `src/main.ts` (options: mode, roughness slider, spine toggle, clear), `index.html`/`styles.css` if needed; README.

- [ ] Playwright: draw triangle, circle, C on Blank and Generated (both themes) → screenshots; undo/redo once each; fps check. ≤ 3 rounds; send before/after.
