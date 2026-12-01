import { B } from '../gen/biomes';
import type { World } from '../gen/world';
import { gradient, hexToRgb, mix, type RGB } from './color';

export type LandColoring = 'biome' | 'height';

/** Everything that changes between map styles. */
export interface SymbolStyle {
  mountains: boolean;
  trees: boolean;
  /** Outline colour of mountains, hills and marsh tufts. */
  ink: string;
  /** Outline colour of trees. */
  treeInk: string;
  /** Pen-and-ink strokes on shaded faces. */
  hatch: boolean;
  peak: { lit: string; shade: string; snow: string; snowShade: string };
  hill: { lit: string; shade: string };
  tree: Record<'conifer' | 'broadleaf' | 'jungle' | 'acacia', { lit: string; dark: string }>;
  groundShadow: string;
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
  coast: { color: string; width: number };
  /** Concentric lines offshore. */
  ripples: { color: string; width: number; count: number };
  river: { color: string; minWidth: number; maxWidth: number };
  /** Hand-drawn mountain / tree / marsh glyphs. */
  symbols: SymbolStyle | null;
  political: {
    palette: string[];
    fillAlpha: number;
    /** Soft inner band along borders. */
    bandAlpha: number;
    bandWidth: number;
    border: { color: string; width: number; dash: number[] };
  };
  labels: {
    font: string;
    color: string;
    halo: string;
    kingdomColor: string;
    kingdomFont: string;
  };
  settlement: { fill: string; stroke: string; capital: string };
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

/** Biome colour with altitude cues: beaches, rocky highlands, snowcaps. */
export function biomeLandColor(world: World, c: number, palette: Record<number, RGB>, rock: RGB, snow: RGB, sand: RGB): RGB {
  const h = world.heights[c];
  const b = world.biome[c];
  let col = palette[b] ?? palette[B.GRASSLAND];
  const painted = world.biomeOverride[c] !== 255;
  if (!painted && h < 0.012 && world.climate.coastDist[c] <= 2 && b !== B.WETLAND && b !== B.GLACIER) col = mix(col, sand, 0.7);
  if (h > 0.5) col = mix(col, rock, Math.min(0.6, (h - 0.5) * 2));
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
const vividSea = gradient([
  [0.0, '#7ec3d9'],
  [0.08, '#4f9fc5'],
  [0.3, '#2c6fa4'],
  [1.0, '#173d6e'],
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
  hillshade: 0.9,
  paper: 0,
  coast: { color: 'rgba(20, 40, 60, 0.75)', width: 0.3 },
  ripples: { color: 'rgba(255, 255, 255, 0.22)', width: 0.22, count: 2 },
  river: { color: '#3d8fc4', minWidth: 0.35, maxWidth: 2.6 },
  symbols: {
    mountains: true,
    trees: true,
    ink: 'rgba(45, 32, 30, 0.62)',
    treeInk: 'rgba(12, 42, 24, 0.55)',
    hatch: false,
    peak: { lit: '#c3b296', shade: 'rgba(72, 54, 74, 0.5)', snow: '#ffffff', snowShade: '#b3c4de' },
    hill: { lit: '#aebb74', shade: 'rgba(56, 78, 44, 0.42)' },
    tree: {
      conifer: { lit: '#3f8a50', dark: '#235e3a' },
      broadleaf: { lit: '#63b258', dark: '#3b8240' },
      jungle: { lit: '#2f9d55', dark: '#146a3c' },
      acacia: { lit: '#bcb552', dark: '#807b32' },
    },
    groundShadow: 'rgba(20, 50, 30, 0.28)',
  },
  political: {
    palette: ['#e6554a', '#3f7fd8', '#f2b233', '#8e5bd0', '#2fb39a', '#e57ab8', '#7cb342', '#ef7d32', '#4cc3e0', '#b08a5a'],
    fillAlpha: 0.22,
    bandAlpha: 0.5,
    bandWidth: 3,
    border: { color: 'rgba(40, 20, 20, 0.8)', width: 0.45, dash: [1.6, 0.9] },
  },
  labels: {
    font: '"Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif',
    color: '#1d1a16',
    halo: 'rgba(255, 252, 240, 0.85)',
    kingdomColor: 'rgba(40, 24, 18, 0.72)',
    kingdomFont: 'Cinzel, "Palatino Linotype", Palatino, Georgia, serif',
  },
  settlement: { fill: '#fdfaf2', stroke: '#2a2118', capital: '#c0392b' },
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
  [0.0, '#d2cfae'],
  [0.12, '#c2c4a8'],
  [0.5, '#afb5a1'],
  [1.0, '#9ea895'],
]);
const P_ROCK = hexToRgb('#cbb999');
const P_SNOW = hexToRgb('#f4efe2');
const P_SAND = hexToRgb('#eedfb0');

export const VINTAGE: MapStyle = {
  id: 'vintage',
  name: 'Vintage',
  background: '#241c14',
  landColor: (world, c, mode) =>
    mode === 'height' ? parchmentHeight(world.heights[c]) : biomeLandColor(world, c, PARCHMENT_BIOME, P_ROCK, P_SNOW, P_SAND),
  waterColor: (d) => parchmentSea(d),
  lakeColor: hexToRgb('#bcbc9c'),
  hillshade: 0.45,
  paper: 1,
  coast: { color: '#3a2a1c', width: 0.5 },
  ripples: { color: 'rgba(70, 55, 35, 0.32)', width: 0.22, count: 3 },
  river: { color: '#5e6f74', minWidth: 0.3, maxWidth: 1.9 },
  symbols: {
    mountains: true,
    trees: true,
    ink: '#3a2a1c',
    treeInk: '#3a2a1c',
    hatch: true,
    peak: { lit: '#efe4c2', shade: 'rgba(104, 76, 46, 0.5)', snow: '#fbf5e4', snowShade: '#d3c6a6' },
    hill: { lit: '#e9dcb4', shade: 'rgba(104, 76, 46, 0.42)' },
    tree: {
      conifer: { lit: '#d2cd98', dark: '#a39e6c' },
      broadleaf: { lit: '#dcd6a2', dark: '#ada777' },
      jungle: { lit: '#c6cb90', dark: '#939c64' },
      acacia: { lit: '#dfd49a', dark: '#b4a56c' },
    },
    groundShadow: 'rgba(70, 52, 28, 0.3)',
  },
  political: {
    palette: ['#b5523b', '#4f6f9a', '#c08f2e', '#7a5a8f', '#4b8b72', '#b56a8a', '#7d8f3c', '#b8743f', '#5a8fa6', '#8a6d4b'],
    fillAlpha: 0.1,
    bandAlpha: 0.38,
    bandWidth: 2.4,
    border: { color: 'rgba(90, 40, 28, 0.85)', width: 0.4, dash: [1.4, 0.7, 0.3, 0.7] },
  },
  labels: {
    font: '"IM Fell English", Georgia, "Times New Roman", serif',
    color: '#2b1d12',
    halo: 'rgba(238, 226, 192, 0.85)',
    kingdomColor: 'rgba(80, 40, 25, 0.78)',
    kingdomFont: 'Cinzel, "IM Fell English", Georgia, serif',
  },
  settlement: { fill: '#efe3c2', stroke: '#2b1d12', capital: '#8e2a1c' },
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
