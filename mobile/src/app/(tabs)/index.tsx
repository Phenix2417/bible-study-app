// The Bible reader, as the web app's Read tab (public/app.js renderReader, paint, the gestures and the selection):
// - one verse per line block, its number in the margin; a second version under each verse (reading two side by side);
// - my highlights (the newest on top) filling each line exactly, friends' notes underlined in their colour with a badge
//   of their initial, a pencil after my notes that have text; tap a word with notes to read them;
// - hold a word to select it (slide on to extend), double tap or hold a verse number for the whole verse, drag the
//   handles; the selection bar below: colours, Note, Copy and the other parts' actions (SELECTION_ACTIONS);
// - swipe sideways, or tap near either side, to change chapter (the new one slides in); the bars slide away while
//   reading on down and come back with a tap in the middle; "Chapter 3 of 21" and how far through the Bible below;
// - highlights drawn as marker strokes (felt-tip streak, rough ends) and dictionary counts over words, as on the web;
// - a bookmark per chapter, and the ⋯ menu (versions, notes, bookmarks, friends' notes, dictionary counts, text size,
//   gestures, language…).
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type LayoutRectangle,
  type ScrollViewInstance,
  type ViewInstance,
  type TextStyle,
} from 'react-native';
import { GestureDetector, ScrollView as GHScrollView, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Polygon } from 'react-native-svg';

import { AnyIcon, Icon } from '../../components/Icon';
import { AltArrow, NoteCard, noteActions, openFriendNote, openNoteEditor, openNoteViewer } from '../../components/notes';
import { closeAll, openSheet, SheetTitle, toast, type IconName, type MenuItem } from '../../components/overlay';
import { menuEnd, TextSize } from '../../components/settings';
import { Button, IconButton, InfoRows, MoreButton, Swatch, useTip } from '../../components/ui';
import { chapterMarks, marksDone, useWordMarks } from '../../features/words';
import { useScreenBack } from '../../lib/back';
import { usePageStrip } from '../../lib/pageStrip';
import { ALL_BOOKS, BADGE, COLORS, UNDERLINE, bookName, bookNameIn, canonOf, cmpPlace, inRange, newId, versionYear, verseTokens, type Book, type Color, type Note, type Place, type Verse } from '../../lib/bible';
import { dn, firstChar, partOfWhole, ref, uiBookName } from '../../lib/format';
import { hooks, type SharedVerse } from '../../lib/hooks';
import { getLang, t, useLang } from '../../lib/i18n';
import { hasFullSentence, isAltPlace, readerWords, selectedParts, selectedQuote, type ReaderWord } from '../../lib/selection';
import { useApp } from '../../state/AppState';
import { SERIF, useColors } from '../../theme';

const LONG_PRESS_MS = 400;
const NO_TOKENS: ReturnType<typeof verseTokens>[] = [];
/** The web leaves the very edges (24px) to the slides between screens (src/components/shell.tsx). */
const EDGE = 24;
const WEB = Platform.OS === 'web';
const NATIVE = !WEB;
/** When a touch happened, by the event's own time (ms), so a busy moment doesn't make a tap look long. */
const touchTime = (e: GestureResponderEvent) => { const t = (e.nativeEvent as { timestamp?: number }).timestamp; return typeof t === 'number' && t > 0 ? t : Date.now(); };
// (Both go by the version's own books: lib/bible.ts canonOf.)
/** A chapter's place in the whole Bible (Genesis 1 is 0). */
function globalIndex(canon: Book[], book: string, chapter: number) {
  let n = 0;
  for (const b of canon) { if (b.id === book) return n + chapter - 1; n += b.chapters; }
  return chapter - 1;
}
/** The chapter before (dir -1) or after (1) a book's chapter, across books; null past the Bible's ends. */
function neighbourOf(canon: Book[], book: string, chapter: number, dir: number) {
  let b = canon.findIndex((x) => x.id === book);
  if (b < 0) {
    // (A book this version doesn't have, e.g. Tobit after switching from a Catholic Bible: on to the nearest it has.)
    const at = ALL_BOOKS.findIndex((x) => x.id === book);
    const near = (dir > 0 ? ALL_BOOKS.slice(at + 1) : ALL_BOOKS.slice(0, Math.max(0, at)).reverse()).map((x) => canon.find((y) => y.id === x.id)).find(Boolean);
    return near ? { book: near.id, chapter: dir > 0 ? 1 : near.chapters } : null;
  }
  let ch = dir < 0 ? Math.min(chapter + dir, canon[b].chapters) : chapter + dir;
  if (ch < 1) {
    if (b <= 0) return null;
    b -= 1;
    ch = canon[b].chapters;
  } else if (ch > canon[b].chapters) {
    if (b === canon.length - 1) return null;
    b += 1;
    ch = 1;
  }
  return { book: canon[b].id, chapter: ch };
}
// The text's scroller: on phones the gesture handler's, so a sideways swipe on the text (the pan gesture) wins over
// the scrolling when it's sideways first, and the scrolling when it's up or down first (iOS cut the swipe short).
const Scroller = (WEB ? ScrollView : GHScrollView) as typeof ScrollView;
const KNOB = 22;
const tick = (strong = false) => {
  if (Platform.OS !== 'web') (strong ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light) : Haptics.selectionAsync()).catch(() => {});
};
const key = (p: Place) => `${p.verse}:${p.word}`;
type Sel = { start: Place; end: Place };
/** A word's box in the chapter (with its space), and the width of its letters alone. */
type Box = { x: number; y: number; w: number; h: number; tw: number };
/** A note shown on the text: on the version read first, or (verse + 0.5) on the second; `orig` is the note itself. */
type Shown = Note & { orig?: Note; shadow?: boolean };

// ---------------------------------------------------------------------------------------------------------------
// The selection bar's extra actions. Other parts of the app add theirs here (Share to chat, Dictionary, Commentary):
// one entry each, with a comment saying whose it is. `show` can hide it (e.g. the dictionary on Chinese text).
// ---------------------------------------------------------------------------------------------------------------
export type SelectionContext = {
  /** The selection: from start to end, in reading order. A word of the second version has verse v + 0.5. */
  start: Place;
  end: Place;
  book: string;
  chapter: number;
  /** The version the selection starts in (its note goes there), and the one read first. */
  textVersion: string;
  version: string;
  parallel: string | null;
  /** The selected words (all of them), and each version's apart. */
  quote: string;
  mainQuote: string;
  altQuote: string;
  /** The selection as a verse to send in a chat (as the web app's Share to chat). */
  sharedVerse: SharedVerse;
  /** Each selected word, in order (verse may be v + 0.5 in the second version). */
  words: ReaderWord[];
  /** Whether the text the selection starts in is Chinese. */
  chinese: boolean;
  /** Clear the selection (most actions do, first). */
  clear: () => void;
  /**
   * Where the selection is now, on the screen (window coordinates), for a bubble put by it as the selection bubble is
   * (the dictionary's): `anchor` — the selection's middle (x), its first word's top and last word's bottom; `area` —
   * the part of the screen showing the text, between the bars.
   */
  place: () => { anchor: { x: number; top: number; bottom: number }; area: { top: number; bottom: number } } | null;
  /** The selection bubble's own row (colours | Note, Copy, the actions), for a bubble shown in its place. */
  /** The bubble's row of colours and buttons (active: the action whose panel is open, drawn pressed as .dict-btn[aria-expanded]). */
  row: (active?: string) => ReactNode;
  /** Another bubble shows in the selection bubble's place (the dictionary's, which has its row): hide this one meanwhile. */
  replaceBubble: (open: boolean) => void;
};
export type SelectionAction = { id: string; label: string; icon: IconName; onPress: (ctx: SelectionContext) => void; show?: (ctx: SelectionContext) => boolean };
export const SELECTION_ACTIONS: SelectionAction[] = [
  // (Other parts of the app add their actions here.)
];

// ---------------------------------------------------------------------------------------------------------------
// Highlights look drawn with a highlighter, as the web app's (public/styles.css ".w[data-c]"): one even band along each
// line, a faint felt-tip streak in the ink (fine lines across it, every .45em), and rough slanted ends where the stroke
// starts and stops, reaching a little past the first and last letters as a real stroke does (.hl-s, .hl-e).
// ---------------------------------------------------------------------------------------------------------------
const Felt = memo(function Felt({ lh, fs }: { lh: number; fs: number }) {
  const period = fs * 0.45;
  const lines: ReactNode[] = [];
  for (let k = 0; k * period < lh; k++) {
    lines.push(<View key={`d${k}`} style={{ position: 'absolute', left: 0, right: 0, top: k * period + fs * 0.19, height: fs * 0.05, backgroundColor: 'rgba(0,0,0,0.022)' }} />);
    lines.push(<View key={`l${k}`} style={{ position: 'absolute', left: 0, right: 0, top: k * period + fs * 0.41, height: fs * 0.04, backgroundColor: 'rgba(255,255,255,0.05)' }} />);
  }
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      {lines}
    </View>
  );
});
/** The rough end of a stroke, before the first letter (start) or after the last (end): the web app's clip-path shapes. */
function Cap({ side, color, lh, fs }: { side: 'start' | 'end'; color: string; lh: number; fs: number }) {
  const em = (n: number) => n * fs;
  const w = em(side === 'start' ? 0.22 : 0.26) + 1; // (1px over the word, so no hairline shows between)
  const pts =
    side === 'start'
      ? [[em(0.16), 0], [w, 0], [w, lh], [em(0.04), lh], [0, lh * 0.72], [em(0.1), lh * 0.4], [em(0.02), lh * 0.14]]
      : [[0, 0], [w - em(0.08), 0], [w, lh * 0.22], [w - em(0.05), lh * 0.58], [w - em(0.14), lh], [0, lh]];
  return (
    <View pointerEvents="none" style={[styles.cap, { width: w, height: lh }, side === 'start' ? { left: 1 - w } : { right: 1 - w }]}>
      <Svg width={w} height={lh}>
        <Polygon points={pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ')} fill={color} />
      </Svg>
    </View>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// A word: its own box, so its highlight fills the line exactly (rows meet, no gap and no overlap), and so the reader
// knows where it is (for the handles, a press, the word nearest a finger).
// ---------------------------------------------------------------------------------------------------------------
type WordLook = {
  /** The word's colour (and its space's): a highlight's (`ink`: drawn as a marker stroke) or the selection's. */
  bg?: string;
  gapBg?: string;
  ink?: boolean;
  gapInk?: boolean;
  /** The first and last word of a highlight (the stroke's rough ends). */
  hlS?: boolean;
  hlE?: boolean;
  over?: boolean;
  gapOver?: boolean;
  under?: string;
  gapUnder?: boolean;
};
const Word = memo(function Word({
  id,
  t: text,
  gap,
  look,
  font,
  count,
  onBox,
}: {
  id: string;
  t: string;
  gap: string;
  look: WordLook | undefined;
  font: TextStyle;
  /** How many Bible dictionaries have this word (Read ⋯ → Dictionary counts): a small number above its end. */
  count?: number;
  onBox: (id: string, l: LayoutRectangle) => void;
}) {
  const c = useColors();
  const lineH = font.lineHeight as number;
  const fs = font.fontSize as number;
  // The selection over a highlight (its colour showing through), and a friend's underline: drawn over the word (and
  // its space, when the next word has them too).
  const extras = (over?: boolean, under?: string) => (
    <>
      {over ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c.selOver }]} /> : null}
      {under ? <View pointerEvents="none" style={[styles.underline, { backgroundColor: under, bottom: Math.round(lineH * 0.13) }]} /> : null}
    </>
  );
  // A highlight's colour: a band behind the letters, with the felt-tip streak (the selection's is the text's own).
  const ink = (color: string | undefined, on: boolean | undefined) =>
    on && color ? (
      <>
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: color }]} />
        <Felt lh={lineH} fs={fs} />
      </>
    ) : null;
  // The number goes after the letters (before a comma or full stop after them), raised into the space above the line.
  const trail = count ? (/[^\p{L}\p{N}'’-]*$/u.exec(text)?.[0].length ?? 0) : 0;
  const wordText = (
    <Text style={[font, look?.bg && !look.ink ? { backgroundColor: look.bg } : null]} {...(WEB ? ({ dataSet: { wt: id } } as object) : { onLayout: (e: LayoutChangeEvent) => onBox(`${id}:t`, e.nativeEvent.layout) })}>
      {text}
    </Text>
  );
  const gapText = gap ? <Text style={[font, look?.gapBg && !look.gapInk ? { backgroundColor: look.gapBg } : null]}>{gap}</Text> : null;
  const wordHas = !!(look?.over || look?.under || look?.ink || count);
  const gapHas = !!(look?.gapOver || look?.gapUnder || look?.gapInk);
  if (!wordHas && !gapHas && !look?.bg && !look?.gapBg) {
    // Most words (no highlight, selection, note line or count): one piece of text, word and space, so one native view
    // and one layout event —
    // a chapter has hundreds of words. The letters' own width (for the selection's end handle) is the box less the
    // space (the reader takes a space as .26em: see the rows' marginRight).
    const spaceW = gap ? fs * 0.26 * gap.length : 0;
    return (
      <Text style={font} {...(WEB ? ({ dataSet: { w: id } } as object) : { onLayout: (e: LayoutChangeEvent) => { const l = e.nativeEvent.layout; onBox(id, l); onBox(`${id}:t`, { ...l, width: Math.max(1, l.width - spaceW) }); } })}>
        {text}{gap}
      </Text>
    );
  }
  return (
    <View {...(WEB ? ({ dataSet: { w: id } } as object) : { onLayout: (e: LayoutChangeEvent) => onBox(id, e.nativeEvent.layout) })} style={styles.cell}>
      {wordHas ? (
        <View>
          {look?.ink && look.bg && look.hlS ? <Cap side="start" color={look.bg} lh={lineH} fs={fs} /> : null}
          {look?.ink && look.bg && look.hlE ? <Cap side="end" color={look.bg} lh={lineH} fs={fs} /> : null}
          {ink(look?.bg, look?.ink)}
          {wordText}
          {extras(look?.over, look?.under)}
          {count ? (
            <Text
              pointerEvents="none"
              accessible={false}
              style={[
                styles.count,
                { color: c.muted, fontSize: Math.max(8, Math.round(fs * 0.45)), lineHeight: Math.max(9, Math.round(fs * 0.5)), right: Math.round(trail * fs * 0.27), top: Math.max(0, Math.round(lineH / 2 - fs * 1.02)) },
              ]}>
              {count}
            </Text>
          ) : null}
        </View>
      ) : (
        wordText
      )}
      {gapText && gapHas ? (
        <View>
          {ink(look?.gapBg, look?.gapInk)}
          {gapText}
          {extras(look?.gapOver, look?.gapUnder ? look?.under : undefined)}
        </View>
      ) : (
        gapText
      )}
    </View>
  );
});

