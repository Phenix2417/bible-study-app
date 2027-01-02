// The dictionary as the web app shows it: inside the selection bubble, over the text (public/app.js toggleDictionary,
// placeBubble/placePopup; styles.css .sel-toolbar, .dict). Two ways to use it:
// - <DictBox words=… /> is the bubble's dictionary panel (.dict): a reader with its own selection bubble puts it under
//   the bubble's row of buttons, as the web app does.
// - openDictionary({ words, anchor, row }) draws the whole bubble — the row given (the reader's colours and buttons), then
//   the panel — just above the words at `anchor` (below them if there's no room), its pointer at them, kept on screen.
//   <DictionaryOverlay/> (in the root layout) draws it; a tap outside closes it.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '../../components/Icon';
import { useBack } from '../../lib/back';
import { t, useLang } from '../../lib/i18n';
import { useColors } from '../../theme';
import { BUTTON_WEB, font, shadow } from './look';
import { WordPanel, type WordPanelProps } from './WordPanel';

/** Where the selected words are on the screen (window coordinates): the middle of them, their top and their bottom. */
export type Anchor = { x: number; top: number; bottom: number };
/** The part of the screen showing the text (between the reader's bars). */
export type Area = { top: number; bottom: number };

export type BubbleParams = {
  words: string[];
  book?: string | null;
  anchor?: Anchor | null;
  area?: Area | null;
  /** The bubble's own row of buttons (colours, Note, Copy…), above the dictionary, as the reader's selection bubble has. */
  row?: ReactNode;
  onClose?: () => void;
  onOpenRef?: WordPanelProps['onOpenRef'];
};

// ---------------- the one open bubble ----------------
let open: (BubbleParams & { id: number }) | null = null;
let seq = 0;
const listeners = new Set<() => void>();
const sub = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
const get = () => open;
export function showDictionaryBubble(p: BubbleParams) {
  open = { ...p, id: ++seq };
  listeners.forEach((f) => f());
}
export function closeDictionary() {
  if (!open) return;
  const was = open;
  open = null;
  listeners.forEach((f) => f());
  was.onClose?.();
}
export const dictionaryOpen = () => !!open;

/** Draws the bubble openDictionary() opens (put once in the root layout, over the screens). */
export function DictionaryOverlay() {
  const b = useSyncExternalStore(sub, get, get);
  useBack(!!b, closeDictionary);
  if (!b) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* (A tap anywhere else closes it, as a tap on the text clears the web app's selection.) */}
      <Pressable style={StyleSheet.absoluteFill} onPressIn={closeDictionary} accessibilityLabel={t('Close')} />
      <Bubble key={b.id} {...b} />
    </View>
  );
}

// ---------------- the bubble ----------------
const GAP = 36; // (placeBubble: clear of the selection handles' knobs)
export function Bubble({ words, book, anchor, area, row, onOpenRef }: BubbleParams) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { width: vw, height: vh } = useWindowDimensions();
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  // placePopup: above the words, else below them; kept inside the text's area and the screen.
  const ar = area || { top: insets.top, bottom: vh - insets.bottom };
  const at = anchor || { x: vw / 2, top: ar.top + (ar.bottom - ar.top) * 0.3, bottom: ar.top + (ar.bottom - ar.top) * 0.3 };
  let top = 0, left = 0, arrowX = 0, below = false;
  if (size) {
    top = at.top - GAP - size.h;
    if (top < ar.top + 4) {
      top = at.bottom + GAP;
      below = true;
    }
    top = Math.max(ar.top + 4, Math.min(top, ar.bottom - size.h - 4));
    left = Math.max(8, Math.min(at.x - size.w / 2, vw - size.w - 8));
    arrowX = Math.max(16, Math.min(at.x - left, size.w - 16));
  }
  return (
    <View
      accessibilityRole="toolbar"
      testID="dict-bubble"
      accessibilityLabel={t('Selection actions')}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        if (!size || Math.abs(size.w - w) > 0.5 || Math.abs(size.h - h) > 0.5) setSize({ w, h });
      }}
      style={[styles.bar, { backgroundColor: c.surface, maxWidth: vw - 16, top, left, opacity: size ? 1 : 0 }, shadow(6, 20, 0.4)]}>
      <View style={[styles.arrow, { backgroundColor: c.surface, left: arrowX - 7 }, below ? { top: -7 } : { bottom: -7 }]} />
      {row ? <View style={styles.row}>{row}</View> : null}
      <DictBox words={words} book={book} onOpenRef={onOpenRef} />
    </View>
  );
}

// ---------------- the panel (.dict) ----------------
/**
 * The bubble's dictionary panel: min(340px, screen − 40px) wide, as tall as its entry up to 42% of the screen, then it
 * scrolls; ↑ takes it back to the top once scrolled; the sources' credits wait below the end until it's pulled on past it.
 */
