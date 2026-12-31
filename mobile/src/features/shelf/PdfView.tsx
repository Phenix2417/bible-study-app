// A shelf PDF on a phone: PDF.js (served by the Bible Study server) and the shared page view (pdfEngine.js) inside a
// WebView — pages side by side, swiped or tapped across, enlarged a part at a time, words selected, highlights and
// notes drawn. The reader (PdfReader) talks to it through messages: what it posts arrives at onMessage; commands go in
// through the controls (ctl.cmd('goTo', 5)). A book kept on this phone only is read from its file, in parts, by range.
import { useEffect, useRef, useState, type ComponentType } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { WebView as RNWebView } from 'react-native-webview';

import { getToken } from '../../lib/storage';
import { useColors } from '../../theme';
import { base64 } from './bytes';
import { readLocalRange } from './local';
import { hasCachedBook, readCachedRange } from './bookCache';
import { pdfViewHtml, type PdfSource } from './pdfPage';
import { fileVersion, type ShelfBook } from './store';
import type { PdfEngineMsg } from './pdfEngine';

// (react-native-webview's class typings don't fit React 19's yet.)
const WebView = RNWebView as unknown as ComponentType<any>;

export type PdfControls = { pages: number; cmd: (fn: string, ...args: unknown[]) => void };
export type PdfViewProps = {
  server: string; book: ShelfBook; start: number; trim?: boolean; flows?: Record<string, string>; words?: Record<string, string>;
  onMessage: (m: PdfEngineMsg) => void; onReady?: (c: PdfControls) => void; onError?: (message: string) => void;
};

export default function PdfView({ server, book, start, trim, flows, words, onMessage, onReady, onError }: PdfViewProps) {
  const c = useColors();
  const web = useRef<any>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState('');
  const onMsg = useRef(onMessage);
  const kept = useRef(false);
  onMsg.current = onMessage;
  useEffect(() => {
    let live = true;
    (async () => {
      // (a book kept on this device — on it only, or downloaded for reading offline — is read from its file)
      kept.current = !book.local && (await hasCachedBook(book.id, fileVersion(book)));
      const src: PdfSource = book.local || kept.current ? { length: book.size } : { url: `/api/library/${book.id}/file`, token: await getToken() };
      if (live) setHtml(pdfViewHtml(server, src, Math.max(1, start), c, { trim, flows, words }));
    })();
    return () => { live = false; };
  }, [server, book.id, c.scheme]);
  const run = (js: string) => web.current?.injectJavaScript(`${js}; true;`);
  if (error) return <Text style={{ color: c.danger, padding: 20 }}>{error}</Text>;
  if (!html) return <ActivityIndicator color={c.primary} style={{ marginTop: 40 }} />;
  return (
    <View style={{ flex: 1 }}>
      <WebView
        ref={web}
        originWhitelist={['*']}
        source={{ html, baseUrl: server }}
        cacheMode="LOAD_CACHE_ELSE_NETWORK" // (PDF.js from the server, kept by the WebView: PDFs open offline)
        javaScriptEnabled
        setSupportMultipleWindows={false}
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        textInteractionEnabled={false}
        style={{ flex: 1, backgroundColor: c.surface }}
        onMessage={async (e: { nativeEvent: { data: string } }) => {
          let m: PdfEngineMsg;
          try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
          if (m.type === 'range') {
            // (a book on this phone: the part PDF.js asked for)
            try { run(`window.bytes(${m.id}, ${JSON.stringify(base64(await (kept.current ? readCachedRange(book.id, fileVersion(book), m.begin, m.end) : readLocalRange(book.id, m.begin, m.end))))})`); }
            catch (err: any) { run(`window.bytes(${m.id}, '', ${JSON.stringify(String(err?.message || err))})`); }
            return;
          }
          if (m.type === 'ready') onReady?.({ pages: m.pages, cmd: (fn, ...args) => run(`window.cmd(${JSON.stringify({ fn, args })})`) });
          if (m.type === 'error') { setError(m.message); onError?.(m.message); return; }
          onMsg.current(m);
        }}
      />
    </View>
  );
}
