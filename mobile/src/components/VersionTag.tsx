// The app's version, always on screen: a small label floating in the top-right corner, over every screen. It lies on
// top of the app (it takes no room, so nothing moves) and lets every touch through to what's under it.
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useColors } from '../theme';
import { APP_VERSION } from '../version';

export function VersionTag() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="none" style={[styles.wrap, { top: insets.top + 1, right: Math.max(4, insets.right + 4) }]}>
      <Text accessibilityLabel={`App version v${APP_VERSION}`} style={[styles.tag, { color: c.muted }]}>
        v{APP_VERSION}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', zIndex: 1000 },
  tag: { fontSize: 10, lineHeight: 12, fontWeight: '500', opacity: 0.75 },
});
