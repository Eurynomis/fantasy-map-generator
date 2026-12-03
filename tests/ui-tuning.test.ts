// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { THEMES } from '../src/gen/params';
import { createTuningPanel } from '../src/ui/tuning-panel';

const setup = () => {
  const host = document.createElement('div');
  document.body.append(host);
  let changes = 0;
  const panel = createTuningPanel(host, () => changes++);
  return { host, panel, changes: () => changes };
};
const theme = (host: HTMLElement, id: string) => host.querySelector<HTMLButtonElement>(`[data-theme="${id}"]`)!;

describe('re-roll sliders panel', () => {
  it('starts neutral and has a visible explanation for every slider', () => {
    const { host, panel } = setup();
    expect(panel.get()).toBeUndefined();
    const sliders = host.querySelectorAll('input[type=range]');
    expect(sliders.length).toBe(6);
    for (const row of host.querySelectorAll('.tune-row')) expect(row.querySelector('.field-help')!.textContent!.length).toBeGreaterThan(20);
    for (const row of host.querySelectorAll('label.tune-row')) expect((row as HTMLElement).title.length).toBeGreaterThan(20);
  });

  it('moving a slider reports a change and is read back', () => {
    const { host, panel, changes } = setup();
    const s = host.querySelectorAll<HTMLInputElement>('input[type=range]')[2]; // temperature
    s.value = '-60';
    s.dispatchEvent(new Event('input'));
    expect(panel.get()).toEqual({ temperature: -0.6 });
    expect(changes()).toBe(1);
  });

  it('every theme sets its sliders, stays editable, and Temperate/Reset return to neutral', () => {
    const { host, panel } = setup();
    for (const th of THEMES) {
      theme(host, th.id).click();
      expect(panel.get()).toEqual(th.tuning && Object.keys(th.tuning).length ? th.tuning : undefined);
    }
    theme(host, 'volcanic').click();
    expect(panel.get()?.volcanic).toBe(true);
    expect(host.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked).toBe(true);
    const s = host.querySelectorAll<HTMLInputElement>('input[type=range]')[0];
    s.value = '0';
    s.dispatchEvent(new Event('input'));
    expect(panel.get()?.mountains).toBeUndefined();
    expect(panel.get()?.ruggedness).toBe(0.7);
    [...host.querySelectorAll('button')].find((b) => b.textContent === 'Reset sliders')!.click();
    expect(panel.get()).toBeUndefined();
  });

  it('direction chips choose north–south / east–west / random', () => {
    const { host, panel } = setup();
    host.querySelector<HTMLButtonElement>('[data-dir="ns"]')!.click();
    expect(panel.get()).toEqual({ direction: 'ns' });
    host.querySelector<HTMLButtonElement>('[data-dir="ew"]')!.click();
    expect(panel.get()).toEqual({ direction: 'ew' });
    host.querySelector<HTMLButtonElement>('[data-dir="any"]')!.click();
    expect(panel.get()).toBeUndefined();
  });

  it('greys out the ground-only sliders when the ground is not redrawn', () => {
    const { host, panel } = setup();
    panel.setTerrainEnabled(false);
    const sliders = host.querySelectorAll<HTMLInputElement>('input[type=range]');
    expect([...sliders].map((s) => s.disabled)).toEqual([true, true, false, false, false, false]);
    expect(host.querySelector<HTMLButtonElement>('[data-dir="ns"]')!.disabled).toBe(true);
    panel.setTerrainEnabled(true);
    expect([...sliders].some((s) => s.disabled)).toBe(false);
  });
});
