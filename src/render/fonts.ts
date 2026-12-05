import { thaiFamily, thaiFontOf, type MapStyle } from './style';

/**
 * Canvas text never asks the page for a font: a face that only has Thai letters (our Thai fonts are split by
 * unicode-range) is not fetched until something in the DOM shows Thai in it. So the Thai faces a map uses are
 * loaded here, with a sample of the letters, before the first Thai frame, on a theme or font change, and before
 * an export is drawn.
 */
const SAMPLE = 'กขคงจฉชญดตทนบปผพมยรลวศสหอฮ่้๊๋็ิีึื์ั';
const WEIGHTS = [400, 600, 700];
const done = new Set<string>();

/** Load the Thai face of `style` (and the interface face). Resolves when ready; never rejects. */
export async function loadThaiFonts(style: MapStyle): Promise<void> {
  const fonts = (typeof document !== 'undefined' ? document.fonts : undefined) as FontFaceSet | undefined;
  if (!fonts?.load) return;
  const families = [thaiFamily(thaiFontOf(style)), 'Sarabun'];
  const jobs: Promise<unknown>[] = [];
  for (const fam of families)
    for (const w of WEIGHTS) {
      const key = `${w} ${fam}`;
      if (done.has(key)) continue;
      jobs.push(fonts.load(`${w} 20px "${fam}"`, SAMPLE).then(() => void done.add(key), () => undefined));
    }
  await Promise.all(jobs);
}
