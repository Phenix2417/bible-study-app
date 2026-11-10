// The shelf's small pieces of interface, drawn as the old web app draws them (public/styles.css): a sheet from the bottom
// (.sheet), its option rows (.option-row), text and filled buttons, a field, the ⋯ button and its menu (.more-btn,
// .more-menu), the title bar of a page you go into (.title-bar), a question to confirm, a short message (.toast), a
// book's cover (.lib-cover). Every size, colour and font is the web app's.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  Animated, Image, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View,
  type StyleProp, type TextInputInstance, type TextStyle, type ViewInstance, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SvgXml } from 'react-native-svg';

import { Icon, type IconName } from '../../components/Icon';
import { ICONS } from '../../components/icons';
import { menuEnd } from '../../components/settings';
import { getLang } from '../../lib/i18n';
import { t } from './strings';
import { useColors, type Colors } from '../../theme';
import type { ShelfBook } from './store';
import { BookNoteEditorHost } from './BookNoteEditor';

export type { IconName };

/** The web app's typefaces: its interface font (body: Roboto, system-ui…) and the books' serif. Phones use their own. */
export const UI_FONT = Platform.select({ web: 'Roboto, system-ui, -apple-system, "Segoe UI", sans-serif', default: undefined });
export const SERIF = Platform.select({ ios: 'Georgia', android: 'serif', default: '"Noto Serif", Georgia, serif' });
export const BOOK_SERIF = Platform.select({ ios: 'Georgia', android: 'serif', default: '"Noto Serif", "Noto Serif SC", Georgia, serif' });
/** Text in the interface font at a size, with the web app's line height (1.45 unless given). */
export const font = (size: number, weight: TextStyle['fontWeight'] = '400', lh = 1.45): TextStyle => ({ fontFamily: UI_FONT, fontSize: size, fontWeight: weight, lineHeight: Math.round(size * lh * 100) / 100 });
/** A CSS box-shadow (react-native-web and the new architecture both take it). */
export const shadow = (s: string): ViewStyle => ({ boxShadow: s } as ViewStyle);
/** The pill colour of the web app's color-mix(primary 14%, transparent): a button held down. */
export const pressTint = (c: Colors) => (c.scheme === 'dark' ? 'rgba(143,220,196,0.14)' : 'rgba(0,107,88,0.14)');
/** color-mix(in srgb, a p%, b): two #rrggbb colours mixed. */
export function mix(a: string, p: number, b: string) {
  const n = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  const x = n(a), y = n(b);
  return `#${x.map((v, i) => Math.round(v * p + y[i] * (1 - p)).toString(16).padStart(2, '0')).join('')}`;
}

