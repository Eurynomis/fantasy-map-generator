import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GLOSSARY } from '../src/i18n/glossary';
import { TH } from '../src/i18n/th';
import { TITLE_WORDS } from '../src/i18n/th/titles';

/** docs/glossary-th.md is written from the glossary; FMG_WRITE=1 rewrites it. */
function render(): string {
  const rows = GLOSSARY.map((t) => `| ${t.en} | ${t.th} | ${t.alt ?? ''} | ${t.note ?? ''} |`);
  return [
    '# Thai glossary (for review)',
    '',
    'The fixed Thai words of the interface and of generated names. Generated from `src/i18n/glossary.ts`;',
    'a test checks that the Thai dictionary keeps to them. Change a word there, run `FMG_WRITE=1 npx vitest run tests/i18n-glossary.test.ts`, and review the diff.',
    '',
    '| English | Thai | Other words considered | Note |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
    '## Titles and land words of the governments',
    '',
    '| English | Thai |',
    '| --- | --- |',
    ...Object.entries(TITLE_WORDS).map(([en, th]) => `| ${en} | ${th} |`),
    '',
  ].join('\n');
}

describe('the Thai glossary', () => {
  it('has its review file in step with the list', () => {
    if (process.env.FMG_WRITE) writeFileSync('docs/glossary-th.md', render());
    expect(readFileSync('docs/glossary-th.md', 'utf8')).toBe(render());
  });

  it('is used by the dictionary: a text that names one of these things says it the agreed way', () => {
    const rules: [RegExp, string, RegExp?][] = [
      [/\bfiefs?\b/i, 'แคว้น'],
      [/\bhouses?\b/i, 'ตระกูล', /^(?:The ruling house|A house|Every town|Each house|Back to|Its land|Fort|Reshape)/],
      [/\brealms?\b/i, 'อาณาจักร', /^(?:Kings & emperors|Seat of the realm|Re-roll|Realm borders|Fantasy)/],
      [/\bcapital\b/i, 'เมืองหลวง', /^(?:Capital District|Seat of the realm)/],
      [/\bvillages?\b/i, 'หมู่บ้าน', /^(?:Fishing village|Include village names)/],
      [/\bbiomes?\b/i, 'ชีวนิเวศ', /^(?:Biome|Hover a swatch|Eraser|The biomes you|Paint)/],
    ];
    const bad: string[] = [];
    for (const [en, th] of Object.entries(TH)) {
      if (en.length > 160) continue; // long help paragraphs are read as a whole
      for (const [re, word, skip] of rules) if (re.test(en) && !th.includes(word) && !(skip && skip.test(en))) bad.push(`${en}  →  ${th}  (needs ${word})`);
    }
    expect(bad).toEqual([]);
  });

  it('gives every glossary word an entry in the dictionary that says the same', () => {
    for (const t of GLOSSARY) {
      const th = TH[t.en];
      if (th === undefined) continue; // not a text of the page on its own
      expect(th.includes(t.th) || t.th.includes(th), `${t.en}: dictionary says ${th}, glossary ${t.th}`).toBe(true);
    }
  });
});
