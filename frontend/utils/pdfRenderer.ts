/**
 * pdfRenderer.ts — PDF.js client-side page rendering utility.
 *
 * Client-only: import dynamically wherever needed.
 *   const { renderPageToDataUrl } = await import('@/utils/pdfRenderer');
 *
 * Caches the PDFDocumentProxy so repeated page renders in the same
 * presentation session do not re-download the document.
 */

import type { PDFDocumentProxy } from 'pdfjs-dist';

// ─── Singletons ───────────────────────────────────────────────────────────────

let _lib: typeof import('pdfjs-dist') | null = null;
let _doc: PDFDocumentProxy | null = null;
let _docUrl: string | null = null;
const _thumbs = new Map<number, string>();

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function getLib(): Promise<typeof import('pdfjs-dist')> {
  if (_lib) return _lib;
  const lib = await import('pdfjs-dist');
  // Point to CDN worker so no bundler special-casing is needed.
  // unpkg.com serves the .mjs worker for pdfjs v4.
  lib.GlobalWorkerOptions.workerSrc =
    `https://unpkg.com/pdfjs-dist@${lib.version}/build/pdf.worker.min.mjs`;
  _lib = lib;
  return lib;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Loads (or returns cached) PDFDocumentProxy for the given URL.
 */
export async function loadPdf(url: string): Promise<PDFDocumentProxy> {
  if (_doc && _docUrl === url) return _doc;

  // Destroy previous to release off-thread memory
  await _doc?.destroy().catch(() => {});
  _doc    = null;
  _docUrl = null;
  _thumbs.clear();

  const lib = await getLib();
  _doc    = await lib.getDocument({ url, withCredentials: false }).promise;
  _docUrl = url;
  return _doc;
}

/**
 * Renders page `pageNum` (1-indexed) to a PNG dataURL at the given scale.
 * Uses scale=2.0 for sharp HiDPI output suitable as a canvas background.
 */
export async function renderPageToDataUrl(
  url: string,
  pageNum: number,
  scale = 2.0,
): Promise<string> {
  const doc      = await loadPdf(url);
  const page     = await doc.getPage(pageNum);
  const viewport = page.getViewport({ scale });

  const offscreen = document.createElement('canvas');
  offscreen.width  = Math.floor(viewport.width);
  offscreen.height = Math.floor(viewport.height);

  const ctx = offscreen.getContext('2d')!;
  await page.render({ canvasContext: ctx as any, viewport }).promise;
  page.cleanup();

  return offscreen.toDataURL('image/png');
}

/**
 * Returns a cached low-resolution (scale=0.3) thumbnail dataURL.
 */
export async function renderThumbnail(url: string, pageNum: number): Promise<string> {
  if (_thumbs.has(pageNum)) return _thumbs.get(pageNum)!;
  const dataUrl = await renderPageToDataUrl(url, pageNum, 0.3);
  _thumbs.set(pageNum, dataUrl);
  return dataUrl;
}

/**
 * Returns the total page count for the given PDF URL.
 */
export async function getTotalPages(url: string): Promise<number> {
  const doc = await loadPdf(url);
  return doc.numPages;
}

/**
 * Releases the cached document and thumbnail data.
 * Call when the presentation ends to free memory.
 */
export function clearPdfCache(): void {
  _doc?.destroy().catch(() => {});
  _doc    = null;
  _docUrl = null;
  _thumbs.clear();
}
