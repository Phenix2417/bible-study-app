// Going to a conversation, and sending a verse there from the Bible reader ("Share to chat").
import { router } from 'expo-router';

import type { Api } from '../../lib/api';
import { t } from '../../lib/i18n';
import { chooseChat } from './components';
import { verseRef } from './format';
import { chatState, refreshChats, setAttach, setPrefill, setShareTarget, toast } from './store';
import { chatKeyOf, type ChatTarget, type VerseRef } from './types';

/** Back to the Bible reader (closing a conversation on the way, rather than opening a second reader over it). */
export function goToReader() {
  if (router.canDismiss()) router.dismissTo('/');
  else router.navigate('/');
}

/** Back to the chat list (where a conversation's back arrow goes, as in the web app, wherever it was opened from). */
export function goToChatList() {
  if (router.canDismiss()) router.dismissTo('/chat');
  else router.navigate('/chat');
}

/** Open a conversation (prefill: a draft to start from; at: a message to show, found by searching). */
export function openChat(x: ChatTarget, prefill?: string, at?: number) {
  if (prefill) setPrefill(chatKeyOf(x), prefill);
  router.push({ pathname: '/chat/[id]', params: { id: chatKeyOf(x), name: x.name, ...(at ? { at: String(at) } : {}) } });
}

/**
 * Send a verse picked in the reader to a chat: to the one it was picked for (Chat's + → Verse), else to one chosen
 * now. It waits in that chat's box, so a comment can be written before it's sent.
 */
export async function shareVerseToChat(api: Api, verse: VerseRef, text?: string) {
  const attach = (chat: ChatTarget) => {
    setAttach(chatKeyOf(chat), verse);
    if (text) setPrefill(chatKeyOf(chat), text); // (a note's own words, sent with it)
    openChat(chat);
  };
  const target = chatState().shareTarget;
  if (target) {
    setShareTarget(null);
    return attach(target);
  }
  const chats = (await refreshChats(api))?.chats;
  if (!chats) return toast("You're offline. Try again when connected.");
  chooseChat({ title: t(`Share ${verseRef(verse)}`), label: 'Share to chat', chats, onPick: (x) => attach(x) });
}
