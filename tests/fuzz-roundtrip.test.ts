import { describe, expect, it } from 'vitest';
import { createRng, type Rng } from '../src/core/random';
import { MapDoc } from '../src/edit/history';
import {
  addHouse,
  addSettlement,
  deleteHouse,
  deleteKingdom,
  deleteSettlement,
  foundKingdom,
  moveSettlement,
  moveTownToFief,
  paintClaims,
  paintFiefClaims,
  refreshTerritory,
  rerollRealms,
  setSettlementKind,
} from '../src/edit/political-edit';
import { paintLocks } from '../src/edit/lock-edit';
import { applyBrush, carveRiver, digLake, paintBiome } from '../src/edit/terrain-tools';
import { BIOMES } from '../src/gen/biomes';
import { addPin, addText, notesOf } from '../src/gen/notes';
import { MAX_HOUSES_PER_REALM } from '../src/gen/houses';
import { LAND } from '../src/gen/hydrology';
import type { MapParams } from '../src/gen/params';
import { rerollWorld } from '../src/gen/reroll';
import { sketchChanged, sketchWorld } from '../src/gen/sketch';
import { generateWorld, type World } from '../src/gen/world';
import { parseProject, serializeProject } from '../src/io/project';

/**
 * Fuzz: hundreds of random edits (the real edit functions, the way the tools call them, with undo and redo
 * mixed in). After EVERY step the map must be internally consistent, and a saved copy must open again and
 * come back identical (a loader that quietly drops or clamps something shows up as a difference).
 */
const params: MapParams = { seed: 'fuzz-roundtrip', width: 128, height: 88, waterRatio: 0.5, continents: 2, riverDensity: 1, kingdoms: 5, settlementDensity: 1.4 };

/** Everything that is wrong with the world's bookkeeping (empty: consistent). */
export function problems(w: World): string[] {
  const out: string[] = [];
  const { settlements, kingdoms, houses } = w.political;
  const N = w.params.width * w.params.height;
  const W = w.params.width;
  kingdoms.forEach((k, i) => {
    if (k.id !== i) out.push(`kingdom ${i} has id ${k.id}`);
  });
  const ids = new Set<number>();
  for (const s of settlements) {
    if (ids.has(s.id)) out.push(`settlement id ${s.id} twice`);
    ids.add(s.id);
    if (w.hydro.water[s.y * W + s.x] !== LAND) out.push(`settlement ${s.name} stands on water`);
    if (s.kingdom !== w.political.territory[s.y * W + s.x]) out.push(`settlement ${s.name} says realm ${s.kingdom}, the land says ${w.political.territory[s.y * W + s.x]}`);
  }
  const owners = new Map<number, number>();
  for (const k of kingdoms) {
    if (k.capital === -1) continue;
    const cap = settlements.find((s) => s.id === k.capital);
    if (!cap) out.push(`realm ${k.name} has a capital (${k.capital}) that does not exist`);
    else if (cap.kind !== 'capital') out.push(`realm ${k.name}'s capital ${cap.name} is a ${cap.kind}`);
    if (owners.has(k.capital)) out.push(`realm ${k.name} and ${owners.get(k.capital)} share capital ${k.capital}`);
    owners.set(k.capital, k.id);
  }
  for (const s of settlements) if (s.kind === 'capital' && !owners.has(s.id)) out.push(`${s.name} is a capital of no realm`);
  const perRealm = new Map<number, number>();
  const seats = new Set<number>();
  const houseIds = new Set<number>();
  for (const h of houses ?? []) {
    if (houseIds.has(h.id)) out.push(`house id ${h.id} twice`);
    houseIds.add(h.id);
    if (h.kingdom < 0 || h.kingdom >= kingdoms.length) out.push(`house ${h.name} belongs to realm ${h.kingdom}`);
    if (!settlements.some((s) => s.id === h.seat)) out.push(`house ${h.name} sits at ${h.seat}, which does not exist`);
    if (seats.has(h.seat)) out.push(`two houses sit at ${h.seat}`);
    seats.add(h.seat);
    perRealm.set(h.kingdom, (perRealm.get(h.kingdom) ?? 0) + 1);
  }
  for (const [k, n] of perRealm) if (n > MAX_HOUSES_PER_REALM) out.push(`realm ${k} has ${n} houses`);
  if (w.claims) {
    if (w.claims.length !== N) out.push('claims have the wrong size');
    for (let i = 0; i < w.claims.length; i++) if (w.claims[i] > kingdoms.length || w.claims[i] < -1) out.push(`claim ${w.claims[i]} at ${i} with ${kingdoms.length} realms`);
  }
  if (w.fiefClaims) {
    if (w.fiefClaims.length !== N) out.push('fief claims have the wrong size');
    for (let i = 0; i < w.fiefClaims.length; i++) if (w.fiefClaims[i] < 0) out.push(`fief claim ${w.fiefClaims[i]} at ${i}`);
  }
  if (w.political.territory.length !== N) out.push('territory has the wrong size');
  for (let i = 0; i < w.political.territory.length; i++) {
    const t = w.political.territory[i];
    if (t < -1 || t >= kingdoms.length) {
      out.push(`territory ${t} at ${i} with ${kingdoms.length} realms`);
      break;
    }
  }
  for (const f of w.featureNames ?? []) if (f.x < 0 || f.y < 0 || f.x >= w.params.width || f.y >= w.params.height) out.push(`feature name ${f.name} outside the map`);
  return out;
}

