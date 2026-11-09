// Plugs Chat, the word tools and Commentary into the Bible reader and the notes: the reader's selection bar
// (SELECTION_ACTIONS) and its hooks (src/lib/hooks.ts). Rendered once, inside AppProvider (src/app/_layout.tsx).
import { router } from 'expo-router';
import { useEffect, useRef } from 'react';

import { SELECTION_ACTIONS, type SelectionAction } from '../app/(tabs)/index';
import { hooks } from '../lib/hooks';
import { useApp } from '../state/AppState';
import { openQuotedCommentary } from './commentary/QuoteText';
import { openChat, shareVerseToChat } from './chat/nav';
import { openDictionary } from './words';

const ACTIONS: SelectionAction[] = [
  // Commentary: opens at the selected verses; the selection stays for coming back.
  {
    id: 'commentary',
    label: 'Commentary',
    icon: 'chatbox-ellipses-outline',
    show: (x) => x.start.verse % 1 === 0, // (not from the second version's text)
    onPress: (x) =>
      router.push({
        pathname: '/commentary',
        params: {
          book: x.book,
          chapter: String(x.chapter),
          verse: String(x.start.verse),
          sv: String(x.start.verse),
          sw: String(x.start.word),
          ev: String(Math.floor(x.end.verse)),
          ew: String(x.end.word),
        },
      }),
  },
  // Word tools: the dictionary for the selected words (English text only, as in the web app).
  {
    id: 'dictionary',
    label: 'Dictionary',
    icon: 'search-outline',
    show: (x) => !x.chinese,
    onPress: (x) => {
      x.clear();
      openDictionary({ words: x.words.map((w) => w.t), book: x.book, chapter: x.chapter, verse: Math.floor(x.start.verse), lang: 'en' });
    },
  },
];

export function Integrations() {
  const app = useApp();
  const api = useRef(app.api);
  api.current = app.api;

  useEffect(() => {
    // Chat: Share to chat, from the selection bar and from a note's ⋯.
    const share: SelectionAction = {
      id: 'share',
      label: 'Share to chat',
      icon: 'paper-plane-outline',
      onPress: (x) => {
        x.clear();
        shareVerseToChat(api.current, x.sharedVerse);
      },
    };
    for (const a of [...ACTIONS, share]) if (!SELECTION_ACTIONS.some((b) => b.id === a.id)) SELECTION_ACTIONS.push(a);

    hooks.shareToChat = (verse, text) => shareVerseToChat(api.current, verse, text);
    hooks.askFriend = (f, prefill) => openChat({ kind: 'friend', id: f.id, name: f.displayName || f.username }, prefill);
    hooks.openCommentary = (verse) => router.push({ pathname: '/commentary', params: verse ? { verse: String(verse) } : {} });
    hooks.openQuotedCommentary = (q) => openQuotedCommentary(q);
    hooks.openDictionary = (word, at) => openDictionary({ words: [word], book: at.book, chapter: at.chapter, verse: at.verse, lang: 'en' });
  }, []);
  return null;
}
