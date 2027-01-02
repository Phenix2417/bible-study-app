// Reading an EPUB, MOBI or text book (as app.js renderBookReader): full screen, a chapter at a time. A quiet line of
// book and chapter on top and where you are at the bottom; the title bar (back, title, bookmark, ⋯) and the bar below
// (Contents, Notes, Text size) show on opening and on a tap in the middle, and slide away while reading on. Swipe, or
// tap near a side, to turn. Hold a word to select (slide to select more; drag the handles), then the bubble:
// highlight, note, copy, share, dictionary. A double tap on a word: the dictionary. Your place is kept on the server.
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, Easing, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View,
  type GestureResponderEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance, type TextStyle, type ViewInstance,
} from 'react-native';
import { GestureDetector, ScrollView as GHScrollView, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useScreenBack } from '../../lib/back';
import { usePageStrip } from '../../lib/pageStrip';
import { slices } from '../../lib/slices';
import { cmpPlace, inRange, newId, type Color, type Place } from '../../lib/bible';
import { getLang, useLang } from '../../lib/i18n';
import { extend, type Selection } from '../../lib/selection';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { bibleOnShelf, bibleVersionsOf, openBibleVersions } from './bibleShelf';
import { BookNoteEditor } from './BookNoteEditor';
import { InfoRows } from './BookOptions';
import { bookmarkAt, loadBookmarks, toggleBookmark, useBookmarks } from './bookmarks';
import { indexInSlices, indexPage, quoteIn, type Ebook, type PEl } from './epub';
import { shelfHooks } from './hooks';
import { useLiveFriendNotes } from './liveNotes';
import { libraryApi } from './local';
import { BookNoteCard, noteTime } from './noteCards';
import { PageView, partAtShare, partOfAnchor, partsOf, wordPress, type Span } from './PageView';
import {
  BottomBar, ContentsList, EASE, GesturesSheet, GoToSheet, Handle, ProgressLine, ReaderPage, RunningHead, SelectionBubble, SizePanel, TopBarSlide,
  pctText, useBarsAnim, type BubblePlace,
} from './readerChrome';
import { makeCover, uploadCover } from './addBooks';
import { deleteBookNote, forgetCover, loadCover, loadBookNotes, loadFriendBookNotes, openShelfBook, patchBook, saveBookNote, shelfOpenError, useShelf, yearOf, type BookNote, type BookPosition, type ShelfBook } from './store';
import { t } from './strings';
import { countPieces, wordAtPoint, wordBoxes, type Pt } from './pageWords';
import { BarBtn, BarMoreBtn, confirmSheet, font, mix, MoreBtn, Sheet, TextBtn, TitleBar, toast, UI_FONT, type MenuEntry } from './ui';
import { Icon } from '../../components/Icon';

// The text's scroller: on phones the gesture handler's, so the sideways swipe (a pan gesture) and the scrolling each
// win when they start their way (as in the Bible reader).
const Scroller = (Platform.OS === 'web' ? ScrollView : GHScrollView) as typeof ScrollView;
/** The text, with the sideways swipe on it (phones; on the web the reader's own touch handling does it). */
function SwipeArea({ gesture, children }: { gesture: ReturnType<typeof usePanGesture>; children: React.ReactNode }) {
  if (Platform.OS === 'web') return <>{children}</>;
  return <GestureDetector gesture={gesture}>{children}</GestureDetector>;
}

const web = Platform.OS === 'web';
const native = !web;
const tick = () => { if (native) Haptics.selectionAsync().catch(() => {}); };
const covers = (n: BookNote, p: Place) => inRange(p, n.start, n.end);
export const chapterLabel = (i: number) => t(`Chapter ${i + 1}`);
const LONG_PRESS_MS = 400;
/** How far down the screen the line a book opens at stands (below the quiet line of book and chapter). */
const TOP_LINE = 56;
const EASE_OUT: [number, number, number, number] = [0, 0, 0.58, 1]; // (CSS's ease-out)
const EASE_CSS: [number, number, number, number] = [0.25, 0.1, 0.25, 1];
// (A page's index of blocks and words, made once: the chapter beside this one and then this one share it.)
/** When a touch happened, by the event's own time (ms), so a busy moment doesn't make a tap look long. */
const touchTime = (e: GestureResponderEvent) => { const t = (e.nativeEvent as { timestamp?: number }).timestamp; return typeof t === 'number' && t > 0 ? t : Date.now(); };
const indexed = new WeakMap<PEl, ReturnType<typeof indexPage>>();
const indexOnce = (p: PEl) => { let x = indexed.get(p); if (!x) { x = indexPage(p); indexed.set(p, x); } return x; };
const none = () => undefined;
const noop = () => {};
const noSig = () => '';
/** The reader's gestures (its ⋯ → Gestures). */
export const GESTURES_BOOK: [string, string][] = [
  ['Tap at an edge, or swipe', 'Next or previous chapter'],
  ['Tap in the middle', 'Show or hide the bars'],
  ['Hold a word', 'Select text; drag the handles to select more'],
  ['Double tap a word', 'Its dictionary entry'],
  ['Tap a highlight', 'Its note'],
  ['Tap a link', 'Go to that place in the book'],
];

/** A chapter's scroller: where it is, its heights, about how much isn't drawn yet below, and whether all
 * of it is drawn and its height exact (a very long chapter's never is: see PageView). */
