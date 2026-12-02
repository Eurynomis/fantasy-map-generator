/**
 * Catalogue of hand-drawn map glyphs. Pure data, shared by the placement code
 * (which picks glyph ids) and the sprite atlas (which draws them once per
 * style and resolution).
 *
 * Every glyph lives in a box `w × h` measured in map cells at scale 1; it is
 * anchored at (`ax`, `ay`), the middle of its base, which is where it stands
 * on the map.
 */

export type GlyphKind =
  | 'mountain'
  | 'mountainSnow'
  | 'hill'
  | 'conifer'
  | 'broadleaf'
  | 'jungle'
  | 'acacia'
  | 'grass'
  | 'reed'
  | 'stipple'
  | 'slope'
  | 'castle'
  | 'walled'
  | 'village'
  | 'fort'
  | 'anchor'
  | 'pier'
  | 'windmill'
  | 'church'
  | 'tower'
  | 'ruin'
  | 'ship'
  | 'serpent';

/**
 * Which atlas a glyph is drawn into: small map glyphs, big ones (mountains and
 * sea decorations, scaled up a lot), and settlement pictures (sized on screen).
 */
export type Sheet = 'small' | 'big' | 'town';

export interface GlyphDef {
  id: number;
  kind: GlyphKind;
  variant: number;
  w: number;
  h: number;
  ax: number;
  ay: number;
  /** Mountains are scaled up a lot, so they get a sharper atlas. */
  big: boolean;
  sheet: Sheet;
}

/** Number of variants of each kind. */
export const VARIANTS: Record<GlyphKind, number> = {
  mountain: 12,
  mountainSnow: 12,
  hill: 5,
  conifer: 6,
  broadleaf: 6,
  jungle: 4,
  acacia: 3,
  grass: 5,
  reed: 3,
  stipple: 4,
  slope: 4,
  // Settlement designs × roof palettes (see sprites-oblique: DESIGNS, ROOF_COUNT).
  castle: 4 * 4,
  walled: 4 * 4,
  village: 5 * 4,
  fort: 3 * 4,
  anchor: 1,
  pier: 2,
  windmill: 2,
  church: 2,
  tower: 2,
  ruin: 3,
  ship: 2,
  serpent: 2,
};

const BOX: Record<GlyphKind, [number, number, number, number]> = {
  // w, h, ax, ay
  mountain: [9, 7.4, 4.5, 7.0],
  mountainSnow: [9, 7.4, 4.5, 7.0],
  hill: [4.2, 1.7, 2.1, 1.45],
  conifer: [1.5, 2.55, 0.75, 2.3],
  broadleaf: [2.0, 2.15, 1.0, 1.95],
  jungle: [2.3, 2.2, 1.15, 2.0],
  acacia: [2.2, 1.6, 1.1, 1.45],
  grass: [1.0, 0.7, 0.5, 0.62],
  reed: [1.1, 1.0, 0.55, 0.88],
  // Pen texture on open ground: a cluster of dots, short hatching on shaded slopes.
  stipple: [1.4, 1.0, 0.7, 0.6],
  slope: [1.6, 1.1, 0.8, 0.7],
  // Settlements: centred on their point (anchor mid-height), sized in screen units.
  castle: [5.4, 4.5, 2.7, 3.0],
  walled: [4.4, 3.1, 2.2, 2.15],
  village: [3.0, 1.9, 1.5, 1.15],
  fort: [3.3, 2.75, 1.65, 1.95],
  anchor: [1.2, 1.3, 0.6, 0.65],
  // A jetty starting at its anchor (left middle) and running out to the right.
  pier: [2.0, 1.0, 0, 0.55],
  // Landmarks out in the country, standing on their base like trees.
  windmill: [1.9, 2.4, 0.95, 2.2],
  church: [2.3, 2.1, 1.05, 1.95],
  tower: [1.0, 2.5, 0.5, 2.35],
  ruin: [2.3, 1.5, 1.15, 1.35],
  // Sea decorations stand on the water line.
  ship: [4.4, 4.4, 2.2, 3.7],
  serpent: [5.6, 2.75, 2.8, 2.2],
};

const SHEET: Partial<Record<GlyphKind, Sheet>> = {
  mountain: 'big',
  mountainSnow: 'big',
  ship: 'big',
  serpent: 'big',
  castle: 'town',
  walled: 'town',
  village: 'town',
  fort: 'town',
  anchor: 'town',
  pier: 'town',
  windmill: 'town',
  church: 'town',
  tower: 'town',
  ruin: 'town',
};

/** Width of a mountain glyph's base at scale 1 (the main peak), in cells. */
export const MOUNTAIN_BASE = 6;

export const GLYPHS: GlyphDef[] = [];
export const GLYPH_IDS = {} as Record<GlyphKind, number[]>;
for (const kind of Object.keys(VARIANTS) as GlyphKind[]) {
  GLYPH_IDS[kind] = [];
  const [w, h, ax, ay] = BOX[kind];
  for (let v = 0; v < VARIANTS[kind]; v++) {
    const id = GLYPHS.length;
    GLYPHS.push({ id, kind, variant: v, w, h, ax, ay, big: kind === 'mountain' || kind === 'mountainSnow', sheet: SHEET[kind] ?? 'small' });
    GLYPH_IDS[kind].push(id);
  }
}

/** Tallest map glyph above its anchor at scale 1 (used to cull by base y). */
export const MAX_RISE = Math.max(...GLYPHS.filter((g) => g.sheet !== 'town' && g.kind !== 'ship' && g.kind !== 'serpent').map((g) => g.ay));
