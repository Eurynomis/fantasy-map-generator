import { describe, expect, it } from 'vitest';
import { GENERAL_KEYS, GUIDE_KEY, GUIDE_STEPS, shouldShowGuide } from '../src/ui/help';
import { TOOL_GROUPS, TOOLS } from '../src/ui/tools';

describe('tool catalogue', () => {
  it('gives every tool a name, a description and its own key', () => {
    const keys = new Set<string>();
    for (const t of TOOLS) {
      expect(t.name.trim(), t.id).not.toBe('');
      expect(t.desc.length, t.id).toBeGreaterThan(20);
      expect(t.desc.length, t.id).toBeLessThan(110);
      expect(t.key, t.id).toMatch(/^[A-Z]$/);
      expect(keys.has(t.key), `${t.key} used twice`).toBe(false);
      keys.add(t.key);
    }
    // No clash with the shortcuts that work everywhere (G generates a world).
    for (const [k] of GENERAL_KEYS) if (/^[A-Z]$/.test(k)) expect(keys.has(k), k).toBe(false);
  });

  it('puts every tool in one of the five groups, and no group is empty', () => {
    expect(TOOL_GROUPS.map((g) => g.id)).toEqual(['terrain', 'water', 'climate', 'realms', 'notes']);
    for (const t of TOOLS) if (t.id !== 'select') expect(TOOL_GROUPS.some((g) => g.id === t.group), t.id).toBe(true);
    for (const g of TOOL_GROUPS) expect(TOOLS.some((t) => t.group === g.id), g.id).toBe(true);
  });

  it('documents the help key and the keys that are not tools', () => {
    const listed = GENERAL_KEYS.map(([k]) => k);
    for (const k of ['?', 'Ctrl+Z', 'Esc', 'Delete', 'G']) expect(listed).toContain(k);
  });
});

describe('first-run tour', () => {
  it('shows until finished or skipped, then never by itself', () => {
    const store = new Map<string, string>();
    expect(shouldShowGuide((k) => store.get(k) ?? null)).toBe(true);
    store.set(GUIDE_KEY, 'done');
    expect(shouldShowGuide((k) => store.get(k) ?? null)).toBe(false);
  });

  it('is short and points at real parts of the page', () => {
    expect(GUIDE_STEPS.length).toBeGreaterThanOrEqual(3);
    expect(GUIDE_STEPS.length).toBeLessThanOrEqual(5);
    const html = require('fs').readFileSync('index.html', 'utf8') as string;
    for (const s of GUIDE_STEPS) {
      const id = s.target.match(/#([\w-]+)/)?.[1];
      const cls = s.target.match(/^\.([\w-]+)/)?.[1];
      const data = s.target.match(/data-section="(\w+)"/)?.[1];
      const found = (id && html.includes(`id="${id}"`)) || (cls && html.includes(`class="${cls}`)) || (data && html.includes(`data-section="${data}"`));
      expect(found, s.target).toBeTruthy();
    }
  });
});

describe('page layout', () => {
  it('clips the map area, so a cached frame larger than the window cannot make the page scroll', () => {
    const css = require('fs').readFileSync('src/styles.css', 'utf8') as string;
    const block = (sel: string) => css.match(new RegExp(`\\n${sel} \\{([^}]*)\\}`))?.[1] ?? '';
    expect(block('#viewport')).toMatch(/overflow: clip/);
    expect(block('#app')).toMatch(/overflow: clip/);
  });
});