/* ----- A sheet from the bottom (.scrim, .sheet): slid down from its top (or from anywhere, at the top), or a tap outside, closes it ----- */
export function Sheet({ visible, onClose, title, children, scroll = true, label }: { visible: boolean; onClose: () => void; title?: string; children: ReactNode; scroll?: boolean; label?: string }) {
  if (!visible) return null;
  return <SheetBody onClose={onClose} title={title} scroll={scroll} label={label}>{children}</SheetBody>;
}
function SheetBody({ onClose, title, children, scroll, label }: { onClose: () => void; title?: string; children: ReactNode; scroll: boolean; label?: string }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const native = Platform.OS !== 'web';
  // Opening: the scrim fades in (.15s), the sheet rises 40px from half see-through (.2s ease-out).
  const fade = useRef(new Animated.Value(0)).current;
  const rise = useRef(new Animated.Value(0)).current;
  const drag = useRef(new Animated.Value(0)).current;
  const height = useRef(400);
  const scrollY = useRef(0);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 150, useNativeDriver: native }).start();
    Animated.timing(rise, { toValue: 1, duration: 200, useNativeDriver: native }).start();
  }, []);
  const top = useRef(0);
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponderCapture: (e) => { top.current = e.nativeEvent.locationY; return false; },
    onMoveShouldSetPanResponderCapture: (e, g) => g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx) && (scrollY.current <= 0 || e.nativeEvent.pageY - g.dy - (winH - height.current) < 40),
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_e, g) => drag.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_e, g) => {
      const fast = g.vy > 0.6, far = g.dy > Math.min(140, height.current * 0.3);
      if (fast || far) Animated.timing(drag, { toValue: height.current, duration: 180, useNativeDriver: native }).start(() => closeRef.current());
      else Animated.timing(drag, { toValue: 0, duration: 200, useNativeDriver: native }).start();
    },
    onPanResponderTerminate: () => drag.setValue(0),
  })).current;
  const scrimOpacity = Animated.multiply(fade, drag.interpolate({ inputRange: [0, 400], outputRange: [1, 0], extrapolate: 'clamp' }));
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim, opacity: scrimOpacity }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('Close')} />
        </Animated.View>
        <View pointerEvents="box-none" style={styles.sheetWrap}>
          <Animated.View {...pan.panHandlers} accessibilityViewIsModal accessibilityLabel={t(label || title || 'Dialog')}
            onLayout={(e) => (height.current = e.nativeEvent.layout.height)}
            style={[styles.sheet, { backgroundColor: c.card, maxHeight: winH * 0.88, paddingBottom: 24 + insets.bottom,
              opacity: rise.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }),
              transform: [{ translateY: Animated.add(rise.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }), drag) }] }]}>
            <ScrollView scrollEnabled={scroll} bounces={false} keyboardShouldPersistTaps="handled" scrollEventThrottle={16}
              onScroll={(e) => (scrollY.current = e.nativeEvent.contentOffset.y)} contentContainerStyle={styles.sheetInner}>
              <View style={[styles.grabber, { backgroundColor: c.muted }]} />
              {title ? <SheetTitle>{title}</SheetTitle> : null}
              {children}
            </ScrollView>
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
/** A sheet's heading (.sheet h2). */
export function SheetTitle({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  const c = useColors();
  return <Text accessibilityRole="header" style={[font(22, '500'), { color: c.text, marginBottom: 16 } /* (its 4px top margin is inside the grabber's 14) */, style]}>{children}</Text>;
}

/* ----- A row in a sheet (.option-row; .sort-row when it's one of a choice) ----- */
export function OptionRow({ icon, label, onPress, detail, on, danger }: { icon: IconName; label: string; onPress: () => void; detail?: string | null; on?: boolean; danger?: boolean }) {
  const c = useColors();
  const color = danger ? c.danger : on ? c.primary : c.text;
  return (
    <Pressable accessibilityRole="button" accessibilityState={on != null ? { selected: on } : undefined} onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: c.surface }]}>
      <Icon name={icon} size={22} color={danger ? c.danger : c.primary} strokeWidth={1.75} />
      <Text style={[font(16, on ? '600' : '400'), { color, flex: 1 }]} numberOfLines={2}>{label}</Text>
      {detail ? <Text style={[font(14), { color: c.muted }]} numberOfLines={1}>{detail}</Text> : null}
    </Pressable>
  );
}
/** Rows together (.option-rows). */
export const OptionRows = ({ children }: { children: ReactNode }) => <View style={{ marginTop: 8, marginBottom: 4 }}>{children}</View>;

/* ----- Buttons (.text-btn, .filled-btn, .tonal-btn) and a sheet's row of them (.sheet-actions) ----- */
export function TextBtn({ label, onPress, danger, style, size = 17 }: { label: string; onPress: () => void; danger?: boolean; style?: StyleProp<ViewStyle>; size?: number }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.textBtn, pressed && { backgroundColor: pressTint(c) }, style]}>
      <Text style={[font(size, '500'), { color: danger ? c.danger : c.primary }]}>{label}</Text>
    </Pressable>
  );
}
export function FilledBtn({ label, onPress, danger, disabled, style, icon }: { label: string; onPress: () => void; danger?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; icon?: IconName }) {
  const c = useColors();
  const fg = danger ? (c.scheme === 'dark' ? '#690005' : '#ffffff') : c.onPrimary;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled}
      style={({ pressed }) => [styles.filledBtn, { backgroundColor: danger ? c.danger : c.primary, opacity: disabled ? 0.6 : 1 }, pressed && { opacity: 0.9 }, style]}>
      {icon ? <Icon name={icon} size={22} color={fg} strokeWidth={1.75} /> : null}
      <Text style={[font(16, '500'), { color: fg }]}>{label}</Text>
    </Pressable>
  );
}
export function TonalBtn({ label, onPress, style, icon }: { label: string; onPress: () => void; style?: StyleProp<ViewStyle>; icon?: IconName }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.tonalBtn, { backgroundColor: c.pill }, pressed && { opacity: 0.9 }, style]}>
      {icon ? <Icon name={icon} size={22} color={c.text} strokeWidth={1.75} /> : null}
      <Text style={[font(16, '500'), { color: c.text }]}>{label}</Text>
    </Pressable>
  );
}
export const SheetActions = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => <View style={[styles.actions, style]}>{children}</View>;
export const Spacer = () => <View style={{ flex: 1 }} />;

