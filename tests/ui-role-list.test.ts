// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../src/gen/params';
import { roleCounts, settlementsByRole } from '../src/gen/realm-info';
import { generateWorld } from '../src/gen/world';
import { setLang } from '../src/i18n';
import { placeName, setMapLang } from '../src/i18n/mapnames';
import { renderRoleFilter, renderRolePlaces } from '../src/ui/role-list';

const world = generateWorld({ ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 192, height: 128 });
const palette = ['#c00', '#0c0', '#00c', '#cc0', '#0cc', '#c0c', '#888', '#444'];
const role = [...roleCounts(world).entries()].sort((a, b) => b[1] - a[1])[0][0];
afterEach(() => {
  setLang('en');
  setMapLang('en');
});

function build() {
  const list = document.createElement('ul');
  const opened: number[] = [];
  renderRolePlaces(list, world, role, world.political.kingdoms.map((k) => k.id), palette, (s) => opened.push(s.id));
  return { list, opened };
}

describe('Realms list filtered by role', () => {
  it('every place row holds the full name, its level and its population as three cells', () => {
    const { list } = build();
    const rows = [...list.querySelectorAll('li.role-place')];
    const expected = settlementsByRole(world, role).flatMap((g) => g.settlements);
    expect(rows).toHaveLength(expected.length);
    expect(rows.length).toBeGreaterThan(0);
    const names = new Set(rows.map((r) => r.children[0].textContent));
    for (const s of expected) expect(names.has(placeName(s)), s.name).toBe(true);
    for (const r of rows) {
      expect(r.children).toHaveLength(3); // the row is a 3-column grid; fewer cells pushed the name into a 4px column
      expect(r.children[0].textContent!.length).toBeGreaterThan(1);
      expect(r.children[1].textContent).toMatch(/^(Capital|Town|Village|Fort)$/);
      expect(r.children[2].textContent).toMatch(/^[\d,]+$/);
    }
  });

  it('shows the Thai names when the map is in Thai', () => {
    setLang('th');
    setMapLang('th');
    const { list } = build();
    const s = settlementsByRole(world, role)[0].settlements[0];
    expect([...list.querySelectorAll('li.role-place')][0].children[0].textContent).toBe(placeName(s));
    expect(placeName(s)).toMatch(/[฀-๿]/);
  });

  it('a click or Enter opens the place', () => {
    const { list, opened } = build();
    const first = list.querySelector('li.role-place') as HTMLElement;
    first.click();
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(opened).toHaveLength(2);
  });

  it('has a chip for "All" and each role with its count, the chosen one pressed', () => {
    const box = document.createElement('div');
    const picks: unknown[] = [];
    renderRoleFilter(box, world, role, (r) => picks.push(r));
    const chips = [...box.querySelectorAll('button')];
    expect(chips).toHaveLength(roleCounts(world).size + 1);
    expect(chips.filter((c) => c.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
    chips[0].click();
    expect(picks).toEqual([null]);
  });
});
