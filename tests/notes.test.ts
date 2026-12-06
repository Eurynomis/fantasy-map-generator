import { describe, expect, it } from 'vitest';
import { MapDoc } from '../src/edit/history';
import { applyDecor, setDecor, curveLength, reshapeText, textGrips, addPin, addText, deletePin, emptyNotes, findPin, gridSegments, notesOf, pathKm, travelTime, TRAVEL } from '../src/gen/notes';
import { DEFAULT_PARAMS, KM_PER_CELL } from '../src/gen/params';
import { generateWorld } from '../src/gen/world';
import { parseProject, serializeProject } from '../src/io/project';
import { layoutDecorations } from '../src/render/decorations';
import { drawPins, legendRect, legendRows } from '../src/render/notes';
import { VINTAGE } from '../src/render/style';

const params = { ...DEFAULT_PARAMS, seed: 'winter-crown-1228', width: 288, height: 192 };
const world = generateWorld(params);

const fakeCtx = (texts: string[] = []) =>
  new Proxy({} as Record<string, unknown>, {
    get: (t, k) =>
      k === 'measureText' ? (s: string) => ({ width: s.length * 6.5 }) : k === 'fillText' ? (s: string) => texts.push(s) : k in t ? t[k as string] : () => undefined,
    set: (t, k, v) => ((t[k as string] = v), true),
  }) as unknown as CanvasRenderingContext2D;
(globalThis as unknown as Record<string, unknown>).Path2D ??= function () {
  return new Proxy({}, { get: () => () => undefined });
};

describe('notes in the undo history', () => {
  it('adds, moves and deletes pins as single undo steps', () => {
    const doc = new MapDoc(generateWorld(params));
    doc.begin();
    const p = addPin(notesOf(doc.world), 'cave', 40, 50);
    expect(doc.commit('Add pin', { kind: 'meta' })).toBe(true);
    doc.begin();
    findPin(doc.world.notes, p.id)!.x = 60;
    doc.commit('Move pin', { kind: 'meta' });
    doc.begin();
    deletePin(notesOf(doc.world), p.id);
    doc.commit('Delete pin', { kind: 'meta' });
    expect(doc.world.notes!.pins.length).toBe(0);
    doc.undo();
    expect(findPin(doc.world.notes, p.id)?.x).toBe(60);
    doc.undo();
    expect(findPin(doc.world.notes, p.id)?.x).toBe(40);
    doc.undo();
    expect(doc.world.notes?.pins.length ?? 0).toBe(0);
    doc.redo();
    expect(findPin(doc.world.notes, p.id)?.kind).toBe('cave');
  });

  it('undoes area names, the grid and the legend', () => {
    const doc = new MapDoc(generateWorld(params));
    doc.begin();
    const n = notesOf(doc.world);
    addText(n, [[10, 40], [40, 36], [70, 40]], 'The Long March');
    n.grid = { type: 'hex', km: 50 };
    n.legend = true;
    doc.commit('Notes', { kind: 'meta' });
    doc.undo();
    expect(doc.world.notes?.texts.length ?? 0).toBe(0);
    expect(doc.world.notes?.grid.type ?? 'none').toBe('none');
    expect(!!doc.world.notes?.legend).toBe(false);
    doc.redo();
    expect(doc.world.notes!.texts[0].text).toBe('The Long March');
    expect(doc.world.notes!.grid).toEqual({ type: 'hex', km: 50 });
    expect(doc.world.notes!.legend).toBe(true);
  });
});

describe('notes in the project file', () => {
  it('survive a save and reload', async () => {
    const w = generateWorld(params);
    const n = notesOf(w);
    addPin(n, 'temple', 12.5, 30).note = 'Built by the first kings.';
    addText(n, [[10, 40], [70, 40]], 'Plain of Ash');
    n.grid = { type: 'square', km: 120 };
    n.legend = true;
    const back = await parseProject(JSON.stringify(await serializeProject(w)));
    expect(back.world.notes).toEqual(w.notes);
  });

  it('skip anything malformed instead of failing', async () => {
    const file = (await serializeProject(world)) as unknown as Record<string, unknown>;
    file.notes = { pins: [{ id: 0, kind: 'dragon', x: 1, y: 1 }, { id: 1, kind: 'cave', x: -5, y: 1 }, { id: 2, kind: 'cave', x: 5, y: 5, name: 'Deep Hole' }], texts: [{ id: 0, text: '', pts: [] }], grid: { type: 'spiral', km: 1e9 }, legend: 'yes' };
    const back = await parseProject(JSON.stringify(file));
    // A pin of an unknown kind is dropped; one beyond the map's edge is brought back to the edge.
    expect(back.world.notes!.pins.map((p) => [p.name, p.x])).toEqual([['Cave', 0], ['Deep Hole', 5]]);
    expect(back.world.notes!.texts).toEqual([]);
    expect(back.world.notes!.grid).toEqual({ type: 'none', km: 1000 });
    expect(back.world.notes!.legend).toBe(false);
  });
});

