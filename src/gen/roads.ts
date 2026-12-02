import { DIST8, DX8, DY8 } from '../core/grid';
import { MinHeap } from '../core/pqueue';
import { B } from './biomes';
import { LAND } from './hydrology';
import { buildLandmarks, type Landmark } from './landmarks';
import type { Settlement } from './political';
import type { World } from './world';

/**
 * Road network between settlements, found with A* over a terrain cost map.
 *
 * - Every land cell has a travel cost: dear on high and steep ground (roads go
 *   round mountains and take the passes), a little dearer in woods and much
 *   dearer in marsh and on ice. Open water cannot be crossed.
 * - Rivers are crossed at bridges: stepping onto a river cell (or squeezing
 *   diagonally between two of them) costs extra, so roads cross where they
 *   must, once, and share bridges.
 * - Cells already on a road are cheap, so later roads join earlier ones instead
 *   of running alongside them.
 * - Major roads link capitals and towns along a minimum spanning tree of each
 *   landmass (plus each capital to its nearest fellow capital); minor roads
 *   link every village to the nearest road or settlement.
 *
 * The result is a set of smoothed polylines (major / minor) and bridge spots.
 */

export type RoadKind = 'major' | 'minor';

export interface RoadLine {
  kind: RoadKind;
  /** x, y pairs in cell coordinates. */
  pts: Float32Array;
}

export interface Bridge {
  x: number;
  y: number;
  /** Direction of the road across the river, radians. */
  angle: number;
  major: boolean;
  /** Stone arches over a big river, planks over a small one. */
  stone: boolean;
}

