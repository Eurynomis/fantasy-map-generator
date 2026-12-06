import { B } from '../gen/biomes';
import type { World } from '../gen/world';
import { deltaE, gradient, hexToRgb, mix, type RGB } from './color';

export type LandColoring = 'biome' | 'height';

/** Everything that changes between map styles. */
/** Colours of the hand-drawn glyphs (see sprites.ts). Light comes from the north-west. */
export interface SymbolStyle {
  /** Outlines of mountains and hills. */
  ink: string;
  /** Hatching and fine pen detail. */
  hatch: string;
  /** Lit rock, top and foot (opaque: mountains hide the ground behind them). */
  paper: string;
  paperLow: string;
  /** Wash over the shaded east faces. */
  rockShade: string;
  snow: string;
  snowShade: string;
  snowHatch: string;
  /** Foliage: [light, mid, dark]. */
  trees: Record<'conifer' | 'broadleaf' | 'jungle' | 'acacia', readonly [string, string, string]>;
  treeInk: string;
  /** Wash filled under the trees inside each wood's outline, and its offset shadow. */
  canopy: { fill: string; shade: string };
  trunk: string;
  /** Watercolour edge darkening inside foliage. */
  edge: string;
  /** Watercolour bleed past the outlines. */
  wash: boolean;
  shadow: string;
  grass: string;
  /** Pen dots on open ground and short hatching on shaded slopes. */
  stipple: string;
  slope: string;
  reed: string;
  water: string;
  /** Settlement pictures. */
  /** Settlement pictures: two wall colours (grey, cream) and two roof colours (red, brown). */
  town: {
    ink: string; wall: string; wall2: string; wallShade: string; roof: string; roofShade: string; roof2: string; roofShade2: string; dark: string;
    /** Roof palettes [lit, shaded] by realm culture: red, purple slate, blue slate, brown. */
    roofs: [string, string][];
    /** Sandstone of castles and town walls, grey stone of forts: [lit, shaded]. */
    castle: [string, string];
    stone: [string, string];
  };
  /** Ships and sea serpents. */
  sea: { hull: string; hullShade: string; sail: string; sailShade: string; flag: string; serpent: string; serpentShade: string; belly: string; wave: string };
}

export interface MapStyle {
  id: string;
  name: string;
  /** Page background around the map. */
  background: string;
  /** Base colour of one land cell (before hillshading). */
  landColor(world: World, cell: number, mode: LandColoring): RGB;
  /** Ocean colour by normalized depth 0 (coast) … 1 (abyss). */
  waterColor(depth: number): RGB;
  lakeColor: RGB;
  /** Hillshade contrast; 0 disables. */
  hillshade: number;
  /** Paper texture strength baked into the raster; 0 disables. */
  paper: number;
  /** Darkening towards the edge of the map, 0…1. */
  vignette: number;
  /** Narrow shadow on the land just inside the shoreline, 0…1. */
  coastShadow: number;
  /** Darker water in a band along the shore, 0…1. */
  shoreTint: number;
  coast: { color: string; width: number };
  /** Concentric lines offshore. */
  ripples: { color: string; width: number; count: number };
  river: { color: string; minWidth: number; maxWidth: number };
  /** Hand-drawn mountain / tree / marsh glyphs. */
  symbols: SymbolStyle | null;
  political: {
    palette: string[];
    fillAlpha: number;
    /** Per palette colour, a factor on every wash strength (realm wash, fief wash, border band): 1 where absent. Evens out colours that show less over the land. */
    gain?: number[];
    /** Strength of the wash in the Fiefs mode (the shades must stay apart, so a little stronger than the realms'). */
    fiefAlpha: number;
    /** Soft inner band along borders. */
    bandAlpha: number;
    bandWidth: number;
    /** Strokes stacked into the band, each narrower than the last: 1 is one flat band, more fade from strong at the border to nothing inside. `bandAlpha` is each stroke's strength. */
    bandLayers?: number;
    border: { color: string; width: number; dash: number[] };
    /** The thin dashed line between the fiefs of one realm. */
    fief: { color: string; width: number; dash: number[] };
  };
  labels: {
    font: string;
    color: string;
    halo: string;
    kingdomColor: string;
    /** Opaque halo behind realm names. */
    kingdomHalo: string;
    kingdomFont: string;
    /** Names of mountain ranges, woods and deserts. */
    land: string;
    /** Names of seas, gulfs and lakes (set in italics). */
    water: string;
    waterHalo: string;
  };
  settlement: { fill: string; stroke: string; capital: string };
  /** Roads: dashed major roads (dash and gap in road widths), dotted minor ones, plank bridges. */
  roads: { color: string; minor: string; bridge: string; casing: string; dash: [number, number] };
  decor: {
    ink: string;
    paper: string;
    accent: string;
    titleFont: string;
    textFont: string;
    frame: 'ornate' | 'simple';
  };
}

