import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { getLang, hasEntry, setLang, t } from '../src/i18n';
import { repairText } from '../src/io/project';

afterEach(() => setLang('en'));

/** The English notes the loader can produce, read from its source so a new one without Thai text fails here. */
function loaderTexts(): string[] {
  const src = readFileSync('src/io/project.ts', 'utf8');
  const out: string[] = [];
  for (const m of src.matchAll(/(?:fix\.add|new ProjectError)\(\s*(['`])((?:\\.|(?!\1).)*)\1/g)) {
    // A `${…}` hole is a name or number: write it as a hole the dictionary pattern has.
    let i = 0;
    out.push(m[2].replace(/\$\{[^}]*\}/g, () => `§${i++}§`));
  }
  return out;
}

describe('the repair notes and safety messages are in Thai', () => {
  it('every note the loader can write has a Thai text', () => {
    const missing = loaderTexts()
      .map((s) => s.replace(/§\d§/g, 'x'))
      .filter((s) => !hasEntry(s));
    expect(missing).toEqual([]);
  });

  it('counted and shortened lists are translated too', () => {
    setLang('th');
    expect(repairText('Settlements outside the map were moved back onto it. (3×)')).toBe('ชุมชนที่อยู่นอกแผนที่ถูกย้ายกลับเข้ามาในแผนที่ (3 ครั้ง)');
    expect(repairText('…and 4 more repairs')).toContain('4');
    expect(repairText('…and 4 more repairs')).not.toContain('more');
    expect(repairText('The file held 200 realms; only the first 126 were kept.')).toContain('126');
    expect(repairText('The list of drawn rivers was missing; none was assumed.')).toContain('แม่น้ำที่วาดไว้');
  });

  it('English stays as written', () => {
    expect(getLang()).toBe('en');
    expect(repairText('Realm numbers were out of order and were renumbered. (2×)')).toBe('Realm numbers were out of order and were renumbered. (2×)');
  });

  it('the leave-the-map question and the other-tab notice have Thai text', () => {
    setLang('th');
    const q = t('Your latest edits could not be kept in this browser ({0}).\n\nDownload a project file first if you want them. Leave this map anyway and lose those edits?', t('the browser storage is full'));
    expect(q).toContain('ที่เก็บข้อมูลของเบราว์เซอร์เต็ม');
    expect(q).not.toMatch(/[A-Za-z]{3,}/);
    for (const e of ['“X” was changed in another tab, so your edits here were kept as a separate copy in My maps. The other tab\'s version was left as it was.', 'A map holds at most 126 realms', 'A map holds at most 3000 settlements.', 'it is still saving']) {
      expect(hasEntry(e), e).toBe(true);
    }
  });
});
