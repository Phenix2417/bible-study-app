// A shelf PDF in the browser: its pages drawn by PDF.js, one page to a screen, fitted to its width (read in parts: only
// the pages shown are downloaded).
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import { useColors } from '../../theme';
import { drawPage, openShelfPdf } from './pdfTools.web';
import type { PdfViewProps } from './PdfView';

export default function PdfView({ server, bookId, start, onPage, onReady, onError }: PdfViewProps) {
  const c = useColors();
  const host = useRef<any>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const doc = useRef<any>(null);
  const [n, setN] = useState(Math.max(1, start));
  const [pages, setPages] = useState(0);
  const [width, setWidth] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    openShelfPdf(server, bookId).then((d: any) => {
      if (!live) { d.destroy(); return; }
      doc.current = d;
      setPages(d.numPages);
      setN((x) => Math.min(x, d.numPages));
      onReady?.({ pages: d.numPages, goTo: (p) => setN(Math.max(1, Math.min(d.numPages, p))) });
    }).catch((e: any) => { const m = e?.message || String(e); setError(m); onError?.(m); });
    return () => { live = false; doc.current?.destroy(); doc.current = null; };
  }, [server, bookId]);

  useEffect(() => {
    const el: HTMLElement | null = host.current;
    if (!el || canvas.current) return;
    const cv = document.createElement('canvas');
    cv.style.display = 'block';
    cv.style.margin = '0 auto';
    cv.style.boxShadow = '0 1px 6px rgba(0,0,0,0.25)';
    el.appendChild(cv);
    canvas.current = cv;
  });

  useEffect(() => {
    if (!doc.current || !canvas.current || !width || !pages) return;
    let live = true;
    setBusy(true);
    drawPage(doc.current, n, canvas.current, Math.min(width, 900)).catch(() => {}).finally(() => live && setBusy(false));
    onPage?.(n, pages);
    return () => { live = false; };
  }, [n, pages, width]);

  return (
    <View style={{ flex: 1 }} onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width) - 16)}>
      {error ? <Text style={{ color: c.danger, padding: 20 }}>{error}</Text> : null}
      <View ref={host} style={{ padding: 8 }} />
      {busy && !error ? <ActivityIndicator color={c.primary} style={{ position: 'absolute', top: 40, alignSelf: 'center' }} /> : null}
    </View>
  );
}