export function hexColors(list: Record<number, string>): Record<number, RGB> {
  const out: Record<number, RGB> = {};
  for (const k of Object.keys(list)) out[Number(k)] = hexToRgb(list[Number(k)]);
  return out;
}

const VOLCANIC_ROCK = hexToRgb('#38312e');

/** The glyph colours with dark volcanic rock for mountains and hills (outlines and snow stay). */
export function volcanicSymbols(sym: SymbolStyle): SymbolStyle {
  return { ...sym, paper: '#7a6e66', paperLow: '#4a403b', rockShade: 'rgba(14, 10, 14, 0.5)' };
}

/** Biome colour with altitude cues: beaches, rocky highlands, snowcaps. */
export function biomeLandColor(world: World, c: number, palette: Record<number, RGB>, rock: RGB, snow: RGB, sand: RGB): RGB {
  const h = world.heights[c];
  const b = world.biome[c];
  let col = palette[b] ?? palette[B.GRASSLAND];
  const painted = world.biomeOverride[c] !== 255;
  if (!painted && h < 0.012 && world.climate.coastDist[c] <= 2 && b !== B.WETLAND && b !== B.GLACIER) col = mix(col, sand, 0.7);
  if (world.params.tuning?.volcanic) {
    // Volcanic: highlands turn to dark basalt from lower down, and more completely.
    if (h > 0.34) col = mix(col, VOLCANIC_ROCK, Math.min(0.85, (h - 0.34) * 2.4));
  } else if (h > 0.5) col = mix(col, rock, Math.min(0.6, (h - 0.5) * 2));
  if (h > 0.62 && world.climate.temperature[c] < -2) col = mix(col, snow, Math.min(1, (-2 - world.climate.temperature[c]) / 5));
  return col;
}

// ---------------------------------------------------------------- Vivid

const VIVID_BIOME = hexColors({
  [B.GLACIER]: '#eef4f7',
  [B.TUNDRA]: '#b7bc9c',
  [B.TAIGA]: '#4c7a55',
  [B.STEPPE]: '#c3c27f',
  [B.GRASSLAND]: '#9fc76a',
  [B.TEMPERATE_FOREST]: '#5b9a4b',
  [B.TEMPERATE_RAINFOREST]: '#3c7f4f',
  [B.DESERT]: '#e6d193',
  [B.SAVANNA]: '#cdc46f',
  [B.TROPICAL_FOREST]: '#74ad45',
  [B.RAINFOREST]: '#2d7a3a',
  [B.WETLAND]: '#6d9477',
  [B.ALPINE]: '#9e9488',
});

const vividHeight = gradient([
  [0.0, '#e6d8a3'],
  [0.03, '#9cc77a'],
  [0.16, '#78b061'],
  [0.3, '#a9b768'],
  [0.45, '#c2a56b'],
  [0.62, '#9c7c5c'],
  [0.78, '#8a817c'],
  [0.9, '#f2f2f2'],
]);
// Watercolour sea: nearly even, a little deeper offshore (the shore band is darkened in the raster).
const vividSea = gradient([
  [0.0, '#5d95b2'],
  [0.15, '#5990ae'],
  [0.5, '#5086a6'],
  [1.0, '#4b7fa0'],
]);
const V_ROCK = hexToRgb('#8f8478');
const V_SNOW = hexToRgb('#f4f6f8');
const V_SAND = hexToRgb('#e9dcaa');