/** The saved form, without the time stamp. */
async function saved(w: World): Promise<string> {
  const f = await serializeProject(w, 'vintage');
  // Key order is not data: params are compared with their keys sorted.
  // A house's automatic rank (no `tierSet`) is worked out from its fief again whenever the map is: not source data.
  const houses = f.houses?.map((h) => (h.tierSet ? h : { ...h, tier: undefined }));
  const params = Object.fromEntries(Object.entries(f.params).sort(([a], [b]) => a.localeCompare(b)));
  return JSON.stringify({ ...f, params, ...(houses ? { houses } : {}), savedAt: '' });
}

/** Names of the saved fields that differ between two saved texts. */
function differences(a: string, b: string): string[] {
  const fa = JSON.parse(a) as Record<string, unknown>;
  const fb = JSON.parse(b) as Record<string, unknown>;
  return Object.keys({ ...fa, ...fb }).filter((k) => JSON.stringify(fa[k]) !== JSON.stringify(fb[k]));
}

async function roundTrip(w: World): Promise<string[]> {
  const a = await saved(w);
  const { world, repairs } = (await parseProject(a)) as Awaited<ReturnType<typeof parseProject>> & { repairs?: string[] };
  const b = await saved(world);
  const out: string[] = [];
  // The borders on screen are what opening the saved file works out again (nothing left stale after an edit).
  const t = w.political.territory;
  const u = world.political.territory;
  let off = 0;
  for (let i = 0; i < t.length; i++) if (t[i] !== u[i]) off++;
  if (off) out.push(`${off} cells have another owner after save and open`);
  if (repairs?.length) out.push(`opening repaired: ${repairs.join('; ')}`);
  if (a !== b) {
    const fa = JSON.parse(a) as Record<string, unknown>;
    const fb = JSON.parse(b) as Record<string, unknown>;
    const keys = Object.keys({ ...fa, ...fb }).filter((k) => JSON.stringify(fa[k]) !== JSON.stringify(fb[k]));
    for (const k of ['settlements', 'houses', 'kingdoms'] as const) {
      const x = (fa[k] ?? []) as unknown[];
      const y = (fb[k] ?? []) as unknown[];
      for (let i = 0; i < Math.max(x.length, y.length); i++)
        if (JSON.stringify(x[i]) !== JSON.stringify(y[i])) {
          out.push(`${k}[${i}] ${JSON.stringify(x[i])} ≠ ${JSON.stringify(y[i])}`);
          break;
        }
    }
    out.push(`not identical after save and open: ${keys.map((k) => (k === 'params' || k === 'kingdoms' ? `${k} ${JSON.stringify(fa[k]).slice(0, 400)} ≠ ${JSON.stringify(fb[k]).slice(0, 400)}` : k)).join(', ')}`);
  }
  return out;
}

const land = (w: World, rng: Rng): number => {
  const N = w.heights.length;
  for (let i = 0; i < 200; i++) {
    const c = rng.int(0, N - 1);
    if (w.hydro.water[c] === LAND) return c;
  }
  return -1;
};

type Op = { name: string; run: (doc: MapDoc, rng: Rng) => void | Promise<void> };

