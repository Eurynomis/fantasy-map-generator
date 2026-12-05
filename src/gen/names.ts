import type { Rng } from '../core/random';

/**
 * Fantasy names built from per-culture phonology: onset + vowel (+ coda)
 * syllables followed by a characteristic ending, or (for "compound" cultures)
 * a root word plus a place suffix. Names from the same kingdom therefore sound
 * like the same language.
 */
export interface Culture {
  id: string;
  name: string;
  onsets: string[];
  vowels: string[];
  codas: string[];
  endings: string[];
  /** Compound cultures build names as root + suffix (e.g. Ash + ford). */
  roots?: string[];
  /** Kingdom name patterns; {n} is replaced by a generated name. */
  states: string[];
  /** Never drawn by the generator: the user picks it for a realm (it is for maps in a Thai / ancient Siamese style). */
  manual?: boolean;
  /** Names built from Thai words written in Latin letters: prefix + root, root + suffix, or two roots. */
  thai?: { prefixes: string[]; roots: string[]; suffixes: string[] };
}

/** Siamese words, as written in Latin letters; translit.ts holds their Thai spelling (นคร, เวียง, ศรี, บุรี…). */
export const SIAM = {
  prefixes: ['Nakhon', 'Wiang', 'Krung', 'Mueang', 'Chiang'],
  roots: ['Sawan', 'Kaew', 'Thong', 'Sri', 'Chai', 'Phet', 'Mani', 'Rung', 'Mongkhon', 'Suphan', 'Phra', 'Doi', 'Chan', 'Suriya', 'Sawat', 'Kham', 'Daeng', 'Khiao', 'Thep', 'Maha', 'Nilakan', 'Phirom', 'Rattana', 'Wanna', 'Sukho', 'Yot', 'Lanna', 'Phayao'],
  suffixes: ['buri', 'pura', 'nakhon'],
};