/** A note marker after the last word: a pencil on my notes with text, a friend's initial on theirs. */
function Mark({ kind, color, letter, font, onPress, label }: { kind: 'mine' | 'friend'; color: Color; letter: string; font: TextStyle; onPress: () => void; label: string }) {
  const c = useColors();
  // .mark { 1.05em round (of .55em); margin 0 .15em; 600 .55em; raised .35em }: placed on the line as the web's is.
  const fs = font.fontSize as number;
  const lh = font.lineHeight as number;
  const em = fs * 0.55;
  const d = em * 1.05;
  const tip = useTip(label);
  return (
    <Pressable {...tip} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8} style={[WEB ? ({ pointerEvents: 'auto' } as object) : null, styles.markCell, { height: lh, marginHorizontal: em * 0.15 }]}>
      <View style={[styles.mark, { width: d, height: d, borderRadius: d / 2, backgroundColor: kind === 'mine' ? c.surface : BADGE[color], transform: [{ translateY: -fs * 0.064 }] }]}>
        {kind === 'mine' ? (
          <Icon name="pencil" size={em * 0.8} color={c.primary} strokeWidth={2.4} />
        ) : (
          <Text style={{ color: '#fff', fontSize: em, fontWeight: '600', lineHeight: d }}>{letter}</Text>
        )}
      </View>
    </Pressable>
  );
}

