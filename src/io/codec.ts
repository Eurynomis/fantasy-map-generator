/**
 * Binary helpers shared by project files, autosave and PNG export.
 * Compression uses the platform CompressionStream (zlib format), which exists
 * in every current browser and in Node ≥ 18, so the same code runs in tests.
 */

export async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const CHUNK = 0x8000;

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK) as unknown as number[]);
  }
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Typed arrays are stored little-endian; every browser we target is little-endian too. */
const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

export type ArrayEncoding = 'f32-deflate-base64' | 'u8-deflate-base64';

export async function encodeFloat32(a: Float32Array): Promise<string> {
  if (!LITTLE_ENDIAN) throw new Error('Big-endian platforms are not supported');
  return bytesToBase64(await deflate(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)));
}

export async function decodeFloat32(b64: string, length: number): Promise<Float32Array> {
  const bytes = await inflate(base64ToBytes(b64));
  if (bytes.length !== length * 4) throw new Error(`expected ${length * 4} bytes, found ${bytes.length}`);
  // Copy into an aligned buffer.
  const out = new Float32Array(length);
  new Uint8Array(out.buffer).set(bytes);
  return out;
}

export async function encodeUint8(a: Uint8Array): Promise<string> {
  return bytesToBase64(await deflate(a));
}

export async function decodeUint8(b64: string, length: number): Promise<Uint8Array> {
  const bytes = await inflate(base64ToBytes(b64));
  if (bytes.length !== length) throw new Error(`expected ${length} bytes, found ${bytes.length}`);
  return bytes;
}

export async function encodeInt16(a: Int16Array): Promise<string> {
  if (!LITTLE_ENDIAN) throw new Error('Big-endian platforms are not supported');
  return bytesToBase64(await deflate(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)));
}

export async function decodeInt16(b64: string, length: number): Promise<Int16Array> {
  const bytes = await inflate(base64ToBytes(b64));
  if (bytes.length !== length * 2) throw new Error(`expected ${length * 2} bytes, found ${bytes.length}`);
  const out = new Int16Array(length);
  new Uint8Array(out.buffer).set(bytes);
  return out;
}
