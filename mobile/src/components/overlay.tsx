// What shows over any screen, as the web app's shared UI (public/app.js "shared UI", public/styles.css): the toast
// (a dark pill near the bottom), notices sliding down from the top (.top-note), the loading circle (.page-loading),
// sheets (.scrim/.sheet: rising in, closed by a tap outside or a slide down), yes/no questions in the app's own sheet,
// ⋯ menus (.more-menu) with switches and controls, and info bubbles on a long press (.tip). One host (<OverlayHost/>,
// in the root layout) draws them; call the functions from anywhere.
import { KeyboardSafe } from '../lib/keyboard';
import { router } from 'expo-router';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type ScrollViewInstance,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getLang, t } from '../lib/i18n';
import { useColors } from '../theme';
import { AnyIcon, Icon, type AnyIconName } from './Icon';

/** An icon's name: the web app's (src/components/icons.ts) or, from older code, an Ionicons name (drawn as the web app's). */
export type IconName = AnyIconName;
export type Rect = { x: number; y: number; width: number; height: number };
const native = Platform.OS !== 'web';

// ---------------- a tiny store ----------------
type Layer =
  | { kind: 'sheet'; id: number; label: string; render: (close: () => void) => ReactNode; onClose?: () => void; closing?: boolean }
  | { kind: 'menu'; id: number; items: MenuItem[]; anchor: Rect; closing?: boolean; onClose?: () => void };
type Notice = { id: number; title: string; body?: string; icon?: IconName; onTap?: () => void };
type Tip = { id: number; text: string; anchor: Rect };
type Toast = { id: number; text: string };

let seq = 0;
let layers: Layer[] = [];
let notices: Notice[] = [];
let tip: Tip | null = null;
let toastNow: Toast | null = null;
let waiting = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
// Other screens' own Modals (a chat sheet, a picture full screen) that notices show inside, so they aren't hidden under
// them on phones: the last one opened shows them (see <NoticesHere/>).
let hosts: number[] = [];
type Snap = { layers: Layer[]; notices: Notice[]; tip: Tip | null; toast: Toast | null; waiting: number; hosts: number[] };
let snap: Snap = { layers, notices, tip, toast: toastNow, waiting, hosts };
const getSnap = () => snap;
const update = () => {
  snap = { layers, notices, tip, toast: toastNow, waiting, hosts };
  emit();
};

// ---------------- toast ----------------
let toastTimer: ReturnType<typeof setTimeout> | null = null;
/** A short message in a dark pill near the bottom of the screen (the web app's .toast): one at a time, for 2.8 seconds. */
export function toast(message: string) {
  toastNow = { id: ++seq, text: t(message) };
  update();
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastNow = null;
    update();
  }, 2800);
}

// ---------------- notices ----------------
/** A notice with a title (and a line under it) sliding down from the top; a tap does `onTap`. Several stack (at most three). */
export function notifyTop({ title, body, icon, onTap }: { title: string; body?: string; icon?: IconName; onTap?: () => void }) {
  const n: Notice = { id: ++seq, title: t(title), body: body ? t(body) : undefined, icon, onTap };
  notices = [n, ...notices].slice(0, 3);
  update();
  setTimeout(() => dismissNotice(n.id), 5000);
}
function dismissNotice(id: number) {
  if (!notices.some((n) => n.id === id)) return;
  notices = notices.filter((n) => n.id !== id);
  update();
}

// ---------------- loading circle ----------------
/** The loading circle in the middle of the screen, for anything slow; only one shows. Returns stop(). */
export function loading() {
  waiting++;
  update();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    waiting--;
    update();
  };
}

// ---------------- info bubble ----------------
/** A small bubble with `text` by the element at `anchor` (a long press on an icon button: what it does). */
export function showTip(text: string, anchor: Rect) {
  const id = ++seq;
  tip = { id, text: text.charAt(0).toUpperCase() + text.slice(1), anchor };
  update();
  setTimeout(() => {
    if (tip?.id === id) {
      tip = null;
      update();
    }
  }, 3000);
}
export function hideTip() {
  if (!tip) return;
  tip = null;
  update();
}

