// Plugs Chat, the word tools and Commentary into the Bible reader and the notes: the reader's selection bar
// (SELECTION_ACTIONS) and its hooks (src/lib/hooks.ts). Rendered once, inside AppProvider (src/app/_layout.tsx).
import { router } from 'expo-router';
import { useEffect, useRef } from 'react';

import { SELECTION_ACTIONS, type SelectionAction } from '../app/(tabs)/index';
import { hooks } from '../lib/hooks';
import { useApp } from '../state/AppState';
import { openQuotedCommentary } from './commentary/QuoteText';
import { openChat, shareVerseToChat } from './chat/nav';
import { bookById } from './shelf/store';
import { shelfHooks } from './shelf/hooks';
import * as Words from './words';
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
  // Word tools: the dictionary for the selected words (English text only, as in the web app) — its bubble in the
  // selection bubble's place, by the words, with the selection bubble's row; the selection stays while it's open.
  {
    id: 'dictionary',
    label: 'Dictionary',
    icon: 'dictionary',
    show: (x) => !x.chinese,
    onPress: (x) => {
      const where = x.place();
      // (The dictionary as a bubble — it has closeDictionary — takes the selection bubble's place; as a page, it doesn't.)
      const bubble = typeof (Words as { closeDictionary?: unknown }).closeDictionary === 'function';
      if (bubble) x.replaceBubble(true);
      else x.clear();
      openDictionary({
        words: x.words.map((w) => w.t), book: x.book, chapter: x.chapter, verse: Math.floor(x.start.verse), lang: 'en',
        // (The bubble's API: where the words are, the visible text, the row to show, and when it closes.)
        ...(where ? { anchor: where.anchor, area: where.area } : {}),
        row: x.row('dictionary'),
        onClose: () => x.replaceBubble(false),
      } as Parameters<typeof openDictionary>[0]);
    },
  },
];

export function Integrations() {
  const app = useApp();
  const api = useRef(app.api);
  api.current = app.api;
  const setSetting = useRef(app.setSetting);
  setSetting.current = app.setSetting;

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
    // The shelf's book readers: look up words, share a passage or a note, and Open as Bible's second translation.
    shelfHooks.openDictionary = ({ words, lang }) => openDictionary({ words, lang: lang || 'en' });
    shelfHooks.shareToChat = (p) => {
      const b = bookById(p.lib);
      if (!b?.sha256) return;
      const ref = { kind: p.noteId ? 'booknote' : 'book', title: b.title, author: b.author, where: p.where, chapter: p.chapter, start: p.start, end: p.end, text: p.quote, sha256: b.sha256 } as const;
      shareVerseToChat(api.current, ref, p.note);
    };
    shelfHooks.setParallel = (id) => setSetting.current('parallel', id);
    hooks.closeDictionary = () => (Words as { closeDictionary?: () => void }).closeDictionary?.();
    hooks.openDictionary = (word, at) => openDictionary({ words: [word], book: at.book, chapter: at.chapter, verse: at.verse, lang: 'en' });
  }, []);
  return null;
}
