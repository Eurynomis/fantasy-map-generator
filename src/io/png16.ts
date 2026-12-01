import { sampleBilinear } from '../core/grid';
import { METERS_PER_UNIT_LAND, METERS_PER_UNIT_SEA } from '../gen/params';
import { deflate } from './codec';

/**
 * 16-bit grayscale PNG writer. Canvas can only produce 8-bit images, so the
 * file is assembled by hand: signature, IHDR (bit depth 16, colour type 0),
 * an optional tEXt chunk, zlib-compressed IDAT (Sub-filtered, which suits
 * smooth terrain) and IEND.
 */

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

let crcTable: Uint32Array | null = null;
function crc32(bytes: Uint8Array, init = 0xffffffff): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = init;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return c;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const body = out.subarray(4, 8 + data.length);
  view.setUint32(8 + data.length, (crc32(body) ^ 0xffffffff) >>> 0);
  return out;
}

/** PNG tEXt keywords are Latin-1; keep to printable ASCII so any reader copes. */
function textChunk(keyword: string, text: string): Uint8Array {
  const clean = (s: string) => s.replace(/[^\x20-\x7e]/g, '?');
  const k = clean(keyword).slice(0, 79);
  const t = clean(text);
  const data = new Uint8Array(k.length + 1 + t.length);
  for (let i = 0; i < k.length; i++) data[i] = k.charCodeAt(i);
  for (let i = 0; i < t.length; i++) data[k.length + 1 + i] = t.charCodeAt(i);
  return chunk('tEXt', data);
}

export async function encodeGray16Png(width: number, height: number, samples: Uint16Array, text?: Record<string, string>): Promise<Uint8Array> {
  if (samples.length !== width * height) throw new Error('sample count does not match the image size');
  const rowBytes = width * 2;
  const raw = new Uint8Array((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) {
    const o = y * (rowBytes + 1);
    raw[o] = 1; // filter type 1: Sub (bytes per pixel = 2)
    const row = new Uint8Array(rowBytes);
    for (let x = 0; x < width; x++) {
      const v = samples[y * width + x];
      row[x * 2] = v >> 8; // big-endian, as PNG requires
      row[x * 2 + 1] = v & 255;
    }
    for (let i = 0; i < rowBytes; i++) raw[o + 1 + i] = (row[i] - (i >= 2 ? row[i - 2] : 0)) & 255;
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = 16; // bit depth
  ihdr[9] = 0; // grayscale
  const parts: Uint8Array[] = [Uint8Array.from(SIGNATURE), chunk('IHDR', ihdr)];
  for (const [k, v] of Object.entries(text ?? {})) parts.push(textChunk(k, v));
  parts.push(chunk('IDAT', await deflate(raw)), chunk('IEND', new Uint8Array(0)));
  const total = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/**
 * `full`: the whole range maps to 0…65535 with sea level exactly at 32768
 *   (the "zero" most engines expect), the sea floor below it and land above.
 * `land`: sea level is 0 and the highest peak is 65535; everything under water is 0.
 */
export type HeightRange = 'full' | 'land';

export interface HeightmapExport {
  width: number;
  height: number;
  data: Uint16Array;
  seaLevel: number;
  description: string;
}

export function heightmapToUint16(heights: Float32Array, W: number, H: number, range: HeightRange, upscale = 1): HeightmapExport {
  const s = Math.max(1, Math.round(upscale));
  // (W-1)*s+1 matches the sizes game engines ask for (e.g. 1025, 2049).
  const ow = (W - 1) * s + 1;
  const oh = (H - 1) * s + 1;
  const data = new Uint16Array(ow * oh);
  const seaLevel = range === 'full' ? 32768 : 0;
  const map = (h: number): number => {
    if (range === 'land') return h <= 0 ? 0 : Math.min(65535, Math.round(h * 65535));
    return h < 0 ? Math.max(0, Math.round(32768 + h * 32768)) : Math.min(65535, Math.round(32768 + h * 32767));
  };
  for (let y = 0; y < oh; y++) {
    for (let x = 0; x < ow; x++) {
      const h = s === 1 ? heights[y * W + x] : sampleBilinear(heights, W, H, x / s, y / s);
      data[y * ow + x] = map(h);
    }
  }
  const description =
    range === 'full'
      ? `16-bit height. Sea level = 32768. Above: 32768 + h*32767 (h=1 is ${METERS_PER_UNIT_LAND} m). Below: 32768 + h*32768 (h=-1 is -${METERS_PER_UNIT_SEA} m).`
      : `16-bit height, land only. Sea level = 0, highest possible peak = 65535 (${METERS_PER_UNIT_LAND} m). Everything under water is 0.`;
  return { width: ow, height: oh, data, seaLevel, description };
}
