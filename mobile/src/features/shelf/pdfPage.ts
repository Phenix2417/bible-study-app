// The page a phone's WebView shows for PDFs: PDF.js from the Bible Study server, and the shared page view
// (pdfEngine.js, inline as pdfEngineSource.ts). Two kinds: the reader ('view'), and a hidden helper ('worker') that
// reads a PDF's details, draws pages as covers, and makes covers from a page's words for the rest of the app.
//
// The PDF is read in parts (only what's shown is downloaded): from the server with the sign-in token (as the browser
// does), or — a book kept on this phone only — through the app, which hands it the bytes asked for (`range` messages).
import { pdfEngineCss } from './pdfEngine';
import ENGINE from './pdfEngineSource';

export type PdfSource = { url: string; token: string | null } | { length: number };

type Colours = { surface: string; primary: string; onPrimary: string; card: string; handle: string; scheme: string };

const head = (server: string, bg: string) => `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>html,body{margin:0;height:100%;background:${bg};overflow:hidden}#root{position:absolute;inset:0;display:flex}
#e{font:15px system-ui;color:#b3261e;padding:20px;position:absolute;top:0}</style></head><body><div id="root"></div><div id="e"></div>
<script>${ENGINE}</script>
<script>
window.S = ${JSON.stringify(server.replace(/\/$/, ''))};
window.post = (m) => window.ReactNativeWebView.postMessage(JSON.stringify(m));
window.onerror = (m) => post({ type: 'log', text: String(m) });
// Bytes handed over by the app (a book kept on the phone): asked for by range, answered in base64.
const waiting = new Map(); let ask = 0;
window.bytes = (id, b64, err) => { const w = waiting.get(id); if (!w) return; waiting.delete(id); if (err) w.reject(new Error(err)); else { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); w.resolve(u); } };
window.askBytes = (begin, end) => new Promise((resolve, reject) => { const id = ++ask; waiting.set(id, { resolve, reject }); post({ type: 'range', id, begin, end }); });
</script>`;

const openDoc = `
const lib = await import(S + '/vendor/pdfjs/pdf.min.mjs');
lib.GlobalWorkerOptions.workerSrc = S + '/vendor/pdfjs/pdf.worker.min.mjs';
const OPTS = { cMapUrl: S + '/vendor/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: S + '/vendor/pdfjs/standard_fonts/', isEvalSupported: false };
window.openDoc = async (src) => {
  if (src.url) return lib.getDocument({ url: S + src.url, httpHeaders: src.token ? { Authorization: 'Bearer ' + src.token } : {}, disableAutoFetch: true, disableStream: true, rangeChunkSize: 262144, ...OPTS }).promise;
  // (kept on the phone: PDF.js asks for parts, the app reads them from the file)
  const first = await askBytes(0, Math.min(src.length, 262144));
  const range = new lib.PDFDataRangeTransport(src.length, first);
  range.requestDataRange = (begin, end) => askBytes(begin, end).then((u) => range.onDataRange(begin, u)).catch(() => {});
  return lib.getDocument({ range, rangeChunkSize: 262144, disableAutoFetch: true, ...OPTS }).promise;
};
window.lib = lib;`;

/** The reader's page. opts: what the engine starts with (trim, flows, words in the interface language). */
export function pdfViewHtml(server: string, src: PdfSource, start: number, c: Colours, opts: Record<string, unknown>) {
  return `${head(server, c.surface)}
<style>${pdfEngineCss(c)}</style>
<script type="module">
try {
  ${openDoc}
  const doc = await openDoc(${JSON.stringify(src)});
  const words = ${JSON.stringify(opts.words || {})};
  const engine = createPdfEngine({ root: document.getElementById('root'), lib, doc, start: ${Number(start) | 0}, post,
    opts: { ...${JSON.stringify({ ...opts, words: undefined })}, tr: (s) => words[s] || s } });
  window.engine = engine;
  window.cmd = (m) => { const f = engine[m.fn]; if (typeof f === 'function') f.apply(engine, m.args || []); };
} catch (e) { document.getElementById('e').textContent = String(e && e.message || e); post({ type: 'error', message: String(e && e.message || e) }); }
</script></body></html>`;
}

/** The hidden helper's page: jobs come in (window.job), answers go out ({ type: 'job', id, ok, result }). */
export function pdfWorkerHtml(server: string) {
  return `${head(server, '#fff')}
<script type="module">
try {
  ${openDoc}
  const run = {
    async info(a) { const doc = await openDoc(a.src); try { return await pdfInfoOf(doc); } finally { doc.destroy(); } },
    async pages(a) {
      const doc = await openDoc(a.src), out = [];
      try { for (let n = 1; n <= Math.min(doc.numPages, a.count || 12); n++) { try { out.push({ page: n, uri: await pdfPageJpeg(doc, n, a.width || 240) }); } catch {} } } finally { doc.destroy(); }
      return out;
    },
    async pictures(a) { const doc = await openDoc(a.src); try { return await pdfPicturesOf(lib, doc); } finally { doc.destroy(); } },
    async cover(a) { const doc = await openDoc(a.src); try { return { uri: await pdfPageJpeg(doc, 1, 360), info: await pdfInfoOf(doc) }; } finally { doc.destroy(); } },
    async words(a) { return wordsCover(a.heading, a.text); },
  };
  window.job = (id, kind, args) => run[kind](args).then((result) => post({ type: 'job', id, ok: true, result }), (e) => post({ type: 'job', id, ok: false, error: String(e && e.message || e) }));
  post({ type: 'ready' });
} catch (e) { post({ type: 'error', message: String(e && e.message || e) }); }
</script></body></html>`;
}