// ---------------- sheets ----------------
const openSheets = new Map<string, () => void>(); // a sheet is never stacked on a copy of itself
/** Open a sheet; render(close) gives its content. Returns close(). Slide it down (or tap outside) to close it. */
export function openSheet(render: (close: () => void) => ReactNode, { label = 'Dialog', onClose }: { label?: string; onClose?: () => void } = {}) {
  openSheets.get(label)?.();
  const id = ++seq;
  const close = () => closeLayer(id);
  layers = [...layers, { kind: 'sheet', id, label, render, onClose }];
  openSheets.set(label, close);
  update();
  return close;
}
// (As the web app: a sheet or menu goes at once; only a slide down animates it away, see SheetLayer.)
function closeLayer(id: number) {
  removeLayer(id);
}
function removeLayer(id: number) {
  const l = layers.find((x) => x.id === id);
  if (!l) return;
  layers = layers.filter((x) => x.id !== id);
  if (l.kind === 'sheet') {
    if (openSheets.get(l.label) && !layers.some((x) => x.kind === 'sheet' && x.label === l.label)) openSheets.delete(l.label);
    l.onClose?.();
  } else l.onClose?.();
  update();
}
/** Close everything open on top (sheets and menus), e.g. before going to another screen. */
export function closeAll() {
  for (const l of layers) closeLayer(l.id);
}
export const anyOpen = () => layers.some((l) => !l.closing);

/** A yes/no question in the app's own sheet (never the system's grey dialog). Resolves true if confirmed. */
export function confirmSheet({ title, message = '', action = 'Delete', danger = true }: { title: string; message?: string; action?: string; danger?: boolean }) {
  return new Promise<boolean>((resolve) => {
    let answered = false;
    const done = (yes: boolean, close: () => void) => {
      if (answered) return;
      answered = true;
      close();
      resolve(yes);
    };
    openSheet((close) => <Confirm title={title} message={message} action={action} danger={danger} onAnswer={(yes) => done(yes, close)} />, {
      label: 'Confirm',
      onClose: () => {
        if (!answered) {
          answered = true;
          resolve(false); // closed any other way: no
        }
      },
    });
  });
}
function Confirm({ title, message, action, danger, onAnswer }: { title: string; message: string; action: string; danger: boolean; onAnswer: (yes: boolean) => void }) {
  const c = useColors();
  return (
    <View>
      <SheetTitle>{t(title)}</SheetTitle>
      {/* .confirm-text { margin: -6px 0 18px; muted; 16px/1.5; at most four lines } */}
      {message ? (
        <Text numberOfLines={4} style={{ color: c.muted, fontSize: 16, lineHeight: 24, marginTop: -6, marginBottom: 18 }}>
          {message}
        </Text>
      ) : null}
      <SheetActions>
        <View style={{ flex: 1 }} />
        <TextButton label="Cancel" onPress={() => onAnswer(false)} />
        <FilledButton label={action} danger={danger} onPress={() => onAnswer(true)} />
      </SheetActions>
    </View>
  );
}

