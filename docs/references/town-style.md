# Town style reference

Reference image: [`town-style.png`](town-style.png) (supplied by the user on 2026-12-02 for
"3D-looking settlements", Task 2 of the overnight batch). It is **guidance for the look, not a
picture to copy**: no shapes, layouts or names are traced from it.

## What the user asked for (Task 2, verbatim intent)

- 3/4 oblique view: the front face and one side face of every building are visible, roofs have a
  lit slope and a shaded slope, and each building throws a soft shadow on the ground.
- **Capital**: a big castle, a ring of walls, many round towers with conical roofs.
- **Town**: a cluster of houses round a central tower.
- **Village**: 3–5 small houses.
- **Fort** (new kind): grey stone, four corner towers; placed on borders and mountain passes.
- Roof colours follow the realm's culture (red / purple / blue / brown); several variants per rank;
  pieces drawn back to front.
- Both themes (Vintage and Vivid); keep today's size relative to trees and mountains
  (`render/scale.ts`: capital 18 cells, town 12, village 6).

## What the reference shows

**Projection.** Oblique ¾ view from the south, light from the upper left. Walls are drawn as
upright rectangles; the south face is the front (mid tone), the east face is a narrower side in
shade (about 25–35% darker). Ground plans are seen slightly from above, so the top of a wall walk
or a courtyard is visible as a thin flattened band. Nothing is isometric-exact: proportions are
hand-drawn and a little chunky.

**Line.** Every shape has a dark, slightly warm outline (near-black brown, ~1 px at map size,
thicker on the silhouette than inside). Window slits and doors are tiny dark marks; a gate is a dark
arch with a lighter frame. There is no texture beyond a few strokes (stone courses, roof lines).

**Roofs.**
- Round towers: tall cones (height ≈ 1–1.4 × tower width), split down the middle into a light left
  half and a dark right half; a thin highlight line on the lit edge; small overhang wider than the
  tower.
- Houses: pitched roofs with gables facing the viewer or the side; the lit slope faces up-left.
  Some houses have a dormer or chimney.
- Colours in the image: slate blue-purple (capital), terracotta red / orange (towns, villages),
  dusty blue and mauve mixed in. Roofs are clearly more saturated than walls.

**Walls.** Warm sandstone / ochre for the capital and towns; light-to-mid grey stone for forts.
Battlements are a row of small notches on top of wall runs and square towers. Round towers have a
short band of machicolation shadow just under the roof.

**Shadows.** A soft, low-contrast dark patch on the ground to the lower right of each piece
(light from the upper left), not a hard silhouette. It grounds the building on the grass.

**Composition by rank.**
- *Capital* (Eldencrown in the image): a polygonal curtain wall with 6–10 round towers on the ring,
  a gatehouse at the front, a tall keep (round, tallest cone) slightly behind centre, and halls with
  long slate roofs inside. Reads as the largest, densest object on the map.
- *Town* (Erenwald, Brineport): 5–9 houses packed round one tall square or round tower; a short
  piece of wall may join them; ports have buildings stepping down to the water.
- *Village* (Pinehearth, Riverfen, Meadowbell): 3–5 tiny houses in a loose clump, mostly roof
  showing, sometimes a fence or haystack; much smaller than a town.
- *Fort* (Fort Autumnfall, Snowwind, Kadaku): a compact square keep in grey stone with four square
  corner towers with battlements, a gate on the front face, and one or two small red conical spires
  rising from the middle. Forts sit alone: on borders, in passes, in forests.

**Labels.** Names sit just above the picture, never over it (our existing label machinery already
does this).

## How it maps onto our renderer

- Pictures are drawn into the sprite atlas (`render/sprites-places.ts`), so all of this detail
  costs nothing during pan/zoom: one `drawImage` per settlement.
- Variants are picked by a stable hash of the settlement id, so the same seed always gives the
  same picture.
- Roof colour comes from the realm's culture (`gen/names.ts` cultures → a roof palette in
  `render/style.ts`), with a Vintage version (muted, ink-washed) and a Vivid version (saturated).
- Draw order: pieces inside one sprite are painted back (north) to front (south); settlements
  themselves are drawn sorted by y so a southern town overlaps a northern one.
