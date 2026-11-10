// What every shelf reader shows round its page, as the web app draws it (public/styles.css): the quiet line of book and
// chapter on top (.b-running) and where you are at the bottom (.b-progress); the bars that slide over them (.b-topbar,
// .b-toolbar) — shown on opening and on a tap in the middle, slid away while reading; the text size panel
// (.b-size-panel); the selection bubble (.sel-toolbar) and handles (.handle); a full page over the reader (.toc-page:
// contents); and the small sheets (Book info, Gestures, Go to chapter).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '../../components/Icon';
import { COLORS, type Color } from '../../lib/bible';
import { useColors } from '../../theme';
import { t } from './strings';
import { Field, FilledBtn, font, Sheet, SheetActions, shadow, Spacer, TextBtn, TitleBar, SERIF, pressTint } from './ui';

const native = Platform.OS !== 'web';
/** CSS's `ease` (the bars' .22s slide). */
export const EASE = Easing.bezier(0.25, 0.1, 0.25, 1);

/** Shown (1) or slid away (0), moving over .22s as the web app's bars do. */
export function useBarsAnim(shown: boolean) {
  const v = useRef(new Animated.Value(shown ? 1 : 0)).current;
  useEffect(() => { Animated.timing(v, { toValue: shown ? 1 : 0, duration: 220, easing: EASE, useNativeDriver: native }).start(); }, [shown]);
  return v;
}

/** The line along the top (what's being read) and the one along the bottom (where; how far through). */
export function RunningHead({ text }: { text: string }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="none" style={[styles.running, { backgroundColor: c.background, paddingTop: 14 + insets.top, paddingLeft: Math.max(20, insets.left), paddingRight: Math.max(20, insets.right) }]}>
      <Text style={[font(13), { color: c.muted, textAlign: 'center' }]} numberOfLines={1}>{text}</Text>
    </View>
  );
}
export function ProgressLine({ at, pct }: { at: string; pct: string }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="none" style={[styles.progress, { backgroundColor: c.background, paddingBottom: 12 + insets.bottom, paddingLeft: Math.max(20, insets.left), paddingRight: Math.max(20, insets.right) }]}>
      <Text style={[font(13), { color: c.muted, flexShrink: 1 }]} numberOfLines={1}>{at}</Text>
      <Text style={[font(13), { color: c.muted }]} numberOfLines={1}>{pct}</Text>
    </View>
  );
}
/** "37.5%": how far through, to a tenth. */
export const pctText = (p: number) => `${(Math.min(1, Math.max(0, p)) * 100).toFixed(1).replace(/\.0$/, '')}%`;

