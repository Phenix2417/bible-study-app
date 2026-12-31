// While the server can be reached, everything is kept on the device for when it can't: the shelf (and every book's
// file: shelf/store.ts), the reading plans, the Moments feed, the chat list and each chat's latest messages. Run a few
// seconds after the app starts and each time it comes back to the front (at most every 5 minutes). Whole Bibles are
// kept by AppState (keepBibles.ts).
import { useEffect, useRef } from 'react';
import { AppState as RNAppState } from 'react-native';

import { useApp } from '../../state/AppState';
import { keepMessages, refreshChats } from '../chat/store';
import { chatKeyOf, messagesPath, type MessagesPage } from '../chat/types';
import { loadMoments } from '../moments/store';
import { loadPlans } from '../plans/store';
import { loadLibrary, startShelf } from '../shelf/store';

const EVERY = 5 * 60000;
const CHATS = 40; // (the most recent chats' messages)

export function useKeepOffline() {
  const { api, server, user } = useApp();
  const uid = user?.id;
  const ref = useRef({ api, server });
  ref.current = { api, server };
  useEffect(() => {
    if (!uid) return;
    let last = 0, live = true;
    const run = async () => {
      if (Date.now() - last < EVERY) return;
      last = Date.now();
      const { api, server } = ref.current;
      try {
        await startShelf(uid);
        await loadLibrary({ api, server }).catch(() => {});
        if (!live) return;
        await loadPlans(api, uid);
        await loadMoments(api, uid, true);
        const chats = await refreshChats(api);
        for (const c of (chats?.chats || []).slice(0, CHATS)) {
          if (!live) return;
          try {
            const r = await api<MessagesPage>('GET', `${messagesPath(c)}?peek=1`);
            keepMessages(uid, chatKeyOf(c), r.messages);
          } catch (e: any) {
            if (e?.status === 0) return; // (no connection)
          }
        }
      } catch { /* next time */ }
    };
    const first = setTimeout(run, 6000);
    const sub = RNAppState.addEventListener('change', (s) => { if (s === 'active') run(); });
    return () => { live = false; clearTimeout(first); sub.remove(); };
  }, [uid]);
}
