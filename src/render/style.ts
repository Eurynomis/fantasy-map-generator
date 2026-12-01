import type { World } from '../gen/world';
import { gradient, type RGB } from './color';

/** Everything that changes between map styles. */
export interface MapStyle {
  id: string;
  name: string;
  /** Page background around the map. */
  background: string;
  /** Base colour of one land cell (before hillshading). */
  landColor(world: World, cell: number): RGB;
  /** Ocean colour by normalized depth 0 (coast) … 1 (abyss). */
  waterColor(depth: number): RGB;
  lakeColor: RGB;
  /** Hillshade contrast; 0 disables. */
  hillshade: number;
  coast: { color: string; width: number };
  river: { color: string; minWidth: number; maxWidth: number };
}

const vividLand = gradient([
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

export const VIVID: MapStyle = {
  id: 'vivid',
  name: 'Vivid',
  background: '#0f1a26',
  landColor: (world, c) => vividLand(world.heights[c]),
  waterColor: (d) => vividSea(d),
  lakeColor: [92, 168, 204],
  hillshade: 0.9,
  coast: { color: 'rgba(20, 40, 60, 0.75)', width: 0.3 },
  river: { color: '#3d8fc4', minWidth: 0.35, maxWidth: 2.6 },
};
