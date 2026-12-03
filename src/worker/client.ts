import { sketchWorld } from '../gen/sketch';
import { rerollWorld } from '../gen/reroll';
import { buildRoads, type Roads } from '../gen/roads';
import { blankWorld, generateWorld, rederiveWorld, type World } from '../gen/world';
import { buildRender, type RenderBuild, type RenderExtras } from '../render/build';
import { styleById } from '../render/style';
import type { WorkerResponse, WorldJob } from './protocol';

/**
 * Runs world jobs in a Web Worker, so the page keeps responding (pan, zoom,
 * the spinner) while a world is generated or re-derived. Falls back to doing
 * the work on the page if workers are unavailable.
 */
let worker: Worker | null | undefined;
let seq = 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const pending = new Map<number, { resolve: (b: any) => void; reject: (e: Error) => void }>();
/** Second halves of two-step builds still on their way (see RenderBuild.extras). */
const pendingExtras = new Map<number, { resolve: (x: RenderExtras) => void; reject: (e: Error) => void }>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./world.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const r = e.data;
      if (r.ok && 'extras' in r) {
        pendingExtras.get(r.id)?.resolve(r.extras);
        pendingExtras.delete(r.id);
        return;
      }
      const p = pending.get(r.id);
      if (!p) {
        // An error after the first half arrived: the second half will not come.
        if (!r.ok) pendingExtras.get(r.id)?.reject(new Error(r.error));
        pendingExtras.delete(r.id);
        return;
      }
      pending.delete(r.id);
      if (!r.ok) p.reject(new Error(r.error));
      else if ('build' in r) {
        const build = r.build;
        if (!build.symbols && !build.roads && !build.features) {
          build.extras = new Promise<RenderExtras>((resolve, reject) => pendingExtras.set(r.id, { resolve, reject })).then((x) => {
            // Complete the build itself, so adopting it again later (undo, redo) needs no wait.
            build.symbols = x.symbols;
            build.roads = x.roads;
            build.features = x.features;
            build.extras = null;
            return x;
          });
          build.extras.catch(() => {});
        }
        p.resolve(build);
      } else p.resolve(r.roads);
    };
    worker.onerror = (e) => {
      // A broken worker (e.g. failed to load): fail what's pending, work on the page from now on.
      for (const p of [...pending.values(), ...pendingExtras.values()]) p.reject(new Error(e.message || 'The background worker failed'));
      pending.clear();
      pendingExtras.clear();
      worker?.terminate();
      worker = null;
    };
  } catch {
    worker = null;
  }
  return worker;
}

function runLocally(job: WorldJob): RenderBuild {
  const world =
    job.op === 'generate' ? generateWorld(job.params) : job.op === 'blank' ? blankWorld(job.params) : job.op === 'rederive' ? rederiveWorld(job.world) : job.op === 'sketch' ? sketchWorld(job.world, job.sketch) : job.op === 'reroll' ? rerollWorld(job.world, job.reroll) : job.world;
  return buildRender(world, styleById(job.styleId), job.mode);
}

export function runWorldJob(job: WorldJob): Promise<RenderBuild> {
  const w = getWorker();
  if (!w) return Promise.resolve().then(() => runLocally(job));
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ ...job, id });
  });
}

/** Recompute the road network for `world` off the page. */
export function runRoadsJob(world: World): Promise<Roads> {
  const w = getWorker();
  if (!w) return Promise.resolve().then(() => buildRoads(world));
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ op: 'roads', world, id });
  });
}