type Geo = { y: number; contentH: number; viewH: number; rest: number; drawn: boolean };
export type OpenAt = { chapter: number; frac?: number; block?: number; word?: number };
export default function BookReader({ b, at }: { b: ShelfBook; at?: OpenAt | null }) {
  const c = useColors();
  useLang();
  const app = useApp();
  const insets = useSafeAreaInsets();
  const { width: winW, height: winH } = useWindowDimensions();
  const api = libraryApi(app.api); // (a book kept on this device is answered here)
  const ctx = { api, server: app.server };
  const shelf = useShelf();
  const marksList = useBookmarks();
  const fontSize = app.prefs.fontSize;

  const [book, setBook] = useState<Ebook | null>(null);
  const [error, setError] = useState('');
  const [chapter, setChapter] = useState(Math.max(0, at?.chapter ?? b.position?.chapter ?? 0));
  // (The chapter's page: the one read for it, else the one prepared beside it — so a turn lands with its text at once.)
  const [loaded, setLoaded] = useState<{ i: number; page: PEl } | null>(null);
  const [fromTop, setFromTop] = useState(false);
  const [sel, setSel] = useState<Selection | null>(null);
  const [dragging, setDragging] = useState(false); // (sliding a selection, or dragging a handle: no bubble)
  const [notesAt, setNotesAt] = useState<Place | null>(null);
  const [editing, setEditing] = useState<BookNote | null>(null);
  const [panel, setPanel] = useState<null | 'contents' | 'info' | 'gestures' | 'goto'>(null);
  const [bars, setBarsState] = useState(true);
  const [sizeOpen, setSizeOpen] = useState(false);
  const showFriends = app.showFriends;
  const [progress, setProgress] = useState(b.position?.progress ?? 0);
  const barsAnim = useBarsAnim(bars);
  const setBars = (on: boolean) => { setBarsState(on); if (!on) setSizeOpen(false); };

  // The chapter being read's scroller and text — and every chapter's on the strip (this one and the two beside it), each
  // with where it's scrolled to and its height: a chapter turned to is already there, drawn and measured.
  const scroll = useRef<ScrollViewInstance | null>(null);
  const content = useRef<ViewInstance | null>(null);
  const scrolls = useRef(new Map<number, ScrollViewInstance>());
  const contents = useRef(new Map<number, ViewInstance>());
  const geos = useRef(new Map<number, Geo>());
  const geoOf = (k: number) => { let g = geos.current.get(k); if (!g) { g = { y: 0, contentH: 0, viewH: 0, rest: 0, drawn: !web }; geos.current.set(k, g); } return g; };
  const partY = useRef<number[]>([]);
  const geo = useRef<Geo>({ y: 0, contentH: 0, viewH: 0, rest: 0, drawn: !web });
  geo.current = geoOf(chapter);
  // Where to be in the chapter, until the finger moves the page: the text settles there as it's drawn. (`frac`: a share of
  // the whole height, known only once all of it is drawn — `part` is about where that is, meanwhile.)
  const target = useRef<{ frac?: number; part?: number; blk?: number; word?: number } | null>({ frac: at?.frac ?? (at ? 0 : b.position?.frac ?? 0) });
  const blockTarget = useRef<number>(at?.block || (at ? 0 : b.position?.blk || 0));
  const anchorTarget = useRef('');
  const wordTarget = useRef(at ? at.word || 0 : b.position?.word || 0);
  const [went, setWent] = useState(0); // (each jump made in the chapter on screen)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const opened = useRef(false);
  const settlingUntil = useRef(0);
  const touched = useRef(false);

  // Open the book (once kept while the app is open), its notes, friends' notes and bookmarks.
  useEffect(() => {
    let live = true;
    openShelfBook(app.server, b).then((bk) => {
      if (!live) return;
      setBook(bk);
      setChapter((ch) => Math.min(ch, bk.chapters.length - 1));
      // (A book added without its cover gets it now.)
      if (!b.hasCover && bk.coverPath) (async () => {
        const cover = await makeCover((await bk.picture(bk.coverPath!).catch(() => null))?.bytes || null);
        if (!cover) return;
        await uploadCover(ctx, b.id, cover);
        forgetCover(b.id);
        patchBook(b.id, { hasCover: true });
        loadCover(app.server, { ...b, hasCover: true });
      })().catch(() => {});
      if (b.year == null && yearOf(bk.info?.date)) { const year = yearOf(bk.info.date); patchBook(b.id, { year }); api('PUT', `/api/library/${b.id}`, { year }).catch(() => {}); }
    }).catch((e) => live && setError(shelfOpenError(e)));
    loadBookNotes(ctx, b.id);
    loadFriendBookNotes(ctx, b.id);
    loadBookmarks(app.api);
    api('PUT', `/api/library/${b.id}`, { opened: true }).catch(() => {});
    patchBook(b.id, { openedAt: Date.now(), opens: (b.opens || 0) + 1 });
    return () => { live = false; };
  }, [b.id]);

  // Chapters read from the book (kept for the ones around this one, so turning to the next or the one before is
  // immediate: they're prepared in the background once this one is on screen).
  const pages = useRef(new Map<number, PEl>());
  const pending = useRef(new Map<number, Promise<PEl>>());
  const [, pagesReady] = useState(0); // (a chapter beside this one is ready: it's drawn there, off screen)
  const getPage = (bk: Ebook, i: number) => {
    let p = pending.current.get(i);
    if (!p) {
      p = bk.render(i).then(async (pg) => {
        // (Its blocks and words counted here, a slice at a time, so drawing it has nothing heavy left to do first.)
        if (web) { const s = slices(), x = await indexInSlices(pg, s); indexed.set(pg, x); await s.rest(); partsOf(pg, x); await s.rest(); countPieces(x); await s.rest(); }
        pages.current.set(i, pg); pagesReady((n) => n + 1); return pg;
      });
      pending.current.set(i, p);
      p.catch(() => pending.current.delete(i));
    }
    return p;
  };
  useEffect(() => { pages.current.clear(); pending.current.clear(); setLoaded(null); }, [book]);
  const page = (loaded && loaded.i === chapter ? loaded.page : null) || pages.current.get(chapter) || null;
  // The chapter: rendered, indexed (blocks and words), then scrolled to the place kept or asked for.
  useEffect(() => {
    if (!book) return;
    let live = true;
    setSel(null);
    partY.current = [];
    settlingUntil.current = Date.now() + 400;
    if (!pages.current.get(chapter)) getPage(book, chapter).then((p) => live && setLoaded({ i: chapter, page: p })).catch((e) => live && setError(shelfOpenError(e)));
    // Get the next and the one before ready, a moment after this one is up; forget those further away.
    const timer = setTimeout(() => {
      if (!live) return;
      for (const k of [...pages.current.keys()]) if (Math.abs(k - chapter) > 2) { pages.current.delete(k); pending.current.delete(k); }
      for (const k of [chapter + 1, chapter - 1]) if (k >= 0 && k < book.chapters.length) getPage(book, k).catch(() => {});
    }, 1000); // (after this chapter's own drawing has finished, frame by frame)
    return () => { live = false; clearTimeout(timer); };
  }, [book, chapter]);
  const ix = useMemo(() => (page ? indexOnce(page) : null), [page]);
  const partOfBlock = (blk: number, word = 0) => (page && ix ? partsOf(page, ix).findIndex(({ span: [a, z, , w] }) => blk >= a && blk <= z && (w == null || word <= w)) : -1);

  // (The part a chapter opens at — the place asked for, or kept: drawn first, then the rest both ways.)
  const near = useMemo(() => {
    if (!page || !ix || !web) return undefined;
    const tg = target.current, blk = blockTarget.current;
    const k = blk ? partOfBlock(blk, wordTarget.current) : anchorTarget.current ? partOfAnchor(page, ix, anchorTarget.current) : tg?.part ?? (tg?.frac ? partAtShare(page, ix, tg.frac, winW, fontSize, getLang() === 'zh') : 0);
    if (tg?.frac && !blk && !anchorTarget.current) tg.part = k;
    return k > 0 ? k : undefined;
  }, [page, went]);

  const where = useCallback(() => {
    const { y, contentH, viewH, rest, drawn } = geo.current, tg = target.current;
    const frac = tg?.frac && !drawn ? tg.frac : Math.min(1, Math.max(0, y / Math.max(1, contentH + rest - viewH)));
    const n = book?.chapters.length || 1;
    return { chapter, frac, progress: Math.min(1, (chapter + frac) / n) };
  }, [book, chapter]);
  /** The same with the word at the top of the page, for coming back to just that line. */
  const whereExactly = () => {
    const root = web ? (content.current as unknown as HTMLElement | null) : null;
    const top = root && ix && geo.current.y > 12 && !(target.current?.frac && !geo.current.drawn) ? wordAtPoint(ix, root.getBoundingClientRect().left + 30, TOP_LINE + 4, root, true) : null;
    return { ...where(), ...(top ? { blk: top.verse, word: top.word } : null) };
  };
  const whereRef = useRef(whereExactly);
  whereRef.current = whereExactly;
  // (Another text size: the same line stays at the top.)
  const lastSize = useRef(fontSize);
  if (lastSize.current !== fontSize) {
    lastSize.current = fontSize;
    const { blk, word = 0 } = whereExactly() as BookPosition;
    target.current = blk ? { part: partOfBlock(blk, word || 0), blk, word: word || 0 } : target.current || { frac: 0 };
  }
  const savePosition = useCallback((now = false) => {
    if (!book) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const go = () => {
      const pos = whereRef.current();
      patchBook(b.id, { position: pos });
      api('PUT', `/api/library/${b.id}`, { position: pos }).catch(() => {});
    };
    if (now) go(); else saveTimer.current = setTimeout(go, 1500);
  }, [book, where]);
  useEffect(() => () => { if (saveTimer.current) clearTimeout(saveTimer.current); }, []);

  /** Where a part of the page (or a block in it) starts, from the top of the text. (The web: asked of the page itself.) */
  const yOf = (part: number, blk = 0, word = 0) => {
    const root = web ? (content.current as unknown as HTMLElement | null) : null;
    if (!web) return partY.current[part];
    if (!root) return undefined;
    const top = (blk ? wordBoxes(ix, { verse: blk, word }, root)[0] : null)?.top ?? root.querySelector(`[data-part="${part}"]`)?.getBoundingClientRect().top;
    return top == null ? undefined : top - root.getBoundingClientRect().top;
  };
  const settle = () => {
    const tg = target.current;
    if (!tg) return;
    const { contentH, viewH } = geo.current;
    if (blockTarget.current) { const blk = blockTarget.current, word = wordTarget.current, k = partOfBlock(blk, word); if (k >= 0) { target.current = { part: k, blk, word }; blockTarget.current = wordTarget.current = 0; settle(); return; } }
    if (tg.part != null && !(tg.frac != null && geo.current.drawn)) {
      const y = yOf(tg.part, tg.blk, tg.word);
      if (y == null) return;
      scroll.current?.scrollTo({ y: Math.max(0, y + 48 - TOP_LINE), animated: false });
    } else scroll.current?.scrollTo({ y: (tg.frac || 0) * Math.max(0, contentH - viewH), animated: false });
  };
  const settleRef = useRef(settle);
  settleRef.current = settle;
  const onPartLayout = (k: number, y: number) => {
    partY.current[k] = y;
    if (target.current?.part === k) settle();
  };
  // Turning like a book's pages: the chapters either side lie beside this one, a screen width away, on one strip that
  // the finger moves (at -chapter × width when at rest). A turn slides the next one fully in and
  // only then makes it the chapter — it's already drawn there, so there's nothing to wait for and nothing blank.
  const strip = usePageStrip(-chapter * winW);
  const sliding = useRef(false);
  useLayoutEffect(() => { if (!sliding.current) strip.set(-chapter * winW); }, [chapter, winW]);
  // Another chapter is the one read: its own scroller and text; the others go back to their tops, as they'd be turned to.
  useLayoutEffect(() => {
    scroll.current = scrolls.current.get(chapter) || null;
    content.current = contents.current.get(chapter) || null;
    lastTop.current = geoOf(chapter).y;
    for (const [k, x] of scrolls.current) if (k !== chapter && geoOf(k).y) { x.scrollTo({ y: 0, animated: false }); geoOf(k).y = 0; }
    for (const k of [...geos.current.keys()]) if (k !== chapter && !scrolls.current.has(k)) geos.current.delete(k);
    settle();
    if (opened.current) { setProgress(Math.round(where().progress * 2000) / 2000); savePosition(); }
  }, [chapter]);
  const show = (i: number, opts: { frac?: number; anchor?: string; block?: number; slide?: number } = {}) => {
    if (!book) return;
    savePosition(true);
    // Turning to another page or chapter hides the bars (a tap in the middle brings them back); opening the book doesn't.
    if (opened.current) setBars(false);
    setSel(null);
    const to = Math.max(0, Math.min(book.chapters.length - 1, i));
    target.current = { frac: opts.frac || 0 };
    // (Landing at the top — a turn — its text is drawn a screenful first, the rest frame by frame: see PageView.)
    setFromTop(!opts.frac && !opts.anchor && !opts.block);
    blockTarget.current = opts.block || 0;
    anchorTarget.current = opts.anchor || '';
    if (to === chapter && page) {
      if (opts.anchor) { const k = partOfAnchor(page, ix!, opts.anchor); if (k >= 0) target.current = { part: k }; }
      if (opts.block) { const k = partOfBlock(opts.block); if (k >= 0) target.current = { part: k, blk: opts.block }; }
      setWent((x) => x + 1); // (that part is drawn first, if it isn't yet)
      settle();
      return;
    }
    setChapter(to);
  };
  useEffect(() => { if (page) opened.current = true; }, [page]);
  useEffect(() => {
    if (page && anchorTarget.current) { const k = partOfAnchor(page, ix!, anchorTarget.current); if (k >= 0) target.current = { part: k }; anchorTarget.current = ''; }
  }, [page]);

  // Reading on down the page slides the bars away (the reader's own scrolling, not the jump made opening a page).
  const lastTop = useRef(0);
  const onScroll = (k: number, e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    Object.assign(geoOf(k), { y: contentOffset.y, contentH: contentSize.height, viewH: layoutMeasurement.height });
    if (k !== chapterRef.current) return;
    const top = contentOffset.y;
    if (touched.current && Date.now() > settlingUntil.current && top > lastTop.current + 6 && top > 60 && !selRef.current) setBars(false);
    lastTop.current = top;
    setProgress(Math.round(where().progress * 2000) / 2000); // (only as fine as the percentage shows)
    savePosition();
    if (selRef.current) placeLater();
  };

  // Notes in this chapter: mine (the newest colour wins) and friends' (underlined).
  const mine = useMemo(() => (shelf.notes[b.id] || []).filter((n) => n.chapter === chapter).sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0)), [shelf.notes, b.id, chapter]);
  const friends = useMemo(() => (showFriends ? (shelf.friendNotes[b.id] || []).filter((n) => n.chapter === chapter) : []), [shelf.friendNotes, b.id, chapter, showFriends]);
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

  // The words' look: a highlight's colour filling its line (padded to the line's height, so rows meet), the selection's
  // (over a highlight, the highlight showing through), a friend's underline in their colour.
  // (.book-body:lang(zh): the page's language is the interface's — 1.9 line height in Chinese)
  const zh = getLang() === 'zh';
  const lhPx = fontSize * (zh ? 1.9 : 1.75);
  // (--hl-pad: the colour reaching the top and bottom of its line; a heading's lines are 1.3, the text's lhPx)
  const padFor = (fs: number) => (web ? Math.max(0, ((fs === fontSize ? lhPx : fs * 1.3) - fs * 1.16) / 2) : 0);
  const pad = padFor(fontSize);
  const selOn = (col?: Color) => (col ? mix('#f2a63b', c.scheme === 'dark' ? 0.32 : 0.28, c.highlight[col]) : c.sel);
  const FRIEND: Record<Color, string> = { yellow: '#d9b44a', green: '#5fbf80', blue: '#6c9de0', pink: '#e27aa9', purple: '#a78be6' };
  const lookOf = (k: string, selected: boolean, fs = fontSize): TextStyle | undefined => {
    const pad = padFor(fs);
    const mc = marks.color.get(k), fc = marks.friend.get(k);
    if (!selected && !mc && !fc) return undefined;
    const bg = selected ? selOn(mc) : mc ? c.highlight[mc] : undefined;
    return {
      ...(bg ? { backgroundColor: bg, ...(web ? { paddingTop: pad, paddingBottom: pad, paddingLeft: 1, paddingRight: 1, marginLeft: -1, marginRight: -1 } : null) } : null),
      ...(mc || selected ? { color: c.text } : null),
      ...(fc ? { textDecorationLine: 'underline', textDecorationColor: FRIEND[fc], ...(web ? { textDecorationThickness: 3, textUnderlineOffset: 6 } as object : null) } : null),
    } as TextStyle;
  };
  // (A highlight's first and last words: the marker stroke's rough ends, as the web app's clip-path shapes.)
  const ends = useMemo(() => {
    const s = new Set<string>(), e = new Set<string>();
    const top = (p: Place) => { let hit: BookNote | null = null; for (const x of mine) if (covers(x, p)) hit = x; return hit; };
    for (const x of mine) { if (top(x.start) === x) s.add(`${x.start.verse}:${x.start.word}`); if (top(x.end) === x) e.add(`${x.end.verse}:${x.end.word}`); }
    return { s, e };
  }, [mine]);
  const capStyle = (k: string, fs: number): object | null => {
    if (!web || !marks.color.get(k)) return null;
    const hs = ends.s.has(k), he = ends.e.has(k);
    if (!hs && !he) return null;
    const clip = hs && he ? 'polygon(.16em -1px, calc(100% - .08em) -1px, 100% 22%, calc(100% - .05em) 58%, calc(100% - .14em) calc(100% + 1px), .04em calc(100% + 1px), 0 72%, .1em 40%, .02em 14%)'
      : hs ? 'polygon(.16em -1px, calc(100% + 2px) -1px, calc(100% + 2px) calc(100% + 1px), .04em calc(100% + 1px), 0 72%, .1em 40%, .02em 14%)'
      : 'polygon(-2px -1px, calc(100% - .08em) -1px, 100% 22%, calc(100% - .05em) 58%, calc(100% - .14em) calc(100% + 1px), -2px calc(100% + 1px))';
    return { clipPath: clip, ...(hs ? { paddingLeft: fs * 0.22, marginLeft: -fs * 0.22 } : null), ...(he ? { paddingRight: fs * 0.26, marginRight: -fs * 0.26 } : null) };
  };
  const wordStyle = (blk: number, w: number, fs: number) => {
    const k = `${blk}:${w}`, selected = !!sel && inRange({ verse: blk, word: w }, sel.start, sel.end);
    const look = lookOf(k, selected, fs);
    const cap = selected ? null : capStyle(k, fs);
    return cap ? ({ ...look, ...cap } as TextStyle) : look;
  };
  // A note's mark just after its last word: mine with words written, a pencil; a friend's, their initial in their colour.
  const noteMarks = useMemo(() => {
    const m = new Map<string, { mine: boolean; color: Color; letter: string; id: string }>();
    for (const x of mine) if (x.body && !m.has(`${x.end.verse}:${x.end.word}`)) m.set(`${x.end.verse}:${x.end.word}`, { mine: true, color: x.color, letter: '', id: x.id });
    for (const x of friends) { const k = `${x.end.verse}:${x.end.word}`; if (!m.has(k)) m.set(k, { mine: false, color: x.color, letter: [...(x.author?.displayName || x.author?.username || '?')][0].toUpperCase(), id: x.id }); }
    return m;
  }, [mine, friends]);
  const MARK_BG: Record<Color, string> = { yellow: '#a8862a', green: '#37844f', blue: '#3f6aa6', pink: '#a3466f', purple: '#7356b0' };
  const afterWord = (blk: number, w: number, fs: number) => {
    const m = noteMarks.get(`${blk}:${w}`);
    if (!m) return null;
    const em = fs * 0.55, size = em * 1.05; // (.mark: .55em text, 1.05em round, .15em either side, raised .35em)
    return (
      <View {...({ dataSet: { note: `${blk}:${w}` } } as object)} accessibilityRole="button" accessibilityLabel={t(m.mine ? 'Your note' : 'Note from')}
        style={{ width: size, height: size, borderRadius: size / 2, marginHorizontal: em * 0.15, alignItems: 'center', justifyContent: 'center',
          backgroundColor: m.mine ? c.surface : MARK_BG[m.color], transform: [{ translateY: -em * 0.35 }] }}>
        {m.mine ? <Icon name="pencil" size={em * 0.8} color={c.primary} strokeWidth={2.4} />
          : <Text style={{ color: '#fff', fontFamily: UI_FONT, fontSize: em, fontWeight: '600', lineHeight: em }}>{m.letter}</Text>}
      </View>
    );
  };
  const gapStyle = (blk: number, w: number): TextStyle | undefined => {
    const a = { verse: blk, word: w }, z = { verse: blk, word: w + 1 };
    const selected = !!sel && inRange(a, sel.start, sel.end) && inRange(z, sel.start, sel.end);
    const mc = marks.color.get(`${blk}:${w}`), same = mc && mc === marks.color.get(`${blk}:${w + 1}`);
    if (!selected && !same) return undefined;
    const bg = selected ? selOn(same ? mc : undefined) : c.highlight[mc!];
    return { backgroundColor: bg, ...(web ? { paddingTop: pad, paddingBottom: pad } : null) };
  };
  // Each part is drawn again only when the look of its words changes.
  const sigOf = ([first, last, w0 = 0, w1 = Infinity]: Span) => {
    if (!first) return '';
    const a = { verse: first, word: w0 }, z = { verse: last, word: w1 };
    const meets = (x: { start: Place; end: Place }) => cmpPlace(x.end, a) >= 0 && cmpPlace(x.start, z) <= 0;
    let s = '';
    if (sel && meets(sel)) s += `s${sel.start.verse}.${sel.start.word}-${sel.end.verse}.${sel.end.word}`;
    for (const n of [...mine, ...friends]) if (meets(n)) s += `|${n.id}${n.color}${n.start.verse}.${n.start.word}-${n.end.verse}.${n.end.word}`;
    return s;
  };

  // (The page is gone through again only when one of these changes, not for the bars, the progress or the handles.)
  const look = useMemo(() => ({}), [sel, mine, friends, showFriends]);

  /* ----- Selection, taps and turning (attachReaderGestures, enableChapterSwipe) ----- */
  const rootEl = () => (web ? (content.current as unknown as HTMLElement | null) : null);
  const notesOn = (p: Place) => ({ mine: mine.filter((n) => covers(n, p)), friends: friends.filter((n) => covers(n, p)) });
  const sideOf = (x: number) => { const zone = Math.max(42, winW * 0.12); return x < zone ? -1 : x > winW - zone ? 1 : 0; };
  const turnTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const turn = (dir: number) => {
    if (!book) return;
    setBars(false);
    const to = chapter + dir;
    if (to < 0 || to >= book.chapters.length) { toast(dir > 0 ? 'This is the end of the book.' : 'This is the beginning of the book.'); return; }
    show(to, { slide: dir });
  };
  const canTurn = (dir: number) => !!book && chapter + dir >= 0 && chapter + dir < book.chapters.length;
  /** Turn with the slide: this chapter goes out to the side (from wherever the finger left it), then the next comes in. */
  const slideTurn = (dir: number) => {
    if (sliding.current) return;
    if (!canTurn(dir)) { settleSlide(); turn(dir); return; }
    sliding.current = true;
    strip.slide(-(chapter + dir) * winW, 240, EASE_OUT, () => { sliding.current = false; turnRef.current(dir); });
  };
  const slideTurnRef = useRef(slideTurn);
  slideTurnRef.current = slideTurn;
  const canTurnRef = useRef(canTurn);
  canTurnRef.current = canTurn;
  /** Where the chapter is while a finger moves it: with the finger, or held back at the book's first or last. */
  const chapterRef = useRef(chapter);
  chapterRef.current = chapter;
  const follow = (dx: number) => { if (!sliding.current) strip.set(-chapterRef.current * winW + (canTurnRef.current(dx < 0 ? 1 : -1) ? dx : dx * 0.3)); };
  const dictionaryFor = (s: Selection) => {
    if (!ix) return;
    const words: string[] = [];
    for (let v = s.start.verse; v <= s.end.verse; v++) (ix.words[v - 1] || []).forEach((x, w) => { if (inRange({ verse: v, word: w }, s.start, s.end)) words.push(x.t); });
    shelfHooks.openDictionary?.({ text: quoteIn(ix, s.start, s.end), words, lang: book?.lang });
  };
  const lastTap = useRef<{ word: Pt; time: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  /** A short tap: on a word, it waits to see if a second comes (a double tap: the dictionary). */
  const tapAt = (word: Pt | null, x: number, link: string | null) => {
    const now = Date.now();
    if (word && lastTap.current && now - lastTap.current.time < 320 && !cmpPlace(lastTap.current.word, word)) {
      clearTimeout(lastTap.current.timer); lastTap.current = null;
      setBars(false);
      dictionaryFor({ anchor: word, start: word, end: word });
      return;
    }
    const single = () => {
      if (selRef.current) { setSel(null); return; }
      if (link) { const [file, anchor] = link.split('#'); if (book) { const i = book.chapters.findIndex((ch) => ch.href === file); if (i >= 0) show(i, { anchor }); } return; }
      if (sideOf(x)) return; // (a tap near a side turns the page, and only that)
      const here = word ? notesOn(word) : { mine: [], friends: [] };
      if (here.mine.length || here.friends.length) setNotesAt(word);
      else setBarsState((v) => { if (v) setSizeOpen(false); return !v; });
    };
    if (!word) { single(); return; }
    if (lastTap.current) clearTimeout(lastTap.current.timer);
    // (Done at once — a second tap on the word then hides the bars again and opens the dictionary. Only a word with a
    // note waits, so a double tap doesn't open the note first.)
    const on = notesOn(word);
    if (!on.mine.length && !on.friends.length) {
      lastTap.current = { word, time: now, timer: setTimeout(() => { lastTap.current = null; }, 320) };
      single();
      return;
    }
    lastTap.current = { word, time: now, timer: setTimeout(() => { lastTap.current = null; single(); }, 280) };
  };
  type Press = { x: number; y: number; t: number; word: Pt | null; link: string | null; sliding: boolean; moved: boolean; horiz: boolean | null; dx: number; timer: ReturnType<typeof setTimeout> | null; lastX: number; lastY: number };
  const press = useRef<Press | null>(null);
  const nativeWord = useRef<Pt | null>(null);
  const cancelHold = () => { if (press.current?.timer) clearTimeout(press.current.timer); if (press.current) press.current.timer = null; };
  const settleSlide = () => { if (!sliding.current) strip.slide(-chapterRef.current * winW, 180, EASE_CSS); };
  const gestures = {
    onStartShouldSetResponderCapture: (e: GestureResponderEvent) => {
      touched.current = true;
      if (turnTimer.current) { clearTimeout(turnTimer.current); turnTimer.current = null; }
      const target = e.target as unknown as HTMLElement;
      if (web && target?.closest?.('[data-handle]')) return false;
      const { pageX: x, pageY: y } = e.nativeEvent;
      const word = web ? wordAtPoint(ix, x, y, rootEl()) : null;
      const link = web ? (target?.closest?.('[data-link]') as HTMLElement | null)?.dataset.link || null : null;
      const mark = web ? (target?.closest?.('[data-note]') as HTMLElement | null)?.dataset.note : null;
      if (mark) { const [v, w] = mark.split(':').map(Number); press.current = null; setTimeout(() => setNotesAt({ verse: v, word: w }), 0); return false; }
      nativeWord.current = null;
      if (!web) {
        // (The word pressed, from what the press landed on — see `wordPress` in PageView.)
        const m = /^w-(\d+)-(\d+)$/.exec(String((e.target as unknown as { id?: unknown } | null)?.id ?? ''));
        if (m) { wordPress.byTarget = true; nativeWord.current = { verse: +m[1], word: +m[2] }; }
      }
      const p: Press = { x, y, t: touchTime(e), word, link, sliding: false, moved: false, horiz: null, dx: 0, timer: null, lastX: x, lastY: y };
      press.current = p;
      p.timer = setTimeout(() => {
        p.timer = null;
        const w = p.word || nativeWord.current;
        // (Held, and no word found while words have no press handler of their own: this phone doesn't say what a press
        // landed on after all — words get their handlers back, and the page is drawn again with them.)
        if (!w && !web && wordPress.byTarget && press.current === p && !p.moved) { wordPress.byTarget = false; pagesReady((n) => n + 1); return; }
        if (press.current !== p || p.moved || !w) return;
        p.sliding = true;
        p.word = w;
        tick();
        setDragging(true);
        setSel({ anchor: w, start: w, end: w });
      }, LONG_PRESS_MS);
      return false;
    },
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponderCapture: (e: GestureResponderEvent) => {
      const p = press.current;
      if (!p) return false;
      if (p.sliding) return web;
      // (Phones: a sideways swipe is the pan gesture's — `swipe` below — so it never fights the scrolling.)
      const dx = e.nativeEvent.pageX - p.x, dy = e.nativeEvent.pageY - p.y;
      return web && !selRef.current && Math.hypot(dx, dy) > 10 && Math.abs(dx) > Math.abs(dy) * 1.3;
    },
    onResponderTerminationRequest: () => !(press.current?.horiz || press.current?.sliding),
    onResponderMove: (e: GestureResponderEvent) => {
      const p = press.current;
      if (!p) return;
      const { pageX: x, pageY: y } = e.nativeEvent;
      p.lastX = x; p.lastY = y;
      if (p.sliding) { extendTo(x, y, p.word!); autoScrollFor(y, () => press.current && extendTo(press.current.lastX, press.current.lastY, p.word!)); return; }
      const dx = x - p.x, dy = y - p.y;
      if (!p.moved && Math.hypot(dx, dy) > 10) { p.moved = true; cancelHold(); p.horiz = web && Math.abs(dx) > Math.abs(dy) * 1.3 && !selRef.current; }
      if (p.horiz) { p.dx = dx; follow(dx); }
    },
    onResponderRelease: (e: GestureResponderEvent) => {
      const p = press.current;
      press.current = null;
      stopAutoScroll();
      if (!p) return;
      cancelHold();
      if (p.sliding) { setDragging(false); return; }
      if (p.horiz) { if (Math.abs(p.dx) > 75) slideTurn(p.dx < 0 ? 1 : -1); else settleSlide(); return; }
      // (How long the finger was down, by the touch's own times: just after a turn the app is busy drawing the new page
      // and gets to a tap late — by the clock a quick tap looked long, and the first tap on a new page was lost.)
      if (p.moved || touchTime(e) - p.t > 350) return;
      // A tap near a side turns the page at once (no waiting to see whether a second tap comes).
      const side = sideOf(e.nativeEvent.pageX);
      if (side && !selRef.current && !p.link) { slideTurnRef.current(side); return; }
      tapAt(p.word, p.x, p.link);
    },
    onResponderTerminate: () => {
      const p = press.current;
      press.current = null;
      stopAutoScroll();
      if (p?.timer) clearTimeout(p.timer);
      if (p?.horiz) settleSlide();
      if (p?.sliding) setDragging(false);
    },
  };
  // Phones: the sideways swipe is a pan gesture (as the Bible reader's). It takes over only once the finger has gone 14
  // points sideways before 12 up or down, so it never fights the scrolling and the scrolling never cuts it short (the
  // touch handling above lost it to the scroller whenever the finger drifted up or down a little). (Not while text is
  // selected or being selected.)
  const turnRef = useRef(turn);
  turnRef.current = turn;
  const swipe = usePanGesture({
    enabled: native && !sel && !dragging,
    activeOffsetX: [-14, 14],
    failOffsetY: [-12, 12],
    runOnJS: true,
    disableReanimated: true,
    onActivate: () => { cancelHold(); press.current = null; },
    onUpdate: (e) => follow(e.translationX),
    onDeactivate: (e) => {
      // (As the Bible reader: 75 sideways, and clearly more sideways than up or down. A "quick flick" rule (v386) turned
      // chapters when a thumb only meant to scroll — removed.)
      const dx = e.translationX, dy = e.translationY;
      if (!e.canceled && Math.abs(dx) > 75 && Math.abs(dx) > Math.abs(dy) * 1.5) slideTurnRef.current(dx < 0 ? 1 : -1);
      else settleSlide();
    },
    onFinalize: (e) => {
      if (e.canceled) settleSlide();
    },
  });
  // The web: while a finger moves the selection (held on a word, or a handle) the page must not scroll under it — the
  // browser would take the finger over and end the move — and a hold opens no menu of the browser's.
  const holding = useRef(false);
  const area = useRef<ViewInstance>(null);
  useEffect(() => {
    const el = web ? (area.current as unknown as HTMLElement | null) : null;
    if (!el) return;
    // (Once the finger — or a wheel — moves the page it's where the reader wants it: it used to be put back where the
    // chapter opened each time a little more of it was drawn, so scrolling a long chapter seemed stuck.)
    let from = 0;
    const down = (e: TouchEvent) => { from = e.touches[0]?.clientY ?? 0; };
    const move = (e: TouchEvent) => {
      if (holding.current || press.current?.sliding) e.preventDefault();
      else if (Math.abs((e.touches[0]?.clientY ?? from) - from) > 6) target.current = null;
    };
    const wheel = () => { target.current = null; touched.current = true; };
    const menu = (e: Event) => e.preventDefault();
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('wheel', wheel, { passive: true });
    el.addEventListener('contextmenu', menu);
    return () => { el.removeEventListener('touchstart', down); el.removeEventListener('touchmove', move); el.removeEventListener('wheel', wheel); el.removeEventListener('contextmenu', menu); };
  }, []);
  const extendTo = (x: number, y: number, from: Pt) => {
    const w = wordAtPoint(ix, x, y, rootEl(), true);
    if (!w) return;
    const next = extend(from, w);
    const cur = selRef.current;
    if (!cur || cmpPlace(cur.start, next.start) || cmpPlace(cur.end, next.end)) setSel(next);
  };
  // (Phones: a word's own press tells which word; a short tap on it, or holding it.)
  const onWordIn = useCallback((blk: number, w: number) => { nativeWord.current = { verse: blk, word: w }; }, []);
  useEffect(() => () => { if (turnTimer.current) clearTimeout(turnTimer.current); }, []);

  // Moving the selection near the top or bottom of the text scrolls it.
  const auto = useRef<{ raf: number } | null>(null);
  const autoScrollFor = (y: number, onTick: () => void) => {
    if (auto.current) cancelAnimationFrame(auto.current.raf);
    const text = textArea();
    const edge = text.top + 50, bottomEdge = text.bottom - 60;
    const speed = y < edge ? -(edge - y) / 4 : y > bottomEdge ? (y - bottomEdge) / 4 : 0;
    if (!speed) { auto.current = null; return; }
    target.current = null;
    const step = () => {
      geo.current.y = Math.max(0, geo.current.y + speed);
      scroll.current?.scrollTo({ y: geo.current.y, animated: false });
      onTick();
      auto.current = { raf: requestAnimationFrame(step) };
    };
    auto.current = { raf: requestAnimationFrame(step) };
  };
  const stopAutoScroll = () => { if (auto.current) cancelAnimationFrame(auto.current.raf); auto.current = null; };

  // The handles (the web: placed by the words' own boxes) and where the bubble goes.
  const barH = useRef({ top: 60, bottom: 70 });
  const textArea = () => (bars ? { top: barH.current.top, bottom: winH - barH.current.bottom } : { top: 0, bottom: winH });
  const [hpos, setHpos] = useState<{ s: [number, number, number] | null; e: [number, number, number] | null }>({ s: null, e: null });
  const [bubble, setBubble] = useState<BubblePlace>(null);
  const placeNow = () => {
    const s = selRef.current, root = rootEl();
    if (!web || !s || !root) { setHpos({ s: null, e: null }); setBubble(null); return; }
    const a = wordBoxes(ix, s.start, root)[0], z = wordBoxes(ix, s.end, root).pop();
    if (!a || !z) return;
    const box = root.getBoundingClientRect();
    setHpos({ s: [a.left - box.left, a.top - box.top, a.height], e: [z.right - box.left, z.top - box.top, z.height] });
    const area = textArea();
    const off = z.bottom < area.top || a.top > area.bottom;
    const x = Math.abs(a.top - z.top) < 4 ? (a.left + z.right) / 2 : a.left + Math.min(60, a.width / 2);
    setBubble(off ? null : { x, top: a.top, bottom: z.bottom, area, width: winW });
  };
  const placeTimer = useRef<number | null>(null);
  const placeLater = () => { if (placeTimer.current == null) placeTimer.current = requestAnimationFrame(() => { placeTimer.current = null; placeNow(); }); };
  useLayoutEffect(() => { placeLater(); }, [sel, fontSize, bars, page]);

  // (What a drag started from, kept in a ref: the reader is drawn again as the selection moves, and the handle then has
  // new handlers — with values of their own, the selection used to jump to the chapter's start.)
  const drag = useRef({ dx: 0, dy: 0, anchor: { verse: 0, word: 0 } as Pt, x: 0, y: 0 });
  const handleDrag = (role: 'start' | 'end') => {
    const update = () => {
      const { x, y, dx, dy, anchor } = drag.current;
      const p = wordAtPoint(ix, x - dx, y - dy, rootEl(), true);
      if (!p) return;
      const next = extend(anchor, p);
      const cur = selRef.current;
      if (!cur || cmpPlace(cur.start, next.start) || cmpPlace(cur.end, next.end)) setSel(next);
    };
    return {
      dataSet: { handle: role },
      onStartShouldSetResponder: () => true,
      onResponderTerminationRequest: () => false,
      onResponderGrant: (e: GestureResponderEvent) => {
        const s = selRef.current!;
        const anchor = role === 'start' ? s.end : s.start;
        const rects = wordBoxes(ix, role === 'start' ? s.start : s.end, rootEl());
        const r = role === 'start' ? rects[0] : rects[rects.length - 1];
        const { pageX: x, pageY: y } = e.nativeEvent;
        const grab = r ? { dx: x - (role === 'start' ? r.left + 2 : r.right - 2), dy: y - (r.top + r.height / 2) } : { dx: 0, dy: role === 'start' ? -24 : 24 };
        drag.current = { ...grab, anchor, x, y };
        holding.current = true;
        setDragging(true);
      },
      onResponderMove: (e: GestureResponderEvent) => { Object.assign(drag.current, { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY }); update(); autoScrollFor(drag.current.y, update); },
      onResponderRelease: () => { holding.current = false; stopAutoScroll(); setDragging(false); },
      onResponderTerminate: () => { holding.current = false; stopAutoScroll(); setDragging(false); },
    };
  };

  /* ----- What the bubble does ----- */
  const chapterTitle = book ? book.chapterTitle(chapter) : '';
  const quote = () => (sel && ix ? quoteIn(ix, sel.start, sel.end).slice(0, 4000) : '');
  const draft = (color: Color): BookNote => ({ id: newId(), lib: b.id, chapter, start: { ...sel!.start }, end: { ...sel!.end }, color, quote: quote(), body: '', createdAt: Date.now() });
  const highlight = (color: Color) => {
    const note = draft(color);
    setSel(null);
    toast('Highlighted');
    saveBookNote(ctx, note).catch((e: any) => toast(t(`Couldn't save the note: ${e?.message || e}`)));
  };
  const copy = async () => {
    const q = quote();
    setSel(null);
    try { await Clipboard.setStringAsync(q); toast('Copied'); } catch { toast("Couldn't copy"); }
  };
  const share = (n?: BookNote) => {
    const s = n || (sel ? draft('yellow') : null);
    if (!s) return;
    setSel(null);
    shelfHooks.shareToChat?.({ lib: b.id, title: b.title, format: b.format, chapter: s.chapter, start: s.start, end: s.end, quote: s.quote, where: chapterTitle, note: n?.body, noteId: n?.id });
  };

  const place = () => { const { frac, blk = null, word = null } = whereExactly() as BookPosition; return ({ kind: 'book' as const, book: b.id, chapter, frac, blk, word, title: b.title, label: chapterTitle || chapterLabel(chapter) }); };
  const marked = !!(marksList && bookmarkAt('book', b.id, chapter));
  const openAsBible = async () => {
    savePosition(true);
    const found = await bibleVersionsOf(ctx, b, app.refreshVersions);
    if (found.length) { openBibleVersions(app.setPosition, found); return; }
    if (!(await confirmSheet({ title: t('Open as Bible'), action: t('Add as Bible'), danger: false,
      message: t(`“${b.title}” isn't in the Bible reader yet. Add it as a Bible? The app reads its books, chapters and verses and shows you what it found first.`) }))) return;
    router.push({ pathname: '/library/add-bible', params: { lib: b.id, open: '1' } });
  };
  const back = () => { setSel(null); savePosition(true); router.canGoBack() ? router.back() : router.replace('/shelf'); };
  // Android's back: what's open in the reader first, then the back arrow (also while the bars are hidden).
  useScreenBack(back);
  useScreenBack(() => setSizeOpen(false), sizeOpen);
  useScreenBack(() => setSel(null), !!sel);
  const notesPage = () => { savePosition(true); router.push({ pathname: '/library/notes', params: { lib: b.id } }); };
  const menu = (): MenuEntry[] => [
    { id: 'bk-contents', label: 'Contents', icon: 'contents', action: () => setPanel('contents') },
    { id: 'bk-goto', label: 'Go to chapter…', icon: 'read', action: () => setPanel('goto') },
    { id: 'bk-notes', label: 'Notes', icon: 'notes', action: notesPage },
    { id: 'bk-friends', label: "Friends' notes", icon: 'friendsNotes', toggle: { get: () => app.showFriends, set: (on) => { app.setSetting('showFriends', on); if (on) loadFriendBookNotes(ctx, b.id); } } },
    { id: 'bookmarks', label: 'Bookmarks', icon: 'bookmarks', action: () => { savePosition(true); router.push({ pathname: '/library/bookmarks', params: { lib: b.id } }); } },
    ...(bibleOnShelf(b, book) ? [{ id: 'bk-bible', label: 'Open as Bible', icon: 'read' as const, action: openAsBible }] : []),
    { id: 'bk-size', label: 'Text size', icon: 'sliders', action: () => { setBars(true); setSizeOpen(true); } },
    { id: 'bk-info', label: 'Book info', icon: 'info', action: () => setPanel('info') },
    { id: 'gestures-book', label: 'Gestures', icon: 'hand', action: () => setPanel('gestures') },
  ];

  const atNotes = notesAt ? notesOn(notesAt) : null;
  const n = book?.chapters.length || 0;
  const entries = book ? (book.toc.length ? book.toc : book.chapters.map((_, i) => ({ label: book.chapterTitle(i) || chapterLabel(i), chapter: i, depth: 0, anchor: '' }))).filter((x) => x.chapter >= 0) : [];
  const here = entries.reduce((best, x, i) => (x.chapter <= chapter ? i : best), 0);
  const running = chapterTitle && chapterTitle !== b.title ? `${b.title} · ${chapterTitle}` : b.title;
  const showBubble = !!sel && !dragging;
  const current = sel ? mine.find((x) => !cmpPlace(x.start, sel.start) && !cmpPlace(x.end, sel.end))?.color : null;

  return (
    <View style={{ flex: 1, backgroundColor: c.background, overflow: 'hidden' }}>
      <RunningHead text={running} />
      {/* (the whole page, margins too, takes the taps, holds and swipes) */}
      <View ref={area} {...gestures} style={[{ flex: 1 }, web ? ({ touchAction: 'pan-y', userSelect: 'none' } as object) : null]}>
        {/* The strip of pages: the chapter before, this one, the next, side by side (see `strip`), each a pane that stays as
            it is when it's turned to — its top is already drawn, and the rest follows. */}
        <Animated.View ref={strip.ref} style={[styles.strip, { left: (chapter - 1) * winW, width: 3 * winW }, strip.style]}>
        {[chapter - 1, chapter, chapter + 1].map((k) => {
          const on = k === chapter;
          const pg = on ? page : pages.current.get(k) || null;
          if (!on && (!pg || !book)) return null;
          const pix = pg && book ? indexOnce(pg) : null;
          return (
        <View key={k} style={[styles.pane, { left: (k - chapter + 1) * winW, width: winW }]} pointerEvents={on ? 'auto' : 'none'}>
        {/* (touchAction on the scroller itself: a sideways swipe is the reader's, never the browser's own panning) */}
        <Scroller ref={(x: ScrollViewInstance | null) => { if (x) scrolls.current.set(k, x); else scrolls.current.delete(k); if (k === chapterRef.current) scroll.current = x; }}
          scrollEnabled={on} style={[{ flex: 1 }, web ? ({ touchAction: 'pan-y' } as object) : null]} contentContainerStyle={[styles.scroll, { paddingTop: 48 + (native ? insets.top : 0), paddingBottom: 56 + insets.bottom }]}
          onScroll={(e) => onScroll(k, e)} scrollEventThrottle={16}
          onScrollBeginDrag={() => { touched.current = true; target.current = null; }}
          onLayout={(e) => { geoOf(k).viewH = e.nativeEvent.layout.height; }}
          onContentSizeChange={(_w, h) => { geoOf(k).contentH = h; if (k === chapterRef.current) settle(); }}>
          {on && error ? <Text style={[font(16), { color: c.danger, marginBottom: 16 }]}>{error}</Text> : null}
          {on && !page && !error ? <ActivityIndicator color={c.primary} style={{ marginTop: 40 }} /> : null}
          {pg && pix && book ? (
            <SwipeArea gesture={swipe}>
            <View ref={(x: ViewInstance | null) => { if (x) contents.current.set(k, x); else contents.current.delete(k); if (k === chapterRef.current) content.current = x; }} style={{ paddingHorizontal: 2 }}>
              <PageView root={pg} ix={pix} ebook={book} c={c} fontSize={fontSize} zh={zh} wordStyle={on ? wordStyle : none} gapStyle={on ? gapStyle : none}
                onWordIn={on ? onWordIn : undefined} afterWord={on ? afterWord : undefined} onLink={(file, anchor) => { const i = book.chapters.findIndex((ch) => ch.href === file); if (i >= 0) show(i, { anchor }); }}
                sigOf={on ? sigOf : noSig} onPartLayout={on && !web ? onPartLayout : noop} look={on ? look : ''} 
                onRest={web ? (px, all) => { const g = geoOf(k); g.rest = px; if (g.drawn === all) return; g.drawn = all; if (k === chapterRef.current) settleRef.current(); } : undefined}
                {...(on ? { near, firstChars: near ? undefined : web || fromTop ? 3500 : undefined } : { onlyChars: 3500 })} />
              <View style={[styles.nav, { borderTopColor: c.border }]}>
                {k > 0 ? <TextBtn label={t('‹ Previous')} size={16} onPress={() => slideTurn(-1)} /> : <View />}
                {k < n - 1 ? <TextBtn label={t('Next ›')} size={16} onPress={() => slideTurn(1)} />
                  : <Text style={[font(14, '400', 1.4), { color: c.muted }]}>{t('The end')}</Text>}
              </View>
              {on && web && sel && hpos.s && hpos.e ? (
                <>
                  <Handle role="start" x={hpos.s[0]} top={hpos.s[1]} height={hpos.s[2]} handlers={handleDrag('start')} />
                  <Handle role="end" x={hpos.e[0]} top={hpos.e[1]} height={hpos.e[2]} handlers={handleDrag('end')} />
                </>
              ) : null}
            </View>
            </SwipeArea>
          ) : null}
        </Scroller>
        </View>
          );
        })}
        </Animated.View>
      </View>
      <ProgressLine at={n ? t(`Chapter ${chapter + 1} of ${n}`) : ''} pct={pctText(progress)} />

      <TopBarSlide shown={barsAnim}>
        <View onLayout={(e) => (barH.current.top = e.nativeEvent.layout.height)}>
          <TitleBar onBack={back} backLabel="Back to shelf" title={b.title}
            actions={<BarBtn icon="bookmark" label={marked ? 'Remove bookmark' : 'Bookmark'} filled={marked} color={marked ? c.primary : c.text} onPress={() => book && toggleBookmark(app.api, place())} />}
            menu={<BarMoreBtn lang={false} items={menu} />} />
        </View>
      </TopBarSlide>
      {sizeOpen && bars ? <SizePanel size={fontSize} onSize={(s) => app.setPrefs({ fontSize: s })} /> : null}
      <BottomBar shown={barsAnim}>
        <View onLayout={(e) => (barH.current.bottom = e.nativeEvent.layout.height + 14 + insets.bottom)} style={styles.toolbarRow}>
          <BarBtn icon="contents" label="Contents" onPress={() => setPanel('contents')} />
          <BarBtn icon="notes" label="Notes" onPress={notesPage} />
          <BarBtn icon="sliders" label="Text size" on={sizeOpen} onPress={() => setSizeOpen((v) => !v)} />
        </View>
      </BottomBar>

      {showBubble ? (
        <SelectionBubble place={bubble} current={current} onColor={highlight}
          buttons={[
            { label: 'Note', icon: 'notes', onPress: () => { const d = draft('yellow'); setEditing(d); } },
            { label: 'Copy', icon: 'copy', onPress: copy },
            ...(shelfHooks.shareToChat ? [{ label: 'Share to chat', icon: 'message' as const, onPress: () => share() }] : []),
            ...(shelfHooks.openDictionary ? [{ label: 'Dictionary', icon: 'dictionary' as const, onPress: () => sel && dictionaryFor(sel) }] : []),
          ]} />
      ) : null}

      {panel === 'contents' ? (
        <ReaderPage title={t('Contents')} sub={b.title} onClose={() => setPanel(null)}>
          <ContentsList entries={entries} here={here} onGo={(i) => { setPanel(null); show(entries[i].chapter, { anchor: entries[i].anchor }); }} />
        </ReaderPage>
      ) : null}

      {/* Notes on the word tapped: one of mine, to read (its ⋯ to edit, share, delete); several, as cards. */}
      <NotesHere at={atNotes} onClose={() => setNotesAt(null)} title={running} onEdit={(x) => { setNotesAt(null); setEditing(x); }} onShare={(x) => { setNotesAt(null); share(x); }}
        onDelete={async (x) => { setNotesAt(null); if (await confirmSheet({ title: x.body ? 'Delete this note?' : 'Delete this highlight?', message: x.quote })) { await deleteBookNote(ctx, x).catch(() => {}); toast(x.body ? 'Note deleted' : 'Highlight deleted'); } }} />
      <BookNoteEditor note={editing} where={chapterTitle} onClose={() => { setEditing(null); setSel(null); }} />

      <Sheet visible={panel === 'info'} onClose={() => setPanel(null)} title={t('Book info')} label="Book info">
        <InfoRows b={b} ebook={book} />
      </Sheet>
      <GesturesSheet visible={panel === 'gestures'} onClose={() => setPanel(null)} rows={GESTURES_BOOK} />
      <GoToSheet visible={panel === 'goto'} onClose={() => setPanel(null)} max={n || 1} value={chapter + 1} onGo={(k) => show(k - 1)} />
    </View>
  );
}


