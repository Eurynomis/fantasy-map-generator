/**
 * Interface language (English or Thai) for the whole page.
 *
 * English text in the source is the key: `tr('Re-roll realms')` finds its Thai text in the dictionary, and a
 * text that is not there stays English (the coverage test lists those). A text built at run time ("Rename
 * House Nitanyo") is found through a pattern entry with numbered holes ("Rename House {0}"); names in the holes
 * stay as they are, `{t0}` holes are translated too (words of the interface inside a longer text).
 *
 * The page translates itself by walking the DOM (see dom.ts); canvas text and `confirm` boxes call `tr` directly.
 */
import { TH } from './th';

export type Lang = 'en' | 'th';
export const LANGS: readonly Lang[] = ['en', 'th'];

let current: Lang = 'en';
const listeners = new Set<(l: Lang) => void>();

/** The saved choice, else Thai for a browser set to Thai, else English. */
export function detectLang(saved: string | null | undefined, browser: string | undefined): Lang {
  if (saved === 'en' || saved === 'th') return saved;
  return /^th\b/i.test(browser ?? '') ? 'th' : 'en';
}

export function getLang(): Lang {
  return current;
}

export function setLang(l: Lang): void {
  if (l === current) return;
  current = l;
  if (typeof document !== 'undefined') document.documentElement.lang = l;
  for (const fn of listeners) fn(l);
}

export function onLang(fn: (l: Lang) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ------------------------------------------------------------------ dictionary and patterns

interface Pattern {
  re: RegExp;
  th: string;
  /** Number of literal characters: the pattern that says the most wins. */
  weight: number;
  holes: { n: number; tr: boolean }[];
}

let dict: Record<string, string> = TH;
let patterns: Pattern[] | null = null;
const HOLE = /\{(t?)(\d+)\}/g;

function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compile(): Pattern[] {
  const out: Pattern[] = [];
  for (const [en, th] of Object.entries(dict)) {
    if (!HOLE.test(en) || en.startsWith('§')) continue;
    HOLE.lastIndex = 0;
    const holes: { n: number; tr: boolean }[] = [];
    let src = '';
    let last = 0;
    let weight = 0;
    for (let m = HOLE.exec(en); m; m = HOLE.exec(en)) {
      src += esc(en.slice(last, m.index)) + '([\\s\\S]*?)';
      weight += m.index - last;
      holes.push({ n: Number(m[2]), tr: m[1] === 't' });
      last = m.index + m[0].length;
    }
    src += esc(en.slice(last));
    weight += en.length - last;
    out.push({ re: new RegExp(`^${src}$`), th, weight, holes });
  }
  return out.sort((a, b) => b.weight - a.weight);
}

/** Replace the dictionary (tests use this to prove that a missing entry is caught). */
export function useDictionary(d: Record<string, string>): void {
  dict = d;
  patterns = null;
  cache.clear();
}

const cache = new Map<string, string>();

function fill(th: string, args: readonly (string | number)[]): string {
  return th.replace(HOLE, (_m, _t, n) => String(args[Number(n)] ?? ''));
}

/** Translate a text made at run time, or return it as it is. */
export function tr(text: string): string {
  if (current === 'en' || !text) return text;
  const hit = cache.get(text);
  if (hit !== undefined) return hit;
  const out = lookup(text);
  if (cache.size > 6000) cache.clear();
  cache.set(text, out);
  return out;
}

function lookup(text: string): string {
  const exact = dict[text];
  if (exact !== undefined) return exact;
  const trimmed = text.trim();
  if (trimmed !== text) {
    const inner = lookup(trimmed);
    return inner === trimmed ? text : text.slice(0, text.length - text.trimStart().length) + inner + text.slice(text.trimEnd().length);
  }
  // "Seat of the realm (auto)": a text with a note in brackets at its end.
  const tail = /^(.+?)( \((?:auto|its seat|capital)\))$/.exec(text);
  if (tail) {
    const note = lookup(tail[2]);
    if (note !== tail[2]) return lookup(tail[1]) + note;
  }
  // "Raise land (R)": a name with its key in brackets.
  const key = /^(.+?) (\([A-Z0-9?/\[\]+ ]{1,14}\))$/.exec(text);
  if (key) {
    const inner = lookup(key[1]);
    if (inner !== key[1]) return `${inner} ${key[2]}`;
  }
  patterns ??= compile();
  for (const p of patterns) {
    const m = p.re.exec(text);
    if (!m) continue;
    const args = m.slice(1);
    const vals: string[] = [];
    p.holes.forEach((h, i) => (vals[h.n] = h.tr ? lookup(args[i]) : args[i]));
    return fill(p.th, vals);
  }
  // "A · B · C": a line of facts, each on its own.
  if (text.includes(' · ')) {
    const parts = text.split(' · ');
    const done = parts.map((p) => lookup(p));
    if (done.some((d, i) => d !== parts[i])) return done.join(' · ');
  }
  // "ruins" for the entry "Ruins": a word dropped into a sentence in lower case.
  const first = text.charAt(0);
  if (first && first !== first.toUpperCase()) {
    const up = dict[first.toUpperCase() + text.slice(1)];
    if (up !== undefined) return up;
  }
  return text;
}

/**
 * A text with numbered holes, in the current language: `t('Rename {0}', name)`. In English (or without an entry)
 * the key itself is filled in.
 */
export function t(key: string, ...args: (string | number)[]): string {
  const th = current === 'th' ? (dict['§' + key] ?? dict[key]) : undefined;
  return fill(th ?? key, args);
}

/** Has this English text an entry (exact or by pattern)? For the coverage test. */
export function hasEntry(text: string): boolean {
  const was = current;
  current = 'th';
  try {
    return lookup(text) !== text || /^[^A-Za-z]*$/.test(text);
  } finally {
    current = was;
  }
}