export default function Reader() {
  const c = useColors();
  const app = useApp();
  const lang = useLang();
  const nav = useNavigation();
  const { width: screenW } = useWindowDimensions();
  const { position, loadChapter, isChinese, versionInfo, prefs, parallel, showFriends } = app;
  const { book, chapter, version } = position;
  const chinese = isChinese(version);

  // The chapter's text (and the second version's): the one read for it, else the one read ahead beside it — so a turn
  // lands with its text already there.
  const [loaded, setLoaded] = useState<{ key: string; verses: Verse[]; alt: Verse[] | null } | null>(null);
  const peeks = useRef(new Map<string, { verses: Verse[]; alt: Verse[] | null }>());
  const marksOn = useRef(true); // (dictionary numbers on: then the chapters read ahead get theirs worked out too)
  const [, peeksReady] = useState(0);
  const [error, setError] = useState<{ text: string; own?: boolean; absent?: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [sel, setSelState] = useState<Sel | null>(null);
  const [dragging, setDragging] = useState(false); // a handle or a held finger moving the selection
  const [bars, setBarsState] = useState(true);
  const [flash, setFlash] = useState<{ from: number; to: number; id: number } | null>(null);
  const [progress, setProgress] = useState(0);
  const insets = useSafeAreaInsets();
  const [headH, setHeadH] = useState(63);
  const [rootH, setRootH] = useState(664);
  const [bubbleSize, setBubbleSize] = useState({ w: 0, h: 0 });
  // The dictionary's bubble in the selection bubble's place (it has the same row): this one hidden meanwhile.
  const [bubbleReplaced, setBubbleReplaced] = useState(false);
  const dictAfterSelect = useRef(false);
  const placeRef = useRef<() => ReturnType<SelectionContext['place']>>(() => null);
  const rowRef = useRef<(active?: string) => ReactNode>(() => null);
  const flashAnim = useRef(new Animated.Value(0)).current;
  const barsY = useRef(new Animated.Value(0)).current;
  const scroll = useRef<ScrollViewInstance>(null);
  const selRef = useRef<Sel | null>(null);
  selRef.current = sel;
  const setSel = (s: Sel | null) => {
    selRef.current = s;
    setSelState(s);
  };
  useScreenBack(() => setSel(null), !!sel); // (Android's back: the selection first)

  const altVersion = parallel && parallel !== version ? parallel : null;
  const canon = canonOf(versionInfo(version)); // (this version's books and how many chapters each has)
  const hereChapters = canon.find((b) => b.id === book)?.chapters || 0; // (0: this version doesn't have the book)
  const curKey = `${version}/${altVersion}/${book}/${chapter}`;
  const shown = loaded?.key === curKey ? loaded : peeks.current.get(curKey);
  const verses = shown?.verses ?? null;
  const alt = shown?.alt ?? null;
  const fontSize = prefs.fontSize;
  // (.reader-body: var(--verse-size)/1.9; .verse { padding-left: 1.5em })
  const lh = fontSize * 1.9;
  const gutter = fontSize * 1.5;

  // ---- the chapter (and the second version's) ----
  useLayoutEffect(() => {
    setSel(null);
    boxes.current = { verse: new Map(), row: new Map(), word: new Map() };
  }, [curKey]);
  useEffect(() => {
    let live = true;
    let prefetch: ReturnType<typeof setTimeout> | undefined;
    const key = curKey;
    setError(null);
    // (A book or chapter this version simply doesn't have: one from a Catholic Bible, opened in another.)
    if (chapter > hereChapters) {
      setError({ text: t(`${versionInfo(version).short} doesn't have ${bookName(book, getLang() === 'zh')} ${chapter}. Choose another book, or read it in a Bible that has it.`), absent: true });
      return;
    }
    loadChapter(version, book, chapter)
      .then(async (v) => {
        if (!live) return;
        const second = altVersion ? await loadChapter(altVersion, book, chapter).catch(() => null) : null;
        if (!live) return;
        setLoaded({ key, verses: v, alt: second });
        // The chapters either side are read ahead (from the phone's copy or the server) and laid beside this one, off
        // screen, so a turn slides them in already drawn.
        prefetch = setTimeout(() => {
          for (const d of [1, -1]) {
            const n = neighbourOf(canon, book, chapter, d);
            if (!n) continue;
            const k = `${version}/${altVersion}/${n.book}/${n.chapter}`;
            if (peeks.current.has(k)) continue;
            Promise.all([loadChapter(version, n.book, n.chapter), altVersion ? loadChapter(altVersion, n.book, n.chapter).catch(() => null) : null])
              // (its dictionary numbers too, so it lands with them drawn: nothing to redraw just after a turn)
              .then(async ([nv, na]) => {
                if (marksOn.current) {
                  const ctx = { server: app.server, api: app.api };
                  await Promise.all([
                    !isChinese(version) ? chapterMarks(ctx, nv, nv.map(([s]) => verseTokens(s, false))).catch(() => null) : null,
                    na && altVersion && !isChinese(altVersion) ? chapterMarks(ctx, na, na.map(([s]) => verseTokens(s, false))).catch(() => null) : null,
                  ]);
                }
                return [nv, na] as const;
              })
              .then(([nv, na]) => {
                peeks.current.set(k, { verses: nv, alt: na });
                for (const old of [...peeks.current.keys()].slice(0, -6)) peeks.current.delete(old);
                if (live) peeksReady((x) => x + 1);
              })
              .catch(() => {});
          }
        }, 400);
      })
      .catch((e) => {
        if (!live) return;
        const vi = versionInfo(version);
        const own = !!vi.mine && e?.status === 404;
        // Say which version and why (no connection, the server restarting…), with a button to try again.
        const text = own
          ? t(`${vi.short} doesn't have this chapter — adding it may not have finished. Repair it from the EPUB it came from.`)
          : e?.status === 0
            ? t(`${vi.name} needs a connection the first time you open a chapter.`)
            : !e?.status || e.status >= 500
              ? t(`${vi.short}: the server isn't answering right now (${e?.status || e?.message}). Try again in a moment.`)
              : `${vi.short}: ${t(e.message)}`;
        setError({ text, own });
      });
    return () => {
      live = false;
      clearTimeout(prefetch);
    };
  }, [version, altVersion, book, chapter, hereChapters, loadChapter, attempt]);

  const altChinese = altVersion ? isChinese(altVersion) : false;
  const tokens = useMemo(() => (verses || []).map(([s]) => verseTokens(s, chinese)), [verses, chinese]);
  const altTokens = useMemo(() => (alt ? alt.map(([s]) => verseTokens(s, altChinese)) : null), [alt, altChinese]);
  const words = useMemo(() => readerWords(tokens, altTokens), [tokens, altTokens]);
  // Dictionary counts (Read ⋯ → Dictionary counts, as the web app's markBibleWords): English text only, each version's.
  const markWords = app.settings.markWords !== false;
  marksOn.current = markWords;
  const mainCounts = useWordMarks(tokens, markWords && !chinese && !!verses, verses);
  const altCounts = useWordMarks(altTokens || NO_TOKENS, markWords && !!altTokens && !altChinese, alt);
  const counts = (v: number, w: number) => (v % 1 ? altCounts.get(`${Math.floor(v)}:${w}`) : mainCounts.get(`${v}:${w}`));

  // ---- the notes on this page (as pageNotes in the web app) ----
  const { mine, friends } = useMemo(() => {
    const inChapter = (n: Note) => n.book === book && n.chapter === chapter;
    const byCreated = (a: Note, b: Note) => (a.createdAt || 0) - (b.createdAt || 0);
    const here = (v: string) => (n: Note) => inChapter(n) && (n.version || 'web') === v;
    const allFriends = showFriends ? app.friendNotes : [];
    const m: Shown[] = app.myNotes.filter(here(version)).sort(byCreated);
    const f: Shown[] = allFriends.filter(here(version));
    if (!altVersion || !altTokens) return { mine: m, friends: f };
    const shift = (n: Note): Shown => ({ ...n, start: { ...n.start, verse: n.start.verse + 0.5 }, end: { ...n.end, verse: n.end.verse + 0.5 }, orig: n });
    // A note covering both versions also highlights its words in the other one (same colour, no second marker).
    const shadows = (list: Note[]): Shown[] =>
      list
        .filter((n) => inChapter(n) && n.alt?.start && n.alt?.end)
        .flatMap((n) => {
          const a = n.alt!;
          if ((n.version || 'web') === version && a.version === altVersion)
            return [{ ...n, body: '', shadow: true, start: { ...a.start!, verse: a.start!.verse + 0.5 }, end: { ...a.end!, verse: a.end!.verse + 0.5 }, orig: n }];
          if ((n.version || 'web') === altVersion && a.version === version) return [{ ...n, body: '', shadow: true, start: a.start!, end: a.end!, orig: n }];
          return [];
        });
    return {
      mine: [...m, ...app.myNotes.filter(here(altVersion)).sort(byCreated).map(shift), ...shadows(app.myNotes)],
      friends: [...f, ...allFriends.filter(here(altVersion)).map(shift), ...shadows(allFriends)],
    };
  }, [app.myNotes, app.friendNotes, showFriends, book, chapter, version, altVersion, altTokens]);

  const notesAt = useCallback(
    (p: Place) => {
      const at = (n: Shown) => inRange(p, n.start, n.end);
      const orig = (n: Shown) => (n.orig || n) as Note;
      // A note on both versions is placed twice (its words in each): list it once.
      const once = (list: Shown[]) => [...new Map(list.filter(at).map(orig).map((n) => [n.id, n])).values()];
      return { mine: once(mine), friends: once(friends) };
    },
    [mine, friends],
  );

  // ---- how each word looks: highlight (the newest note on top), friends' underline, the selection ----
  const looks = useMemo(() => {
    const out = new Map<string, WordLook>();
    const top = (list: Shown[], p: Place) => {
      let hit: Shown | null = null;
      for (const n of list) if (inRange(p, n.start, n.end)) hit = n;
      return hit;
    };
    const inSel = (p: Place) => !!sel && inRange(p, sel.start, sel.end);
    const rows: [number, ReturnType<typeof verseTokens>][] = [];
    tokens.forEach((v, i) => rows.push([i + 1, v]));
    altTokens?.forEach((v, i) => rows.push([i + 1.5, v]));
    for (const [verse, list] of rows) {
      list.forEach((tok, w) => {
        const p = { verse, word: w };
        const q = { verse, word: w + 1 };
        const m = top(mine, p);
        const f = top(friends, p);
        const s = inSel(p);
        if (!m && !f && !s) return;
        const m2 = tok.gap ? top(mine, q) : null;
        const f2 = tok.gap ? top(friends, q) : null;
        const sGap = s && !!tok.gap && inSel(q);
        const look: WordLook = {};
        if (m) {
          // (Drawn as a marker stroke, with its rough ends on the note's first and last words.)
          look.bg = c.highlight[m.color];
          look.ink = true;
          look.hlS = !cmpPlace(p, m.start);
          look.hlE = !cmpPlace(p, m.end);
        } else if (s) look.bg = c.sel;
        if (m && m2 === m) {
          look.gapBg = c.highlight[m.color];
          look.gapInk = true;
        } else if (sGap && !m) look.gapBg = c.sel;
        if (s && m) {
          look.over = true;
          look.gapOver = sGap;
        }
        if (f) {
          look.under = UNDERLINE[f.color];
          look.gapUnder = f2 === f;
        }
        out.set(key(p), look);
      });
    }
    return out;
  }, [tokens, altTokens, mine, friends, sel, c]);

  // ---- markers: one per note (a note on both versions only at its own place) ----
  const marks = useMemo(() => {
    const out = new Map<string, { kind: 'mine' | 'friend'; color: Color; letter: string; label: string; at: Place }[]>();
    const marked = new Set<string>();
    const once = (n: Shown) => {
      const id = (n.orig || n).id;
      if (marked.has(id)) return false;
      marked.add(id);
      return true;
    };
    const ownFirst = (list: Shown[]) => [...list].sort((a, b) => (a.shadow ? 1 : 0) - (b.shadow ? 1 : 0));
    const add = (n: Shown, kind: 'mine' | 'friend') => {
      const k = key(n.end);
      const who = dn(n.author);
      out.set(k, [...(out.get(k) || []), { kind, color: n.color, letter: firstChar(who), label: kind === 'mine' ? t('Your note') : t(`Note from ${who}`), at: n.end }]);
    };
    for (const n of ownFirst(mine)) if (n.body && once(n)) add(n, 'mine');
    for (const n of ownFirst(friends)) if (once(n)) add(n, 'friend');
    return out;
  }, [mine, friends, lang]);

  // ---- where everything is (relative to the chapter's box) ----
  const boxes = useRef({ verse: new Map<number, LayoutRectangle>(), row: new Map<number, LayoutRectangle>(), word: new Map<string, LayoutRectangle>() });
  const [layoutTick, setLayoutTick] = useState(0);
  const layoutTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const relayout = () => {
    if (layoutTimer.current) return;
    layoutTimer.current = setTimeout(() => {
      layoutTimer.current = null;
      setLayoutTick((n) => n + 1);
    }, 30);
  };
  const onWordBox = useCallback((id: string, l: LayoutRectangle) => {
    boxes.current.word.set(id, l);
    if (selRef.current) relayout();
  }, []);
  // The web (and the Android app): nothing is measured as it's laid out — a chapter has thousands of words, and being told
  // each one's box took seconds — the page itself is asked, when a finger comes down or something is selected.
  const inChapter = (q: string) => {
    const root = chapterRef.current as unknown as HTMLElement | null;
    const el = root?.querySelector<HTMLElement>(q);
    if (!root || !el) return null;
    const a = root.getBoundingClientRect(), b = el.getBoundingClientRect();
    return { x: b.left - a.left, y: b.top - a.top, width: b.width, height: b.height };
  };
  const verseBox = (v: number) => (WEB ? inChapter(`[data-v="${v}"]`) : boxes.current.verse.get(v)) || null;
  /** A row's top (a verse, or with v + 0.5 the second version's), from the chapter's. */
  const rowTop = (v: number, vb: { y: number }) => { const rb = WEB ? inChapter(`[data-r="${v}"]`) : boxes.current.row.get(v); return rb ? (WEB ? rb.y : vb.y + rb.y) : null; };
  /** The verses in order with their boxes. */
  const verseBoxes = (): [number, LayoutRectangle][] => {
    if (!WEB) return [...boxes.current.verse].sort((a, b) => a[0] - b[0]);
    const root = chapterRef.current as unknown as HTMLElement | null;
    if (!root) return [];
    const a = root.getBoundingClientRect();
    return [...root.querySelectorAll<HTMLElement>('[data-v]')].map((el) => { const b = el.getBoundingClientRect(); return [Number(el.dataset.v), { x: b.left - a.left, y: b.top - a.top, width: b.width, height: b.height }]; });
  };
  const wordBox = (p: Place): Box | null => {
    if (WEB) {
      const w = inChapter(`[data-w="${key(p)}"]`);
      if (!w) return null;
      const letters = inChapter(`[data-wt="${key(p)}"]`); // (a word drawn with something on it has its letters apart)
      const gap = (p.verse % 1 ? altTokens?.[Math.floor(p.verse) - 1] : tokens[p.verse - 1])?.[p.word]?.gap || '';
      return { x: w.x, y: w.y, w: w.width, h: w.height, tw: letters?.width ?? Math.max(1, w.width - gap.length * fontSize * 0.26) };
    }
    const b = boxes.current;
    const v = Math.floor(p.verse);
    const vb = b.verse.get(v);
    const rb = b.row.get(p.verse);
    const wb = b.word.get(key(p));
    if (!vb || !rb || !wb) return null;
    return { x: vb.x + rb.x + wb.x, y: vb.y + rb.y + wb.y, w: wb.width, h: wb.height, tw: b.word.get(`${key(p)}:t`)?.width ?? wb.width };
  };
  // The word at a point of the chapter's box: exactly (a press on the space after a word counts as that word), or the
  // nearest one (preferring the same line), for a finger moving a selection.
  const wordAt = (x: number, y: number, nearest: boolean): Place | null => {
    let best: Place | null = null;
    let bestD = Infinity;
    if (WEB) {
      const root = chapterRef.current as unknown as HTMLElement | null;
      if (!root) return null;
      const o = root.getBoundingClientRect();
      // (Only the words of the verses at the finger's height, or nearest to it.)
      const near = verseBoxes().map(([v, b]) => ({ v, d: y < b.y ? b.y - y : y > b.y + b.height ? y - b.y - b.height : 0 }));
      const least = Math.min(...near.map((n) => n.d));
      if (!near.length || (least && !nearest)) return null;
      for (const { v, d } of near) {
        if (d > least) continue;
        for (const el of root.querySelectorAll<HTMLElement>(`[data-v="${v}"] [data-w]`)) {
          const b = el.getBoundingClientRect();
          const l = b.left - o.left, t = b.top - o.top;
          const dx = x < l ? l - x : x > l + b.width ? x - l - b.width : 0;
          const dy = y < t ? t - y : y > t + b.height ? y - t - b.height : 0;
          const far = dy * 4 + dx;
          if (far >= bestD) continue;
          const [vs, ws] = el.dataset.w!.split(':');
          bestD = far;
          best = { verse: Number(vs), word: Number(ws) };
          if (!far) return best;
        }
      }
      return nearest ? best : null;
    }
    for (const w of words) {
      const r = wordBox(w);
      if (!r) continue;
      const dx = x < r.x ? r.x - x : x > r.x + r.w ? x - (r.x + r.w) : 0;
      const dy = y < r.y ? r.y - y : y > r.y + r.h ? y - (r.y + r.h) : 0;
      if (!dx && !dy) return { verse: w.verse, word: w.word };
      const d = dy * 4 + dx;
      if (d < bestD) {
        bestD = d;
        best = { verse: w.verse, word: w.word };
      }
    }
    return nearest ? best : null;
  };
  // A verse number (or the second version's arrow) at a point: its verse (v, or v + 0.5).
  const markAt = (x: number, y: number): number | null => {
    if (WEB && (x > gutter + 2 || x < -4)) return null;
    for (const [v, vb] of verseBoxes()) {
      if (x > vb.x + gutter + 2 || x < vb.x - 4 || (WEB && (y < vb.y || y > vb.y + vb.height))) continue;
      for (const rv of [v, v + 0.5]) {
        const top = rowTop(rv, vb);
        if (top == null) continue;
        if (y >= top && y <= top + lh) return rv;
      }
    }
    return null;
  };
  const versesOf = (v: number) => words.filter((w) => w.verse === v);

  // ---- the scroller: where it is on the screen, and how far down ----
  const scrollY = useRef(0);
  const viewport = useRef({ x: 0, y: 0, w: 0, h: 0 });
  const chapterTop = useRef(0);
  const scrollerRef = useRef<ViewInstance>(null);
  // Where the chapter's box was on the screen, and how far down the page was then.
  const chapterWin = useRef({ x: 0, y: 0, scroll: 0 });
  const measureChapter = () => {
    const at = scrollY.current;
    chapterRef.current?.measureInWindow((x, y) => {
      chapterWin.current = { x, y, scroll: at };
    });
  };
  const measureScroller = () => {
    scrollerRef.current?.measureInWindow((x, y, w, h) => {
      viewport.current = { x, y, w, h };
    });
    measureChapter();
  };
  // A point on the screen, in the chapter's box.
  const toChapter = (pageX: number, pageY: number) => ({
    x: pageX - chapterWin.current.x,
    y: pageY - chapterWin.current.y + (scrollY.current - chapterWin.current.scroll),
  });
  const contentH = useRef(1);
  const touched = useRef(false);
  const lastTop = useRef(0);
  const onScroll = (y: number) => {
    scrollY.current = y;
    const frac = Math.min(1, Math.max(0, y / Math.max(1, contentH.current - viewport.current.h)));
    setProgress(Math.round(frac * 50) / 50); // (only as fine as the percentage shows: no re-render on every scroll)
    // Reading on down slides the bars away (the reader's own scrolling, not while text is selected).
    if (touched.current && y > lastTop.current + 6 && y > 60 && !selRef.current) setBars(false);
    lastTop.current = y;
    if (selRef.current) relayout();
  };
  const topVisibleVerse = () => {
    for (const [v, vb] of verseBoxes()) if (vb.y + vb.height + chapterTop.current > scrollY.current + 8) return v;
    return 1;
  };

  // ---- the bars ----
  const setBars = (show: boolean) => setBarsState(show);
  useEffect(() => {
    Animated.timing(barsY, { toValue: bars ? 0 : 1, duration: 220, easing: Easing.ease, useNativeDriver: Platform.OS !== 'web' }).start();
    (nav as any).setOptions({ tabBarStyle: { position: 'absolute' }, barsHidden: !bars });
  }, [bars, c]);
  useEffect(() => {
    const unsub = (nav as any).addListener?.('blur', () => setBars(true));
    return unsub;
  }, [nav]);
  // Coming back to the Bible: friends' new notes (and any notes written offline sent).
  useFocusEffect(
    useCallback(() => {
      app.refreshNotes().catch(() => {});
    }, [app.refreshNotes]),
  );

  // ---- turning the page ----
  const gi = globalIndex(canon, book, chapter);
  const giRef = useRef(gi);
  giRef.current = gi;
  const strip = usePageStrip(-gi * screenW);
  const sliding = useRef(false);
  useLayoutEffect(() => { if (!sliding.current) strip.set(-gi * screenW); }, [gi, screenW]);
  const neighbour = (dir: number) => neighbourOf(canon, book, chapter, dir);
  const goChapter = (dir: number) => {
    const to = neighbour(dir);
    setBars(false); // turning the page hides the bars (a tap in the middle brings them back)
    if (!to) {
      toast(dir > 0 ? 'This is the last chapter of the Bible.' : 'This is the first chapter of the Bible.');
      return;
    }
    scrollY.current = 0;
    app.setPosition(to);
  };
  // Turning slides, as in the books (features/shelf/BookReader.tsx): the chapter follows the finger 1:1 (held back at
  // the Bible's first and last), and a turn — swipe or side tap — slides it out to that side, then the next one in.
  // Like a book's pages: the chapters before and after lie beside this one, a screen width away, on one strip that the
  // finger moves (at -gi × width when at rest, gi the chapter's place in the whole Bible). A turn slides the next one
  // fully in and only then makes it the chapter — it's drawn there already, so nothing is blank and nothing jumps.
  const settle = () => { if (!sliding.current) strip.slide(-giRef.current * screenW, 180, [0, 0, 0.58, 1]); };
  const follow = (dx: number) => { if (!sliding.current) strip.set(-giRef.current * screenW + (neighbour(dx < 0 ? 1 : -1) ? dx : dx * 0.3)); };
  const slideTurn = (dir: number) => {
    if (sliding.current) return;
    if (!neighbour(dir)) { settle(); return goChapter(dir); } // (says it's the first / last chapter)
    sliding.current = true;
    setBars(false);
    strip.slide(-(gi + dir) * screenW, 240, [0, 0, 0.58, 1], () => {
      sliding.current = false;
      goChapter(dir);
    });
  };
  // Which side of the page a tap is on: -1 near the left edge, 1 near the right, 0 elsewhere (12%, at least 42).
  const sideOf = (pageX: number) => {
    const { x, w } = viewport.current;
    const zone = Math.max(42, w * 0.12);
    return pageX < x + zone ? -1 : pageX > x + w - zone ? 1 : 0;
  };

  // ---- arriving at a place (a note, a bookmark, a shared verse): there, lit up for a moment ----
  const arrived = useRef(0);
  useEffect(() => {
    const a = app.arrival;
    if (!a || a.id === arrived.current || a.book !== book || a.chapter !== chapter || !verses) return;
    const go = () => {
      const vb = a.verse ? verseBox(a.verse) : null;
      if (a.verse && !vb) return false;
      arrived.current = a.id;
      if (vb) {
        const y = chapterTop.current + vb.y - Math.max(0, viewport.current.h / 2 - vb.height / 2);
        scroll.current?.scrollTo({ y: Math.max(0, y), animated: false });
        const last = Math.min(verses.length, Math.max(a.verse!, a.select ? Math.floor(a.select.end.verse) : a.until || a.verse!));
        setFlash({ from: a.verse!, to: last, id: a.id });
        flashAnim.setValue(1);
        Animated.timing(flashAnim, { toValue: 0, duration: 1600, delay: 150, useNativeDriver: false }).start();
      } else scroll.current?.scrollTo({ y: 0, animated: false });
      if (a.select) setSel(a.select);
      return true;
    };
    if (go()) return;
    const id = setInterval(() => go() && clearInterval(id), 60);
    const stop = setTimeout(() => clearInterval(id), 3000);
    return () => {
      clearInterval(id);
      clearTimeout(stop);
    };
  }, [app.arrival, verses, book, chapter, layoutTick]);

  // ---- gestures on the text ----
  type Press = {
    x: number; y: number; t: number; word: Place | null; mark: number | null; timer?: ReturnType<typeof setTimeout>;
    sliding?: boolean; done?: boolean; horiz: boolean | null; dx: number; moved: boolean; lastX: number; lastY: number; edge?: boolean;
  };
  const press = useRef<Press | null>(null);
  const lastTap = useRef<{ word: Place; time: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const lastMarkTap = useRef<{ v: number; time: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [scrollOk, setScrollOk] = useState(true);
  const holding = useRef(false); // (web: stop the page scrolling while a finger moves the selection)
  const auto = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopAuto = () => {
    if (auto.current) clearInterval(auto.current);
    auto.current = null;
  };
  // Scroll when the finger nears the top or bottom of the text.
  const autoScrollFor = (pageY: number, onTick: () => void) => {
    stopAuto();
    const { y, h } = viewport.current;
    const top = y + 50;
    const bottom = y + h - 60;
    const speed = pageY < top ? -(top - pageY) / 4 : pageY > bottom ? (pageY - bottom) / 4 : 0;
    if (!speed) return;
    auto.current = setInterval(() => {
      const max = Math.max(0, contentH.current - viewport.current.h);
      const next = Math.max(0, Math.min(max, scrollY.current + speed));
      if (next === scrollY.current) return;
      scrollY.current = next;
      scroll.current?.scrollTo({ y: next, animated: false });
      onTick();
    }, 16);
  };

  const showNotesAt = (p: Place) => {
    const here = notesAt(p);
    if (!here.mine.length && !here.friends.length) return;
    if (here.mine.length === 1 && !here.friends.length) return openNoteViewer(here.mine[0]);
    openSheet((close) => <NotesHere at={p} notesAt={notesAt} close={close} />, { label: 'Notes on this passage' });
  };

  const selectVerse = (v: number) => {
    const ws = versesOf(v);
    if (!ws.length) return;
    tick(true);
    setSel({ start: { verse: v, word: 0 }, end: { verse: v, word: ws[ws.length - 1].word } });
  };

  const endPress = (pageX: number, pageY: number, cancelled: boolean, at = Date.now()) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    if (p.timer) clearTimeout(p.timer);
    stopAuto();
    if (p.sliding) {
      holding.current = false;
      setScrollOk(true);
      setDragging(false);
      return;
    }
    if (p.horiz) {
      if (!cancelled && Math.abs(p.dx) > 75) slideTurn(p.dx < 0 ? 1 : -1);
      else settle();
      return;
    }
    // (How long the finger was down, by the touch's own times: just after a turn the app is busy drawing the new page
    // and gets to a tap late — by the clock a quick tap looked long, and the first tap on a new page was lost.)
    if (p.done || cancelled || p.moved || at - p.t > 600) return;
    const now = Date.now();
    const side = sideOf(p.x);
    // A tap near a side turns the page at once — no waiting to see whether a second tap comes. (Not on a verse number:
    // a double tap there selects the verse.)
    if (side && !selRef.current && p.mark == null) return slideTurn(side);
    // Double tap a verse number (or the arrow): select the verse. A single tap there acts like any other tap.
    if (p.mark != null) {
      const v = p.mark;
      if (lastMarkTap.current && lastMarkTap.current.v === v && now - lastMarkTap.current.time < 350) {
        clearTimeout(lastMarkTap.current.timer);
        lastMarkTap.current = null;
        setBars(false);
        selectVerse(v);
        return;
      }
      if (lastMarkTap.current) clearTimeout(lastMarkTap.current.timer);
      lastMarkTap.current = {
        v, time: now,
        timer: setTimeout(() => {
          lastMarkTap.current = null;
          if (selRef.current) setSel(null);
          else if (side) slideTurn(side);
          else setBars(!barsRef.current);
        }, 300),
      };
      return;
    }
    const single = () => {
      if (selRef.current) return setSel(null);
      if (side) return slideTurn(side); // a tap near a side turns the page, and only that
      // A tap on a word with notes opens them; any other tap shows or hides the bars.
      const here = p.word ? notesAt(p.word) : { mine: [], friends: [] };
      if (here.mine.length || here.friends.length) showNotesAt(p.word!);
      else setBars(!barsRef.current);
    };
    if (!p.word || !hooks.openDictionary) return single();
    // A second tap on the same word soon after is a double tap: straight to the dictionary (when it's in the app).
    if (lastTap.current && now - lastTap.current.time < 320 && !cmpPlace(lastTap.current.word, p.word)) {
      clearTimeout(lastTap.current.timer);
      lastTap.current = null;
      setBars(false);
      const w = words.find((x) => !cmpPlace(x, p.word!));
      if (!w) return;
      tick();
      if (SELECTION_ACTIONS.some((a) => a.id === 'dictionary')) {
        setSel({ start: p.word, end: p.word });
        dictAfterSelect.current = true;
      } else hooks.openDictionary?.(w.t, { book, chapter, version: w.alt ? altVersion! : version, verse: Math.floor(w.verse), word: w.word });
      return;
    }
    if (lastTap.current) clearTimeout(lastTap.current.timer);
    // (Done at once; a second tap on the word then hides the bars again and opens the dictionary. Only a word with a note
    // waits, so a double tap doesn't open the note first.)
    const on = notesAt(p.word);
    if (!on.mine.length && !on.friends.length) {
      lastTap.current = { word: p.word, time: now, timer: setTimeout(() => { lastTap.current = null; }, 320) };
      return single();
    }
    lastTap.current = { word: p.word, time: now, timer: setTimeout(() => ((lastTap.current = null), single()), 280) };
  };
  const barsRef = useRef(bars);
  barsRef.current = bars;

  const responder = {
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponderCapture: (e: GestureResponderEvent) => {
      // A sideways swipe is the reader's even if a marker took the press. (On phones it's the pan gesture's, below.)
      const p = press.current;
      if (!p || !WEB || p.edge) return false;
      const dx = e.nativeEvent.pageX - p.x;
      const dy = e.nativeEvent.pageY - p.y;
      return !p.sliding && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.3;
    },
    onResponderTerminationRequest: () => !(press.current?.sliding || press.current?.horiz),
    onResponderGrant: (e: GestureResponderEvent) => {
      measureScroller();
      touched.current = true;
      const { pageX, pageY } = e.nativeEvent;
      if (press.current?.timer) clearTimeout(press.current.timer);
      const pt = toChapter(pageX, pageY);
      const mark = markAt(pt.x, pt.y);
      const word = mark == null ? wordAt(pt.x, pt.y, false) : null;
      const p: Press = { x: pageX, y: pageY, t: touchTime(e), word, mark, dx: 0, moved: false, horiz: null, lastX: pageX, lastY: pageY };
      // (Web: a slide from the very edge is the one between screens, not a page turn.)
      if (WEB && typeof window !== 'undefined') p.edge = pageX <= EDGE || pageX >= window.innerWidth - EDGE;
      press.current = p;
      // A long press on a verse number or the arrow selects that whole verse.
      if (mark != null) {
        p.timer = setTimeout(() => {
          if (press.current !== p) return;
          p.done = true;
          selectVerse(mark);
        }, LONG_PRESS_MS);
        return;
      }
      if (!word) return;
      // Hold a word: it's selected, and sliding on extends the selection from it.
      p.timer = setTimeout(() => {
        if (press.current !== p) return;
        p.sliding = true;
        holding.current = true;
        setScrollOk(false);
        setDragging(true);
        tick(true);
        setSel({ start: word, end: word });
      }, LONG_PRESS_MS);
    },
    onResponderMove: (e: GestureResponderEvent) => {
      const p = press.current;
      if (!p) return;
      const { pageX, pageY } = e.nativeEvent;
      p.lastX = pageX;
      p.lastY = pageY;
      const dx = pageX - p.x;
      const dy = pageY - p.y;
      if (p.sliding) {
        const update = () => {
          const pt = toChapter(p.lastX, p.lastY);
          const q = wordAt(pt.x, pt.y, true);
          if (!q || !p.word) return;
          const next = cmpPlace(q, p.word) < 0 ? { start: q, end: p.word } : { start: p.word, end: q };
          const s = selRef.current;
          if (!s || cmpPlace(s.start, next.start) || cmpPlace(s.end, next.end)) setSel(next);
        };
        update();
        autoScrollFor(pageY, update);
        return;
      }
      if (!p.moved && Math.hypot(dx, dy) > 10) {
        p.moved = true;
        if (p.timer) clearTimeout(p.timer);
        // (Phones: a sideways swipe is the pan gesture's — it wins over the scrolling there, see `swipe`.)
        if (p.horiz == null) p.horiz = WEB && !p.edge && Math.abs(dx) > Math.abs(dy) * 1.3 && !selRef.current;
      }
      if (p.horiz) {
        p.dx = dx;
        follow(dx);
      }
    },
    onResponderRelease: (e: GestureResponderEvent) => endPress(e.nativeEvent.pageX, e.nativeEvent.pageY, false, touchTime(e)),
    onResponderTerminate: () => endPress(0, 0, true),
  };

  // Phones: swiping sideways to change chapter, as a pan gesture (react-native-gesture-handler) that becomes active
  // only once the finger has gone 14 points sideways before 12 up or down — so it never fights the scrolling, and the
  // scroll view never cuts it short. (Not while text is selected or a finger is moving a selection.)
  const turnRef = useRef(slideTurn);
  turnRef.current = slideTurn;
  const followRef = useRef(follow);
  followRef.current = follow;
  const swipe = usePanGesture({
    enabled: !WEB && scrollOk && !sel,
    activeOffsetX: [-14, 14],
    failOffsetY: [-12, 12],
    runOnJS: true,
    disableReanimated: true,
    onUpdate: (e) => followRef.current(e.translationX),
    onDeactivate: (e) => {
      if (!e.canceled && Math.abs(e.translationX) > 75 && Math.abs(e.translationX) > Math.abs(e.translationY) * 1.5) turnRef.current(e.translationX < 0 ? 1 : -1);
      else settle();
    },
    onFinalize: (e) => {
      if (e.canceled) settle();
    },
  });

  // Web: a finger moving the selection doesn't scroll the page, a long press doesn't open the browser's menu.
  const chapterRef = useRef<ViewInstance>(null);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = chapterRef.current as unknown as HTMLElement | null;
    if (!el?.addEventListener) return;
    const move = (ev: TouchEvent) => {
      if (holding.current) ev.preventDefault();
    };
    const menu = (ev: Event) => ev.preventDefault();
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('contextmenu', menu);
    (el.style as any).webkitTouchCallout = 'none';
    el.style.userSelect = 'none';
    (el.style as any).webkitUserSelect = 'none';
    return () => {
      el.removeEventListener('touchmove', move);
      el.removeEventListener('contextmenu', menu);
    };
  }, [verses]);

  // ---- the selection handles ----
  const handleGesture = (role: 'start' | 'end') => {
    let grab = { dx: 0, dy: 0 };
    let anchor: Place | null = null;
    let last = { x: 0, y: 0 };
    let mine: 'start' | 'end' = role;
    const update = () => {
      const pt = toChapter(last.x - grab.dx, last.y - grab.dy);
      const q = wordAt(pt.x, pt.y, true);
      if (!q || !anchor) return;
      const before = cmpPlace(q, anchor) < 0;
      mine = before ? 'start' : 'end'; // (crossed the other handle: the finger keeps "its" end)
      const next = before ? { start: q, end: anchor } : { start: anchor, end: q };
      const s = selRef.current;
      if (!s || cmpPlace(s.start, next.start) || cmpPlace(s.end, next.end)) setSel(next);
    };
    return {
      onStartShouldSetResponder: () => true,
      onResponderTerminationRequest: () => false,
      onResponderGrant: (e: GestureResponderEvent) => {
        measureScroller();
        const s = selRef.current;
        if (!s) return;
        mine = role;
        anchor = role === 'start' ? s.end : s.start;
        const b = wordBox(role === 'start' ? s.start : s.end);
        const pt = toChapter(e.nativeEvent.pageX, e.nativeEvent.pageY);
        // Aim at the word the handle is on: keep the finger's offset from that word's edge.
        grab = b ? { dx: pt.x - (role === 'start' ? b.x + 2 : b.x + b.tw - 2), dy: pt.y - (b.y + b.h / 2) } : { dx: 0, dy: role === 'start' ? -24 : 24 };
        last = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
        holding.current = true;
        setScrollOk(false);
        setDragging(true);
      },
      onResponderMove: (e: GestureResponderEvent) => {
        last = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
        update();
        autoScrollFor(last.y, update);
      },
      onResponderRelease: () => {
        stopAuto();
        holding.current = false;
        setScrollOk(true);
        setDragging(false);
      },
      onResponderTerminate: () => {
        stopAuto();
        holding.current = false;
        setScrollOk(true);
        setDragging(false);
      },
    };
  };
  const startHandle = useMemo(() => handleGesture('start'), [words, verses]);
  const endHandle = useMemo(() => handleGesture('end'), [words, verses]);

  useEffect(() => {
    if (sel || !bubbleReplaced) return;
    setBubbleReplaced(false);
    hooks.closeDictionary?.();
  }, [sel, bubbleReplaced]);

  // ---- what the selection makes ----
  const ctx = useMemo((): SelectionContext | null => {
    if (!sel) return null;
    const { start, end } = sel;
    const inAlt = isAltPlace(start);
    const textVersion = inAlt && altVersion ? altVersion : version;
    const main = selectedQuote(words, sel, 'main');
    const second = altVersion ? selectedQuote(words, sel, 'alt') : '';
    const mainVersion = main ? version : altVersion || version;
    const sharedVerse: SharedVerse = {
      book, chapter, start: Math.floor(start.verse), end: Math.floor(end.verse), version: mainVersion, label: versionInfo(mainVersion).short,
      text: (main || second).slice(0, 2000),
      parts: main ? { main: selectedParts(words, sel, 'main'), alt: second ? selectedParts(words, sel, 'alt') : [] } : { main: selectedParts(words, sel, 'alt'), alt: [] },
      ...(main && second && altVersion ? { alt: { version: altVersion, label: versionInfo(altVersion).short, text: second.slice(0, 2000) } } : {}),
    };
    return {
      start, end, book, chapter, textVersion, version, parallel: altVersion, quote: selectedQuote(words, sel), mainQuote: main, altQuote: second,
      sharedVerse, words: words.filter((w) => inRange(w, start, end)), chinese: isChinese(textVersion), clear: () => setSel(null),
      place: () => placeRef.current(), row: (active) => rowRef.current(active), replaceBubble: (open) => setBubbleReplaced(open),
    };
  }, [sel, words, version, altVersion, book, chapter]);

  // A new note on the selection: on the version it starts in, keeping each version's words apart.
  const draft = (color: Color): Note => {
    const { start, end } = sel!;
    const inAlt = isAltPlace(start);
    const textVersion = inAlt && altVersion ? altVersion : version;
    const ownQ = selectedQuote(words, sel!, inAlt ? 'alt' : 'main');
    const otherQ = altVersion ? selectedQuote(words, sel!, inAlt ? 'main' : 'alt') : '';
    const inSel = words.filter((x) => inRange(x, start, end));
    const own = inSel.filter((x) => x.alt === inAlt);
    const others = inSel.filter((x) => x.alt !== inAlt);
    const from = own[0] || start;
    const to = own[own.length - 1] || end;
    const otherRange = others.length
      ? { start: { verse: Math.floor(others[0].verse), word: others[0].word }, end: { verse: Math.floor(others[others.length - 1].verse), word: others[others.length - 1].word } }
      : {};
    return {
      id: newId(), book, chapter, version: textVersion, color, body: '', createdAt: Date.now(),
      start: { verse: Math.floor(from.verse), word: from.word }, end: { verse: Math.floor(to.verse), word: to.word },
      quote: ownQ || selectedQuote(words, sel!),
      parts: { main: selectedParts(words, sel!, inAlt ? 'alt' : 'main'), alt: ownQ && otherQ ? selectedParts(words, sel!, inAlt ? 'main' : 'alt') : [] },
      ...(ownQ && otherQ && altVersion ? { alt: { version: inAlt ? version : altVersion, quote: otherQ, ...otherRange } } : {}),
    };
  };
  const sameRange = (n: Note) => {
    if (!sel) return false;
    const d = draft(n.color);
    return n.version === d.version && !cmpPlace(n.start, d.start) && !cmpPlace(n.end, d.end);
  };
  const existing = sel ? app.myNotes.find((n) => n.book === book && n.chapter === chapter && sameRange(n)) : undefined;
  const highlight = (color: Color) => {
    app.saveNote(existing ? { ...existing, color } : draft(color));
    setSel(null);
    toast('Highlighted');
  };
  const copy = async () => {
    if (!sel) return;
    // A complete sentence gets its reference; a word or phrase is copied as is.
    const q = selectedQuote(words, sel);
    const text = hasFullSentence(words, sel) ? `${q} — ${ref(draft('yellow'))}` : q;
    try {
      await Clipboard.setStringAsync(text);
      toast('Copied');
    } catch {
      toast("Couldn't copy");
    }
    setSel(null);
  };

  // ---- the title bar ----
  const versionsLabel = altVersion ? `${versionInfo(version).short} + ${versionInfo(altVersion).short}` : versionInfo(version).short;
  const bookmarkPlace = () => {
    const v = topVisibleVerse();
    return { kind: 'bible' as const, book, chapter, verse: v, version, label: `${uiBookName(book)} ${chapter}:${v}` };
  };
  const marked = !!app.bookmarkAt('bible', book, chapter);
  const menu = (): MenuItem[] => [
    { id: 'bible-version', label: 'Bible versions', icon: 'versions', action: () => router.push('/versions') },
    {
      id: 'open-commentary', label: 'Commentary', icon: 'commentaryBooks',
      // Set by the commentary part of the app.
      action: () => (hooks.openCommentary ? hooks.openCommentary(topVisibleVerse()) : toast("Commentaries aren't in this app yet.")),
    },
    { id: 'bible-notes', label: 'Notes', icon: 'notes', action: () => router.navigate('/notes') },
    { id: 'bookmarks', label: 'Bookmarks', icon: 'bookmarks', action: () => router.push('/bookmarks') },
    { id: 'show-friends', label: "Friends' notes", icon: 'friendsNotes', toggle: { get: () => app.showFriends, set: (on) => app.setSetting('showFriends', on) } },
    { id: 'word-marks', label: 'Dictionary counts', icon: 'dictionary', toggle: { get: () => app.settings.markWords !== false, set: (on) => app.setSetting('markWords', on) } },
    { id: 'text-size', label: 'Text size', icon: 'serifAa', popover: () => <TextSize /> },
    { id: 'bible-info', label: 'Bible info', icon: 'info', action: () => openSheet(() => <BibleInfo id={version} second={altVersion} />, { label: 'Bible info' }) },
    { id: 'gestures-bible', label: 'Gestures', icon: 'hand', action: () => openSheet(() => <Gestures kind="bible" />, { label: 'Gestures' }) },
    ...menuEnd(),
  ];

  const font: TextStyle = useMemo(
    () => ({ fontSize, lineHeight: lh, color: c.text, ...(chinese ? {} : { fontFamily: SERIF }) }),
    [fontSize, lh, c.text, chinese],
  );
  const altFont: TextStyle = useMemo(
    () => ({ fontSize, lineHeight: lh, color: c.text, ...(altChinese ? { letterSpacing: fontSize * 0.02 } : { fontFamily: SERIF }) }),
    [fontSize, lh, c.text, altChinese],
  );
  const flashBg = useMemo(() => flashAnim.interpolate({ inputRange: [0, 1], outputRange: [c.flash.replace(/[\d.]+\)$/, '0)'), c.flash] }), [flashAnim, c.flash]);
  const idx = canon.findIndex((b) => b.id === book);
  const meta = canon[idx] || ALL_BOOKS.find((b) => b.id === book) || canon[0];
  const before = canon.slice(0, Math.max(0, idx)).reduce((s, b) => s + b.chapters, 0);
  const total = canon.reduce((s, b) => s + b.chapters, 0);
  const pct = ((before + chapter - 1 + progress) / total) * 100;

  const hs = sel ? wordBox(sel.start) : null;
  const he = sel ? wordBox(sel.end) : null;
  void layoutTick;
  // (The web: the handles and the bubble are put again once the words are drawn as selected, and when they're laid out anew.)
  useLayoutEffect(() => { if (WEB && selRef.current) setLayoutTick((n) => n + 1); }, [sel, font, altFont, verses, mainCounts, altCounts, screenW]);

  // ---- where things are on the screen (the reader fills it; the bars lie over the text) ----
  const padTop = 60 + insets.top; // .r-scroll { padding-top: 60px } (+ the phone's status bar)
  const navH = 84.3 + insets.bottom; // .bottom-nav: 12 + its buttons (58.3) + 14
  const area = { top: bars ? headH : 0, bottom: bars ? rootH - navH : rootH };
  // The chapter's box, on the screen: .r-scroll's padding (18px at the sides) and .reader-body's (6px at the top).
  const chapterX = 18 + insets.left;
  const chapterY = padTop + chapterTop.current - scrollY.current; // (chapterTop: already under .reader-body's 6px)
  // The selection bubble (placeBubble / placePopup): 36px above the first selected word (below the last when there's no
  // room), centred on the selection when it's on one line (else near its start), kept on the screen; its pointer at it.
  let bubble: { left: number; top: number; below: boolean; arrow: number; hidden: boolean } | null = null;
  if (sel && hs && he) {
    const a = { top: chapterY + hs.y, left: chapterX + hs.x, width: hs.tw };
    const z = { top: chapterY + he.y, bottom: chapterY + he.y + he.h, right: chapterX + he.x + he.tw };
    const hidden = z.bottom < area.top || a.top > area.bottom;
    const x = Math.abs(a.top - z.top) < 4 ? (a.left + z.right) / 2 : a.left + Math.min(60, a.width / 2);
    const w = bubbleSize.w;
    const h = bubbleSize.h;
    let y = a.top - 36 - h;
    let below = false;
    if (y < area.top + 4) {
      y = z.bottom + 36;
      below = true;
    }
    y = Math.max(area.top + 4, Math.min(y, area.bottom - h - 4));
    const left = Math.max(8, Math.min(x - w / 2, screenW - w - 8));
    bubble = { left, top: y, below, arrow: Math.max(16, Math.min(x - left, w - 16)), hidden };
  }
  // The selection bubble's buttons after Note and Copy (as the web app's: Share to chat, Commentary, Dictionary).
  const ACTION_ORDER = ['share', 'commentary', 'dictionary'];
  const ACTION_ICON: Record<string, IconName> = { share: 'message', commentary: 'commentaryBooks', dictionary: 'dictionary' };
  const actions = ctx
    ? SELECTION_ACTIONS.filter((a) => !a.show || a.show(ctx)).sort((x, y) => (ACTION_ORDER.indexOf(x.id) + 1 || 99) - (ACTION_ORDER.indexOf(y.id) + 1 || 99))
    : [];

  // (showNotesAt through a ref: the chapter's words below are made once per change of what they show, not on every render.)
  const notesAtRef = useRef(showNotesAt);
  notesAtRef.current = showNotesAt;
  const onMarkPress = useCallback((at: Place) => notesAtRef.current(at), []);
  const row = (v: number, toks: ReturnType<typeof verseTokens>, f: TextStyle, children?: ReactNode) => (
    <View style={[styles.row, { marginRight: f === font ? (chinese ? 0 : -fontSize * 0.26) : altChinese ? 0 : -fontSize * 0.26 }]} {...(WEB ? ({ dataSet: { r: String(v) } } as object) : { onLayout: (e: LayoutChangeEvent) => boxes.current.row.set(v, e.nativeEvent.layout) })}>
      {children}
      {toks.map((tok, w) => {
        const id = `${v}:${w}`;
        const m = marks.get(id);
        return (
          <WordAndMarks key={w} id={id} tok={tok} look={looks.get(id)} font={f} onBox={onWordBox} marks={m} onMark={onMarkPress} count={counts(v, w)} />
        );
      })}
    </View>
  );

  // The chapter's verses and words: made again only when what they show changes (the text, highlights and selection,
  // notes, dictionary counts, the font, a verse lit up) — not when the bars come and go or the page scrolls.
  // And a verse is made again only when its own changes (dragging a selection touches one or two of a long psalm's 176).
  const base = useMemo(() => ({}), [tokens, altTokens, mainCounts, altCounts, font, altFont, fontSize, gutter, lh, c.muted, chinese, altChinese]);
  const lookSigs = useMemo(() => {
    const m = new Map<number, string>();
    for (const [id, l] of looks) { const v = Math.floor(parseFloat(id)); m.set(v, (m.get(v) || '') + id + JSON.stringify(l)); }
    return m;
  }, [looks]);
  const made = useRef(new Map<number, { base: object; marks: object; sig: string; lit: unknown; el: ReactNode }>());
  // A chapter's first screenful is drawn at once and the rest a little at a time, frame by frame, so that turning to a
  // long one (or one in two versions) doesn't hold up the next tap.
  const firstWords = Math.ceil((1.3 * screenW * rootH) / (fontSize * lh));
  const upToWords = (from: number, budget: number) => versesFor(tokens, altTokens, from, budget);
  const [drawnTo, setDrawnTo] = useState<{ of: unknown; n: number }>({ of: null, n: 0 });
  const count = verses?.length || 0;
  const drawn = !WEB ? count : drawnTo.of === tokens ? Math.min(count, drawnTo.n) : Math.min(count, upToWords(0, firstWords));
  useEffect(() => {
    if (drawn >= count) return;
    const id = setTimeout(() => setDrawnTo({ of: tokens, n: upToWords(drawn, 500) }), 16);
    return () => clearTimeout(id);
  }, [drawn, count, tokens, altTokens]);
  const chapterBody = useMemo(() => (verses || []).slice(0, drawn).map((_, vi) => {
                const v = vi + 1;
                const lit = flash && v >= flash.from && v <= flash.to;
                const altToks = altTokens?.[vi];
                const sig = lookSigs.get(v) || '', had = made.current.get(v);
                if (had && had.base === base && had.marks === marks && had.sig === sig && had.lit === (lit ? flashBg : null)) return had.el;
                const el = (
                  <Animated.View
                    key={v}
                    {...(WEB ? ({ dataSet: { v: String(v) } } as object) : { onLayout: (e: LayoutChangeEvent) => boxes.current.verse.set(v, e.nativeEvent.layout) })}
                    // (The web: a finger lands on the page, not on a word — a word drawn as selected is another element, and a
                    // finger whose own element goes away is lost: sliding on after a hold did nothing.)
                    style={[{ paddingLeft: gutter }, WEB ? ({ pointerEvents: 'none' } as object) : null, lit ? { backgroundColor: flashBg } : null]}>
                    {/* .vnum { width 1.4em; .62em; muted; the line's height } */}
                    <Text style={[styles.vnum, { color: c.muted, fontSize: fontSize * 0.62, lineHeight: lh, width: fontSize * 1.4, fontFamily: SERIF }]}>{v}</Text>
                    {row(v, tokens[vi], font)}
                    {altToks?.length
                      ? row(
                          v + 0.5,
                          altToks,
                          altFont,
                          // (.alt-mark::before: a grey dotted arrow, down then right, .75em, in the number's column)
                          <View pointerEvents="none" style={[styles.altMark, { left: -fontSize * 1.2, top: fontSize * 0.475 }]}>
                            <AltArrow size={fontSize * 0.75} color={c.muted} />
                          </View>,
                        )
                      : null}
                  </Animated.View>
                );
                made.current.set(v, { base, marks, sig, lit: lit ? flashBg : null, el });
                return el;
              }), [verses, drawn, base, lookSigs, marks, flash, flashBg]);

  const makeRow = (active?: string) => ctx ? (
    <View style={styles.bubbleRow}>
      {COLORS.map((col) => (
        <Swatch key={col} size={28} color={col} label={t(`Highlight ${t(col)}`)} onPress={() => highlight(col)} />
      ))}
      <View style={[styles.selDivider, { backgroundColor: c.border }]} />
      <BubbleButton icon="notes" label="Note" onPress={() => { const n = existing || draft('yellow'); setSel(null); openNoteEditor(app, n); }} />
      <BubbleButton icon="copy" label="Copy" onPress={copy} />
      {actions.map((a) => (
        <BubbleButton key={a.id} icon={ACTION_ICON[a.id] || a.icon} label={a.label} on={a.id === active} onPress={() => a.onPress(ctx)} />
      ))}
    </View>
  ) : null;
  const bubbleRow = makeRow();
  rowRef.current = makeRow;
  placeRef.current = () => {
    if (!sel || !hs || !he) return null;
    const oneLine = Math.abs(hs.y - he.y) < 4;
    const x = oneLine ? chapterX + (hs.x + he.x + he.tw) / 2 : chapterX + hs.x + Math.min(60, hs.tw / 2);
    return { anchor: { x, top: chapterY + hs.y, bottom: chapterY + he.y + he.h }, area };
  };
  useEffect(() => {
    if (!dictAfterSelect.current || !ctx || !hs) return;
    dictAfterSelect.current = false;
    SELECTION_ACTIONS.find((a) => a.id === 'dictionary')?.onPress(ctx);
  });

  const running = `${bookNameIn(versionInfo(version), book)} ${chapter} · ${versionsLabel}`;
  return (
    <View style={{ flex: 1, backgroundColor: c.background, overflow: 'hidden' }} onLayout={(e) => setRootH(e.nativeEvent.layout.height)}>
      {/* The text, the whole screen: the bars lie over it (.r-scroll { padding: 60px 18px 110px }). */}
      <View ref={scrollerRef} style={StyleSheet.absoluteFill} onLayout={(e) => ((viewport.current.h = e.nativeEvent.layout.height), measureScroller())}>
        {/* The strip of chapters: the one before, this one, the next, side by side (see `strip`). */}
        <Animated.View ref={strip.ref} style={[styles.strip, { left: (gi - 1) * screenW, width: 3 * screenW }, strip.style]}>
        <View style={[styles.strip, { left: screenW, width: screenW }]}>
        <Scroller
          key={curKey}
          ref={scroll}
          scrollEnabled={scrollOk}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          onScroll={(e) => onScroll(e.nativeEvent.contentOffset.y)}
          onContentSizeChange={(_w, h) => (contentH.current = h)}
          contentContainerStyle={[styles.page, { flexGrow: 1 }]}>
          <SwipeArea gesture={swipe}>
          {/* Presses are taken over the whole page — margins and the space under the last verse too — so the side
              zones that turn the page reach the screen's edges, as in the books. */}
          <View {...responder} style={[{ flexGrow: 1, paddingTop: padTop, paddingBottom: 110 + insets.bottom, paddingLeft: 18 + insets.left, paddingRight: 18 + insets.right }, WEB ? ({ cursor: 'default', touchAction: 'pan-y' } as object) : null]}>
          <View style={{ paddingTop: 5.6 /* (.reader-body's 6px, less the .4px a line of inline text sits higher than a block's) */ }}>
            {error ? (
              <View>
                {/* .error { colour: error; margin: 0 0 16px } then .row-actions with Try again (.tonal-btn) */}
                <Text style={{ color: c.danger, fontSize: 22, lineHeight: lh, marginBottom: 16, fontFamily: SERIF }}>{error.text}</Text>
                <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
                  {/* (Nothing to try again when this version just doesn't have the book: choose another.) */}
                  {error.absent ? <Button label="Choose a book" variant="tonal" onPress={() => router.push('/picker')} />
                    : <Button label="Try again" variant="tonal" onPress={() => setAttempt((n) => n + 1)} />}
                </View>
              </View>
            ) : null}

            <View
              ref={chapterRef}
              onLayout={(e) => ((chapterTop.current = e.nativeEvent.layout.y), measureChapter())}>
              {chapterBody}

              {/* The selection's handles: a bar the height of the word, a knob above the start and below the end. */}
              {sel && hs ? (
                <View {...startHandle} accessibilityLabel={t('Selection start')} style={[styles.handle, { left: hs.x - 22, top: hs.y - KNOB + 2, height: hs.h + KNOB }]}>
                  <View style={[styles.knob, { top: 0, backgroundColor: c.handle }]} />
                  <View style={[styles.hbar, { top: KNOB - 2, height: hs.h, backgroundColor: c.handle }]} />
                </View>
              ) : null}
              {sel && he ? (
                <View {...endHandle} accessibilityLabel={t('Selection end')} style={[styles.handle, { left: he.x + he.tw - 22, top: he.y, height: he.h + KNOB }]}>
                  <View style={[styles.hbar, { top: 0, height: he.h, backgroundColor: c.handle }]} />
                  <View style={[styles.knob, { top: he.h - 2, backgroundColor: c.handle }]} />
                </View>
              ) : null}
            </View>

            {/* .version-credit { muted; 12px/1.4; margin-top 20px } */}
            {verses && version !== 'web' ? <Text style={[styles.credit, { color: c.muted }]}>{versionInfo(version).credit || versionInfo(version).name}</Text> : null}
          </View>
          </View>
          </SwipeArea>
        </Scroller>
        </View>
        {[-1, 1].map((d) => {
          const n = neighbourOf(canon, book, chapter, d);
          const pk = n && peeks.current.get(`${version}/${altVersion}/${n.book}/${n.chapter}`);
          return pk ? (
            <View key={`${n!.book}/${n!.chapter}`} pointerEvents="none" style={[styles.strip, { left: (1 + d) * screenW, width: screenW }]}>
              <ChapterPeek verses={pk.verses} alt={pk.alt} chinese={chinese} altChinese={altChinese}
                counts={markWords && !chinese ? marksDone(pk.verses) : undefined} altCounts={markWords && pk.alt && !altChinese ? marksDone(pk.alt) : undefined} fontSize={fontSize} text={c.text} muted={c.muted}
                padTop={padTop} padBottom={110 + insets.bottom} padLeft={18 + insets.left} padRight={18 + insets.right}
                credit={version !== 'web' ? versionInfo(version).credit || versionInfo(version).name : null} />
            </View>
          ) : null;
        })}
        </Animated.View>
      </View>

      {/* What's being read, above the text, and where in the Bible, below it (.b-running, .b-progress): the bars slide over them. */}
      <Text numberOfLines={1} pointerEvents="none" style={[styles.running, { color: c.muted, backgroundColor: c.background, paddingTop: 14 + insets.top }]}>
        {running}
      </Text>
      <View pointerEvents="none" style={[styles.progress, { backgroundColor: c.background, paddingBottom: 12 + insets.bottom }]}>
        <Text style={[styles.progressText, { color: c.muted }]}>{partOfWhole(chapter, meta.chapters)}</Text>
        <Text style={[styles.progressText, { color: c.muted }]}>{`${Math.min(100, Math.max(0, pct)).toFixed(1).replace(/\.0$/, '')}%`}</Text>
      </View>

      {/* The title bar (.r-head): the book (choose a book) and the chapter (choose a chapter) in the app's colour, the
          version(s) in a small outline; the bookmark; ⋯. A line under it. */}
      <Animated.View
        onLayout={(e) => setHeadH(e.nativeEvent.layout.height)}
        style={[
          styles.bar,
          { backgroundColor: c.background, borderBottomColor: c.border, paddingTop: 14 + insets.top, paddingLeft: 16 + insets.left, paddingRight: 16 + insets.right },
          { transform: [{ translateY: barsY.interpolate({ inputRange: [0, 1], outputRange: [0, -headH] }) }] },
        ]}
        pointerEvents={bars ? 'auto' : 'none'}>
        <View style={styles.rTitle}>
          <Pressable accessibilityRole="button" accessibilityLabel={t(`${bookNameIn(versionInfo(version), book)}. Choose a book`)} onPress={() => router.push('/picker')} style={styles.titleBtn}>
            <Text style={[styles.titleText, { color: c.primary }]} numberOfLines={1}>
              {bookNameIn(versionInfo(version), book)}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(`Chapter ${chapter}. Choose a chapter`)}
            onPress={() => router.push({ pathname: '/picker', params: { chapters: '1' } })}
            style={[styles.titleBtn, styles.chapterBtn]}>
            <Text style={[styles.titleText, { color: c.primary }]}>{chapter}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t(`${versionInfo(version).name}. Choose a Bible version`)} onPress={() => router.push('/versions')} style={[styles.versionBtn, { borderColor: c.border }]}>
            <Text style={[styles.versionText, { color: c.muted }]} numberOfLines={1}>
              {versionsLabel}
            </Text>
          </Pressable>
        </View>
        {/* .bm-btn: the bookmark's outline (28px: the button's room), filled in the app's colour when this chapter is bookmarked */}
        <IconButton
          icon="bookmark"
          size={28}
          style={{ paddingBottom: 6.6 }}
          label={marked ? 'Remove bookmark' : 'Bookmark'}
          pressed={marked}
          filled={marked}
          color={marked ? c.primary : c.text}
          onPress={() => toast(app.toggleBookmark(bookmarkPlace()) ? 'Bookmarked' : 'Bookmark removed')}
        />
        <MoreButton items={menu} style={{ marginRight: -8 }} />
      </Animated.View>

      {/* The selection bubble (.sel-toolbar), by the selected words: colours | Note, Copy, the other parts' actions. */}
      {sel && ctx && bubble && !bubbleReplaced ? (
        <View
          accessibilityRole="toolbar"
          accessibilityLabel={t('Selection actions')}
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            if (Math.abs(width - bubbleSize.w) > 0.5 || Math.abs(height - bubbleSize.h) > 0.5) setBubbleSize({ w: width, h: height });
          }}
          style={[styles.bubble, { backgroundColor: c.surface, left: bubble.left, top: bubble.top, maxWidth: screenW - 16, opacity: bubble.hidden || !bubbleSize.w ? 0 : 1 }]}
          pointerEvents={bubble.hidden ? 'none' : 'auto'}>
          <View style={[styles.bubbleArrow, { backgroundColor: c.surface, left: bubble.arrow - 7 }, bubble.below ? { top: -7 } : { bottom: -7 }]} />
          {bubbleRow}
        </View>
      ) : null}
    </View>
  );
}