export const VIVID: MapStyle = {
  id: 'vivid',
  name: 'Vivid',
  background: '#0f1a26',
  landColor: (world, c, mode) =>
    mode === 'height' ? vividHeight(world.heights[c]) : biomeLandColor(world, c, VIVID_BIOME, V_ROCK, V_SNOW, V_SAND),
  waterColor: (d) => vividSea(d),
  lakeColor: [92, 168, 204],
  hillshade: 0.22,
  paper: 0.45,
  vignette: 0.22,
  coastShadow: 0.12,
  shoreTint: 0.2,
  coast: { color: '#14202c', width: 0.55 },
  // Light lines on the darker shore band read like the white wash of waves.
  ripples: { color: 'rgba(226, 240, 248, 0.62)', width: 0.2, count: 4 },
  river: { color: '#3d8fc4', minWidth: 0.35, maxWidth: 2.6 },
  symbols: {
    ink: '#1d1a17',
    hatch: 'rgba(29, 26, 23, 0.72)',
    paper: '#f4ecd6',
    paperLow: '#e3d6b4',
    rockShade: 'rgba(118, 108, 128, 0.32)',
    snow: '#ffffff',
    snowShade: '#cfdced',
    snowHatch: 'rgba(60, 80, 120, 0.35)',
    trees: {
      // Muted watercolour greens.
      conifer: ['#7f9a6a', '#4f6e4a', '#2e4433'],
      broadleaf: ['#a9b97a', '#77905a', '#4b6440'],
      jungle: ['#8fa86b', '#5b7c4b', '#344f35'],
      acacia: ['#b8b47a', '#8f8c58', '#625f3c'],
    },
    treeInk: '#1b2a17',
    canopy: { fill: '#5f7a4e', shade: 'rgba(20, 38, 24, 0.4)' },
    trunk: '#4a3522',
    edge: 'rgba(20, 60, 20, 0.35)',
    wash: true,
    shadow: 'rgba(25, 45, 20, 0.32)',
    grass: '#3f6a2c',
    stipple: 'rgba(60, 52, 36, 0.55)',
    slope: 'rgba(50, 44, 32, 0.5)',
    reed: '#3c4a2c',
    water: 'rgba(40, 100, 150, 0.6)',
    town: {
      ink: '#14110f', wall: '#cfccc5', wall2: '#efe5c9', wallShade: '#8f8b84', roof: '#b83d2c', roofShade: '#7a2419', roof2: '#8a5634', roofShade2: '#5a361f', dark: '#2e2622',
      roofs: [['#cf4a30', '#7e2617'], ['#7462a8', '#3d3266'], ['#4f7fb4', '#284a73'], ['#a4703f', '#5f3f1e']],
      castle: ['#e2c88f', '#94754a'],
      stone: ['#cfcfca', '#76777c'],
    },
    sea: { hull: '#7a4e2c', hullShade: '#4b2e19', sail: '#f6f1e3', sailShade: '#cfc5ad', flag: '#c0392b', serpent: '#3f9a7c', serpentShade: '#1f5d4b', belly: '#d8d08a', wave: 'rgba(255,255,255,0.85)' },
  },
  political: {
    palette: ['#e6554a', '#3f7fd8', '#f2b233', '#8e5bd0', '#2fb39a', '#e57ab8', '#7cb342', '#ef7d32', '#4cc3e0', '#b08a5a'],
    fillAlpha: 0.22,
    fiefAlpha: 0.42,
    bandAlpha: 0.5,
    bandWidth: 3,
    // Borders: a near-black dash-dot line over a band of the kingdom's colour (roads are red dashes).
    border: { color: 'rgba(28, 26, 36, 0.88)', width: 0.42, dash: [2.2, 0.8, 0.35, 0.8] },
    fief: { color: 'rgba(28, 26, 36, 0.72)', width: 0.28, dash: [0.9, 0.7] },
  },
  labels: {
    font: '"Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif',
    color: '#1d1a16',
    halo: 'rgba(255, 252, 240, 0.85)',
    kingdomColor: 'rgba(30, 16, 10, 0.92)',
    kingdomHalo: 'rgb(252, 248, 236)',
    kingdomFont: 'Cinzel, "Palatino Linotype", Palatino, Georgia, serif',
    land: 'rgba(32, 40, 22, 0.86)',
    water: 'rgba(16, 58, 96, 0.82)',
    waterHalo: 'rgba(230, 244, 252, 0.55)',
  },
  settlement: { fill: '#fdfaf2', stroke: '#2a2118', capital: '#c0392b' },
  roads: { color: '#b8402c', minor: '#a3483a', bridge: '#f3ead2', casing: 'rgba(255, 248, 230, 0.55)', dash: [2.2, 1.9] },
  decor: {
    ink: '#1f2a36',
    paper: 'rgba(250, 247, 238, 0.92)',
    accent: '#c0392b',
    titleFont: 'Cinzel, "Palatino Linotype", Georgia, serif',
    textFont: '"Palatino Linotype", Palatino, Georgia, serif',
    frame: 'simple',
  },
};

