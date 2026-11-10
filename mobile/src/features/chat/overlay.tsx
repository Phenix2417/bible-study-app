// Chat's sheets, ⋯ menus and message menus, drawn as the old web app draws them (public/app.js openSheet, moreMenu,
// messageMenu; styles.css .scrim/.sheet, .more-menu, .msg-pop), opened from anywhere:
//   openSheet((close) => <…/>)                  a sheet from the bottom (slide it down, or tap outside, to close it)
//   openMoreMenu(button, items)                 a ⋯ menu under its button (above it when there's no room)
//   openMessageMenu(point, bubble, items)       the dark bar of buttons over a message, its pointer at the finger
// <ChatOverlay/> (in the root layout) draws them. (React Native's Alert has no buttons on the web, so confirmations are
// sheets too.) Short notices are the app's own (components/overlay's toast): an open sheet shows them over itself.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Animated, Easing, Keyboard, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NoticesHere, toast } from '../../components/overlay';
import { appVersion, reloadApp } from '../../components/settings';
import { getLang, setLang, t, useLang } from '../../lib/i18n';
import { useColors } from '../../theme';
import { FilledBtn, T, TextBtn, Icon, type IconName } from './ui';

export type Rect = { x: number; y: number; width: number; height: number };
type SheetLayer = { kind: 'sheet'; id: number; label: string; render: (close: () => void) => ReactNode; onClose?: () => void };
/** An item in a ⋯ menu: run it, or a toggle (ticked when on). */
export type MenuItem = { id?: string; label: string; icon: IconName; run?: () => void; toggle?: { get: () => boolean; set: (on: boolean) => void }; raw?: boolean };
type MenuLayer = { kind: 'menu'; id: number; items: MenuItem[]; anchor: Rect; onClose?: () => void };
type PopLayer = { kind: 'pop'; id: number; items: { label: string; icon: IconName; run: () => void }[]; at: { x: number; top: number; bottom: number; gap: number }; area: { top: number }; onClose?: () => void };
type Layer = SheetLayer | MenuLayer | PopLayer;

let layers: Layer[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());
const openSheets = new Map<string, () => void>(); // (a sheet is never stacked on a copy of itself)

function closeLayer(id: number) {
  const l = layers.find((x) => x.id === id);
  if (!l) return;
  layers = layers.filter((x) => x.id !== id);
  if (l.kind === 'sheet' && openSheets.get(l.label)) openSheets.delete(l.label);
  emit();
  l.onClose?.();
}
/** Close the open ⋯ menu or message menu (a tap elsewhere, a scroll, another screen). */
export function closeMenus() {
  for (const l of layers) if (l.kind !== 'sheet') closeLayer(l.id);
}

/** Open a sheet. Returns its close(). */
export function openSheet(render: (close: () => void) => ReactNode, { label = 'Dialog', onClose }: { label?: string; onClose?: () => void } = {}) {
  openSheets.get(label)?.();
  const id = ++seq;
  const close = () => closeLayer(id);
  layers = [...layers, { kind: 'sheet', id, label, render, onClose }];
  openSheets.set(label, close);
  emit();
  return close;
}

/** A ⋯ menu under (or over) the button at `anchor`. Ends, as every ⋯ menu does, with the interface language switch. */
export function openMoreMenu(anchor: Rect, items: (MenuItem | null | false | undefined)[], { onClose, lang = true }: { onClose?: () => void; lang?: boolean } = {}) {
  closeMenus();
  const zh = getLang() === 'zh';
  const all = [...(items.filter(Boolean) as MenuItem[]), ...(lang ? [{ id: 'ui-language', label: zh ? 'English interface' : '中文界面', icon: 'versions' as const, raw: true, run: () => switchLang() }, ...versionItem()] : [])];
  const id = ++seq;
  layers = [...layers, { kind: 'menu', id, items: all, anchor, onClose }];
  emit();
  return () => closeLayer(id);
}
const switchLang = () => setLang(getLang() === 'zh' ? 'en' : 'zh');
// (…and, last, the version of the app running: a tap reloads it, bringing in a newer one if there is one.)
const versionItem = (): MenuItem[] => {
  const v = appVersion();
  if (!v) return [];
  return [{ id: 'app-version', raw: true, icon: 'refresh', label: getLang() === 'zh' ? `应用版本 ${v} · 点按重新载入` : `App version ${v} · tap to reload`, run: reloadApp }];
};