/** A round icon button in the selection bubble (.bubble-btn: 36px, a 22px icon in the app's colour). */
function BubbleButton({ icon, label, onPress, on }: { icon: IconName; label: string; onPress: () => void; on?: boolean }) {
  const c = useColors();
  const tip = useTip(t(label));
  return (
    <Pressable
      {...tip}
      accessibilityRole="button"
      accessibilityLabel={t(label)}
      accessibilityState={on ? { expanded: true } : undefined}
      onPress={onPress}
      style={({ pressed }) => [
        styles.bubbleBtn,
        // (.dict-btn[aria-expanded="true"]: the app's colour at 16%; :active, at 14%)
        on ? { backgroundColor: c.scheme === 'dark' ? 'rgba(143,220,196,0.16)' : 'rgba(0,107,88,0.16)' } : pressed && { backgroundColor: c.scheme === 'dark' ? 'rgba(143,220,196,0.14)' : 'rgba(0,107,88,0.14)' },
      ]}>
      <AnyIcon name={icon} size={22} color={c.primary} />
    </Pressable>
  );
}

/** The text, with the sideways swipe on it (phones; on the web the reader's own touch handling does it). */
function SwipeArea({ gesture, children }: { gesture: ReturnType<typeof usePanGesture>; children: ReactNode }) {
  if (WEB) return <>{children}</>;
  return <GestureDetector gesture={gesture}>{children}</GestureDetector>;
}

