// Controls for the settings kept with the account (the reader's ⋯ menu and the Account page use the same ones).
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { Platform, Pressable, StyleSheet, Text } from 'react-native';

import { getLang, setLang, t } from '../lib/i18n';
import { webVersion } from '../lib/pwa';
import { FONT_MAX, FONT_MIN, useApp } from '../state/AppState';
import { SERIF, useColors } from '../theme';
import { toast, type MenuItem } from './overlay';
import { useTip } from './ui';

/** A− / size / A+ for the Bible text (.size-btn, .size-value); changes apply at once and are remembered (with the account). */
export function TextSize() {
  const app = useApp();
  const c = useColors();
  const size = app.prefs.fontSize;
  const change = (d: number) => app.setPrefs({ fontSize: Math.max(FONT_MIN, Math.min(FONT_MAX, size + d)) });
  const smallerTip = useTip(t('Smaller text'));
  const largerTip = useTip(t('Larger text'));
  const btn = (which: 'small' | 'big') => (
    <Pressable
      {...(which === 'small' ? smallerTip : largerTip)}
      accessibilityRole="button"
      accessibilityLabel={t(which === 'small' ? 'Smaller text' : 'Larger text')}
      onPress={() => change(which === 'small' ? -2 : 2)}
      style={[styles.sizeBtn, { backgroundColor: c.card }]}>
      <Text style={[styles.sizeA, { color: c.text, fontSize: which === 'small' ? 14 : 20 }]}>A</Text>
      <Text style={[styles.sizeSign, { color: c.text }]}>{which === 'small' ? '−' : '+'}</Text>
    </Pressable>
  );
  return (
    <>
      {btn('small')}
      <Text accessibilityLiveRegion="polite" style={[styles.sizeValue, { color: c.muted }]}>
        {size}
      </Text>
      {btn('big')}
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
  { id: 'ui-language', label: getLang() === 'zh' ? 'English interface' : '中文界面', icon: 'versions', raw: true, action: () => setLang(getLang() === 'zh' ? 'en' : 'zh') },
  // (As the web app's: only once the version is known — on the web, from its service worker.)
  ...(Platform.OS !== 'web' || webVersion()
    ? [{
        id: 'app-version', raw: true, icon: 'refresh' as const,
        label: getLang() === 'zh' ? `应用版本 ${appVersion()} · 点按重新载入` : `App version ${appVersion()} · tap to reload`,
        action: reloadApp,
      }]
    : []),
];

const styles = StyleSheet.create({
  // .size-btn { height: 44px; min-width: 52px; radius 22; surface-2; 600 15px } .size-a { serif; 14px / 20px }
  sizeBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 1, height: 44, minWidth: 52, borderRadius: 22, paddingHorizontal: 6 },
  sizeA: { fontFamily: SERIF, fontWeight: '600', lineHeight: undefined },
  sizeSign: { fontSize: 15, fontWeight: '600' },
  // .size-value { min-width: 2.2em; centred; muted; 15px }
  sizeValue: { minWidth: 33, textAlign: 'center', fontSize: 15, fontVariant: ['tabular-nums'] },
});
