// PDFs in the browser: Mozilla's PDF.js, served by the server (public/vendor/pdfjs), loaded only when a PDF is shown.
import { readCachedBook } from './bookCache';
import { getToken } from '../../lib/storage';
import { fromBase64 } from './bytes';
import { localBookBytes } from './local';
import { pdfPicturesOf, wordsCover as drawWordsCover } from './pdfEngine';
import type { ShelfBook } from './store';

type Book = Pick<ShelfBook, 'id' | 'size' | 'local'>;

let loading: Promise<any> | null = null;
export function loadPdfjs(server: string): Promise<any> {
  const w = window as any;
  if (w.__pdfjsLib) return Promise.resolve(w.__pdfjsLib);
  loading ||= new Promise((resolve, reject) => {
    w.__pdfjsBase = server.replace(/\/$/, '');
    window.addEventListener('pdfjs-ready', () => (w.__pdfjsLib ? resolve(w.__pdfjsLib) : reject(new Error(w.__pdfjsError || "PDF reader couldn't load"))), { once: true });
    const s = document.createElement('script');
    s.type = 'module';
    // (The app's own files are under /app; the loader then imports PDF.js from the server.)
    s.src = '/pdfjs-loader.js';
    s.onerror = () => reject(new Error("PDF reader couldn't load"));
    document.head.append(s);
  });
  loading.catch(() => { loading = null; });
  return loading;
}
const options = (server: string) => ({ cMapUrl: `${server}/vendor/pdfjs/cmaps/`, cMapPacked: true, standardFontDataUrl: `${server}/vendor/pdfjs/standard_fonts/`, isEvalSupported: false });

/** A PDF on the shelf, read in parts (only what's shown is downloaded). */
export async function openShelfPdf(server: string, id: string, version?: string) {
  // (one kept in this browser for reading offline: from there, whole)
  const kept = version ? await readCachedBook(id, version) : null;
  if (kept) return openPdfBytes(server, kept, true);
  const lib = await loadPdfjs(server);
  const token = await getToken();
  return lib.getDocument({ url: `${server}/api/library/${id}/file`, httpHeaders: token ? { Authorization: `Bearer ${token}` } : {},
    disableAutoFetch: true, disableStream: true, rangeChunkSize: 262144, ...options(server) }).promise;
}
/** `own`: these bytes are no one else's (PDF.js takes them over; a copy of a big book's file is saved). */
export async function openPdfBytes(server: string, bytes: Uint8Array, own = false) {
  return (await loadPdfjs(server)).getDocument({ data: own ? bytes : bytes.slice(0), ...options(server) }).promise;
}

/** Draw one page into a canvas `width` CSS pixels wide (sharp on this screen). */
export async function drawPage(doc: any, n: number, canvas: HTMLCanvasElement, width: number) {
  const page = await doc.getPage(n);
  const vp1 = page.getViewport({ scale: 1 });
  const ratio = window.devicePixelRatio || 1;
  const vp = page.getViewport({ scale: (width / vp1.width) * ratio });
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  canvas.style.width = `${Math.round(vp.width / ratio)}px`;
  canvas.style.height = `${Math.round(vp.height / ratio)}px`;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: g, viewport: vp }).promise;
}

const toJpeg = (c: HTMLCanvasElement) =>
  new Promise<Uint8Array | null>((r) => c.toBlob(async (b) => r(b ? new Uint8Array(await b.arrayBuffer()) : null), 'image/jpeg', 0.85));

/** One page as a cover-sized JPEG. */
export async function pdfPageCover(doc: any, n = 1, width = 360): Promise<Uint8Array | null> {
  const page = await doc.getPage(n), vp1 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: width / vp1.width });
  const c = document.createElement('canvas');
  c.width = Math.round(vp.width);
  c.height = Math.min(Math.round(vp.height), Math.round(width * 2));
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp }).promise;
  return toJpeg(c);
}

