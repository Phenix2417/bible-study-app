// The tab bar, drawn as the old web app's .bottom-nav (public/styles.css): three tabs (Bible, Shelf, Chat) across the
// bottom on the surface colour; each an icon over its name, the current one's icon on a pill. A screen hides it by
// setting its tabBarStyle to { display: 'none' } (the Bible reader does while you read).
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useColors } from '../theme';
import { Icon, type IconName } from './Icon';

type Props = {
  state: { index: number; routes: { key: string; name: string }[] };
  descriptors: Record<string, { options: any }>;
  navigation: { emit: (e: any) => any; navigate: (name: string) => void };
};

export const NAV_ICONS: Record<string, IconName> = { index: 'read', shelf: 'books', chat: 'message' };

export function BottomNav({ state, descriptors, navigation }: Props) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const current = state.routes[state.index];
  const hidden = StyleSheet.flatten(descriptors[current.key]?.options.tabBarStyle)?.display === 'none';
  if (hidden) return null;
  return (
    <View accessibilityRole="tablist" style={[styles.nav, { backgroundColor: c.card, paddingBottom: 14 + insets.bottom }]}>
      {state.routes.map((r, i) => {
        const icon = NAV_ICONS[r.name];
        if (!icon) return null; // (screens reached from menus: Notes, Account, Friends)
        const { options } = descriptors[r.key];
        const on = i === state.index;
        const badge = options.tabBarBadge;
        const press = () => {
          const e = navigation.emit({ type: 'tabPress', target: r.key, canPreventDefault: true });
          if (!on && !e.defaultPrevented) navigation.navigate(r.name);
        };
        return (
          <Pressable key={r.key} onPress={press} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={options.title} style={styles.item}>
            <View style={[styles.icon, on && { backgroundColor: c.pill }]}>
              <Icon name={icon} color={on ? c.text : c.muted} />
              {badge ? (
                <View style={[styles.badge, { backgroundColor: c.danger }]}>
                  <Text style={styles.badgeText}>{String(badge)}</Text>
                </View>
              ) : null}
            </View>
            <Text style={[styles.label, { color: on ? c.text : c.muted }]}>{options.title}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  // .bottom-nav { padding: 12px 8px calc(14px + safe area); grid of equal columns }
  nav: { flexDirection: 'row', paddingTop: 12, paddingHorizontal: 8 },
  // .bottom-nav button { gap: 4px; font-size: 14px; font-weight: 500 }
  item: { flex: 1, alignItems: 'center', gap: 4 },
  // .bottom-nav .icon { 64×32, radius 16 }
  icon: { width: 64, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 14, fontWeight: '500' },
  // .badge[data-count]::after { top: -2px; right: 8px; min-width 16; height 16; radius 8; font-size 11px; colour #000 }
  badge: { position: 'absolute', top: -2, right: 8, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#000', fontSize: 11 },
});
