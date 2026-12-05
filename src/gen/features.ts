import { featureName, featureTh, isThaiMap } from '../i18n/mapnames';
import { DX8, DY8 } from '../core/grid';
import { createRng, type Rng } from '../core/random';
import { B } from './biomes';
import { LAKE, LAND, OCEAN } from './hydrology';
import type { World } from './world';
import { SEA_CELLS } from '../render/scale';

/**
 * Named geographic features: mountain ranges, large woods, deserts, big lakes
 * and the seas, gulfs and oceans around the land, each with a generated name
 * and a curved baseline for its label (following the shape of the region).
 *
 * Feature regions are recomputed from the terrain; names the user typed are
 * kept in `world.featureNames` as (kind, cell, name) and stick to whichever
 * region of that kind contains the cell, so they survive terrain edits.
 */

export type FeatureKind = 'range' | 'forest' | 'desert' | 'lake' | 'ocean' | 'sea' | 'bay';

export const WATER_KINDS: ReadonlySet<FeatureKind> = new Set(['lake', 'ocean', 'sea', 'bay']);

/** A name typed by the user for the feature of `kind` covering cell (x, y). */
export interface FeatureName {
  kind: FeatureKind;
  x: number;
  y: number;
  name: string;
  /** The Thai name the user wrote for it (shown when the map language is Thai). */
  nameTh?: string;
}

export interface MapFeature {
  id: number;
  kind: FeatureKind;
  /** Generated name (a user's name, if any, is applied on top: see featureLabel). */
  name: string;
  /** A cell inside the region: the handle a rename is stored against. */
  ax: number;
  ay: number;
  /** Label baseline in cells, left to right: x, y pairs. */
  spine: Float32Array;
  /** Suggested letter height in cells. */
  size: number;
  area: number;
}

export type SeaDecorKind = 'ship' | 'serpent';

export interface SeaDecor {
  kind: SeaDecorKind;
  variant: number;
  /** Where it floats (cells), its width in cells, and whether it faces left. */
  x: number;
  y: number;
  size: number;
  flip: boolean;
}

export interface FeatureData {
  features: MapFeature[];
  /** Feature id per cell, -1 for none: land features (ranges over woods over deserts). */
  land: Int16Array;
  /** Feature id per cell, -1 for none: lakes and seas. */
  water: Int16Array;
  decor: SeaDecor[];
}

const FOREST = new Set<number>([B.TAIGA, B.TEMPERATE_FOREST, B.TEMPERATE_RAINFOREST, B.TROPICAL_FOREST, B.RAINFOREST]);