/** A labelled box to type in (.field). */
export function Field({ label, value, onChangeText, autoFocus, maxLength, numeric, onSubmit, placeholder, multiline, style }: {
  label?: string; value: string; onChangeText: (v: string) => void; autoFocus?: boolean; maxLength?: number; numeric?: boolean; onSubmit?: () => void; placeholder?: string; multiline?: boolean; style?: StyleProp<TextStyle>;
}) {
  const c = useColors();
  const [focus, setFocus] = useState(false);
  const ref = useRef<TextInputInstance>(null);
  // (Focused a moment after the sheet opens, as the web app's: its text selected, or the cursor at the end of a note.)
  useEffect(() => {
    if (!autoFocus) return;
    const id = setTimeout(() => { ref.current?.focus(); if (!multiline) (ref.current as any)?.setSelection?.(0, value.length); }, 50);
    return () => clearTimeout(id);
  }, []);
  return (
    // (A box of several lines sits on its line's baseline in the browser: the space under it, ~6px, is kept.)
    <View style={{ marginBottom: multiline ? 19.5 : 14 }}>
      {label ? <Text style={[font(14), { color: c.muted, marginBottom: 6 }]}>{label}</Text> : null}
      <TextInput ref={ref} value={value} onChangeText={onChangeText} selectTextOnFocus={autoFocus && !multiline} maxLength={maxLength} multiline={multiline}
        keyboardType={numeric ? 'number-pad' : 'default'} onSubmitEditing={onSubmit} placeholder={placeholder} placeholderTextColor={c.muted}
        onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
        style={[styles.input, font(17), { color: c.text, backgroundColor: c.surface, borderColor: focus ? c.primary : c.border }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as any), style]} />
    </View>
  );
}