/** A message's menu: a dark bar of buttons just over the point touched (under it when there's no room). */
export function openMessageMenu(at: { x: number; y: number } | null, bubble: Rect, items: { label: string; icon: IconName; run: () => void }[], { areaTop = 8, onClose }: { areaTop?: number; onClose?: () => void } = {}) {
  closeMenus();
  // (On the web, what was pressed would get the focus back when the menu closes, and be scrolled into view.)
  if (Platform.OS === 'web') (globalThis as any).document?.activeElement?.blur?.();
  const id = ++seq;
  const x = at ? at.x : bubble.x + bubble.width / 2,
    y = at ? at.y : bubble.y;
  layers = [...layers, { kind: 'pop', id, items, at: { x, top: y, bottom: at ? y : bubble.y + bubble.height, gap: at ? 16 : 10 }, area: { top: Math.max(areaTop, 8) - 4 }, onClose }];
  emit();
  return () => closeLayer(id);
}

/** Ask before doing something that can't be undone. */
export function confirmSheet({ title, message = '', action = 'Delete', danger = true }: { title: string; message?: string; action?: string; danger?: boolean }) {
  return new Promise<boolean>((resolve) => {
    let answered = false;
    const done = (yes: boolean, close: () => void) => {
      if (answered) return;
      answered = true;
      close();
      resolve(yes);
    };
    openSheet(
      (close) => (
        <>
          <SheetTitle>{t(title)}</SheetTitle>
          {message ? <ConfirmText>{t(message)}</ConfirmText> : null}
          <SheetActions>
            <TextBtn label={t('Cancel')} onPress={() => done(false, close)} />
            <FilledBtn label={t(action)} danger={danger} onPress={() => done(true, close)} />
          </SheetActions>
        </>
      ),
      { label: 'Confirm', onClose: () => !answered && ((answered = true), resolve(false)) },
    );
  });
}

/** .sheet h2 */
export function SheetTitle({ children }: { children: ReactNode }) {
  const c = useColors();
  return <T style={{ color: c.text, fontSize: 22, fontWeight: '500', marginTop: 0, marginBottom: 16 }}>{children}</T>;
}
/** .empty-inline */
export function Muted({ children, style }: { children: ReactNode; style?: any }) {
  const c = useColors();
  // (its 4 above is always inside the margin of what's before it, in a sheet)
  return <T style={[{ color: c.muted, fontSize: 14 }, style]}>{children}</T>;
}
/** p.confirm-text: under a sheet's title (6 into its 16), 18 under it. */
export function ConfirmText({ children }: { children: ReactNode }) {
  const c = useColors();
  return <T style={{ color: c.muted, fontSize: 16, lineHeight: 24, marginTop: -6, marginBottom: 18 }}>{children}</T>;
}
/** .section-label */
// (Its 18 above takes in the margin of what's before it, as margins do on the web: a title's 16, a field's 14.)
export function SectionLabel({ children, first, afterField }: { children: ReactNode; first?: boolean; afterField?: boolean }) {
  const c = useColors();
  return <T style={{ color: c.muted, fontWeight: '500', marginTop: first ? 2 : afterField ? 4 : 18, marginBottom: 12 }}>{children}</T>;
}
/** .sheet-actions: buttons at the right (a spacer: what's before it goes left). */
export function SheetActions({ children, left }: { children: ReactNode; left?: ReactNode }) {
  return (
    <View style={styles.actions}>
      {left}
      <View style={{ flex: 1 }} />
      {children}
    </View>
  );
}

/* ---------------- drawing them ---------------- */

export function ChatOverlay() {
  useLang();
  const list = useSyncExternalStore(
    (f) => (listeners.add(f), () => listeners.delete(f)),
    () => layers,
    () => layers,
  );
  return (
    <Modal visible={list.length > 0} transparent animationType="none" statusBarTranslucent onRequestClose={() => {
      if (list.length) closeLayer(list[list.length - 1].id);
    }}>
      <View style={StyleSheet.absoluteFill}>
        {list.map((l) => (l.kind === 'sheet' ? <SheetView key={l.id} layer={l} /> : l.kind === 'menu' ? <MenuView key={l.id} layer={l} /> : <PopView key={l.id} layer={l} />))}
      </View>
      {list.some((l) => l.kind === 'sheet') ? <NoticesHere /> : null}
    </Modal>
  );
}

