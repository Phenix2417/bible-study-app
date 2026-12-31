// A new APK (the app's native part) — built and released on GitHub, served by our server at /api/app/apk — is offered
// when the server has one newer than this app's own. Asked with the system's dialog (sheets didn't always show on the
// owner's phone), at most once a day per version. Phones only.
import * as Updates from 'expo-updates';
import { Alert, AppState as RNAppState, Linking, Platform } from 'react-native';

import { getLang } from './i18n';
import { getValue, setJson } from './storage';

const newer = (a: string, b: string) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
// The first APKs were built by Expo with its own signing key: the GitHub one can't install over them.
const EXPO_BUILT = '1.0.0';

let started = false;
export function watchForNewApk(server: () => string) {
  if (started || Platform.OS !== 'android') return;
  started = true;
  const mine = Updates.runtimeVersion || '';
  const look = async () => {
    try {
      const r = await fetch(`${server()}/api/app/latest`);
      if (!r.ok) return;
      const { version } = (await r.json()) as { version: string | null };
      if (!version || !mine || !newer(version, mine)) return;
      const key = 'newApk.asked';
      const asked = await getValue<{ version: string; at: number }>(key, { version: '', at: 0 });
      if (asked.version === version && Date.now() - asked.at < 24 * 3600e3) return;
      setJson(key, { version, at: Date.now() });
      const zh = getLang() === 'zh';
      const swap = mine === EXPO_BUILT;
      Alert.alert(
        zh ? '有新版本的应用' : 'A new version of the app',
        zh
          ? `应用 ${version} 已可下载。${swap ? '\n\n这次需要：先下载，再卸载这个应用，然后打开下载的文件安装。账号、笔记、聊天和计划都在服务器上，不会丢失；离线内容会重新下载。' : '\n\n下载后打开文件即可安装。'}`
          : `Version ${version} of the app is ready to install.${swap ? "\n\nThis once: download it, uninstall this app, then open the downloaded file to install. Your account, notes, chats and plans are on the server and stay; what's kept for offline downloads again." : '\n\nDownload it, then open the file to install.'}`,
        [
          { text: zh ? '以后' : 'Later', style: 'cancel' },
          { text: zh ? '下载' : 'Download', onPress: () => Linking.openURL(`${server()}/api/app/apk`).catch(() => {}) },
        ],
      );
    } catch {
      /* offline: next time */
    }
  };
  setTimeout(look, 8000);
  RNAppState.addEventListener('change', (s) => { if (s === 'active') look(); });
}