// ---------------- the pieces sheets are made of (public/styles.css) ----------------
/** A sheet's heading (.sheet h2: 22px, 500, margin 4px 0 16px). */
export function SheetTitle({ children, style }: { children: ReactNode; style?: TextStyle }) {
  const c = useColors();
  return <Text style={[styles.h2, { color: c.text }, style]}>{children}</Text>;
}
/** A row of buttons at the bottom of a sheet, at the right (.sheet-actions; put <View style={{flex: 1}}/> for the spacer). */
export function SheetActions({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.actions, style]}>{children}</View>;
}
/** .text-btn: the app's colour, no background (a soft one while pressed); 17px, 500. `danger`: in the error colour. */
export function TextButton({ label, onPress, danger, disabled, small, style, raw }: { label: string; onPress: () => void; danger?: boolean; disabled?: boolean; small?: boolean; style?: ViewStyle; raw?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.textBtn, small && styles.textBtnSmall, pressed && { backgroundColor: c.scheme === 'dark' ? 'rgba(143,220,196,0.14)' : 'rgba(0,107,88,0.14)' }, disabled && { opacity: 0.5 }, style]}>
      <Text style={[styles.textBtnLabel, small && { fontSize: 15 }, { color: danger ? c.danger : c.primary }]}>{raw ? label : t(label)}</Text>
    </Pressable>
  );
}
/** .filled-btn: the app's colour filled, 22 round, 11px 22px (danger: the error colour, .danger-btn). */
export function FilledButton({ label, onPress, danger, disabled, style, textStyle, raw, children }: { label: string; onPress: () => void; danger?: boolean; disabled?: boolean; style?: ViewStyle; textStyle?: TextStyle; raw?: boolean; children?: ReactNode }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.filledBtn, { backgroundColor: danger ? c.danger : c.primary }, (pressed || disabled) && { opacity: disabled ? 0.5 : 0.9 }, style]}>
      {children}
      <Text style={[styles.btnLabel, { color: danger ? c.onError : c.onPrimary }, textStyle]}>{raw ? label : t(label)}</Text>
    </Pressable>
  );
}
/** .tonal-btn: the pill colour, the text's colour; 22 round, 10px 18px. */
export function TonalButton({ label, onPress, disabled, style, textStyle, raw, children }: { label: string; onPress: () => void; disabled?: boolean; style?: ViewStyle; textStyle?: TextStyle; raw?: boolean; children?: ReactNode }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.tonalBtn, { backgroundColor: c.pill }, (pressed || disabled) && { opacity: disabled ? 0.5 : 0.9 }, style]}>
      {children}
      <Text style={[styles.btnLabel, { color: c.text }, textStyle]}>{raw ? label : t(label)}</Text>
    </Pressable>
  );
}

// ---------------- menus ----------------
/**
 * An item in a ⋯ menu: `action` (run it), `toggle` { get, set } (ticked when on), or `popover` (a control shown in
 * the menu, which stays open while it's used).
 */
export type MenuItem = {
  id?: string;
  label: string;
  icon?: IconName;
  action?: () => void;
  toggle?: { get: () => boolean; set: (on: boolean) => void; announce?: boolean };
  popover?: () => ReactNode;
  danger?: boolean;
  /** The label is in its own language (the interface-language switch): not translated. */
  raw?: boolean;
};
/** Open a ⋯ menu below the button at `anchor` (above it when there's no room), its right edge at the button's. */
export function openMenu(items: (MenuItem | null | false | undefined)[], anchor: Rect, { onClose }: { onClose?: () => void } = {}) {
  const id = ++seq;
  for (const l of layers) if (l.kind === 'menu') removeLayer(l.id);
  layers = [...layers, { kind: 'menu', id, items: items.filter(Boolean) as MenuItem[], anchor, onClose }];
  update();
  return () => closeLayer(id);
}

// ---------------- notices inside another Modal ----------------
/**
 * Put this last inside a screen's own <Modal>: while it's the top one open, notices (toast, notifyTop) show inside it,
 * over it, instead of under it (on iOS and Android a Modal covers everything drawn outside it).
 */
export function NoticesHere() {
  const s = useSyncExternalStore(subscribe, getSnap, getSnap);
  const insets = useSafeAreaInsets();
  const [id] = useState(() => ++seq);
  useEffect(() => {
    hosts = [...hosts, id];
    update();
    return () => {
      hosts = hosts.filter((x) => x !== id);
      update();
    };
  }, [id]);
  if (s.hosts[s.hosts.length - 1] !== id) return null;
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <Notices list={s.notices} top={insets.top} />
      {s.toast ? <ToastPill key={s.toast.id} text={s.toast.text} bottom={insets.bottom} /> : null}
    </View>
  );
}

// ---------------- the host ----------------
export function OverlayHost() {
  const s = useSyncExternalStore(subscribe, getSnap, getSnap);
  const insets = useSafeAreaInsets();
  const modal = s.layers.length > 0;
  const above = (
    <>
      {modal ? (
        <NoticesHere />
      ) : !s.hosts.length ? (
        <>
          <Notices list={s.notices} top={insets.top} />
          {s.toast ? <ToastPill key={s.toast.id} text={s.toast.text} bottom={insets.bottom} /> : null}
        </>
      ) : null}
      {s.tip ? <TipBubble tip={s.tip} /> : null}
      {s.waiting > 0 ? <Spinner /> : null}
    </>
  );
  // (Everything on top lives in one Modal, so sheets, menus and questions stack the same way on every platform.)
  return (
    <>
      <Modal
        visible={modal}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={() => {
          const top = [...layers].reverse().find((l) => !l.closing);
          if (top) closeLayer(top.id);
        }}>
        <View style={StyleSheet.absoluteFill}>
          {s.layers.map((l) => (l.kind === 'sheet' ? <SheetLayer key={l.id} layer={l} /> : <MenuLayer key={l.id} layer={l} />))}
          {modal ? above : null}
        </View>
      </Modal>
      {!modal ? (
        <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
          {above}
        </View>
      ) : null}
    </>
  );
}

