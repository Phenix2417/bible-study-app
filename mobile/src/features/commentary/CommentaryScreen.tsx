// The commentary page (web app: renderCommentaryPage / loadCommentaryPage and around, public/app.js). Opened from the
// reader's selection toolbar at the selected verses (route /commentary?book=&chapter=&verse=&sv=&sw=&ev=&ew=), or from a
// quote in a note (…&qname=&qfrom=&qtext=: the quoted words light up). Each comment shows the verses it explains, with a
// label that opens them in the Bible; references in the text (English and Chinese forms, bare 3:4 in the book read) are
// links to the same commentary there (‹ Back to … returns); Strong's numbers (G3704, H430) show as the Greek or Hebrew word
// and open its entry. Swiping sideways changes commentary (the next one slides in, as a new chapter does); the bars slide
// away while reading on down and come back on scrolling up or a tap. Holding a word selects it (a tap then extends the
// selection); highlights and notes made on the selection go on the Bible text, as the web app's (they aren't drawn on the
// commentary text there either). A double tap on a word of an English commentary looks it up in the dictionary.
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Linking,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
  type TextStyle,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { confirmSheet, openSheet, toast } from '../../components/overlay';
import { Button, MoreButton, Swatch } from '../../components/ui';
import { useScreenBack } from '../../lib/back';
import { BOOKS, COLORS, bookNameIn, cmpPlace, inRange, isCatholicBook, type Color, type Place, type Verse } from '../../lib/bible';
import { t, useLang } from '../../lib/i18n';
import { tc } from './strings';
import { extend, type Selection } from '../../lib/selection';
import { useApp } from '../../state/AppState';
import { useColors, type Colors } from '../../theme';
import { openCommentaryDictionary, useHasCommentaryDictionary } from './dictionaryHook';
import { EditList } from './EditList';
// (Shelf: an own commentary's comments, read from the shelf book it was added from.)
import { readOwnCommentary } from '../shelf/commentaryBook';
import { loadStrongs, useCommentaries, type ChapterData, type StrongsWord } from './store';
import { commentaryTarget, type Origin } from './target';
import { commentaryBookName, findQuoted, joinParts, wordsText, wrapText, type CommentaryMeta, type Para, type Piece, type Ref, type Wrapped } from './text';

type Section = { key: string; label: string; from: number; to: number; verseText: string | null; wrapped: Wrapped };
type Place2 = { book: string; chapter: number };
type Back = Place2 & { current: string | null; scrollY: number; focus: number | null };
type Flash = { v: number; a: number; b: number } | null; // (b -1: the whole comment)
type Status = { kind: 'loading' | 'empty' | 'emptyList' | 'error'; text: string } | null;

const tick = () => {
  if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
};
const num = (s: unknown) => (typeof s === 'string' && /^\d+$/.test(s) ? Number(s) : null);