/** The top bar, sliding up out of sight (110% of its height) when the bars are hidden. */
export function TopBarSlide({ shown, children }: { shown: Animated.Value; children: ReactNode }) {
  const [h, setH] = useState(60);
  return (
    <Animated.View onLayout={(e) => setH(e.nativeEvent.layout.height)} pointerEvents="box-none"
      style={[styles.top, { transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [-h * 1.1, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}
/** The bar along the bottom (.b-toolbar): its buttons spread across, sliding down out of sight with the top bar. */
export function BottomBar({ shown, children }: { shown: Animated.Value; children: ReactNode }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const [h, setH] = useState(70);
  return (
    <Animated.View onLayout={(e) => setH(e.nativeEvent.layout.height)}
      style={[styles.toolbar, { backgroundColor: c.card, paddingBottom: 8 + insets.bottom, paddingLeft: Math.max(10, insets.left), paddingRight: Math.max(10, insets.right),
        transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [h * 1.1, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}
/** The reader's title bar (back, the book's title in the middle, its bookmark, ⋯). */
export const ReaderTitleBar = TitleBar;

/** Text size (.b-size-panel, textSizeControl): A− and A+ round the size, 2px a step, 16 to 34. */
export function SizePanel({ size, onSize }: { size: number; onSize: (n: number) => void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const btn = (label: string, small: boolean) => (
    <Pressable accessibilityRole="button" accessibilityLabel={t(small ? 'Smaller text' : 'Larger text')} onPress={() => onSize(Math.max(16, Math.min(34, size + (small ? -2 : 2))))}
      style={({ pressed }) => [styles.sizeBtn, { backgroundColor: c.card, opacity: pressed ? 0.85 : 1 }]}>
      <Text style={{ fontFamily: SERIF, fontSize: small ? 14 : 20, fontWeight: '600', color: c.text, lineHeight: small ? 14 : 20 }}>A</Text>
      <Text style={[font(15, '600', 1), { color: c.text }]}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={[styles.sizeWrap, { bottom: 76 + insets.bottom }]} pointerEvents="box-none">
      <View accessibilityRole="adjustable" accessibilityLabel={t('Text size')} style={[styles.sizePanel, { backgroundColor: c.surface }]}>
        {btn('−', true)}
        <Text accessibilityLiveRegion="polite" style={[font(15), { color: c.muted, minWidth: 33, textAlign: 'center', fontVariant: ['tabular-nums'] }]}>{size}</Text>
        {btn('+', false)}
      </View>
    </View>
  );
}

/* ----- The selection bubble (.sel-toolbar): the colours, a line, then icon buttons; a pointer at the words ----- */
export type BubbleBtn = { label: string; icon: IconName; onPress: () => void };
/** Where it goes: x (its pointer), the words' top and bottom on the screen, and the part of the screen showing the text. */
export type BubblePlace = { x: number; top: number; bottom: number; area: { top: number; bottom: number }; width: number } | null;
export function SelectionBubble({ place, onColor, current, buttons }: { place: BubblePlace; onColor?: (c: Color) => void; current?: Color | null; buttons: BubbleBtn[] }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  // (Unplaced — on a phone, without the words' positions — it waits low in the middle, as the web app's before it's placed.)
  let style: ViewStyle, below = false, arrowX = 0;
  if (place && size) {
    const { x, top, bottom, area, width } = place, gap = 36;
    let y = top - gap - size.h;
    if (y < area.top + 4) { y = bottom + gap; below = true; }
    y = Math.max(area.top + 4, Math.min(y, area.bottom - size.h - 4));
    const left = Math.max(8, Math.min(x - size.w / 2, width - size.w - 8));
    arrowX = Math.max(16, Math.min(x - left, size.w - 16));
    style = { top: y, left };
  } else style = { bottom: 96 + insets.bottom, alignSelf: 'center' };
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View accessibilityRole="toolbar" accessibilityLabel={t('Selection actions')} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        style={[styles.bubble, { backgroundColor: c.surface, opacity: size ? 1 : 0 }, style]}>
        {place ? <View style={[styles.arrow, { backgroundColor: c.surface, left: arrowX - 7 }, below ? { top: -7 } : { bottom: -7 }]} /> : null}
        <View style={styles.bubbleRow}>
          {onColor ? COLORS.map((col) => (
            <Pressable key={col} accessibilityRole="button" accessibilityLabel={t(`Highlight ${col}`)} onPress={() => onColor(col)}
              style={[styles.swatch, { backgroundColor: c.highlight[col], borderColor: current === col ? c.text : 'transparent' }]} />
          )) : null}
          {onColor ? <View style={[styles.divider, { backgroundColor: c.border }]} /> : null}
          {buttons.map((b) => <BubbleButton key={b.label} {...b} />)}
        </View>
      </View>
    </View>
  );
}
function BubbleButton({ label, icon, onPress }: BubbleBtn) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t(label)} onPress={onPress}
      style={({ pressed }) => [styles.bubbleBtn, pressed && { backgroundColor: pressTint(c) }]}>
      <Icon name={icon} size={23} color={c.primary} strokeWidth={1.75} />
    </Pressable>
  );
}

/** A selection handle (.handle): a bar the height of the word, a knob above the start or below the end. */
export const KNOB = 22;
export function Handle({ role, x, top, height, handlers }: { role: 'start' | 'end'; x: number; top: number; height: number; handlers: object }) {
  const c = useColors();
  return (
    <View {...handlers} accessibilityLabel={t(role === 'start' ? 'Selection start' : 'Selection end')}
      style={[styles.handle, { left: x - 22, top: role === 'start' ? top - KNOB + 2 : top, height: height + KNOB }]}>
      <View style={[styles.hbar, { top: role === 'start' ? KNOB - 2 : 0, height, backgroundColor: c.handle }]} />
      <View style={[styles.knob, { top: role === 'start' ? 0 : height - 2, backgroundColor: c.handle }]} />
    </View>
  );
}

/* ----- A full page over the reader (.toc-page): the title bar, then what's on it ----- */
export function ReaderPage({ title, sub, onClose, children }: { title: string; sub?: string; onClose: () => void; children: ReactNode }) {
  const c = useColors();
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: c.background, zIndex: 28 }]} accessibilityViewIsModal>
      <TitleBar onBack={onClose} backLabel="Back to the book" title={title} sub={sub} />
      {children}
    </View>
  );
}
/** A book's contents: its parts, the one being read marked (and in view); a tap goes there. */
export function ContentsList({ entries, here, onGo }: { entries: { label: string; depth?: number }[]; here: number; onGo: (i: number) => void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollViewInstance>(null);
  const rows = useRef<number[]>([]);
  const [viewH, setViewH] = useState(0);
  return (
    <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: insets.bottom }} onLayout={(e) => setViewH(e.nativeEvent.layout.height)}>
      {entries.map((x, i) => (
        <Pressable key={i} accessibilityRole="button" accessibilityState={{ selected: i === here }} onPress={() => onGo(i)}
          onLayout={(e) => { rows.current[i] = e.nativeEvent.layout.y; if (i === here && viewH) scroll.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - viewH / 2 + e.nativeEvent.layout.height / 2), animated: false }); }}
          style={({ pressed }) => [styles.tocItem, { paddingLeft: 16 + Math.min(x.depth || 0, 4) * 18, borderBottomColor: c.border, backgroundColor: i === here || pressed ? c.pill : 'transparent' }]}>
          <Text style={[font(17, '500', 1.35), { color: c.text }]}>{x.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/* ----- Small sheets ----- */
/** Label / value rows (.info-rows): the labels in a column as wide as the widest. */
export function InfoRowsTable({ rows }: { rows: [string, string][] }) {
  const c = useColors();
  const [labelW, setLabelW] = useState(0);
  const widths = useRef(new Map<string, number>()).current;
  return (
    <View style={{ marginBottom: 8, gap: 8 /* (its 4px top margin is inside the heading's 16) */ }}>
      {rows.map(([k, v]) => (
        <View key={k} style={{ flexDirection: 'row', gap: 16 }}>
          <View style={{ width: labelW || undefined }}>
            <Text onLayout={(e) => { widths.set(k, e.nativeEvent.layout.width); const w = Math.max(...widths.values()); if (widths.size >= rows.length && Math.abs(w - labelW) > 0.5) setLabelW(w); }}
              style={[font(14), { color: c.muted, alignSelf: 'flex-start' }]}>{k}</Text>
          </View>
          <Text style={[font(15), { color: c.text, flex: 1 }]}>{v}</Text>
        </View>
      ))}
    </View>
  );
}
export function GesturesSheet({ visible, onClose, rows }: { visible: boolean; onClose: () => void; rows: [string, string][] }) {
  return (
    <Sheet visible={visible} onClose={onClose} title={t('Gestures')} label="Gestures">
      <InfoRowsTable rows={rows.map(([g, d]) => [t(g), t(d)])} />
    </Sheet>
  );
}
/** Go to a chapter or page by its number (askNumber): 1–max. */
export function GoToSheet({ visible, onClose, page, max, value, onGo }: { visible: boolean; onClose: () => void; page?: boolean; max: number; value: number; onGo: (n: number) => void }) {
  const [v, setV] = useState(String(value));
  useEffect(() => { if (visible) setV(String(value)); }, [visible]);
  const go = () => { const n = parseInt(v, 10); if (n >= 1) { onClose(); onGo(Math.min(n, max)); } };
  return (
    <Sheet visible={visible} onClose={onClose} title={t(page ? 'Go to page' : 'Go to chapter')} label={page ? 'Go to page' : 'Go to chapter'}>
      <Field label={`${t(page ? 'Page' : 'Chapter')} (1–${max})`} value={v} onChangeText={setV} numeric autoFocus onSubmit={go} />
      <SheetActions><Spacer /><TextBtn label={t('Cancel')} onPress={onClose} /><FilledBtn label={t('Go')} onPress={go} /></SheetActions>
    </Sheet>
  );
}

export const barStyle = (s: StyleProp<ViewStyle>) => s;
const styles = StyleSheet.create({
  running: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 12, paddingBottom: 8 },
  progress: { position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 12, flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingTop: 8 },
  top: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 15 },
  toolbar: { position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingTop: 6, ...shadow('0 0 10px rgba(0,0,0,0.12)') },
  sizeWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 15 },
  sizePanel: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, borderRadius: 28, ...shadow('0 4px 16px rgba(0,0,0,0.3)') },
  sizeBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 1, height: 44, minWidth: 52, borderRadius: 22, paddingHorizontal: 6 },
  bubble: { position: 'absolute', zIndex: 20, borderRadius: 28, paddingTop: 10, paddingHorizontal: 12, paddingBottom: 6, ...shadow('0 6px 20px rgba(0,0,0,0.4)') },
  arrow: { position: 'absolute', width: 14, height: 14, borderRadius: 2, transform: [{ rotate: '45deg' }] },
  bubbleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 2 },
  divider: { width: 1, height: 24, marginHorizontal: 2 },
  bubbleBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  handle: { position: 'absolute', zIndex: 5, width: 44 },
  hbar: { position: 'absolute', left: 21, width: 2.5, borderRadius: 1 },
  knob: { position: 'absolute', left: 11, width: KNOB, height: KNOB, borderRadius: 11, ...shadow('0 2px 6px rgba(0,0,0,0.35)') },
  tocItem: { paddingVertical: 15, paddingRight: 12, borderBottomWidth: 1 },
});
