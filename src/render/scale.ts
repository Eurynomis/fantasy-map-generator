/**
 * One reference scale for every picture on the map, in cells (map units), so
 * everything grows with the zoom at the same rate as the land itself:
 *
 *   capital castle 18 > town 12 > a typical mountain (~8.5) > village 6 ≈ ship 6
 *   > windmill, church (~4–4.6) > tree (2–3.5).
 *
 * Mountains are sized by terrain height in symbols.ts and trees by their level
 * of detail; the numbers here are chosen to sit around them in that order.
 */

/** Width of each settlement picture, in cells. */
export const PLACE_CELLS = { capital: 18, town: 12, village: 6, fort: 9 } as const;

/** Width of a ship and of a sea serpent, in cells. */
export const SEA_CELLS = { ship: 6, serpent: 7 } as const;

/** Glyph box → cells for landmarks (windmill 3.8, church 4.6, ruin 4.6 cells wide). */
export const LANDMARK_SCALE = 2;