/** Notes on the words tapped: one note of mine opens to read; more, as a list of cards. */
function NotesHere({ at, onClose, title, onEdit, onShare, onDelete }: {
  at: { mine: BookNote[]; friends: BookNote[] } | null; onClose: () => void; title: string; onEdit: (n: BookNote) => void; onShare: (n: BookNote) => void; onDelete: (n: BookNote) => void;
}) {
  const c = useColors();
  if (!at) return null;
  const actions = (x: BookNote): MenuEntry[] => [
    { id: `nm-edit-${x.id}`, label: 'Edit note', icon: 'pencil', action: () => onEdit(x) },
    { id: `nm-share-${x.id}`, label: 'Share to chat', icon: 'message', action: () => onShare(x) },
    { id: `nm-delete-${x.id}`, label: 'Delete', icon: 'close', action: () => onDelete(x) },
  ];
  if (at.mine.length === 1 && !at.friends.length) {
    const x = at.mine[0];
    return (
      <Sheet visible onClose={onClose} label="Note">
        <View style={{ flexDirection: 'row', gap: 16, marginTop: -4, marginBottom: 6 }}>
          <View style={{ flex: 1 }} />
          <Text style={[font(13), { color: c.muted }]}>{noteTime(x)}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={[font(22, '500'), { color: c.text, flex: 1, marginTop: 4, marginBottom: 12 }]}>{title}</Text>
          <View style={{ marginRight: -8 }}><BarMoreBtnSmall items={actions(x)} /></View>
        </View>
        <View style={{ borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12, backgroundColor: c.highlight[x.color] }}><Text style={[font(17), { color: c.text }]}>{x.quote}</Text></View>
        {x.body ? <Text style={[font(17), { color: c.text, opacity: 0.85, marginTop: 12 }]}>{x.body}</Text> : null}
      </Sheet>
    );
  }
  return (
    <Sheet visible onClose={onClose} title={t('Notes here')} label="Notes on this passage">
      <View style={{ gap: 14 }}>
        {at.mine.map((x) => <BookNoteCard key={x.id} n={x} title={title} menu={actions(x)} />)}
        {at.friends.map((x) => <BookNoteCard key={x.id} n={x} title={title} friend />)}
      </View>
    </Sheet>
  );
}
const BarMoreBtnSmall = ({ items }: { items: MenuEntry[] }) => <MoreBtn lang={false} items={() => items} />;

const styles = StyleSheet.create({
  strip: { position: 'absolute', top: 0, bottom: 0 },
  pane: { position: 'absolute', top: 0, bottom: 0 },
  scroll: { paddingHorizontal: 20, maxWidth: 680, width: '100%', alignSelf: 'center' },
  nav: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 28, marginBottom: 8, paddingTop: 12, borderTopWidth: 1 },
  toolbarRow: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
});