const noBox = () => {};
/** How many verses hold about `budget` words from verse `from` on (both versions' counted; at least one more). */
const versesFor = (main: unknown[][], second: unknown[][] | null | undefined, from: number, budget: number) => {
  let n = from, used = 0;
  while (n < main.length && (n === from || used < budget)) { used += main[n].length + (second?.[n]?.length || 0) + 4; n++; }
  return n;
};
/** A chapter lying beside the one being read, drawn as it will show when turned to (from its top): its words as the
 *  reader draws them, without notes, selection or anything to tap. */
const ChapterPeek = memo(function ChapterPeek({ verses, alt, chinese, altChinese, fontSize, text, muted, padTop, padBottom, padLeft, padRight, credit, counts, altCounts }: {
  verses: Verse[]; alt: Verse[] | null; chinese: boolean; altChinese: boolean; fontSize: number; text: string; muted: string;
  counts?: Map<string, number>; altCounts?: Map<string, number>;
  padTop: number; padBottom: number; padLeft: number; padRight: number; credit: string | null;
}) {
  const lh = fontSize * 1.9;
  const font = useMemo<TextStyle>(() => ({ fontSize, lineHeight: lh, color: text, ...(chinese ? {} : { fontFamily: SERIF }) }), [fontSize, lh, text, chinese]);
  const altFont = useMemo<TextStyle>(() => ({ fontSize, lineHeight: lh, color: text, ...(altChinese ? { letterSpacing: fontSize * 0.02 } : { fontFamily: SERIF }) }), [fontSize, lh, text, altChinese]);
  // (Only its first screenful: no more of it can show until it's turned to.)
  const { width, height } = useWindowDimensions();
  const shown = useMemo(() => {
    let n = 0, used = 0;
    const size = (s: string | undefined, zh: boolean) => (!s ? 0 : zh ? s.length : s.length / 5);
    while (n < verses.length && used < (1.3 * width * height) / (fontSize * lh)) { used += size(verses[n][0], chinese) + size(alt?.[n]?.[0], altChinese) + 4; n++; }
    return n;
  }, [verses, alt, width, height, fontSize, lh, chinese, altChinese]);
  const row = (v: number, s: string, zh: boolean, f: TextStyle, children?: ReactNode) => (
    <View style={[styles.row, { marginRight: zh ? 0 : -fontSize * 0.26 }]}>
      {children}
      {verseTokens(s, zh).map((tok, w) => <Word key={w} id={`${v}:${w}`} t={tok.t} gap={tok.gap} look={undefined} font={f} onBox={noBox}
        count={(v % 1 ? altCounts : counts)?.get(`${Math.floor(v)}:${w}`)} />)}
    </View>
  );
  return (
    <ScrollView scrollEnabled={false} showsVerticalScrollIndicator={false} contentContainerStyle={[styles.page, { paddingTop: padTop, paddingBottom: padBottom, paddingLeft: padLeft, paddingRight: padRight }]}>
      <View style={{ paddingTop: 5.6 }}>
        <View>
          {(WEB ? verses.slice(0, shown) : verses).map(([s], vi) => {
            const v = vi + 1;
            const a = alt?.[vi]?.[0];
            return (
              <View key={v} style={{ paddingLeft: fontSize * 1.5 }}>
                <Text style={[styles.vnum, { color: muted, fontSize: fontSize * 0.62, lineHeight: lh, width: fontSize * 1.4, fontFamily: SERIF }]}>{v}</Text>
                {row(v, s, chinese, font)}
                {a ? row(v + 0.5, a, altChinese, altFont,
                  <View pointerEvents="none" style={[styles.altMark, { left: -fontSize * 1.2, top: fontSize * 0.475 }]}>
                    <AltArrow size={fontSize * 0.75} color={muted} />
                  </View>) : null}
              </View>
            );
          })}
        </View>
        {credit ? <Text style={[styles.credit, { color: muted }]}>{credit}</Text> : null}
      </View>
    </ScrollView>
  );
});

