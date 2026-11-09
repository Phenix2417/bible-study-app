// The Chat tab's badge: friend requests and unread messages, checked every minute and when the app comes back.
import { useEffect, useRef } from 'react';
import { AppState as RNAppState } from 'react-native';

import { useApp } from '../../state/AppState';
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
    refreshChats(apiRef.current);
    const timer = setInterval(() => {
      if (RNAppState.currentState === 'active') refreshChats(apiRef.current);
    }, 60000);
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