/** Fades in (opacity 0 → 1) over `ms`, as the web app's `animation: fade`. */
function useFadeIn(ms: number, from = 0) {
  const v = useRef(new Animated.Value(from)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.ease, useNativeDriver: native }).start();
  }, []);
  return v;
}

// .page-loading .spinner: a 44px ring, 4px, the app's colour (its top darker), turning; fading in after a moment.
function Spinner() {
  const c = useColors();
  const [shown, setShown] = useState(false);
  const turn = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const id = setTimeout(() => {
      setShown(true);
      Animated.timing(fade, { toValue: 1, duration: 200, useNativeDriver: native }).start();
    }, 350);
    const loop = Animated.loop(Animated.timing(turn, { toValue: 1, duration: 800, easing: Easing.linear, useNativeDriver: native }));
    loop.start();
    return () => {
      clearTimeout(id);
      loop.stop();
    };
  }, []);
  if (!shown) return null;
  const ring = c.scheme === 'dark' ? 'rgba(143,220,196,0.22)' : 'rgba(0,107,88,0.22)';
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', opacity: fade }]}>
      <Animated.View
        accessibilityRole="progressbar"
        accessibilityLabel={t('Loading…')}
        style={[styles.spinner, { borderColor: ring, borderTopColor: c.primary, transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]}
      />
    </Animated.View>
  );
}

// .toast { bottom: calc(170px + safe area); background: on-bg; colour: bg; 12px 18px; radius 10; 15px; fade .2s }
function ToastPill({ text, bottom }: { text: string; bottom: number }) {
  const c = useColors();
  const opacity = useFadeIn(200);
  return (
    <View pointerEvents="none" style={[styles.toastRow, { bottom: 170 + bottom }]}>
      <Animated.View accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.toast, { backgroundColor: c.text, opacity }]}>
        <Text style={[styles.toastText, { color: c.background }]}>{text}</Text>
      </Animated.View>
    </View>
  );
}

// .top-notes / .top-note: from the top, 8px under the safe area; the newest first.
function Notices({ list, top }: { list: Notice[]; top: number }) {
  if (!list.length) return null;
  return (
    <View pointerEvents="box-none" style={[styles.notices, { top: top + 8 }]}>
      {list.map((n) => (
        <NoticeRow key={n.id} n={n} />
      ))}
    </View>
  );
}
function NoticeRow({ n }: { n: Notice }) {
  const c = useColors();
  const y = useRef(new Animated.Value(-80)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    // (@keyframes note-in: from above, .25s ease-out)
    Animated.parallel([
      Animated.timing(y, { toValue: 0, duration: 250, easing: Easing.out(Easing.ease), useNativeDriver: native }),
      Animated.timing(opacity, { toValue: 1, duration: 250, easing: Easing.out(Easing.ease), useNativeDriver: native }),
    ]).start();
  }, []);
  // Swiped up: gone.
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => g.dy < -6,
      onPanResponderMove: (_e, g) => y.setValue(Math.min(0, g.dy)),
      onPanResponderRelease: (_e, g) => {
        if (g.dy < -30) dismissNotice(n.id);
        else Animated.timing(y, { toValue: 0, duration: 200, useNativeDriver: native }).start();
      },
    }),
  ).current;
  return (
    <Animated.View {...pan.panHandlers} style={{ transform: [{ translateY: y }], opacity, width: '100%', maxWidth: 560 }}>
      <Pressable
        accessibilityRole="alert"
        onPress={() => {
          dismissNotice(n.id);
          n.onTap?.();
        }}
        style={[styles.notice, { backgroundColor: c.card }]}>
        <View style={[styles.noticeIcon, { backgroundColor: c.primary }]}>
          <AnyIcon name={n.icon || 'check'} size={20} color={c.onPrimary} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: c.text, fontSize: 15, fontWeight: '600' }}>
            {n.title}
          </Text>
          {n.body ? <Text style={{ color: c.muted, fontSize: 13 }}>{n.body}</Text> : null}
        </View>
      </Pressable>
    </Animated.View>
  );
}

