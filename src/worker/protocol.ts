import type { MapParams } from '../gen/params';
import type { World } from '../gen/world';
import type { RenderBuild } from '../render/build';
import type { LandColoring } from '../render/style';

interface Base {
  id: number;
  styleId: string;
  mode: LandColoring;
}

export type WorkerRequest =
  | (Base & { op: 'generate'; params: MapParams })
  | (Base & { op: 'blank'; params: MapParams })
  | (Base & { op: 'rederive'; world: World })
  | (Base & { op: 'render'; world: World });

export type WorkerResponse = { id: number; ok: true; build: RenderBuild } | { id: number; ok: false; error: string };

/** A request without its id (the client assigns one). */
export type WorldJob = WorkerRequest extends infer R ? (R extends WorkerRequest ? Omit<R, 'id'> : never) : never;
