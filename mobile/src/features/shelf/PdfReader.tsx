// A PDF on the shelf, read as it is (as app.js openLibraryBookNow's PDF reader): its pages as printed, side by side —
// swipe, or tap near a side, to turn; double-tap or Enlarge to read a page enlarged, a part at a time; trim the blank
// edges; page numbers as printed. Hold a word to select (drag the handles for more), then highlight, note, copy, look
// it up or share it; friends' notes are underlined with their initial (a tap reads them), and appear while it's open.
// The page view itself is pdfEngine.js (in the browser directly; in a WebView on phones: PdfView / PdfView.web).
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Swatch } from '../../components/ui';
import { COLORS, newId, type Color } from '../../lib/bible';
import { useLang } from '../../lib/i18n';
import { t } from './strings';
import { getJson, setJson } from '../../lib/storage';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { BookNoteEditor } from './BookNoteEditor';
import { InfoRows } from './BookOptions';
import { bookmarkAt, loadBookmarks, toggleBookmark, useBookmarks } from './bookmarks';
import { shelfHooks } from './hooks';
import { useLiveFriendNotes } from './liveNotes';
import { libraryApi } from './local';
import type { PdfEngineMsg, PdfMark } from './pdfEngine';
import PdfView, { type PdfControls } from './PdfView';
import { loadBookNotes, loadFriendBookNotes, patchBook, saveBookNote, useShelf, type BookNote, type ShelfBook } from './store';
import { askText, IconButton, OptionRow, Sheet, toast } from './ui';
import type { OpenAt } from './BookReader';

const pageLabel = (n: number | string) => t(`Page ${n}`);
const GESTURES_PDF: [string, string][] = [
  ['Swipe, or tap near a side', 'Next or previous page'],
  ['Double-tap', 'Enlarge the page (again: 2.5×, then the whole page)'],
  ['Enlarged: tap near a side', 'The next or previous part of the page'],
  ['Hold a word', 'Select text; drag the handles for more'],
  ['Tap a highlight', 'Its note'],
  ['Tap in the middle', 'Show or hide the bars'],
];
// (The page view's own words, in the interface language.)
const ENGINE_WORDS = ['Shrink', 'Enlarge', 'Reading order: across', 'Reading order: down the columns', 'Your note', 'Note from'];

type Sel = { n: number; a: number; b: number; quote: string; tokens: string[]; label: string | null };

