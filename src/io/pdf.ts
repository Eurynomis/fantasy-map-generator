/**
 * Printing: where the map goes on a sheet of paper, and a one-page PDF that
 * holds it as a JPEG. The PDF is written by hand (it is a few hundred bytes of
 * text around the image), so no library is needed.
 */

/** ISO paper sizes in mm, portrait. */
export const PAPER = {
  A4: [210, 297],
  A3: [297, 420],
  A2: [420, 594],
} as const;
export type Paper = keyof typeof PAPER;
export type Orientation = 'portrait' | 'landscape';

export const MM_PER_INCH = 25.4;
const PT_PER_MM = 72 / MM_PER_INCH;

export interface PrintLayout {
  paper: Paper;
  orientation: Orientation;
  /** The sheet, in mm and in pixels at `dpi`. */
  pageW: number;
  pageH: number;
  /** The map's place on the sheet, mm from the top-left corner. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The map picture's size in pixels at `dpi`. */
  pxW: number;
  pxH: number;
  dpi: number;
}

/**
 * The biggest the map can be on the sheet inside the margin, keeping its
 * shape, centred. `mapW` × `mapH` is the map's size in any unit (cells).
 */
export function printLayout(paper: Paper, orientation: Orientation, marginMm: number, mapW: number, mapH: number, dpi = 300): PrintLayout {
  const [a, b] = PAPER[paper];
  const pageW = orientation === 'landscape' ? b : a;
  const pageH = orientation === 'landscape' ? a : b;
  const m = Math.max(0, Math.min(marginMm, Math.min(pageW, pageH) / 4));
  const k = Math.min((pageW - 2 * m) / mapW, (pageH - 2 * m) / mapH);
  const w = mapW * k;
  const h = mapH * k;
  return {
    paper,
    orientation,
    pageW,
    pageH,
    x: (pageW - w) / 2,
    y: (pageH - h) / 2,
    w,
    h,
    pxW: Math.round((w / MM_PER_INCH) * dpi),
    pxH: Math.round((h / MM_PER_INCH) * dpi),
    dpi,
  };
}

/** The orientation that prints a map of this shape bigger. */
export function bestOrientation(mapW: number, mapH: number): Orientation {
  return mapW >= mapH ? 'landscape' : 'portrait';
}

const enc = new TextEncoder();

/** A PDF text string: plain ASCII in (…), anything else as UTF-16 in <FEFF…>. */
export function pdfString(s: string): string {
  if (/^[\x20-\x7e]*$/.test(s)) return `(${s.replace(/[\\()]/g, (c) => `\\${c}`)})`;
  let hex = 'FEFF';
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${hex}>`;
}

const num = (n: number) => (Math.round(n * 100) / 100).toString();

export interface PdfImage {
  /** JPEG file bytes. */
  jpeg: Uint8Array;
  width: number;
  height: number;
}

/**
 * A one-page PDF (`pageW` × `pageH` mm) with the JPEG drawn at (x, y, w, h)
 * mm from the top-left corner.
 */
export function buildPdf(o: { pageW: number; pageH: number; image: PdfImage; x: number; y: number; w: number; h: number; title?: string; date?: Date }): Uint8Array {
  const W = o.pageW * PT_PER_MM;
  const H = o.pageH * PT_PER_MM;
  const iw = o.w * PT_PER_MM;
  const ih = o.h * PT_PER_MM;
  const ix = o.x * PT_PER_MM;
  // PDF measures up from the bottom of the page.
  const iy = H - (o.y + o.h) * PT_PER_MM;
  const content = `q\n${num(iw)} 0 0 ${num(ih)} ${num(ix)} ${num(iy)} cm\n/Im0 Do\nQ\n`;
  const d = o.date ?? new Date();
  const p2 = (n: number) => String(n).padStart(2, '0');
  const stamp = `D:${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}Z`;

  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (b: Uint8Array | string) => {
    const u = typeof b === 'string' ? enc.encode(b) : b;
    parts.push(u);
    size += u.length;
  };
  const obj = (n: number, body: string | (() => void)) => {
    offsets[n] = size;
    push(`${n} 0 obj\n`);
    if (typeof body === 'string') push(body);
    else body();
    push('\nendobj\n');
  };

  // The binary comment tells file tools the PDF holds binary data.
  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(W)} ${num(H)}] /Resources << /XObject << /Im0 4 0 R >> /ProcSet [/PDF /ImageC] >> /Contents 5 0 R >>`);
  obj(4, () => {
    push(`<< /Type /XObject /Subtype /Image /Width ${o.image.width} /Height ${o.image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${o.image.jpeg.length} >>\nstream\n`);
    push(o.image.jpeg);
    push('\nendstream');
  });
  obj(5, `<< /Length ${enc.encode(content).length} >>\nstream\n${content}endstream`);
  obj(6, `<< /Title ${pdfString(o.title ?? 'Map')} /Producer (Fantasy Map Generator) /CreationDate (${stamp}) >>`);
  const xref = size;
  let table = `xref\n0 7\n0000000000 65535 f \n`;
  for (let n = 1; n <= 6; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
