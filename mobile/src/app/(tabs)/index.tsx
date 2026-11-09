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
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Animated,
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
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Polygon } from 'react-native-svg';

import { NoteCard, noteActions, openFriendNote, openNoteEditor, openNoteViewer } from '../../components/notes';
import { closeAll, openSheet, toast, type IconName, type MenuItem } from '../../components/overlay';
import { menuEnd, TextSize } from '../../components/settings';
import { Button, IconButton, MoreButton, Swatch, useTip } from '../../components/ui';
import { useWordMarks } from '../../features/words';
import { BADGE, BOOKS, COLORS, UNDERLINE, bookName, cmpPlace, inRange, newId, versionYear, verseTokens, type Color, type Note, type Place, type Verse } from '../../lib/bible';
import { dn, firstChar, partOfWhole, ref, uiBookName } from '../../lib/format';
import { hooks, type SharedVerse } from '../../lib/hooks';
import { t, useLang } from '../../lib/i18n';
import { hasFullSentence, isAltPlace, readerWords, selectedParts, selectedQuote, type ReaderWord } from '../../lib/selection';
import { useApp } from '../../state/AppState';
import { SERIF, useColors } from '../../theme';

const LONG_PRESS_MS = 400;
const NO_TOKENS: ReturnType<typeof verseTokens>[] = [];
/** The web leaves the very edges (24px) to the slides between screens (src/components/shell.tsx). */
const EDGE = 24;
const WEB = Platform.OS === 'web';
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
    <Text style={[font, look?.bg && !look.ink ? { backgroundColor: look.bg } : null]} onLayout={(e) => onBox(`${id}:t`, e.nativeEvent.layout)}>
      {text}
    </Text>
  );
  const gapText = gap ? <Text style={[font, look?.gapBg && !look.gapInk ? { backgroundColor: look.gapBg } : null]}>{gap}</Text> : null;
  const wordHas = !!(look?.over || look?.under || look?.ink || count);
  const gapHas = !!(look?.gapOver || look?.gapUnder || look?.gapInk);
  return (
    <View onLayout={(e) => onBox(id, e.nativeEvent.layout)} style={styles.cell}>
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
  const size = Math.round((font.fontSize as number) * 0.62);
  const tip = useTip(label);
  return (
    <Pressable {...tip} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8} style={[styles.markCell, { height: font.lineHeight as number }]}>
      <View style={[styles.mark, { width: size + 6, height: size + 6, borderRadius: (size + 6) / 2, backgroundColor: kind === 'mine' ? c.surface : BADGE[color], marginBottom: size * 0.7 }]}>
        {kind === 'mine' ? (
          <Ionicons name="pencil" size={size * 0.8} color={c.primary} />
        ) : (
          <Text style={{ color: '#fff', fontSize: size * 0.8, fontWeight: '700', lineHeight: size + 2 }}>{letter}</Text>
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

  const [verses, setVerses] = useState<Verse[] | null>(null);
  const [alt, setAlt] = useState<Verse[] | null>(null);
  const [error, setError] = useState<{ text: string; own?: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [sel, setSelState] = useState<Sel | null>(null);
  const [dragging, setDragging] = useState(false); // a handle or a held finger moving the selection
  const [bars, setBarsState] = useState(true);
  const [flash, setFlash] = useState<{ from: number; to: number; id: number } | null>(null);
  const [progress, setProgress] = useState(0);
  const flashAnim = useRef(new Animated.Value(0)).current;
  const slideX = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const barsY = useRef(new Animated.Value(0)).current;
  const scroll = useRef<ScrollViewInstance>(null);
  const selRef = useRef<Sel | null>(null);
  selRef.current = sel;
  const setSel = (s: Sel | null) => {
    selRef.current = s;
    setSelState(s);
  };

  const altVersion = parallel && parallel !== version ? parallel : null;
  const fontSize = prefs.fontSize;
  const lh = Math.round(fontSize * 1.9);
  const gutter = Math.round(fontSize * 1.5);

  // ---- the chapter (and the second version's) ----
  const slideFrom = useRef(0);
  useEffect(() => {
    let live = true;
    setVerses(null);
    setAlt(null);
    setError(null);
    setSel(null);
    boxes.current = { verse: new Map(), row: new Map(), word: new Map() };
    loadChapter(version, book, chapter)
      .then(async (v) => {
        if (!live) return;
        const second = altVersion ? await loadChapter(altVersion, book, chapter).catch(() => null) : null;
        if (!live) return;
        setAlt(second);
        setVerses(v);
        if (slideFrom.current) {
          slideX.setValue(slideFrom.current * Math.min(120, screenW * 0.3));
          fade.setValue(0);
          Animated.parallel([
            Animated.timing(slideX, { toValue: 0, duration: 220, useNativeDriver: Platform.OS !== 'web' }),
            Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: Platform.OS !== 'web' }),
          ]).start();
          slideFrom.current = 0;
        }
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
    };
  }, [version, altVersion, book, chapter, loadChapter, attempt]);

  const altChinese = altVersion ? isChinese(altVersion) : false;
  const tokens = useMemo(() => (verses || []).map(([s]) => verseTokens(s, chinese)), [verses, chinese]);
  const altTokens = useMemo(() => (alt ? alt.map(([s]) => verseTokens(s, altChinese)) : null), [alt, altChinese]);
  const words = useMemo(() => readerWords(tokens, altTokens), [tokens, altTokens]);
  // Dictionary counts (Read ⋯ → Dictionary counts, as the web app's markBibleWords): English text only, each version's.
  const markWords = app.settings.markWords !== false;
  const mainCounts = useWordMarks(tokens, markWords && !chinese && !!verses);
  const altCounts = useWordMarks(altTokens || NO_TOKENS, markWords && !!altTokens && !altChinese);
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
  const wordBox = (p: Place): Box | null => {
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
    for (const [v, vb] of boxes.current.verse) {
      if (x > vb.x + gutter + 2 || x < vb.x - 4) continue;
      for (const rv of [v, v + 0.5]) {
        const rb = boxes.current.row.get(rv);
        if (!rb) continue;
        const top = vb.y + rb.y;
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
    setProgress(frac);
    // Reading on down slides the bars away (the reader's own scrolling, not while text is selected).
    if (touched.current && y > lastTop.current + 6 && y > 60 && !selRef.current) setBars(false);
    lastTop.current = y;
    if (selRef.current) relayout();
  };
  const topVisibleVerse = () => {
    for (const [v, vb] of [...boxes.current.verse].sort((a, b) => a[0] - b[0])) if (vb.y + vb.height + chapterTop.current > scrollY.current + 8) return v;
    return 1;
  };

  // ---- the bars ----
  const setBars = (show: boolean) => setBarsState(show);
  useEffect(() => {
    Animated.timing(barsY, { toValue: bars ? 0 : -80, duration: 180, useNativeDriver: Platform.OS !== 'web' }).start();
    (nav as any).setOptions({ tabBarStyle: bars ? { backgroundColor: c.background, borderTopColor: c.border } : { display: 'none' } });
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
  const neighbour = (dir: number) => {
    const i = BOOKS.findIndex((b) => b.id === book);
    let b = i;
    let ch = chapter + dir;
    if (ch < 1) {
      if (b === 0) return null;
      b -= 1;
      ch = BOOKS[b].chapters;
    } else if (ch > BOOKS[b].chapters) {
      if (b === BOOKS.length - 1) return null;
      b += 1;
      ch = 1;
    }
    return { book: BOOKS[b].id, chapter: ch };
  };
  const goChapter = (dir: number) => {
    const to = neighbour(dir);
    setBars(false); // turning the page hides the bars (a tap in the middle brings them back)
    if (!to) {
      toast(dir > 0 ? 'This is the last chapter of the Bible.' : 'This is the first chapter of the Bible.');
      return;
    }
    slideFrom.current = dir;
    scrollY.current = 0;
    app.setPosition(to);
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
      const vb = a.verse ? boxes.current.verse.get(a.verse) : null;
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

  const endPress = (pageX: number, pageY: number, cancelled: boolean) => {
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
      Animated.timing(slideX, { toValue: 0, duration: 160, useNativeDriver: Platform.OS !== 'web' }).start();
      if (!cancelled && Math.abs(p.dx) > 75) goChapter(p.dx < 0 ? 1 : -1);
      return;
    }
    if (p.done || cancelled || p.moved || Date.now() - p.t > 600) return;
    const now = Date.now();
    const side = sideOf(p.x);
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
          else if (side) goChapter(side);
          else setBars(!barsRef.current);
        }, 300),
      };
      return;
    }
    const single = () => {
      if (selRef.current) return setSel(null);
      if (side) return goChapter(side); // a tap near a side turns the page, and only that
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
      if (w) hooks.openDictionary(w.t, { book, chapter, version: w.alt ? altVersion! : version, verse: Math.floor(w.verse), word: w.word });
      return;
    }
    if (lastTap.current) clearTimeout(lastTap.current.timer);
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
      const p: Press = { x: pageX, y: pageY, t: Date.now(), word, mark, dx: 0, moved: false, horiz: null, lastX: pageX, lastY: pageY };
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
        slideX.setValue(dx * 0.5);
      }
    },
    onResponderRelease: (e: GestureResponderEvent) => endPress(e.nativeEvent.pageX, e.nativeEvent.pageY, false),
    onResponderTerminate: () => endPress(0, 0, true),
  };

  // Phones: swiping sideways to change chapter, as a pan gesture (react-native-gesture-handler) that becomes active
  // only once the finger has gone 14 points sideways before 12 up or down — so it never fights the scrolling, and the
  // scroll view never cuts it short. (Not while text is selected or a finger is moving a selection.)
  const turnRef = useRef(goChapter);
  turnRef.current = goChapter;
  const swipe = usePanGesture({
    enabled: !WEB && scrollOk && !sel,
    activeOffsetX: [-14, 14],
    failOffsetY: [-12, 12],
    runOnJS: true,
    disableReanimated: true,
    onUpdate: (e) => slideX.setValue(e.translationX * 0.5),
    onDeactivate: (e) => {
      Animated.timing(slideX, { toValue: 0, duration: 160, useNativeDriver: true }).start();
      if (!e.canceled && Math.abs(e.translationX) > 75) turnRef.current(e.translationX < 0 ? 1 : -1);
    },
    onFinalize: (e) => {
      if (e.canceled) Animated.timing(slideX, { toValue: 0, duration: 160, useNativeDriver: true }).start();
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
    { id: 'bible-version', label: 'Bible versions', icon: 'language-outline', action: () => router.push('/versions') },
    {
      id: 'open-commentary', label: 'Commentary', icon: 'chatbox-ellipses-outline',
      // Set by the commentary part of the app.
      action: () => (hooks.openCommentary ? hooks.openCommentary(topVisibleVerse()) : toast("Commentaries aren't in this app yet.")),
    },
    { id: 'bible-notes', label: 'Notes', icon: 'document-text-outline', action: () => router.navigate('/notes') },
    { id: 'bookmarks', label: 'Bookmarks', icon: 'bookmarks-outline', action: () => router.push('/bookmarks') },
    { id: 'show-friends', label: "Friends' notes", icon: 'people-outline', toggle: { get: () => app.showFriends, set: (on) => app.setSetting('showFriends', on) } },
    { id: 'word-marks', label: 'Dictionary counts', icon: 'library-outline', toggle: { get: () => app.settings.markWords !== false, set: (on) => app.setSetting('markWords', on) } },
    { id: 'text-size', label: 'Text size', icon: 'text-outline', popover: () => <TextSize /> },
    { id: 'bible-info', label: 'Bible info', icon: 'information-circle-outline', action: () => openSheet(() => <BibleInfo id={version} second={altVersion} />, { label: 'Bible info' }) },
    { id: 'gestures-bible', label: 'Gestures', icon: 'hand-left-outline', action: () => openSheet(() => <Gestures kind="bible" />, { label: 'Gestures' }) },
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
  const flashBg = flashAnim.interpolate({ inputRange: [0, 1], outputRange: [c.flash.replace(/[\d.]+\)$/, '0)'), c.flash] });
  const idx = BOOKS.findIndex((b) => b.id === book);
  const meta = BOOKS[idx] || BOOKS[42];
  const before = BOOKS.slice(0, idx).reduce((s, b) => s + b.chapters, 0);
  const total = BOOKS.reduce((s, b) => s + b.chapters, 0);
  const pct = ((before + chapter - 1 + progress) / total) * 100;

  const hs = sel ? wordBox(sel.start) : null;
  const he = sel ? wordBox(sel.end) : null;
  void layoutTick;

  const row = (v: number, toks: ReturnType<typeof verseTokens>, f: TextStyle, children?: ReactNode) => (
    <View style={styles.row} onLayout={(e: LayoutChangeEvent) => boxes.current.row.set(v, e.nativeEvent.layout)}>
      {children}
      {toks.map((tok, w) => {
        const id = `${v}:${w}`;
        const m = marks.get(id);
        return (
          <WordAndMarks key={w} id={id} tok={tok} look={looks.get(id)} font={f} onBox={onWordBox} marks={m} onMark={(at) => showNotesAt(at)} count={counts(v, w)} />
        );
      })}
    </View>
  );

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: c.background }}>
      <View style={{ flex: 1, overflow: 'hidden' }}>
      {/* What's being read, above the text (the title bar slides over it). */}
      <Text numberOfLines={1} style={[styles.running, { color: c.muted }]}>
        {bookName(book, chinese)} {chapter} · {versionsLabel}
      </Text>

      <View ref={scrollerRef} style={{ flex: 1 }} onLayout={(e) => ((viewport.current.h = e.nativeEvent.layout.height), measureScroller())}>
        <Scroller
          key={`${version}/${altVersion}/${book}/${chapter}`}
          ref={scroll}
          scrollEnabled={scrollOk}
          scrollEventThrottle={16}
          onScroll={(e) => onScroll(e.nativeEvent.contentOffset.y)}
          onContentSizeChange={(_w, h) => (contentH.current = h)}
          contentContainerStyle={styles.page}>
          <SwipeArea gesture={swipe}>
          <Animated.View style={{ transform: [{ translateX: slideX }], opacity: fade }}>
            <View style={{ height: 54 }} />
            {error ? (
              <View style={{ gap: 12, alignItems: 'flex-start' }}>
                <Text style={{ color: c.danger, fontSize: 15, lineHeight: 21 }}>{error.text}</Text>
                <Button label="Try again" variant="outline" onPress={() => setAttempt((n) => n + 1)} />
              </View>
            ) : null}
            {!verses && !error ? <ActivityIndicator color={c.primary} style={{ marginTop: 60 }} /> : null}

            <View
              ref={chapterRef}
              onLayout={(e) => ((chapterTop.current = e.nativeEvent.layout.y), measureChapter())}
              {...responder}
              style={Platform.OS === 'web' ? ({ cursor: 'default', touchAction: 'pan-y' } as any) : undefined}>
              {(verses || []).map((_, vi) => {
                const v = vi + 1;
                const lit = flash && v >= flash.from && v <= flash.to;
                const altToks = altTokens?.[vi];
                return (
                  <Animated.View
                    key={v}
                    onLayout={(e) => boxes.current.verse.set(v, e.nativeEvent.layout)}
                    style={[{ paddingLeft: gutter }, lit ? { backgroundColor: flashBg, borderRadius: 4 } : null]}>
                    <Text style={[styles.vnum, { color: c.muted, fontSize: Math.round(fontSize * 0.62), lineHeight: lh, width: gutter - 2 }]}>{v}</Text>
                    {row(v, tokens[vi], font)}
                    {altToks?.length
                      ? row(
                          v + 0.5,
                          altToks,
                          altFont,
                          <View pointerEvents="none" style={[styles.altMark, { left: -gutter, width: gutter, height: lh }]}>
                            <Ionicons name="return-down-forward" size={Math.round(fontSize * 0.7)} color={c.muted} />
                          </View>,
                        )
                      : null}
                  </Animated.View>
                );
              })}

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

            {verses && version !== 'web' ? <Text style={[styles.credit, { color: c.muted }]}>{versionInfo(version).credit || versionInfo(version).name}</Text> : null}
            {verses ? (
              <View style={styles.footerNav}>
                <Button label="‹ Previous" variant="outline" onPress={() => goChapter(-1)} style={{ flex: 1 }} />
                <Button label="Next ›" variant="outline" onPress={() => goChapter(1)} style={{ flex: 1 }} />
              </View>
            ) : null}
          </Animated.View>
          </SwipeArea>
        </Scroller>
      </View>

      {/* Where in the Bible, below the text. */}
      <View style={[styles.progress]}>
        <Text style={{ color: c.muted, fontSize: 12 }}>{partOfWhole(chapter, meta.chapters)}</Text>
        <Text style={{ color: c.muted, fontSize: 12 }}>{`${Math.min(100, Math.max(0, pct)).toFixed(1).replace(/\.0$/, '')}%`}</Text>
      </View>

      {/* The selection bar: colours, Note, Copy, the other parts' actions (SELECTION_ACTIONS), done. */}
      {sel && ctx && !dragging ? (
        <View accessibilityLabel={t('Selection actions')} style={[styles.actions, { backgroundColor: c.card, borderTopColor: c.border }]}>
          <View style={styles.swatches} accessibilityLabel={t('Highlight color')}>
            {COLORS.map((col) => (
              <Swatch key={col} color={col} onPress={() => highlight(col)} selected={existing?.color === col} />
            ))}
          </View>
          <View style={styles.actionRow}>
            <Button label="Note" onPress={() => { const n = existing || draft('yellow'); setSel(null); openNoteEditor(app, n); }} style={{ flex: 1 }} />
            <Button label="Copy" variant="outline" onPress={copy} style={{ flex: 1 }} />
            {SELECTION_ACTIONS.filter((a) => !a.show || a.show(ctx)).map((a) => (
              <IconButton key={a.id} icon={a.icon} label={a.label} color={c.primary} onPress={() => a.onPress(ctx)} />
            ))}
            <IconButton icon="close" label="Done" onPress={() => setSel(null)} />
          </View>
        </View>
      ) : null}

        {/* The title bar: the book (choose a book), the chapter (choose a chapter), the versions; the bookmark; ⋯. */}
        <Animated.View style={[styles.bar, { backgroundColor: c.background, borderBottomColor: c.border, transform: [{ translateY: barsY }] }]} pointerEvents={bars ? 'auto' : 'none'}>
          <Pressable accessibilityLabel={t(`${bookName(book, chinese)}. Choose a book`)} onPress={() => router.push('/picker')} style={styles.titleBtn}>
            <Text style={[styles.titleText, { color: c.text }]} numberOfLines={1}>
              {bookName(book, chinese)}
            </Text>
          </Pressable>
          <Pressable accessibilityLabel={t(`Chapter ${chapter}. Choose a chapter`)} onPress={() => router.push({ pathname: '/picker', params: { chapters: '1' } })} style={styles.titleBtn}>
            <Text style={[styles.titleText, { color: c.text }]}>{chapter}</Text>
          </Pressable>
          <Pressable accessibilityLabel={t(`${versionInfo(version).name}. Choose a Bible version`)} onPress={() => router.push('/versions')} style={[styles.versionBtn, { backgroundColor: c.pill }]}>
            <Text style={[styles.versionText, { color: c.text }]} numberOfLines={1}>
              {versionsLabel}
            </Text>
          </Pressable>
          <View style={{ flex: 1 }} />
          <IconButton
            icon={marked ? 'bookmark' : 'bookmark-outline'}
            label={marked ? 'Remove bookmark' : 'Bookmark'}
            pressed={marked}
            color={marked ? c.primary : c.text}
            onPress={() => toast(app.toggleBookmark(bookmarkPlace()) ? 'Bookmarked' : 'Bookmark removed')}
          />
          <MoreButton items={menu} />
        </Animated.View>
      </View>
    </SafeAreaView>
  );
}