export function buildFeatures(world: World): FeatureData {
  const { width: W, height: H, seed } = world.params;
  const N = W * H;
  const { heights, hydro, biome } = world;
  const land = new Int16Array(N).fill(-1);
  const water = new Int16Array(N).fill(-1);
  const features: MapFeature[] = [];
  const used = new Set<string>();
  const sf = N / (576 * 384);

  const add = (kind: FeatureKind, cells: number[], grid: Int16Array, spineCells: number[] = cells, coreDist?: Float32Array) => {
    if (features.length >= 32000) return;
    // Regions named earlier keep the cells they share with this one.
    const own = cells.filter((c) => grid[c] < 0);
    if (own.length < cells.length * 0.4) return;
    const sp = spine(spineCells, W);
    if (!sp) return;
    const id = features.length;
    for (const c of own) grid[c] = id;
    // Anchor: the region cell closest to the middle of the label.
    const mid = Math.floor(sp.pts.length / 4) * 2;
    const mx = sp.pts[mid];
    const my = sp.pts[mid + 1];
    let anchor = cells[0];
    let bd = Infinity;
    for (const c of cells) {
      const d = ((c % W) - mx) ** 2 + (Math.floor(c / W) - my) ** 2;
      if (d < bd && grid[c] === id) {
        bd = d;
        anchor = c;
      }
    }
    const ax = anchor % W;
    const ay = (anchor - ax) / W;
    const rng = createRng(`${seed}/feature/${kind}/${Math.round(ax / 8)}/${Math.round(ay / 8)}`);
    const name = uniqueName(kind, rng, used, nearestTownName(world, ax, ay, coreDist ? 40 : 25));
    features.push({ id, kind, name, ax, ay, spine: sp.pts, size: sp.size, area: cells.length });
  };

  // ---- land: ranges, then woods, then deserts (earlier ones own shared cells)
  const ranges = components(N, W, H, (c) => hydro.water[c] === LAND && heights[c] > 0.33);
  for (const cells of ranges) {
    if (cells.length < Math.max(35, 70 * sf)) continue;
    // The label runs along the high ground, not the foothills.
    const high = cells.filter((c) => heights[c] > 0.4);
    add('range', cells, land, high.length > cells.length * 0.2 ? high : cells);
  }
  const woods = components(N, W, H, (c) => hydro.water[c] === LAND && FOREST.has(biome[c]));
  for (const cells of woods) if (cells.length >= Math.max(45, 110 * sf)) add('forest', cells, land);
  const deserts = components(N, W, H, (c) => hydro.water[c] === LAND && biome[c] === B.DESERT);
  for (const cells of deserts) if (cells.length >= Math.max(60, 180 * sf)) add('desert', cells, land);

  // ---- lakes
  const lakes = components(N, W, H, (c) => hydro.water[c] === LAKE);
  for (const cells of lakes) if (cells.length >= Math.max(25, 45 * sf)) add('lake', cells, water);

  // ---- seas: split the ocean into basins joined by narrow straits
  const dist = seaDistance(hydro.water, W, H);
  const basins = seaBasins(hydro.water, dist, W, H);
  for (const b of basins.sort((p, q) => q.cells.length - p.cells.length)) {
    if (b.cells.length < Math.max(150, 260 * sf)) continue;
    const big = b.cells.length > N * 0.1;
    const kind: FeatureKind = big && b.edge ? 'ocean' : b.cells.length > N * 0.025 && b.peak > 9 * Math.sqrt(sf) ? 'sea' : 'bay';
    // The label sits in the open water, away from the shores.
    const core = b.cells.filter((c) => dist[c] >= b.peak * 0.45);
    add(kind, b.cells, water, core.length >= 12 ? core : b.cells, dist);
  }

  return { features, land, water, decor: placeDecor(world, dist, features, sf) };
}

/** Name to show for a feature: the user's, if they renamed it, else the generated one. */
export function featureLabel(world: World, data: FeatureData, f: MapFeature): string {
  const names = world.featureNames;
  if (!names?.length) return f.name;
  const W = world.params.width;
  for (let i = names.length - 1; i >= 0; i--) {
    const n = names[i];
    if (n.kind !== f.kind) continue;
    const grid = WATER_KINDS.has(n.kind) ? data.water : data.land;
    const c = n.y * W + n.x;
    if (c >= 0 && c < grid.length && grid[c] === f.id) return n.name;
  }
  return f.name;
}

/** The feature's name in the map language: the user's Thai name, or the English name written in Thai by rule. */
export function featureShown(world: World, data: FeatureData, f: MapFeature): string {
  const en = featureLabel(world, data, f);
  if (!isThaiMap()) return en;
  const u = userFeatureName(world, data, f);
  return featureName(u ? u.name : f.name, u?.nameTh);
}

/** The feature's name in Thai, whatever the map language is. */
export function featureShownTh(world: World, data: FeatureData, f: MapFeature): string {
  const u = userFeatureName(world, data, f);
  return featureTh(u ? u.name : f.name, u?.nameTh);
}

/** The name entry the user stored for a feature, if any. */
export function userFeatureName(world: World, data: FeatureData, f: MapFeature): FeatureName | null {
  const names = world.featureNames;
  if (!names?.length) return null;
  const W = world.params.width;
  for (let i = names.length - 1; i >= 0; i--) {
    const n = names[i];
    if (n.kind !== f.kind) continue;
    const grid = WATER_KINDS.has(n.kind) ? data.water : data.land;
    const c = n.y * W + n.x;
    if (c >= 0 && c < grid.length && grid[c] === f.id) return n;
  }
  return null;
}

/**
 * Store a user's name for a feature, replacing any earlier one for the same
 * region; `null` goes back to the generated name.
 */