describe('grid', () => {
  it('draws squares the chosen size apart', () => {
    const seg = gridSegments('square', 100, 0, 0, 200, 100);
    const xs = new Set<number>();
    for (let i = 0; i < seg.length; i += 4) if (seg[i] === seg[i + 2]) xs.add(Math.round(seg[i] * 1000) / 1000);
    const sorted = [...xs].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i] - sorted[i - 1]).toBeCloseTo(100 / KM_PER_CELL, 5);
  });

  it('draws every hex edge once, hexes the chosen size across', () => {
    const km = 80;
    const seg = gridSegments('hex', km, 0, 0, 120, 80);
    const keys = new Set<string>();
    const r = km / KM_PER_CELL / Math.sqrt(3);
    for (let i = 0; i < seg.length; i += 4) {
      const a = `${seg[i].toFixed(3)},${seg[i + 1].toFixed(3)}`;
      const b = `${seg[i + 2].toFixed(3)},${seg[i + 3].toFixed(3)}`;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      expect(keys.has(key), key).toBe(false);
      keys.add(key);
      // Every edge is one side of a hexagon: as long as its corner radius.
      expect(Math.hypot(seg[i + 2] - seg[i], seg[i + 3] - seg[i + 1])).toBeCloseTo(r, 4);
    }
    expect(keys.size).toBeGreaterThan(30);
  });
});

describe('ruler', () => {
  it('measures km along every leg of the route', () => {
    expect(pathKm([[0, 0], [3, 4], [3, 10]])).toBeCloseTo((5 + 6) * KM_PER_CELL, 6);
  });

  it('turns distance into days on foot, on horse and by ship', () => {
    const [foot, horse, ship] = TRAVEL;
    expect(travelTime(300, foot.kmPerDay)).toBe('10 days');
    expect(travelTime(300, horse.kmPerDay)).toBe('5 days');
    expect(travelTime(300, ship.kmPerDay)).toBe('2 days');
    expect(travelTime(45, foot.kmPerDay)).toBe('1 day 5 hours');
    expect(travelTime(12, horse.kmPerDay)).toBe('2 hours');
    // 2.99 days: never "2 days 10 hours".
    expect(travelTime(449, ship.kmPerDay)).toBe('3 days');
  });
});

describe('legend', () => {
  it('lists only what is on the map', () => {
    const w = generateWorld(params);
    const n = notesOf(w);
    let rows = legendRows(w, true).map((r) => r.label);
    expect(rows).toContain('Capital');
    expect(rows).not.toContain('Cave');
    addPin(n, 'cave', 10, 10);
    n.grid = { type: 'hex', km: 50 };
    rows = legendRows(w, true).map((r) => r.label);
    expect(rows).toContain('Cave');
    expect(rows).not.toContain('Temple');
    expect(rows).toContain('Hex: 50 km');
    expect(legendRows(w, false).map((r) => r.label)).not.toContain('Road');
  });

  it('sits in a corner clear of the title, compass and scale bar', () => {
    for (const seed of ['winter-crown-1228', 'ember-vale-5894', 'northern-shore-7583']) {
      const w = generateWorld({ ...params, seed });
      const d = layoutDecorations(w, fakeCtx(), VINTAGE);
      const r = legendRect(w, d, legendRows(w, true).length + 2);
      const boxes = [
        { x: d.title.x, y: d.title.y, w: d.title.w, h: d.title.h },
        { x: d.compass.x - d.compass.r, y: d.compass.y - d.compass.r, w: d.compass.r * 2, h: d.compass.r * 2 },
        { x: d.scale.x, y: d.scale.y, w: d.scale.len, h: d.scale.h },
      ];
      for (const b of boxes) expect(r.x < b.x + b.w && r.x + r.w > b.x && r.y < b.y + b.h && r.y + r.h > b.y, seed).toBe(false);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y + r.h).toBeLessThanOrEqual(w.params.height);
    }
  });
});

