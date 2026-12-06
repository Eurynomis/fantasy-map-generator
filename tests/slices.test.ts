import { describe, expect, it } from 'vitest';
import { drain, SliceRunner, stepUntil, type Steps } from '../src/core/slices';

/** A job of `n` steps, each of which costs `cost` ms on the fake clock. */
function* work(clock: { t: number }, n: number, cost: number, log: string[] = []): Steps<string> {
  try {
    for (let i = 0; i < n; i++) {
      clock.t += cost;
      log.push(`step ${i}`);
      yield;
    }
    return 'finished';
  } finally {
    log.push('cleanup');
  }
}

/** A runner on a fake clock whose deferred slices are run by hand. */
function rig(budget = 5) {
  const clock = { t: 0 };
  const queue: (() => void)[] = [];
  const parked: { f: () => void; ms: number }[] = [];
  const runner = new SliceRunner({ budget, now: () => clock.t, defer: (f) => void queue.push(f), later: (f, ms) => void parked.push({ f, ms }) });
  const next = () => queue.shift()?.();
  const pump = () => {
    while (queue.length) next();
  };
  return { clock, runner, queue, parked, next, pump };
}

describe('time slicing', () => {
  it('drain runs every step and returns the result, like the plain routine', () => {
    const log: string[] = [];
    expect(drain(work({ t: 0 }, 4, 1, log))).toBe('finished');
    expect(log).toEqual(['step 0', 'step 1', 'step 2', 'step 3', 'cleanup']);
  });

  it('stepUntil always takes one step, then stops once the deadline has passed', () => {
    const clock = { t: 0 };
    const g = work(clock, 10, 3);
    expect(stepUntil(g, 0, () => clock.t)).toEqual({ done: false });
    expect(clock.t).toBe(3); // one step even though the deadline was already behind us
    stepUntil(g, 100, () => clock.t - 90); // plenty of time: runs on to the end
    expect(clock.t).toBe(30);
  });

  it('spreads a job over slices that stay near the budget, and reports the result once', () => {
    const { clock, runner, pump } = rig(5);
    const done: string[] = [];
    runner.start({ steps: work(clock, 20, 2), done: (v) => done.push(v) });
    pump();
    expect(done).toEqual(['finished']);
    // 20 steps of 2 ms in slices of at most 5 ms + one step: 3 steps (6 ms) a slice.
    expect(runner.slices).toBe(Math.ceil(20 / 3));
    expect(runner.longest).toBeLessThanOrEqual(6);
    expect(runner.active).toBe(false);
  });

  it('does nothing until the first deferred turn: starting a job is not itself a long task', () => {
    const { clock, runner, queue } = rig();
    const log: string[] = [];
    runner.start({ steps: work(clock, 5, 1, log), done: () => undefined });
    expect(log).toEqual([]);
    expect(queue).toHaveLength(1);
  });

  it('abort closes the generator so its finally block puts things back, and never reports a result', () => {
    const { clock, runner, pump, next } = rig(2);
    const log: string[] = [];
    let reported = false;
    runner.start({ steps: work(clock, 50, 1, log), done: () => (reported = true) });
    next();
    runner.abort();
    pump();
    expect(log.at(-1)).toBe('cleanup');
    expect(log.filter((l) => l === 'cleanup')).toHaveLength(1);
    expect(reported).toBe(false);
    expect(runner.active).toBe(false);
    const steps = log.filter((l) => l.startsWith('step')).length;
    expect(steps).toBeLessThan(50); // it stopped where it was, it did not run on
  });

  it('starting a job drops the one before it (and closes it)', () => {
    const { clock, runner, pump, next } = rig(2);
    const a: string[] = [];
    const b: string[] = [];
    const finished: string[] = [];
    runner.start({ steps: work(clock, 30, 1, a), done: () => finished.push('a') });
    next();
    runner.start({ steps: work(clock, 3, 1, b), done: () => finished.push('b') });
    pump();
    expect(finished).toEqual(['b']);
    expect(a.at(-1)).toBe('cleanup');
    expect(a.filter((l) => l.startsWith('step')).length).toBeLessThan(30);
  });

  it('a job that is not ready waits, keeps its place, and carries on from where it was', () => {
    const { clock, runner, parked, next, pump } = rig(2);
    let ready = true;
    const log: string[] = [];
    const done: string[] = [];
    runner.start({ steps: work(clock, 6, 1, log), ready: () => ready, done: (v) => done.push(v) });
    next(); // first slice runs (2 steps)
    expect(log.filter((l) => l.startsWith('step'))).toHaveLength(2);
    ready = false; // a gesture begins
    next();
    expect(log.filter((l) => l.startsWith('step'))).toHaveLength(2); // nothing ran
    expect(parked).toHaveLength(1); // it will look again later, not spin
    expect(runner.active).toBe(true);
    ready = true;
    parked.shift()!.f();
    pump();
    expect(done).toEqual(['finished']);
    expect(log.filter((l) => l.startsWith('step'))).toEqual(['step 0', 'step 1', 'step 2', 'step 3', 'step 4', 'step 5']); // no step repeated or skipped
  });

  it('a job that throws is dropped with a warning and does not wedge the runner', () => {
    const { runner, pump } = rig();
    const warned: unknown[][] = [];
    const warn = console.warn;
    console.warn = (...a: unknown[]) => void warned.push(a);
    try {
      runner.start({
        steps: (function* () {
          yield;
          throw new Error('boom');
        })(),
        done: () => expect.unreachable(),
      });
      pump();
    } finally {
      console.warn = warn;
    }
    expect(warned).toHaveLength(1);
    expect(runner.active).toBe(false);
    const clock = { t: 0 };
    let ok = false;
    runner.start({ steps: work(clock, 1, 1), done: () => (ok = true) });
    pump();
    expect(ok).toBe(true);
  });

  it('makes no message channel until a job is started (an idle runner must not keep a process alive)', async () => {
    const real = globalThis.MessageChannel;
    let made = 0;
    globalThis.MessageChannel = class extends real {
      constructor() {
        super();
        made++;
      }
    } as typeof MessageChannel;
    try {
      const runner = new SliceRunner({ budget: 5 });
      expect(made).toBe(0);
      let done = false;
      runner.start({ steps: work({ t: 0 }, 1, 0), done: () => (done = true) });
      await new Promise((r) => setTimeout(r, 20));
      expect(done).toBe(true);
      expect(made).toBe(1);
    } finally {
      globalThis.MessageChannel = real;
    }
  });
});
