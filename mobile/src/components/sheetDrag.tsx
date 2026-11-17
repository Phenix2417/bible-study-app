// Dragging a pop-up panel (every sheet: components/overlay.tsx, features/chat/overlay.tsx, features/shelf/ui.tsx), as
// the owner asked ("all pop-up panels should be draggable", then "not smooth"). Smoothness comes from never changing
// the panel's size while it moves: it's laid out once at the full height of the screen and only slid up and down
// (translateY), and the finger drives that slide on the UI thread (the gesture handler's Animated event with the
// native driver) — JavaScript only decides where it settles when it's let go.
//
// Where it rests: at its own size (`C` down from full height: just its content shows), or open to the full height.
// From its own size: down closes when let go far (30%, at most 140) or fast, else it springs back; up past 50 (or a
// flick up) opens it full. From full: down 60+ (or a flick) back to its size, and on past its size + 100 closes it.
// The grab bar is outside the scrolling content (inside, Android's scroll took the drag). The content still pulls down
// from its top (PanResponder, on the JS thread). While it rests at its own size, the content gets `C` more room at the
// bottom so all of it can be scrolled into view (the panel runs on below the screen).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Platform, StyleSheet, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';

import { useColors } from '../theme';

const native = Platform.OS !== 'web';
/** The grab bar's height (12 above the bar, 5, 14 under): the content starts this far below the panel's top. */
export const BAR_H = 31;

