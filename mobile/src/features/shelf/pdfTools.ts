// PDFs (and drawn covers) on phones: the app itself can't read a PDF or draw on a canvas, so a hidden WebView does it
// (PdfWorkerHost, put once on the shelf screen: PDF.js and pdfEngine.js's tools). Jobs go to it one at a time; each
// gives what the browser's version (pdfTools.web.ts) gives.
import { createElement, useEffect, useRef, type ComponentType } from 'react';
import { View } from 'react-native';
import { WebView as RNWebView } from 'react-native-webview';

import { getToken } from '../../lib/storage';
import { base64, fromBase64 } from './bytes';
import { readLocalRange } from './local';
import { hasCachedBook, readCachedRange } from './bookCache';
import { pdfWorkerHtml, type PdfSource } from './pdfPage';
import type { ShelfBook } from './store';

export type PdfInfo = { title: string; authors: string[]; publisher: string; date: string; language: string; subjects: string[]; description: string; rights: string; made: string; pages: number };

const WebView = RNWebView as unknown as ComponentType<any>;
type Job = { id: number; kind: string; args: any; book: string | null; resolve: (v: any) => void; reject: (e: Error) => void };
const queue: Job[] = [];
let running: Job | null = null;
let host: { run: (js: string) => void; server: string } | null = null;
let ready = false;
let lastId = 0;

const next = () => {
  if (running || !host || !ready) return;
  running = queue.shift() || null;
  if (running) host.run(`window.job(${running.id}, ${JSON.stringify(running.kind)}, ${JSON.stringify(running.args)})`);
};
function job<T>(kind: string, args: any, book: string | null = null): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = ++lastId;
    queue.push({ id, kind, args, book, resolve, reject });
    next();
    // (No helper on screen: give up after a while.)
    setTimeout(() => { const i = queue.findIndex((j) => j.id === id); if (i >= 0 && (!host || !ready)) { queue.splice(i, 1); reject(new Error("PDFs can't be read here just now")); } }, 20000);
  });
}
// (Books read from a file on this phone: those kept on it only, and those downloaded for reading offline.)
const keptVersion = new Map<string, string>();
const sourceOf = async (b: Pick<ShelfBook, 'id' | 'size' | 'local'> & { sha256?: string | null }): Promise<PdfSource> => {
  if (b.local) return { length: b.size };
  const version = b.sha256 || `s${b.size}`;
  if (await hasCachedBook(b.id, version)) { keptVersion.set(b.id, version); return { length: b.size }; }
  return { url: `/api/library/${b.id}/file`, token: await getToken() };
};
const rangeOf = (id: string, begin: number, end: number) => {
  const v = keptVersion.get(id);
  return v ? readCachedRange(id, v, begin, end) : readLocalRange(id, begin, end);
};
const jpeg = (uri: string) => fromBase64(uri.replace(/^data:[^,]*,/, ''));

/** The hidden helper. Put once on a screen that stays (the shelf). */
export function PdfWorkerHost({ server }: { server: string }) {
  const web = useRef<any>(null);
  useEffect(() => {
    host = { server, run: (js) => web.current?.injectJavaScript(`${js}; true;`) };
    ready = false;
    return () => { host = null; ready = false; };
  }, [server]);
  const onMessage = async (e: { nativeEvent: { data: string } }) => {
    let m: any;
    try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (m.type === 'ready') { ready = true; next(); return; }
    if (m.type === 'range') {
      // (a book kept on this phone: the part PDF.js asked for)
      const b = running?.book;
      try { host?.run(`window.bytes(${m.id}, ${JSON.stringify(base64(await rangeOf(b || '', m.begin, m.end)))})`); }
      catch (err: any) { host?.run(`window.bytes(${m.id}, '', ${JSON.stringify(String(err?.message || err))})`); }
      return;
    }
    if (m.type === 'error') { for (const j of [running, ...queue.splice(0)]) j?.reject(new Error(m.message)); running = null; return; }
    if (m.type === 'job' && running && m.id === running.id) {
      const j = running;
      running = null;
      if (m.ok) j.resolve(m.result); else j.reject(new Error(m.error));
      next();
    }
  };
  return createElement(View, { pointerEvents: 'none', style: { position: 'absolute', width: 2, height: 2, opacity: 0, left: -10, top: -10 } },
    createElement(WebView, { ref: web, originWhitelist: ['*'], source: { html: pdfWorkerHtml(server), baseUrl: server }, cacheMode: 'LOAD_CACHE_ELSE_NETWORK', javaScriptEnabled: true, onMessage }));
}

/** For a PDF being added: (on a phone, read once it's on the shelf — see pdfDetailsOnShelf). */
export async function pdfDetails(_server: string, _bytes: Uint8Array): Promise<{ cover: Uint8Array | null; date: string }> {
  return { cover: null, date: '' };
}
/** A shelf PDF's first page as its cover, and its year. */
export async function pdfDetailsOnShelf(_server: string, b: Pick<ShelfBook, 'id' | 'size' | 'local'>): Promise<{ cover: Uint8Array | null; date: string }> {
  try {
    const r = await job<{ uri: string; info: PdfInfo }>('cover', { src: await sourceOf(b) }, b.id);
    return { cover: jpeg(r.uri), date: r.info?.date || '' };
  } catch { return { cover: null, date: '' }; }
}
export async function shelfPdfInfo(_server: string, b: Pick<ShelfBook, 'id' | 'size' | 'local'>): Promise<PdfInfo | null> {
  return job<PdfInfo>('info', { src: await sourceOf(b) }, b.id);
}
export async function shelfPdfPages(_server: string, b: Pick<ShelfBook, 'id' | 'size' | 'local'>, count = 12): Promise<{ label: number; jpeg: Uint8Array }[]> {
  const r = await job<{ page: number; uri: string }[]>('pages', { src: await sourceOf(b), count }, b.id);
  return r.map((p) => ({ label: p.page, jpeg: jpeg(p.uri) }));
}
export async function shelfPdfPictures(_server: string, b: Pick<ShelfBook, 'id' | 'size' | 'local'>): Promise<{ label: number; jpeg: Uint8Array }[]> {
  const r = await job<{ page: number; uri: string }[]>('pictures', { src: await sourceOf(b) }, b.id);
  return r.map((p) => ({ label: p.page, jpeg: jpeg(p.uri) }));
}
/** A cover made from a page's words (its heading, then its opening lines), as a JPEG. */
export async function wordsCover(heading: string, text: string): Promise<Uint8Array | null> {
  try { return jpeg(await job<string>('words', { heading, text })); } catch { return null; }
}
export const PDF_IN_APP = true;
