// Dragging a pop-up panel (every sheet: components/overlay.tsx, features/chat/overlay.tsx, features/shelf/ui.tsx), as
// the owner asked ("all pop-up panels should be draggable"): its top (the grab bar, outside the scrolling content, so
// the scroll never takes the drag — it did on Android) follows the finger. Down: let go far or fast and it closes,
// else it springs back. Up: it grows; let go past a little and it opens to the full height of the screen; from there
// down shrinks it back (and on past its size, closes). The content still pulls down from its top, as before.
import { useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Platform, StyleSheet, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';

import { useColors } from '../theme';

const native = Platform.OS !== 'web';
const EXPAND_AT = 50; // (dragged up this far, or flicked up: full height)

export function useSheetDrag({ onClose, maxH, y, fade }: { onClose: () => void; maxH: number; y: Animated.Value; fade: Animated.Value }) {
  const natural = useRef(400); // (its own height, as laid out)
  const [sized, setSized] = useState(false); // (its height set by the drag, not its content)
  const sizedRef = useRef(false);
  const expanded = useRef(false);
  const h = useRef(new Animated.Value(400)).current;
  const start = useRef(400);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const setSize = (on: boolean) => { sizedRef.current = on; setSized(on); };
  const canGrow = () => maxH > natural.current + 40;

  const begin = () => { start.current = sizedRef.current ? (expanded.current ? maxH : natural.current) : natural.current; };
  const move = (dy: number) => {
    const base = start.current;
    if (!expanded.current && dy >= 0) { // down from its own size: slides away
      if (sizedRef.current) h.setValue(natural.current);
      y.setValue(dy);
      fade.setValue(Math.max(0, 1 - dy / 400));
      return;
    }
    if (!canGrow() && !expanded.current) return;
    if (!sizedRef.current) { h.setValue(natural.current); setSize(true); }
    const grown = Math.min(maxH, base - dy);
    if (grown >= natural.current) { h.setValue(grown); y.setValue(0); fade.setValue(1); }
    else { h.setValue(natural.current); const past = natural.current - grown; y.setValue(past); fade.setValue(Math.max(0, 1 - past / 400)); }
  };
  const settle = (to: { h?: number; y?: number }, done?: () => void) => {
    const anims = [];
    if (to.h != null) anims.push(Animated.timing(h, { toValue: to.h, duration: 220, easing: Easing.out(Easing.ease), useNativeDriver: false }));
    if (to.y != null) anims.push(Animated.timing(y, { toValue: to.y, duration: 200, easing: Easing.ease, useNativeDriver: native }), Animated.timing(fade, { toValue: to.y ? 0 : 1, duration: 200, useNativeDriver: native }));
    Animated.parallel(anims).start(() => done?.());
  };
  const close = () => {
    settle({ y: Math.max(natural.current, 300) });
    setTimeout(() => closeRef.current(), 180);
  };
  /** Let go: dy down is positive; v in points a second. */
  const release = (dy: number, v: number) => {
    if (expanded.current) {
      if (dy > maxH - natural.current + 100) return close();
      if (dy > 60 || v > 900) {
        expanded.current = false;
        return settle({ h: natural.current, y: 0 }, () => setSize(false));
      }
      return settle({ h: maxH, y: 0 });
    }
    if (dy < 0 && canGrow()) {
      if (-dy > EXPAND_AT || v < -700) { expanded.current = true; return settle({ h: maxH, y: 0 }); }
      return settle({ h: natural.current }, () => setSize(false));
    }
    if (dy > Math.min(140, natural.current * 0.3) || v > 600) return close();
    settle({ y: 0 });
  };

  // The grab bar: the gesture handler's pan (it wins over everything under it, on every platform).
  const bar = usePanGesture({
    activeOffsetY: [-4, 4],
    runOnJS: true,
    disableReanimated: true,
    onActivate: begin,
    onUpdate: (e) => move(e.translationY),
    onDeactivate: (e) => release(e.translationY, e.velocityY),
    onFinalize: (e) => { if (e.canceled) release(0, 0); },
  });
  // The content: pulled down from its top (scrolled to the top), or anywhere when it was dragged by its bar first.
  const scrollY = useRef(0);
  const content = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_e, g) => g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.2 && scrollY.current <= 0,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: begin,
      onPanResponderMove: (_e, g) => move(Math.max(0, g.dy)),
      onPanResponderRelease: (_e, g) => release(Math.max(0, g.dy), g.vy * 1000),
      onPanResponderTerminate: () => release(0, 0),
    }),
  ).current;

  return {
    bar,
    contentHandlers: content.panHandlers,
    onScrollY: (v: number) => (scrollY.current = v),
    onLayout: (height: number) => { if (!sizedRef.current) natural.current = height; },
    /** The sheet's height while it's being sized by the drag (else its content decides). */
    heightStyle: sized ? { height: h, maxHeight: maxH } : null,
    expanded: () => expanded.current,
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
  // (the old grabber: 36×5 with 12 above it and 14 under, as before — now outside the scrolling)
  zone: { paddingTop: 12, paddingBottom: 14, alignItems: 'center', alignSelf: 'stretch' },
  grabber: { width: 36, height: 5, borderRadius: 3, opacity: 0.5 },
});