function edit(doc: MapDoc, label: string, fn: () => void, rederive = false): void {
  doc.begin();
  fn();
  if (!doc.commit(label, rederive ? { rederive: true } : { kind: 'political' })) doc.cancel();
}

const OPS: Op[] = [
  {
    name: 'add settlement',
    run: (doc, rng) => {
      const c = land(doc.world, rng);
      if (c < 0) return;
      const W = doc.world.params.width;
      edit(doc, 'Add', () => addSettlement(doc.world, c % W, Math.floor(c / W), rng.pick(['town', 'village', 'fort'] as const)));
    },
  },
  {
    name: 'move settlement',
    run: (doc, rng) => {
      const list = doc.world.political.settlements;
      if (!list.length) return;
      const s = rng.pick(list);
      const c = land(doc.world, rng);
      if (c < 0) return;
      const W = doc.world.params.width;
      edit(doc, 'Move', () => {
        // As the tool does when the drag ends.
        const realm = s.kingdom;
        const seat = (doc.world.political.houses ?? []).some((h) => h.seat === s.id);
        if (moveSettlement(doc.world, s.id, c % W, Math.floor(c / W)) && (s.kind === 'capital' || seat || s.kingdom !== realm)) refreshTerritory(doc.world);
      });
    },
  },
  {
    name: 'delete settlement',
    run: (doc, rng) => {
      const list = doc.world.political.settlements;
      if (list.length) edit(doc, 'Delete', () => deleteSettlement(doc.world, rng.pick(list).id));
    },
  },
  {
    name: 'change rank',
    run: (doc, rng) => {
      const list = doc.world.political.settlements;
      if (list.length) edit(doc, 'Rank', () => setSettlementKind(doc.world, rng.pick(list).id, rng.pick(['capital', 'town', 'village', 'fort'] as const)));
    },
  },
  {
    name: 'found kingdom',
    run: (doc, rng) => {
      const list = doc.world.political.settlements.filter((s) => s.kind !== 'capital');
      if (list.length) edit(doc, 'Found', () => foundKingdom(doc.world, rng.pick(list).id));
    },
  },
  {
    name: 'delete kingdom',
    run: (doc, rng) => {
      const ks = doc.world.political.kingdoms;
      if (ks.length) edit(doc, 'Dissolve', () => deleteKingdom(doc.world, rng.pick(ks).id));
    },
  },
  {
    name: 'paint realm',
    run: (doc, rng) => {
      const ks = doc.world.political.kingdoms;
      const W = doc.world.params.width;
      const c = land(doc.world, rng);
      if (c < 0) return;
      edit(doc, 'Paint realm', () => {
        paintClaims(doc.world, c % W, Math.floor(c / W), rng.range(2, 9), ks.length && rng.chance(0.8) ? rng.int(0, ks.length - 1) : -1);
        refreshTerritory(doc.world);
      });
    },
  },
  {
    name: 'paint fief',
    run: (doc, rng) => {
      const hs = doc.world.political.houses ?? [];
      const W = doc.world.params.width;
      const c = land(doc.world, rng);
      if (c < 0 || !hs.length) return;
      edit(doc, 'Paint fief', () => {
        paintFiefClaims(doc.world, c % W, Math.floor(c / W), rng.range(2, 9), rng.pick(hs).id);
        refreshTerritory(doc.world);
      });
    },
  },
  {
    name: 'add house',
    run: (doc, rng) => {
      const ks = doc.world.political.kingdoms;
      if (ks.length) edit(doc, 'Add house', () => addHouse(doc.world, rng.pick(ks).id));
    },
  },
  {
    name: 'delete house',
    run: (doc, rng) => {
      const hs = doc.world.political.houses ?? [];
      if (hs.length) edit(doc, 'Delete house', () => deleteHouse(doc.world, rng.pick(hs).id));
    },
  },
  {
    name: 'move town to fief',
    run: (doc, rng) => {
      const hs = doc.world.political.houses ?? [];
      const ss = doc.world.political.settlements;
      if (hs.length && ss.length) edit(doc, 'Move town', () => moveTownToFief(doc.world, rng.pick(ss).id, rng.pick(hs).id));
    },
  },
  {
    name: 're-roll realms',
    run: (doc, rng) => {
      edit(doc, 'Re-roll realms', () => {
        doc.world.params = { ...doc.world.params, kingdoms: rng.int(1, 9) };
        rerollRealms(doc.world, rng.int(1, 99));
      });
    },
  },
  {
    name: 'brush',
    run: (doc, rng) => {
      const { width: W, height: H } = doc.world.params;
      const mode = rng.pick(['raise', 'lower', 'smooth'] as const);
      edit(
        doc,
        'Brush',
        () => {
          const x = rng.int(0, W - 1);
          const y = rng.int(0, H - 1);
          for (let i = 0; i < 25; i++) applyBrush(doc.world.heights, W, H, x, y, rng.range(3, 12), 1, mode);
        },
        true,
      );
    },
  },
  {
    name: 'sketch land / cut sea',
    run: (doc, rng) => {
      const { width: W, height: H } = doc.world.params;
      const cx = rng.range(15, W - 15);
      const cy = rng.range(15, H - 15);
      const r = rng.range(6, 18);
      const points: [number, number][] = [];
      for (let i = 0; i < 10; i++) points.push([cx + Math.cos((i / 10) * 6.283) * r, cy + Math.sin((i / 10) * 6.283) * r]);
      const next = sketchWorld(doc.world, { points, mode: rng.chance(0.5) ? 'add' : 'cut', roughness: 0.3, spines: [] });
      // As the app: a sketch that changed nothing is not an undo step.
      if (sketchChanged(doc.world, next)) doc.replace(next, 'Sketch', { edited: true });
    },
  },
  {
    name: 'paint biome',
    run: (doc, rng) => {
      const { width: W, height: H } = doc.world.params;
      edit(
        doc,
        'Paint biome',
        () => {
          const w = doc.world;
          paintBiome(w.biomeOverride, w.biome, w.hydro.water, W, H, rng.int(0, W - 1), rng.int(0, H - 1), rng.range(3, 10), rng.chance(0.2) ? 255 : rng.int(0, BIOMES.length - 1));
        },
        true,
      );
    },
  },
  {
    name: 'draw river',
    run: (doc, rng) => {
      const { width: W, height: H } = doc.world.params;
      const c = land(doc.world, rng);
      if (c < 0) return;
      const x = c % W;
      const y = Math.floor(c / W);
      edit(
        doc,
        'River',
        () => {
          const carved = carveRiver(doc.world.heights, W, H, doc.world.hydro.water, [[x, y], [Math.min(W - 1, Math.max(0, x + rng.int(-25, 25))), Math.min(H - 1, Math.max(0, y + rng.int(-25, 25)))]]);
          if (carved) doc.world.springs.push(carved.spring);
        },
        true,
      );
    },
  },
  {
    name: 'dig lake',
    run: (doc, rng) => {
      const { width: W, height: H } = doc.world.params;
      const c = land(doc.world, rng);
      if (c < 0) return;
      const x = c % W;
      const y = Math.floor(c / W);
      edit(
        doc,
        'Lake',
        () => {
          const lake = digLake(doc.world.heights, W, H, doc.world.hydro.water, [[x, y], [x + 4, y + 2]], rng.range(2, 5));
          if (lake && !doc.world.lakeSeeds.includes(lake.seed)) doc.world.lakeSeeds = [...doc.world.lakeSeeds, lake.seed];
        },
        true,
      );
    },
  },
  {
    name: 'lock area',
    run: (doc, rng) => {
      const { width: W } = doc.world.params;
      const c = land(doc.world, rng);
      if (c < 0) return;
      edit(doc, 'Lock', () => {
        paintLocks(doc.world, c % W, Math.floor(c / W), rng.range(3, 9), rng.chance(0.7));
      });
    },
  },
  {
    name: 'pins and area names',
    run: (doc, rng) => {
      const { width: W, height: H } = doc.world.params;
      const x = rng.range(5, W - 5);
      const y = rng.range(5, H - 5);
      doc.begin();
      const n = notesOf(doc.world);
      doc.world.notes = n;
      addPin(n, 'ruins', x, y);
      addText(n, ([[x, y], [x + 10, y + 3], [x + 20, y]] as [number, number][]).map(([a, b]) => [Math.min(W, Math.max(0, a)), Math.min(H, Math.max(0, b))] as [number, number]), 'Fuzz'); // as the tool keeps it inside the map
      if (!doc.commit('Notes', { kind: 'meta' })) doc.cancel();
    },
  },
  {
    name: 'edit realm and town details',
    run: (doc, rng) => {
      const ks = doc.world.political.kingdoms;
      const ss = doc.world.political.settlements;
      edit(doc, 'Details', () => {
        if (ks.length) rng.pick(ks).name = `Realm ${rng.int(0, 999)}`;
        if (ss.length) {
          const s = rng.pick(ss);
          s.population = rng.int(10, 90000);
          s.notes = 'fuzz';
        }
      });
    },
  },
  {
    name: 're-roll terrain',
    run: (doc, rng) => {
      const next = rerollWorld(doc.world, { terrain: true, climate: rng.chance(0.3), realms: rng.chance(0.4), keep: rng.chance(0.7), key: String(rng.int(1, 999)) });
      doc.replace(next, 'Re-roll', { edited: true, sculpt: false });
    },
  },
];

