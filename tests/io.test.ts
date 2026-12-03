import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { MapDoc } from '../src/edit/history';
import { applyBrush, applyRidge, carveRiver } from '../src/edit/terrain-tools';
import { addSettlement } from '../src/edit/political-edit';
import { NO_OVERRIDE } from '../src/gen/biomes';
import type { MapParams } from '../src/gen/params';
import { blankWorld, generateWorld, rederiveWorld } from '../src/gen/world';
import { decodeFloat32, decodeUint8, encodeFloat32, encodeUint8 } from '../src/io/codec';
import { slug } from '../src/io/download';
import { encodeGray16Png, heightmapToUint16 } from '../src/io/png16';
import { deserializeProject, parseProject, ProjectError, serializeProject } from '../src/io/project';

const params: MapParams = {
  seed: 'io-test',
  width: 160,
  height: 110,
  waterRatio: 0.55,
  continents: 2,
  riverDensity: 1,
  kingdoms: 3,
  settlementDensity: 1,
};

/** Minimal PNG reader for the gray-16 files we write. */
function readGray16(png: Uint8Array) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  expect([...png.slice(0, 8)]).toEqual(sig);
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let at = 8;
  let ihdr: { w: number; h: number; depth: number; type: number } | null = null;
  const idat: Uint8Array[] = [];
  const text: Record<string, string> = {};
  let iend = false;
  while (at < png.length) {
    const len = dv.getUint32(at);
    const type = String.fromCharCode(...png.slice(at + 4, at + 8));
    const data = png.slice(at + 8, at + 8 + len);
    if (type === 'IHDR') ihdr = { w: new DataView(data.buffer).getUint32(0), h: new DataView(data.buffer).getUint32(4), depth: data[8], type: data[9] };
    if (type === 'IDAT') idat.push(data);
    if (type === 'tEXt') {
      const z = data.indexOf(0);
      text[String.fromCharCode(...data.slice(0, z))] = String.fromCharCode(...data.slice(z + 1));
    }
    if (type === 'IEND') iend = true;
    at += 12 + len;
  }
  expect(iend).toBe(true);
  expect(ihdr).not.toBeNull();
  const { w, h } = ihdr!;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * 2 + 1;
  expect(raw.length).toBe(stride * h);
  const out = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * stride];
    const row = new Uint8Array(w * 2);
    for (let i = 0; i < w * 2; i++) {
      const v = raw[y * stride + 1 + i];
      row[i] = filter === 1 ? (v + (i >= 2 ? row[i - 2] : 0)) & 255 : v;
    }
    for (let x = 0; x < w; x++) out[y * w + x] = (row[x * 2] << 8) | row[x * 2 + 1];
  }
  return { ...ihdr!, data: out, text };
}

describe('codec', () => {
  it('round-trips float32 and uint8 arrays exactly', async () => {
    const f = Float32Array.from({ length: 5000 }, (_, i) => Math.sin(i) * 0.9 + 1e-5 * i);
    expect(await decodeFloat32(await encodeFloat32(f), f.length)).toEqual(f);
    const u = Uint8Array.from({ length: 5000 }, (_, i) => (i % 7 === 0 ? 255 : i % 13));
    expect(await decodeUint8(await encodeUint8(u), u.length)).toEqual(u);
  });

  it('rejects data of the wrong length', async () => {
    const enc = await encodeFloat32(new Float32Array(100));
    await expect(decodeFloat32(enc, 99)).rejects.toThrow();
  });
});

