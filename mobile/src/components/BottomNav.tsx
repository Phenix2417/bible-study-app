// The tab bar, drawn as the old web app's .bottom-nav (public/styles.css): three tabs (Bible, Shelf, Chat) across the
// bottom on the surface colour; each an icon over its name, the current one's icon on a pill. A screen hides it by
// setting its tabBarStyle to { display: 'none' }. A screen whose text runs under it (the Bible reader, as the web
// app's) sets tabBarStyle { position: 'absolute' }: the bar then lies over the screen, and `barsHidden: true` slides it
// down out of sight (.bottom-nav { transition: transform .22s ease }; body.bars-hidden → translateY(100%)).
import { useKeyboard } from '../lib/keyboard';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useColors } from '../theme';
import { Icon, type IconName } from './Icon';

type Props = {
  state: { index: number; routes: { key: string; name: string }[] };
  descriptors: Record<string, { options: any }>;
  // (This version of the tab navigator gives the bar `emitter` and `navigateToTab`; older ones, `navigation`.)
  emitter?: { emit: (e: any) => any };
  navigateToTab?: (key: string) => void;
  navigation?: { emit: (e: any) => any; navigate: (name: string) => void };
};

export const NAV_ICONS: Record<string, IconName> = { index: 'read', plan: 'calendarCheck', shelf: 'books', moments: 'aperture', chat: 'message' };

export function BottomNav({ state, descriptors, emitter, navigateToTab, navigation }: Props) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const kb = useKeyboard();
  const current = state.routes[state.index];
  const opts = descriptors[current.key]?.options || {};
  const style = StyleSheet.flatten(opts.tabBarStyle) || {};
  const hidden = style.display === 'none';
  const over = style.position === 'absolute';
  const away = over && !!opts.barsHidden;
  const [h, setH] = useState(84);
  const y = useRef(new Animated.Value(away ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(y, { toValue: away ? 1 : 0, duration: 220, easing: Easing.ease, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [away]);
  // (While the keyboard is up the bar steps aside, as in WeChat, so the box being typed in sits right above it.)
  if (hidden || kb.shown) return null;
  return (
    <Animated.View
      accessibilityRole="tablist"
      onLayout={(e) => setH(e.nativeEvent.layout.height)}
      pointerEvents={away ? 'none' : 'auto'}
      style={[
        styles.nav,
        { backgroundColor: c.card, borderTopColor: c.border, paddingBottom: 5 + insets.bottom },
        over && styles.over,
        over && { transform: [{ translateY: y.interpolate({ inputRange: [0, 1], outputRange: [0, h] }) }] },
      ]}>
      {state.routes.map((r, i) => {
        const icon = NAV_ICONS[r.name];
        if (!icon) return null; // (screens reached from menus: Notes, Account, Friends)
        const { options } = descriptors[r.key];
        const on = i === state.index;
        const badge = options.tabBarBadge;
        const press = () => {
          const e = (emitter || navigation)?.emit({ type: 'tabPress', target: r.key, canPreventDefault: true });
          if (on || e?.defaultPrevented) return;
          if (navigateToTab) navigateToTab(r.key);
          else navigation?.navigate(r.name);
        };
        return (
          <Pressable key={r.key} onPress={press} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={options.title} style={styles.item}>
            {/* (The selected tab is coloured — icon and label in the primary colour — not on a bubble, as the owner asked.) */}
            <View style={styles.icon}>
              <Icon name={icon} color={on ? c.primary : c.muted} strokeWidth={on ? 2.2 : undefined} />
              {badge === '•' ? (
                <View testID="tab-dot" style={[styles.dot, { backgroundColor: c.danger }]} />
              ) : badge ? (
                <View style={[styles.badge, { backgroundColor: c.danger }]}>
                  <Text style={styles.badgeText}>{String(badge)}</Text>
                </View>
              ) : null}
            </View>
            <Text style={[styles.label, { color: on ? c.primary : c.muted }, on && { fontWeight: '600' }]}>{options.title}</Text>
          </Pressable>
        );
      })}
    </Animated.View>
  );
}

// The height the owner asked for (v386), measured from their phone's screenshot of a tab bar they like: 60 points
// above the system's gesture strip (84 with it on their Pixel) — the icons centred 22 below the top, small labels under
// them, a hairline on top. (It was the old web app's: 12 above, 14 sp labels, 14 below — about 108 with the strip.)
const styles = StyleSheet.create({
  nav: { flexDirection: 'row', paddingTop: 6, paddingHorizontal: 8, borderTopWidth: StyleSheet.hairlineWidth },
  over: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 10 },
  // .bottom-nav button { gap: 4px; font-size: 14px; font-weight: 500; padding 1px 6px }
  item: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 6 },
  // .bottom-nav .icon { 64×32, radius 16 }
  icon: { width: 64, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 11, fontWeight: '500', lineHeight: 14 },
  // .badge[data-count]::after { top: -2px; right: 8px; min-width 16; height 16; radius 8; font-size 11px; colour #000 }
  badge: { position: 'absolute', top: -2, right: 8, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#000', fontSize: 11 },
  dot: { position: 'absolute', top: 2, right: 14, width: 9, height: 9, borderRadius: 5 },
});