export function useSheetDrag({ onClose, fullH, restMax }: { onClose: () => void; fullH: number; restMax: number }) {
  // (base: where it rests; drag: the finger, driven natively; pos: base + drag, never above the top)
  const base = useRef(new Animated.Value(fullH)).current;
  const drag = useRef(new Animated.Value(0)).current;
  const cVal = useRef(new Animated.Value(fullH)).current;
  const show = useRef(new Animated.Value(0)).current; // (opening: 0 → 1)
  const pos = useMemo(() => Animated.add(base, drag).interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolateLeft: 'clamp' }), [base, drag]);
  // The scrim: full while the panel is at its size or above, fading as it's pulled down 400 more.
  const scrim = useMemo(() => Animated.multiply(show, Animated.subtract(pos, cVal).interpolate({ inputRange: [0, 400], outputRange: [1, 0], extrapolate: 'clamp' })), [show, pos, cVal]);

  const natural = useRef(0); // (its own height; 0 until measured)
  const baseNow = useRef(fullH);
  const fullRef = useRef(fullH);
  fullRef.current = fullH;
  const [measured, setMeasured] = useState(false);
  const [pad, setPad] = useState(0); // (room added under the content while it rests at its own size)
  const padRef = useRef(0);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const closing = useRef(false);
  const C = () => Math.max(0, fullRef.current - natural.current);

  const to = (target: number, done?: () => void, ms = 220) => {
    baseNow.current = target;
    Animated.timing(base, { toValue: target, duration: ms, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start(({ finished }) => finished && done?.());
  };
  const setPadTo = (v: number) => { if (padRef.current !== v) { padRef.current = v; setPad(v); } };

  /** Its own height, measured from its content (`contentH`: the scroll content's height, padding included). */
  const measure = (contentH: number) => {
    const n = Math.min(restMax, BAR_H + contentH - padRef.current);
    if (n <= 0 || Math.abs(n - natural.current) < 1) return;
    const first = !natural.current;
    natural.current = n;
    cVal.setValue(C());
    if (first) {
      // (@keyframes up: from 40 lower, fading in, .2s ease-out)
      setPadTo(C());
      base.setValue(C() + 40);
      baseNow.current = C();
      setMeasured(true);
      Animated.parallel([
        Animated.timing(base, { toValue: C(), duration: 200, easing: Easing.out(Easing.ease), useNativeDriver: native }),
        Animated.timing(show, { toValue: 1, duration: 200, easing: Easing.out(Easing.ease), useNativeDriver: native }),
      ]).start();
    } else if (baseNow.current !== 0 && !closing.current) {
      setPadTo(C());
      to(C()); // (its content changed size: it rests at the new size)
    }
  };
  // (A safety net: if its content hasn't reported a size soon after opening, it opens at its largest anyway — never
  // left invisible over the screen. A later real size moves it to rest there.)
  useEffect(() => {
    const id = setTimeout(() => { if (!natural.current && !closing.current) measure(Math.max(1, restMax - BAR_H)); }, 600);
    return () => clearTimeout(id);
  }, []);
  // The screen's room changed (the keyboard): the resting place follows.
  useEffect(() => {
    if (!natural.current) return;
    cVal.setValue(C());
    if (baseNow.current !== 0 && !closing.current) { setPadTo(C()); base.setValue(C()); baseNow.current = C(); }
  }, [fullH]);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    Animated.parallel([
      Animated.timing(base, { toValue: fullRef.current, duration: 200, easing: Easing.in(Easing.ease), useNativeDriver: native }),
      Animated.timing(show, { toValue: 0, duration: 200, useNativeDriver: native }),
    ]).start();
    setTimeout(() => closeRef.current(), 190);
  };
  /** Let go after moving `dy` (down positive) at `v` points a second. */
  const release = (dy: number, v: number) => {
    const from = baseNow.current;
    const p = Math.max(0, from + dy);
    base.setValue(p); // (the finger's distance moves into where it rests, at once)
    drag.setValue(0);
    baseNow.current = p;
    const c = C();
    if (from === 0) {
      if (p > c + 100) return close();
      if (dy > 60 || v > 900) return to(c, () => setPadTo(c));
      return to(0);
    }
    if ((dy < -50 || v < -700) && c > 40) { setPadTo(0); return to(0); }
    if (dy > Math.min(140, natural.current * 0.3) || v > 600) return close();
    to(c);
  };

  // The grab bar: the gesture handler's pan, its movement straight onto the panel on the UI thread.
  const bar = usePanGesture({
    activeOffsetY: [-4, 4],
    runOnJS: true,
    disableReanimated: true,
    useAnimated: true,
    onUpdate: Animated.event([{ nativeEvent: { handlerData: { translationY: drag } } }], { useNativeDriver: native }) as any,
    onDeactivate: (e) => release(e.translationY, e.velocityY),
    onFinalize: (e) => { if (e.canceled) release(0, 0); },
  });
  // The content: pulled down from its top when it's scrolled to the top.
  const scrollY = useRef(0);
  const content = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_e, g) => g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.2 && scrollY.current <= 0,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => drag.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_e, g) => release(Math.max(0, g.dy), g.vy * 1000),
      onPanResponderTerminate: () => release(0, 0),
    }),
  ).current;

  return {
    bar,
    contentHandlers: content.panHandlers,
    onScrollY: (v: number) => (scrollY.current = v),
    measure,
    /** Extra room at the bottom of the scrolling content (while it rests at its own size). */
    pad,
    /** The panel: full height, slid down to where it is (hidden until it's been measured). */
    sheetStyle: { height: fullH, opacity: measured ? show : 0, transform: [{ translateY: pos }] },
    /** The scrim's opacity. */
    scrim,
    /** Where something pinned to the bottom of what shows (a footer `h` tall) sits, from the panel's top. */
    bottomOf: (h: number) => Animated.subtract(fullH - h, pos),
    close,
  };
}

/** The grab bar at the top of a sheet: where it's dragged from (taller than it looks, for the finger). */
export function DragBar({ gesture, testID = 'sheet-drag' }: { gesture: ReturnType<typeof usePanGesture>; testID?: string }) {
  const c = useColors();
  // (Its own gesture root: sheets are drawn in a Modal, where on Android the app's root doesn't reach.)
  return (
    <GestureHandlerRootView style={{ alignSelf: 'stretch', flexGrow: 0 }}>
      <GestureDetector gesture={gesture}>
        <View testID={testID} accessibilityLabel="Drag to resize or close" style={[styles.zone, Platform.OS === 'web' && ({ cursor: 'grab', touchAction: 'none' } as object)]}>
          <View style={[styles.grabber, { backgroundColor: c.muted }]} />
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  // (the old grabber: 36×5 with 12 above it and 14 under — BAR_H in all — now outside the scrolling)
  zone: { height: BAR_H, paddingTop: 12, alignItems: 'center', alignSelf: 'stretch' },
  grabber: { width: 36, height: 5, borderRadius: 3, opacity: 0.5 },
});