/** A ferry across a narrow strait: landing to landing, in cells. */
export interface Ferry {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Roads {
  lines: RoadLine[];
  bridges: Bridge[];
  ferries: Ferry[];
  /** Windmills, churches, towers and ruins: they follow the settlements, so they are placed here too. */
  landmarks: Landmark[];
}

const MAJOR = 2;
const MINOR = 1;

/** Extra cost for setting foot on a river cell (a bridge, or wading along it). */
const BRIDGE_COST = 7;

/** Widest strait (cells of open water) a ferry crosses. */
export const FERRY_MAX = 8;

/** A river carrying this many times the river threshold gets a stone bridge. */
const STONE_FLUX = 4;

export function terrainCost(world: World): Float32Array {
  const { heights, hydro, biome } = world;
  const N = heights.length;
  const cost = new Float32Array(N);
  for (let c = 0; c < N; c++) {
    if (hydro.water[c] !== LAND) {
      cost[c] = Infinity;
      continue;
    }
    const h = heights[c];
    let k = 1;
    // Uplands get steadily dearer; real mountains are avoided unless there is no way round.
    if (h > 0.22) k += 7 * ((h - 0.22) / 0.1) ** 2;
    const b = biome[c];
    if (b === B.WETLAND) k += 2.2;
    else if (b === B.GLACIER) k += 8;
    else if (b === B.TAIGA || b === B.TEMPERATE_FOREST || b === B.TEMPERATE_RAINFOREST || b === B.TROPICAL_FOREST || b === B.RAINFOREST) k += 0.6;
    else if (b === B.DESERT) k += 0.4;
    cost[c] = k;
  }
  return cost;
}

export function buildRoads(world: World): Roads {
  const { width: W, height: H } = world.params;
  const N = W * H;
  const { heights, hydro } = world;
  const settlements = world.political.settlements.filter((s) => {
    const c = cellOf(s, W, H);
    return hydro.water[c] === LAND;
  });
  if (settlements.length < 2) return { lines: [], bridges: [], ferries: [], landmarks: buildLandmarks(world) };

  const cost = terrainCost(world);
  const river = new Uint8Array(N);
  for (let c = 0; c < N; c++) if (hydro.riverId[c] >= 0 && hydro.water[c] === LAND) river[c] = 1;
  const landmass = labelLandmasses(hydro.water, W, H);
  /** Road class per cell (0 none, 1 minor, 2 major). */
  const road = new Uint8Array(N);
  /** Settlement cells: villages may end their road at any of them. */
  const town = new Uint8Array(N);
  for (const s of settlements) town[cellOf(s, W, H)] = 1;

  // ---- search state, reused between searches
  const g = new Float32Array(N);
  const from = new Int32Array(N);
  const stamp = new Uint32Array(N);
  const closed = new Uint32Array(N);
  let gen = 0;
  const heap = new MinHeap(4096);

  /** Cost of the step from `a` to its neighbour `b` (direction k), or Infinity. */
  const step = (a: number, b: number, k: number): number => {
    const cb = cost[b];
    if (cb === Infinity) return Infinity;
    const ax = a % W;
    const ay = (a - ax) / W;
    let extra = 0;
    if (k >= 4) {
      // Diagonal: never squeeze between two water cells; slipping between two
      // river cells is a river crossing.
      const o1 = ay * W + ax + DX8[k];
      const o2 = (ay + DY8[k]) * W + ax;
      if (cost[o1] === Infinity && cost[o2] === Infinity) return Infinity;
      if (river[o1] && river[o2] && !river[a] && !river[b]) extra += road[o1] || road[o2] ? 1 : BRIDGE_COST;
    }
    if (river[b]) extra += road[b] ? 1 : BRIDGE_COST;
    const reuse = road[b] === MAJOR ? 0.3 : road[b] === MINOR ? 0.45 : 1;
    const slope = Math.abs(heights[b] - heights[a]) * 30;
    return DIST8[k] * ((cost[a] + cb) * 0.5 * reuse + slope * reuse) + extra;
  };

  /**
   * Best path from `start` to a cell where `goal` holds, by A* with heuristic
   * `hx` (straight-line distance to the target, weighted a little low since
   * travel on an existing road is cheaper than one per cell).
   */
  const search = (start: number, goal: (c: number) => boolean, hx: (c: number) => number, maxCost: number): number[] | null => {
    gen++;
    heap.clear();
    g[start] = 0;
    stamp[start] = gen;
    from[start] = -1;
    heap.push(start, hx(start));
    let expanded = 0;
    while (heap.size) {
      const a = heap.pop();
      if (closed[a] === gen) continue;
      closed[a] = gen;
      if (a !== start && goal(a)) {
        const path: number[] = [];
        for (let c = a; c !== -1; c = from[c]) path.push(c);
        return path.reverse();
      }
      if (++expanded > 250_000) return null;
      const ax = a % W;
      const ay = (a - ax) / W;
      for (let k = 0; k < 8; k++) {
        const nx = ax + DX8[k];
        const ny = ay + DY8[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const b = ny * W + nx;
        if (closed[b] === gen) continue;
        const sc = step(a, b, k);
        if (sc === Infinity) continue;
        const ng = g[a] + sc;
        if (ng > maxCost) continue;
        if (stamp[b] !== gen || ng < g[b]) {
          stamp[b] = gen;
          g[b] = ng;
          from[b] = a;
          heap.push(b, ng + hx(b));
        }
      }
    }
    return null;
  };

  /** Biggest river flux in the 3×3 cells around (x, y). */
  const riverFlux = (x: number, y: number) => {
    let f = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const c = ny * W + nx;
        if (river[c]) f = Math.max(f, hydro.flux[c]);
      }
    return f;
  };

  // Edges of the path network, keyed by cell pair, with the road class.
  const edges = new Map<number, number>();
  const bridges: Bridge[] = [];
  const lay = (path: number[], cls: number) => {
    for (let i = 0; i < path.length; i++) {
      const c = path[i];
      if (road[c] < cls) road[c] = cls;
      if (i === 0) continue;
      const p = path[i - 1];
      const key = p < c ? p * N + c : c * N + p;
      if ((edges.get(key) ?? 0) < cls) edges.set(key, cls);
      // Bridges: where the road steps onto a river, or slips diagonally across one.
      const px = p % W;
      const py = (p - px) / W;
      const cx = c % W;
      const cy = (c - cx) / W;
      const diagRiver = px !== cx && py !== cy && river[py * W + cx] && river[cy * W + px] && !river[p] && !river[c];
      if ((river[c] && !river[p]) || diagRiver) {
        const bx = diagRiver ? (px + cx) / 2 : cx;
        const by = diagRiver ? (py + cy) / 2 : cy;
        const angle = Math.atan2(cy - py, cx - px);
        const near = bridges.find((b) => Math.abs(b.x - bx) < 1.6 && Math.abs(b.y - by) < 1.6);
        if (near) near.major ||= cls === MAJOR;
        else bridges.push({ x: bx, y: by, angle, major: cls === MAJOR, stone: riverFlux(Math.round(bx), Math.round(by)) >= STONE_FLUX * hydro.riverThreshold });
      }
    }
  };

  // ---- major roads: capitals and towns
  const hubs = settlements.filter((s) => s.kind === 'capital' || s.kind === 'town');
  const hubEdges: [Settlement, Settlement, number][] = [];
  const byMass = new Map<number, Settlement[]>();
  for (const s of hubs) {
    const m = landmass[cellOf(s, W, H)];
    if (!byMass.has(m)) byMass.set(m, []);
    byMass.get(m)!.push(s);
  }
  for (const group of byMass.values()) {
    if (group.length < 2) continue;
    // Prim's minimum spanning tree on straight-line distance.
    const inTree = new Uint8Array(group.length);
    const best = new Float64Array(group.length).fill(Infinity);
    const link = new Int32Array(group.length).fill(-1);
    best[0] = 0;
    for (let n = 0; n < group.length; n++) {
      let u = -1;
      for (let i = 0; i < group.length; i++) if (!inTree[i] && (u < 0 || best[i] < best[u])) u = i;
      inTree[u] = 1;
      if (link[u] >= 0) hubEdges.push([group[link[u]], group[u], best[u]]);
      for (let i = 0; i < group.length; i++) {
        if (inTree[i]) continue;
        const d = Math.hypot(group[i].x - group[u].x, group[i].y - group[u].y);
        if (d < best[i]) {
          best[i] = d;
          link[i] = u;
        }
      }
    }
    // Capitals also get a road to their nearest fellow capital (a few loops make it a network, not a tree).
    const caps = group.filter((s) => s.kind === 'capital');
    for (const a of caps) {
      let nb: Settlement | null = null;
      let nd = Infinity;
      for (const b of caps) {
        if (b === a) continue;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < nd) {
          nd = d;
          nb = b;
        }
      }
      if (nb && !hubEdges.some(([p, q]) => (p === a && q === nb) || (p === nb && q === a))) hubEdges.push([a, nb, nd]);
    }
  }
  // Roads between capitals first (the trunk), then the shorter links.
  const rank = (s: Settlement) => (s.kind === 'capital' ? 0 : 1);
  hubEdges.sort((a, b) => rank(a[0]) + rank(a[1]) - (rank(b[0]) + rank(b[1])) || a[2] - b[2]);
  for (const [a, b, d] of hubEdges) {
    const ca = cellOf(a, W, H);
    const cb = cellOf(b, W, H);
    const tx = cb % W;
    const ty = (cb - tx) / W;
    const path = search(ca, (c) => c === cb, (c) => Math.hypot((c % W) - tx, Math.floor(c / W) - ty) * 0.45, d * 40 + 200);
    if (path) lay(path, MAJOR);
  }

