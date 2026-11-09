// A shelf PDF on a phone: PDF.js (served by the Bible Study server) draws its pages inside a WebView, one page to a
// screen, fitted to its width; pinch to zoom. The book is fetched once through a short-lived link the server gives
// (/api/library/:id/link), so the WebView needs no sign-in token.
import { useEffect, useRef, useState, type ComponentType } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { WebView as RNWebView } from 'react-native-webview';

import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';

// (react-native-webview's class typings don't fit React 19's yet.)
const WebView = RNWebView as unknown as ComponentType<any>;

export type PdfControls = { pages: number; goTo: (n: number) => void };
export type PdfViewProps = {
  server: string; bookId: string; start: number;
  onPage?: (n: number, pages: number) => void; onReady?: (c: PdfControls) => void; onError?: (message: string) => void;
};

const page = (server: string, file: string, start: number, dark: boolean) => `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=4">
<style>html,body{margin:0;background:${dark ? '#1a201f' : '#e6eeeb'};}#c{display:block;margin:8px auto;background:#fff;box-shadow:0 1px 6px rgba(0,0,0,.25)}
#e{font:15px system-ui;color:#b3261e;padding:20px}</style></head><body><canvas id="c"></canvas><div id="e"></div>
<script type="module">
const S = ${JSON.stringify(server)}, post = (m) => window.ReactNativeWebView.postMessage(JSON.stringify(m));
try {
  const lib = await import(S + '/vendor/pdfjs/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc = S + '/vendor/pdfjs/pdf.worker.min.mjs';
  const doc = await lib.getDocument({ url: S + ${JSON.stringify(file)}, disableRange: true, disableStream: true, isEvalSupported: false,
    cMapUrl: S + '/vendor/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: S + '/vendor/pdfjs/standard_fonts/' }).promise;
  let n = Math.min(${start}, doc.numPages), task = null;
  const cv = document.getElementById('c');
  const draw = async () => {
    const p = await doc.getPage(n), vp1 = p.getViewport({ scale: 1 }), r = window.devicePixelRatio || 1;
    const w = document.documentElement.clientWidth - 16, vp = p.getViewport({ scale: (w / vp1.width) * r });
    task?.cancel();
    cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
    cv.style.width = Math.round(vp.width / r) + 'px'; cv.style.height = Math.round(vp.height / r) + 'px';
    task = p.render({ canvasContext: cv.getContext('2d'), viewport: vp });
    await task.promise.catch(() => {});
    window.scrollTo(0, 0);
    post({ type: 'page', n, pages: doc.numPages });
  };
  window.goTo = (k) => { n = Math.max(1, Math.min(doc.numPages, k)); draw(); };
  post({ type: 'ready', pages: doc.numPages });
  draw();
} catch (e) { document.getElementById('e').textContent = String(e && e.message || e); post({ type: 'error', message: String(e && e.message || e) }); }
</script></body></html>`;

export default function PdfView({ server, bookId, start, onPage, onReady, onError }: PdfViewProps) {
  const c = useColors();
  const { api } = useApp();
  const web = useRef<any>(null);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<{ url: string }>('POST', `/api/library/${bookId}/link`).then((r) => setLink(r.url)).catch((e) => { setError(e.message); onError?.(e.message); });
  }, [bookId]);
  if (error) return <Text style={{ color: c.danger, padding: 20 }}>{error}</Text>;
  if (!link) return <ActivityIndicator color={c.primary} style={{ marginTop: 40 }} />;
  return (
    <View style={{ flex: 1 }}>
      <WebView
        ref={web}
        originWhitelist={['*']}
        source={{ html: page(server, link, Math.max(1, start), c.scheme === 'dark'), baseUrl: server }}
        javaScriptEnabled
        setSupportMultipleWindows={false}
        style={{ flex: 1, backgroundColor: c.surface }}
        onMessage={(e: { nativeEvent: { data: string } }) => {
          let m: any;
          try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
          if (m.type === 'ready') onReady?.({ pages: m.pages, goTo: (n) => web.current?.injectJavaScript(`window.goTo && window.goTo(${Number(n) | 0}); true;`) });
          if (m.type === 'page') onPage?.(m.n, m.pages);
          if (m.type === 'error') onError?.(m.message);
        }}
      />
    </View>
  );
}
