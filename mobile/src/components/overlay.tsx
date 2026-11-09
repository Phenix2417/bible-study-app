// What shows over any screen, as the web app's shared UI (public/app.js "shared UI"): notices sliding down from the
// top, the loading circle, sheets (closed with a slide down), yes/no questions in the app's own sheet, ⋯ menus with
// switches and controls, and info bubbles on a long press. One host (<OverlayHost/>, in the root layout) draws them;
// call the functions from anywhere.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getLang, t } from '../lib/i18n';
import { useColors } from '../theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];
export type Rect = { x: number; y: number; width: number; height: number };

// ---------------- a tiny store ----------------
type Layer =
  | { kind: 'sheet'; id: number; label: string; render: (close: () => void) => ReactNode; onClose?: () => void; closing?: boolean }
  | { kind: 'menu'; id: number; items: MenuItem[]; anchor: Rect; closing?: boolean };
type Notice = { id: number; title: string; body?: string; icon?: IconName; onTap?: () => void };
type Tip = { id: number; text: string; anchor: Rect };

let seq = 0;
let layers: Layer[] = [];
let notices: Notice[] = [];
let tip: Tip | null = null;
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
const snapshot: { layers: Layer[]; notices: Notice[]; tip: Tip | null; waiting: number; hosts: number[] } = { layers, notices, tip, waiting, hosts };
let snap = snapshot;
const getSnap = () => snap;
const update = () => {
  snap = { layers, notices, tip, waiting, hosts };
  emit();
};

// ---------------- notices ----------------
/** A short notice sliding down from the top (as the web app's toast): it goes after a few seconds, or swiped up. */
export function toast(message: string) {
  notifyTop({ title: message });
}
/** A notice with a title (and a line under it); a tap does `onTap`. Several stack (at most three). */
export function notifyTop({ title, body, icon, onTap }: { title: string; body?: string; icon?: IconName; onTap?: () => void }) {
  const n: Notice = { id: ++seq, title: t(title), body: body ? t(body) : undefined, icon, onTap };
  notices = [n, ...notices].slice(0, 3);
  update();
  setTimeout(() => dismissNotice(n.id), 3500);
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
function closeLayer(id: number) {
  const l = layers.find((x) => x.id === id);
  if (!l || l.closing) return;
  layers = layers.map((x) => (x.id === id ? { ...x, closing: true } : x));
  update();
  setTimeout(() => removeLayer(id), 200); // (after it has slid away)
}
function removeLayer(id: number) {
  const l = layers.find((x) => x.id === id);
  if (!l) return;
  layers = layers.filter((x) => x.id !== id);
  if (l.kind === 'sheet') {
    if (openSheets.get(l.label) && !layers.some((x) => x.kind === 'sheet' && x.label === l.label)) openSheets.delete(l.label);
    l.onClose?.();
  }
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
    <View style={{ gap: 12 }}>
      <Text style={[styles.h2, { color: c.text }]}>{t(title)}</Text>
      {message ? <Text style={{ color: c.muted, fontSize: 15, lineHeight: 21 }}>{message}</Text> : null}
      <View style={styles.actions}>
        <View style={{ flex: 1 }} />
        <Pressable onPress={() => onAnswer(false)} style={styles.textBtn} accessibilityRole="button">
          <Text style={[styles.textBtnLabel, { color: c.primary }]}>{t('Cancel')}</Text>
        </Pressable>
        <Pressable
          onPress={() => onAnswer(true)}
          style={[styles.filledBtn, { backgroundColor: danger ? c.danger : c.primary }]}
          accessibilityRole="button">
          <Text style={{ color: danger ? (c.scheme === 'dark' ? '#690005' : '#fff') : c.onPrimary, fontWeight: '600', fontSize: 15 }}>{t(action)}</Text>
        </Pressable>
      </View>
    </View>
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
export function openMenu(items: (MenuItem | null | false | undefined)[], anchor: Rect) {
  const id = ++seq;
  layers = [...layers.filter((l) => l.kind !== 'menu'), { kind: 'menu', id, items: items.filter(Boolean) as MenuItem[], anchor }];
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
      {modal ? <NoticesHere /> : !s.hosts.length ? <Notices list={s.notices} top={insets.top} /> : null}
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

function Spinner() {
  const c = useColors();
  // (Only after a moment, so a quick load shows nothing.)
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setShown(true), 300);
    return () => clearTimeout(id);
  }, []);
  if (!shown) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
      <View accessibilityRole="progressbar" accessibilityLabel={t('Loading…')} style={[styles.spinner, { backgroundColor: c.card }]}>
        <ActivityIndicator color={c.primary} size="large" />
      </View>
    </View>
  );
}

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
    Animated.parallel([
      Animated.spring(y, { toValue: 0, useNativeDriver: Platform.OS !== 'web', speed: 18, bounciness: 4 }),
      Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: Platform.OS !== 'web' }),
    ]).start();
  }, []);
  // Swiped up: gone.
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => g.dy < -6,
      onPanResponderMove: (_e, g) => y.setValue(Math.min(0, g.dy)),
      onPanResponderRelease: (_e, g) => {
        if (g.dy < -30) dismissNotice(n.id);
        else Animated.spring(y, { toValue: 0, useNativeDriver: Platform.OS !== 'web' }).start();
      },
    }),
  ).current;
  return (
    <Animated.View {...pan.panHandlers} style={{ transform: [{ translateY: y }], opacity }}>
      <Pressable
        accessibilityRole="alert"
        onPress={() => {
          dismissNotice(n.id);
          n.onTap?.();
        }}
        style={[styles.notice, { backgroundColor: c.scheme === 'dark' ? '#2f3836' : '#ffffff', borderColor: c.border }]}>
        <Ionicons name={n.icon || 'checkmark-circle-outline'} size={20} color={c.primary} />
        <View style={{ flexShrink: 1 }}>
          <Text style={{ color: c.text, fontSize: 15, fontWeight: '500' }}>{n.title}</Text>
          {n.body ? <Text style={{ color: c.muted, fontSize: 13 }}>{n.body}</Text> : null}
        </View>
      </Pressable>
    </Animated.View>
  );
}

