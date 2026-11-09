// Friends' notes in an open book or PDF appear while it's read (as the web app's 15-second check): fetched again every
// 15 seconds while the reader is on screen and the app in the foreground, and at once when the app comes back to the
// foreground — not while words are being selected. The store keeps them only when they changed, so the page is
// redrawn only then.
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { AppState } from 'react-native';

import { loadFriendBookNotes, type Ctx } from './store';

export const FRIEND_NOTES_EVERY = 15000;

export function useLiveFriendNotes(ctx: Ctx, bookId: string, on: boolean, selecting: () => boolean) {
  const busy = useRef(selecting);
  busy.current = selecting;
  const c = useRef(ctx);
  c.current = ctx;
  useFocusEffect(useCallback(() => {
    if (!on || bookId.startsWith('local-')) return;
    const check = () => { if (AppState.currentState === 'active' && !busy.current()) loadFriendBookNotes(c.current, bookId); };
    const timer = setInterval(check, FRIEND_NOTES_EVERY);
    let was = AppState.currentState;
    const sub = AppState.addEventListener('change', (now) => { if (now === 'active' && was !== 'active') check(); was = now; });
    return () => { clearInterval(timer); sub.remove(); };
  }, [bookId, on]));
}