describe('legend placement', () => {
  it('hides no town or castle on ember-vale-5894 (Medium), and as little land as it can', () => {
    const w = generateWorld({ ...DEFAULT_PARAMS, seed: 'ember-vale-5894', width: 576, height: 384 });
    const d = layoutDecorations(w, fakeCtx(), VINTAGE);
    const n = legendRows(w, true).length;
    const r = legendRect(w, d, n);
    // No settlement (with a margin for its picture) under the box.
    const m = r.row;
    const under = w.political.settlements.filter((s) => s.x > r.x - m && s.x < r.x + r.w + m && s.y > r.y - m && s.y < r.y + r.h + m);
    expect(under.map((s) => s.name)).toEqual([]);
    // The old rule (first free corner) put it over the bottom-left realm; this spot hides less land than any corner of the same size.
    let land = 0;
    let cornerBest = Infinity;
    const count = (x: number, y: number) => {
      let k = 0;
      for (let yy = Math.floor(y); yy < y + r.h; yy++) for (let xx = Math.floor(x); xx < x + r.w; xx++) if (w.hydro.water[yy * 576 + xx] === 0) k++;
      return k;
    };
    land = count(r.x, r.y);
    const pad = 384 * 0.035;
    for (const [x, y] of [[pad, pad], [576 - pad - r.w, pad], [pad, 384 - pad - r.h], [576 - pad - r.w, 384 - pad - r.h]]) cornerBest = Math.min(cornerBest, count(x, y));
    expect(land).toBeLessThanOrEqual(cornerBest);
  });

  it('is remembered for the same map, and moves when a town is founded under it', () => {
    const w = generateWorld({ ...params, seed: 'ember-vale-5894' });
    const d = layoutDecorations(w, fakeCtx(), VINTAGE);
    const a = legendRect(w, d, 6);
    expect(legendRect(w, d, 6)).toBe(a);
    w.political.settlements.push({ id: 9999, name: 'Here', kind: 'capital', x: Math.round(a.x + a.w / 2), y: Math.round(a.y + a.h / 2), kingdom: -1, port: false, population: 1 });
    const b = legendRect(w, d, 6);
    expect(b).not.toBe(a);
    expect(b.x !== a.x || b.y !== a.y || b.w !== a.w).toBe(true);
  });
});

describe('pins on the map', () => {
  it('put their names where nothing else is', () => {
    const n = emptyNotes();
    addPin(n, 'ruins', 50, 50).name = 'Old Keep';
    const scale = 4;
    const view = { scale, ox: 0, oy: 0, width: 288 * scale, height: 192 * scale, ui: 1, zoomRatio: 2 };
    // Something already to the right of the pin: the name must go elsewhere.
    const right = { x0: 200 + 8, y0: 190, x1: 300, y1: 210 };
    const placed = drawPins(fakeCtx(), n, VINTAGE, view, [right], -1);
    expect(placed[0].boxes.length).toBe(2);
    const label = placed[0].boxes[1];
    expect(label.x0 < right.x1 && label.x1 > right.x0 && label.y0 < right.y1 && label.y1 > right.y0).toBe(false);
  });
});

describe('reshaping area names', () => {
  const line = (): [number, number][] => Array.from({ length: 31 }, (_, i) => [10 + i * 2, 40] as [number, number]);
  it('gives evenly spaced grips with both ends', () => {
    const g = textGrips(line());
    expect(g.length).toBeGreaterThanOrEqual(3);
    expect(g[0]).toEqual([10, 40]);
    expect(g[g.length - 1][0]).toBeCloseTo(70, 5);
  });
  it('moves the dragged grip, keeps the far end and the far points, and stays in the map', () => {
    const pts = line();
    const n = textGrips(pts).length;
    const out = reshapeText(pts, 1, [24, 60], 100, 100);
    expect(out).toHaveLength(pts.length);
    expect(out[0]).toEqual(pts[0]);
    expect(out[out.length - 1]).toEqual(pts[pts.length - 1]);
    const nearest = out.reduce((b, p) => (Math.hypot(p[0] - 24, p[1] - 60) < Math.hypot(b[0] - 24, b[1] - 60) ? p : b));
    expect(Math.hypot(nearest[0] - 24, nearest[1] - 60)).toBeLessThan(2.5);
    // Points beyond the neighbouring grips are untouched.
    const reach = (curveLength(pts) / (n - 1)) * 1.01;
    pts.forEach((p, i) => {
      if (Math.abs(i * 2 - (curveLength(pts) * 1) / (n - 1)) > reach) expect(out[i]).toEqual(p);
    });
    expect(reshapeText(pts, n - 1, [999, -50], 100, 100)[pts.length - 1]).toEqual([99, 0]);
  });
  it('is deterministic and computed from the original curve', () => {
    const pts = line();
    expect(reshapeText(pts, 1, [30, 55], 100, 100)).toEqual(reshapeText(pts, 1, [30, 55], 100, 100));
  });
  it('gives a curve the project file accepts', async () => {
    const w = generateWorld(params);
    const t = addText(notesOf(w), line())!;
    t.pts = reshapeText(t.pts, 2, [40, 70], w.params.width, w.params.height);
    const back = (await parseProject(JSON.stringify(await serializeProject(w)))).world;
    expect(back.notes?.texts[0].pts).toEqual(t.pts);
  });
});

