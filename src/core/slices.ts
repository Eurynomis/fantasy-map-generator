/**
 * Cooperative time slicing for drawing work that is too long for one task.
 *
 * A long drawing routine is written as a generator that `yield`s between its
 * operations (one stroke, a few dozen sprites…). Run to the end with `drain` it
 * does exactly what the plain routine would; run through a `SliceRunner` it is
 * stepped for a few milliseconds at a time, and the page stays free to handle
 * input and frames in between. The operations and their order are the same
 * either way, so the pixels are too.
 */
export type Steps<T = void> = Generator<void, T, void>;

/** Run every step now; the plain, blocking way. */
export function drain<T>(steps: Steps<T>): T {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/**
 * Step until the clock passes `deadline` (checked at each yield) or the work
 * ends. At least one step always runs, so a job cannot starve.
 */
export function stepUntil<T>(steps: Steps<T>, deadline: number, now: () => number): { done: true; value: T } | { done: false } {
  for (;;) {
    const r = steps.next();
    if (r.done) return { done: true, value: r.value };
    if (now() >= deadline) return { done: false };
  }
}

export interface SliceJob<T = void> {
  steps: Steps<T>;
  /** Called with the result when the work ends (not when it is aborted). */
  done: (value: T) => void;
  /** False: leave the job parked for now (a gesture is going on). Checked before every slice. */
  ready?: () => boolean;
}

export interface SliceOptions {
  /** Milliseconds of work per slice. */
  budget: number;
  now?: () => number;
  /** Runs `f` soon, in a later task (not before the browser has had a chance to deal with input). */
  defer?: (f: () => void) => void;
  /** Runs `f` after a pause, for a parked job. */
  later?: (f: () => void, ms: number) => void;
}

const channelDefer = (): ((f: () => void) => void) => {
  if (typeof MessageChannel === 'function') {
    const ch = new MessageChannel();
    const queue: (() => void)[] = [];
    ch.port1.onmessage = () => queue.shift()?.();
    return (f) => {
      queue.push(f);
      ch.port2.postMessage(0);
    };
  }
  return (f) => void setTimeout(f, 0);
};

/**
 * Runs one job at a time in slices. Starting a job drops the one before it;
 * `abort` drops the current one (its generator is closed, so `finally` blocks
 * put the canvas state back).
 */
export class SliceRunner {
  private job: SliceJob<unknown> | null = null;
  private pending = false;
  private readonly now: () => number;
  private defer: ((f: () => void) => void) | undefined;
  private readonly later: (f: () => void, ms: number) => void;
  /** Longest slice so far in ms (for diagnostics and tests). */
  longest = 0;
  slices = 0;

  constructor(private readonly opts: SliceOptions) {
    this.now = opts.now ?? (() => performance.now());
    this.defer = opts.defer;
    this.later = opts.later ?? ((f, ms) => void setTimeout(f, ms));
  }

  get active(): boolean {
    return this.job !== null;
  }

  start<T>(job: SliceJob<T>): void {
    this.abort();
    this.job = job as SliceJob<unknown>;
    this.pump(false);
  }

  abort(): void {
    const j = this.job;
    this.job = null;
    if (!j) return;
    try {
      j.steps.return(undefined);
    } catch (e) {
      console.warn('A drawing job could not be closed cleanly:', e);
    }
  }

  private pump(parked: boolean): void {
    if (this.pending) return;
    this.pending = true;
    const go = () => {
      this.pending = false;
      this.tick();
    };
    if (parked) this.later(go, 60);
    else (this.defer ??= channelDefer())(go); // the channel is made when first needed: an idle runner keeps no process alive
  }

  private tick(): void {
    const job = this.job;
    if (!job) return;
    if (job.ready && !job.ready()) {
      this.pump(true);
      return;
    }
    const t0 = this.now();
    let r: ReturnType<typeof stepUntil<unknown>>;
    try {
      r = stepUntil(job.steps, t0 + this.opts.budget, this.now);
    } catch (e) {
      if (this.job === job) this.job = null;
      console.warn('A drawing job failed:', e);
      return;
    }
    this.longest = Math.max(this.longest, this.now() - t0);
    this.slices++;
    // The job may have been replaced or aborted by something it did itself.
    if (this.job !== job) return;
    if (r.done) {
      this.job = null;
      job.done(r.value);
    } else this.pump(false);
  }
}