export function renameFeature(world: World, data: FeatureData, f: MapFeature, name: string | null, nameTh?: string | null): void {
  const W = world.params.width;
  const grid = WATER_KINDS.has(f.kind) ? data.water : data.land;
  const mine = (n: FeatureName) => n.kind === f.kind && grid[n.y * W + n.x] === f.id;
  const prev = (world.featureNames ?? []).find(mine);
  const keep = (world.featureNames ?? []).filter((n) => !mine(n));
  // The Thai name rides along with the entry: kept when only the English name changes, set or cleared when given.
  const th = nameTh === undefined ? prev?.nameTh : nameTh?.trim() || undefined;
  if (name !== null) keep.push({ kind: f.kind, x: f.ax, y: f.ay, name, ...(th ? { nameTh: th } : {}) });
  world.featureNames = keep;
}

// ------------------------------------------------------------------ regions

function components(N: number, W: number, H: number, inside: (c: number) => boolean): number[][] {
  const seen = new Uint8Array(N);
  const out: number[][] = [];
  const stack: number[] = [];
  for (let s = 0; s < N; s++) {
    if (seen[s] || !inside(s)) continue;
    seen[s] = 1;
    const cells: number[] = [];
    stack.push(s);
    while (stack.length) {
      const c = stack.pop()!;
      cells.push(c);
      const x = c % W;
      const y = (c - x) / W;
      for (let k = 0; k < 8; k++) {
        const nx = x + DX8[k];
        const ny = y + DY8[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const d = ny * W + nx;
        if (!seen[d] && inside(d)) {
          seen[d] = 1;
          stack.push(d);
        }
      }
    }
    out.push(cells);
  }
  return out;
}

/** Chamfer distance from each ocean cell to the nearest land or lake (the map edge is open sea). */
export function seaDistance(water: Uint8Array, W: number, H: number): Float32Array {
  const D = 1.4142;
  const d = new Float32Array(W * H);
  for (let c = 0; c < d.length; c++) d[c] = water[c] === OCEAN ? 1e6 : 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = y * W + x;
      if (!d[c]) continue;
      let v = d[c];
      if (x > 0) v = Math.min(v, d[c - 1] + 1);
      if (y > 0) {
        v = Math.min(v, d[c - W] + 1);
        if (x > 0) v = Math.min(v, d[c - W - 1] + D);
        if (x < W - 1) v = Math.min(v, d[c - W + 1] + D);
      }
      d[c] = v;
    }
  for (let y = H - 1; y >= 0; y--)
    for (let x = W - 1; x >= 0; x--) {
      const c = y * W + x;
      if (!d[c]) continue;
      let v = d[c];
      if (x < W - 1) v = Math.min(v, d[c + 1] + 1);
      if (y < H - 1) {
        v = Math.min(v, d[c + W] + 1);
        if (x < W - 1) v = Math.min(v, d[c + W + 1] + D);
        if (x > 0) v = Math.min(v, d[c + W - 1] + D);
      }
      d[c] = v;
    }
  // A sea with no land at all keeps its "infinite" distance; cap it at the map size.
  const cap = Math.max(W, H);
  for (let c = 0; c < d.length; c++) if (d[c] > cap) d[c] = cap;
  return d;
}

/**
 * Split the ocean into basins: flood from the most open water down (cells in
 * order of falling distance to land), with union–find. Where two growing
 * basins meet, they merge if the meeting place is nearly as open as the
 * smaller basin's middle (a wide connection); otherwise a narrow strait
 * separates them and they stay two seas.
 */
