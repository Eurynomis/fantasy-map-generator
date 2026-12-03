/// <reference lib="webworker" />
import { blankWorld, generateWorld, rederiveWorld } from '../gen/world';
import { buildRenderBase, buildRenderExtras, buildTransferables, extrasTransferables } from '../render/build';
import { styleById } from '../render/style';
import { sketchWorld } from '../gen/sketch';
import { rerollWorld } from '../gen/reroll';
import { buildRoads } from '../gen/roads';
import { previewOption } from './preview';
import type { PreviewRequest, RoadsRequest, WorkerRequest, WorkerResponse } from './protocol';

/**
 * Heavy, pure work off the page: world generation and re-derivation
 * (heightmap, climate, hydrology, biomes, realms) plus everything the
 * renderer derives from a world (terrain raster, contours, symbol placement).
 */
self.onmessage = (e: MessageEvent<WorkerRequest | RoadsRequest | PreviewRequest>) => {
  const req = e.data;
  try {
    if (req.op === 'preview') {
      const scope = self as unknown as DedicatedWorkerGlobalScope;
      req.keys.forEach((key, index) => {
        const image = previewOption(req, key);
        const res: WorkerResponse = { id: req.id, ok: true, preview: { index, image } };
        scope.postMessage(res, [image.rgba.buffer]);
      });
      const done: WorkerResponse = { id: req.id, ok: true, previewDone: true };
      scope.postMessage(done);
      return;
    }
    if (req.op === 'roads') {
      const roads = buildRoads(req.world);
      const res: WorkerResponse = { id: req.id, ok: true, roads };
      (self as unknown as DedicatedWorkerGlobalScope).postMessage(res, roads.lines.map((l) => l.pts.buffer as ArrayBuffer));
      return;
    }
    const world =
      req.op === 'generate' ? generateWorld(req.params) : req.op === 'blank' ? blankWorld(req.params) : req.op === 'rederive' ? rederiveWorld(req.world) : req.op === 'sketch' ? sketchWorld(req.world, req.sketch) : req.op === 'reroll' ? rerollWorld(req.world, req.reroll) : req.world;
    // Two steps: the ground first (the page shows the map), then what goes on top of it.
    const style = styleById(req.styleId);
    const build = buildRenderBase(world, style, req.mode);
    const res: WorkerResponse = { id: req.id, ok: true, build };
    // (The world itself is copied, not transferred: the second step still needs it.)
    const scope = self as unknown as DedicatedWorkerGlobalScope;
    scope.postMessage(res, buildTransferables(build));
    const extras = buildRenderExtras(world, style);
    const more: WorkerResponse = { id: req.id, ok: true, extras };
    scope.postMessage(more, extrasTransferables(extras));
  } catch (err) {
    const res: WorkerResponse = { id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) };
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(res);
  }
};