/* ----- Round icon buttons: in a title bar or a reader's bars (48px, 26px icon), and the ⋯ (40px, 24px icon) ----- */
type Rect = { x: number; y: number; width: number; height: number };
export function BarBtn({ icon, label, onPress, color, on, filled, size = 48, iconSize = 26, style }: {
  icon: IconName; label: string; onPress: (r: Rect) => void; color?: string; on?: boolean; filled?: boolean; size?: number; iconSize?: number; style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  const ref = useRef<ViewInstance>(null);
  return (
    <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={t(label)} accessibilityState={on != null ? { expanded: on } : undefined}
      onPress={() => (ref.current ? ref.current.measureInWindow((x, y, width, height) => onPress({ x, y, width, height })) : onPress({ x: 0, y: 0, width: 0, height: 0 }))}
      style={[{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.pill : 'transparent' }, style]}>
      <FilledIcon name={icon} size={iconSize} color={color || c.text} filled={filled} />
    </Pressable>
  );
}
/** An icon, its shape filled with its colour when `filled` (a bookmark that's set). */
export function FilledIcon({ name, size, color, filled, strokeWidth = 1.75 }: { name: IconName; size: number; color: string; filled?: boolean; strokeWidth?: number }) {
  if (!filled) return <Icon name={name} size={size} color={color} strokeWidth={strokeWidth} />;
  // (Icon draws with fill="none"; a filled one is the same outline with its inside painted.)
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${color}" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return <SvgXml xml={xml} width={size} height={size} />;
}
/** Compatibility: the shelf's small icon buttons (40px). */
export function IconButton({ icon, label, onPress, color, size = 24, style }: { icon: IconName; label: string; onPress: () => void; color?: string; size?: number; style?: StyleProp<ViewStyle> }) {
  return <BarBtn icon={icon} label={label} onPress={() => onPress()} color={color} size={40} iconSize={size} style={style} />;
}

/* ----- ⋯ menus (.more-btn, .more-menu): below the button (or above it, without room), its right edge at the button's ----- */
export type MenuEntry = { id?: string; label: string; icon: IconName; action?: () => void; toggle?: { get: () => boolean; set: (on: boolean) => void; announce?: boolean }; raw?: boolean };
type OpenMenu = { items: MenuEntry[]; anchor: Rect; onClose?: () => void } | null;
let menuNow: OpenMenu = null;
const menuListeners = new Set<() => void>();
const setMenu = (m: OpenMenu) => { const was = menuNow; menuNow = m; if (was && was !== m) was.onClose?.(); menuListeners.forEach((f) => f()); };
export const closeShelfMenu = () => setMenu(null);
/** What every ⋯ menu ends with (unless lang is false): the interface language, then the app's version (a tap reloads it). */
export function withMenuEnd(items: (MenuEntry | null | false | undefined)[], lang = true): MenuEntry[] {
  const list = items.filter(Boolean) as MenuEntry[];
  if (!lang) return list;
  const [language, version] = menuEnd();
  return [...list, { id: 'ui-language', label: language.label, icon: 'versions', raw: true, action: language.action },
    { id: 'app-version', label: version.label, icon: 'refresh', raw: true, action: version.action }];
}
export function MoreBtn({ items, lang = true, style }: { items: () => (MenuEntry | null | false | undefined)[]; lang?: boolean; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  const ref = useRef<ViewInstance>(null);
  const [open, setOpen] = useState(false);
  return (
    <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={t('More options')} accessibilityState={{ expanded: open }}
      onPress={() => {
        if (open) { setMenu(null); return; }
        ref.current?.measureInWindow((x, y, width, height) => {
          setOpen(true);
          setMenu({ items: withMenuEnd(items(), lang), anchor: { x, y, width, height }, onClose: () => setOpen(false) });
        });
      }}
      style={[styles.moreBtn, { backgroundColor: open ? c.pill : 'transparent' }, style]}>
      <Icon name="more" size={24} color={c.text} strokeWidth={1.75} />
    </Pressable>
  );
}
/** A title bar's ⋯ (48px, as its other buttons). */
export const BarMoreBtn = (p: { items: () => (MenuEntry | null | false | undefined)[]; lang?: boolean }) => <MoreBtn {...p} style={{ width: 48, height: 48, borderRadius: 24 }} />;
function MenuHost() {
  const c = useColors();
  const m = useSyncExternalStore((f) => (menuListeners.add(f), () => menuListeners.delete(f)), () => menuNow, () => menuNow);
  const { width, height } = useWindowDimensions();
  const [h, setH] = useState(0);
  const fade = useRef(new Animated.Value(0)).current;
  const [, redraw] = useState(0);
  useEffect(() => { setH(0); if (m) { fade.setValue(0); Animated.timing(fade, { toValue: 1, duration: 120, useNativeDriver: Platform.OS !== 'web' }).start(); } }, [m]);
  if (!m) return null;
  const a = m.anchor;
  const below = a.y + a.height + 6 + h <= height - 8;
  const top = below ? a.y + a.height + 6 : Math.max(8, a.y - 6 - h);
  return (
    <Modal visible transparent animationType="none" onRequestClose={() => setMenu(null)} statusBarTranslucent>
      {/* (a touch anywhere outside closes it) */}
      <View style={StyleSheet.absoluteFill} onStartShouldSetResponder={() => { setMenu(null); return true; }} />
      <Animated.View accessibilityRole="menu" accessibilityLabel={t('More options')} onLayout={(e) => setH(e.nativeEvent.layout.height)}
        style={[styles.menu, { top, right: Math.max(8, width - (a.x + a.width)), maxWidth: width - 16, backgroundColor: c.surface, opacity: h ? fade : 0 }]}>
        {m.items.map((it, i) => {
          const on = it.toggle?.get();
          return (
            <Pressable key={it.id || i} accessibilityRole={it.toggle ? 'checkbox' : 'menuitem'} accessibilityState={it.toggle ? { checked: !!on } : undefined}
              onPress={() => {
                if (it.toggle) {
                  const next = !it.toggle.get();
                  it.toggle.set(next);
                  setMenu(null);
                  if (it.toggle.announce !== false) toast(getLang() === 'zh' ? `${t(it.label)}：${next ? '开' : '关'}` : `${it.label} ${next ? 'on' : 'off'}`);
                  redraw((n) => n + 1);
                  return;
                }
                setMenu(null);
                it.action?.();
              }}
              style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: c.pill }]}>
              <Icon name={it.icon} size={22} color={c.primary} strokeWidth={1.75} />
              <Text style={[font(16), { color: c.text, flex: 1 }]}>{it.raw ? it.label : t(it.label)}</Text>
              {it.toggle ? <View style={{ opacity: on ? 1 : 0 }}><Icon name="check" size={22} color={c.primary} strokeWidth={1.75} /></View> : null}
            </Pressable>
          );
        })}
      </Animated.View>
    </Modal>
  );
}