function seaBasins(water: Uint8Array, dist: Float32Array, W: number, H: number): { cells: number[]; peak: number; edge: boolean }[] {
  const N = W * H;
  const order: number[] = [];
  for (let c = 0; c < N; c++) if (water[c] === OCEAN) order.push(c);
  order.sort((a, b) => dist[b] - dist[a]);
  const parent = new Int32Array(N).fill(-1);
  const peak = new Float32Array(N);
  const find = (c: number): number => {
    while (parent[c] !== c) {
      parent[c] = parent[parent[c]];
      c = parent[c];
    }
    return c;
  };
  for (const c of order) {
    const x = c % W;
    const y = (c - x) / W;
    const roots: number[] = [];
    for (let k = 0; k < 8; k++) {
      const nx = x + DX8[k];
      const ny = y + DY8[k];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const d = ny * W + nx;
      if (parent[d] < 0) continue;
      const r = find(d);
      if (!roots.includes(r)) roots.push(r);
    }
    if (!roots.length) {
      parent[c] = c;
      peak[c] = dist[c];
      continue;
    }
    roots.sort((a, b) => peak[b] - peak[a]);
    const main = roots[0];
    parent[c] = main;
    for (let i = 1; i < roots.length; i++) {
      const r = roots[i];
      // Shallow basins (bumps in the distance field) always merge; real seas
      // stay apart when the strait is less than ~half as open as their middle.
      if (peak[r] < 4 || dist[c] >= peak[r] * 0.5) parent[r] = main;
    }
  }
  const groups = new Map<number, number[]>();
  for (const c of order) {
    const r = find(c);
    let g = groups.get(r);
    if (!g) groups.set(r, (g = []));
    g.push(c);
  }
  const out: { cells: number[]; peak: number; edge: boolean }[] = [];
  for (const [r, cells] of groups) {
    let edge = false;
    for (const c of cells) {
      const x = c % W;
      const y = (c - x) / W;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) {
        edge = true;
        break;
      }
    }
    out.push({ cells, peak: peak[r], edge });
  }
  return out;
}

/**
 * Label baseline for a region: its principal axis (tilted at most ~30° so the
 * text stays readable), bent through the middle of the region along the way,
 * and the letter height that fits its thickness.
 */
export function spine(cells: number[], W: number): { pts: Float32Array; size: number } | null {
  if (cells.length < 6) return null;
  const step = Math.max(1, Math.floor(cells.length / 20000));
  let n = 0;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < cells.length; i += step) {
    mx += cells[i] % W;
    my += Math.floor(cells[i] / W);
    n++;
  }
  mx /= n;
  my /= n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < cells.length; i += step) {
    const dx = (cells[i] % W) - mx;
    const dy = Math.floor(cells[i] / W) - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  let th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const LIM = 0.52;
  th = Math.max(-LIM, Math.min(LIM, th));
  const cs = Math.cos(th);
  const sn = Math.sin(th);
  const us: number[] = [];
  const vs: number[] = [];
  for (let i = 0; i < cells.length; i += step) {
    const dx = (cells[i] % W) - mx;
    const dy = Math.floor(cells[i] / W) - my;
    us.push(dx * cs + dy * sn);
    vs.push(-dx * sn + dy * cs);
  }
  const sorted = [...us].sort((a, b) => a - b);
  const u0 = sorted[Math.floor(sorted.length * 0.06)];
  const u1 = sorted[Math.floor(sorted.length * 0.94)];
  const len = u1 - u0;
  if (len < 3) return null;
  // Middle of the region across the axis, in bins along it.
  const BINS = 9;
  const sum = new Float64Array(BINS);
  const cnt = new Float64Array(BINS);
  for (let i = 0; i < us.length; i++) {
    const b = Math.floor(((us[i] - u0) / len) * BINS);
    if (b < 0 || b >= BINS) continue;
    sum[b] += vs[i];
    cnt[b]++;
  }
  let v: number[] = [];
  for (let b = 0; b < BINS; b++) v.push(cnt[b] ? sum[b] / cnt[b] : NaN);
  // Fill empty bins, then smooth and limit the bend so the text stays legible.
  for (let b = 0; b < BINS; b++) {
    if (!Number.isNaN(v[b])) continue;
    let l = b - 1;
    while (l >= 0 && Number.isNaN(v[l])) l--;
    let r = b + 1;
    while (r < BINS && Number.isNaN(v[r])) r++;
    v[b] = l >= 0 && r < BINS ? (v[l] + v[r]) / 2 : l >= 0 ? v[l] : r < BINS ? v[r] : 0;
  }
  for (let it = 0; it < 3; it++) v = v.map((x, i) => (i === 0 || i === BINS - 1 ? x : (v[i - 1] + 2 * x + v[i + 1]) / 4));
  const maxBend = len * 0.12;
  const vm = v.reduce((a, b) => a + b, 0) / BINS;
  v = v.map((x) => vm + Math.max(-maxBend, Math.min(maxBend, x - vm)));
  const pts = new Float32Array(BINS * 2);
  for (let b = 0; b < BINS; b++) {
    const u = u0 + ((b + 0.5) / BINS) * len;
    pts[b * 2] = mx + u * cs - v[b] * sn;
    pts[b * 2 + 1] = my + u * sn + v[b] * cs;
  }
  const thickness = cells.length / Math.max(1, len);
  return { pts, size: Math.max(1.2, Math.min(thickness * 0.32, len * 0.09)) };
}

