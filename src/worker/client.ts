import { blankWorld, generateWorld, rederiveWorld } from '../gen/world';
import { buildRender, type RenderBuild } from '../render/build';
import { styleById } from '../render/style';
import type { WorkerResponse, WorldJob } from './protocol';

/**
 * Runs world jobs in a Web Worker, so the page keeps responding (pan, zoom,
 * the spinner) while a world is generated or re-derived. Falls back to doing
 * the work on the page if workers are unavailable.
 */
let worker: Worker | null | undefined;
let seq = 0;
const pending = new Map<number, { resolve: (b: RenderBuild) => void; reject: (e: Error) => void }>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./world.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const r = e.data;
      const p = pending.get(r.id);
      if (!p) return;
      pending.delete(r.id);
      if (r.ok) p.resolve(r.build);
      else p.reject(new Error(r.error));
    };
    worker.onerror = (e) => {
      // A broken worker (e.g. failed to load): fail what's pending, work on the page from now on.
      for (const p of pending.values()) p.reject(new Error(e.message || 'The background worker failed'));
      pending.clear();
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
    job.op === 'generate' ? generateWorld(job.params) : job.op === 'blank' ? blankWorld(job.params) : job.op === 'rederive' ? rederiveWorld(job.world) : job.world;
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