/* ----- The title bar of a page you go into (.title-bar): back, the title in the middle (a line under it), ⋯ ----- */
export function TitleBar({ onBack, backLabel = 'Back', title, sub, actions, menu, style, titleStyle }: {
  onBack: () => void; backLabel?: string; title: string; sub?: string | null; actions?: ReactNode; menu?: ReactNode; style?: StyleProp<ViewStyle>; titleStyle?: StyleProp<TextStyle>;
}) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.titleBar, { backgroundColor: c.card, paddingTop: 6 + insets.top, paddingLeft: Math.max(10, insets.left), paddingRight: Math.max(10, insets.right) }, style]}>
      <BarBtn icon="back" label={backLabel} onPress={onBack} />
      {actions ? <View style={{ width: 48 }} /> : null}
      <View style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
        <Text style={[font(16, '600'), { color: c.text, textAlign: 'center' }, titleStyle]} numberOfLines={1}>{title}</Text>
        {sub ? <Text style={[font(12), { color: c.muted, textAlign: 'center' }]} numberOfLines={1}>{sub}</Text> : null}
      </View>
      {actions}
      {menu || <View style={{ width: 48 }} />}
    </View>
  );
}

/* ----- Questions in a sheet (confirmSheet: .confirm-text; askText: a name or number typed) ----- */
type Ask =
  | { kind: 'confirm'; title: string; message: string; action: string; danger: boolean; resolve: (ok: boolean) => void }
  | { kind: 'text'; title: string; value: string; action: string; label?: string; numeric?: boolean; resolve: (v: string | null) => void };
let asking: Ask | null = null;
const askListeners = new Set<() => void>();
const setAsk = (a: Ask | null) => { asking = a; askListeners.forEach((f) => f()); };
export const confirmSheet = (o: { title: string; message: string; action?: string; danger?: boolean }) =>
  new Promise<boolean>((resolve) => setAsk({ kind: 'confirm', action: o.action || 'Delete', danger: o.danger ?? true, title: o.title, message: o.message, resolve }));
export const askText = (title: string, value: string, action: string, o: { label?: string; numeric?: boolean } = {}) =>
  new Promise<string | null>((resolve) => setAsk({ kind: 'text', title, value, action, ...o, resolve }));

function AskHost() {
  const c = useColors();
  const a = useSyncExternalStore((f) => (askListeners.add(f), () => askListeners.delete(f)), () => asking, () => asking);
  const [value, setValue] = useState('');
  useEffect(() => { if (a?.kind === 'text') setValue(a.value); }, [a]);
  if (!a) return null;
  const close = (v: any) => { setAsk(null); (a.resolve as (x: any) => void)(v); };
  const ok = () => (a.kind === 'confirm' ? close(true) : value.trim() && close(value.trim()));
  return (
    <Sheet visible onClose={() => close(a.kind === 'confirm' ? false : null)} title={t(a.title)} label={a.kind === 'confirm' ? 'Confirm' : a.title}>
      {a.kind === 'confirm' ? (a.message ? <Text style={[font(16, '400', 1.5), { color: c.muted, marginTop: -6, marginBottom: 18 }]} numberOfLines={4}>{a.message}</Text> : null) : (
        <Field value={value} onChangeText={setValue} autoFocus maxLength={60} numeric={a.numeric} onSubmit={ok} label={a.label} />
      )}
      <SheetActions>
        <Spacer />
        <TextBtn label={t('Cancel')} onPress={() => close(a.kind === 'confirm' ? false : null)} />
        <FilledBtn label={t(a.action)} danger={a.kind === 'confirm' && a.danger} onPress={ok} />
      </SheetActions>
    </Sheet>
  );
}