function TipBubble({ tip: tp }: { tip: Tip }) {
  const c = useColors();
  const { width } = useWindowDimensions();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const above = tp.anchor.y - size.h - 8 > 8;
  const left = Math.max(8, Math.min(tp.anchor.x + tp.anchor.width / 2 - size.w / 2, width - size.w - 8));
  const top = above ? tp.anchor.y - size.h - 8 : tp.anchor.y + tp.anchor.height + 8;
  return (
    <Pressable onPress={hideTip} style={[styles.tip, { left, top, backgroundColor: c.text, opacity: size.w ? 1 : 0 }]} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      <Text style={{ color: c.background, fontSize: 13 }}>{tp.text}</Text>
    </Pressable>
  );
}

function SheetLayer({ layer }: { layer: Extract<Layer, { kind: 'sheet' }> }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const H = Dimensions.get('window').height;
  const y = useRef(new Animated.Value(H)).current;
  const fade = useRef(new Animated.Value(0)).current;
  const scrollY = useRef(0);
  const height = useRef(400);
  const native = Platform.OS !== 'web';
  const close = () => closeLayer(layer.id);
  useEffect(() => {
    Animated.parallel([
      Animated.timing(y, { toValue: 0, duration: 220, useNativeDriver: native }),
      Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: native }),
    ]).start();
  }, []);
  useEffect(() => {
    if (!layer.closing) return;
    Animated.parallel([
      Animated.timing(y, { toValue: height.current + 40, duration: 180, useNativeDriver: native }),
      Animated.timing(fade, { toValue: 0, duration: 180, useNativeDriver: native }),
    ]).start();
  }, [layer.closing]);
  // Slide down to close: from its top bar at any time, or from anywhere once it's scrolled to the top.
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
        if (fast || far) close();
        else {
          Animated.parallel([
            Animated.timing(y, { toValue: 0, duration: 160, useNativeDriver: native }),
            Animated.timing(fade, { toValue: 1, duration: 160, useNativeDriver: native }),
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
    <View style={StyleSheet.absoluteFill} pointerEvents={layer.closing ? 'none' : 'auto'}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim, opacity: fade }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel={t('Close')} />
      </Animated.View>
      <Animated.View
        {...pan.panHandlers}
        accessibilityViewIsModal
        accessibilityLabel={t(layer.label)}
        onLayout={(e) => (height.current = e.nativeEvent.layout.height)}
        style={[styles.sheet, { backgroundColor: c.background, paddingBottom: Math.max(16, insets.bottom + 8), transform: [{ translateY: y }] }]}>
        <View style={styles.grabberRow}>
          <View style={[styles.grabber, { backgroundColor: c.border }]} />
        </View>
        <ScrollView
          contentContainerStyle={{ gap: 12, paddingBottom: 8 }}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          onScroll={(e) => (scrollY.current = e.nativeEvent.contentOffset.y)}>
          {layer.render(close)}
        </ScrollView>
      </Animated.View>
    </View>
  );
}