function WordAndMarks({
  id, tok, look, font, onBox, marks, onMark, count,
}: {
  id: string;
  tok: { t: string; gap: string };
  look: WordLook | undefined;
  font: TextStyle;
  count?: number;
  onBox: (id: string, l: LayoutRectangle) => void;
  marks?: { kind: 'mine' | 'friend'; color: Color; letter: string; label: string; at: Place }[];
  onMark: (at: Place) => void;
}) {
  if (!marks?.length) return <Word id={id} t={tok.t} gap={tok.gap} look={look} font={font} count={count} onBox={onBox} />;
  // (The markers go right after the word's letters, before its space.)
  return (
    <>
      <Word id={id} t={tok.t} gap="" look={look} font={font} count={count} onBox={onBox} />
      {marks.map((m, i) => (
        <Mark key={i} kind={m.kind} color={m.color} letter={m.letter} font={font} label={m.label} onPress={() => onMark(m.at)} />
      ))}
      {tok.gap ? <Text style={font}>{tok.gap}</Text> : null}
    </>
  );
}

/** The notes on the passage tapped: mine (with their ⋯) and friends'. */
function NotesHere({ at, notesAt, close }: { at: Place; notesAt: (p: Place) => { mine: Note[]; friends: Note[] }; close: () => void }) {
  const app = useApp();
  const here = notesAt(at);
  useEffect(() => {
    if (!here.mine.length && !here.friends.length) close();
  }, [here.mine.length, here.friends.length]);
  // (As the web app's: "Notes here", then my notes (with their ⋯) and friends', each a card 14px apart.)
  return (
    <View>
      <SheetTitle>{t('Notes here')}</SheetTitle>
      {here.mine.map((n) => (
        <NoteCard key={n.id} note={n} menu={noteActions(app, n, { close })} style={{ marginBottom: 14 }} />
      ))}
      {here.friends.map((n) => (
        <NoteCard key={n.id} note={n} friend style={{ marginBottom: 14 }} onPress={n.versionLabel || n.alt?.label ? () => openFriendNote(app, n) : undefined} />
      ))}
    </View>
  );
}

