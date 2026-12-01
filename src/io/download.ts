/** Offer a Blob as a file download. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  // Revoke later: some browsers cancel the download if the URL disappears immediately.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** "Lands of Saedor" → "lands-of-saedor" (ASCII only, safe for any filesystem). */
export function slug(text: string, fallback = 'fantasy-map'): string {
  const s = text
    .normalize('NFKD')
    .replace(/[^\x00-\x7f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return s || fallback;
}