// .tip: on-bg, 8px 12px, radius 10, 14px/1.4; above the item (below when there's no room), its pointer at the item.
function TipBubble({ tip: tp }: { tip: Tip }) {
  const c = useColors();
  const { width } = useWindowDimensions();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const opacity = useFadeIn(150);
  const x = tp.anchor.x + tp.anchor.width / 2;
  const above = tp.anchor.y - 8 - size.h >= 8;
  const left = Math.max(8, Math.min(x - size.w / 2, width - size.w - 8));
  const top = above ? tp.anchor.y - 8 - size.h : tp.anchor.y + tp.anchor.height + 8;
  const arrowX = Math.max(16, Math.min(x - left, size.w - 16));
  return (
    <Animated.View
      pointerEvents="box-none"
      style={[styles.tip, { left, top, backgroundColor: c.text, opacity: size.w ? opacity : 0 }]}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      <View style={[styles.tipArrow, { backgroundColor: c.text, left: arrowX - 5 }, above ? { bottom: -5 } : { top: -5 }]} />
      <Pressable onPress={hideTip}>
        <Text style={{ color: c.background, fontSize: 14, lineHeight: 19.6 }}>{tp.text}</Text>
      </Pressable>
    </Animated.View>
  );
}

function SheetLayer({ layer }: { layer: Extract<Layer, { kind: 'sheet' }> }) {
  const close = () => closeLayer(layer.id);
  return (
    <SheetFrame label={layer.label} onClose={close}>
      <View style={{ gap: 12 }}>{layer.render(close)}</View>
    </SheetFrame>
  );
}

/**
 * A sheet's look and feel (.scrim + .sheet): the dimmed screen behind (a tap there closes it), the sheet rising in from
 * the bottom (surface-2, 28 round at the top, the grab bar, 20px at the sides, at most 88% of the screen, scrolling),
 * closed by a slide down — from its top bar at any time, or from anywhere once it's scrolled to the top. `footer`
 * stays at its bottom (.sticky-actions). Used by openSheet, and by screens shown as a sheet (<RouteSheet/>).
 */