const native = Platform.OS !== 'web';
function SheetView({ layer }: { layer: SheetLayer }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { height: H } = useWindowDimensions();
  const close = () => closeLayer(layer.id);
  // @keyframes up { from { transform: translateY(40px); opacity: .5 } } .2s ease-out; the scrim fades in (.15s).
  const y = useRef(new Animated.Value(40)).current;
  const op = useRef(new Animated.Value(0.5)).current;
  const fade = useRef(new Animated.Value(0)).current;
  const drag = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.parallel([
      Animated.timing(y, { toValue: 0, duration: 200, easing: Easing.out(Easing.ease), useNativeDriver: native }),
      Animated.timing(op, { toValue: 1, duration: 200, easing: Easing.out(Easing.ease), useNativeDriver: native }),
      Animated.timing(fade, { toValue: 1, duration: 150, easing: Easing.ease, useNativeDriver: native }),
    ]).start();
  }, []);
  // Slide down to close: from its top bar at any time, or from anywhere when it isn't scrolled down.
  const scrollY = useRef(0);
  const height = useRef(400);
  const top = useRef(0);
  const g = useRef({ onBar: false });
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponderCapture: (e) => {
        g.current.onBar = e.nativeEvent.pageY - top.current < 40;
        return false;
      },
      onMoveShouldSetPanResponderCapture: (_e, s) => s.dy >= 8 && Math.abs(s.dy) > Math.abs(s.dx) && (g.current.onBar || scrollY.current <= 0),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, s) => {
        const d = Math.max(0, s.dy);
        drag.setValue(d);
        fade.setValue(Math.max(0, 1 - d / 400));
      },
      onPanResponderRelease: (_e, s) => {
        const fast = s.vy > 0.6,
          far = s.dy > Math.min(140, height.current * 0.3);
        if (fast || far) {
          Animated.timing(drag, { toValue: height.current, duration: 180, useNativeDriver: native }).start();
          setTimeout(close, 180);
        } else {
          Animated.parallel([
            Animated.timing(drag, { toValue: 0, duration: 200, useNativeDriver: native }),
            Animated.timing(fade, { toValue: 1, duration: 200, useNativeDriver: native }),
          ]).start();
        }
      },
      onPanResponderTerminate: () => {
        drag.setValue(0);
        fade.setValue(1);
      },
    }),
  ).current;
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim, opacity: fade }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel={t('Close')} />
      </Animated.View>
      <View style={styles.sheetWrap} pointerEvents="box-none">
        <Animated.View
          {...pan.panHandlers}
          accessibilityViewIsModal
          accessibilityLabel={t(layer.label)}
          testID="sheet"
          onLayout={(e) => {
            height.current = e.nativeEvent.layout.height;
            top.current = H - e.nativeEvent.layout.height;
          }}
          style={[styles.sheet, { backgroundColor: c.card, maxHeight: H * 0.88, opacity: op, transform: [{ translateY: Animated.add(y, drag) }] }]}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            scrollEventThrottle={16}
            onScroll={(e) => (scrollY.current = e.nativeEvent.contentOffset.y)}
            contentContainerStyle={{ paddingTop: 10, paddingHorizontal: 20, paddingBottom: 24 + insets.bottom }}>
            <View style={[styles.grabber, { backgroundColor: c.muted }]} />
            {layer.render(close)}
          </ScrollView>
        </Animated.View>
      </View>
    </KeyboardAvoidingView>
  );
}

