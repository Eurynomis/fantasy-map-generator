/**
 * Text helpers for lettering that is drawn glyph by glyph along a curve.
 *
 * Thai has stacked vowels and tone marks that must stay on their consonant, and vowels written before it
 * (เ แ โ ใ ไ) that belong to the cluster that follows; splitting a string into code points would tear them
 * apart. `graphemes` gives the units that may be placed one by one. Spaced lettering and italics are for the
 * Latin script only: judged by the text itself, so a Thai name typed in an English map is drawn right too.
 */

const THAI = /[฀-๿]/;
/** Thai vowels written before the consonant they are read after. */
const LEADING = /^[เ-ไ]$/;

export function hasThai(s: string): boolean {
  return THAI.test(s);
}

type Segmenter = { segment(s: string): Iterable<{ segment: string }> };
let segmenter: Segmenter | null | undefined;

function split(s: string): string[] {
  if (segmenter === undefined) {
    const I = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => Segmenter }).Segmenter;
    segmenter = I ? new I(undefined, { granularity: 'grapheme' }) : null;
  }
  if (segmenter) return Array.from(segmenter.segment(s), (g) => g.segment);
  // No Intl.Segmenter: a base character with the combining marks (and Thai SARA AM) after it.
  return s.match(/[\s\S][\p{M}ำ]*/gu) ?? [];
}

const cache = new Map<string, string[]>();

/** The units of a string to lay out one by one: grapheme clusters, a Thai leading vowel joined to the cluster it precedes. */
export function graphemes(s: string): string[] {
  let out = cache.get(s);
  if (out) return out;
  const raw = split(s.normalize('NFC'));
  out = [];
  for (let i = 0; i < raw.length; i++) {
    let g = raw[i];
    while (LEADING.test(g) && i + 1 < raw.length) g += raw[++i];
    out.push(g);
  }
  if (cache.size > 4000) cache.clear();
  cache.set(s, out);
  return out;
}

/** Letter-spacing (any unit) for a text: none for Thai, which is not spaced out. */
export function spacingFor<T extends number>(text: string, spacing: T): number {
  return hasThai(text) ? 0 : spacing;
}

/** A canvas font for this text: Thai has no italic, so a slanted Thai name would be a faked, smeared slant. */
export function fontFor(font: string, text: string): string {
  return hasThai(text) ? font.replace(/\bitalic\s+/, '') : font;
}
