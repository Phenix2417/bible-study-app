// The shelf: the person's books and folders (from /api/library), their covers, the books opened so far and the notes in
// them — kept here while the app is open (and the lists on the phone, so the shelf shows at once next time).
import { fetch as expoFetch } from 'expo/fetch';
import { useSyncExternalStore } from 'react';

import type { Api } from '../../lib/api';
import type { Color } from '../../lib/bible';
import { getJson, getToken, setJson } from '../../lib/storage';
import { dataUri } from './bytes';
import { hasCachedBook, pruneCachedBooks, readCachedBook, readCachedCover, writeCachedBook, writeCachedCover } from './bookCache';
import { openEbook, openText, type Ebook } from './epub';
import { fetchLocal, libraryApi, localBooks, sendLocal, setLocalUser } from './local';

export type Format = 'epub' | 'mobi' | 'pdf' | 'txt';
/** (blk, word: the word at the top of the page) */
export type BookPosition = { chapter: number; frac: number; progress?: number | null; blk?: number | null; word?: number | null };
export type ShelfBook = {
  id: string; title: string; author: string; format: Format; size: number; hasCover: boolean; sha256: string | null;
  position: BookPosition | null; createdAt: number; openedAt: number | null; year: number | null; opens: number; folderId: string | null;
  /** kept on this device only (over 100 MB): see local.ts */
  local?: boolean;
};
export type Folder = { id: string; name: string; createdAt: number };
export type BookNote = {
  id: string; lib: string; chapter: number; start: { verse: number; word: number }; end: { verse: number; word: number };
  color: Color; quote: string; body: string; page?: string; createdAt?: number; updatedAt?: number;
  author?: { id: number; username: string; displayName: string };
  libBook?: { title: string; author: string; format: Format; sha256: string };
};

type State = { books: ShelfBook[] | null; folders: Folder[]; failed: boolean; covers: Record<string, string>; notes: Record<string, BookNote[]>; friendNotes: Record<string, BookNote[]> };
let state: State = { books: null, folders: [], failed: false, covers: {}, notes: {}, friendNotes: {} };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((f) => f()); };
export const getShelf = () => state;
export function useShelf() {
  return useSyncExternalStore((f) => (listeners.add(f), () => listeners.delete(f)), () => state, () => state);
}
let userKey = '';
/** Start on this account: the lists kept on the phone (until the server's arrive). */
export async function startShelf(userId: number) {
  const key = `shelf.${userId}`;
  if (key === userKey) return;
  userKey = key;
  setLocalUser(userId);
  opened.clear();
  openedNow.clear();
  const saved = await getJson<{ books: ShelfBook[] | null; folders: Folder[] }>(key, { books: null, folders: [] });
  if (userKey === key) set({ books: saved.books, folders: saved.folders, covers: {}, notes: {}, friendNotes: {} });
}
const keep = () => { if (userKey) setJson(userKey, { books: state.books, folders: state.folders }); };

/* ----- Talking to the server ----- */
export type Ctx = { api: Api; server: string };

/** A file from the server (a book, a cover) as bytes, with the sign-in token. */
export async function fetchBytes(server: string, path: string): Promise<Uint8Array> {
  const local = await fetchLocal(path); // (a book kept on this device)
  if (local) return local;
  const token = await getToken();
  let res: Awaited<ReturnType<typeof expoFetch>>;
  try {
    res = await expoFetch(server + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  } catch {
    throw Object.assign(new Error("You're offline. Books on your shelf need a connection to open."), { offline: true });
  }
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw Object.assign(new Error(d?.error || `Request failed (${res.status})`), { status: res.status });
  }
  return new Uint8Array(await res.arrayBuffer());
}
/** Send bytes to the server (a cover, a Bible book's verses). */
export async function sendBytes(server: string, method: 'PUT' | 'POST', path: string, bytes: Uint8Array, type = 'application/octet-stream') {
  if (await sendLocal(path, bytes)) return { ok: true }; // (a book kept on this device)
  const token = await getToken();
  const res = await expoFetch(server + path, { method, headers: { 'Content-Type': type, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: bytes as any });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(d?.error || `Request failed (${res.status})`), { status: res.status });
  return d;
}