/* ----- Toast (.toast): a short message low on the screen, for 2.8 s ----- */
let toastText = '';
let toastTimer: ReturnType<typeof setTimeout> | null = null;
const toastListeners = new Set<() => void>();
export function toast(text: string) {
  toastText = t(text);
  toastListeners.forEach((f) => f());
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastText = ''; toastListeners.forEach((f) => f()); }, 2800);
}
export function ToastHost({ bottom = 170 }: { bottom?: number }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const text = useSyncExternalStore((f) => (toastListeners.add(f), () => toastListeners.delete(f)), () => toastText, () => toastText);
  if (!text) return null;
  return (
    <View pointerEvents="none" style={[styles.toastWrap, { bottom: bottom + insets.bottom }]}>
      <View accessibilityLiveRegion="polite" accessibilityRole="alert" style={[styles.toast, { backgroundColor: c.text }]}>
        <Text style={[font(15), { color: c.background }]}>{text}</Text>
      </View>
    </View>
  );
}

/* ----- A book's cover (.lib-cover): its picture, or one made from its title on a colour chosen from it (.lib-tile) ----- */
const TILE_COLORS = ['#3d5a80', '#7b4b94', '#2f6f62', '#9c4a3c', '#5b6b2f', '#8a5a2b', '#38577a', '#6d3f5b'];
export function Cover({ book, uri, width }: { book: Pick<ShelfBook, 'title' | 'author' | 'format' | 'local'>; uri?: string | null; width: number }) {
  const c = useColors();
  let h = 0;
  for (const ch of book.title) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return (
    <View style={[styles.cover, { width, height: Math.round((width * 3) / 2 * 10) / 10, backgroundColor: c.surface }]}>
      {uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
      ) : (
        <View style={[styles.tile, { backgroundColor: TILE_COLORS[h % TILE_COLORS.length] }]}>
          <Text style={styles.tileTitle} numberOfLines={5}>{book.title}</Text>
          {book.author ? <Text style={styles.tileAuthor}>{book.author}</Text> : null}
        </View>
      )}
      <View style={styles.fmt}><Text style={styles.fmtText}>{book.format.toUpperCase()}</Text></View>
      {book.local ? (
        <View style={styles.local} accessibilityLabel={t('On this phone only')}><Icon name="phone" size={14} color="#fff" strokeWidth={1.75} /></View>
      ) : null}
    </View>
  );
}

export const fileSize = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

const styles = StyleSheet.create({
  sheetWrap: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: { width: '100%', maxWidth: 680, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden' },
  sheetInner: { paddingTop: 10, paddingHorizontal: 20 },
  grabber: { width: 36, height: 5, borderRadius: 3, opacity: 0.5, alignSelf: 'center', marginTop: 2, marginBottom: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingHorizontal: 4, borderRadius: 10 },
  textBtn: { paddingVertical: 10, paddingHorizontal: 12, borderRadius: 20 },
  filledBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 11, paddingHorizontal: 22, borderRadius: 22 },
  tonalBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 18, borderRadius: 22 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  input: { borderWidth: 1, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14 },
  moreBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  menu: { position: 'absolute', minWidth: 220, padding: 6, borderRadius: 16, ...shadow('0 8px 28px rgba(0,0,0,0.28)') },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 10 },
  titleBar: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingBottom: 6, zIndex: 2, ...shadow('0 0 10px rgba(0,0,0,0.12)') },
  toastWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: 16 },
  toast: { borderRadius: 10, paddingHorizontal: 18, paddingVertical: 12 },
  cover: { borderRadius: 6, overflow: 'hidden', ...shadow('0 2px 8px rgba(0,0,0,0.25)') },
  tile: { flex: 1, gap: 6, paddingTop: 12, paddingBottom: 12, paddingLeft: 10, paddingRight: 36, overflow: 'hidden' },
  tileTitle: { color: '#fff', fontFamily: SERIF, fontSize: 15, fontWeight: '700', lineHeight: 18.75 },
  tileAuthor: { color: '#fff', opacity: 0.85, fontFamily: SERIF, fontSize: 12, lineHeight: 17.4 },
  fmt: { position: 'absolute', right: 4, bottom: 4, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 4, paddingHorizontal: 5, paddingVertical: 2 },
  fmtText: { color: '#fff', fontFamily: UI_FONT, fontSize: 9, fontWeight: '600', lineHeight: 10.8, letterSpacing: 0.54 },
  local: { position: 'absolute', left: 4, bottom: 4, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.6)', ...shadow('0 1px 3px rgba(0,0,0,0.35)') },
});

/** The shelf's questions, menus and messages, over every screen (put once, in the root layout). */
export function ShelfOverlays() {
  return (
    <>
      <MenuHost />
      <BookNoteEditorHost />
      <AskHost />
      <ToastHost />
    </>
  );
}
