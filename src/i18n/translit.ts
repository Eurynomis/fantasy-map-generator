/**
 * Latin names → Thai script, by rule: the generated names of the world (Gozkaikadur → กอซไกคาดูร์).
 *
 * A word is cut into syllables (onset consonants, a vowel, coda consonants) and each syllable is written the way
 * Thai writes foreign names: a vowel that opens a syllable is long, one that is closed by a consonant is short, a
 * final r is silenced (ร์), and the last letter of a closing cluster takes the silencer (แลนด์). The Thai leading
 * vowels (เ แ โ ไ) go in front of the whole onset cluster. Endings that English and Norse names share (-ford,
 * -bury, -heim…) and the Saxon roots (Ash, Black, Thorn…) are written from a list, since they are English words.
 *
 * Names are spelled by sound, not by a standard, so what comes out is a good reading, not the only one: every name
 * can be given its own Thai spelling in its card.
 */

const ONSET: Record<string, string> = {
  b: 'บ', c: 'ค', d: 'ด', f: 'ฟ', g: 'ก', h: 'ฮ', j: 'จ', k: 'ค', l: 'ล', m: 'ม', n: 'น', p: 'ป', q: 'ค', r: 'ร', s: 'ซ', t: 'ท', v: 'ว', w: 'ว', x: 'ซ', y: 'ย', z: 'ซ',
  ch: 'ช', kh: 'ข', sh: 'ช', th: 'ธ', ph: 'ฟ', ng: 'ง', ck: 'ก', gh: 'ก', ts: 'ซ', wh: 'ว', qu: 'คว',
};
// Initial s before a stop is written ส (สก สต), as Thai does (สกอต).
const S_CLUSTER = new Set(['k', 't', 'p', 'v', 'w', 'm', 'n', 'l', 'c']);

/** Coda letters (a word-final or syllable-final consonant). */
const CODA: Record<string, string> = {
  b: 'บ', c: 'ก', d: 'ด', f: 'ฟ', g: 'ก', h: '', j: 'จ', k: 'ก', l: 'ล', m: 'ม', n: 'น', p: 'ป', q: 'ก', r: 'ร', s: 'ส', t: 'ต', v: 'ฟ', w: 'ว', x: 'กซ์', y: 'ย', z: 'ซ',
  ch: 'ช', kh: 'ค', sh: 'ช', th: 'ธ', ph: 'ฟ', ng: 'ง', ck: 'ก', gh: 'ก', ts: 'ตส์', wh: 'ว', qu: 'ก',
};

const DIGRAPHS = ['ch', 'kh', 'sh', 'th', 'ph', 'ng', 'ck', 'gh', 'ts', 'wh', 'qu'];
const VOWEL_TOKENS = ['aa', 'ae', 'ai', 'au', 'ay', 'ea', 'ee', 'ei', 'eu', 'ey', 'ia', 'oa', 'oi', 'oo', 'ou', 'oy', 'ua', 'ui', 'a', 'e', 'i', 'o', 'u', 'y'];

interface Tok {
  v: boolean;
  s: string;
}

function tokenize(w: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const isV = (c: string | undefined) => !!c && 'aeiouy'.includes(c);
  while (i < w.length) {
    const two = w.slice(i, i + 2);
    const prevVowel = out.length > 0 && out[out.length - 1].v;
    // y is a consonant before a vowel (ya, yo…), a vowel anywhere else.
    if (w[i] === 'y' && isV(w[i + 1]) && !prevVowel) {
      out.push({ v: false, s: 'y' });
      i++;
      continue;
    }
    if (w[i] === 'w' && !prevVowel) {
      out.push({ v: false, s: 'w' });
      i++;
      continue;
    }
    // "qu" is a consonant only before a vowel.
    if (two === 'qu' && isV(w[i + 2])) {
      out.push({ v: false, s: 'qu' });
      i += 2;
      continue;
    }
    const vt = VOWEL_TOKENS.find((t) => w.startsWith(t, i) && !(t === 'qu'));
    if (vt && !(vt.length === 2 && w[i] === 'y')) {
      out.push({ v: true, s: vt });
      i += vt.length;
      continue;
    }
    if (DIGRAPHS.includes(two) && two !== 'qu') {
      out.push({ v: false, s: two });
      i += 2;
      continue;
    }
    out.push({ v: false, s: w[i] });
    i++;
  }
  return out;
}

const VALID_ONSETS = new Set(['br', 'dr', 'tr', 'pr', 'gr', 'cr', 'kr', 'fr', 'bl', 'cl', 'fl', 'gl', 'pl', 'kl', 'sl', 'sk', 'st', 'sp', 'sv', 'sw', 'sm', 'sn', 'str', 'spr', 'scr', 'thr', 'shr', 'chr']);

interface Syl {
  onset: string[];
  nuc: string;
  coda: string[];
}