export function DictBox({ words, book, onOpenRef, underRow = true }: WordPanelProps & { underRow?: boolean }) {
  const c = useColors();
  useLang();
  const { width: vw, height: vh } = useWindowDimensions();
  const scroll = useRef<ScrollViewInstance>(null);
  const content = useRef<any>(null);
  const [contentH, setContentH] = useState(0);
  const [atTop, setAtTop] = useState(true);
  const [credit, setCredit] = useState(false);
  const geo = useRef({ y: 0, h: 0, content: 0, touchY: null as number | null, dragFromEnd: null as number | null });
  const cssMax = vh * 0.42;
  // (fitDictionary: sized to its content without the credits, which wait just below — as the web app measures it: its
  // scroll height (content and padding, 8 + 2) less the credits' room, whose margins (6 + 2) count even while hidden.)
  const maxHeight = contentH ? Math.min(cssMax, Math.max(60, contentH + 10 - 8)) : cssMax;
  const atEnd = () => geo.current.y + geo.current.h >= geo.current.content - 2;
  const showCredit = () => {
    if (credit || !atEnd()) return;
    setCredit(true);
    requestAnimationFrame(() => setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 30));
  };
  const creditRef = useRef(showCredit);
  creditRef.current = showCredit;
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = (scroll.current as unknown as { getScrollableNode?: () => HTMLElement })?.getScrollableNode?.();
    if (!node?.addEventListener) return;
    const wheel = (e: WheelEvent) => e.deltaY > 0 && creditRef.current();
    node.addEventListener('wheel', wheel, { passive: true });
    return () => node.removeEventListener('wheel', wheel);
  }, []);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
    Object.assign(geo.current, { y: contentOffset.y, h: layoutMeasurement.height, content: contentSize.height });
    setAtTop(contentOffset.y < 40);
    if (contentOffset.y - Math.max(0, contentSize.height - layoutMeasurement.height) > 24) creditRef.current();
  };
  const multi = words.filter((w) => String(w).trim()).length > 1;
  return (
    <View>
      <ScrollView
        ref={scroll}
        testID="dict"
        style={[styles.dict, { width: Math.min(340, vw - 40), maxHeight }, underRow ? { borderTopColor: c.border, borderTopWidth: 1, marginTop: 4 } : null]}
        contentContainerStyle={styles.dictPad}
        scrollEventThrottle={32}
        onScroll={onScroll}
        onLayout={(e) => (geo.current.h = e.nativeEvent.layout.height)}
        onContentSizeChange={(_w, h) => (geo.current.content = h)}
        onScrollBeginDrag={(e) => (geo.current.dragFromEnd = atEnd() ? e.nativeEvent.contentOffset.y : null)}
        onScrollEndDrag={(e) => {
          const from = geo.current.dragFromEnd;
          geo.current.dragFromEnd = null;
          if (from != null && e.nativeEvent.contentOffset.y >= from - 1) showCredit();
        }}
        onTouchStart={(e) => (geo.current.touchY = atEnd() ? e.nativeEvent.pageY : null)}
        onTouchMove={(e) => {
          const y0 = geo.current.touchY;
          if (y0 != null && y0 - e.nativeEvent.pageY > 24) {
            geo.current.touchY = null;
            showCredit();
          }
        }}
        keyboardShouldPersistTaps="handled">
        <View ref={content} collapsable={false} onLayout={(e) => setContentH(e.nativeEvent.layout.height)}>
          <WordPanel
            words={words}
            book={book}
            onOpenRef={onOpenRef}
            // (An entry opened: its top 6px below the panel's outer top, the line included — as the web app's scrollBy.)
            reveal={(node) =>
              node?.measureLayout?.(content.current, (_x: number, y: number) => scroll.current?.scrollTo({ y: Math.max(0, y + 8 + (underRow ? 1 : 0) - 6), animated: true }), () => {})
            }
            toTop={() => scroll.current?.scrollTo({ y: 0, animated: false })}
            onWordChange={() => setCredit(false)}
          />
        </View>
        {credit ? <Text style={[styles.credit, { color: c.muted }]}>{t(multi ? CREDIT_MULTI : CREDIT_ONE)}</Text> : null}
      </ScrollView>
      {!atTop ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Back to top')}
          onPress={() => scroll.current?.scrollTo({ y: 0, animated: true })}
          style={[styles.toTop, { backgroundColor: c.primary }, shadow(4, 14, 0.3), BUTTON_WEB]}>
          <Icon name="arrowUp" size={24} color={c.onPrimary} strokeWidth={1.75} />
        </Pressable>
      ) : null}
    </View>
  );
}

const CREDIT_ONE = 'Chinese: ECDICT, Wiktionary (CC BY-SA) · English: ECDICT, Free Dictionary (Wiktionary), WordNet · Phonetics & audio: Youdao, Free Dictionary API · 主题查经 / Topical Bible (Nave’s, Torrey’s): 信望爱 · Easton (1897), ISBE (1915): public domain, via CrossWire · 维基百科 / Wikipedia (CC BY-SA) · Greek & Hebrew: Strong’s (1890, 1894), Open Scriptures (CC BY-SA) · Recordings: Wikimedia Commons · Theology & doctrine: this app';
const CREDIT_MULTI = `Translation: Youdao · ${CREDIT_ONE}`;

const styles = StyleSheet.create({
  // .sel-toolbar: padding 10px 12px 6px, radius 28, column, gap 4
  bar: { position: 'absolute', borderRadius: 28, paddingTop: 10, paddingHorizontal: 12, paddingBottom: 6, alignItems: 'center', gap: 4 },
  arrow: { position: 'absolute', width: 14, height: 14, borderRadius: 2, transform: [{ rotate: '45deg' }] },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  // .dict: padding 8px 6px 2px
  dict: { flexGrow: 0 },
  dictPad: { paddingTop: 8, paddingHorizontal: 6, paddingBottom: 2 },
  credit: { ...font(11), marginTop: 6, marginBottom: 2, textAlign: 'right' },
  toTop: { position: 'absolute', right: 2, bottom: 8, width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', zIndex: 2 },
});
