// A PDF on the shelf, read as it is: its pages as printed, from the page where you left off (kept as you read), with
// a bookmark for each page (as app.js openLibraryBookNow's PDF reader, without its zoomed reading in parts, page labels
// and highlights in the PDF's text).
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { InfoRows } from './BookOptions';
import { bookmarkAt, loadBookmarks, toggleBookmark, useBookmarks } from './bookmarks';
import PdfView, { type PdfControls } from './PdfView';
import { patchBook, type ShelfBook } from './store';
import { askText, IconButton, OptionRow, Sheet } from './ui';
import type { OpenAt } from './BookReader';

const pageLabel = (n: number) => t(`Page ${n}`);
const GESTURES_PDF: [string, string][] = [['‹ ›', 'Next or previous page'], ['Pinch', 'Zoom'], ['Bookmark', 'Keep this page']];

export default function PdfReader({ b, at }: { b: ShelfBook; at?: OpenAt | null }) {
  const c = useColors();
  useLang();
  const app = useApp();
  useBookmarks();
  const [n, setN] = useState((at?.chapter ?? b.position?.chapter ?? 0) + 1);
  const [pages, setPages] = useState(0);
  const [startPage] = useState(n); // (the page it opens at; later pages are turned inside the viewer)
  const [sheet, setSheet] = useState<null | 'menu' | 'info' | 'gestures'>(null);
  const ctl = useRef<PdfControls | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pos = useRef(b.position);

  useEffect(() => {
    loadBookmarks(app.api);
    app.api('PUT', `/api/library/${b.id}`, { opened: true }).catch(() => {});
    patchBook(b.id, { openedAt: Date.now(), opens: (b.opens || 0) + 1 });
    return () => { if (timer.current) clearTimeout(timer.current); if (pos.current) app.api('PUT', `/api/library/${b.id}`, { position: pos.current }).catch(() => {}); };
  }, [b.id]);

  const onPage = (k: number, total: number) => {
    setN(k);
    setPages(total);
    const p = { chapter: k - 1, frac: 0, progress: k / total };
    pos.current = p;
    patchBook(b.id, { position: p });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => app.api('PUT', `/api/library/${b.id}`, { position: p }).catch(() => {}), 800);
  };
  const go = (k: number) => ctl.current?.goTo(k);
  const marked = !!bookmarkAt('pdf', b.id, n - 1);
  const goToPage = async () => {
    setSheet(null);
    const v = await askText(t('Go to page'), String(n), 'Go', { numeric: true, label: `${t('Page')} (1–${pages || '?'})` });
    const k = parseInt(v || '', 10);
    if (k >= 1) go(k);
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: c.background }}>
      <View style={[styles.bar, { borderBottomColor: c.border }]}>
        <IconButton icon="chevron-back" label={t('Back to shelf')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/shelf'))} />
        <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>{b.title}</Text>
        <IconButton icon={marked ? 'bookmark' : 'bookmark-outline'} label={t(marked ? 'Remove bookmark' : 'Bookmark')} color={marked ? c.primary : undefined}
          onPress={() => toggleBookmark(app.api, { kind: 'pdf', book: b.id, chapter: n - 1, title: b.title, label: pageLabel(n) })} />
        <IconButton icon="ellipsis-horizontal" label={t('More options')} onPress={() => setSheet('menu')} />
      </View>
      <View style={{ flex: 1, backgroundColor: c.surface }}>
        <PdfView server={app.server} bookId={b.id} start={startPage} onPage={onPage} onReady={(x) => { ctl.current = x; setPages(x.pages); }} />
      </View>
      <View style={[styles.bottom, { borderTopColor: c.border }]}>
        <IconButton icon="chevron-back" label={t('Previous')} onPress={() => go(n - 1)} />
        <Text style={{ color: c.text, flex: 1, textAlign: 'center' }} onPress={goToPage}>{pages ? `${n} / ${pages}` : ''}</Text>
        <IconButton icon="chevron-forward" label={t('Next')} onPress={() => go(n + 1)} />
      </View>
      <Sheet visible={sheet === 'menu'} onClose={() => setSheet(null)} title={b.title}>
        <OptionRow icon="arrow-forward-circle-outline" label={t('Go to page…')} onPress={goToPage} />
        <OptionRow icon="bookmarks-outline" label={t('Bookmarks')} onPress={() => { setSheet(null); router.push({ pathname: '/library/bookmarks', params: { lib: b.id } }); }} />
        <OptionRow icon="information-circle-outline" label={t('Book info')} onPress={() => setSheet('info')} />
        <OptionRow icon="hand-left-outline" label={t('Gestures')} onPress={() => setSheet('gestures')} />
      </Sheet>
      <Sheet visible={sheet === 'info'} onClose={() => setSheet(null)} title={t('Book info')}><InfoRows b={b} ebook={null} /></Sheet>
      <Sheet visible={sheet === 'gestures'} onClose={() => setSheet(null)} title={t('Gestures')}>
        {GESTURES_PDF.map(([g, does]) => (
          <View key={g} style={{ flexDirection: 'row', gap: 12, paddingVertical: 8 }}>
            <Text style={{ color: c.text, fontWeight: '600', flex: 1 }}>{t(g)}</Text>
            <Text style={{ color: c.muted, flex: 1 }}>{t(does)}</Text>
          </View>
        ))}
      </Sheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 4, paddingVertical: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 16, fontWeight: '700', flex: 1 },
  bottom: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, borderTopWidth: StyleSheet.hairlineWidth },
});
