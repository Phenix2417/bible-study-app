// The app's version, always on screen: a small label at the top centre (above the title bars, in the status bar's
// middle on phones), on every screen, so which version is running can be seen at a glance. It takes no taps.
import { StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useColors } from '../theme';
import { APP_VERSION } from '../version';

export function VersionTag() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <Text pointerEvents="none" accessibilityLabel={`App version v${APP_VERSION}`} style={[styles.tag, { top: Math.max(1, insets.top - 14), color: c.muted }]}>
      v{APP_VERSION}
    </Text>
  );
}

const styles = StyleSheet.create({
  tag: { position: 'absolute', left: 0, right: 0, textAlign: 'center', fontSize: 10, lineHeight: 12, fontWeight: '500', opacity: 0.8, zIndex: 1000 },
});
