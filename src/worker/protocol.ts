import type { MapParams } from '../gen/params';
import type { RerollOptions } from '../gen/reroll';
import type { Roads } from '../gen/roads';
import type { Sketch } from '../gen/sketch';
import type { World } from '../gen/world';
import type { RenderBuild, RenderExtras } from '../render/build';
import type { PreviewImage } from '../render/preview';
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
  | (Base & { op: 'render'; world: World })
  /** Draw a sketched continent (or cut sea) into the world, then re-derive it. */
  | (Base & { op: 'sketch'; world: World; sketch: Sketch })
  /** Draw the ground inside the coast again (see gen/reroll.ts). */
  | (Base & { op: 'reroll'; world: World; reroll: RerollOptions });

/** Small pictures of several re-rolls (one worker message per picture, then a final one). Own worker: it never delays real work. */
export interface PreviewRequest {
  id: number;
  op: 'preview';
  styleId: string;
  world: World;
  /** The options of the re-roll; each key makes one option. */
  reroll: Omit<RerollOptions, 'key'>;
  keys: string[];
}

/** Just the roads, after settlements were added, moved or deleted. */
export interface RoadsRequest {
  id: number;
  op: 'roads';
  world: World;
}

export type WorkerResponse =
  | { id: number; ok: true; build: RenderBuild }
  /** The second message of a two-step build (see RenderBuild.extras). */
  | { id: number; ok: true; extras: RenderExtras }
  | { id: number; ok: true; roads: Roads }
  | { id: number; ok: true; preview: { index: number; image: PreviewImage } }
  | { id: number; ok: true; previewDone: true }
  | { id: number; ok: false; error: string };

/** A request without its id (the client assigns one). */
export type WorldJob = WorkerRequest extends infer R ? (R extends WorkerRequest ? Omit<R, 'id'> : never) : never;
