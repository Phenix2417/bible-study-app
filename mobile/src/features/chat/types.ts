// Chat data as the server sends it (server/app.js: /api/chats, /api/messages/:id, /api/groups/:id/messages).
import type { User } from '../../state/AppState';

export type ChatUser = User;
export type FriendUser = User & { sharing: boolean; sharesWithMe: boolean; unread: number };

/** A Bible verse (or a note on one) shared in chat. */
export type BibleRef = {
  kind?: 'note';
  book: string;
  chapter: number;
  start: number;
  end: number;
  version: string;
  label?: string;
  text: string;
  parts?: { main: [number, string][]; alt?: [number, string][] };
  alt?: { version: string; label?: string; text: string };
};
/** A passage (or a note) from a shelf book shared in chat. */
export type BookRef = {
  kind: 'book' | 'booknote';
  title: string;
  author?: string;
  where?: string;
  chapter: number;
  start: { verse: number; word: number };
  end: { verse: number; word: number };
  text: string;
  sha256: string;
};
export type VerseRef = BibleRef | BookRef;
export const isBookRef = (v: VerseRef | null | undefined): v is BookRef => v?.kind === 'book' || v?.kind === 'booknote';

export type ChatFile = {
  id: string;
  name: string;
  type: string;
  kind: 'image' | 'video' | 'audio' | 'file';
  size: number;
  duration?: number;
  expiresAt?: number;
  expired?: boolean;
  book?: { title?: string; author?: string; cover?: string; bible?: boolean };
};

export type Message = {
  id: number;
  mine: boolean;
  body: string;
  createdAt: number;
  editedAt?: number;
  deleted?: boolean;
  ref?: VerseRef | null;
  file?: ChatFile;
  from?: ChatUser | null;
  /** A private message of mine: whether my friend has read it. */
  read?: boolean;
  /** A group message: who it @mentions (user ids, or 'all'). */
  mentions?: (number | 'all')[];
};
export type MessagesPage = { messages: Message[]; more?: boolean };
/** My own settings for a chat (WeChat's pin, mute, mark unread), and whether I'm @mentioned in what I haven't read. */
export type ChatPrefs = { pinned?: boolean; muted?: boolean; markedUnread?: boolean; mentioned?: boolean };

export type LastMessage = {
  body: string;
  deleted: boolean;
  verse: VerseRef | null;
  file: Pick<ChatFile, 'kind' | 'name' | 'duration'> | null;
  mine: boolean;
  at: number;
  from: ChatUser | null;
};

export type ChatSummary =
  | ({ kind: 'friend'; id: number; user: FriendUser; name: string; unread: number; last: LastMessage | null } & ChatPrefs)
  | ({ kind: 'group'; id: number; name: string; members: number; unread: number; last: LastMessage | null; createdAt?: number; avatar?: string; faces?: Face[] } & ChatPrefs);
/** A group member as its picture shows them (WeChat's grid of members, when the group has no photo of its own). */
export type Face = { name: string; avatar?: string };

export type ChatsPayload = { chats: ChatSummary[]; incoming: ChatUser[]; outgoing: ChatUser[] };

/** A group: its owner (群主, who made it) and notice (群公告). */
export type Group = { id: number; name: string; members: ChatUser[]; ownerId?: number | null; notice?: string; noticeAt?: number | null; avatar?: string };
/** A message found by searching chat history, and the chat it's in. */
export type SearchHit = { chat: ChatTarget; message: Message };

/** What a conversation screen needs to know to open (a route param is "friend-3" or "group-5"). */
export type ChatTarget = { kind: 'friend' | 'group'; id: number; name: string };
export const chatKeyOf = (c: { kind: string; id: number }) => `${c.kind}-${c.id}`;
export function parseChatKey(key: string): { kind: 'friend' | 'group'; id: number } | null {
  const m = /^(friend|group)-(\d+)$/.exec(key || '');
  return m ? { kind: m[1] as 'friend' | 'group', id: Number(m[2]) } : null;
}
export const messagesPath = (c: { kind: string; id: number }) => (c.kind === 'group' ? `/api/groups/${c.id}/messages` : `/api/messages/${c.id}`);