/** .more-menu: under its button, right edges lined up (above it when there's no room underneath). */
function MenuView({ layer }: { layer: MenuLayer }) {
  const c = useColors();
  const { width, height } = useWindowDimensions();
  const [h, setH] = useState(0);
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Keyboard.dismiss();
    Animated.timing(fade, { toValue: 1, duration: 120, easing: Easing.ease, useNativeDriver: native }).start();
  }, []);
  const close = () => closeLayer(layer.id);
  const r = layer.anchor;
  const below = r.y + r.height + 6 + h <= height - 8;
  const top = below ? r.y + r.height + 6 : Math.max(8, r.y - 6 - h);
  const right = Math.max(8, width - (r.x + r.width));
  const [, redraw] = useState(0);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel={t('Close')} />
      <Animated.View
        accessibilityRole="menu"
        accessibilityLabel={t('More options')}
        testID="more-menu"
        onLayout={(e) => setH(e.nativeEvent.layout.height)}
        style={[styles.menu, { top, right, maxWidth: width - 16, backgroundColor: c.surface, opacity: h ? fade : 0 }]}>
        {layer.items.map((it, i) => {
          const on = !!it.toggle?.get();
          return (
            <Pressable
              key={it.id || i}
              testID={`menu-item-${i}`}
              accessibilityRole={it.toggle ? 'checkbox' : 'menuitem'}
              accessibilityState={it.toggle ? { checked: on } : undefined}
              onPress={() => {
                if (it.toggle) {
                  const next = !it.toggle.get();
                  it.toggle.set(next);
                  redraw((n) => n + 1);
                  close();
                  toast(getLang() === 'zh' ? `${t(it.label)}：${next ? '开' : '关'}` : `${it.label} ${next ? 'on' : 'off'}`);
                } else {
                  close();
                  it.run?.();
                }
              }}
              style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: c.pill }]}>
              <Icon name={it.icon} size={22} color={c.primary} />
              <T style={{ flex: 1, color: c.text }}>{it.raw ? it.label : t(it.label)}</T>
              {it.toggle ? <View style={{ opacity: on ? 1 : 0 }}><Icon name="check" size={22} color={c.primary} /></View> : null}
            </Pressable>
          );
        })}
      </Animated.View>
    </View>
  );
}

/** .msg-pop: a dark bar of icon buttons, with a small pointer toward the message. */
function PopView({ layer }: { layer: PopLayer }) {
  const { width, height } = useWindowDimensions();
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Keyboard.dismiss();
    Animated.timing(a, { toValue: 1, duration: 120, easing: Easing.out(Easing.ease), useNativeDriver: native }).start();
  }, []);
  const close = () => closeLayer(layer.id);
  // (placePopup in the web app)
  let y = 0,
    left = 0,
    below = false,
    arrow = 0;
  if (size) {
    const { x, top, bottom, gap } = layer.at;
    y = top - gap - size.h;
    if (y < layer.area.top + 4) {
      y = bottom + gap;
      below = true;
    }
    y = Math.max(layer.area.top + 4, Math.min(y, height - 4 - size.h - 4));
    left = Math.max(8, Math.min(x - size.w / 2, width - size.w - 8));
    arrow = Math.max(16, Math.min(x - left, size.w - 16));
  }
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel={t('Close')} />
      <Animated.View
        accessibilityRole="menu"
        accessibilityLabel={t('Message')}
        testID="msg-pop"
        onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        style={[styles.pop, { top: y, left, maxWidth: Math.min(340, width - 16), opacity: size ? a : 0, transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }] }]}>
        <View style={[styles.popArrow, below ? { top: -6 } : { bottom: -6 }, { left: arrow - 6 }]} />
        {layer.items.map((it, i) => (
          <Pressable
            key={i}
            testID={`pop-item-${i}`}
            accessibilityRole="menuitem"
            onPress={() => {
              close();
              it.run();
            }}
            style={({ pressed }) => [styles.popItem, pressed && { backgroundColor: 'rgba(255,255,255,0.12)' }]}>
            <Icon name={it.icon} size={22} color="#fff" />
            <T style={{ color: '#fff', fontSize: 12 }}>{t(it.label)}</T>
          </Pressable>
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheetWrap: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: { width: '100%', maxWidth: 680, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden' },
  grabber: { width: 36, height: 5, borderRadius: 3, opacity: 0.5, alignSelf: 'center', marginTop: 2, marginBottom: 14 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  menu: { position: 'absolute', minWidth: 220, padding: 6, borderRadius: 16, boxShadow: '0 8px 28px rgba(0,0,0,0.28)' },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 10 },
  pop: { position: 'absolute', flexDirection: 'row', flexWrap: 'wrap', padding: 6, borderRadius: 10, backgroundColor: '#2b2b2d', boxShadow: '0 6px 24px rgba(0,0,0,0.3)' },
  popArrow: { position: 'absolute', width: 12, height: 12, backgroundColor: '#2b2b2d', borderRadius: 2, transform: [{ rotate: '45deg' }] },
  popItem: { width: 64, alignItems: 'center', gap: 5, paddingTop: 8, paddingBottom: 6, paddingHorizontal: 2, borderRadius: 8 },
});
