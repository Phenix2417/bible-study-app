import type { ChatFile, ChatUser, VerseRef } from '../chat/types';

export type Comment = { id: number; user: ChatUser; body: string; createdAt: number; mine: boolean; replyTo?: ChatUser };
export type Post = { kind: 'post'; id: number; user: ChatUser; body: string; createdAt: number; mine: boolean; pending?: number; ref?: VerseRef; files: ChatFile[]; likes: ChatUser[]; liked: boolean; comments: Comment[] };
/** Likes and comments (posts, and the other things in Moments too). */
export type Reactions = { likes: ChatUser[]; liked: boolean; comments: Comment[] };
export type NoteItem = Reactions & { kind: 'note'; id: string; user: ChatUser; createdAt: number; note: { book: string; chapter: number; verseStart: number; verseEnd: number; quote: string; body: string; color: string; version?: string } };
export type PlanItem = Reactions & { kind: 'plan_day' | 'plan_done'; id: string; user: ChatUser; createdAt: number; mine: boolean; data: { plan: number; title: string; done?: number; total: number; template?: string | null } };
export type FeedItem = Post | NoteItem | PlanItem;
