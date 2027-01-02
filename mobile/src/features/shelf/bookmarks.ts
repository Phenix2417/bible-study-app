// Bookmarks in shelf books and PDFs, kept with the account as the web app keeps them: one list for every reader
// (/api/bookmarks), each { id, kind: 'bible' | 'book' | 'pdf', book, chapter, verse / frac, version, label, title,
// createdAt }. The shelf changes only its own kinds ('book', 'pdf'); the Bible's are kept as they are. Before each
// change the list is read again, so a bookmark added elsewhere in the meantime isn't lost.
import { useSyncExternalStore } from 'react';

import type { Api } from '../../lib/api';
import { newId } from '../../lib/bible';
import { toast } from './ui';

export type Bookmark = {
  id: string; kind: 'bible' | 'book' | 'pdf'; book: string; chapter: number; verse?: number | null; frac?: number | null; blk?: number | null; word?: number | null;
  version?: string | null; label: string; title: string; createdAt: number;
};
let list: Bookmark[] | null = null;
const listeners = new Set<() => void>();
const set = (l: Bookmark[]) => { list = l; listeners.forEach((f) => f()); };
export function useBookmarks() {
  return useSyncExternalStore((f) => (listeners.add(f), () => listeners.delete(f)), () => list, () => list);
}
export async function loadBookmarks(api: Api) {
  try { set((await api<{ bookmarks: Bookmark[] }>('GET', '/api/bookmarks')).bookmarks); } catch { if (!list) set([]); }
  return list!;
}
export const bookmarkAt = (kind: Bookmark['kind'], book: string, chapter: number) => (list || []).find((b) => b.kind === kind && b.book === book && b.chapter === chapter);

async function change(api: Api, fn: (l: Bookmark[]) => Bookmark[]) {
  const before = list || [];
  const fresh = await api<{ bookmarks: Bookmark[] }>('GET', '/api/bookmarks').then((r) => r.bookmarks).catch(() => before);
  const next = fn(fresh);
  set(next);
  try { set((await api<{ bookmarks: Bookmark[] }>('PUT', '/api/bookmarks', { bookmarks: next })).bookmarks); }
  catch (e: any) { set(before); toast(e?.message || "Couldn't save the bookmark."); }
}
/** Bookmark the place (one per chapter or page), or take the bookmark off if there is one. */
export async function toggleBookmark(api: Api, place: Omit<Bookmark, 'id' | 'createdAt'>) {
  const had = bookmarkAt(place.kind, place.book, place.chapter);
  await change(api, (l) => (had || l.some((b) => b.kind === place.kind && b.book === place.book && b.chapter === place.chapter)
    ? l.filter((b) => !(b.kind === place.kind && b.book === place.book && b.chapter === place.chapter))
    : [...l, { ...place, id: newId(), createdAt: Date.now() }]));
  toast(had ? 'Bookmark removed' : 'Bookmarked');
}
export async function removeBookmark(api: Api, id: string) {
  await change(api, (l) => l.filter((b) => b.id !== id));
}