// ------------------------------------------------------------------ names

const WORDS = {
  range: {
    pre: ['Grey', 'Iron', 'Frost', 'Storm', 'Ash', 'Raven', 'Wolf', 'Dragon', 'Thunder', 'Silver', 'Black', 'Cloud', 'Giant', 'Broken', 'Howling', 'Ember', 'Bone', 'Winter', 'Eagle', 'Shadow', 'Crown', 'Sky', 'Hollow', 'Red'],
    mid: ['spine', 'fang', 'tooth', 'crest', 'horn', 'peak', 'helm', 'shield', 'wall', 'tusk', 'claw', 'stone'],
    end: ['Mountains', 'Peaks', 'Range', 'Heights', 'Spires', 'Crags', 'Teeth', 'Fells', 'Highlands'],
  },
  forest: {
    adj: ['Whispering', 'Silent', 'Darkling', 'Elder', 'Mistveil', 'Old', 'Deep', 'Tangled', 'Moonlit', 'Hollow', 'Thorn', 'Wild', 'Shaded', 'Gloaming', 'Weeping', 'Amber', 'Wyrm', 'Fae', 'Hunter’s', 'Green', 'Sleeping', 'Murmuring'],
    end: ['Woods', 'Forest', 'Wood', 'Weald', 'Thicket', 'Holt', 'Wildwood', 'Greenwood', 'Boughs'],
  },
  desert: {
    adj: ['Burning', 'Red', 'Glass', 'Bone', 'Endless', 'Sunscorched', 'Amber', 'Shifting', 'Golden', 'Thirsting', 'Pale', 'Copper', 'Silent', 'Salt'],
    end: ['Wastes', 'Sands', 'Barrens', 'Dunes', 'Desert', 'Expanse', 'Flats'],
  },
  water: {
    adj: ['Storms', 'Mists', 'Sorrows', 'Whispers', 'Pearls', 'Serpents', 'Tides', 'Stars', 'Shadows', 'Glass', 'Gulls', 'Echoes', 'Dawn', 'Wrecks', 'Kings', 'Silence'],
    col: ['Amber', 'Sapphire', 'Grey', 'Silver', 'Sunken', 'Shimmering', 'Restless', 'Iron', 'Jade', 'Cold', 'Windward', 'Twilight', 'Crimson', 'Pale', 'Emerald', 'Northern', 'Southern', 'Western', 'Eastern'],
    lake: ['Mirror', 'Still', 'Glimmer', 'Long', 'Deep', 'Swan', 'Heron', 'Moon', 'Reed', 'Crystal', 'Silver', 'Wyvern', 'Lantern', 'Black'],
  },
};

/** Words that may repeat between names (the kind of place, not its character). */
const STOP = new Set(['The', 'Ocean', 'Lake', 'Gulf', ...WORDS.range.end, ...WORDS.forest.end, ...WORDS.desert.end]);

function uniqueName(kind: FeatureKind, rng: Rng, used: Set<string>, town: string | null): string {
  // Not the same name twice, and no two names sharing a telling word
  // ("Ocean of Glass" and "Sea of Glass").
  const words = (n: string) => n.split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w)).map((w) => w.replace(/mere$/, ''));
  let name = '';
  for (let i = 0; i < 16; i++) {
    name = makeFeatureName(kind, rng, town);
    if (!used.has(name) && !words(name).some((w) => used.has(`#${w}`))) break;
  }
  used.add(name);
  for (const w of words(name)) used.add(`#${w}`);
  return name;
}