export default function PdfReader({ b, at }: { b: ShelfBook; at?: OpenAt | null }) {
  const c = useColors();
  useLang();
  const app = useApp();
  const api = libraryApi(app.api);
  const ctx = { api, server: app.server };
  const shelf = useShelf();
  useBookmarks();
  const [n, setN] = useState((at?.chapter ?? b.position?.chapter ?? 0) + 1);
  const [pages, setPages] = useState(0);
  const [label, setLabel] = useState<{ now: string | null; last: string; first: string } | null>(null);
  const [startPage] = useState(n);
  const [sheet, setSheet] = useState<null | 'menu' | 'info' | 'gestures'>(null);
  const [bars, setBars] = useState(true);
  const [sel, setSel] = useState<Sel | null>(null);
  const [editing, setEditing] = useState<BookNote | null>(null);
  const [friendNote, setFriendNote] = useState<BookNote | null>(null);
  const [showFriends, setShowFriends] = useState(true);
  const [view, setView] = useState<{ trim: boolean; flows: Record<string, string> } | null>(null);
  const [trim, setTrimNow] = useState(false);
  const [showText, setShowText] = useState(false);
  const ctl = useRef<PdfControls | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pos = useRef(b.position);
  const selecting = useRef(false);

  useEffect(() => {
    loadBookmarks(app.api);
    loadBookNotes(ctx, b.id);
    loadFriendBookNotes(ctx, b.id);
    api('PUT', `/api/library/${b.id}`, { opened: true }).catch(() => {});
    patchBook(b.id, { openedAt: Date.now(), opens: (b.opens || 0) + 1 });
    // (Trimmed or not, and each page's reading order: kept on this phone for the book.)
    Promise.all([getJson(`pdfTrim.${b.id}`, false), getJson<Record<string, string>>(`pdfFlow.${b.id}`, {})]).then(([tr, flows]) => { setTrimNow(!!tr); setView({ trim: !!tr, flows }); });
    return () => { if (timer.current) clearTimeout(timer.current); if (pos.current) api('PUT', `/api/library/${b.id}`, { position: pos.current }).catch(() => {}); };
  }, [b.id]);
  useLiveFriendNotes(ctx, b.id, showFriends, () => selecting.current);

  // The notes drawn on the pages: mine, and friends' (when shown).
  const mine = shelf.notes[b.id] || [];
  const friends = showFriends ? shelf.friendNotes[b.id] || [] : [];
  const slim = (x: BookNote): PdfMark => ({ id: x.id, chapter: x.chapter, start: { verse: x.start.verse }, end: { verse: x.end.verse }, color: x.color, body: x.body, createdAt: x.createdAt, name: x.author?.displayName || x.author?.username });
  const marks = useMemo(() => [mine.map(slim), friends.map(slim)], [mine, friends]);
  const [ready, setReady] = useState(false);
  useEffect(() => { if (ready) ctl.current?.cmd('setNotes', marks[0], marks[1]); }, [marks, ready]);

  const savePage = (k: number, total: number) => {
    const p = { chapter: k - 1, frac: 0, progress: k / total };
    pos.current = p;
    patchBook(b.id, { position: p });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => api('PUT', `/api/library/${b.id}`, { position: p }).catch(() => {}), 800);
  };
  const onMessage = (m: PdfEngineMsg) => {
    switch (m.type) {
      case 'page': setN(m.n); setPages(m.pages); setLabel({ now: m.label, last: m.last, first: m.first }); savePage(m.n, m.pages); break;
      case 'select': selecting.current = true; setSel(m as unknown as Sel); break;
      case 'unselect': selecting.current = false; setSel(null); break;
      case 'chrome': setBars(!!m.show); break;
      case 'toast': toast(m.text); break;
      case 'note': { const x = mine.find((y) => y.id === m.id); if (x) setEditing(x); break; }
      case 'friend': { const x = (shelf.friendNotes[b.id] || []).find((y) => y.id === m.id); if (x) setFriendNote(x); break; }
      case 'flow': getJson<Record<string, string>>(`pdfFlow.${b.id}`, {}).then((f) => setJson(`pdfFlow.${b.id}`, { ...f, [m.n]: m.v })); break;
      case 'trim': setTrimNow(!!m.on); setJson(`pdfTrim.${b.id}`, !!m.on); break;
    }
  };
  const cmd = (fn: string, ...args: unknown[]) => ctl.current?.cmd(fn, ...args);
  const labelNow = label?.now ?? String(n);
  const marked = !!bookmarkAt('pdf', b.id, n - 1);
  const goToPage = async () => {
    setSheet(null);
    const range = label ? `${label.first}–${label.last}` : `1–${pages || '?'}`;
    const v = await askText(t('Go to page'), labelNow, 'Go', { label: `${t('Page')} (${range})` });
    if (v) cmd('goToLabel', v);
  };

  // What can be done with the words selected.
  const done = () => { selecting.current = false; setSel(null); cmd('clearSel'); };
  const draft = (color: Color): BookNote => ({ id: newId(), lib: b.id, chapter: sel!.n - 1, start: { verse: sel!.a, word: 0 }, end: { verse: sel!.b, word: 0 }, color,
    quote: sel!.quote, body: '', createdAt: Date.now(), ...(sel!.label != null ? { page: sel!.label } : {}) });
  const sameRange = (x: BookNote) => sel && x.chapter === sel.n - 1 && x.start.verse === sel.a && x.end.verse === sel.b;
  const highlight = async (color: Color) => {
    const existing = mine.find(sameRange);
    const note = existing ? { ...existing, color } : draft(color);
    done();
    try { await saveBookNote(ctx, note); toast('Highlighted'); } catch (e: any) { toast(t(`Couldn't save the note: ${e?.message || e}`)); }
  };
  const copy = async () => {
    const q = sel?.quote || '', where = sel?.label != null ? `, ${pageLabel(sel.label)}` : '';
    done();
    try { await Clipboard.setStringAsync(`${q} — ${b.title}${where}`); toast('Copied'); } catch { toast("Couldn't copy"); }
  };
  const dictionary = () => { if (sel) shelfHooks.openDictionary?.({ text: sel.quote, words: sel.tokens }); };
  const share = (x?: BookNote) => {
    const s = x || (sel ? draft('yellow') : null);
    if (!s) return;
    if (!x) done();
    // HOOK (chat): this passage (or note) of the PDF, shared to a chat.
    shelfHooks.shareToChat?.({ lib: b.id, title: b.title, format: b.format, chapter: s.chapter, start: s.start, end: s.end, quote: s.quote, where: pageLabel(s.page || s.chapter + 1), note: x?.body, noteId: x?.id });
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: c.background }}>
      {/* The page fills the screen; the bars lie over it and slide away (a tap in the middle brings them back). */}
      <View style={{ flex: 1 }}>
      <View style={{ flex: 1, backgroundColor: c.surface }}>
        {view ? (
          <PdfView server={app.server} book={b} start={startPage} trim={view.trim} flows={view.flows} onMessage={onMessage}
            words={Object.fromEntries(ENGINE_WORDS.map((w) => [w, t(w)]))}
            onReady={(x) => { ctl.current = x; setPages(x.pages); setReady(true); }} />
        ) : null}
      </View>
      {bars ? (
        <View style={[styles.bar, styles.over, { top: 0, backgroundColor: c.background, borderBottomColor: c.border }]}>
          <IconButton icon="chevron-back" label={t('Back to shelf')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/shelf'))} />
          <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>{b.title}</Text>
          <IconButton icon={marked ? 'bookmark' : 'bookmark-outline'} label={t(marked ? 'Remove bookmark' : 'Bookmark')} color={marked ? c.primary : undefined}
            onPress={() => toggleBookmark(app.api, { kind: 'pdf', book: b.id, chapter: n - 1, title: b.title, label: pageLabel(labelNow) })} />
          <IconButton icon="ellipsis-horizontal" label={t('More options')} onPress={() => setSheet('menu')} />
        </View>
      ) : null}
      {sel ? (
        <View style={[styles.actions, styles.over, { bottom: 0, backgroundColor: c.card, borderTopColor: c.border }]} accessibilityLabel={t('Selection actions')}>
          <View style={styles.swatches}>
            {COLORS.map((col) => <Swatch key={col} color={col} onPress={() => highlight(col)} selected={mine.find(sameRange)?.color === col} />)}
          </View>
          <View style={styles.actionRow}>
            <Button label={t('Note')} onPress={() => { const d = mine.find(sameRange) || draft('yellow'); done(); setEditing(d); }} style={{ flex: 1 }} />
            <Button label={t('Copy')} variant="outline" onPress={copy} style={{ flex: 1 }} />
            {shelfHooks.openDictionary ? <IconButton icon="book-outline" label={t('Dictionary')} onPress={dictionary} color={c.primary} /> : null}
            {shelfHooks.shareToChat ? <IconButton icon="chatbubble-outline" label={t('Share to chat')} onPress={() => share()} color={c.primary} /> : null}
            <IconButton icon="close" label={t('Cancel')} onPress={done} />
          </View>
        </View>
      ) : bars ? (
        <View style={[styles.bottom, styles.over, { bottom: 0, backgroundColor: c.background, borderTopColor: c.border }]}>
          <IconButton icon="chevron-back" label={t('Previous')} onPress={() => cmd('turn', -1)} />
          <Text style={{ color: c.text, flex: 1, textAlign: 'center' }} onPress={goToPage} accessibilityRole="button">
            {pages ? (label?.now != null ? `${label.now} / ${label.last}` : `${n} / ${pages}`) : ''}
          </Text>
          <IconButton icon="chevron-forward" label={t('Next')} onPress={() => cmd('turn', 1)} />
        </View>
      ) : null}
      </View>

      <BookNoteEditor note={editing} where={editing ? pageLabel(editing.page || editing.chapter + 1) : ''} onClose={() => setEditing(null)} />
      <Sheet visible={!!friendNote} onClose={() => setFriendNote(null)} title={t('Notes here')}>
        {friendNote ? (
          <View style={[styles.noteCard, { backgroundColor: c.card, borderLeftColor: c.highlight[friendNote.color] }]}>
            <Text style={{ color: c.muted, fontSize: 12, fontWeight: '600' }}>{friendNote.author?.displayName || t('Someone')}</Text>
            <Text style={{ color: c.text, fontStyle: 'italic' }}>“{friendNote.quote}”</Text>
            {friendNote.body ? <Text style={{ color: c.text }}>{friendNote.body}</Text> : null}
          </View>
        ) : null}
        <Button label={t('Close')} onPress={() => setFriendNote(null)} />
      </Sheet>
      <Sheet visible={sheet === 'menu'} onClose={() => setSheet(null)} title={b.title}>
        <OptionRow icon="arrow-forward-circle-outline" label={t('Go to page…')} onPress={goToPage} />
        <OptionRow icon="bookmarks-outline" label={t('Bookmarks')} onPress={() => { setSheet(null); router.push({ pathname: '/library/bookmarks', params: { lib: b.id } }); }} />
        <OptionRow icon="create-outline" label={t('Notes')} onPress={() => { setSheet(null); router.push({ pathname: '/library/notes', params: { lib: b.id } }); }} />
        <OptionRow icon={showFriends ? 'people' : 'people-outline'} on={showFriends} label={t("Friends' notes")} detail={showFriends ? '✓' : null}
          onPress={() => { setShowFriends((v) => !v); if (!showFriends) loadFriendBookNotes(ctx, b.id); }} />
        <OptionRow icon="crop-outline" on={trim} label={t('Trim edges')} detail={trim ? '✓' : null} onPress={() => { setSheet(null); cmd('setTrim', !trim); }} />
        <OptionRow icon="text-outline" on={showText} label={t('Show where the text is')} detail={showText ? '✓' : null} onPress={() => { setSheet(null); cmd('setShowText', !showText); setShowText(!showText); }} />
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
  over: { position: 'absolute', left: 0, right: 0 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 4, paddingVertical: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 16, fontWeight: '700', flex: 1 },
  bottom: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, borderTopWidth: StyleSheet.hairlineWidth },
  actions: { borderTopWidth: StyleSheet.hairlineWidth, padding: 12, gap: 10 },
  swatches: { flexDirection: 'row', justifyContent: 'space-around' },
  actionRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  noteCard: { borderLeftWidth: 4, borderRadius: 10, padding: 12, gap: 6 },
});
