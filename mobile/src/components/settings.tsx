// Controls for the settings kept with the account (the reader's ⋯ menu and the Account page use the same ones).
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { Platform, Pressable, StyleSheet, Text } from 'react-native';

import { getLang, setLang, t } from '../lib/i18n';
import { webVersion } from '../lib/pwa';
import { FONT_MAX, FONT_MIN, useApp } from '../state/AppState';
import { useColors } from '../theme';
import { toast, type MenuItem } from './overlay';
import { useTip } from './ui';

/** A− / size / A+ for the Bible text; changes apply at once and are remembered (with the account). */
export function TextSize() {
  const app = useApp();
  const c = useColors();
  const size = app.prefs.fontSize;
  const change = (d: number) => app.setPrefs({ fontSize: Math.max(FONT_MIN, Math.min(FONT_MAX, size + d)) });
  const smallerTip = useTip(t('Smaller text'));
  const largerTip = useTip(t('Larger text'));
  return (
    <>
      <Pressable {...smallerTip} accessibilityRole="button" accessibilityLabel={t('Smaller text')} onPress={() => change(-2)} disabled={size <= FONT_MIN} style={[styles.sizeBtn, { backgroundColor: c.surface, opacity: size <= FONT_MIN ? 0.5 : 1 }]}>
        <Text style={{ color: c.text, fontSize: 14, fontWeight: '600' }}>A−</Text>
      </Pressable>
      <Text accessibilityLiveRegion="polite" style={{ color: c.text, fontSize: 16, minWidth: 30, textAlign: 'center' }}>
        {size}
      </Text>
      <Pressable {...largerTip} accessibilityRole="button" accessibilityLabel={t('Larger text')} onPress={() => change(2)} disabled={size >= FONT_MAX} style={[styles.sizeBtn, { backgroundColor: c.surface, opacity: size >= FONT_MAX ? 0.5 : 1 }]}>
        <Text style={{ color: c.text, fontSize: 20, fontWeight: '600' }}>A+</Text>
      </Pressable>
    </>
  );
}

/** The version of the app running (and the update it runs, if any; on the web, the build its service worker has). */
export const appVersion = () => {
  const extra = Updates.updateId ? Updates.updateId.slice(0, 7) : webVersion();
  return `${Constants.expoConfig?.version || ''}${extra ? ` (${extra})` : ''}`;
};
export function reloadApp() {
  if (Platform.OS === 'web') (globalThis as any).location?.reload();
  else Updates.reloadAsync().catch(() => toast("Couldn't reload."));
}

/** What every ⋯ menu ends with: the interface language switch (in the other language, so it can be found), and the app's version (a tap reloads it). */
export const menuEnd = (): MenuItem[] => [
  { id: 'ui-language', label: getLang() === 'zh' ? 'English interface' : '中文界面', icon: 'globe-outline', raw: true, action: () => setLang(getLang() === 'zh' ? 'en' : 'zh') },
  {
    id: 'app-version', raw: true, icon: 'refresh',
    label: getLang() === 'zh' ? `应用版本 ${appVersion()} · 点按重新载入` : `App version ${appVersion()} · tap to reload`,
    action: reloadApp,
  },
];

const styles = StyleSheet.create({
  sizeBtn: { width: 48, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
