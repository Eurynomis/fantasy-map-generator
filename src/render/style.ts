import { B } from '../gen/biomes';
import type { World } from '../gen/world';
import { gradient, hexToRgb, mix, type RGB } from './color';

export type LandColoring = 'biome' | 'height';

/** Everything that changes between map styles. */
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
  coast: { color: string; width: number };
  river: { color: string; minWidth: number; maxWidth: number };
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
}

export function hexColors(list: Record<number, string>): Record<number, RGB> {
  const out: Record<number, RGB> = {};
  for (const k of Object.keys(list)) out[Number(k)] = hexToRgb(list[Number(k)]);
  return out;
}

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

const ROCK: RGB = hexToRgb('#8f8478');
const SNOW: RGB = hexToRgb('#f4f6f8');
const SAND: RGB = hexToRgb('#e9dcaa');

/** Biome colour with altitude cues: beaches, rocky highlands, snowcaps. */
export function biomeLandColor(world: World, c: number, palette: Record<number, RGB>, rock = ROCK, snow = SNOW, sand = SAND): RGB {
  const h = world.heights[c];
  const b = world.biome[c];
  let col = palette[b] ?? palette[B.GRASSLAND];
  if (h < 0.012 && world.climate.coastDist[c] <= 2 && b !== B.WETLAND && b !== B.GLACIER) col = mix(col, sand, 0.7);
  if (h > 0.5) col = mix(col, rock, Math.min(0.6, (h - 0.5) * 2));
  if (h > 0.62 && world.climate.temperature[c] < -2) col = mix(col, snow, Math.min(1, (-2 - world.climate.temperature[c]) / 5));
  return col;
}

export const VIVID: MapStyle = {
  id: 'vivid',
  name: 'Vivid',
  background: '#0f1a26',
  landColor: (world, c, mode) => (mode === 'height' ? vividHeight(world.heights[c]) : biomeLandColor(world, c, VIVID_BIOME)),
  waterColor: (d) => vividSea(d),
  lakeColor: [92, 168, 204],
  hillshade: 0.9,
  coast: { color: 'rgba(20, 40, 60, 0.75)', width: 0.3 },
  river: { color: '#3d8fc4', minWidth: 0.35, maxWidth: 2.6 },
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
    kingdomFont: '"Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif',
  },
  settlement: { fill: '#fdfaf2', stroke: '#2a2118', capital: '#c0392b' },
};
