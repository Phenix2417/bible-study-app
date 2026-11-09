// Reading an EPUB, MOBI or text book: one chapter at a time, like the Bible reader (as app.js renderBookReader). A line
// with the book and chapter on top (the running heading), where you are at the bottom; your place is kept as you read
// (on the server, so other devices open there too). Words are selectable: highlight, note, copy, dictionary, share.
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type GestureResponderEvent, type ScrollViewInstance, type NativeScrollEvent, type NativeSyntheticEvent, type TextStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Swatch } from '../../components/ui';
import { COLORS, HIGHLIGHT, cmpPlace, inRange, newId, type Color, type Place } from '../../lib/bible';
import { useLang } from '../../lib/i18n';
import { t } from './strings';
import { extend, type Selection } from '../../lib/selection';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { bibleOnShelf, bibleVersionsOf, openBibleVersions } from './bibleShelf';
import { BookNoteEditor } from './BookNoteEditor';
import { InfoRows } from './BookOptions';
import { bookmarkAt, loadBookmarks, toggleBookmark, useBookmarks } from './bookmarks';
import { indexPage, quoteIn, type Ebook, type PEl } from './epub';
import { shelfHooks } from './hooks';
import { useLiveFriendNotes } from './liveNotes';
import { libraryApi } from './local';
import { PageView, partOfAnchor, partRanges } from './PageView';
import { loadBookNotes, loadFriendBookNotes, openShelfBook, patchBook, saveBookNote, shelfOpenError, useShelf, yearOf, type BookNote, type ShelfBook } from './store';
import { askText, confirmSheet, IconButton, OptionRow, Sheet, toast } from './ui';

const tick = () => { if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {}); };
const covers = (n: BookNote, p: Place) => inRange(p, n.start, n.end);
export const chapterLabel = (i: number) => t(`Chapter ${i + 1}`);

export const GESTURES_BOOK: [string, string][] = [
  ['Tap a word', 'Select it; tap another to select more'],
  ['Hold a word', 'Select text, or select up to it'],
  ['Tap a highlight', 'Its note'],
  ['Tap a link', 'Go to that place in the book'],
  ['Swipe sideways, or tap near a side', 'Next or previous chapter'],
  ['‹ Previous / Next ›', 'Next or previous chapter'],
];

export type OpenAt = { chapter: number; frac?: number; block?: number };