function syllables(toks: Tok[]): Syl[] | null {
  const idx: number[] = [];
  toks.forEach((t, i) => t.v && idx.push(i));
  if (!idx.length) return null;
  const sy: Syl[] = idx.map(() => ({ onset: [], nuc: '', coda: [] }));
  idx.forEach((ti, n) => (sy[n].nuc = toks[ti].s));
  // Before the first vowel: all onset. After the last: all coda.
  sy[0].onset = toks.slice(0, idx[0]).map((t) => t.s);
  sy[sy.length - 1].coda = toks.slice(idx[idx.length - 1] + 1).map((t) => t.s);
  // Between two vowels: the longest valid onset goes with the second vowel.
  for (let n = 0; n + 1 < idx.length; n++) {
    const mid = toks.slice(idx[n] + 1, idx[n + 1]).map((t) => t.s);
    let cut = mid.length; // consonants that stay with the first syllable
    if (mid.length === 1) cut = 0;
    else {
      for (let take = Math.min(3, mid.length); take >= 1; take--) {
        const cand = mid.slice(mid.length - take).join('');
        if (take === 1 || VALID_ONSETS.has(cand)) {
          cut = mid.length - take;
          break;
        }
      }
    }
    sy[n].coda = mid.slice(0, cut);
    sy[n + 1].onset = mid.slice(cut);
  }
  return sy;
}

function onsetThai(on: string[]): string {
  if (!on.length) return 'อ';
  let out = '';
  on.forEach((c, i) => {
    if (i === 0 && c === 's' && on.length > 1 && S_CLUSTER.has(on[1])) out += 'ส';
    else out += ONSET[c] ?? '';
  });
  return out;
}

function codaThai(coda: string[], last: boolean): { th: string; r: boolean } {
  if (!coda.length) return { th: '', r: false };
  // The first r is silent (ร์): Dark → ดาร์ก.
  let r = false;
  const parts = [...coda];
  if (parts[0] === 'r') {
    r = true;
    parts.shift();
  }
  const letters = parts.filter((c) => c !== 'h').map((c) => CODA[c] ?? '');
  let th = letters.join('');
  // A cluster closing a word: its last letter is silent (แลนด์, ฮาฟน์).
  if (last && letters.length >= 2 && !th.endsWith('์')) th += '์';
  else if (letters.length >= 2 && !last) th = letters[0] + letters.slice(1).join('');
  return { th: (r ? 'ร์' : '') + th, r };
}

/** One syllable, vowel marks placed around the onset. */
function syllableThai(s: Syl, lastSyl: boolean, firstInWord: boolean): string {
  const n = s.nuc;
  let C = onsetThai(s.onset);
  // k is ก before the vowels written with a leading ไ / เ-า (ไก, เกา) and ค before the others (คา, คิ).
  if (['ai', 'au', 'ay', 'ey', 'ei'].includes(n) && (s.onset[0] === 'k' || s.onset[0] === 'c') && C.startsWith('ค')) C = 'ก' + C.slice(1);
  const coda = s.coda.filter((c) => !(c === 'h' && s.coda.length === 1));
  const closed = coda.length > 0;
  const rCoda = coda[0] === 'r';
  const K = codaThai(coda, lastSyl).th;
  void firstInWord;
  switch (n) {
    case 'a':
      if (!closed) return C + 'า';
      if (rCoda || coda[0] === 'l') return C + 'า' + K;
      return C + 'ั' + K;
    case 'aa':
      return C + 'า' + K;
    case 'ae':
      return 'แ' + C + K;
    case 'ai':
      return 'ไ' + C + K;
    case 'au':
      return 'เ' + C + 'า' + K;
    case 'ay':
    case 'ey':
      return 'เ' + C + 'ย' + (closed ? K : '์');
    case 'e':
      if (rCoda) return 'เ' + C + 'อ' + K;
      return 'เ' + C + K;
    case 'ei':
      return 'เ' + C + K;
    case 'ea':
    case 'ee':
      return C + 'ี' + K;
    case 'eu':
      return 'เ' + C + 'ว' + K;
    case 'i':
      if (rCoda) return 'เ' + C + 'อ' + K;
      return closed ? C + 'ิ' + K : C + 'ี';
    case 'y':
      return closed ? C + 'ิ' + K : C + 'ี';
    case 'ia':
      return 'เ' + C + 'ีย' + K;
    case 'o':
      return closed ? C + 'อ' + K : 'โ' + C;
    case 'oa':
      return 'โ' + C + K;
    case 'oi':
    case 'oy':
      return C + 'อย' + K;
    case 'oo':
    case 'ou':
      return C + 'ู' + K;
    case 'u':
      if (!closed || rCoda) return C + 'ู' + K;
      return C + 'ุ' + K;
    case 'ua':
      return C + 'ัว' + K;
    case 'ui':
      return C + 'ุย' + K;
    default:
      return C + K;
  }
}