describe('moving and deleting generated decorations', () => {
  const items = [
    { kind: 'windmill', x: 50, y: 40, variant: 0 },
    { kind: 'church', x: 70, y: 41, variant: 1 },
    { kind: 'ship', x: 90, y: 12, variant: 0 },
  ];
  it('drops deleted ones and moves moved ones, keeping where they were generated', () => {
    const n = emptyNotes();
    setDecor(n, 'windmill', 50, 40, [55, 44.26]);
    setDecor(n, 'ship', 90, 12, null);
    const out = applyDecor(items, n.decor);
    expect(out.map((d) => d.kind)).toEqual(['windmill', 'church']);
    expect(out[0]).toMatchObject({ x: 55, y: 44.3, ox: 50, oy: 40 });
    expect(out[1]).toMatchObject({ x: 70, y: 41, ox: 70, oy: 41 });
  });
  it('moves the same decoration again without piling up edits, and putting it back drops the edit', () => {
    const n = emptyNotes();
    setDecor(n, 'windmill', 50, 40, [55, 44]);
    setDecor(n, 'windmill', 50, 40, [60, 45]);
    expect(n.decor).toHaveLength(1);
    setDecor(n, 'windmill', 50, 40, [50, 40]);
    expect(n.decor).toHaveLength(0);
  });
  it('ignores a deletion whose decoration is no longer generated', () => {
    const n = emptyNotes();
    setDecor(n, 'tower', 10, 10, null);
    expect(applyDecor(items, n.decor, ['windmill', 'church', 'tower', 'ruin'])).toHaveLength(3);
  });
  it('still draws a moved decoration the generator stopped making, from the look kept with the move', () => {
    const n = emptyNotes();
    setDecor(n, 'church', 12, 13, [20, 21], { variant: 1 });
    setDecor(n, 'ship', 5, 6, [8, 9], { variant: 0, size: 6, flip: true });
    const land = applyDecor(items, n.decor, ['windmill', 'church', 'tower', 'ruin']);
    expect(land).toHaveLength(4);
    expect(land.find((d) => d.x === 20)).toMatchObject({ kind: 'church', y: 21, ox: 12, oy: 13, variant: 1 });
    const sea = applyDecor([] as { kind: string; x: number; y: number }[], n.decor, ['ship', 'serpent']);
    expect(sea).toEqual([{ kind: 'ship', x: 8, y: 9, variant: 0, size: 6, flip: true, ox: 5, oy: 6 }]);
    // Deleting it again removes it for good.
    setDecor(n, 'church', 12, 13, null);
    expect(applyDecor(items, n.decor, ['windmill', 'church', 'tower', 'ruin'])).toHaveLength(3);
  });
  it('is one undo step, survives the project file, and drops malformed edits and keeps moves dragged past the edge', async () => {
    const doc = new MapDoc(generateWorld(params));
    doc.begin();
    setDecor(notesOf(doc.world), 'church', 70, 41, [72, 43], { variant: 1 });
    expect(doc.commit('Move church', { kind: 'meta' })).toBe(true);
    doc.undo();
    expect(doc.world.notes?.decor ?? []).toHaveLength(0);
    doc.redo();
    expect(doc.world.notes?.decor).toEqual([{ kind: 'church', ox: 70, oy: 41, x: 72, y: 43, v: 1 }]);
    const o = JSON.parse(JSON.stringify(await serializeProject(doc.world)));
    o.notes.decor.push({ kind: 'dragon', ox: 1, oy: 1 }, { kind: 'ship', ox: 5, oy: 5, x: 9999, y: 1 }, { kind: 'ship', ox: -3, oy: 2 }, 7);
    const back = (await parseProject(JSON.stringify(o))).world;
    // A move dragged past the edge is kept at the edge; an unknown kind and an original spot off the map are dropped.
    expect(back.notes?.decor).toEqual([{ kind: 'church', ox: 70, oy: 41, x: 72, y: 43, v: 1 }, { kind: 'ship', ox: 5, oy: 5, x: params.width, y: 1 }]);
  });
});
