// "App updated · v378": said once, at the top, the first time a new version runs on this device — on the web (after
// its service worker brings the version in and the page reloads) and on phones (after an over-the-air update is
// applied). The version is the app's own short number (src/version.ts), the same everywhere.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { notifyTop } from '../components/overlay';
import { APP_VERSION } from '../version';
import { getLang, t } from './i18n';

const KEY = 'app.version.seen';

export async function sayIfUpdated() {
  try {
    const seen = Number(await AsyncStorage.getItem(KEY)) || 0;
    if (seen === APP_VERSION) return;
    await AsyncStorage.setItem(KEY, String(APP_VERSION));
    if (!seen) return; // (the first time the app runs here: nothing to say)
    setTimeout(() => notifyTop({ title: t('App updated'), body: getLang() === 'zh' ? `已更新到 v${APP_VERSION}` : `Now on v${APP_VERSION}`, icon: 'refresh' }), 800);
  } catch {
    /* storage blocked: say nothing */
  }
}
