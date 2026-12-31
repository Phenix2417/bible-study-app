// A shelf PDF in the browser: PDF.js and the shared page view (pdfEngine.js) right in the page — the same view the
// phones show in a WebView (see PdfView.tsx for the messages and controls). Read in parts: only what's shown is
// downloaded; a book kept in this browser only is read from its storage.
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import { useColors } from '../../theme';
import { localBookBytes } from './local';
import { createPdfEngine, pdfEngineCss, type PdfEngine } from './pdfEngine';
import { loadPdfjs, openPdfBytes, openShelfPdf } from './pdfTools.web';
import type { PdfViewProps } from './PdfView';

export type { PdfControls, PdfViewProps } from './PdfView';

export default function PdfView({ server, book, start, trim, flows, words, onMessage, onReady, onError }: PdfViewProps) {
  const c = useColors();
  const host = useRef<any>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const onMsg = useRef(onMessage);
  onMsg.current = onMessage;

  useEffect(() => {
    const el: HTMLElement | null = host.current;
    if (!el) return;
    let live = true, engine: PdfEngine | null = null, doc: any = null;
    let style = document.getElementById('pdf-engine-css') as HTMLStyleElement | null;
    if (!style) { style = document.createElement('style'); style.id = 'pdf-engine-css'; document.head.append(style); }
    style.textContent = pdfEngineCss(c);
    const root = document.createElement('div');
    root.style.cssText = 'position:absolute;inset:0;display:flex';
    el.append(root);
    (async () => {
      const lib = await loadPdfjs(server);
      doc = book.local ? await openPdfBytes(server, await localBookBytes(book.id)) : await openShelfPdf(server, book.id, book.sha256 || `s${book.size}`);
      if (!live) { doc.destroy(); return; }
      engine = createPdfEngine({ root, lib, doc, start: Math.max(1, start), post: (m) => live && onMsg.current(m),
        opts: { trim, flows, tr: (s) => words?.[s] || s } });
      await engine.ready;
      if (!live) return;
      setBusy(false);
      const e = engine;
      onReady?.({ pages: e.pages, cmd: (fn, ...args) => { const f = (e as any)[fn]; if (typeof f === 'function') f.apply(e, args); } });
    })().catch((e: any) => { const m = e?.message || String(e); if (live) { setError(m); setBusy(false); onError?.(m); } });
    return () => { live = false; engine?.destroy(); doc?.destroy(); root.remove(); };
  }, [server, book.id, c.scheme]);

  return (
    <View style={{ flex: 1 }}>
      <View ref={host} style={{ flex: 1, position: 'relative', overflow: 'hidden' }} />
      {error ? <Text style={{ color: c.danger, padding: 20, position: 'absolute' }}>{error}</Text> : null}
      {busy && !error ? <ActivityIndicator color={c.primary} style={{ position: 'absolute', top: 40, alignSelf: 'center' }} /> : null}
    </View>
  );
}