// ---------------------------------------------------------------- Vintage parchment

const PARCHMENT_BIOME = hexColors({
  [B.GLACIER]: '#f2ece0',
  [B.TUNDRA]: '#dcd4b6',
  [B.TAIGA]: '#c6c59c',
  [B.STEPPE]: '#e4d5a3',
  [B.GRASSLAND]: '#dfd6a4',
  [B.TEMPERATE_FOREST]: '#cbc89a',
  [B.TEMPERATE_RAINFOREST]: '#bcc093',
  [B.DESERT]: '#efd9a1',
  [B.SAVANNA]: '#e6d39d',
  [B.TROPICAL_FOREST]: '#cbcb96',
  [B.RAINFOREST]: '#b9bd8d',
  [B.WETLAND]: '#c4c3a2',
  [B.ALPINE]: '#d6c9aa',
});
const parchmentHeight = gradient([
  [0.0, '#eadcb2'],
  [0.3, '#e2d2a6'],
  [0.6, '#d3c29c'],
  [0.9, '#efe8d8'],
]);
const parchmentSea = gradient([
  [0.0, '#c9c8a8'],
  [0.15, '#c1c2a5'],
  [0.5, '#b8bca0'],
  [1.0, '#afb59b'],
]);
const P_ROCK = hexToRgb('#cbb999');
const P_SNOW = hexToRgb('#f4efe2');
const P_SAND = hexToRgb('#eedfb0');

/** Hues the land never has (no olive, ochre or brown: those are the grass, the desert and the hills), and saturated enough to stay apart from the parchment. */
const VINTAGE_PALETTE = ['#b83a30', '#3f6db0', '#d6761a', '#7a4a9c', '#37a39b', '#cf4f86', '#9c2f55', '#33489a', '#4f9bbd', '#a35cc0'];

/** The ground of the Vintage map under the realm wash: parchment, grass, steppe, desert, hills and forest. */
export const VINTAGE_LAND: RGB[] = ['#f2ece0', '#dcd4b6', '#c6c59c', '#e4d5a3', '#dfd6a4', '#cbc89a', '#bcc093', '#efd9a1', '#e6d39d', '#c4c3a2', '#d6c9aa', '#e2d2a6', '#d3c29c'].map(hexToRgb);

/**
 * Factors that bring every palette colour's wash to the same visibility. A light, low-chroma colour (orange, teal, pale blue)
 * moves the colour of the ground less than a dark one at the same strength, so it reads paler on the map. Each factor is the
 * ΔE the best colours reach at `alpha` over `land`, divided by this colour's own, kept between 1 and `max`.
 */
