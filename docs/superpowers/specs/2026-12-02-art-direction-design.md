# Art direction pass, settlements and polish — design

Date: 2026-12-02. Approved in conversation ("ตามที่เสนอทุกข้อ"); the user waived a separate review of this doc.

## Intent

The map reads as a flat digital render. The user wants it to look like the two hand-drawn reference
maps: ink linework, painted textures, dense ranges and woods, and towns that are little pictures and the
focal points of the map. Work on seed `ember-vale-5894`, both themes.

## Critique (current state, before)

1. Diffuse hillshade is the most "digital" element: grey/black airbrushed blobs around ranges (Vivid 0.9, Vintage 0.45).
2. Plains are flat colour with grass ticks at an even density (looks like a repeating pattern).
3. Ranges stop abruptly with no foothills; some lone mountains stand on the plains.
4. Woods are separate round trees with ground showing between them and no edge; Vivid greens are saturated ("broccoli").
5. Thin coastline; Vivid sea is a satellite-style bright gradient; Vintage ripples are faint.
6. Towns are tiny (capital ~30 px at 6× zoom; screen-sized, growth capped at 1.6×) and every village looks the same.
7. Vintage roads and borders are both brown dashed lines and are hard to tell apart.
8. No vignette at the map edge.

## Decisions (all as proposed, plus two user additions)

- **A. Hand-drawn texture, hybrid.** Smooth things are baked into the terrain raster in the worker: paper
  stains, edge vignette, a narrow inner-land shadow along the coast, slightly darker near-shore sea.
  Fine detail (stipple, short slope hatching) is world-space sprites from the atlas, like grass, so it
  stays crisp at any zoom.
- **B. Hillshade.** Cut in both themes: Vintage almost none, Vivid about a quarter of today.
- **C. Settlement size.** Pictures grow with zoom in earnest; the capital is the biggest picture on the
  map (about 60–90 px wide at 6× zoom). Villages still hide when zoomed out. Mountains and woods keep a
  larger clearing around towns.
- **D. Ferries.** Roads may cross narrow straits (≤ 8 cells of water) to link towns/capitals on
  different landmasses: a dotted line over the water with a landing on each side.
- **E. Extras.** Windmills, churches/temples, lone towers and ruins, placed deterministically from the
  seed like trees, not editable, in the Symbols layer, kept clear of labels.
- **User addition 1:** Vivid woods use muted watercolour greens, not saturated ones.
- **User addition 2:** roads and borders must be clearly distinct in both themes.

## Constraints

- Pan/zoom must not get slower; measure fps before/after (Huge map, the same three gestures).
- Labels are never covered; settlement labels sit beside the picture, never on the buildings.
- Every change in both Vintage and Vivid.
- New features get tests, and each test is shown to fail when the code it guards is broken.
- At most 3 self-review screenshot rounds per part; send before/after images.
- Push and deploy after each finished sub-part.

## Part 3 (polish, after parts 1–2)

1. Mobile: the control panel starts collapsed on first visit.
2. `style=vintage|vivid` in the URL hash.
3. Village labels a little larger, hidden when they collide.
4. The scale box must not sit under the status bar (bottom right).
5. Re-check label overlaps in both themes.

## Left to the builder

Exact colours, sprite drawings, densities and thresholds, as long as tests and the screenshots agree
with the decisions above.