export const CULTURES: Culture[] = [
  {
    id: 'sylvan',
    name: 'Sylvan',
    onsets: ['l', 'th', 's', 'n', 'f', 'r', 'v', 'gal', 'cel', 'el', 'ar', 'mel', 'ith', 'syl', 'and'],
    vowels: ['a', 'e', 'i', 'ae', 'ia', 'ie', 'ua', 'o'],
    codas: ['n', 'l', 'th', 'r', 's', '', '', ''],
    endings: ['iel', 'orn', 'ion', 'wen', 'dor', 'las', 'ar', 'ith', 'anor', 'aeth', 'iath', 'onde'],
    states: ['{n}', 'Realm of {n}', '{n} Vale', 'Kingdom of {n}', 'Elvenhold of {n}'],
  },
  {
    id: 'nordic',
    name: 'Nordic',
    onsets: ['k', 'g', 'h', 'sk', 'st', 'br', 'dr', 'th', 'v', 'ulf', 'sv', 'tr', 'b', 'r'],
    vowels: ['a', 'o', 'u', 'e', 'i', 'ey', 'ja', 'au'],
    codas: ['rk', 'nd', 'ld', 'rn', 'g', 'k', 'r', 'n', ''],
    endings: ['heim', 'gard', 'vik', 'fjord', 'by', 'stad', 'holm', 'berg', 'havn', 'vald', 'mark'],
    states: ['{n}', 'Jarldom of {n}', 'Kingdom of {n}', '{n} Clans', '{n}mark'],
  },
  {
    id: 'imperial',
    name: 'Imperial',
    onsets: ['c', 'v', 'm', 't', 'p', 's', 'l', 'r', 'aur', 'val', 'nov', 'cor', 'tib', 'qu', 'pr'],
    vowels: ['a', 'e', 'i', 'o', 'u', 'ia', 'io'],
    codas: ['n', 'r', 's', 'x', 'l', '', '', 'nt'],
    endings: ['ium', 'ia', 'ana', 'ora', 'ensis', 'um', 'antis', 'ona', 'ae', 'aris', 'ica'],
    states: ['{n} Empire', 'Imperium of {n}', 'Republic of {n}', 'Principality of {n}', '{n}'],
  },
  {
    id: 'desert',
    name: 'Desert',
    onsets: ['z', 'kh', 'sh', 'q', 'j', 'r', 'm', 'b', 'h', 'n', 'd', 's', 'al-'],
    vowels: ['a', 'aa', 'i', 'u', 'ah', 'ei', 'a'],
    codas: ['r', 'd', 'm', 'n', 'h', '', '', 'z'],
    endings: ['abad', 'ar', 'un', 'ira', 'esh', 'ad', 'ul', 'ara', 'istan', 'iya', 'ash'],
    states: ['Sultanate of {n}', 'Caliphate of {n}', '{n} Emirate', '{n}', 'Khanate of {n}'],
  },
  {
    id: 'eastern',
    name: 'Eastern',
    onsets: ['k', 't', 'sh', 'r', 'm', 'n', 'h', 'y', 'ts', 's', 'ch', 'l', 'j'],
    vowels: ['a', 'i', 'o', 'u', 'ei', 'ai', 'ao', 'e'],
    codas: ['n', '', '', '', 'ng'],
    endings: ['to', 'ka', 'ra', 'shi', 'mon', 'an', 'zhou', 'ri', 'sen', 'yo'],
    states: ['{n} Dynasty', 'Shogunate of {n}', '{n}', 'Celestial {n}', 'Kingdom of {n}'],
  },
  {
    id: 'saxon',
    name: 'Saxon',
    onsets: ['b', 'd', 'w', 'h', 'st', 'br', 'th', 'c', 'gr', 'l', 'm'],
    vowels: ['a', 'e', 'o', 'i', 'ea', 'y'],
    codas: ['n', 'm', 'l', 'rd', 'x', 'ck', 'nt'],
    endings: ['ton', 'ford', 'bury', 'ham', 'wick', 'mere', 'by', 'field', 'ley', 'stead', 'worth', 'combe', 'dale', 'bridge'],
    roots: ['Ash', 'Bram', 'Wex', 'Hal', 'Ox', 'Ches', 'Wel', 'Dun', 'Mar', 'Thorn', 'Elm', 'Wil', 'Black', 'Red', 'Kings', 'Stan', 'Ald', 'Hart', 'Lang', 'Brad', 'Grey', 'Sut', 'Win', 'Whit', 'Fen', 'Rother', 'Mil', 'Ever'],
    states: ['Kingdom of {n}', '{n}', 'Duchy of {n}', 'County of {n}', '{n}shire'],
  },
  {
    id: 'dwarven',
    name: 'Dwarven',
    onsets: ['kh', 'd', 'b', 'g', 'th', 'z', 'k', 'dr', 'gr', 'n', 'm'],
    vowels: ['a', 'u', 'i', 'o', 'ai'],
    codas: ['r', 'rn', 'm', 'k', 'l', 'd', 'z', 'n'],
    endings: ['dum', 'heim', 'kar', 'dur', 'zad', 'grim', 'thor', 'bar', 'dal', 'rak'],
    states: ['{n} Holds', 'Mountain Kingdom of {n}', '{n}', 'Under-realm of {n}', 'Thanedom of {n}'],
  },
  {
    id: 'dark',
    name: 'Dark',
    onsets: ['gr', 'k', 'z', 'dr', 'mor', 'gul', 'ur', 'th', 'sk', 'v', 'n', 'x'],
    vowels: ['o', 'u', 'a', 'au', 'y'],
    codas: ['k', 'g', 'z', 'sh', 'r', 'th', 'x', 'rg'],
    endings: ['gor', 'dush', 'mok', 'gash', 'roth', 'nak', 'ul', 'zhar', 'goth', 'mar'],
    states: ['Dominion of {n}', '{n} Horde', '{n}', 'Dread Realm of {n}', 'Warlands of {n}'],
  },
  {
    id: 'siam',
    name: 'Siamese',
    manual: true,
    onsets: [],
    vowels: [],
    codas: [],
    endings: [],
    thai: SIAM,
    states: ['Kingdom of {n}', 'Krung {n}', 'Nakhon {n}', 'Mueang {n}', '{n}'],
  },
];

export function cultureById(id: string): Culture {
  return CULTURES.find((c) => c.id === id) ?? CULTURES[0];
}

const VOWEL_RE = /[aeiouy]/;

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function tidy(s: string): string {
  return (
    s
      // collapse triple letters and awkward doubles
      .replace(/(.)\1\1+/g, '$1$1')
      .replace(/([^aeiouy\s-])\1(?=[^aeiouy])/g, '$1')
      .replace(/--+/g, '-')
      .replace(/-$/, '')
  );
}