async function fuzz(seed: string, steps: number, withUndo: boolean, every: number): Promise<void> {
  const rng = createRng(seed);
  const doc = new MapDoc(generateWorld({ ...params, seed }));
  const log: string[] = [];
  const fail = (why: string[], at: number) => {
    throw new Error(`seed ${seed}, step ${at} (${log.slice(-6).join(' → ')}): ${why.slice(0, 5).join(' | ')}`.slice(0, 1500));
  };
  for (let i = 0; i < steps; i++) {
    let op: Op;
    if (withUndo && i > 3 && rng.chance(0.25)) {
      const undo = rng.chance(0.6);
      op = { name: undo ? 'undo' : 'redo', run: () => void (undo ? doc.undo() : doc.redo()) };
    } else op = rng.pick(OPS);
    log.push(op.name);
    await op.run(doc, rng);
    const bad = problems(doc.world);
    if (bad.length) fail(bad, i);
    if (i % every === every - 1) {
      const trip = await roundTrip(doc.world);
      if (trip.length) fail(trip, i);
    }
  }
  const trip = await roundTrip(doc.world);
  if (trip.length) fail(trip, steps);
}

describe('random edits keep the map consistent, saveable and openable', () => {
  // FUZZ_SEEDS=40 npx vitest run tests/fuzz-roundtrip.test.ts  runs a much bigger campaign than CI does.
  const SEEDS = Number(process.env.FUZZ_SEEDS ?? 3);
  const FROM = Number(process.env.FUZZ_FROM ?? 0);
  for (let n = FROM; n < FROM + SEEDS; n++) {
    const seed = `fuzz-${n}`;
    it(`${seed}: 120 edits with undo and redo`, async () => {
      await fuzz(seed, 120, true, 10);
    }, 240_000);
  }

  it('every undo step gives back exactly the map from before that step, every redo the map after it', async () => {
    for (const seed of Array.from({ length: Math.max(2, Number(process.env.FUZZ_SEEDS ?? 2)) }, (_, n) => `fuzz-undo-${n}`)) {
      const rng = createRng(seed);
      const doc = new MapDoc(generateWorld({ ...params, seed }));
      const states = [await saved(doc.world)];
      const names: string[] = [];
      for (let i = 0; i < 40; i++) {
        const op = rng.pick(OPS);
        await op.run(doc, rng);
        const s = await saved(doc.world);
        // An edit that changed nothing makes no undo step.
        if (s !== states[states.length - 1]) {
          states.push(s);
          names.push(op.name);
        }
        expect(problems(doc.world)).toEqual([]);
      }
      expect(states.length).toBeGreaterThan(8);
      let steps = 0;
      const probe = doc as unknown as { undoStack: unknown[] };
      steps = probe.undoStack.length;
      expect(steps, `${seed}: one undo step per edit that changed something`).toBe(states.length - 1);
      for (let k = states.length - 2; k >= 0; k--) {
        doc.undo();
        expect(problems(doc.world), `${seed}: undo of ${names[k]}`).toEqual([]);
        expect(differences(states[k], await saved(doc.world)), `${seed}: undo of ${names[k]}`).toEqual([]);
      }
      for (let k = 1; k < states.length; k++) {
        doc.redo();
        expect(problems(doc.world), `${seed}: redo of ${names[k - 1]}`).toEqual([]);
        expect(differences(states[k], await saved(doc.world)), `${seed}: redo of ${names[k - 1]}`).toEqual([]);
      }
    }
  }, 240_000);
});