export function washGains(palette: string[], alpha: number, land: RGB[], target: number, max: number): number[] {
  return palette.map((hex) => {
    const c = hexToRgb(hex);
    const mean = land.reduce((sum, l) => sum + deltaE(l, mix(l, c, alpha)), 0) / land.length;
    return Math.round(Math.min(max, Math.max(1, target / mean)) * 100) / 100;
  });
}

export const VINTAGE: MapStyle = {
  id: 'vintage',
  name: 'Vintage',
  background: '#241c14',
  landColor: (world, c, mode) =>
    mode === 'height' ? parchmentHeight(world.heights[c]) : biomeLandColor(world, c, PARCHMENT_BIOME, P_ROCK, P_SNOW, P_SAND),
  waterColor: (d) => parchmentSea(d),
  lakeColor: hexToRgb('#bcbc9c'),
  hillshade: 0.08,
  paper: 1.5,
  vignette: 0.3,
  coastShadow: 0.12,
  shoreTint: 0.14,
  coast: { color: '#2a1a0e', width: 0.7 },
  ripples: { color: 'rgba(62, 46, 28, 0.5)', width: 0.2, count: 4 },
  river: { color: '#5e6f74', minWidth: 0.3, maxWidth: 1.9 },
  symbols: {
    ink: '#3b2414',
    hatch: 'rgba(59, 36, 20, 0.78)',
    paper: '#f1e5c3',
    paperLow: '#e2d1a5',
    rockShade: 'rgba(150, 108, 58, 0.25)',
    snow: '#fbf6e8',
    snowShade: '#e4d8bc',
    snowHatch: 'rgba(59, 36, 20, 0.3)',
    trees: {
      conifer: ['#9aa262', '#69733f', '#414a28'],
      broadleaf: ['#d6cd86', '#a9a35a', '#6b6833'],
      jungle: ['#b3b56a', '#7f8744', '#4f592b'],
      acacia: ['#d5c784', '#aa9d60', '#7a6f40'],
    },
    treeInk: '#3b2414',
    canopy: { fill: '#8c874a', shade: 'rgba(60, 42, 18, 0.4)' },
    trunk: '#4a2e18',
    edge: 'rgba(70, 50, 20, 0.3)',
    wash: false,
    shadow: 'rgba(80, 52, 22, 0.3)',
    grass: '#5c4a2a',
    stipple: 'rgba(80, 56, 30, 0.6)',
    slope: 'rgba(70, 46, 24, 0.55)',
    reed: '#4e3e24',
    water: 'rgba(70, 85, 90, 0.55)',
    town: {
      ink: '#3b2414', wall: '#e8dcbc', wall2: '#f3e9cf', wallShade: '#bea47a', roof: '#9b4d33', roofShade: '#6a3020', roof2: '#86643f', roofShade2: '#5c4228', dark: '#4a2e18',
      roofs: [['#a9533a', '#6b3021'], ['#7c6582', '#4a3a52'], ['#62798a', '#3b4c59'], ['#8f6c46', '#5a4129']],
      castle: ['#e9d6a6', '#a98c5e'],
      stone: ['#c9c2b0', '#7d7668'],
    },
    sea: { hull: '#8a6038', hullShade: '#5a3a1e', sail: '#f3e8cc', sailShade: '#cdb98e', flag: '#8e2a1c', serpent: '#9c9562', serpentShade: '#615a35', belly: '#e3d4a2', wave: 'rgba(59, 36, 20, 0.7)' },
  },
  political: {
    // Hues the land never has (no olive, ochre or brown: those are the grass, the desert and the hills),
    // and saturated enough to stay apart from the parchment under the wash.
    palette: VINTAGE_PALETTE,
    fillAlpha: 0.17,
    gain: washGains(VINTAGE_PALETTE, 0.17, VINTAGE_LAND, 12.5, 1.7),
    fiefAlpha: 0.4,
    bandAlpha: 0.17,
    bandWidth: 8,
    bandLayers: 4,
    border: { color: 'rgba(36, 20, 12, 0.95)', width: 0.55, dash: [2.4, 0.8, 0.5, 0.8] },
    fief: { color: 'rgba(66, 40, 22, 0.74)', width: 0.28, dash: [0.9, 0.7] },
  },
  labels: {
    font: '"IM Fell English", Georgia, "Times New Roman", serif',
    color: '#2b1d12',
    halo: 'rgba(238, 226, 192, 0.85)',
    kingdomColor: 'rgba(68, 30, 16, 0.9)',
    kingdomHalo: 'rgb(241, 230, 200)',
    kingdomFont: 'Cinzel, "IM Fell English", Georgia, serif',
    land: 'rgba(66, 38, 20, 0.86)',
    water: 'rgba(48, 62, 66, 0.85)',
    waterHalo: 'rgba(214, 214, 186, 0.5)',
  },
  settlement: { fill: '#efe3c2', stroke: '#2b1d12', capital: '#8e2a1c' },
  roads: { color: '#ad4a2e', minor: '#9a5434', bridge: '#efe2c2', casing: 'rgba(240, 228, 196, 0.5)', dash: [2.2, 1.9] },
  decor: {
    ink: '#3a2a1c',
    paper: 'rgba(240, 228, 196, 0.95)',
    accent: '#8e2a1c',
    titleFont: 'Cinzel, "IM Fell English", Georgia, serif',
    textFont: '"IM Fell English", Georgia, serif',
    frame: 'ornate',
  },
};