/** Generate one name in a culture's style. */
export function makeName(culture: Culture, rng: Rng): string {
  if (culture.thai) return makeSiamName(culture.thai, rng);
  if (culture.roots && rng.chance(0.75)) {
    const root = rng.pick(culture.roots);
    let end = rng.pick(culture.endings);
    // Avoid "Ashham" style clashes.
    if (root.toLowerCase().endsWith(end[0])) end = end.slice(1) || end;
    return tidy(root + end);
  }
  const syllables = rng.weighted([1, 2, 3], [5, 6, 1]);
  let s = '';
  for (let i = 0; i < syllables; i++) {
    let onset = rng.pick(culture.onsets);
    if (i > 0 && onset.endsWith('-')) onset = onset.slice(0, -1);
    s += onset + rng.pick(culture.vowels);
    if (rng.chance(0.4)) s += rng.pick(culture.codas);
  }
  let end = rng.pick(culture.endings);
  // Join vowel+vowel or consonant+consonant boundaries smoothly.
  const last = s.slice(-1);
  if (VOWEL_RE.test(last) && VOWEL_RE.test(end[0])) end = end.slice(1);
  else if (!VOWEL_RE.test(last) && !VOWEL_RE.test(end[0]) && rng.chance(0.6)) s += rng.pick(culture.vowels);
  let name = tidy(s + end);
  // Keep the al- prefix readable: "Al-Zaram".
  name = name
    .split('-')
    .map((p) => capitalize(p))
    .join('-');
  return name;
}

function makeSiamName(w: NonNullable<Culture['thai']>, rng: Rng): string {
  const root = rng.pick(w.roots);
  const form = rng.weighted([0, 1, 2], [5, 4, 2]);
  if (form === 0) return `${rng.pick(w.prefixes)} ${root}`;
  if (form === 1) return capitalize(root.toLowerCase() + rng.pick(w.suffixes));
  let other = rng.pick(w.roots);
  if (other === root) other = w.roots[(w.roots.indexOf(root) + 1) % w.roots.length];
  return `${root} ${other}`;
}

/** Name generator that never repeats within one map. */
export class NameBook {
  private used = new Set<string>();

  constructor(private rng: Rng) {}

  name(culture: Culture): string {
    for (let i = 0; i < 40; i++) {
      const n = makeName(culture, this.rng);
      if (n.length < 3 || n.length > 11) continue;
      // Reject unpronounceable clusters (but allow digraphs like "sch", "rth").
      if (/[^aeiouy\s'-]{4,}|[aeiouy]{3,}|[^aeiouy\s'-]{3,}$/i.test(n.replace(/th|sh|ch|kh|ph/gi, 'T'))) continue;
      if (this.used.has(n)) continue;
      this.used.add(n);
      return n;
    }
    // Extremely unlikely fallback: disambiguate with a suffix.
    const base = makeName(culture, this.rng);
    let k = 2;
    while (this.used.has(`${base} ${roman(k)}`)) k++;
    const n = `${base} ${roman(k)}`;
    this.used.add(n);
    return n;
  }

  stateName(culture: Culture, core: string, size: 'large' | 'medium' | 'small'): string {
    const patterns = culture.states;
    // Big states favour grand forms (index 0), small ones the plainer ones.
    const pattern =
      size === 'large' ? patterns[0] : size === 'small' ? patterns[this.rng.int(1, patterns.length - 1)] : this.rng.pick(patterns);
    return pattern.replace('{n}', core);
  }

  reserve(name: string): void {
    this.used.add(name);
  }

  has(name: string): boolean {
    return this.used.has(name);
  }

  /**
   * A name from a user's own list: in 'list' mode the first one not used on
   * the map yet (then, when all are taken, new ones that sound like them); in
   * 'similar' mode always a new name made from the list's sounds.
   */
  custom(names: readonly string[], mode: NameMode = 'list'): string | null {
    const list = names.map((n) => n.trim()).filter(Boolean);
    if (!list.length) return null;
    if (mode === 'list') {
      const free = list.find((n) => !this.used.has(n));
      if (free) {
        this.used.add(free);
        return free;
      }
    }
    const model = nameModel(list);
    for (let i = 0; i < 60; i++) {
      const n = model.make(this.rng);
      if (!n || this.used.has(n)) continue;
      this.used.add(n);
      return n;
    }
    // A very short list can run out of new combinations: number the old ones.
    const base = this.rng.pick(list);
    let k = 2;
    while (this.used.has(`${base} ${roman(k)}`)) k++;
    const n = `${base} ${roman(k)}`;
    this.used.add(n);
    return n;
  }
}