/** English words inside names (the Saxon culture, and the endings every culture shares). */
const ENDINGS: Record<string, string> = {
  buri: 'บุรี', pura: 'ปุระ', nakhon: 'นคร',
  ford: 'ฟอร์ด', zhou: 'โจว', bury: 'เบอรี', ham: 'แฮม', wick: 'วิก', mere: 'เมียร์', by: 'บี', field: 'ฟิลด์', ley: 'ลีย์', stead: 'สเตด', worth: 'เวิร์ธ',
  combe: 'คูมบ์', dale: 'เดล', bridge: 'บริดจ์', ton: 'ตัน', shire: 'เชียร์', mark: 'มาร์ก', heim: 'ไฮม์', gard: 'การ์ด', vik: 'วิก', fjord: 'ฟยอร์ด',
  stad: 'สตาด', holm: 'ฮอล์ม', berg: 'แบร์ก', havn: 'ฮาฟน์', vald: 'วัลด์', vale: 'เวล', hold: 'โฮลด์', holds: 'โฮลด์ส', ium: 'เอียม', ensis: 'เอนซิส',
};
const ROOTS: Record<string, string> = {
  // Siamese words (the culture of that name, gen/names.ts SIAM)
  nakhon: 'นคร', wiang: 'เวียง', krung: 'กรุง', mueang: 'เมือง', chiang: 'เชียง', sawan: 'สวรรค์', kaew: 'แก้ว', thong: 'ทอง', sri: 'ศรี', chai: 'ชัย', phet: 'เพชร',
  mani: 'มณี', rung: 'รุ่ง', mongkhon: 'มงคล', suphan: 'สุพรรณ', phra: 'พระ', doi: 'ดอย', chan: 'จันทร์', suriya: 'สุริยา', sawat: 'สวัสดิ์', kham: 'คำ', daeng: 'แดง',
  khiao: 'เขียว', thep: 'เทพ', maha: 'มหา', nilakan: 'นิลกาฬ', phirom: 'พิรุณ', rattana: 'รัตนะ', wanna: 'วรรณา', sukho: 'สุโข', yot: 'ยศ', lanna: 'ล้านนา', phayao: 'พะเยา',
  ash: 'แอช', bram: 'แบรม', wex: 'เวกซ์', hal: 'แฮล', ox: 'ออกซ์', ches: 'เชส', wel: 'เวล', dun: 'ดัน', mar: 'มาร์', thorn: 'ธอร์น', elm: 'เอล์ม', wil: 'วิล',
  black: 'แบล็ก', red: 'เรด', kings: 'คิงส์', stan: 'สแตน', ald: 'ออลด์', hart: 'ฮาร์ต', lang: 'แลง', brad: 'แบรด', grey: 'เกรย์', sut: 'ซัต', win: 'วิน',
  whit: 'วิต', fen: 'เฟน', rother: 'รอเทอร์', mil: 'มิล', ever: 'เอเวอร์',
};

function plain(w: string): string {
  const sy = syllables(tokenize(w));
  if (!sy) return [...w].map((c) => ONSET[c] ?? '').join('');
  return sy.map((s, i) => syllableThai(s, i === sy.length - 1, i === 0)).join('');
}

/** One lower-case ASCII word. */
function word(w: string): string {
  if (!w) return '';
  const known = ROOTS[w];
  if (known) return known;
  // root + known ending ("ashford"): both from the lists.
  for (const [root, th] of Object.entries(ROOTS))
    if (w.startsWith(root) && w.length > root.length) {
      const rest = w.slice(root.length);
      if (ENDINGS[rest]) return th + ENDINGS[rest];
    }
  // A known ending after any stem ("Drihavn", "Aldric"): the stem by rule.
  for (const end of Object.keys(ENDINGS).sort((a, b) => b.length - a.length))
    if (w.length > end.length + 1 && w.endsWith(end)) return plain(w.slice(0, w.length - end.length)) + ENDINGS[end];
  return plain(w);
}

/** A name or a phrase of names: "Al-Unad", "Fort Haara". Spaces and hyphens separate words; the result has none inside a name. */
export function thaiWord(latin: string): string {
  const base = latin
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/æ/gi, 'ae')
    .toLowerCase();
  return base
    .split(/[^a-z]+/)
    .filter(Boolean)
    .map(word)
    .join('');
}

/** `al-` and `el-` (Arabic "the") before a name are written apart. */
export function thaiName(latin: string): string {
  const t = latin.trim();
  if (!t) return '';
  if (/^[^A-Za-z]*$/.test(t)) return t;
  const al = /^al-(.+)$/i.exec(t);
  if (al) return 'อัล' + thaiWord(al[1]);
  return thaiWord(t);
}
