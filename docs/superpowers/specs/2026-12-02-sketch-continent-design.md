# Sketch continent — design

Date: 2026-12-02. Status: proposed, waiting for the user's review.

## Intent

Draw a rough outline and get a finished landmass inside it: a triangle drawn by hand becomes a
triangular continent with mountains, rivers, lakes and woods, with a natural coastline (bays and capes),
not the literal line that was drawn. Several shapes per map, on a blank map or over a generated one.

## Goals

- New toolbar tool **Sketch** (key `K`): freehand drag; on release the shape closes itself and is built.
- Options bar: **Add land / Cut to sea**, **Coast roughness** slider, **Mountain spine** (draw spine lines
  first; the next outline puts its main range along them), **Clear spines**.
- Inside the shape the terrain is made with the same noise family as Generate (fBm detail, ridged
  mountains), with mountains biased away from the coast; then the existing re-derive runs climate,
  rivers, lakes and biomes, so everything downstream (glyphs, roads, names) follows.
- Cut mode turns the shape into sea with a noisy shore (bays, inland seas).
- One sketch = one undo step. Same seed + same shape + same options = same result.
- Both themes; nothing special per theme (it is terrain).

## Non-goals

- Editing a shape after it is built (redraw instead; undo is one step).
- Smooth vector shapes / snapping / polygon point editing.

## Constraints

- No pan/zoom slowdown: the build runs in the Web Worker (same path as other terrain edits).
- Labels never covered (unchanged machinery).
- Tests per feature, each shown to fail on broken code.

## Approaches considered

1. **Mask-blend into the current heightmap (recommended).** Rasterise the outline to a signed distance
   field, warp it with noise for the coastline, build heights inside from noise + distance-to-coast (+ spines),
   and blend with the existing heights (max for Add, min for Cut). Only the shape's area changes; works on
   blank and generated maps; deterministic; fast (one pass over the shape's bounding box).
2. Regenerate the whole world with the sketch as a continent mask. Simple, but redraws land outside the
   shape too, so it cannot be used on an existing map.
3. Automate the Raise brush along the shape. No natural coastline or mountain structure; poor result.

## The design (approach 1)

`gen/sketch.ts` (pure, runs in the worker):

1. **Distance field.** Polygon (cells) → signed distance `d` (+ inside) over its bounding box + margin.
2. **Coastline.** Sample `d` at a domain-warped position (fBm, amplitude ∝ roughness × shape size) and add
   fBm detail; the shore is where the warped value crosses 0. Roughness 0 keeps the drawn line smooth.
3. **Heights inside.** Coastal plains rise gently with distance from the shore; ridged noise is weighted
   by an "inland" factor (0 at the coast, 1 deep inside), so ranges sit inland. Peaks are scaled with the
   shape's size (a small island gets hills, a big continent real mountains).
4. **Spines.** Each pending spine line adds a ridge profile around it (noisy, highest along the line,
   inside the shape only); the generic ridged noise is lowered there so the spine is the main range.
5. **Blend.** Add: `h = max(old, new)` inside the warped shape, with a short shelf outside.
   Cut: inside, `h = min(old, sea floor)` with a shelf, so bays and inland seas get depth.
6. **Seed.** Hash of map seed, rounded points, mode, roughness and spines.

Then the normal re-derive (climate → hydrology → biomes) runs in the worker, as for any terrain edit.

## Open question for the user: towns and realms after a sketch

- **Recommended:** keep every existing town and realm; towns whose land became sea are removed; the
  new land gets its own settlements placed by the normal suitability rules, and a new realm when it is
  big enough and far from others (otherwise neighbouring realms extend over it). *Re-roll realms*
  stays available to redo everything.
- Alternative: re-roll all towns and realms after every sketch (simpler, but wipes hand edits and
  renames elsewhere on the map).