export type PdfInfo = { title: string; authors: string[]; publisher: string; date: string; language: string; subjects: string[]; description: string; rights: string; made: string; pages: number };
export async function pdfInfo(doc: any): Promise<PdfInfo> {
  let info: any = {}, xmp: any = null;
  try { ({ info = {}, metadata: xmp } = await doc.getMetadata()); } catch { /* none */ }
  const x = (k: string) => { try { const v = xmp?.get(k); return Array.isArray(v) ? v.join(', ') : v || ''; } catch { return ''; } };
  const pdfDate = (d: string) => { const m = /^D:(\d{4})(\d{2})?(\d{2})?/.exec(d || ''); return m ? [m[1], m[2], m[3]].filter(Boolean).join('-') : ''; };
  return { title: info.Title || x('dc:title'), authors: [info.Author || x('dc:creator')].filter(Boolean), publisher: x('dc:publisher'),
    date: x('xmp:createdate')?.slice(0, 10) || pdfDate(info.CreationDate), language: x('dc:language') || info.Language || '',
    subjects: [info.Subject, info.Keywords].filter(Boolean), description: x('dc:description'), rights: x('dc:rights'),
    made: [info.Creator, info.Producer].filter(Boolean).join(' · '), pages: doc.numPages };
}

/** For a PDF being added: its first page as the cover, and its year. */
export async function pdfDetails(server: string, bytes: Uint8Array): Promise<{ cover: Uint8Array | null; date: string }> {
  try {
    const doc = await openPdfBytes(server, bytes);
    const cover = await pdfPageCover(doc).catch(() => null);
    const { date } = await pdfInfo(doc);
    doc.destroy();
    return { cover, date };
  } catch {
    return { cover: null, date: '' };
  }
}
/** A shelf PDF (one kept in this browser: from its storage). */
const openBook = async (server: string, b: Book) => (b.local ? openPdfBytes(server, await localBookBytes(b.id)) : openShelfPdf(server, b.id, (b as any).sha256 || `s${b.size}`));
/** A shelf PDF's first page as its cover, and its year (for one added without them). */
export async function pdfDetailsOnShelf(server: string, b: Book): Promise<{ cover: Uint8Array | null; date: string }> {
  try {
    const doc = await openBook(server, b);
    try { return { cover: await pdfPageCover(doc).catch(() => null), date: (await pdfInfo(doc)).date }; } finally { doc.destroy(); }
  } catch { return { cover: null, date: '' }; }
}
/** A shelf PDF's details (Book info), and its first pages as covers to choose from. */
export async function shelfPdfInfo(server: string, b: Book) {
  const doc = await openBook(server, b);
  try { return await pdfInfo(doc); } finally { doc.destroy(); }
}
export async function shelfPdfPages(server: string, b: Book, count = 12): Promise<{ label: number; jpeg: Uint8Array }[]> {
  const doc = await openBook(server, b);
  const out: { label: number; jpeg: Uint8Array }[] = [];
  try {
    for (let n = 1; n <= Math.min(doc.numPages, count); n++) {
      const jpeg = await pdfPageCover(doc, n, 240).catch(() => null);
      if (jpeg) out.push({ label: n, jpeg });
    }
  } finally { doc.destroy(); }
  return out;
}
/** The pictures in a shelf PDF's first pages (photos and drawings, not its text). */
export async function shelfPdfPictures(server: string, b: Book): Promise<{ label: number; jpeg: Uint8Array }[]> {
  const lib = await loadPdfjs(server), doc = await openBook(server, b);
  try { return (await pdfPicturesOf(lib, doc)).map((p) => ({ label: p.page, jpeg: fromBase64(p.uri.replace(/^data:[^,]*,/, '')) })); } finally { doc.destroy(); }
}
/** A cover made from a page's words (its heading, then its opening lines), as a JPEG. */
export async function wordsCover(heading: string, text: string): Promise<Uint8Array | null> {
  try { return fromBase64(drawWordsCover(heading, text).replace(/^data:[^,]*,/, '')); } catch { return null; }
}
export function PdfWorkerHost(_: { server: string }) { return null; }
export const PDF_IN_APP = true;
