// Controls for the settings kept with the account (the reader's ⋯ menu and the Account page use the same ones).
import * as Updates from 'expo-updates';
import { Platform, Pressable, StyleSheet, Text } from 'react-native';

import { getLang, setLang, t } from '../lib/i18n';
import { FONT_MAX, FONT_MIN, useApp } from '../state/AppState';
import { SERIF, useColors } from '../theme';
import { toast, type MenuItem } from './overlay';
import { useTip } from './ui';
import { APP_VERSION } from '../version';
import { BIBLE_BOOKS, bibleOffline } from '../features/offline/keepBibles';
import { shelfOffline } from '../features/shelf/store';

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

/** The version of the app running, as a short number like the old web app's ("v374"): src/version.ts. */
export const appVersion = () => `v${APP_VERSION}`;
export function reloadApp() {
  if (Platform.OS === 'web') (globalThis as any).location?.reload();
  else Updates.reloadAsync().catch(() => toast("Couldn't reload."));
}

/** What's kept on this device for reading with no connection: whole Bibles, and the shelf's books. */
function offlineItem(): MenuItem {
  const zh = getLang() === 'zh';
  const b = bibleOffline(), sh = shelfOffline();
  const bibles = b.versions.filter((v) => (b.done[v] || 0) >= BIBLE_BOOKS).length;
  const busy = b.running || sh.running;
  const label = zh
    ? `离线可读：圣经 ${bibles}/${b.versions.length || 1} 本 · 书架 ${sh.kept}/${sh.total} 本${busy ? ' · 下载中…' : ''}`
    : `Offline: ${bibles} of ${b.versions.length || 1} Bibles · ${sh.kept} of ${sh.total} books${busy ? ' · downloading…' : ''}`;
  return {
    id: 'offline', raw: true, icon: 'download', label,
    action: () => toast(zh ? '圣经和书架上的书在联网时自动下载到本机，没有网络也能阅读。' : 'Bibles and shelf books download to this device by themselves while online, so they read with no connection.'),
  };
}

/** What every ⋯ menu ends with: the interface language switch (in the other language, so it can be found), and the app's version (a tap reloads it). */
export const menuEnd = (): MenuItem[] => [
  { id: 'ui-language', label: getLang() === 'zh' ? 'English interface' : '中文界面', icon: 'versions', raw: true, action: () => setLang(getLang() === 'zh' ? 'en' : 'zh') },
  offlineItem(),
  {
    id: 'app-version', raw: true, icon: 'refresh',
    label: getLang() === 'zh' ? `应用版本 ${appVersion()} · 点按重新载入` : `App version ${appVersion()} · tap to reload`,
    action: reloadApp,
  },
];

const styles = StyleSheet.create({
  // .size-btn { height: 44px; min-width: 52px; radius 22; surface-2; 600 15px } .size-a { serif; 14px / 20px }
  sizeBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 1, height: 44, minWidth: 52, borderRadius: 22, paddingHorizontal: 6 },
  sizeA: { fontFamily: SERIF, fontWeight: '600', lineHeight: undefined },
  sizeSign: { fontSize: 15, fontWeight: '600' },
  // .size-value { min-width: 2.2em; centred; muted; 15px }
  sizeValue: { minWidth: 33, textAlign: 'center', fontSize: 15, fontVariant: ['tabular-nums'] },
});