export type NameMode = 'list' | 'similar';

/** A pasted list of names: one per line, or separated by commas or semicolons. Duplicates dropped. */
export function parseNameList(text: string, max = 1000): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of text.split(/[\n\r,;]+/)) {
    const n = raw.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!n || seen.has(n.toLowerCase())) continue;
    seen.add(n.toLowerCase());
    out.push(n);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Names that sound like a list: a letter-by-letter Markov chain trained on the
 * list (the next letter is drawn from those that follow the last three, or two,
 * or one, in the samples). Copies of a sample are rejected, so every name is
 * new but uses the list's letter clusters, beginnings and endings.
 */
export class NameModel {
  private next = new Map<string, string[]>();
  private starts: string[] = [];
  /** First three letters of each sample: a cluster the list itself opens with is fine. */
  private openings = new Set<string>();
  private samples: Set<string>;
  private minLen: number;
  private maxLen: number;

  constructor(names: readonly string[]) {
    // Each word on its own: "Kingdom of X" teaches nothing about how X sounds.
    const words = names.flatMap((n) => n.split(/\s+/)).filter((w) => w.length >= 2 && !/^(of|the|and|de|la|le|von|van)$/i.test(w));
    const lower = words.map((w) => w.toLowerCase());
    this.samples = new Set(lower);
    const lens = lower.map((w) => w.length).sort((a, b) => a - b);
    this.minLen = Math.max(3, lens[Math.floor(lens.length * 0.1)] ?? 3);
    this.maxLen = Math.min(14, Math.max(this.minLen + 2, lens[Math.floor(lens.length * 0.9)] ?? 10));
    for (const w of lower) {
      this.starts.push(w.slice(0, 2));
      this.openings.add(w.slice(0, 3));
      const t = `^^^${w}$`;
      for (let i = 3; i < t.length; i++) {
        for (let k = 1; k <= 3; k++) {
          const ctx = t.slice(i - k, i);
          let arr = this.next.get(ctx);
          if (!arr) this.next.set(ctx, (arr = []));
          arr.push(t[i]);
        }
      }
    }
  }

  make(rng: Rng): string | null {
    if (!this.starts.length) return null;
    for (let tries = 0; tries < 30; tries++) {
      let w = rng.pick(this.starts);
      let ok = false;
      while (w.length <= this.maxLen) {
        const t = `^^^${w}`;
        // Mostly the longest context seen; sometimes a shorter one, so the chain can leave a sample's path.
        const order = rng.chance(0.7) ? 3 : rng.chance(0.7) ? 2 : 1;
        let opts: string[] | undefined;
        for (let k = order; k >= 1 && !opts; k--) opts = this.next.get(t.slice(-k));
        if (!opts) break;
        const ch = rng.pick(opts);
        if (ch === '$') {
          ok = w.length >= this.minLen;
          if (!ok && opts.every((c) => c === '$')) break;
          if (ok) break;
          continue;
        }
        w += ch;
      }
      if (!ok || this.samples.has(w)) continue;
      // No runs of four consonants or three of one letter.
      if (/[^aeiouy'\- ]{4,}|(.)\1\1/.test(w)) continue;
      // Nor three consonant sounds before the first vowel ("Brnoth"); "th", "ll", "gw"… count as one.
      if (/^[^aeiouy]{3,}/.test(w.replace(/th|sh|ch|kh|ph|ll|rh|gw|dd|ff/g, 'T')) && !this.openings.has(w.slice(0, 3))) continue;
      return w
        .split(/([\s'-])/)
        .map((p) => capitalize(p))
        .join('');
    }
    return null;
  }
}

const models = new Map<string, NameModel>();

/** The (cached) model of a list. */
export function nameModel(list: readonly string[]): NameModel {
  const key = list.join('\n');
  let m = models.get(key);
  if (!m) {
    m = new NameModel(list);
    models.set(key, m);
    if (models.size > 32) models.delete(models.keys().next().value!);
  }
  return m;
}

function roman(n: number): string {
  const map: [number, string][] = [
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let out = '';
  for (const [v, s] of map) {
    while (n >= v) {
      out += s;
      n -= v;
    }
  }
  return out;
}
