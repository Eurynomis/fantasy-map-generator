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
  /**
   * Which climate model the map uses. Absent: the original one, kept so that saved maps, share links and
   * every older seed come out exactly as they always did. 2: moisture fades with distance in km and is
   * recycled by vegetation, so deserts take a smaller share and grassland a larger one. Only new maps
   * (Generate, a new link, Re-roll climate) get 2; nothing upgrades a saved map by itself.
   */
  climateModel?: 2;
  /** Re-roll sliders (see Tuning). Absent: every slider at its neutral middle, nothing changes. */
  tuning?: Tuning;
}

/**
 * The Re-roll panel's sliders. Each number runs -1…1 with 0 (or absent) neutral, so a map without
 * `tuning` is derived exactly as before.
 */
export interface Tuning {
  /** How much of the land is mountain: fewer ↔ more. */
  mountains?: number;
  /** Height and ruggedness of the mountains: low and smooth ↔ tall and jagged. */
  ruggedness?: number;
  /** World temperature offset: cold ↔ hot (±10 °C). */
  temperature?: number;
  /** Rainfall: dry ↔ wet. */
  moisture?: number;
  /** Rivers and lakes: few ↔ many. */
  rivers?: number;
  /** Forest density: sparse ↔ dense. */
  forest?: number;
  /** Main mountain-range direction: north–south or east–west (absent: any). */
  direction?: 'ns' | 'ew';
  /** Dark volcanic rock on mountains and highlands. */
  volcanic?: boolean;
}

export const TUNING_KEYS = ['mountains', 'ruggedness', 'temperature', 'moisture', 'rivers', 'forest'] as const;

/** Drops neutral fields; `undefined` when nothing is left (the map is then untuned). */
export function normalizeTuning(t: Tuning | undefined): Tuning | undefined {
  if (!t) return undefined;
  const out: Tuning = {};
  for (const k of TUNING_KEYS) {
    const v = t[k];
    if (typeof v === 'number' && Number.isFinite(v)) {
      const c = Math.round(Math.max(-1, Math.min(1, v)) * 100) / 100;
      if (c !== 0) out[k] = c;
    }
  }
  if (t.direction === 'ns' || t.direction === 'ew') out.direction = t.direction;
  if (t.volcanic === true) out.volcanic = true;
  return Object.keys(out).length ? out : undefined;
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

/** What every map started from the UI carries on top of DEFAULT_PARAMS (see MapParams.climateModel). */
export const NEW_MAP_PARAMS = { climateModel: 2 } as const;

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

/** Ready-made looks for the Re-roll sliders. Choosing one only sets the sliders, which stay editable. */
export const THEMES: readonly { id: string; label: string; help: string; tuning: Tuning }[] = [
  { id: 'temperate', label: 'Temperate', help: 'Everything in the middle: the usual mix of forest, plain and hill', tuning: {} },
  { id: 'frozen', label: 'Frozen North', help: 'Cold and dry: tundra, taiga and glaciers, a few high ranges', tuning: { temperature: -0.9, moisture: -0.15, mountains: 0.3, forest: 0.1, rivers: -0.2 } },
  { id: 'desert', label: 'Desert Realm', help: 'Hot and dry: dunes and scrub, few rivers and forests', tuning: { temperature: 0.6, moisture: -0.9, rivers: -0.6, forest: -0.8, mountains: 0.1 } },
  { id: 'tropical', label: 'Tropical', help: 'Hot and wet: jungle, many rivers and lakes, gentler hills', tuning: { temperature: 0.7, moisture: 0.8, rivers: 0.6, forest: 0.9, mountains: -0.2 } },
  { id: 'volcanic', label: 'Volcanic', help: 'Many tall jagged mountains in dark rock, sparse forest', tuning: { mountains: 0.9, ruggedness: 0.7, temperature: 0.2, moisture: -0.2, forest: -0.5, rivers: -0.2, volcanic: true } },
];
