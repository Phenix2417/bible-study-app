// The Chat tab's badge: friend requests and unread messages, checked every 15 seconds and when the app comes back
// (in a browser tab in the background too, once notifications are allowed, so they can be shown). New messages are
// announced from here (notify.ts).
import { useEffect, useRef } from 'react';
import { AppState as RNAppState } from 'react-native';

import { useApp } from '../../state/AppState';
import { browserPermission, notificationsOn, resetNotices, watchForNewMessages } from './notify';
import { badgeCount, refreshChats, resetChatFor, useChatStore } from './store';

export function useChatBadge() {
  const { api, user } = useApp();
  const s = useChatStore();
  const uid = user?.id;
  const apiRef = useRef(api);
  apiRef.current = api;
  useEffect(() => {
    if (!uid) return;
    resetChatFor(uid); // (another account starts with nothing of the last one's)
    resetNotices();
    watchForNewMessages();
    refreshChats(apiRef.current);
    const timer = setInterval(() => {
      if (RNAppState.currentState === 'active' || (browserPermission() === 'granted' && notificationsOn())) refreshChats(apiRef.current);
    }, 15000);
    const sub = RNAppState.addEventListener('change', (st) => {
      if (st === 'active') refreshChats(apiRef.current);
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);
  return badgeCount(s);
}