export function SheetFrame({ label, onClose, children, footer, scrollRef, contentStyle }: { label: string; onClose: () => void; children: ReactNode; footer?: ReactNode; scrollRef?: RefObject<ScrollViewInstance | null>; contentStyle?: ViewStyle }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { height: H } = useWindowDimensions();
  // (@keyframes up: from 40px lower, half see-through, .2s ease-out; the scrim fades in over .15s.)
  const y = useRef(new Animated.Value(40)).current;
  const rise = useRef(new Animated.Value(0.5)).current;
  const fade = useRef(new Animated.Value(0)).current;
  const scrollY = useRef(0);
  const height = useRef(400);
  const [footerH, setFooterH] = useState(0);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const close = () => closeRef.current();
  useEffect(() => {
    Animated.parallel([
      Animated.timing(y, { toValue: 0, duration: 200, easing: Easing.out(Easing.ease), useNativeDriver: native }),
      Animated.timing(rise, { toValue: 1, duration: 200, easing: Easing.out(Easing.ease), useNativeDriver: native }),
      Animated.timing(fade, { toValue: 1, duration: 150, easing: Easing.ease, useNativeDriver: native }),
    ]).start();
  }, []);
  const startedOnBar = useRef(false);
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponderCapture: (e) => {
        startedOnBar.current = e.nativeEvent.pageY - (Dimensions.get('window').height - height.current) < 40;
        return false;
      },
      onMoveShouldSetPanResponderCapture: (_e, g) => g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.2 && (scrollY.current <= 0 || startedOnBar.current),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => {
        const d = Math.max(0, g.dy);
        y.setValue(d);
        fade.setValue(Math.max(0, 1 - d / 400));
      },
      onPanResponderRelease: (_e, g) => {
        const fast = g.vy > 0.6;
        const far = g.dy > Math.min(140, height.current * 0.3);
        if (fast || far) {
          Animated.timing(y, { toValue: height.current, duration: 200, easing: Easing.ease, useNativeDriver: native }).start();
          setTimeout(() => closeRef.current(), 180);
        } else {
          Animated.parallel([
            Animated.timing(y, { toValue: 0, duration: 200, easing: Easing.ease, useNativeDriver: native }),
            Animated.timing(fade, { toValue: 1, duration: 200, useNativeDriver: native }),
          ]).start();
        }
      },
      onPanResponderTerminate: () => {
        y.setValue(0);
        fade.setValue(1);
      },
    }),
  ).current;
  return (
    <KeyboardSafe style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim, opacity: fade }]}>
        <Outside onPress={close} />
      </Animated.View>
      <Animated.View
        {...pan.panHandlers}
        accessibilityViewIsModal
        accessibilityLabel={t(label)}
        onLayout={(e) => (height.current = e.nativeEvent.layout.height)}
        style={[styles.sheet, { backgroundColor: c.card, maxHeight: H * 0.88, opacity: rise, transform: [{ translateY: y }] }]}>
        <ScrollView
          ref={scrollRef as any}
          style={{ flexShrink: 1 }}
          contentContainerStyle={[{ paddingTop: 10, paddingHorizontal: 20, paddingBottom: (footer ? footerH : 0) + 24 + insets.bottom }, contentStyle]}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          onScroll={(e) => (scrollY.current = e.nativeEvent.contentOffset.y)}>
          {/* .sheet::before: the grab bar */}
          <View style={[styles.grabber, { backgroundColor: c.muted }]} />
          {children}
        </ScrollView>
        {/* (.sticky-actions: at the bottom of the sheet, over the content that runs on under it) */}
        {footer ? (
          <View onLayout={(e) => setFooterH(e.nativeEvent.layout.height)} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: c.card, paddingTop: 10, paddingHorizontal: 20, paddingBottom: 8 + insets.bottom }}>
            {footer}
          </View>
        ) : null}
      </Animated.View>
    </KeyboardSafe>
  );
}

/**
 * A screen shown as a sheet over the one it was opened from (its route presented as a transparent modal, with no
 * header): the old app's sheets that are screens here (choosing a book, the versions, a note being written). Closing it
 * goes back.
 */
export function RouteSheet({ label, children, footer, scrollRef, onClose }: { label: string; children: ReactNode; footer?: ReactNode; scrollRef?: RefObject<ScrollViewInstance | null>; onClose?: () => void }) {
  return (
    <SheetFrame label={label} footer={footer} scrollRef={scrollRef} onClose={onClose || (() => (router.canGoBack() ? router.back() : router.navigate('/')))}>
      {children}
    </SheetFrame>
  );
}