export async function loadLibrary({ api, server }: Ctx) {
  try {
    const [{ books: inAccount }, { folders }, here] = await Promise.all([api<{ books: ShelfBook[] }>('GET', '/api/library'), api<{ folders: Folder[] }>('GET', '/api/library-folders'), localBooks()]);
    // (and those kept on this device only)
    const books = [...inAccount, ...(here as ShelfBook[])];
    set({ books, folders, failed: false });
    keep();
    keepShelfOffline(server, books).catch(() => {});
    return books;
  } catch (e) {
    const here = (await localBooks()) as ShelfBook[];
    if (here.length) set({ books: [...(state.books || []).filter((b) => !b.local), ...here] });
    set({ failed: true });
    throw e;
  }
}
export function patchBook(id: string, patch: Partial<ShelfBook>) {
  if (!state.books) return;
  set({ books: state.books.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  keep();
}
export function putBook(book: ShelfBook) {
  set({ books: [book, ...(state.books || []).filter((b) => b.id !== book.id)] });
  keep();
}
export function dropBook(id: string) {
  set({ books: (state.books || []).filter((b) => b.id !== id) });
  opened.delete(id);
  openedNow.delete(id);
  keep();
}
export function setFolders(folders: Folder[]) {
  set({ folders });
  keep();
}
export const bookById = (id: string) => (state.books || []).find((b) => b.id === id) || null;
export const folderOf = (b: ShelfBook) => (b.folderId && state.folders.some((f) => f.id === b.folderId) ? b.folderId : null);

/** A book's cover, as an image address (loaded once). */
const coverLoads = new Map<string, Promise<void>>();
export function loadCover(server: string, b: ShelfBook) {
  if (!b.hasCover || state.covers[b.id] || coverLoads.has(b.id)) return;
  // (kept on the device with the book: bookCache.ts)
  const bytes = async () => {
    if (b.local) return fetchBytes(server, `/api/library/${b.id}/cover`);
    const kept = await readCachedCover(b.id);
    if (kept) return kept;
    const u8 = await fetchBytes(server, `/api/library/${b.id}/cover`);
    writeCachedCover(b.id, u8);
    return u8;
  };
  const p = bytes()
    .then((u8) => set({ covers: { ...state.covers, [b.id]: dataUri(u8) } }))
    .catch(() => {})
    .finally(() => coverLoads.delete(b.id));
  coverLoads.set(b.id, p);
}
export function forgetCover(id: string) {
  const covers = { ...state.covers };
  delete covers[id];
  set({ covers });
}

/** A shelf EPUB, MOBI or text, opened once and kept while the app is open. */
const opened = new Map<string, Promise<Ebook>>();
const openedNow = new Map<string, Ebook>();
/** A book already opened (its chapters' names, say), without opening it. */
export const openedBook = (id: string) => openedNow.get(id) || null;
export function openShelfBook(server: string, b: ShelfBook): Promise<Ebook> {
  let p = opened.get(b.id);
  if (!p) {
    // (Kept on this device after the first download — bookCache.ts — so it opens at once next time, and offline.)
    const version = fileVersion(b);
    const bytes = async () => {
      if (b.local) return fetchBytes(server, `/api/library/${b.id}/file`);
      const kept = await readCachedBook(b.id, version);
      if (kept) return kept;
      const u8 = await fetchBytes(server, `/api/library/${b.id}/file`);
      writeCachedBook(b.id, version, u8);
      return u8;
    };
    // (The last few books opened are kept ready, no more: each holds its whole file.)
    for (const id of [...opened.keys()].slice(0, Math.max(0, opened.size - 2))) { opened.delete(id); openedNow.delete(id); }
    p = bytes().then((u8) => (b.format === 'txt' ? openText(u8, b.title) : openEbook(u8)))
      .then((e) => { openedNow.set(b.id, e); return e; });
    opened.set(b.id, p);
    p.catch(() => opened.delete(b.id));
  }
  return p;
}
/** A shelf book's file version (what its kept copy is keyed by). */
export const fileVersion = (b: Pick<ShelfBook, 'sha256' | 'size'>) => b.sha256 || `s${b.size}`;

/* ----- Every book in the account kept on the device (bookCache.ts), for reading with no connection ----- */
type ShelfOffline = { kept: number; total: number; running: boolean };
let offline: ShelfOffline = { kept: 0, total: 0, running: false };
const offlineListeners = new Set<() => void>();
const setOffline = (p: Partial<ShelfOffline>) => { offline = { ...offline, ...p }; offlineListeners.forEach((f) => f()); };
export const shelfOffline = () => offline;
export const useShelfOffline = () => useSyncExternalStore((f) => (offlineListeners.add(f), () => offlineListeners.delete(f)), () => offline, () => offline);
let keeping = false;
/** Download every book (and cover) not kept yet, one at a time; stops when the server can't be reached. */
async function keepShelfOffline(server: string, books: ShelfBook[]) {
  if (keeping) return;
  keeping = true;
  try {
    const inAccount = books.filter((b) => !b.local);
    await pruneCachedBooks(inAccount.map((b) => b.id));
    const missing: ShelfBook[] = [];
    for (const b of inAccount) if (!(await hasCachedBook(b.id, fileVersion(b)))) missing.push(b);
    setOffline({ total: inAccount.length, kept: inAccount.length - missing.length, running: missing.length > 0 });
    for (const b of missing) {
      if (!bookById(b.id)) continue; // (taken off meanwhile)
      try {
        await writeCachedBook(b.id, fileVersion(b), await fetchBytes(server, `/api/library/${b.id}/file`));
        if (b.hasCover && !(await readCachedCover(b.id))) writeCachedCover(b.id, await fetchBytes(server, `/api/library/${b.id}/cover`)).catch(() => {});
      } catch (e: any) {
        if (e?.offline || !e?.status || e.status >= 500) return; // (no connection: next time)
        continue;
      }
      setOffline({ kept: offline.kept + 1 });
    }
  } finally {
    keeping = false;
    setOffline({ running: false });
  }
}
export const shelfOpenError = (e: any) =>
  e?.offline ? "You're offline. Books on your shelf need a connection to open." : `This book couldn't be opened (${e?.message || e}).`;

/* ----- Notes in books ----- */
export async function loadBookNotes(ctx: Ctx, id: string) {
  const api = libraryApi(ctx.api);
  try {
    const { notes } = await api<{ notes: BookNote[] }>('GET', `/api/library/${id}/notes`);
    set({ notes: { ...state.notes, [id]: notes } });
    if (userKey) setJson(`${userKey}.notes.${id}`, { notes }); // (kept on the device, for reading offline)
    return notes;
  } catch {
    if (state.notes[id]) return state.notes[id];
    const kept = userKey ? (await getJson<{ notes: BookNote[] }>(`${userKey}.notes.${id}`, { notes: [] })).notes : [];
    if (kept.length) set({ notes: { ...state.notes, [id]: kept } });
    return kept;
  }
}
/** Friends' notes in their copies of this book (the same file). */
export async function loadFriendBookNotes({ api }: Ctx, id: string) {
  if (id.startsWith('local-')) return; // (a book kept on this device: in no one else's account)
  try {
    const { notes } = await api<{ notes: BookNote[] }>('GET', `/api/friends/library-notes?lib=${encodeURIComponent(id)}`);
    // (Only when they changed: an open book is redrawn only then.)
    if (JSON.stringify(notes) !== JSON.stringify(state.friendNotes[id] || null)) set({ friendNotes: { ...state.friendNotes, [id]: notes } });
  } catch {
    /* offline: as before */
  }
}
export async function saveBookNote(ctx: Ctx, n: BookNote) {
  const api = libraryApi(ctx.api);
  const now = Date.now();
  const note = { ...n, updatedAt: now, createdAt: n.createdAt ?? now };
  set({ notes: { ...state.notes, [n.lib]: [...(state.notes[n.lib] || []).filter((x) => x.id !== n.id), note] } });
  const { author, libBook, ...body } = note;
  await api('PUT', `/api/library-notes/${n.id}`, body);
}
export async function deleteBookNote(ctx: Ctx, n: BookNote) {
  const api = libraryApi(ctx.api);
  set({ notes: { ...state.notes, [n.lib]: (state.notes[n.lib] || []).filter((x) => x.id !== n.id) } });
  await api('DELETE', `/api/library-notes/${n.id}`);
}

/* ----- Sorting the shelf (kept on this phone) ----- */
export type SortKey = 'recent' | 'name' | 'author' | 'year' | 'progress' | 'opens' | 'added' | 'size' | 'format';
export const SHELF_SORTS: [SortKey, string, (b: ShelfBook) => string | number | null, boolean, [string, string]][] = [
  ['recent', 'Recently opened', (b) => Math.max(b.openedAt || 0, b.createdAt || 0), true, ['Oldest first', 'Latest first']],
  ['name', 'Name', (b) => b.title.toLocaleLowerCase(), false, ['A–Z', 'Z–A']],
  ['author', 'Author', (b) => (b.author || '').toLocaleLowerCase() || null, false, ['A–Z', 'Z–A']],
  ['year', 'Year', (b) => b.year ?? null, true, ['Oldest first', 'Newest first']],
  ['progress', 'Progress', (b) => b.position?.progress ?? null, true, ['Least read first', 'Most read first']],
  ['opens', 'Times opened', (b) => b.opens || 0, true, ['Least opened first', 'Most opened first']],
  ['added', 'Date added', (b) => b.createdAt || 0, true, ['Oldest first', 'Latest first']],
  ['size', 'Size', (b) => b.size || 0, true, ['Smallest first', 'Largest first']],
  ['format', 'Format', (b) => b.format, false, ['A–Z', 'Z–A']],
];
export function sortShelf(books: ShelfBook[], sort: { key: SortKey; desc?: boolean }) {
  const s = SHELF_SORTS.find((x) => x[0] === sort.key) || SHELF_SORTS[0];
  const desc = sort.desc ?? s[3];
  const byName = (a: ShelfBook, b: ShelfBook) => a.title.localeCompare(b.title, undefined, { numeric: true });
  return [...books].sort((a, b) => {
    const x = s[2](a), y = s[2](b);
    if (x == null || y == null) return Number(x == null) - Number(y == null) || byName(a, b);
    const c = typeof x === 'string' ? x.localeCompare(String(y), undefined, { numeric: true }) : x - (y as number);
    return (desc ? -c : c) || byName(a, b);
  });
}
export const byFolderName = (a: Folder, b: Folder) => a.name.localeCompare(b.name, undefined, { numeric: true });
export const bookProgress = (b: ShelfBook) => (b.position?.progress != null ? Math.round(b.position.progress * 100) : null);
export const yearOf = (date?: string | null) => { const m = /\b(1\d{3}|2[01]\d{2})\b/.exec(String(date || '')); return m ? Number(m[1]) : null; };
export const isEbook = (b: Pick<ShelfBook, 'format'>) => b.format === 'epub' || b.format === 'mobi';
