/** Everything needed to regenerate a map from scratch. Same params ⇒ same map. */
export interface MapParams {
  seed: string;
  /** Grid width in cells. */
  width: number;
  /** Grid height in cells. */
  height: number;
  /** Fraction of the map covered by sea, 0.3–0.85. */
  waterRatio: number;
  /** Number of major landmasses, 1–8. */
  continents: number;
  /** River abundance multiplier, 0.3–3. */
  riverDensity: number;
  /** Number of kingdoms, 1–16. */
  kingdoms: number;
  /** Settlement density multiplier, 0.2–2.5. */
  settlementDensity: number;
  /** Depressions deep and large enough fill with water on their own (default true). */
  autoLakes?: boolean;
  /** How many times the climate was re-rolled on this coastline (0 or absent: the seed's own). */
  climateRoll?: number;
}

export interface SizePreset {
  id: string;
  label: string;
  width: number;
  height: number;
}

export const SIZE_PRESETS: readonly SizePreset[] = [
  { id: 'small', label: 'Small — 384 × 256', width: 384, height: 256 },
  { id: 'medium', label: 'Medium — 576 × 384', width: 576, height: 384 },
  { id: 'large', label: 'Large — 768 × 512', width: 768, height: 512 },
  { id: 'wide', label: 'Wide — 896 × 448', width: 896, height: 448 },
  { id: 'huge', label: 'Huge — 1024 × 683', width: 1024, height: 683 },
];

export const DEFAULT_PARAMS: Omit<MapParams, 'seed'> = {
  width: 576,
  height: 384,
  waterRatio: 0.6,
  continents: 3,
  riverDensity: 1,
  kingdoms: 7,
  settlementDensity: 1,
};

/** Real-world-ish scale used for the status bar and scale bar. */
export const METERS_PER_UNIT_LAND = 4200; // normalized height 1.0 → 4200 m
export const METERS_PER_UNIT_SEA = 5500; // normalized depth 1.0 → 5500 m
export const KM_PER_CELL = 4;