function MenuLayer({ layer }: { layer: Extract<Layer, { kind: 'menu' }> }) {
  const c = useColors();
  const { width, height } = useWindowDimensions();
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [openPop, setOpenPop] = useState<string | null>(null);
  const [, redraw] = useState(0);
  const opacity = useFadeIn(120);
  const close = () => closeLayer(layer.id);
  const a = layer.anchor;
  const h = size?.h || 0;
  const below = a.y + a.height + 6 + h <= height - 8;
  const top = below ? a.y + a.height + 6 : Math.max(8, a.y - 6 - h);
  const right = Math.max(8, width - (a.x + a.width));
  return (
    <View style={StyleSheet.absoluteFill}>
      <Outside onPress={close} />
      <Animated.View
        accessibilityRole="menu"
        accessibilityLabel={t('More options')}
        onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        style={[styles.menu, { top, right, maxWidth: width - 16, backgroundColor: c.surface, opacity: size ? opacity : 0, maxHeight: height - 16 }]}>
        <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
          {layer.items.map((it, i) => {
            const key = it.id || `${i}`;
            const on = it.toggle?.get();
            return (
              <View key={key}>
                <Pressable
                  accessibilityRole={it.toggle ? 'checkbox' : 'menuitem'}
                  accessibilityState={it.toggle ? { checked: !!on } : it.popover ? { expanded: openPop === key } : undefined}
                  onPress={() => {
                    if (it.toggle) {
                      const next = !it.toggle.get();
                      it.toggle.set(next);
                      close();
                      if (it.toggle.announce !== false) toast(getLang() === 'zh' ? `${t(it.label)}：${next ? '开' : '关'}` : `${it.label} ${next ? 'on' : 'off'}`);
                    } else if (it.popover) {
                      setOpenPop(openPop === key ? null : key);
                    } else {
                      close();
                      it.action?.();
                    }
                    redraw((n) => n + 1);
                  }}
                  style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: c.pill }]}>
                  {it.icon ? <AnyIcon name={it.icon} size={22} color={c.primary} /> : <View style={{ width: 22 }} />}
                  <Text style={[styles.menuLabel, { color: c.text }]}>{it.raw ? it.label : t(it.label)}</Text>
                  {it.toggle ? (
                    <View style={{ opacity: on ? 1 : 0 }}>
                      <Icon name="check" size={22} color={c.primary} />
                    </View>
                  ) : null}
                </Pressable>
                {it.popover && openPop === key ? <View style={styles.menuControl}>{it.popover()}</View> : null}
              </View>
            );
          })}
        </ScrollView>
      </Animated.View>
    </View>
  );
}

/**
 * The dimmed screen around a sheet or menu: a tap there closes it. (Not a focusable button, as the web app's scrim
 * isn't: so opening a sheet doesn't put the focus ring on the whole screen.)
 */
function Outside({ onPress }: { onPress: () => void }) {
  return (
    <View
      style={StyleSheet.absoluteFill}
      accessibilityLabel={t('Close')}
      onStartShouldSetResponder={() => true}
      onResponderRelease={onPress}
    />
  );
}

const shadow = (y: number, r: number, o: number, elevation: number): ViewStyle => ({ shadowColor: '#000', shadowOffset: { width: 0, height: y }, shadowRadius: r / 2, shadowOpacity: o, elevation });

const styles = StyleSheet.create({
  // (.sheet h2 { margin: 4px 0 16px }: its top margin falls inside the grab bar's 14px, as CSS margins collapse)
  h2: { fontSize: 22, fontWeight: '500', marginBottom: 16, lineHeight: 31.9 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  textBtn: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 20 },
  textBtnSmall: { paddingHorizontal: 10, paddingVertical: 8 },
  textBtnLabel: { fontSize: 17, fontWeight: '500', lineHeight: 24.65 },
  filledBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 22, paddingVertical: 11, borderRadius: 22 },
  tonalBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 22, paddingVertical: 11, borderRadius: 22 },
  btnLabel: { fontSize: 16, fontWeight: '500', lineHeight: 23.2 },
  spinner: { width: 44, height: 44, borderRadius: 22, borderWidth: 4 },
  toastRow: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  toast: { paddingHorizontal: 18, paddingVertical: 12, borderRadius: 10 },
  toastText: { fontSize: 15, lineHeight: 21.75 },
  notices: { position: 'absolute', left: 8, right: 8, gap: 6, alignItems: 'center' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, ...shadow(6, 24, 0.22, 8) },
  noticeIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tip: { position: 'absolute', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, maxWidth: 280, ...shadow(4, 14, 0.3, 6) },
  tipArrow: { position: 'absolute', width: 10, height: 10, transform: [{ rotate: '45deg' }] },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 28, borderTopRightRadius: 28, maxWidth: 680, alignSelf: 'center', width: '100%', overflow: 'hidden' },
  grabber: { width: 36, height: 5, borderRadius: 3, opacity: 0.5, alignSelf: 'center', marginTop: 2, marginBottom: 14 },
  menu: { position: 'absolute', minWidth: 220, padding: 6, borderRadius: 16, ...shadow(8, 28, 0.28, 10) },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 10 },
  menuLabel: { flex: 1, fontSize: 16, lineHeight: 23.2 },
  menuControl: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingTop: 6, paddingHorizontal: 8, paddingBottom: 10 },
});
