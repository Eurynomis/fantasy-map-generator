import { DEFAULT_PARAMS, SIZE_PRESETS, type MapParams } from '../gen/params';

/**
 * The shareable URL hash: generation settings plus the map style, e.g.
 * `#seed=ember-vale-5894&size=medium&…&style=vivid`. Pure, so it is tested
 * without a browser.
 */

export const STYLE_IDS = ['vintage', 'vivid'] as const;

/** The hash (without '#') for these settings and style. */
export function writeHash(p: MapParams, style: string): string {
  const preset = SIZE_PRESETS.find((s) => s.width === p.width && s.height === p.height)?.id ?? 'medium';
  return new URLSearchParams({
    seed: p.seed,
    size: preset,
    water: String(Math.round(p.waterRatio * 100)),
    continents: String(p.continents),
    rivers: String(p.riverDensity),
    kingdoms: String(p.kingdoms),
    settlements: String(p.settlementDensity),
    ...(p.autoLakes === false ? { lakes: '0' } : {}),
    ...(p.climateModel === 2 ? { cm: '2' } : {}),
    style,
  }).toString();
}

/** Settings and style from a hash (with or without '#'); either is null when missing or unknown. */
export function readHash(hash: string): { params: MapParams | null; style: string | null } {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const st = q.get('style');
  const style = st && (STYLE_IDS as readonly string[]).includes(st) ? st : null;
  const seed = q.get('seed');
  if (!seed) return { params: null, style };
  const preset = SIZE_PRESETS.find((s) => s.id === q.get('size')) ?? SIZE_PRESETS[1];
  const num = (k: string, d: number, lo: number, hi: number) => {
    const v = Number(q.get(k));
    return Number.isFinite(v) && q.has(k) ? Math.min(hi, Math.max(lo, v)) : d;
  };
  return {
    params: {
      seed,
      width: preset.width,
      height: preset.height,
      waterRatio: num('water', DEFAULT_PARAMS.waterRatio * 100, 30, 85) / 100,
      continents: Math.round(num('continents', DEFAULT_PARAMS.continents, 1, 8)),
      riverDensity: num('rivers', DEFAULT_PARAMS.riverDensity, 0.3, 3),
      kingdoms: Math.round(num('kingdoms', DEFAULT_PARAMS.kingdoms, 1, 16)),
      settlementDensity: num('settlements', DEFAULT_PARAMS.settlementDensity, 0.2, 2.5),
      autoLakes: q.get('lakes') !== '0',
      // A link without it is an older map: it keeps the original climate.
      ...(q.get('cm') === '2' ? { climateModel: 2 as const } : {}),
    },
    style,
  };
}

/** Phone-sized screens (the panel would cover the map). */
export const NARROW = 640;

/** Is the control panel open at start? A choice the visitor made before wins; otherwise closed on phones (either way up). */
export function initialPanelOpen(stored: string | null, viewportWidth: number, viewportHeight = Infinity): boolean {
  if (stored === '1') return true;
  if (stored === '0') return false;
  return Math.min(viewportWidth, viewportHeight) > NARROW;
}

/**
 * What a hash edited by hand asks for, compared with the map on screen: a
 * different style, a new map (different seed or settings), both, or nothing.
 */
export function hashChanges(current: { params: MapParams; style: string }, hash: string): { style?: string; params?: MapParams } {
  const next = readHash(hash);
  const out: { style?: string; params?: MapParams } = {};
  if (next.style && next.style !== current.style) out.style = next.style;
  if (next.params && writeHash(next.params, '') !== writeHash(current.params, '')) out.params = next.params;
  return out;
}
