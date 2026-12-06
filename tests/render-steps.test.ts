// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { generateWorld } from '../src/gen/world';
import { Renderer, type FrameEnv } from '../src/render/renderer';
import { drain } from '../src/core/slices';
import { VINTAGE, VIVID } from '../src/render/style';

/** Every drawing call and property set, in order; save/restore depth; the current transform. */
interface Rec {
  log: string[];
  depth: number;
  transform: number[];
  alpha: number;
}

/** A 2D context that does nothing but remember what it was asked to do. */
function recordingContext(canvas: HTMLCanvasElement, rec: Rec): CanvasRenderingContext2D {
  const stack: { transform: number[]; alpha: number }[] = [];
  const handlers: Record<string, (...a: unknown[]) => unknown> = {
    save: () => {
      rec.depth++;
      stack.push({ transform: [...rec.transform], alpha: rec.alpha });
      rec.log.push('save');
    },
    restore: () => {
      rec.depth--;
      const s = stack.pop();
      if (s) {
        rec.transform = s.transform;
        rec.alpha = s.alpha;
      }
      rec.log.push('restore');
    },
    setTransform: (...a) => {
      const m = a.length === 1 ? (a[0] as { a: number; b: number; c: number; d: number; e: number; f: number }) : null;
      rec.transform = m ? [m.a, m.b, m.c, m.d, m.e, m.f] : (a as number[]);
      rec.log.push(`setTransform(${rec.transform.join(',')})`);
    },
    getTransform: () => ({ a: rec.transform[0], b: rec.transform[1], c: rec.transform[2], d: rec.transform[3], e: rec.transform[4], f: rec.transform[5] }),
    measureText: (t) => ({ width: String(t).length * 6 }),
    getImageData: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(Number(w) * Number(h) * 4), width: w, height: h }),
    createLinearGradient: () => ({ addColorStop: () => undefined }),
    createRadialGradient: () => ({ addColorStop: () => undefined }),
    createPattern: () => ({}),
    rect: (...a) => void rec.log.push(`rect(${a.join(',')}) @${rec.transform.join(',')}`),
  };
  const state: Record<string, unknown> = { canvas };
  return new Proxy(state, {
    get(_t, name: string) {
      if (name in handlers) return handlers[name];
      if (name in state) return state[name];
      return (...a: unknown[]) => void rec.log.push(`${name}(${a.length})`);
    },
    set(_t, name: string, value) {
      state[name] = value;
      if (name === 'globalAlpha') rec.alpha = Number(value);
      rec.log.push(`${name}=${typeof value === 'object' ? 'obj' : String(value)}`);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

const recs = new Map<HTMLCanvasElement, Rec>();
const fresh = (): Rec => ({ log: [], depth: 0, transform: [1, 0, 0, 1, 0, 0], alpha: 1 });
const recOf = (c: HTMLCanvasElement) => recs.get(c) ?? recs.set(c, fresh()).get(c)!;

beforeAll(() => {
  // Outlines only need somewhere to put their points: any method works and does nothing.
  (globalThis as { Path2D?: unknown }).Path2D = class {
    constructor() {
      return new Proxy(this, { get: (t, k) => (k in t ? (t as never)[k] : () => undefined) });
    }
  };
  (globalThis as { ImageData?: unknown }).ImageData ??= class {
    constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
  };
  const ctxs = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    let c = ctxs.get(this);
    if (!c) ctxs.set(this, (c = recordingContext(this, recOf(this))));
    return c;
  } as never;
});

afterEach(() => {
  vi.restoreAllMocks();
});

const params = { ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 288, height: 192 };
const world = generateWorld(params);

/** A renderer over a 600 × 400 canvas, with the map built and the first-session shortcuts out of the way. */
function makeRenderer(style = VINTAGE) {
  const holder = document.createElement('div');
  const canvas = document.createElement('canvas');
  holder.append(canvas);
  document.body.append(holder);
  const r = new Renderer(canvas, style);
  const p = r as unknown as { cssW: number; cssH: number; firstPaint: boolean };
  p.cssW = 600;
  p.cssH = 400;
  canvas.width = 600;
  canvas.height = 400;
  r.setWorld(world);
  p.firstPaint = false;
  r.fit();
  return { r, canvas, priv: r as unknown as Record<string, unknown> & { frameJob: unknown; snap: HTMLCanvasElement | null; snapCam: { x: number; y: number; zoom: number } | null; dirty: boolean; layersEl: unknown } };
}

describe('a frame drawn in steps', () => {
  it('can be dropped at any step without leaving the canvas in a state the next frame would inherit', () => {
    for (const style of [VINTAGE, VIVID]) {
      const { r, canvas } = makeRenderer(style);
      const view = { x0: 0, y0: 0, x1: params.width, y1: params.height };
      const env = (): FrameEnv => ({ flush: () => undefined });
      // How many steps the whole frame has.
      const probe = document.createElement('canvas');
      probe.width = 600;
      probe.height = 400;
      const total = (() => {
        const g = r.drawMapSteps(probe.getContext('2d')!, 2, view, undefined, env());
        let n = 0;
        while (!g.next().done) n++;
        return n;
      })();
      expect(total).toBeGreaterThan(20);
      for (let stop = 0; stop <= total; stop++) {
        const c = document.createElement('canvas');
        c.width = 600;
        c.height = 400;
        const ctx = c.getContext('2d')!;
        const rec = recOf(c);
        const g = r.drawMapSteps(ctx, 2, view, undefined, env());
        for (let i = 0; i < stop; i++) g.next();
        g.return(undefined); // what aborting a job does
        expect(rec.depth, `${style.id}: saved states left behind when stopped at step ${stop}`).toBe(0);
        expect(rec.alpha, `${style.id}: transparency left behind when stopped at step ${stop}`).toBe(1);
      }
      expect(canvas).toBeTruthy();
    }
  });

  it('splits big shapes into bands that tile the canvas exactly, on whole pixels, with the view transform back in place for the drawing', () => {
    const { r } = makeRenderer();
    const c = document.createElement('canvas');
    c.width = 600;
    c.height = 400;
    const ctx = c.getContext('2d')!;
    const rec = recOf(c);
    ctx.setTransform(2.5, 0, 0, 2.5, -13.7, 4.2);
    rec.log.length = 0;
    const seen: number[][] = [];
    const g = (r as unknown as { banded: (ctx: CanvasRenderingContext2D, env: FrameEnv | undefined, n: number, draw: () => void) => Generator<void> }).banded(ctx, { flush: () => undefined }, 3, () => seen.push([...rec.transform]));
    drain(g);
    expect(seen).toHaveLength(3);
    for (const t of seen) expect(t).toEqual([2.5, 0, 0, 2.5, -13.7, 4.2]);
    const bands = rec.log.filter((l) => l.startsWith('rect(')).map((l) => l.match(/^rect\(([^)]*)\) @(.*)$/)!);
    expect(bands).toHaveLength(3);
    let y = 0;
    for (const [, args, tf] of bands) {
      const [x, y0, w, h] = args.split(',').map(Number);
      expect(tf).toBe('1,0,0,1,0,0'); // clipped in device pixels, not in the scaled view
      expect([x, w]).toEqual([0, 600]);
      expect(Number.isInteger(y0) && Number.isInteger(h)).toBe(true);
      expect(y0).toBe(y); // no gap, no overlap
      y += h;
    }
    expect(y).toBe(400);
    expect(rec.depth).toBe(0);
  });

  it('draws a shape whole when nothing is slicing (an export, a thumbnail)', () => {
    const { r } = makeRenderer();
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d')!;
    let calls = 0;
    drain((r as unknown as { banded: (ctx: CanvasRenderingContext2D, env: FrameEnv | undefined, n: number, draw: () => void) => Generator<void> }).banded(ctx, undefined, 3, () => calls++));
    expect(calls).toBe(1);
  });
});

describe('the sharp frame after a gesture', () => {
  const settled = async (priv: { frameJob: unknown }) => vi.waitFor(() => expect(priv.frameJob).toBeNull(), { timeout: 5000 });

  /** A renderer that has shown one frame, then been moved to a new view. */
  function moved(sliced: boolean) {
    const t = makeRenderer();
    t.r.slicedFrames = sliced;
    t.r.draw(); // the first frame: drawn at once, there is nothing to show meanwhile
    expect(t.priv.snap).toBeTruthy();
    t.r.camera = { x: t.r.camera.x - 40, y: t.r.camera.y - 25, zoom: t.r.camera.zoom * 1.5 };
    return t;
  }

  it('is drawn in slices while the last frame stays up, and shows what it found only when it is whole', async () => {
    const { r, priv } = moved(true);
    const p = priv as unknown as Record<string, unknown> & { slicer: { tick(): void; opts: { budget: number } } };
    p.slicer.opts.budget = 0; // the fake canvas is instant: one step a turn, so that every step is looked at
    // What hit tests, drop checks and the keep-clear of labels read: it all belongs to the frame on show.
    const shown = () => ['placed', 'placedFeatures', 'placedFiefs', 'placedNotes', 'symbolKeepOut', 'landmarkKeepOut', 'overlayFeatures', 'overlayNameBoxes', 'overlayNotes'].map((k) => (p as Record<string, unknown>)[k]);
    const before = { fields: shown(), cam: priv.snapCam };
    const mid: boolean[] = [];
    const tick = p.slicer.tick.bind(p.slicer);
    p.slicer.tick = () => {
      tick();
      if (priv.frameJob) mid.push(shown().every((v, i) => v === before.fields[i]) && priv.snapCam === before.cam);
    };
    r.draw();
    expect(priv.frameJob).not.toBeNull(); // started, not finished: no long task
    await settled(priv);
    expect(mid.length).toBeGreaterThan(3); // it really did take several turns
    expect(mid.every(Boolean)).toBe(true); // and nothing showed until the last
    expect(priv.snapCam).toEqual(r.camera);
    expect(priv.dirty).toBe(false);
    expect(r.placed).not.toBe(before.fields[0]);
  });

  it('is dropped, and the old frame kept, when the next gesture starts', async () => {
    const { r, priv } = moved(true);
    const before = { placed: r.placed, cam: priv.snapCam };
    r.draw();
    expect(priv.frameJob).not.toBeNull();
    r.requestView();
    expect(priv.frameJob).toBeNull();
    await new Promise((res) => setTimeout(res, 40));
    expect(priv.snapCam).toBe(before.cam);
    expect(r.placed).toBe(before.placed);
  });

  it('is dropped when the content changes, and the change is drawn instead', async () => {
    const { r, priv } = moved(true);
    r.draw();
    expect(priv.frameJob).not.toBeNull();
    r.requestDraw();
    expect(priv.frameJob).toBeNull();
    expect(priv.dirty).toBe(true);
  });

  it('is drawn in one go when slicing is switched off, as before', () => {
    const { r, priv } = moved(false);
    r.draw();
    expect(priv.frameJob).toBeNull();
    expect(priv.snapCam).toEqual(r.camera);
  });

  it('is not sliced when the canvas has just been resized: there would be nothing to show meanwhile', () => {
    const { r, canvas, priv } = moved(true);
    canvas.width = 640; // a resize clears the canvas and makes the old frame the wrong size
    r.draw();
    expect(priv.frameJob).toBeNull();
  });
});

describe('a political edit', () => {
  type P = Record<string, unknown> & { frameJob: unknown; softDirty: boolean; dirty: boolean; kingdoms: unknown; fiefGeom: unknown; polSlicer: { opts: { budget: number }; active: boolean } };
  const settledFrame = async (priv: { frameJob: unknown }) => vi.waitFor(() => expect(priv.frameJob).toBeNull(), { timeout: 5000 });

  function shown() {
    const t = makeRenderer();
    t.r.draw();
    return { ...t, p: t.priv as unknown as P };
  }

  it('redraws from the last frame in slices (a soft draw) instead of stalling on a full redraw', async () => {
    const { r, p } = shown();
    r.requestDraw(true);
    expect(p.dirty).toBe(false);
    expect(p.softDirty).toBe(true);
    r.draw();
    expect(p.frameJob).not.toBeNull(); // started in slices
    expect(p.softDirty).toBe(false);
    await settledFrame(p);
  });

  it('is drawn in one go when slicing is switched off', () => {
    const { r, p } = shown();
    r.slicedFrames = false;
    r.requestDraw(true);
    expect(p.dirty).toBe(true);
    r.draw();
    expect(p.frameJob).toBeNull();
    expect(p.dirty).toBe(false);
  });

  it('is not drawn from a stale frame when something else changes at the same time', () => {
    const { r, p } = shown();
    r.requestDraw(true);
    r.requestDraw(); // a hard change: the old frame is no stand-in for it
    expect(p.dirty).toBe(true);
    r.draw();
    expect(p.frameJob).toBeNull();
    expect(p.softDirty).toBe(false);
  });

  it('rebuilds the outlines in slices, keeps the old ones up meanwhile, and survives redraw requests', async () => {
    const { r, p } = shown();
    p.polSlicer.opts.budget = 0; // one step a turn
    const oldK = p.kingdoms;
    const oldF = p.fiefGeom;
    r.rebuildPoliticalSliced();
    expect(p.polSlicer.active).toBe(true);
    expect(p.kingdoms).toBe(oldK);
    expect(p.fiefGeom).toBe(oldF);
    r.requestDraw(); // a redraw request (roads arriving, a toggle…) must not kill the rebuild
    expect(p.polSlicer.active).toBe(true);
    await vi.waitFor(() => expect(p.polSlicer.active).toBe(false), { timeout: 5000 });
    expect(p.kingdoms).not.toBe(oldK);
    expect(p.fiefGeom).not.toBe(oldF);
  });

  it('drops a rebuild for a world that is no longer on show', async () => {
    const { r, p } = shown();
    p.polSlicer.opts.budget = 0;
    const oldK = p.kingdoms;
    r.rebuildPoliticalSliced();
    (r as unknown as { world: unknown }).world = generateWorld({ ...params, seed: 'northern-shore-7583' });
    await vi.waitFor(() => expect(p.polSlicer.active).toBe(false), { timeout: 5000 });
    expect(p.kingdoms).toBe(oldK);
  });

  it('a blocking rebuild replaces a sliced one that is still going', () => {
    const { r, p } = shown();
    p.polSlicer.opts.budget = 0;
    r.rebuildPoliticalSliced();
    r.rebuildPolitical();
    expect(p.polSlicer.active).toBe(false);
  });

  it('tells a caller when the frame with the new outlines goes up, just before it does, and not for an earlier frame', async () => {
    const { r, p } = shown();
    p.polSlicer.opts.budget = 0;
    const seen: { inFrameJob: boolean; rebuilding: boolean }[] = [];
    // `inFrameJob`: the frame is still being finished, so the old one is still what is on show.
    r.afterPoliticalFrame(() => seen.push({ inFrameJob: p.frameJob !== null, rebuilding: p.polSlicer.active }));
    r.rebuildPoliticalSliced();
    // A frame that goes up now still has the old outlines: not the one waited for.
    expect((r as unknown as { flushFrameWaiters(): boolean }).flushFrameWaiters()).toBe(false);
    expect(seen).toHaveLength(0);
    // A frame for a moved camera while the outlines are still being made is not the one waited for.
    r.camera = { ...r.camera, x: r.camera.x - 10 };
    r.draw();
    await vi.waitFor(() => expect(seen).toHaveLength(1), { timeout: 5000 });
    expect(seen[0]).toEqual({ inFrameJob: true, rebuilding: false });
    await settledFrame(p);
    r.requestDraw(true);
    r.draw();
    await settledFrame(p);
    expect(seen).toHaveLength(1); // once
  });

  it('keeps the tool overlay (a painted wash, the brush ring) up over the stale frame while the new one is drawn', async () => {
    const { r, p } = shown();
    const overlay = vi.fn();
    r.toolOverlay = overlay;
    r.requestDraw(true);
    r.draw();
    expect(p.frameJob).not.toBeNull();
    const n = overlay.mock.calls.length;
    expect(n).toBeGreaterThan(0); // drawn as the job starts
    r.requestOverlay(); // the pointer moved
    r.draw();
    expect(overlay.mock.calls.length).toBeGreaterThan(n);
    await settledFrame(p);
  });

  it('runs a waiter for the whole-map image when it is ready, at once if it already is, and not while a change is pending', async () => {
    const { r, p } = shown();
    const ready = vi.fn();
    r.requestDraw(true); // drops the image
    r.whenWorldCacheReady(ready);
    expect(ready).not.toHaveBeenCalled();
    r.draw();
    await settledFrame(p);
    await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(1), { timeout: 8000 }); // the idle job built it
    const again = vi.fn();
    r.whenWorldCacheReady(again);
    expect(again).toHaveBeenCalledTimes(1);
    r.requestDraw();
    const later = vi.fn();
    r.whenWorldCacheReady(later);
    expect(later).not.toHaveBeenCalled();
  });
});

