// The phone's status bar (clock, battery) on the app's dark theme colour (#0f1514, the web manifest's theme_color), as
// the old web app shows on a phone (installed: its status bar in the theme colour; in a browser: under its dark top
// bar). The screens' own bars then start below it, at their real height. (The web has no status bar: nothing drawn.)
import { StatusBar } from 'expo-status-bar';
import { Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export const STATUS_BAR_COLOR = '#0f1514';

export function StatusStrip() {
  const insets = useSafeAreaInsets();
  if (Platform.OS === 'web') return null;
  return (
    <>
      <StatusBar style="light" />
      <View pointerEvents="none" style={[styles.strip, { height: insets.top }]} />
    </>
  );
}

const styles = StyleSheet.create({
  strip: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: STATUS_BAR_COLOR, zIndex: 999 },
});