/** The language's name in the interface language (Intl, where there is one). */
const langName = (code?: string) => {
  if (!code) return '';
  try {
    return new (Intl as any).DisplayNames([getLang() === 'zh' ? 'zh-CN' : 'en'], { type: 'language' }).of(code) || code;
  } catch {
    return code;
  }
};
// Bible info (the web app's bibleInfo → bookInfoSheet): its name, short name, year, language, books, where it's from, rights.
function BibleInfo({ id }: { id: string; second?: string | null }) {
  const app = useApp();
  const v = app.versionInfo(id) as typeof app.versions[number] & { missing?: string[] };
  const all = canonOf(v).length, have = all - (v.missing?.length || 0);
  return (
    <View>
      <SheetTitle>{t('Bible info')}</SheetTitle>
      <InfoRows
        rows={[
          [t('Title'), v.name],
          [t('Short name'), v.short],
          [t('Date'), v.year ? String(v.year) : ''],
          [t('Language'), langName(v.lang)],
          [t('Books'), v.mine ? `${have} / ${all}` : '66'],
          [t('Source'), t(v.mine ? 'Added from your own copy' : 'Built in')],
          [t('Rights'), v.mine ? '' : v.credit || ''],
        ]}
      />
    </View>
  );
}

// Gestures: how to use the page (Read ⋯ → Gestures), as the web app's GESTURES.
export const GESTURES: Record<'bible', [string, string][]> = {
  bible: [
    ['Tap at an edge, or swipe', 'Next or previous chapter'],
    ['Tap in the middle', 'Show or hide the bars'],
    ['Hold a word', 'Select text; drag the handles to select more'],
    ['Double tap a word', 'Its dictionary entry'],
    ['Tap a verse number twice, or hold it', 'Select the whole verse'],
    ['Tap a highlight', 'Its note'],
    ['Read on down the page', 'The bars slide away'],
  ],
};
function Gestures({ kind }: { kind: keyof typeof GESTURES }) {
  return (
    <View>
      <SheetTitle>{t('Gestures')}</SheetTitle>
      <InfoRows rows={GESTURES[kind].map(([g, does]) => [t(g), t(does)])} />
    </View>
  );
}

