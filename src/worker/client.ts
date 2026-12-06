import { sketchWorld } from '../gen/sketch';
import { rerollWorld } from '../gen/reroll';
import { buildRoads, type Roads } from '../gen/roads';
import { blankWorld, generateWorld, rederiveWorld, type World } from '../gen/world';
import { buildRender, type RenderBuild, type RenderExtras } from '../render/build';
import { previewOption } from './preview';
import type { PreviewImage } from '../render/preview';
import { styleById } from '../render/style';
import type { PreviewRequest, WorkerResponse, WorldJob } from './protocol';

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
          build.extras.catch((e) => console.warn('The trees, roads and names could not be drawn in the background:', e));
        }
        p.resolve(build);
      } else if ('roads' in r) p.resolve(r.roads);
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

export interface PreviewJob {
  /** Resolves when every picture has been delivered (never, if cancelled). */
  done: Promise<void>;
  /** Stops the work at once (the worker is replaced). */
  cancel(): void;
}

let previewWorker: Worker | null | undefined;

/**
 * Draws small pictures of several re-rolls in a worker of their own, so neither the page
 * nor a real re-roll waits for them. `onImage(index, image)` is called as each one is ready.
 */
export function runPreviewJob(req: Omit<PreviewRequest, 'id' | 'op'>, onImage: (index: number, image: PreviewImage) => void): PreviewJob {
  const id = ++seq;
  let cancelled = false;
  if (previewWorker === undefined) {
    try {
      previewWorker = new Worker(new URL('./world.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      previewWorker = null;
    }
  }
  const w = previewWorker;
  if (!w) {
    // No workers: one picture per turn of the event loop, so the page can still breathe in between.
    const done = (async () => {
      for (let i = 0; i < req.keys.length && !cancelled; i++) {
        await new Promise((r) => setTimeout(r, 0));
        if (cancelled) return;
        onImage(i, previewOption(req, req.keys[i]));
      }
    })();
    return { done, cancel: () => void (cancelled = true) };
  }
  const done = new Promise<void>((resolve, reject) => {
    w.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const r = e.data;
      if (r.id !== id || cancelled) return;
      if (!r.ok) reject(new Error(r.error));
      else if ('preview' in r) onImage(r.preview.index, r.preview.image);
      else if ('previewDone' in r) resolve();
    };
    w.onerror = (e) => {
      previewWorker = undefined;
      reject(new Error(e.message || 'The background worker failed'));
    };
    w.postMessage({ ...req, op: 'preview', id });
  });
  return {
    done,
    cancel() {
      if (cancelled) return;
      cancelled = true;
      // Terminating is the only way to stop a job that is already running.
      w.terminate();
      if (previewWorker === w) previewWorker = undefined;
    },
  };
}
