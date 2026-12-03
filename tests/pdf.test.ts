import { describe, expect, it } from 'vitest';
import { bestOrientation, buildPdf, pdfString, printLayout } from '../src/io/pdf';

const dec = new TextDecoder('latin1');

describe('print layout', () => {
  it('has the ISO sheet sizes at 300 dpi', () => {
    // A full A4 sheet at 300 dpi is the well-known 2480 × 3508 px.
    const a4 = printLayout('A4', 'portrait', 0, 210, 297);
    expect([a4.pxW, a4.pxH]).toEqual([2480, 3508]);
    const a3 = printLayout('A3', 'landscape', 0, 420, 297);
    expect([a3.pageW, a3.pageH]).toEqual([420, 297]);
    expect([a3.pxW, a3.pxH]).toEqual([4961, 3508]);
    const a2 = printLayout('A2', 'portrait', 0, 420, 594);
    expect([a2.pxW, a2.pxH]).toEqual([4961, 7016]);
  });

  it('fits the map inside the margin, keeps its shape and centres it', () => {
    for (const paper of ['A4', 'A3', 'A2'] as const)
      for (const orientation of ['portrait', 'landscape'] as const)
        for (const margin of [0, 10, 20]) {
          const L = printLayout(paper, orientation, margin, 576, 384);
          expect(L.w / L.h).toBeCloseTo(576 / 384, 6);
          expect(L.x).toBeGreaterThanOrEqual(margin - 1e-9);
          expect(L.y).toBeGreaterThanOrEqual(margin - 1e-9);
          expect(L.x + L.w).toBeLessThanOrEqual(L.pageW - margin + 1e-9);
          expect(L.y + L.h).toBeLessThanOrEqual(L.pageH - margin + 1e-9);
          expect(L.x).toBeCloseTo(L.pageW - L.x - L.w, 9);
          expect(L.y).toBeCloseTo(L.pageH - L.y - L.h, 9);
          // Touches the margin on one side: as big as it can be.
          expect(Math.min(L.x, L.y)).toBeCloseTo(margin, 9);
          expect(L.pxW).toBe(Math.round((L.w / 25.4) * 300));
        }
  });

  it('prints a wide map bigger in landscape', () => {
    expect(bestOrientation(576, 384)).toBe('landscape');
    expect(bestOrientation(300, 500)).toBe('portrait');
    const land = printLayout('A4', 'landscape', 10, 576, 384);
    const port = printLayout('A4', 'portrait', 10, 576, 384);
    expect(land.w * land.h).toBeGreaterThan(port.w * port.h);
    expect(land.w).toBeCloseTo(277, 6);
  });
});

describe('the PDF', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0x0a, 0x65, 0x6e, 0x64, 0xff, 0xd9]);
  const L = printLayout('A4', 'landscape', 10, 576, 384);
  const bytes = buildPdf({ pageW: L.pageW, pageH: L.pageH, x: L.x, y: L.y, w: L.w, h: L.h, image: { jpeg, width: 3272, height: 2181 }, title: 'Mappa Ærthe', date: new Date(Date.UTC(2026, 11, 3, 4, 5, 6)) });
  const text = dec.decode(bytes);

  it('is a PDF file with one A4 landscape page', () => {
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(bytes[9]).toBe(0x25);
    expect(bytes[10]).toBeGreaterThan(127);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('/Count 1');
    // 297 × 210 mm in points.
    expect(text).toContain('/MediaBox [0 0 841.89 595.28]');
  });

  it('holds the JPEG byte for byte, with its size and filter', () => {
    expect(text).toContain('/Width 3272 /Height 2181');
    expect(text).toContain('/Filter /DCTDecode');
    expect(text).toContain(`/Length ${jpeg.length} >>`);
    const at = text.indexOf('stream\n', text.indexOf('/DCTDecode')) + 'stream\n'.length;
    expect([...bytes.slice(at, at + jpeg.length)]).toEqual([...jpeg]);
  });

  it('places the image at the map’s spot (PDF measures from the bottom)', () => {
    const k = 72 / 25.4;
    const m = text.match(/q\n([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm\n\/Im0 Do\nQ/);
    expect(m).toBeTruthy();
    const [w, h, x, y] = m!.slice(1).map(Number);
    expect(w).toBeCloseTo(L.w * k, 1);
    expect(h).toBeCloseTo(L.h * k, 1);
    expect(x).toBeCloseTo(L.x * k, 1);
    expect(y).toBeCloseTo((L.pageH - L.y - L.h) * k, 1);
    // Off centre: 20 mm from the top of an A4 sheet, 50 mm tall, so 227 mm up from the bottom.
    const off = dec.decode(buildPdf({ pageW: 210, pageH: 297, x: 10, y: 20, w: 100, h: 50, image: { jpeg, width: 10, height: 5 } }));
    const m2 = off.match(/q\n([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm/)!;
    expect(Number(m2[3])).toBeCloseTo(10 * k, 1);
    expect(Number(m2[4])).toBeCloseTo(227 * k, 1);
  });

  it('has a cross-reference table that points at every object', () => {
    const start = Number(text.match(/startxref\n(\d+)\n%%EOF/)![1]);
    expect(text.slice(start, start + 4)).toBe('xref');
    const rows = text.slice(start).split('\n').slice(3, 9);
    rows.forEach((row, i) => {
      const off = Number(row.slice(0, 10));
      expect(text.slice(off, off + 8)).toBe(`${i + 1} 0 obj\n`);
    });
    const contentLen = Number(text.match(/5 0 obj\n<< \/Length (\d+) >>/)![1]);
    const cs = text.indexOf('stream\n', text.indexOf('5 0 obj')) + 7;
    expect(text.slice(cs + contentLen, cs + contentLen + 9)).toBe('endstream');
  });

  it('writes the title, in UTF-16 when it is not plain ASCII', () => {
    expect(pdfString('My (map)')).toBe('(My \\(map\\))');
    expect(pdfString('Ærthe')).toBe('<FEFF00C60072007400680065>');
    expect(text).toContain('/Title <FEFF');
    expect(text).toContain('/CreationDate (D:20261203040506Z)');
  });
});