export default function CommentaryScreen() {
  const c = useColors();
  useLang();
  const app = useApp();
  const params = useLocalSearchParams<Record<string, string>>();
  const cms = useCommentaries();
  const hasDictionary = useHasCommentaryDictionary();
  const version = app.position.version;
  const chinese = app.isChinese(version);
  const nameOf = (id: string) => bookNameIn(app.versionInfo(version), id); // (as this Bible calls it)

  // Where it opened (from the reader: its chapter, the verse, the words selected there).
  const entry = useMemo(() => {
    const book = BOOKS.some((b) => b.id === params.book) ? params.book! : app.position.book;
    const chapter = num(params.chapter) || (params.book ? 1 : app.position.chapter);
    const sv = num(params.sv), sw = num(params.sw), ev = num(params.ev), ew = num(params.ew);
    const origin: Origin | null = sv && ev && sw != null && ew != null ? { book, chapter, start: { verse: sv, word: sw }, end: { verse: ev, word: ew } } : null;
    const quote = params.qname && params.qtext ? { name: params.qname, from: num(params.qfrom) || 0, text: params.qtext } : null;
    return { book, chapter, verse: num(params.verse), origin, quote };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [place, setPlace] = useState<Place2>({ book: entry.book, chapter: entry.chapter });
  const [focus, setFocus] = useState<number | null>(entry.verse);
  const [quote, setQuote] = useState(entry.quote);
  const [pinned, setPinned] = useState<string | null>(null); // (opened from a quote: that commentary, listed or not)
  const [backStack, setBackStack] = useState<Back[]>([]);
  const [manage, setManage] = useState(false);
  const [data, setData] = useState<ChapterData | null>(null);
  const [verses, setVerses] = useState<Verse[]>([]);
  const [status, setStatus] = useState<Status>(null);
  const [sel, setSel] = useState<Selection | null>(null);
  const [flash, setFlash] = useState<Flash>(null);
  const [strongs, setStrongs] = useState<Map<string, StrongsWord>>(new Map());
  const [strongsBox, setStrongsBox] = useState<{ id: string; w: StrongsWord } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [awayFromHome, setAwayFromHome] = useState(0);
  const [bars, setBars] = useState(true);
  const [headH, setHeadH] = useState(0);

  const scroll = useRef<ScrollViewInstance>(null);
  const scrollY = useRef(0);
  const homeY = useRef(0);
  const sectionY = useRef<number[]>([]);
  const paraY = useRef<Record<string, number>>({});
  const pending = useRef<{ v: number; para: number } | { y: number } | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const touched = useRef(false); // (scrolled by the reader: on the web, by a click, the wheel or a key)
  const lastY = useRef(0);
  const headRef = useRef(0);
  headRef.current = headH;

  // The bars slide up out of sight, and back.
  const barsY = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(barsY, { toValue: bars ? 0 : -(headH + 4), duration: 180, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [bars, headH, barsY]);
  useEffect(() => {
    if (manage) setBars(true);
  }, [manage]);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const on = () => (touched.current = true);
    for (const ev of ['wheel', 'pointerdown', 'keydown']) document.addEventListener(ev, on, { passive: true });
    return () => {
      for (const ev of ['wheel', 'pointerdown', 'keydown']) document.removeEventListener(ev, on);
    };
  }, []);
  const showToast = useCallback((s: string) => toast(s), []);

  // The commentary shown: one opened from a quote; else the one last read, if it's in the list; else the list's first.
  const list = cms.list;
  const ids = cms.ids;
  useEffect(() => {
    if (!list || !quote || pinned) return;
    const q = list.find((x) => x.name === quote.name);
    if (q) setPinned(q.id);
    else {
      showToast(t("Couldn't find where this was quoted."));
      setQuote(null);
    }
  }, [list, quote, pinned, showToast]);
  const current = list
    ? pinned && list.some((x) => x.id === pinned)
      ? pinned
      : cms.current && ids.includes(cms.current)
        ? cms.current
        : ids[0] || null
    : null;
  const chipIds = current && !ids.includes(current) ? [...ids, current] : ids;
  const meta: CommentaryMeta | undefined = list?.find((x) => x.id === current);
  // (The dictionary is English–Chinese: for an English commentary's words.)
  const canLookUp = hasDictionary && !/^zh/.test(meta?.lang || '');
  const waitingForQuote = !!quote && !pinned && !!list?.some((x) => x.name === quote.name);

  const choose = useCallback(
    (id: string) => {
      setPinned(null);
      setQuote(null);
      cms.setCurrent(id);
    },
    [cms],
  );

  /* ----- Loading ----- */
  useEffect(() => {
    let live = true;
    setData(null);
    setSel(null);
    setStrongsBox(null);
    sectionY.current = [];
    paraY.current = {};
    if (!list) {
      setStatus({ kind: 'loading', text: t('Loading…') });
      return;
    }
    if (waitingForQuote) return;
    if (!meta) {
      setStatus({ kind: 'emptyList', text: tc('Your list is empty.') });
      return;
    }
    if (meta.missingBooks.includes(place.book) || isCatholicBook(place.book)) {
      setStatus({ kind: 'empty', text: t(`${meta.name} doesn't cover ${nameOf(place.book)}. Pick another commentary above.`) });
      return;
    }
    setStatus({ kind: 'loading', text: t(`Loading ${meta.name}…`) });
    Promise.all([cms.chapter(meta.id, place.book, place.chapter), app.loadChapter(version, place.book, place.chapter).catch(() => [] as Verse[])])
      // (Shelf: one read from a book on the shelf — each comment's text taken from that book.)
      .then(async ([d, v]) => [d.lib ? await readOwnCommentary({ api: app.api, server: app.server }, d) : d, v] as const)
      .then(([d, v]) => {
        if (!live) return;
        setVerses(v);
        setData(d);
        if (d.lib) setStatus({ kind: 'empty', text: tc("This commentary is read from a book on your shelf, which this app can't open yet. Read it in the web app.") });
        else setStatus(d.entries.length || d.introduction ? null : { kind: 'empty', text: t(`${meta.name} has no comments on this chapter.`) });
      })
      .catch((e: any) => {
        if (!live) return;
        setStatus({ kind: 'error', text: e?.status === 0 ? t("You're offline. Commentary needs a connection the first time you open a chapter.") : e?.message || t("Couldn't load commentaries. Check your connection.") });
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, meta?.id, place.book, place.chapter, version, attempt, waitingForQuote]);

  /* ----- The comments ----- */
  const sections = useMemo<Section[]>(() => {
    if (!data || data.lib || !meta) return [];
    const { book, chapter } = place;
    const zh = /^zh/.test(meta.lang || '');
    const name = commentaryBookName(meta, book);
    const verseCount = verses.length || Math.max(0, ...data.entries.map((e) => e.verse));
    const out: Section[] = [];
    // (Headings in the commentary's own language, whatever the interface's.)
    if (data.introduction) out.push({ key: 'intro', label: zh ? `${name} ${chapter} 导论` : `Introduction to ${name} ${chapter}`, from: 0, to: 0, verseText: null, wrapped: wrapText(data.introduction, book) });
    data.entries.forEach((e, i) => {
      const last = Math.min(i + 1 < data.entries.length ? data.entries[i + 1].verse - 1 : verseCount, verseCount || e.verse);
      const to = Math.max(last, e.verse);
      const label = zh ? `第 ${e.verse}${to > e.verse ? `–${to}` : ''} 节` : to > e.verse ? `Verses ${e.verse}–${to}` : `Verse ${e.verse}`;
      const text = verses.slice(e.verse - 1, to).map(([vt], k) => `${e.verse + k} ${vt}`).join(' ');
      out.push({ key: `v${e.verse}`, label: `${name} ${chapter} · ${label}`, from: e.verse, to, verseText: text || null, wrapped: wrapText(e.text || '', book) });
    });
    return out;
  }, [data, meta, place, verses]);

  // Strong's numbers (G3704, H430): shown as the Greek or Hebrew word.
  useEffect(() => {
    const all = [...new Set(sections.flatMap((s) => s.wrapped.paras.flatMap((p) => p.flatMap((x) => (x.kind === 'w' && x.strongs ? [x.strongs] : [])))))];
    if (!all.length) return;
    let live = true;
    loadStrongs(app.api, all).then((m) => live && setStrongs(m)).catch(() => {});
    return () => {
      live = false;
    };
  }, [sections, app.api]);

  // Where to go once the comments are drawn: the quoted words, the verse it opened at, or back where you were.
  const arrived = useRef<string>('');
  useEffect(() => {
    if (!sections.length || !meta) return;
    const key = `${meta.id}/${place.book}/${place.chapter}`;
    if (arrived.current === key) return;
    arrived.current = key;
    if (pending.current && 'y' in pending.current) return; // (back from a reference: its place, once drawn)
    if (quote && pinned === meta.id) {
      const i = sections.findIndex((s) => s.from === quote.from);
      const hit = i >= 0 ? findQuoted(sections[i].wrapped, quote.text) : null;
      setQuote(null);
      if (hit) {
        const para = sections[i].wrapped.paras.findIndex((p) => p.some((x) => x.w >= hit[0]));
        pending.current = { v: i + 1, para: Math.max(0, para) };
        lightUp({ v: i + 1, a: hit[0], b: hit[1] });
        return;
      }
    }
    if (focus) {
      const i = sections.findIndex((s) => s.from && s.from <= focus && focus <= s.to);
      if (i >= 0) {
        pending.current = { v: i + 1, para: -1 };
        lightUp({ v: i + 1, a: 0, b: -1 });
        return;
      }
      showToast(t(`No comment on verse ${focus} in ${meta.name}. Showing the whole chapter.`));
    }
    pending.current = null;
    homeY.current = 0;
    scroll.current?.scrollTo({ y: 0, animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections]);

  const lightUp = (f: Flash) => {
    setFlash(f);
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(null), 1800);
  };
  // (contentH: the text's height so far, when it changes; a place to return to waits until the text is that long.)
  const tryScroll = (contentH?: number) => {
    const p = pending.current;
    if (!p) return;
    let y: number | undefined;
    if ('y' in p) {
      if (contentH == null || contentH < p.y) return;
      y = p.y;
    }
    else {
      const top = sectionY.current[p.v - 1];
      if (top == null) return;
      // (Below the bars.)
      if (p.para < 0) y = top - 8 - headRef.current;
      else {
        const py = paraY.current[`${p.v}:${p.para}`];
        if (py == null) return;
        y = top + py - 60 - headRef.current;
      }
    }
    pending.current = null;
    const to = Math.max(0, y);
    homeY.current = to;
    requestAnimationFrame(() => scroll.current?.scrollTo({ y: to, animated: false }));
  };
  const onSectionLayout = useCallback((v: number, y: number) => {
    sectionY.current[v - 1] = y;
    tryScroll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onParaLayout = useCallback((v: number, k: number, y: number) => {
    paraY.current[`${v}:${k}`] = y;
    tryScroll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ----- Moving around ----- */
  // Back to the Bible where it was being read (the words selected there still selected); somewhere else by now — after a
  // reference — that chapter, at the verse.
  const backToBible = (verse?: number | null) => {
    const same = place.book === entry.book && place.chapter === entry.chapter;
    if (!same || verse) app.setPosition({ book: place.book, chapter: place.chapter, ...(verse || focus ? { verse: (verse || focus)! } : null) });
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  // A reference tapped in the text: the same commentary on that passage, remembering where it was tapped.
  const openRef = (r: Ref) => {
    if (r.book === place.book && r.ch === place.chapter) {
      const i = sections.findIndex((s) => s.from && r.v1 && s.from <= r.v1 && r.v1 <= s.to);
      if (i >= 0) {
        pending.current = { v: i + 1, para: -1 };
        tryScroll();
        lightUp({ v: i + 1, a: 0, b: -1 });
        return;
      }
    }
    setBackStack((s) => [...s.slice(-19), { ...place, current, scrollY: scrollY.current, focus }]);
    arrived.current = '';
    setFocus(r.v1);
    setPlace({ book: r.book, chapter: r.ch });
  };
  const refBack = () => {
    const from = backStack[backStack.length - 1];
    if (!from) return;
    setBackStack((s) => s.slice(0, -1));
    arrived.current = '';
    pending.current = { y: from.scrollY };
    if (from.current && from.current !== current) choose(from.current);
    setFocus(from.focus);
    setPlace({ book: from.book, chapter: from.chapter });
  };
  const turnChapter = (d: number) => {
    const i = BOOKS.findIndex((b) => b.id === place.book);
    if (i < 0) return; // (a book only Catholic Bibles have: no commentary goes by it)
    let b = i, ch = place.chapter + d;
    if (ch < 1) { if (b === 0) return; b -= 1; ch = BOOKS[b].chapters; }
    else if (ch > BOOKS[b].chapters) { if (b === BOOKS.length - 1) return; b += 1; ch = 1; }
    arrived.current = '';
    slideFrom.current = d;
    setFocus(null);
    setBackStack([]);
    setPlace({ book: BOOKS[b].id, chapter: ch });
  };
  // The next (1) or previous (-1) commentary in the person's list.
  const switchCommentary = (dir: number) => {
    const i = chipIds.indexOf(current || '');
    const next = chipIds[i + dir];
    if (!next) {
      showToast(t(dir > 0 ? 'That was the last commentary in your list.' : 'That was the first commentary in your list.'));
      return false;
    }
    arrived.current = '';
    slideFrom.current = dir;
    choose(next);
    return true;
  };

  // The new commentary or chapter slides in from the side it was turned towards (once it's there to show).
  const { width: screenW } = useWindowDimensions();
  const slideX = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const slideFrom = useRef(0);
  const native = Platform.OS !== 'web';
  const settle = () =>
    Animated.parallel([
      Animated.timing(slideX, { toValue: 0, duration: 180, useNativeDriver: native }),
      Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: native }),
    ]).start();
  useEffect(() => {
    if (!slideFrom.current || status?.kind === 'loading' || (!data && !status)) return;
    slideX.setValue(slideFrom.current * Math.min(120, screenW * 0.3));
    fade.setValue(0.3);
    slideFrom.current = 0;
    Animated.parallel([
      Animated.timing(slideX, { toValue: 0, duration: 220, useNativeDriver: native }),
      Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: native }),
    ]).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, status?.kind]);

  const live = useRef({ switchCommentary, blocked: false, hideBars: () => {} });
  live.current = { switchCommentary, blocked: manage || !!sel, hideBars: () => setBars(false) };
  // Swiping sideways over the text changes commentary: the text follows the finger, and past a point the next one comes
  // in (a mostly vertical move is left to scrolling). The responder system works the same on iOS, Android and the web.
  const swipe = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_e, g) => !live.current.blocked && Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => {
        slideX.setValue(g.dx * 0.5);
        fade.setValue(1 - Math.min(Math.abs(g.dx) / 500, 0.4));
      },
      onPanResponderRelease: (_e, g) => {
        if (Math.abs(g.dx) > 75) {
          live.current.hideBars();
          if (live.current.switchCommentary(g.dx < 0 ? 1 : -1)) return; // (it slides in once loaded)
        }
        settle();
      },
      onPanResponderTerminate: () => settle(),
    }),
  ).current;
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (live.current.blocked || /input|textarea/i.test(el?.tagName || '')) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        live.current.switchCommentary(e.key === 'ArrowRight' ? 1 : -1);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  /* ----- Selecting words ----- */
  // A Strong's number (G3704, H430: shown as the Greek or Hebrew word once known): its entry (/strongs?id=).
  const strongsTap = (id: string, v: number) => {
    const w = strongs.get(id) || null;
    const s = sections[v - 1];
    if (openCommentaryDictionary({ word: w?.lemma || id, strongs: id, lang: meta?.lang || 'en', context: { commentary: meta?.id || '', book: place.book, chapter: place.chapter, verse: s?.from || 0 } })) return;
    if (w) setStrongsBox({ id, w });
  };
  // As the Bible reader (and the web app's commentary page): a tap shows or hides the bars, a second tap on the same word
  // looks it up in the dictionary, holding a word selects it; with words selected, a tap extends the selection to there
  // (or, on the one selected word, clears it). A reference or a Strong's number does its own thing at once.
  const lastTap = useRef<{ v: number; w: number; time: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  useEffect(() => () => clearTimeout(lastTap.current?.timer), []);
  const handlers = useRef({ tap: (_v: number, _p: Piece | null) => {}, press: (_v: number, _w: number) => {} });
  handlers.current = {
    tap: (v, p) => {
      if (sel) {
        if (!p) return setSel(null);
        const at = { verse: v, word: p.w };
        if (!cmpPlace(sel.start, sel.end) && !cmpPlace(sel.start, at)) setSel(null);
        else setSel(extend(sel.anchor, at));
        tick();
        return;
      }
      if (p?.kind === 'w' && p.ref != null) return openRef(sections[v - 1].wrapped.refs[p.ref]);
      if (p?.kind === 'w' && p.strongs) return strongsTap(p.strongs, v);
      const now = Date.now();
      const last = lastTap.current;
      if (p && last && last.v === v && last.w === p.w && now - last.time < 320) {
        clearTimeout(last.timer);
        lastTap.current = null;
        setBars(false);
        lookUpWord(v, p.w);
        return;
      }
      if (last) clearTimeout(last.timer);
      if (!p || !canLookUp) {
        lastTap.current = null;
        setBars((b) => !b);
        return;
      }
      lastTap.current = { v, w: p.w, time: now, timer: setTimeout(() => ((lastTap.current = null), setBars((b) => !b)), 280) };
    },
    press: (v, w) => {
      const at = { verse: v, word: w };
      setSel(sel ? extend(sel.anchor, at) : { anchor: at, start: at, end: at });
      tick();
    },
  };
  const onTap = useCallback((v: number, p: Piece | null) => handlers.current.tap(v, p), []);
  const onPress = useCallback((v: number, w: number) => handlers.current.press(v, w), []);
  const onLabel = useCallback((from: number) => backToBible(from), // eslint-disable-next-line react-hooks/exhaustive-deps
    [place, entry, focus]);

  const selectedText = () => {
    if (!sel) return '';
    const parts: string[] = [];
    for (let v = sel.start.verse; v <= sel.end.verse; v++) {
      const s = sections[v - 1];
      if (!s) continue;
      const a = v === sel.start.verse ? sel.start.word : 0;
      const b = v === sel.end.verse ? sel.end.word : s.wrapped.words.length - 1;
      parts.push(wordsText(s.wrapped, a, b));
    }
    return joinParts(parts);
  };
  const target = () => {
    const s = sections[sel!.start.verse - 1];
    return commentaryTarget({
      book: place.book, chapter: place.chapter, version, chinese, verses, from: s?.from || 0, to: Math.max(s?.from || 0, s?.to || 0),
      origin: entry.origin, myNotes: app.myNotes, cited: selectedText(), name: meta?.name || '',
    });
  };
  const highlight = async (color: Color) => {
    const { note, body } = target();
    setSel(null);
    try {
      const saved = await app.saveNote({ ...note, color, body });
      showToast(t(`Added to your note on ${nameOf(saved.book)} ${saved.chapter}:${saved.start.verse}${saved.end.verse > saved.start.verse ? `–${saved.end.verse}` : ''}`));
    } catch (e: any) {
      showToast(e?.message || "Couldn't save the highlight.");
    }
  };
  const writeNote = () => {
    const { note, body } = target();
    setSel(null);
    app.setDraft({ ...note, body });
    router.push('/note');
  };
  const copy = async () => {
    await Clipboard.setStringAsync(selectedText());
    setSel(null);
    showToast(t('Copied'));
  };
  const singleWord = sel && !cmpPlace(sel.start, sel.end) ? sections[sel.start.verse - 1]?.wrapped.words[sel.start.word] : null;
  // HOOK: the word-tools dictionary panel (see ./dictionaryHook). The button only shows once one is registered.
  const lookUpWord = (v: number, w: number) => {
    const s = sections[v - 1];
    const word = s?.wrapped.words[w];
    if (!word) return;
    openCommentaryDictionary({ word: word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''), lang: meta?.lang || 'en', context: { commentary: meta?.id || '', book: place.book, chapter: place.chapter, verse: s?.from || 0 } });
  };
  const dictionary = () => {
    if (!sel || !singleWord) return;
    lookUpWord(sel.start.verse, sel.start.word);
  };

  const deleteOwn = async (id: string) => {
    if (!(await confirmSheet({ title: t('Delete this commentary?'), message: t('It goes from your list; the book it came from stays on your shelf.') }))) return;
    cms.remove(id).catch((e: any) => showToast(e?.message || String(e)));
  };

  // Android's back: the selection or the Strong's box, then back from a reference, then to the Bible.
  useScreenBack(() => backToBible());
  useScreenBack(() => refBack(), backStack.length > 0);
  useScreenBack(() => { setSel(null); setStrongsBox(null); }, !!sel || !!strongsBox);

  /* ----- Drawing ----- */
  const fontSize = Math.max(15, app.prefs.fontSize - 1);
  const zhText = /^zh/.test(meta?.lang || '');
  const entryTitle = `${nameOf(entry.book)} ${entry.chapter}`;
  const hereTitle = `${nameOf(place.book)} ${place.chapter}`;
  const backFrom = backStack[backStack.length - 1];

  // The bars on top (title bar and the commentaries): over the text, sliding away while reading on down.
  const header = (
    <>
      <View style={[styles.bar, { borderBottomColor: c.border }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t(`Back to ${entryTitle}`)} onPress={() => backToBible()} hitSlop={8} style={styles.back}>
          <Text style={[styles.backText, { color: c.primary }]} numberOfLines={1}>‹ {entryTitle}</Text>
        </Pressable>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={[styles.title, { color: c.text }]}>{t('Commentary')}</Text>
          <Text style={[styles.sub, { color: c.muted }]}>{hereTitle}</Text>
        </View>
        {manage ? (
          <Pressable accessibilityRole="button" onPress={() => setManage(false)} hitSlop={8} style={styles.edit}>
            <Text style={[styles.editText, { color: c.primary }]}>{t('Done')}</Text>
          </Pressable>
        ) : (
          // (As the web app's ⋯: the list, deleting one's own commentary, the gestures.)
          <MoreButton
            color={c.primary}
            items={() => [
              { id: 'edit-list', label: 'Edit commentary list', icon: 'list-outline', action: () => setManage(true) },
              meta?.own ? { id: 'delete', label: 'Delete this commentary', icon: 'trash-outline', danger: true, action: () => deleteOwn(meta.id) } : null,
              { id: 'gestures', label: 'Gestures', icon: 'hand-left-outline', action: showGestures },
            ]}
          />
        )}
      </View>
      {list && !manage ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.chips} accessibilityLabel={t('Commentary')}>
          {chipIds.map((id) => {
            const x = list.find((y) => y.id === id);
            if (!x) return null;
            const on = id === current;
            const unavailable = x.missingBooks.includes(place.book);
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityHint={unavailable ? t(`${x.name} doesn't cover ${nameOf(place.book)}`) : t(x.about)}
                onPress={() => {
                  if (id === current) return;
                  arrived.current = '';
                  slideFrom.current = chipIds.indexOf(id) > chipIds.indexOf(current || '') ? 1 : -1;
                  choose(id);
                }}
                style={[styles.chip, { borderColor: on ? c.surface : c.border, backgroundColor: on ? c.surface : 'transparent' }, unavailable && { opacity: 0.5 }]}>
                <Text style={{ color: c.text, fontSize: 14, fontWeight: on ? '700' : '500' }}>{x.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
    </>
  );

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: c.background }}>
      <View style={{ flex: 1, overflow: 'hidden' }}>
        {manage && list ? (
          <>
            {header}
            <EditList
              list={list}
              ids={ids}
              onChange={cms.saveIds}
              onDone={() => setManage(false)}
              rename={cms.rename}
              remove={cms.remove}
            />
          </>
        ) : (
          <>
            <View style={{ flex: 1 }} {...swipe.panHandlers}>
              <Animated.View style={{ flex: 1, transform: [{ translateX: slideX }], opacity: fade }}>
                <ScrollView
                  key={`${current}/${place.book}/${place.chapter}`}
                  ref={scroll}
                  accessibilityLabel={t('Commentary text')}
                  contentContainerStyle={[styles.page, { paddingTop: headH + 10 }]}
                  scrollEventThrottle={32}
                  onScrollBeginDrag={() => (touched.current = true)}
                  onTouchStart={() => (touched.current = true)}
                  onContentSizeChange={(_w, h) => {
                    const p = pending.current;
                    if (p && 'y' in p) tryScroll(h);
                  }}
                  onScroll={(e) => {
                    const y = e.nativeEvent.contentOffset.y;
                    // Reading on down slides the bars away (your own scrolling, not a jump to a place, nor with words
                    // selected); scrolling back up brings them back.
                    if (touched.current && !live.current.blocked) {
                      if (y > lastY.current + 6 && y > 60) setBars(false);
                      else if (y < lastY.current - 12 || y <= 0) setBars(true);
                    }
                    lastY.current = y;
                    scrollY.current = y;
                    const dir = y > homeY.current + 300 ? 1 : y < homeY.current - 300 ? -1 : 0;
                    if (dir !== awayFromHome) setAwayFromHome(dir);
                  }}>
                  {status ? (
                    <View style={{ gap: 12, alignItems: 'flex-start', paddingVertical: 8 }}>
                      {status.kind === 'loading' ? <ActivityIndicator color={c.primary} /> : null}
                      <Text style={{ color: status.kind === 'error' ? c.danger : c.muted, fontSize: 15 }}>{status.text}</Text>
                      {status.kind === 'error' ? <Button label={t('Try again')} variant="outline" onPress={() => setAttempt((n) => n + 1)} /> : null}
                    </View>
                  ) : null}
                  {meta && data && !data.lib ? (
                    <View style={styles.meta}>
                      <Text
                        style={{ color: c.muted, fontSize: 12, flexShrink: 1, ...(meta.licenseUrl ? { textDecorationLine: 'underline' } : null) }}
                        onPress={meta.licenseUrl ? () => Linking.openURL(meta.licenseUrl!).catch(() => {}) : undefined}>
                        {meta.license}
                      </Text>
                      {chipIds.length > 1 ? <Text style={{ color: c.muted, fontSize: 12 }}>{t(`‹ swipe › · ${chipIds.indexOf(current || '') + 1} of ${chipIds.length}`)}</Text> : null}
                    </View>
                  ) : null}

                  {sections.map((s, i) => {
                    const v = i + 1;
                    const inSel = sel && v >= sel.start.verse && v <= sel.end.verse;
                    return (
                      <SectionView
                        key={s.key}
                        s={s}
                        v={v}
                        lang={meta?.lang || 'en'}
                        zh={zhText}
                        selA={inSel ? (v === sel!.start.verse ? sel!.start.word : 0) : -1}
                        selB={inSel ? (v === sel!.end.verse ? sel!.end.word : 1e9) : -1}
                        flashA={flash?.v === v ? flash.a : -1}
                        flashB={flash?.v === v ? (flash.b < 0 ? 1e9 : flash.b) : -1}
                        flashAll={flash?.v === v && flash.b < 0}
                        strongs={strongs}
                        fontSize={fontSize}
                        c={c}
                        onTap={onTap}
                        onPress={onPress}
                        onLabel={onLabel}
                        onSectionLayout={onSectionLayout}
                        onParaLayout={onParaLayout}
                      />
                    );
                  })}

                  {status?.kind === 'emptyList' ? <Button label={tc('Edit list')} onPress={() => setManage(true)} /> : null}
                  {(data && !status) || status?.kind === 'empty' ? (
                    <View style={styles.footerNav}>
                      <Button label={`‹ ${t('Previous')}`} variant="outline" onPress={() => turnChapter(-1)} style={{ flex: 1 }} />
                      <Button label={`${t('Next')} ›`} variant="outline" onPress={() => turnChapter(1)} style={{ flex: 1 }} />
                    </View>
                  ) : null}
                </ScrollView>
              </Animated.View>

              {awayFromHome && !sel ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t(awayFromHome > 0 ? 'Back up to where you started' : 'Back down to where you started')}
                  onPress={() => scroll.current?.scrollTo({ y: homeY.current, animated: true })}
                  style={[styles.toTop, { backgroundColor: c.card, borderColor: c.border }]}>
                  <Text style={{ color: c.primary, fontSize: 20 }}>{awayFromHome > 0 ? '↑' : '↓'}</Text>
                </Pressable>
              ) : null}
              {backFrom && !sel ? (
                <Pressable accessibilityRole="button" onPress={refBack} style={[styles.backPill, { backgroundColor: c.primary }]}>
                  <Text style={{ color: c.onPrimary, fontWeight: '600' }}>{t(`‹ Back to ${nameOf(backFrom.book)} ${backFrom.chapter}`)}</Text>
                </Pressable>
              ) : null}
            </View>

            {strongsBox && !sel ? (
              <View style={[styles.actions, { backgroundColor: c.card, borderTopColor: c.border }]}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={{ color: c.text, fontSize: 20 }}>
                      {strongsBox.w?.lemma} <Text style={{ color: c.muted, fontSize: 15 }}>{strongsBox.w?.translit} · {strongsBox.id}</Text>
                    </Text>
                    <Text style={{ color: c.text, fontSize: 15 }}>{strongsBox.w?.def}</Text>
                    {strongsBox.w?.kjv ? <Text style={{ color: c.muted, fontSize: 13 }}>KJV: {strongsBox.w.kjv}</Text> : null}
                  </View>
                  <Button label="✕" variant="plain" onPress={() => setStrongsBox(null)} />
                </View>
              </View>
            ) : null}

            {sel ? (
              <View style={[styles.actions, { backgroundColor: c.card, borderTopColor: c.border }]}>
                <Text style={{ color: c.muted, fontSize: 12, textAlign: 'center' }}>{t('Highlight color')} · {t('Note on the Bible text, linking to this quote')}</Text>
                <View style={styles.swatches}>
                  {COLORS.map((col) => (
                    <Swatch key={col} color={col} onPress={() => highlight(col)} />
                  ))}
                </View>
                <View style={styles.actionRow}>
                  <Button label={t('Note')} onPress={writeNote} style={{ flex: 1 }} />
                  <Button label={t('Copy')} variant="outline" onPress={copy} style={{ flex: 1 }} />
                  {canLookUp && singleWord ? <Button label={t('Dictionary')} variant="outline" onPress={dictionary} style={{ flex: 1 }} /> : null}
                  <Button label="✕" variant="plain" onPress={() => setSel(null)} />
                </View>
              </View>
            ) : null}

            <Animated.View
              onLayout={(e) => setHeadH(e.nativeEvent.layout.height)}
              pointerEvents={bars ? 'box-none' : 'none'}
              style={[styles.head, { backgroundColor: c.background, transform: [{ translateY: barsY }] }]}>
              {header}
            </Animated.View>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

// What the fingers do here (the web app's Gestures sheet for the commentary page).
const GESTURES: [string, string][] = [
  ['Swipe', 'Next or previous commentary'],
  ['Tap in the middle', 'Show or hide the bars'],
  ['Hold a word', 'Select text; tap another word to select up to it'],
  ['Double tap a word', 'Its dictionary entry'],
];
function showGestures() {
  openSheet(() => <GesturesList />, { label: 'Gestures' });
}
function GesturesList() {
  const c = useColors();
  useLang();
  return (
    <View style={{ gap: 12 }}>
      <Text style={{ color: c.text, fontSize: 20, fontWeight: '700' }}>{t('Gestures')}</Text>
      {GESTURES.map(([g, does]) => (
        <View key={g} style={{ flexDirection: 'row', gap: 12 }}>
          <Text style={{ color: c.muted, fontSize: 15, width: 140 }}>{t(g)}</Text>
          <Text style={{ color: c.text, fontSize: 15, flex: 1 }}>{t(does)}</Text>
        </View>
      ))}
    </View>
  );
}

/* ----- One comment: its label (the verses it explains, tap to read them), those verses, and its text word by word ----- */
const SectionView = memo(function SectionView({
  s, v, lang, zh, selA, selB, flashA, flashB, flashAll, strongs, fontSize, c, onTap, onPress, onLabel, onSectionLayout, onParaLayout,
}: {
  s: Section;
  v: number;
  lang: string;
  zh: boolean;
  selA: number;
  selB: number;
  flashA: number;
  flashB: number;
  flashAll: boolean;
  strongs: Map<string, StrongsWord>;
  fontSize: number;
  c: Colors;
  onTap: (v: number, p: Piece | null) => void;
  onPress: (v: number, w: number) => void;
  onLabel: (from: number) => void;
  onSectionLayout: (v: number, y: number) => void;
  onParaLayout: (v: number, k: number, y: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const selBg = c.scheme === 'dark' ? 'rgba(143,220,196,0.35)' : 'rgba(0,107,88,0.22)';
  const flashBg = c.highlight.yellow;
  const on = (w: number, a: number, b: number) => a >= 0 && w >= a && w <= b;
  const wordStyle = (p: Piece): TextStyle | undefined => {
    const st: { -readonly [K in keyof TextStyle]: TextStyle[K] } = {};
    if (p.kind === 'w' && p.ref != null) Object.assign(st, { color: c.primary, textDecorationLine: 'underline' });
    // (A Strong's number: a link to its entry, shown as the Greek or Hebrew word once known.)
    if (p.kind === 'w' && p.strongs) Object.assign(st, { color: c.primary, textDecorationLine: 'underline', textDecorationStyle: 'dotted' });
    if (on(p.w, selA, selB)) st.backgroundColor = selBg;
    else if (!flashAll && on(p.w, flashA, flashB)) st.backgroundColor = flashBg;
    return st;
  };
  const gapStyle = ({ w, ref }: { w: number; ref?: number }): TextStyle | undefined => {
    const bg = on(w, selA, selB) && on(w + 1, selA, selB) ? selBg : !flashAll && on(w, flashA, flashB) && on(w + 1, flashA, flashB) ? flashBg : undefined;
    return { ...(bg ? { backgroundColor: bg } : null), ...(ref != null ? { textDecorationLine: 'underline' as const } : null) };
  };
  const shown = (p: Piece) => (p.kind === 'w' && p.strongs ? strongs.get(p.strongs)?.lemma || p.t : p.t);
  const paraStyle = { color: c.text, fontSize, lineHeight: Math.round(fontSize * (zh ? 1.8 : 1.6)) };

  return (
    <View
      onLayout={(e: LayoutChangeEvent) => onSectionLayout(v, e.nativeEvent.layout.y)}
      style={[styles.entry, { backgroundColor: flashAll ? c.highlight.yellow : c.surface }]}>
      {s.from ? (
        <Pressable accessibilityRole="button" accessibilityHint={t('Read these verses')} onPress={() => onLabel(s.from)} hitSlop={4}>
          <Text style={[styles.label, { color: c.primary }]}>{s.label} ›</Text>
        </Pressable>
      ) : (
        <Text style={[styles.label, { color: c.primary }]}>{s.label}</Text>
      )}
      {s.verseText ? (
        // (A long passage — a comment on a whole chapter — shows its first lines; More shows the rest.)
        <Pressable disabled={s.to - s.from < 4} onPress={() => setOpen((o) => !o)} accessibilityRole={s.to - s.from < 4 ? undefined : 'button'}>
          <Text numberOfLines={open || s.to - s.from < 4 ? undefined : 5} style={[styles.verses, { color: c.muted, borderLeftColor: c.border }]}>
            {s.verseText}
          </Text>
          {s.to - s.from < 4 ? null : <Text style={[styles.more, { color: c.primary }]}>{open ? t('Less') : t('More')}</Text>}
        </Pressable>
      ) : null}
      <View>
        {s.wrapped.paras.map((para: Para, k: number) => (
          <Text
            key={k}
            onLayout={(e: LayoutChangeEvent) => onParaLayout(v, k, e.nativeEvent.layout.y)}
            onPress={() => onTap(v, null)}
            style={[paraStyle, k ? { marginTop: Math.round(fontSize * 0.5) } : null, Platform.OS === 'web' ? ({ userSelect: 'none' } as TextStyle) : null]}>
            {para.map((p, i) =>
              p.kind === 'g' ? (
                <Text key={i} style={gapStyle(p)}>{' '}</Text>
              ) : p.strongs ? (
                <Text
                  key={i}
                  accessibilityRole="link"
                  accessibilityLabel={strongs.get(p.strongs) ? `${strongs.get(p.strongs)!.lemma}, ${strongs.get(p.strongs)!.translit} · Strong's ${p.strongs}` : `Strong's ${p.strongs}`}
                  onPress={() => onTap(v, p)}
                  onLongPress={() => onPress(v, p.w)}
                  style={[wordStyle(p), strongs.get(p.strongs) ? { writingDirection: p.strongs[0] === 'H' ? 'rtl' : 'ltr' } : null]}>
                  {shown(p)}
                </Text>
              ) : (
                <Text key={i} accessibilityRole={p.ref != null ? 'link' : undefined} onPress={() => onTap(v, p)} onLongPress={() => onPress(v, p.w)} style={wordStyle(p)}>
                  {shown(p)}
                </Text>
              ),
            )}
          </Text>
        ))}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  back: { maxWidth: '34%' },
  backText: { fontSize: 15, fontWeight: '600' },
  title: { fontSize: 16, fontWeight: '700' },
  sub: { fontSize: 12 },
  edit: { maxWidth: '30%' },
  editText: { fontSize: 15, fontWeight: '600', textAlign: 'right' },
  chips: { gap: 8, paddingHorizontal: 12, paddingVertical: 10 },
  chip: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 7 },
  page: { padding: 16, paddingBottom: 64, gap: 14, maxWidth: 720, width: '100%', alignSelf: 'center' },
  meta: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, alignItems: 'center' },
  entry: { borderRadius: 18, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 16 },
  label: { fontSize: 14, fontWeight: '600', marginBottom: 8 },
  verses: { fontSize: 14, lineHeight: 20, borderLeftWidth: 3, paddingLeft: 10, marginBottom: 10 },
  more: { fontSize: 13, fontWeight: '600', marginTop: -6, marginBottom: 10, paddingLeft: 13 },
  footerNav: { flexDirection: 'row', gap: 12, marginTop: 8 },
  actions: { borderTopWidth: StyleSheet.hairlineWidth, padding: 12, gap: 10 },
  swatches: { flexDirection: 'row', justifyContent: 'space-around' },
  actionRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  toTop: { position: 'absolute', right: 16, bottom: 16, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  backPill: { position: 'absolute', alignSelf: 'center', bottom: 16, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20 },
  head: { position: 'absolute', top: 0, left: 0, right: 0 },
});
