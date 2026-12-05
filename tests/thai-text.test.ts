import { describe, expect, it } from 'vitest';
import { fontFor, graphemes, hasThai, spacingFor } from '../src/render/text';
import { letterWidths } from '../src/render/feature-labels';

const WORDS = ['ป่าศักดิ์สิทธิ์', 'ทุ่งน้ำค้าง', 'เทือกเขาแห่งพายุ', 'ทะเลสาบกอซไกคาดูร์', 'ราชอาณาจักรเวียงสวรรค์', 'โรงเรียน', 'ไก่ใหญ่'];
const MARK = /^[\p{M}ำ]/u;

describe('Thai lettering is cut into clusters, not code points', () => {
  for (const w of WORDS) {
    it(`“${w}”: the clusters make the word again, and no cluster starts with a vowel mark or tone mark`, () => {
      const g = graphemes(w);
      expect(g.join('')).toBe(w.normalize('NFC'));
      for (const c of g) expect(MARK.test(c), `cluster “${c}” starts with a mark`).toBe(false);
      expect(g.length).toBeLessThan([...w].length);
    });
  }

  it('keeps the tone mark and the upper vowel on their consonant', () => {
    expect(graphemes('ป่า')).toEqual(['ป่', 'า']);
    expect(graphemes('ศักดิ์')).toEqual(['ศั', 'ก', 'ดิ์']);
    expect(graphemes('น้ำ')).toEqual(['น้ำ']);
  });

  it('a vowel written before its consonant is drawn with it', () => {
    expect(graphemes('เด็ก')).toEqual(['เด็', 'ก']);
    expect(graphemes('ไก')).toEqual(['ไก']);
    expect(graphemes('โรง')).toEqual(['โร', 'ง']);
  });

  it('Latin text is still cut letter by letter (a Latin word has no leading vowels)', () => {
    expect(graphemes('Lake')).toEqual(['L', 'a', 'k', 'e']);
    expect(graphemes('')).toEqual([]);
  });

  it('measures one width per cluster', () => {
    const ctx = { font: '', measureText: (s: string) => ({ width: s.length * 7 }) } as unknown as CanvasRenderingContext2D;
    const w = letterWidths(ctx, '600 10px X', 'ป่าศักดิ์สิทธิ์');
    expect(w).toHaveLength(graphemes('ป่าศักดิ์สิทธิ์').length);
  });

  it('spaced lettering and italics are for Latin text only, judged by the text itself', () => {
    expect(hasThai('Lake')).toBe(false);
    expect(hasThai('ทะเลสาบ Mar')).toBe(true);
    expect(spacingFor('LAKE', 0.18)).toBe(0.18);
    expect(spacingFor('ทะเลสาบ', 0.18)).toBe(0);
    expect(fontFor('italic 500 12px X', 'Lake')).toBe('italic 500 12px X');
    expect(fontFor('italic 500 12px X', 'ทะเลสาบ')).toBe('500 12px X');
  });
});
