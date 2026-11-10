// An ebook or text file sent in chat, read in its preview (public/app.js previewChatFile): a part at a time, as the
// shelf's reader shows a book (.book-body: the reading size, line height 1.75), with the bar along the bottom (back,
// "the part's title · 3/12", next). The book is opened by the shelf's own reader code (features/shelf/epub).
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { BOOK_BLOCKS, openEbook, openText, type Ebook, type PEl, type PNode } from '../shelf/epub';
import { RoundBtn, T } from './ui';

const SERIF = Platform.select({ ios: 'Georgia', android: 'serif', default: '"Noto Serif", "Noto Serif SC", Georgia, serif' });
type Block = { tag: string; text: string };

// A part of the book as paragraphs and headings (pictures and styling left out).
function blocksOf(root: PEl): Block[] {
  const out: Block[] = [];
  const text = (n: PNode): string => (n.t === 'text' ? n.s : n.skip ? '' : n.children.map(text).join(''));
  const hasBlock = (n: PNode): boolean => n.t === 'el' && (BOOK_BLOCKS.has(n.tag) || n.children.some(hasBlock));
  const walk = (n: PNode) => {
    if (n.t === 'text') {
      if (n.s.trim()) out.push({ tag: 'p', text: n.s.trim() });
      return;
    }
    if (n.skip) return;
    if (BOOK_BLOCKS.has(n.tag) || !n.children.some(hasBlock)) {
      const s = text(n).replace(/\s+/g, ' ').trim();
      if (s) out.push({ tag: n.tag, text: s });
      return;
    }
    n.children.forEach(walk);
  };
  walk(root);
  return out;
}

export function ChatBookView({ url, name, epub }: { url: string; name: string; epub: boolean }) {
  const c = useColors();
  const { prefs } = useApp();
  const size: number = prefs?.fontSize || 22;
  const insets = useSafeAreaInsets();
  const [book, setBook] = useState<Ebook | null>(null);
  const [failed, setFailed] = useState('');
  const [at, setAt] = useState(0);
  const [blocks, setBlocks] = useState<Block[] | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error();
        const u8 = new Uint8Array(await res.arrayBuffer());
        const b = epub ? await openEbook(u8) : openText(u8, name.replace(/\.[^.]+$/, ''));
        if (live) setBook(b);
      } catch {
        if (live) setFailed(t("This book couldn't be opened."));
      }
    })();
    return () => {
      live = false;
    };
  }, [url]);
  useEffect(() => {
    if (!book) return;
    let live = true;
    setBlocks(null);
    book.render(at).then((root) => live && (setBlocks(blocksOf(root)), scroll.current?.scrollTo({ y: 0, animated: false }))).catch(() => live && setBlocks([]));
    return () => {
      live = false;
    };
  }, [book, at]);
  if (failed) return <T style={{ color: c.danger, margin: 'auto' as any }}>{failed}</T>;
  if (!book) return <ActivityIndicator color={c.primary} style={{ margin: 'auto' as any }} />;
  const n = book.chapters.length;
  return (
    <View style={{ flex: 1 }}>
      <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 68 + insets.top, paddingHorizontal: 20, paddingBottom: 80 + insets.bottom }}>
        <View style={{ maxWidth: 720, width: '100%', alignSelf: 'center', paddingHorizontal: 2 }}>
          {(blocks || []).map((b, i) => {
            const h = /^h[1-3]$/.test(b.tag) ? ({ h1: 1.4, h2: 1.25, h3: 1.1 } as Record<string, number>)[b.tag] : 0;
            return (
              <T key={i} style={{ color: c.text, fontFamily: SERIF, fontSize: h ? size * h : size, lineHeight: h ? size * h * 1.3 : size * 1.75, fontWeight: h ? '600' : '400', marginBottom: h ? size * h * 0.6 : size * 0.8, marginTop: h && i ? size * h * 1.2 : 0 }}>
                {b.text}
              </T>
            );
          })}
        </View>
      </ScrollView>
      <View style={[styles.foot, { backgroundColor: c.card, paddingBottom: 8 + insets.bottom }]}>
        <RoundBtn icon="back" label="Previous" size={48} iconSize={26} disabled={at === 0} onPress={() => setAt(at - 1)} style={at === 0 && { opacity: 0.35 }} />
        <T style={{ flex: 1, textAlign: 'center', color: c.muted, fontSize: 14 }} numberOfLines={1}>{`${book.chapterTitle(at) || t(`Chapter ${at + 1}`)} · ${at + 1}/${n}`}</T>
        <View style={{ transform: [{ scaleX: -1 }] }}>
          <RoundBtn icon="back" label="Next" size={48} iconSize={26} disabled={at >= n - 1} onPress={() => setAt(at + 1)} style={at >= n - 1 && { opacity: 0.35 }} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, paddingTop: 6, paddingHorizontal: 10, boxShadow: '0 0 10px rgba(0,0,0,0.12)' },
});
