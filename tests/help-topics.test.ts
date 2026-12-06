import { describe, expect, it } from 'vitest';
import { GENERAL_KEYS, HELP_TOPICS } from '../src/ui/help';

const topic = (name: string) => HELP_TOPICS.find(([t]) => t === name)?.[1] ?? '';

describe('help covers the noble-house features', () => {
  it('explains the five ranks, the fief weight, Add house and automatic ranks', () => {
    const t = topic('Ranks and fief weight');
    for (const w of ['Duke', 'Marquess', 'Count', 'Viscount', 'Baron', '40%', '30%', 'Add house', 'Set all ranks to automatic', 'Automatic (by size)']) expect(t, w).toContain(w);
  });

  it('explains roles, the role filter and the search by role', () => {
    const t = topic('Roles of places');
    for (const w of ['filter', 'Find a place', 'Harbour', 'Mining town', '(auto)']) expect(t, w).toContain(w);
  });

  it('explains the map colour modes and the F key', () => {
    const t = topic('Map colour (F)');
    for (const w of ['Realms', 'Fiefs', 'Off', 'F ']) expect(t, w).toContain(w);
    expect(GENERAL_KEYS.some(([k, d]) => k === 'F' && /Fiefs/.test(d))).toBe(true);
  });

});