export const STYLES: MapStyle[] = [VINTAGE, VIVID];

export function styleById(id: string): MapStyle {
  return STYLES.find((s) => s.id === id) ?? VINTAGE;
}

// ------------------------------------------------------------------ Thai lettering

export type ThaiFontId = 'charmonman' | 'srisakdi' | 'charm' | 'noto-serif-thai' | 'sarabun';

/** Thai faces for names on the map (all embedded, see fonts-th.css). */
export const THAI_FONTS: { id: ThaiFontId; family: string; label: string }[] = [
  { id: 'charmonman', family: 'Charmonman', label: 'Charmonman' },
  { id: 'srisakdi', family: 'Srisakdi', label: 'Srisakdi' },
  { id: 'charm', family: 'Charm', label: 'Charm' },
  { id: 'noto-serif-thai', family: 'Noto Serif Thai', label: 'Noto Serif Thai' },
  { id: 'sarabun', family: 'Sarabun', label: 'Sarabun' },
];

export const DEFAULT_THAI_FONT: Record<string, ThaiFontId> = { vintage: 'charmonman', vivid: 'noto-serif-thai' };

const FONT_KEYS = [
  ['labels', 'font'],
  ['labels', 'kingdomFont'],
  ['decor', 'titleFont'],
  ['decor', 'textFont'],
] as const;
const baseStacks = new Map<MapStyle, string[]>();
const thaiChoice = new Map<string, ThaiFontId>();

export function thaiFontOf(style: MapStyle): ThaiFontId {
  return thaiChoice.get(style.id) ?? DEFAULT_THAI_FONT[style.id] ?? 'noto-serif-thai';
}

export function thaiFamily(id: ThaiFontId): string {
  return (THAI_FONTS.find((f) => f.id === id) ?? THAI_FONTS[3]).family;
}

/**
 * Choose the Thai face of a theme: its name goes into every font stack of the style, just before the generic
 * family. Latin letters keep the theme's own fonts (they come first); Thai letters, which those lack, fall through
 * to this one. Thai text uses no other stack.
 */
export function setThaiFont(style: MapStyle, id: ThaiFontId): void {
  let base = baseStacks.get(style);
  if (!base) baseStacks.set(style, (base = FONT_KEYS.map(([g, k]) => (style[g] as Record<string, string>)[k])));
  thaiChoice.set(style.id, id);
  const fam = thaiFamily(id);
  FONT_KEYS.forEach(([g, k], i) => {
    (style[g] as Record<string, string>)[k] = base![i].replace(/,\s*(serif|sans-serif)\s*$/, `, "${fam}", $1`);
  });
}

for (const s of STYLES) setThaiFont(s, DEFAULT_THAI_FONT[s.id]);