function MenuLayer({ layer }: { layer: Extract<Layer, { kind: 'menu' }> }) {
  const c = useColors();
  const { width, height } = useWindowDimensions();
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [openPop, setOpenPop] = useState<string | null>(null);
  const [, redraw] = useState(0);
  const close = () => closeLayer(layer.id);
  const a = layer.anchor;
  const h = size?.h || 0;
  const below = a.y + a.height + 6 + h <= height - 8;
  const top = below ? a.y + a.height + 6 : Math.max(8, a.y - 6 - h);
  const right = Math.max(8, width - (a.x + a.width));
  const left = size ? Math.max(8, width - right - size.w) : undefined;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={layer.closing ? 'none' : 'auto'}>
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel={t('Close')} />
      <View
        accessibilityRole="menu"
        accessibilityLabel={t('More options')}
        onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        style={[styles.menu, { top, left, backgroundColor: c.card, borderColor: c.border, opacity: size && !layer.closing ? 1 : 0, maxHeight: height - 16 }]}>
        <ScrollView bounces={false}>
          {layer.items.map((it, i) => {
            const key = it.id || `${i}`;
            const on = it.toggle?.get();
            return (
              <View key={key}>
                <Pressable
                  accessibilityRole={it.toggle ? 'checkbox' : 'menuitem'}
                  accessibilityState={it.toggle ? { checked: !!on } : undefined}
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
                  style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: c.surface }]}>
                  {it.icon ? <Ionicons name={it.icon} size={20} color={it.danger ? c.danger : c.text} /> : <View style={{ width: 20 }} />}
                  <Text style={[styles.menuLabel, { color: it.danger ? c.danger : c.text }]}>{it.raw ? it.label : t(it.label)}</Text>
                  {it.toggle ? <Ionicons name="checkmark" size={20} color={on ? c.primary : 'transparent'} /> : null}
                  {it.popover ? <Ionicons name={openPop === key ? 'chevron-up' : 'chevron-down'} size={18} color={c.muted} /> : null}
                </Pressable>
                {it.popover && openPop === key ? <View style={styles.menuControl}>{it.popover()}</View> : null}
              </View>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  h2: { fontSize: 20, fontWeight: '600' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  textBtn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20 },
  textBtnLabel: { fontSize: 16, fontWeight: '600' },
  filledBtn: { paddingHorizontal: 20, paddingVertical: 11, borderRadius: 22 },
  spinner: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', elevation: 4, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
  notices: { position: 'absolute', left: 12, right: 12, gap: 8, alignItems: 'center' },
  notice: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 520, elevation: 6, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 3 },
  },
  tip: { position: 'absolute', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, maxWidth: 260 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '85%', paddingHorizontal: 18, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxWidth: 720, alignSelf: 'center', width: '100%' },
  grabberRow: { height: 22, alignItems: 'center', justifyContent: 'center' },
  grabber: { width: 36, height: 4, borderRadius: 2 },
  menu: { position: 'absolute', minWidth: 220, maxWidth: 320, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, paddingVertical: 6, elevation: 8, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12 },
  menuLabel: { flex: 1, fontSize: 16 },
  menuControl: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 10 },
});
