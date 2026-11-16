// Chat state shared by the Chat tab, its badge, the conversation screens and the reader's "Share to chat": the chat
// list (with friend requests), the friends list, a verse waiting to be sent to a chat, and short notices.
import { useSyncExternalStore } from 'react';

import { toast as appToast } from '../../components/overlay';
import type { Api } from '../../lib/api';
import type { FriendsPayload } from '../../state/AppState';
import { chatKeyOf, type ChatTarget, type ChatsPayload, type Message, type VerseRef } from './types';

type State = {
  chats: ChatsPayload | null;
  chatsError: boolean;
  friends: FriendsPayload | null;
  /** The chat a verse is being picked for (from its + panel: "Verse" → the Bible → Share to chat). */
  shareTarget: ChatTarget | null;
  /** A verse waiting in a chat's box, by chat key, so a comment can be written before it's sent. */
  attach: Record<string, VerseRef>;
  /** A draft to start a chat with (e.g. "Ask a friend about this Bible"), by chat key. */
  prefill: Record<string, string>;
};

let state: State = { chats: null, chatsError: false, friends: null, shareTarget: null, attach: {}, prefill: {} };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((f) => f());
};
const subscribe = (f: () => void) => (listeners.add(f), () => listeners.delete(f));

/** Called on every change (the new-message notices watch the chat list this way). */
export const subscribeChats = subscribe;

export function useChatStore(): State {
  return useSyncExternalStore(subscribe, () => state, () => state);
}
export const chatState = () => state;

export async function refreshChats(api: Api) {
  try {
    set({ chats: await api<ChatsPayload>('GET', '/api/chats'), chatsError: false });
  } catch {
    set({ chatsError: true });
  }
  return state.chats;
}
export async function refreshFriends(api: Api) {
  try {
    set({ friends: await api<FriendsPayload>('GET', '/api/friends') });
  } catch {
    /* offline: as before */
  }
  return state.friends;
}
export const setFriends = (friends: FriendsPayload) => set({ friends });
/** Another account signed in: nothing of the last one's stays. */
let account: number | null = null;
export function resetChatFor(uid: number | null) {
  if (uid === account || !uid) return;
  if (account !== null) set({ chats: null, friends: null, shareTarget: null, attach: {}, prefill: {}, chatsError: false });
  account = uid;
}

/** Friend requests and unread messages: the Chat tab's badge (muted chats don't count; one marked unread counts 1). */
export function badgeCount(s: State) {
  return (s.chats?.incoming.length || 0) + (s.chats?.chats || []).reduce((n, c) => n + (c.muted ? 0 : c.unread || (c.markedUnread ? 1 : 0)), 0);
}

/** Pin, mute or mark a chat (un)read, for me. The list is fetched again. */
export async function setChatPref(api: Api, chat: { kind: string; id: number }, prefs: { pinned?: boolean; muted?: boolean; unread?: boolean }) {
  try {
    await api('PUT', `/api/chat-prefs/${chat.kind}/${chat.id}`, prefs);
  } catch (e: any) {
    toast(e?.status === 0 ? "You're offline. Try again when connected." : e?.message || 'Something went wrong.');
  }
  return refreshChats(api);
}
/** Delete a chat from my list and clear its messages for me (it comes back when a new message comes). */
export async function clearChat(api: Api, chat: { kind: string; id: number }) {
  try {
    await api('POST', `/api/chat-prefs/${chat.kind}/${chat.id}/clear`);
    await refreshChats(api);
    return true;
  } catch (e: any) {
    toast(e?.status === 0 ? "You're offline. Try again when connected." : e?.message || 'Something went wrong.');
    return false;
  }
}

export const setShareTarget = (c: ChatTarget | null) => set({ shareTarget: c });
export const setAttach = (key: string, v: VerseRef | null) => {
  const attach = { ...state.attach };
  if (v) attach[key] = v;
  else delete attach[key];
  set({ attach });
};
export const setPrefill = (key: string, text: string | null) => {
  const prefill = { ...state.prefill };
  if (text) prefill[key] = text;
  else delete prefill[key];
  set({ prefill });
};

/** A short notice: the app's own (components/overlay), which shows over any sheet or full-screen view that's open. */
export const toast = (text: string) => appToast(text);

/** Send a message to a chat. Resolves to the message sent, or null (the reason is shown). */
export async function sendToChat(api: Api, chat: { kind: string; id: number }, body: { body?: string; ref?: VerseRef; file?: { id: string }; mentions?: (number | 'all')[] }) {
  try {
    return (await api<{ message: Message }>('POST', chat.kind === 'group' ? `/api/groups/${chat.id}/messages` : `/api/messages/${chat.id}`, body)).message;
  } catch (e: any) {
    toast(e?.status === 0 ? "You're offline. Try again when connected." : e?.message || 'Something went wrong.');
    return null;
  }
}

// Messages sent from elsewhere (a file finishing upload, a forward) to the conversation open on screen.
const sentListeners = new Map<string, Set<(m: Message) => void>>();
export function onSent(chat: { kind: string; id: number }, f: (m: Message) => void) {
  const key = chatKeyOf(chat);
  if (!sentListeners.has(key)) sentListeners.set(key, new Set());
  sentListeners.get(key)!.add(f);
  return () => {
    sentListeners.get(key)?.delete(f);
  };
}
export function announceSent(chat: { kind: string; id: number }, m: Message) {
  sentListeners.get(chatKeyOf(chat))?.forEach((f) => f(m));
}
export const isOpen = (chat: { kind: string; id: number }) => !!sentListeners.get(chatKeyOf(chat))?.size;