  // ---- ferries: link landmasses that have towns across the narrowest straits
  const ferries: Ferry[] = [];
  {
    const masses = [...byMass.keys()];
    type Strait = { a: number; b: number; ma: number; mb: number; len: number };
    const best = new Map<string, Strait>();
    const dist = new Float32Array(N);
    const src = new Int32Array(N);
    const seenAt = new Uint32Array(N);
    let tag = 0;
    for (const m of masses) {
      // Breadth-first over the water from this landmass's shore, up to FERRY_MAX cells out.
      tag++;
      let front: number[] = [];
      for (let c = 0; c < N; c++) {
        if (landmass[c] !== m) continue;
        const x = c % W;
        const y = (c - x) / W;
        for (let k = 0; k < 4; k++) {
          const nx = x + DX8[k];
          const ny = y + DY8[k];
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const d = ny * W + nx;
          if (hydro.water[d] !== LAND && seenAt[d] !== tag) {
            seenAt[d] = tag;
            dist[d] = 1;
            src[d] = c;
            front.push(d);
          }
        }
      }
      for (let step = 1; step <= FERRY_MAX && front.length; step++) {
        const next: number[] = [];
        for (const c of front) {
          const x = c % W;
          const y = (c - x) / W;
          for (let k = 0; k < 4; k++) {
            const nx = x + DX8[k];
            const ny = y + DY8[k];
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const d = ny * W + nx;
            const md = landmass[d];
            if (md >= 0 && md !== m && byMass.has(md)) {
              const a = src[c];
              const len = Math.hypot((a % W) - nx, Math.floor(a / W) - ny);
              const key = m < md ? `${m}/${md}` : `${md}/${m}`;
              if (len <= FERRY_MAX + 1 && (!best.has(key) || best.get(key)!.len > len)) best.set(key, { a, b: d, ma: m, mb: md, len });
            } else if (hydro.water[d] !== LAND && seenAt[d] !== tag) {
              seenAt[d] = tag;
              dist[d] = step + 1;
              src[d] = src[c];
              next.push(d);
            }
          }
        }
        front = next;
      }
    }
    // Shortest straits first, joining landmasses into one network (no redundant crossings).
    const parent = new Map<number, number>(masses.map((m) => [m, m]));
    const root = (m: number): number => (parent.get(m) === m ? m : root(parent.get(m)!));
    const straight = (a: number, b: number) => {
      // The crossing must be open water all the way (no headland in between).
      const ax = a % W;
      const ay = Math.floor(a / W);
      const bx = b % W;
      const by = Math.floor(b / W);
      const n = Math.ceil(Math.hypot(bx - ax, by - ay) * 2);
      for (let i = 2; i < n - 1; i++) {
        const t = i / n;
        const c = Math.round(ay + (by - ay) * t) * W + Math.round(ax + (bx - ax) * t);
        if (hydro.water[c] === LAND) return false;
      }
      return true;
    };
    for (const st of [...best.values()].sort((p, q) => p.len - q.len)) {
      const ra = root(st.ma);
      const rb = root(st.mb);
      if (ra === rb || !straight(st.a, st.b)) continue;
      parent.set(ra, rb);
      // A road from each landing to the nearest road or town on its side.
      for (const end of [st.a, st.b]) {
        town[end] = 1;
        if (road[end]) continue;
        const path = search(end, (c) => road[c] > 0 || (town[c] === 1 && c !== end), () => 0, 400);
        if (path) lay(path, MAJOR);
      }
      ferries.push({ x0: st.a % W, y0: Math.floor(st.a / W), x1: st.b % W, y1: Math.floor(st.b / W) });
    }
  }

