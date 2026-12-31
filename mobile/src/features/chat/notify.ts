// New messages while you're elsewhere (WeChat's message notifications): when the chat list is fetched again and a
// chat has a newer message from someone else that isn't open on screen and isn't muted. In the app: a notice sliding
// down from the top (tap: open the chat). In a browser tab that's in the background: the system's notification, once
// it's been allowed. (A phone app that's closed or in the background gets nothing yet: that needs push notifications,
// a native change, so a new APK.)
import { Platform } from 'react-native';

import { notifyTop } from '../../components/overlay';
import { getLang } from '../../lib/i18n';
import { lastLine } from './format';
import { openChat } from './nav';
import { chatState, isOpen, subscribeChats } from './store';
import { chatKeyOf, type ChatSummary } from './types';

const OFF_KEY = 'chat.notify.off';
const store = () => {
  try {
    return (globalThis as any).localStorage as Storage | undefined;
  } catch {
    return undefined;
  }
};
const W: any = globalThis as any;
/** The browser's notifications: 'granted' | 'denied' | 'default', or null where there are none (phones). */
export function browserPermission(): 'granted' | 'denied' | 'default' | null {
  if (Platform.OS !== 'web' || typeof W.Notification === 'undefined') return null;
  return W.Notification.permission;
}
export async function askBrowserPermission() {
  if (browserPermission() == null) return null;
  try {
    return await W.Notification.requestPermission();
  } catch {
    return W.Notification.permission;
  }
}
/** Notices on or off (on unless turned off here). */
export function notificationsOn() {
  try {
    return store()?.getItem(OFF_KEY) !== '1';
  } catch {
    return true;
  }
}
export function setNotificationsOn(on: boolean) {
  try {
    if (on) store()?.removeItem(OFF_KEY);
    else store()?.setItem(OFF_KEY, '1');
  } catch {
    /* no storage */
  }
}
const pageHidden = () => Platform.OS === 'web' && typeof W.document !== 'undefined' && W.document.visibilityState === 'hidden';

let seen: Map<string, number> | null = null;
let started = false;

function notify(x: ChatSummary) {
  const line = lastLine(x);
  const zh = getLang() === 'zh';
  const body = x.mentioned ? `${zh ? '[有人@我] ' : '[You were mentioned] '}${line}` : line;
  if (pageHidden() && browserPermission() === 'granted') {
    try {
      const n = new W.Notification(x.name, { body, tag: chatKeyOf(x), renotify: true });
      n.onclick = () => {
        try { W.focus?.(); } catch { /* */ }
        openChat(x);
        n.close();
      };
      return;
    } catch {
      /* (some browsers only show them from a service worker: the in-app notice below, when back) */
    }
  }
  if (pageHidden()) return;
  notifyTop({ title: x.name, body, icon: 'message', onTap: () => openChat(x) });
}

/** Start watching (once): the first list only sets what's been seen. */
export function watchForNewMessages() {
  if (started) return;
  started = true;
  subscribeChats(() => {
    const s = chatState();
    const list = s.chats?.chats;
    if (!list || s.chatsKept) { // (the list kept on the device: the server's is what's compared)
      seen = null;
      return;
    }
    const first = !seen;
    const next = new Map<string, number>();
    for (const x of list) {
      const key = chatKeyOf(x);
      const at = x.last?.at || 0;
      next.set(key, at);
      if (first || !x.last || x.last.mine || (x.muted && !x.mentioned) || !x.unread) continue;
      const before = seen!.get(key);
      if (before != null && at <= before) continue;
      if (isOpen(x)) continue;
      if (!notificationsOn()) continue;
      notify(x);
    }
    seen = next;
  });
}
/** Another account signed in: start again (nothing of the last one's is shown as new). */
export function resetNotices() {
  seen = null;
}