const styles = StyleSheet.create({
  infoRow: { flexDirection: 'row', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  // .b-running { 13px; muted; centred; padding: 14px 20px 8px } .b-progress { padding: 8px 20px 12px }
  running: { position: 'absolute', top: 0, left: 0, right: 0, textAlign: 'center', fontSize: 13, lineHeight: 18.85, paddingBottom: 8, paddingHorizontal: 20 },
  progress: { position: 'absolute', bottom: 0, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingTop: 8, paddingHorizontal: 20 },
  progressText: { fontSize: 13, lineHeight: 18.85 },
  // .r-head { padding: 14px 16px 8px; a line under it; flex, centred, gap 8px }
  bar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 8, borderBottomWidth: 1 },
  // .r-title { flex: 1; gap: 1.1em (of 17px) }
  rTitle: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 18.7 },
  // .r-title button { padding: 6px .4em; margin: 0 -.4em } (+ button: margin-left 0; min-width 2.4em)
  titleBtn: { paddingVertical: 6, paddingHorizontal: 6.8, marginHorizontal: -6.8, flexShrink: 1 },
  chapterBtn: { marginLeft: 0, minWidth: 40.8, flexShrink: 0 },
  titleText: { fontSize: 17, fontWeight: '500', lineHeight: 24.65 },
  // .r-version { 500 13px; muted; 1px divider outline; 12 round; padding 2px 8px; margin-left 4px }
  versionBtn: { borderWidth: 1, borderRadius: 12, paddingVertical: 2, paddingHorizontal: 8, marginLeft: 4, flexShrink: 1, minWidth: 0 },
  versionText: { fontSize: 13, fontWeight: '500', lineHeight: 18.85 },
  page: { maxWidth: 680, width: '100%', alignSelf: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', position: 'relative' },
  strip: { position: 'absolute', top: 0, bottom: 0 },
  cell: { flexDirection: 'row' },
  underline: { position: 'absolute', left: 0, right: 0, height: 3 },
  cap: { position: 'absolute', top: 0 },
  count: { position: 'absolute', fontWeight: '600' },
  vnum: { position: 'absolute', left: 0, top: 0, textAlign: 'left' },
  altMark: { position: 'absolute' },
  markCell: { justifyContent: 'center' },
  mark: { alignItems: 'center', justifyContent: 'center' },
  handle: { position: 'absolute', width: 44, zIndex: 5 },
  hbar: { position: 'absolute', left: 21, width: 2.5, borderRadius: 1 },
  knob: { position: 'absolute', left: 11, width: KNOB, height: KNOB, borderRadius: KNOB / 2, shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 3, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  credit: { fontSize: 12, lineHeight: 16.8, marginTop: 20 },
  // .sel-toolbar { column; gap 4; padding 10px 12px 6px; 28 round; surface; shadow 0 6px 20px rgba(0,0,0,.4) }
  bubble: { position: 'absolute', zIndex: 20, paddingTop: 10, paddingHorizontal: 12, paddingBottom: 6, borderRadius: 28, shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 12 },
  bubbleArrow: { position: 'absolute', width: 14, height: 14, borderRadius: 2, transform: [{ rotate: '45deg' }] },
  bubbleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  selDivider: { width: 1, height: 24, marginHorizontal: 2 },
  bubbleBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