export function makeFeatureName(kind: FeatureKind, rng: Rng, town: string | null): string {
  const pick = <T>(a: T[]) => a[Math.floor(rng.next() * a.length)];
  switch (kind) {
    case 'range': {
      const r = rng.next();
      if (r < 0.45) return `The ${pick(WORDS.range.pre)}${pick(WORDS.range.mid)} ${pick(WORDS.range.end)}`;
      if (r < 0.8) return `The ${pick(WORDS.range.pre)} ${pick(WORDS.range.end)}`;
      return `${pick(WORDS.range.pre)}${pick(WORDS.range.mid)} ${pick(WORDS.range.end)}`;
    }
    case 'forest':
      return rng.next() < 0.8 ? `${pick(WORDS.forest.adj)} ${pick(WORDS.forest.end)}` : `The ${pick(WORDS.forest.adj)} ${pick(WORDS.forest.end)}`;
    case 'desert':
      return rng.next() < 0.6 ? `The ${pick(WORDS.desert.adj)} ${pick(WORDS.desert.end)}` : `${pick(WORDS.desert.adj)} ${pick(WORDS.desert.end)}`;
    case 'lake': {
      const r = rng.next();
      if (town && r < 0.35) return `Lake ${town}`;
      if (r < 0.65) return `${pick(WORDS.water.lake)} Lake`;
      if (r < 0.85) return `${pick(WORDS.water.lake)}mere`;
      return `Lake of ${pick(WORDS.water.adj)}`;
    }
    case 'ocean':
      return rng.next() < 0.5 ? `The ${pick(WORDS.water.col)} Ocean` : `Ocean of ${pick(WORDS.water.adj)}`;
    case 'sea':
      return rng.next() < 0.55 ? `Sea of ${pick(WORDS.water.adj)}` : `The ${pick(WORDS.water.col)} Sea`;
    case 'bay': {
      const r = rng.next();
      if (town && r < 0.5) return rng.next() < 0.5 ? `Bay of ${town}` : `Gulf of ${town}`;
      if (r < 0.75) return `${pick(WORDS.water.col)} Bay`;
      return `Gulf of ${pick(WORDS.water.adj)}`;
    }
  }
}

function nearestTownName(world: World, x: number, y: number, maxD: number): string | null {
  let best: string | null = null;
  let bd = maxD * maxD;
  for (const s of world.political.settlements) {
    if (s.kind === 'village' || s.kind === 'fort') continue;
    const d = (s.x - x) ** 2 + (s.y - y) ** 2;
    if (d < bd) {
      bd = d;
      best = s.name;
    }
  }
  return best;
}

// ------------------------------------------------------------------ sea decorations

/**
 * A few ships and sea serpents dotted over wide open water: far from the
 * coast and the map frame, clear of the sea names, well apart from each other.
 */
function placeDecor(world: World, dist: Float32Array, features: MapFeature[], sf: number): SeaDecor[] {
  const { width: W, height: H, seed } = world.params;
  const rng = createRng(`${seed}/sea-decor`);
  const minDist = 11 * Math.sqrt(sf);
  const size = SEA_CELLS.ship;
  const cand: number[] = [];
  const margin = Math.round(size * 1.2);
  for (let y = margin; y < H - margin; y += 3)
    for (let x = margin; x < W - margin; x += 3) if (dist[y * W + x] >= minDist) cand.push(y * W + x);
  // Shuffle (deterministically), then keep spots far from labels and from each other.
  for (let i = cand.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [cand[i], cand[j]] = [cand[j], cand[i]];
  }
  const labels = features.filter((f) => WATER_KINDS.has(f.kind));
  const max = Math.min(8, Math.round(2 + 3 * sf));
  const spacing = Math.max(W, H) * 0.2;
  const out: SeaDecor[] = [];
  for (const c of cand) {
    if (out.length >= max) break;
    const x = c % W;
    const y = (c - x) / W;
    if (out.some((d) => Math.hypot(d.x - x, d.y - y) < spacing)) continue;
    const clear = labels.every((f) => {
      for (let i = 0; i < f.spine.length; i += 2) if (Math.hypot(f.spine[i] - x, f.spine[i + 1] - y) < size * 0.9 + f.size * 2) return false;
      return true;
    });
    if (!clear) continue;
    const deep = dist[c] >= minDist * 1.5;
    const kind: SeaDecorKind = deep && rng.next() < 0.4 ? 'serpent' : 'ship';
    out.push({ kind, variant: Math.floor(rng.next() * 2), x, y, size: kind === 'ship' ? SEA_CELLS.ship : SEA_CELLS.serpent, flip: rng.next() < 0.5 });
  }
  return out;
}