describe('16-bit heightmap PNG', () => {
  it('writes a valid gray16 PNG that decodes to exactly the input samples', async () => {
    const W = 37;
    const H = 23;
    const samples = Uint16Array.from({ length: W * H }, (_, i) => (i * 2654435761) >>> 16);
    const png = await encodeGray16Png(W, H, samples, { Comment: 'hello', Description: 'sea level = 32768' });
    const r = readGray16(png);
    expect([r.w, r.h, r.depth, r.type]).toEqual([W, H, 16, 0]);
    expect(r.data).toEqual(samples);
    expect(r.text.Comment).toBe('hello');
  });

  it('full range puts sea level at exactly 32768 and spans 0…65535', () => {
    const h = Float32Array.of(-1, -0.5, -1e-6, 0, 1e-6, 0.5, 1, 0.25);
    const { data, seaLevel } = heightmapToUint16(h, 8, 1, 'full');
    expect(seaLevel).toBe(32768);
    expect(data[0]).toBe(0);
    expect(data[1]).toBe(16384);
    expect(data[3]).toBe(32768);
    expect(data[6]).toBe(65535);
    // Monotonic.
    const order = [0, 1, 2, 3, 4, 7, 5, 6];
    for (let i = 1; i < order.length; i++) expect(data[order[i]]).toBeGreaterThanOrEqual(data[order[i - 1]]);
  });

  it('land range clamps the sea floor to 0 and the peak to 65535', () => {
    const { data, seaLevel } = heightmapToUint16(Float32Array.of(-0.7, 0, 0.5, 1), 4, 1, 'land');
    expect(seaLevel).toBe(0);
    expect([...data]).toEqual([0, 0, 32768, 65535]);
  });

  it('upscaling yields (W-1)*s+1 sized, bilinearly smooth output that keeps the original samples', () => {
    const W = 5;
    const H = 4;
    const heights = Float32Array.from({ length: W * H }, (_, i) => ((i * 37) % 19) / 19 - 0.4);
    const one = heightmapToUint16(heights, W, H, 'full', 1);
    const four = heightmapToUint16(heights, W, H, 'full', 4);
    expect([four.width, four.height]).toEqual([(W - 1) * 4 + 1, (H - 1) * 4 + 1]);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) expect(four.data[y * 4 * four.width + x * 4]).toBe(one.data[y * W + x]);
  });

  it('exports a real world', async () => {
    const w = generateWorld(params);
    const hm = heightmapToUint16(w.heights, params.width, params.height, 'full');
    const r = readGray16(await encodeGray16Png(hm.width, hm.height, hm.data, { Description: hm.description }));
    expect(r.data).toEqual(hm.data);
    // The share of samples below sea level matches the water ratio.
    let below = 0;
    for (const v of r.data) if (v < 32768) below++;
    expect(below / r.data.length).toBeCloseTo(params.waterRatio, 1);
  });
});

describe('project files', () => {
  async function editedWorld() {
    const doc = new MapDoc(generateWorld(params));
    doc.begin();
    applyBrush(doc.world.heights, params.width, params.height, 40, 40, 8, 1, 'raise');
    applyRidge(doc.world.heights, params.width, params.height, [[20, 60], [90, 70]], 6, 1);
    doc.world.title = 'The Sundered Kingdoms';
    doc.world.biomeOverride[50 * params.width + 50] = 9;
    doc.commit('edit', { rederive: true });
    // A drawn river.
    doc.begin();
    const w = doc.world;
    const land = w.hydro.water.findIndex((v, i) => v === 0 && w.heights[i] > 0.3);
    const x = land % params.width;
    const y = Math.floor(land / params.width);
    const carved = carveRiver(w.heights, params.width, params.height, w.hydro.water, [[x, y], [x + 6, y + 4], [x + 12, y + 3], [x + 30, y + 9]]);
    if (carved) w.springs.push(carved.spring);
    doc.commit('river', { rederive: true });
    doc.begin();
    addSettlement(doc.world, x + 2, y + 2, 'village');
    doc.commit('city', { kind: 'political' });
    return doc.world;
  }

  it('round-trips an edited world losslessly', async () => {
    const world = await editedWorld();
    const file = await serializeProject(world, 'vintage');
    const text = JSON.stringify(file);
    const back = await parseProject(text);
    expect(back.style).toBe('vintage');
    const b = back.world;
    expect(b.title).toBe('The Sundered Kingdoms');
    expect(b.params).toEqual(world.params);
    expect(b.heights).toEqual(world.heights);
    expect(b.biomeOverride).toEqual(world.biomeOverride);
    expect(b.springs).toEqual(world.springs);
    expect(b.political.settlements.map((s) => [s.id, s.name, s.kind, s.x, s.y])).toEqual(world.political.settlements.map((s) => [s.id, s.name, s.kind, s.x, s.y]));
    expect(b.political.kingdoms).toEqual(world.political.kingdoms);
    // Derived layers are identical too (rivers, biomes, territory).
    expect(b.hydro.rivers.length).toBe(world.hydro.rivers.length);
    expect(b.biome).toEqual(world.biome);
    expect(b.political.territory).toEqual(world.political.territory);
  });

  it('keeps a blank, hand-drawn world', async () => {
    const blank = blankWorld(params);
    for (let i = 0; i < 30; i++) applyBrush(blank.heights, params.width, params.height, 80, 55, 14, 1, 'raise');
    const world = rederiveWorld(blank);
    const back = await parseProject(JSON.stringify(await serializeProject(world)));
    expect(back.world.heights).toEqual(world.heights);
    expect(back.world.political.settlements).toEqual([]);
  });

  it('compresses: a project is far smaller than the raw heightmap', async () => {
    const file = await serializeProject(generateWorld(params));
    expect(JSON.stringify(file).length).toBeLessThan(params.width * params.height * 4 * 1.4);
  });

  const reject = async (mutate: (f: Record<string, unknown>) => void, message: RegExp) => {
    const file = JSON.parse(JSON.stringify(await serializeProject(generateWorld(params)))) as Record<string, unknown>;
    mutate(file);
    await expect(deserializeProject(file)).rejects.toThrow(message);
  };

  it('rejects things that are not projects', async () => {
    await expect(parseProject('not json at all')).rejects.toThrow(ProjectError);
    await expect(parseProject('[1,2,3]')).rejects.toThrow(/not a map project/);
    await expect(parseProject('{"format":"something-else","version":1}')).rejects.toThrow(/wrong format/);
  });

  it('rejects newer versions with a clear message and bad versions', async () => {
    await reject((f) => (f.version = 99), /newer version/);
    await reject((f) => (f.version = 'one'), /version/);
  });

  it('rejects damaged or inconsistent data', async () => {
    await reject((f) => (f.heights = 'AAAA'), /heights/);
    await reject((f) => ((f.params as Record<string, unknown>).width = 'wide'), /width/);
    await reject((f) => delete f.settlements, /settlements/);
    await reject((f) => ((f.settlements as Record<string, unknown>[])[0].kind = 'castle'), /unknown type/);
    await reject((f) => ((f.settlements as Record<string, unknown>[])[0].x = 99999), /settlement x/);
  });

  it('opens a map whose realm lost its capital (saved by older versions) with that realm left without a seat', async () => {
    const file = JSON.parse(JSON.stringify(await serializeProject(generateWorld(params)))) as { kingdoms: { capital: number }[] };
    file.kingdoms[0].capital = 987654;
    const { world } = await deserializeProject(file);
    expect(world.political.kingdoms[0].capital).toBe(-1);
    expect(world.political.kingdoms[1].capital).toBeGreaterThanOrEqual(0);
    // And it can be saved and opened again.
    const again = await deserializeProject(JSON.parse(JSON.stringify(await serializeProject(world))));
    expect(again.world.political.kingdoms[0].capital).toBe(-1);
  });

  it('clamps out-of-range settings and repairs stray capitals', async () => {
    const file = JSON.parse(JSON.stringify(await serializeProject(generateWorld(params)))) as { params: Record<string, number>; settlements: { kind: string; id: number }[]; kingdoms: { capital: number }[] };
    file.params.waterRatio = 7;
    const town = file.settlements.find((s) => s.kind === 'town')!;
    town.kind = 'capital'; // a capital that belongs to no kingdom
    const { world } = await deserializeProject(file);
    expect(world.params.waterRatio).toBeLessThanOrEqual(0.95);
    expect(world.political.settlements.find((s) => s.id === town.id)!.kind).toBe('town');
  });

  it('sanitises painted biome ids', async () => {
    const world = generateWorld(params);
    const file = await serializeProject(world);
    const bad = new Uint8Array(world.biomeOverride.length).fill(NO_OVERRIDE);
    bad[10] = 200;
    file.biomeOverride = await encodeUint8(bad);
    const back = await deserializeProject(file);
    expect(back.world.biomeOverride[10]).toBe(NO_OVERRIDE);
  });
});