  // ---- minor roads: every village and fort to the nearest road or settlement
  const villages = settlements.filter((s) => s.kind === 'village' || s.kind === 'fort').sort((a, b) => b.population - a.population);
  for (const v of villages) {
    const cv = cellOf(v, W, H);
    if (road[cv]) continue;
    // Plain Dijkstra (no single target): stops at the first road or settlement it reaches.
    const path = search(cv, (c) => road[c] > 0 || town[c] === 1, () => 0, 90);
    if (path) lay(path, MINOR);
  }

  return { lines: traceLines(edges, N, W), bridges, ferries, landmarks: buildLandmarks(world, road) };
}

function cellOf(s: { x: number; y: number }, W: number, H: number): number {
  const x = Math.min(W - 1, Math.max(0, Math.round(s.x)));
  const y = Math.min(H - 1, Math.max(0, Math.round(s.y)));
  return y * W + x;
}

function labelLandmasses(water: Uint8Array, W: number, H: number): Int32Array {
  const lab = new Int32Array(W * H).fill(-1);
  let n = 0;
  const stack: number[] = [];
  for (let s = 0; s < W * H; s++) {
    if (water[s] !== LAND || lab[s] >= 0) continue;
    lab[s] = n;
    stack.push(s);
    while (stack.length) {
      const c = stack.pop()!;
      const x = c % W;
      const y = (c - x) / W;
      for (let k = 0; k < 8; k++) {
        const nx = x + DX8[k];
        const ny = y + DY8[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const d = ny * W + nx;
        if (water[d] === LAND && lab[d] < 0) {
          lab[d] = n;
          stack.push(d);
        }
      }
    }
    n++;
  }
  return lab;
}

/**
 * Turn the set of road edges into polylines: each runs between junctions or
 * ends (or a change of road class), then is smoothed with Chaikin's corner
 * cutting so the stair steps of the grid disappear.
 */
function traceLines(edges: Map<number, number>, N: number, W: number): RoadLine[] {
  const adj = new Map<number, { to: number; cls: number; key: number }[]>();
  const add = (a: number, b: number, cls: number, key: number) => {
    let l = adj.get(a);
    if (!l) adj.set(a, (l = []));
    l.push({ to: b, cls, key });
  };
  for (const [key, cls] of edges) {
    const a = Math.floor(key / N);
    const b = key - a * N;
    add(a, b, cls, key);
    add(b, a, cls, key);
  }
  const used = new Set<number>();
  const lines: RoadLine[] = [];
  /** A node where a line must stop: an end, a junction, or where the class changes. */
  const isStop = (c: number) => {
    const l = adj.get(c)!;
    return l.length !== 2 || l[0].cls !== l[1].cls;
  };
  const walk = (start: number, first: { to: number; cls: number; key: number }) => {
    const cells = [start];
    let prev = start;
    let e = first;
    for (;;) {
      used.add(e.key);
      cells.push(e.to);
      const c = e.to;
      if (isStop(c)) break;
      const next = adj.get(c)!.find((n) => n.to !== prev && !used.has(n.key));
      if (!next) break;
      prev = c;
      e = next;
    }
    lines.push({ kind: first.cls === MAJOR ? 'major' : 'minor', pts: smooth(cells, W) });
  };
  for (const [c, l] of adj) {
    if (!isStop(c)) continue;
    for (const e of l) if (!used.has(e.key)) walk(c, e);
  }
  // Whatever is left forms closed loops with no junction.
  for (const [c, l] of adj) for (const e of l) if (!used.has(e.key)) walk(c, e);
  return lines;
}

function smooth(cells: number[], W: number): Float32Array {
  let pts: number[][] = cells.map((c) => [c % W, Math.floor(c / W)]);
  for (let it = 0; it < 2 && pts.length > 2; it++) {
    const out: number[][] = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      if (i > 0) out.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25]);
      if (i < pts.length - 2) out.push([ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  const f = new Float32Array(pts.length * 2);
  pts.forEach(([x, y], i) => {
    f[i * 2] = x;
    f[i * 2 + 1] = y;
  });
  return f;
}
