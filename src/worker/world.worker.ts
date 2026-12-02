/// <reference lib="webworker" />
import { blankWorld, generateWorld, rederiveWorld } from '../gen/world';
import { buildRender, buildTransferables } from '../render/build';
import { styleById } from '../render/style';
import { buildRoads } from '../gen/roads';
import type { RoadsRequest, WorkerRequest, WorkerResponse } from './protocol';

/**
 * Heavy, pure work off the page: world generation and re-derivation
 * (heightmap, climate, hydrology, biomes, realms) plus everything the
 * renderer derives from a world (terrain raster, contours, symbol placement).
 */
self.onmessage = (e: MessageEvent<WorkerRequest | RoadsRequest>) => {
  const req = e.data;
  try {
    if (req.op === 'roads') {
      const roads = buildRoads(req.world);
      const res: WorkerResponse = { id: req.id, ok: true, roads };
      (self as unknown as DedicatedWorkerGlobalScope).postMessage(res, roads.lines.map((l) => l.pts.buffer as ArrayBuffer));
      return;
    }
    const world =
      req.op === 'generate' ? generateWorld(req.params) : req.op === 'blank' ? blankWorld(req.params) : req.op === 'rederive' ? rederiveWorld(req.world) : req.world;
    const build = buildRender(world, styleById(req.styleId), req.mode);
    const res: WorkerResponse = { id: req.id, ok: true, build };
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(res, buildTransferables(build));
  } catch (err) {
    const res: WorkerResponse = { id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) };
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(res);
  }
};