describe('history and the modified flag', () => {
  it('tracks unsaved work through edit, undo, save and generate', () => {
    const doc = new MapDoc(generateWorld(params));
    expect(doc.modified).toBe(false);
    doc.begin();
    applyBrush(doc.world.heights, params.width, params.height, 40, 40, 8, 1, 'raise');
    doc.commit('raise', { rederive: true });
    expect(doc.modified).toBe(true);
    doc.markSaved();
    expect(doc.modified).toBe(false);
    doc.undo();
    expect(doc.modified).toBe(true);
    doc.reset(generateWorld({ ...params, seed: 'other' }));
    expect(doc.modified).toBe(false);
    doc.reset(blankWorld(params), { edited: true });
    expect(doc.modified).toBe(true);
  });

  it('a no-op edit does not mark the map modified', () => {
    const doc = new MapDoc(generateWorld(params));
    doc.begin();
    expect(doc.commit('nothing')).toBe(false);
    expect(doc.modified).toBe(false);
  });

  it('undoing a whole-world replacement that changed the map size restores size and content', () => {
    const doc = new MapDoc(generateWorld(params));
    const before = doc.world.heights.slice();
    doc.replace(generateWorld({ ...params, width: 200, height: 120, seed: 'bigger' }), 'Resize');
    expect(doc.world.params.width).toBe(200);
    doc.undo();
    expect(doc.world.params.width).toBe(params.width);
    expect(doc.world.heights).toEqual(before);
    doc.redo();
    expect(doc.world.params.width).toBe(200);
    expect(doc.world.heights.length).toBe(200 * 120);
  });
});

describe('filenames', () => {
  it('slugs titles safely', () => {
    expect(slug('Lands of Saedor')).toBe('lands-of-saedor');
    expect(slug('  ../../etc/passwd  ')).toBe('etc-passwd');
    expect(slug('แผนที่')).toBe('fantasy-map');
    expect(slug('')).toBe('fantasy-map');
  });
});