/** The text, with the sideways swipe on it (phones; on the web the reader's own touch handling does it). */
function SwipeArea({ gesture, children }: { gesture: ReturnType<typeof usePanGesture>; children: ReactNode }) {
  if (WEB) return <>{children}</>;
  return <GestureDetector gesture={gesture}>{children}</GestureDetector>;
}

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
  const c = useColors();
  const here = notesAt(at);
  useEffect(() => {
    if (!here.mine.length && !here.friends.length) close();
  }, [here.mine.length, here.friends.length]);
  return (
    <View style={{ gap: 12 }}>
      <Text style={{ color: c.text, fontSize: 20, fontWeight: '600' }}>{t('Notes here')}</Text>
      {here.mine.map((n) => (
        <NoteCard key={n.id} note={n} menu={noteActions(app, n, { close })} onPress={() => openNoteViewer(n)} />
      ))}
      {here.friends.map((n) => (
        <NoteCard key={n.id} note={n} friend onPress={n.versionLabel || n.alt?.label ? () => openFriendNote(app, n) : undefined} />
      ))}
    </View>
  );
}

function BibleInfo({ id, second }: { id: string; second: string | null }) {
  const app = useApp();
  const c = useColors();
  const one = (vid: string) => {
    const v = app.versionInfo(vid);
    const year = versionYear(v);
    return (
      <View key={vid} style={{ gap: 4 }}>
        <Text style={{ color: c.text, fontSize: 18, fontWeight: '600' }}>
          {v.short} · {v.name}
          {year ? (/^zh/.test(v.lang || '') ? `（${year}）` : ` (${year})`) : ''}
        </Text>
        {v.credit ? <Text style={{ color: c.muted, fontSize: 14 }}>{v.credit}</Text> : null}
        {v.mine ? <Text style={{ color: c.muted, fontSize: 14 }}>{t("A Bible you add is kept privately in your account; friends can't read it.")}</Text> : null}
      </View>
    );
  };
  return (
    <View style={{ gap: 14 }}>
      <Text style={{ color: c.text, fontSize: 20, fontWeight: '600' }}>{t('Bible info')}</Text>
      {one(id)}
      {second ? one(second) : null}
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
  const c = useColors();
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: c.text, fontSize: 20, fontWeight: '600', marginBottom: 8 }}>{t('Gestures')}</Text>
      {GESTURES[kind].map(([g, does]) => (
        <View key={g} style={[styles.infoRow, { borderBottomColor: c.border }]}>
          <Text style={{ color: c.muted, fontSize: 14, flex: 1 }}>{t(g)}</Text>
          <Text style={{ color: c.text, fontSize: 15, flex: 1.3 }}>{t(does)}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  infoRow: { flexDirection: 'row', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  running: { textAlign: 'center', fontSize: 13, paddingTop: 6, paddingBottom: 6, paddingHorizontal: 60 },
  bar: {
    position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 8, paddingTop: 6, paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth, minHeight: 60,
  },
  titleBtn: { paddingHorizontal: 6, paddingVertical: 8, flexShrink: 1 },
  titleText: { fontSize: 22, fontWeight: '500' },
  versionBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, marginLeft: 4, flexShrink: 1 },
  versionText: { fontSize: 14, fontWeight: '600' },
  page: { paddingHorizontal: 20, paddingBottom: 48, maxWidth: 720, width: '100%', alignSelf: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', position: 'relative' },
  cell: { flexDirection: 'row' },
  underline: { position: 'absolute', left: 0, right: 0, height: 3 },
  cap: { position: 'absolute', top: 0 },
  count: { position: 'absolute', fontWeight: '600' },
  vnum: { position: 'absolute', left: 0, top: 0, textAlign: 'left' },
  altMark: { position: 'absolute', top: 0, alignItems: 'center', justifyContent: 'center' },
  markCell: { justifyContent: 'center', marginHorizontal: 2 },
  mark: { alignItems: 'center', justifyContent: 'center' },
  handle: { position: 'absolute', width: 44 },
  hbar: { position: 'absolute', left: 21, width: 2.5, borderRadius: 1 },
  knob: { position: 'absolute', left: 11, width: KNOB, height: KNOB, borderRadius: KNOB / 2 },
  credit: { fontSize: 12, marginTop: 20 },
  footerNav: { flexDirection: 'row', gap: 12, marginTop: 20 },
  progress: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 4 },
  actions: { borderTopWidth: StyleSheet.hairlineWidth, padding: 12, gap: 10 },
  swatches: { flexDirection: 'row', justifyContent: 'space-around' },
  actionRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
});