export default function BookReader({ b, at }: { b: ShelfBook; at?: OpenAt | null }) {
  const c = useColors();
  useLang();
  const app = useApp();
  const api = libraryApi(app.api); // (a book kept on this device is answered here)
  const ctx = { api, server: app.server };
  const shelf = useShelf();
  const marksList = useBookmarks();
  const fontSize = app.prefs.fontSize;

  const [book, setBook] = useState<Ebook | null>(null);
  const [error, setError] = useState('');
  const [chapter, setChapter] = useState(Math.max(0, at?.chapter ?? b.position?.chapter ?? 0));
  const [page, setPage] = useState<PEl | null>(null);
  const [sel, setSel] = useState<Selection | null>(null);
  const [notesAt, setNotesAt] = useState<Place | null>(null);
  const [editing, setEditing] = useState<BookNote | null>(null);
  const [sheet, setSheet] = useState<null | 'menu' | 'contents' | 'size' | 'info' | 'gestures'>(null);
  const [showFriends, setShowFriends] = useState(true);
  const [progress, setProgress] = useState(b.position?.progress ?? 0);

  const scroll = useRef<ScrollViewInstance>(null);
  const partY = useRef<number[]>([]);
  const geo = useRef({ y: 0, contentH: 0, viewH: 0 });
  const target = useRef<{ frac?: number; part?: number } | null>({ frac: at?.frac ?? (at ? 0 : b.position?.frac ?? 0) });
  const blockTarget = useRef<number>(at?.block || 0);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Open the book (once kept while the app is open), its notes, friends' notes and bookmarks.
  useEffect(() => {
    let live = true;
    openShelfBook(app.server, b).then((bk) => {
      if (!live) return;
      setBook(bk);
      setChapter((ch) => Math.min(ch, bk.chapters.length - 1));
      if (b.year == null && yearOf(bk.info?.date)) { const year = yearOf(bk.info.date); patchBook(b.id, { year }); api('PUT', `/api/library/${b.id}`, { year }).catch(() => {}); }
    }).catch((e) => live && setError(shelfOpenError(e)));
    loadBookNotes(ctx, b.id);
    loadFriendBookNotes(ctx, b.id);
    loadBookmarks(app.api);
    api('PUT', `/api/library/${b.id}`, { opened: true }).catch(() => {});
    patchBook(b.id, { openedAt: Date.now(), opens: (b.opens || 0) + 1 });
    return () => { live = false; };
  }, [b.id]);

  // The chapter: rendered, indexed (blocks and words), then scrolled to the place kept or asked for.
  useEffect(() => {
    if (!book) return;
    let live = true;
    setPage(null);
    setSel(null);
    partY.current = [];
    book.render(chapter).then((p) => live && setPage(p)).catch((e) => live && setError(shelfOpenError(e)));
    return () => { live = false; };
  }, [book, chapter]);
  const ix = useMemo(() => (page ? indexPage(page) : null), [page]);
  const ranges = useMemo(() => (page && ix ? partRanges(page, ix) : []), [page, ix]);

  const where = useCallback(() => {
    const { y, contentH, viewH } = geo.current;
    const frac = Math.min(1, Math.max(0, y / Math.max(1, contentH - viewH)));
    const n = book?.chapters.length || 1;
    return { chapter, frac, progress: Math.min(1, (chapter + frac) / n) };
  }, [book, chapter]);
  const savePosition = useCallback((now = false) => {
    if (!book) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const go = () => {
      const pos = where();
      patchBook(b.id, { position: pos });
      api('PUT', `/api/library/${b.id}`, { position: pos }).catch(() => {});
    };
    if (now) go(); else saveTimer.current = setTimeout(go, 1500);
  }, [book, where]);
  useEffect(() => () => { if (saveTimer.current) { clearTimeout(saveTimer.current); } }, []);

  const settle = () => {
    const tg = target.current;
    if (!tg) return;
    const { contentH, viewH } = geo.current;
    if (tg.part != null) {
      const y = partY.current[tg.part];
      if (y == null) return;
      scroll.current?.scrollTo({ y: Math.max(0, y - 12), animated: false });
    } else scroll.current?.scrollTo({ y: (tg.frac || 0) * Math.max(0, contentH - viewH), animated: false });
  };
  const onPartLayout = (k: number, y: number) => {
    partY.current[k] = y;
    if (target.current?.part === k) settle();
    if (blockTarget.current && ranges[k] && blockTarget.current >= ranges[k][0] && blockTarget.current <= ranges[k][1]) { target.current = { part: k }; blockTarget.current = 0; settle(); }
  };
  const show = (i: number, opts: { frac?: number; anchor?: string; block?: number } = {}) => {
    if (!book) return;
    savePosition(true);
    const to = Math.max(0, Math.min(book.chapters.length - 1, i));
    target.current = { frac: opts.frac || 0 };
    blockTarget.current = opts.block || 0;
    anchorTarget.current = opts.anchor || '';
    if (to === chapter && page) {
      if (opts.anchor) { const k = partOfAnchor(page, opts.anchor); if (k >= 0) target.current = { part: k }; }
      if (opts.block) { const k = ranges.findIndex(([a, z]) => opts.block! >= a && opts.block! <= z); if (k >= 0) target.current = { part: k }; }
      settle();
      return;
    }
    setChapter(to);
  };
  const anchorTarget = useRef('');
  useEffect(() => {
    if (page && anchorTarget.current) { const k = partOfAnchor(page, anchorTarget.current); if (k >= 0) target.current = { part: k }; anchorTarget.current = ''; }
  }, [page]);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    geo.current = { y: contentOffset.y, contentH: contentSize.height, viewH: layoutMeasurement.height };
    setProgress(where().progress);
    savePosition();
  };

  // Notes in this chapter: mine (the newest colour wins) and friends' (underlined).
  const mine = useMemo(() => (shelf.notes[b.id] || []).filter((n) => n.chapter === chapter).sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0)), [shelf.notes, b.id, chapter]);
  const friends = useMemo(() => (showFriends ? (shelf.friendNotes[b.id] || []).filter((n) => n.chapter === chapter) : []), [shelf.friendNotes, b.id, chapter, showFriends]);
  // Friends' notes appear while the book is open (every 15 s while it's on screen; not while selecting).
  const selRef = useRef<Selection | null>(null);
  selRef.current = sel;
  useLiveFriendNotes(ctx, b.id, showFriends, () => !!selRef.current);
  const marks = useMemo(() => {
    const color = new Map<string, Color>(), friend = new Map<string, Color>();
    if (!ix) return { color, friend };
    for (const n of mine) for (let v = n.start.verse; v <= n.end.verse; v++) (ix.words[v - 1] || []).forEach((_, w) => { if (covers(n, { verse: v, word: w })) color.set(`${v}:${w}`, n.color); });
    for (const n of friends) for (let v = n.start.verse; v <= n.end.verse; v++) (ix.words[v - 1] || []).forEach((_, w) => { if (covers(n, { verse: v, word: w })) friend.set(`${v}:${w}`, n.color); });
    return { color, friend };
  }, [ix, mine, friends]);

  const selBg = c.scheme === 'dark' ? 'rgba(143,220,196,0.35)' : 'rgba(0,107,88,0.22)';
  const wordStyle = (blk: number, w: number): TextStyle | undefined => {
    const k = `${blk}:${w}`;
    if (sel && inRange({ verse: blk, word: w }, sel.start, sel.end)) return { backgroundColor: selBg };
    const mc = marks.color.get(k), fc = marks.friend.get(k);
    if (!mc && !fc) return undefined;
    return { ...(mc ? { backgroundColor: c.highlight[mc] } : null),
      ...(fc ? { textDecorationLine: 'underline', textDecorationColor: HIGHLIGHT[c.scheme === 'dark' ? 'light' : 'dark'][fc] } : null) } as TextStyle;
  };
  const gapStyle = (blk: number, w: number): TextStyle | undefined => {
    const a = { verse: blk, word: w }, z = { verse: blk, word: w + 1 };
    if (sel && inRange(a, sel.start, sel.end) && inRange(z, sel.start, sel.end)) return { backgroundColor: selBg };
    const mc = marks.color.get(`${blk}:${w}`);
    return mc && mc === marks.color.get(`${blk}:${w + 1}`) ? { backgroundColor: c.highlight[mc] } : undefined;
  };
  // Each part is drawn again only when the look of its words changes.
  const sigOf = ([first, last]: [number, number]) => {
    if (!first) return '';
    let s = '';
    if (sel && sel.end.verse >= first && sel.start.verse <= last) s += `s${sel.start.verse}.${sel.start.word}-${sel.end.verse}.${sel.end.word}`;
    for (const n of [...mine, ...friends]) if (n.end.verse >= first && n.start.verse <= last) s += `|${n.id}${n.color}${n.start.verse}.${n.start.word}-${n.end.verse}.${n.end.word}`;
    return s + c.scheme;
  };

  // Taps on words (through a ref, so parts drawn earlier call the current handlers).
  const handlers = useRef({ word: (_b: number, _w: number, _x?: number) => {}, long: (_b: number, _w: number) => {} });
  handlers.current.word = (blk, w, pageX) => {
    const p = { verse: blk, word: w };
    // (a tap near a side turns the page, on a word too — as in the web app and the Bible)
    if (!sel && pageX != null && sideOf(pageX)) { turnLater(sideOf(pageX)); return; }
    if (sel) {
      if (!cmpPlace(sel.start, sel.end) && !cmpPlace(sel.start, p)) setSel(null);
      else setSel(extend(sel.anchor, p));
      tick();
      return;
    }
    if (mine.some((n) => covers(n, p)) || friends.some((n) => covers(n, p))) { setNotesAt(p); return; }
    setSel({ anchor: p, start: p, end: p });
    tick();
  };
  handlers.current.long = (blk, w) => {
    const p = { verse: blk, word: w };
    setSel(sel ? extend(sel.anchor, p) : { anchor: p, start: p, end: p });
    tick();
  };
  const onWord = useCallback((blk: number, w: number, x?: number) => handlers.current.word(blk, w, x), []);
  const onWordLong = useCallback((blk: number, w: number) => handlers.current.long(blk, w), []);
  const onLink = useCallback((file: string, anchor: string) => {
    if (!book) return;
    const i = book.chapters.findIndex((ch) => ch.href === file);
    if (i >= 0) show(i, { anchor });
  }, [book, chapter, page, ranges]);

  // Turning the page: swipe sideways (the page follows the finger), or tap near either side (as the Bible reader and
  // the web app's enableChapterSwipe). A side tap waits a moment, so a double tap isn't taken for one.
  const { width: winW } = useWindowDimensions();
  const sideOf = (x: number) => { const zone = Math.max(42, winW * 0.12); return x < zone ? -1 : x > winW - zone ? 1 : 0; };
  const slideX = useRef(new Animated.Value(0)).current;
  const turnTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const turn = (dir: number) => {
    if (!book) return;
    const to = chapter + dir;
    if (to < 0 || to >= book.chapters.length) { toast(dir > 0 ? 'This is the end of the book.' : 'This is the beginning of the book.'); return; }
    slideX.setValue(dir * 60);
    Animated.timing(slideX, { toValue: 0, duration: 180, useNativeDriver: Platform.OS !== 'web' }).start();
    show(to);
  };
  const turnLater = (dir: number) => {
    if (turnTimer.current) clearTimeout(turnTimer.current);
    turnTimer.current = setTimeout(() => { turnTimer.current = null; if (!selRef.current) turn(dir); }, 260);
  };
  type Press = { x: number; y: number; t: number; dx: number; horiz: boolean | null; moved: boolean };
  const press = useRef<Press | null>(null);
  const swipe = {
    // (where every touch starts, even one a word takes)
    onStartShouldSetResponderCapture: (e: GestureResponderEvent) => {
      press.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, t: Date.now(), dx: 0, horiz: null, moved: false };
      return false;
    },
    onStartShouldSetResponder: () => true,
    // A sideways move is the page's, even if a word took the press.
    onMoveShouldSetResponderCapture: (e: GestureResponderEvent) => {
      const p = press.current;
      if (!p || selRef.current) return false;
      const dx = e.nativeEvent.pageX - p.x, dy = e.nativeEvent.pageY - p.y;
      return Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.3;
    },
    onResponderTerminationRequest: () => !press.current?.horiz,
    onResponderMove: (e: GestureResponderEvent) => {
      const p = press.current;
      if (!p) return;
      const dx = e.nativeEvent.pageX - p.x, dy = e.nativeEvent.pageY - p.y;
      if (!p.moved && Math.hypot(dx, dy) > 10) { p.moved = true; if (p.horiz == null) p.horiz = Math.abs(dx) > Math.abs(dy) * 1.3 && !selRef.current; }
      if (p.horiz) { p.dx = dx; slideX.setValue(dx * 0.5); }
    },
    onResponderRelease: (e: GestureResponderEvent) => {
      const p = press.current;
      press.current = null;
      if (!p) return;
      if (p.horiz) {
        Animated.timing(slideX, { toValue: 0, duration: 160, useNativeDriver: Platform.OS !== 'web' }).start();
        if (Math.abs(p.dx) > 75) turn(p.dx < 0 ? 1 : -1);
        return;
      }
      // A tap (short, hardly moved) on the page but not on a word: near a side, the page turns; with words
      // selected, it lets them go.
      if (p.moved || Date.now() - p.t > 350) return;
      if (selRef.current) { setSel(null); return; }
      const side = sideOf(e.nativeEvent.pageX);
      if (side) turnLater(side);
    },
    onResponderTerminate: () => {
      if (press.current?.horiz) Animated.timing(slideX, { toValue: 0, duration: 160, useNativeDriver: Platform.OS !== 'web' }).start();
      press.current = null;
    },
  };
  useEffect(() => () => { if (turnTimer.current) clearTimeout(turnTimer.current); }, []);

  const chapterTitle = book ? book.chapterTitle(chapter) : '';
  const quote = () => (sel && ix ? quoteIn(ix, sel.start, sel.end).slice(0, 4000) : '');
  const draft = (color: Color): BookNote => ({ id: newId(), lib: b.id, chapter, start: { ...sel!.start }, end: { ...sel!.end }, color, quote: quote(), body: '', createdAt: Date.now() });
  const sameRange = (n: BookNote) => sel && !cmpPlace(n.start, sel.start) && !cmpPlace(n.end, sel.end);
  const highlight = async (color: Color) => {
    const existing = mine.find(sameRange);
    const note = existing ? { ...existing, color } : draft(color);
    setSel(null);
    try { await saveBookNote(ctx, note); toast('Highlighted'); } catch (e: any) { toast(t(`Couldn't save the note: ${e?.message || e}`)); }
  };
  const copy = async () => {
    const q = quote();
    setSel(null);
    try { await Clipboard.setStringAsync(`${q} — ${b.title}${chapterTitle ? `, ${chapterTitle}` : ''}`); toast('Copied'); } catch { toast("Couldn't copy"); }
  };
  const dictionary = () => {
    if (!sel || !ix) return;
    const words: string[] = [];
    for (let v = sel.start.verse; v <= sel.end.verse; v++) (ix.words[v - 1] || []).forEach((x, w) => { if (inRange({ verse: v, word: w }, sel.start, sel.end)) words.push(x.t); });
    // HOOK (dictionary): the words selected in the book.
    shelfHooks.openDictionary?.({ text: quote(), words, lang: book?.lang });
  };
  const share = (n?: BookNote) => {
    const s = n || (sel ? draft('yellow') : null);
    if (!s) return;
    setSel(null);
    // HOOK (chat): this passage (or note) of the book, shared to a chat.
    shelfHooks.shareToChat?.({ lib: b.id, title: b.title, format: b.format, chapter: s.chapter, start: s.start, end: s.end, quote: s.quote, where: chapterTitle, note: n?.body, noteId: n?.id });
  };

  const place = () => ({ kind: 'book' as const, book: b.id, chapter, frac: where().frac, title: b.title, label: chapterTitle || chapterLabel(chapter) });
  const marked = !!(marksList && bookmarkAt('book', b.id, chapter));
  const openAsBible = async () => {
    setSheet(null);
    savePosition(true);
    const found = await bibleVersionsOf(ctx, b, app.refreshVersions);
    if (found.length) { openBibleVersions(app.setPosition, found); return; }
    if (!(await confirmSheet({ title: t('Open as Bible'), action: t('Add as Bible'), danger: false,
      message: t(`“${b.title}” isn't in the Bible reader yet. Add it as a Bible? The app reads its books, chapters and verses and shows you what it found first.`) }))) return;
    router.push({ pathname: '/library/add-bible', params: { lib: b.id, open: '1' } });
  };
  const goToChapter = async () => {
    setSheet(null);
    if (!book) return;
    const v = await askText(t('Go to chapter'), String(chapter + 1), 'Go', { numeric: true, label: `${t('Chapter')} (1–${book.chapters.length})` });
    const n = parseInt(v || '', 10);
    if (n >= 1) show(Math.min(n, book.chapters.length) - 1);
  };
  const back = () => { savePosition(true); router.canGoBack() ? router.back() : router.replace('/shelf'); };

  const atNotes = notesAt ? { mine: mine.filter((n) => covers(n, notesAt)), friends: friends.filter((n) => covers(n, notesAt)) } : null;
  const n = book?.chapters.length || 0;
  const entries = book ? (book.toc.length ? book.toc : book.chapters.map((_, i) => ({ label: book.chapterTitle(i) || chapterLabel(i), chapter: i, depth: 0, anchor: '' }))).filter((x) => x.chapter >= 0) : [];
  const here = entries.reduce((best, x, i) => (x.chapter <= chapter ? i : best), 0);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: c.background }}>
      <View style={[styles.bar, { borderBottomColor: c.border }]}>
        <IconButton icon="chevron-back" label={t('Back to shelf')} onPress={back} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>{b.title}</Text>
          {chapterTitle && chapterTitle !== b.title ? <Text style={{ color: c.muted, fontSize: 12 }} numberOfLines={1}>{chapterTitle}</Text> : null}
        </View>
        <IconButton icon={marked ? 'bookmark' : 'bookmark-outline'} label={t(marked ? 'Remove bookmark' : 'Bookmark')} color={marked ? c.primary : undefined}
          onPress={() => book && toggleBookmark(app.api, place())} />
        <IconButton icon="list" label={t('Contents')} onPress={() => setSheet('contents')} />
        <IconButton icon="ellipsis-horizontal" label={t('More options')} onPress={() => setSheet('menu')} />
      </View>

      {/* (the whole page, margins too, takes swipes and side taps) */}
      <View {...swipe} style={[{ flex: 1 }, Platform.OS === 'web' ? ({ touchAction: 'pan-y' } as any) : null]}>
      <ScrollView ref={scroll} key={chapter} contentContainerStyle={styles.page} onScroll={onScroll} scrollEventThrottle={100}
        onScrollBeginDrag={() => { target.current = null; /* (reading now: the place is where the reader is) */ }}
        onLayout={(e) => { geo.current.viewH = e.nativeEvent.layout.height; }}
        onContentSizeChange={(_w, h) => { geo.current.contentH = h; settle(); }}>
        {error ? <Text style={{ color: c.danger, fontSize: 15 }}>{error}</Text> : null}
        {!page && !error ? <ActivityIndicator color={c.primary} style={{ marginTop: 40 }} /> : null}
        {page && ix && book ? (
          <Animated.View style={{ transform: [{ translateX: slideX }] }}>
            <PageView root={page} ix={ix} ebook={book} c={c} fontSize={fontSize} wordStyle={wordStyle} gapStyle={gapStyle}
              onWord={onWord} onWordLong={onWordLong} onLink={onLink} ranges={ranges} sigOf={sigOf} onPartLayout={onPartLayout} />
          </Animated.View>
        ) : null}
        {page && book ? (
          <View style={styles.nav}>
            {chapter > 0 ? <Button label={t('‹ Previous')} variant="outline" onPress={() => show(chapter - 1)} style={{ flex: 1 }} /> : <View style={{ flex: 1 }} />}
            {chapter < n - 1 ? <Button label={t('Next ›')} variant="outline" onPress={() => show(chapter + 1)} style={{ flex: 1 }} />
              : <Text style={{ flex: 1, textAlign: 'center', color: c.muted }}>{t('The end')}</Text>}
          </View>
        ) : null}
      </ScrollView>
      </View>

      {sel ? (
        <View style={[styles.actions, { backgroundColor: c.card, borderTopColor: c.border }]} accessibilityLabel={t('Selection actions')}>
          <View style={styles.swatches}>
            {COLORS.map((col) => <Swatch key={col} color={col} onPress={() => highlight(col)} selected={mine.find(sameRange)?.color === col} />)}
          </View>
          <View style={styles.actionRow}>
            <Button label={t('Note')} onPress={() => { const d = mine.find(sameRange) || draft('yellow'); setSel(null); setEditing(d); }} style={{ flex: 1 }} />
            <Button label={t('Copy')} variant="outline" onPress={copy} style={{ flex: 1 }} />
            {shelfHooks.openDictionary ? <IconButton icon="book-outline" label={t('Dictionary')} onPress={dictionary} color={c.primary} /> : null}
            {shelfHooks.shareToChat ? <IconButton icon="chatbubble-outline" label={t('Share to chat')} onPress={() => share()} color={c.primary} /> : null}
            <IconButton icon="close" label={t('Cancel')} onPress={() => setSel(null)} />
          </View>
        </View>
      ) : (
        <View style={[styles.bottom, { borderTopColor: c.border }]}>
          <Text style={{ color: c.muted, fontSize: 12, flex: 1 }} numberOfLines={1}>{n ? t(`Chapter ${chapter + 1} of ${n}`) : ''}</Text>
          <Text style={{ color: c.muted, fontSize: 12 }}>{Math.round(progress * 100)}%</Text>
        </View>
      )}

      {/* Notes on the word tapped */}
      <Sheet visible={!!atNotes} onClose={() => setNotesAt(null)} title={t('Notes here')}>
        {atNotes?.mine.map((x) => (
          <View key={x.id} style={[styles.noteCard, { backgroundColor: c.card, borderLeftColor: c.highlight[x.color] }]}>
            <Text style={{ color: c.muted, fontSize: 12, fontWeight: '600' }}>{t('Mine')}</Text>
            <Text style={{ color: c.text, fontStyle: 'italic' }}>“{x.quote}”</Text>
            {x.body ? <Text style={{ color: c.text }}>{x.body}</Text> : null}
            <View style={styles.actionRow}>
              <Button label={t('Edit note')} variant="outline" onPress={() => { setNotesAt(null); setEditing(x); }} style={{ flex: 1 }} />
              {shelfHooks.shareToChat ? <Button label={t('Share to chat')} variant="outline" onPress={() => { setNotesAt(null); share(x); }} style={{ flex: 1 }} /> : null}
            </View>
          </View>
        ))}
        {atNotes?.friends.map((x) => (
          <View key={x.id} style={[styles.noteCard, { backgroundColor: c.card, borderLeftColor: c.highlight[x.color] }]}>
            <Text style={{ color: c.muted, fontSize: 12, fontWeight: '600' }}>{x.author?.displayName || t('Someone')}</Text>
            <Text style={{ color: c.text, fontStyle: 'italic' }}>“{x.quote}”</Text>
            {x.body ? <Text style={{ color: c.text }}>{x.body}</Text> : null}
          </View>
        ))}
        <View style={styles.actionRow}>
          <Button label={t('Select from here')} variant="outline" style={{ flex: 1 }} onPress={() => { if (notesAt) setSel({ anchor: notesAt, start: notesAt, end: notesAt }); setNotesAt(null); }} />
          <Button label={t('Close')} style={{ flex: 1 }} onPress={() => setNotesAt(null)} />
        </View>
      </Sheet>
      <BookNoteEditor note={editing} where={chapterTitle} onClose={() => setEditing(null)} />

      <Sheet visible={sheet === 'menu'} onClose={() => setSheet(null)} title={b.title}>
        <OptionRow icon="list" label={t('Contents')} onPress={() => setSheet('contents')} />
        <OptionRow icon="arrow-forward-circle-outline" label={t('Go to chapter…')} onPress={goToChapter} />
        <OptionRow icon="create-outline" label={t('Notes')} onPress={() => { setSheet(null); savePosition(true); router.push({ pathname: '/library/notes', params: { lib: b.id } }); }} />
        <OptionRow icon={showFriends ? 'people' : 'people-outline'} on={showFriends} label={t("Friends' notes")} detail={showFriends ? '✓' : null}
          onPress={() => { setShowFriends((v) => !v); if (!showFriends) loadFriendBookNotes(ctx, b.id); }} />
        <OptionRow icon="bookmarks-outline" label={t('Bookmarks')} onPress={() => { setSheet(null); savePosition(true); router.push({ pathname: '/library/bookmarks', params: { lib: b.id } }); }} />
        {bibleOnShelf(b, book) ? <OptionRow icon="book-outline" label={t('Open as Bible')} onPress={openAsBible} /> : null}
        <OptionRow icon="text-outline" label={t('Text size')} onPress={() => setSheet('size')} />
        <OptionRow icon="information-circle-outline" label={t('Book info')} onPress={() => setSheet('info')} />
        <OptionRow icon="hand-left-outline" label={t('Gestures')} onPress={() => setSheet('gestures')} />
      </Sheet>
      <Sheet visible={sheet === 'contents'} onClose={() => setSheet(null)} title={t('Contents')}>
        {entries.map((x, i) => (
          <Pressable key={i} onPress={() => { setSheet(null); show(x.chapter, { anchor: x.anchor }); }}
            style={[styles.tocItem, { paddingLeft: 10 + Math.min(x.depth || 0, 4) * 18, backgroundColor: i === here ? c.card : 'transparent' }]}>
            <Text style={{ color: i === here ? c.primary : c.text, fontSize: 15, fontWeight: i === here ? '700' : '400' }}>{x.label}</Text>
          </Pressable>
        ))}
      </Sheet>
      <Sheet visible={sheet === 'size'} onClose={() => setSheet(null)} title={t('Text size')}>
        <View style={[styles.actionRow, { justifyContent: 'center' }]}>
          <Button label="A−" variant="outline" onPress={() => app.setPrefs({ fontSize: Math.max(13, fontSize - 1) })} />
          <Text style={{ color: c.text, fontSize: 16, minWidth: 48, textAlign: 'center' }}>{fontSize}</Text>
          <Button label="A+" variant="outline" onPress={() => app.setPrefs({ fontSize: Math.min(32, fontSize + 1) })} />
        </View>
      </Sheet>
      <Sheet visible={sheet === 'info'} onClose={() => setSheet(null)} title={t('Book info')}>
        <InfoRows b={b} ebook={book} />
      </Sheet>
      <Sheet visible={sheet === 'gestures'} onClose={() => setSheet(null)} title={t('Gestures')}>
        {GESTURES_BOOK.map(([g, does]) => (
          <View key={g} style={[styles.gesture, { borderBottomColor: c.border }]}>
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
  title: { fontSize: 16, fontWeight: '700' },
  page: { padding: 20, paddingBottom: 48, maxWidth: 720, width: '100%', alignSelf: 'center' },
  nav: { flexDirection: 'row', gap: 12, marginTop: 20, alignItems: 'center' },
  actions: { borderTopWidth: StyleSheet.hairlineWidth, padding: 12, gap: 10 },
  swatches: { flexDirection: 'row', justifyContent: 'space-around' },
  actionRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  bottom: { flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth },
  noteCard: { borderLeftWidth: 4, borderRadius: 10, padding: 12, gap: 6 },
  tocItem: { paddingVertical: 10, paddingRight: 10, borderRadius: 10 },
  gesture: { flexDirection: 'row', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
});
