// Books kept on this device only (as the web app's localLibrary): a file over the 100 MB the server takes stays here —
// on a phone in the app's documents folder (expo-file-system), in a browser in IndexedDB (the same store the web app
// uses: `bs-local-<user>`, so a book kept there by the web app shows here too). They're on the shelf like the others,
// marked as on this device; their notes are kept here as well.
//
// The shelf's requests about such a book (ids `local-…`) are answered here as the server would answer them:
// libraryApi(api) wraps the API for the shelf, fetchLocal() serves a book's file or cover.
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import type { Api } from '../../lib/api';
import { newId } from '../../lib/bible';

export type LocalBook = {
  id: string; local: true; title: string; author: string; format: 'epub' | 'mobi' | 'pdf' | 'txt'; size: number; sha256: string | null;
  hasCover: boolean; position: { chapter: number; frac: number; progress?: number | null } | null; createdAt: number; openedAt: number | null;
  year: number | null; opens: number; folderId: string | null;
};
type Note = { id: string; lib: string; [k: string]: unknown };

export const isLocalId = (id: string) => /^local-/.test(String(id || ''));
let user = 0;
export const setLocalUser = (id: number) => { user = id; db = null; };
const web = Platform.OS === 'web';

/* ----- Where they're kept ----- */
// Browser: IndexedDB, stores 'books' (by id), 'files' (the book's Blob by id, its cover by `<id>.cover`), 'notes'.
let db: Promise<IDBDatabase> | null = null;
function idbStore(name: 'books' | 'files' | 'notes', mode: IDBTransactionMode = 'readonly') {
  db ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(`bs-local-${user}`, 1);
    req.onupgradeneeded = () => { const d = req.result; d.createObjectStore('books', { keyPath: 'id' }); d.createObjectStore('files'); d.createObjectStore('notes', { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return db.then((d) => d.transaction(name, mode).objectStore(name));
}
const idb = <T>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

// Phone: <documents>/shelf-local/<user>/ with books.json, notes.json, and each book's file and cover.
const folder = () => { const d = new Directory(Paths.document, 'shelf-local', String(user)); if (!d.exists) d.create({ intermediates: true }); return d; };
const jsonFile = (name: string) => new File(folder(), name);
async function readJson<T>(name: string, fallback: T): Promise<T> {
  const f = jsonFile(name);
  if (!f.exists) return fallback;
  try { return JSON.parse(await f.text()) as T; } catch { return fallback; }
}
async function writeJson(name: string, v: unknown) { jsonFile(name).write(JSON.stringify(v)); }
const fileOf = (id: string) => new File(folder(), id.replace(/[^\w-]/g, ''));
const coverOf = (id: string) => new File(folder(), `${id.replace(/[^\w-]/g, '')}.cover`);

/* ----- Books ----- */
export async function localBooks(): Promise<LocalBook[]> {
  if (!user) return [];
  try {
    if (web) return (await idb((await idbStore('books')).getAll())) as LocalBook[];
    return await readJson<LocalBook[]>('books.json', []);
  } catch { return []; }
}
async function putLocal(b: LocalBook) {
  if (web) { await idb((await idbStore('books', 'readwrite')).put(b)); return; }
  await writeJson('books.json', [...(await localBooks()).filter((x) => x.id !== b.id), b]);
}
export async function localBook(id: string) { return (await localBooks()).find((b) => b.id === id) || null; }

/** Keep a book on this device. source: its bytes, or (on a phone) the picked file to copy. */
export async function addLocalBook(meta: Pick<LocalBook, 'title' | 'author' | 'format' | 'size' | 'sha256' | 'year'>, source: { bytes?: Uint8Array; uri?: string }, cover: Uint8Array | null) {
  const id = `local-${newId().slice(0, 10)}`, now = Date.now();
  if (web) {
    (navigator as any).storage?.persist?.().catch(() => {}); // (ask the browser not to clear it when space runs low)
    const files = await idbStore('files', 'readwrite');
    await idb(files.put(new Blob([source.bytes as any]), id));
    if (cover) await idb((await idbStore('files', 'readwrite')).put(new Blob([cover as any]), `${id}.cover`));
  } else {
    const dest = fileOf(id);
    if (source.uri) await new File(source.uri).copy(dest);
    else dest.write(source.bytes!);
    if (cover) coverOf(id).write(cover);
  }
  const book: LocalBook = { id, local: true, ...meta, hasCover: !!cover, position: null, createdAt: now, openedAt: null, opens: 0, folderId: null };
  await putLocal(book);
  return book;
}

/** The whole file of a book kept here. */
export async function localBookBytes(id: string): Promise<Uint8Array> {
  if (web) {
    const blob = await idb((await idbStore('files')).get(id)) as Blob | undefined;
    if (!blob) throw new Error('The book file is missing');
    return new Uint8Array(await blob.arrayBuffer());
  }
  const f = fileOf(id);
  if (!f.exists) throw new Error('The book file is missing');
  return f.bytes();
}
/** Bytes begin…end of a book kept here (PDF.js reads a PDF in parts). */
export async function readLocalRange(id: string, begin: number, end: number): Promise<Uint8Array> {
  if (web) {
    const blob = await idb((await idbStore('files')).get(id)) as Blob | undefined;
    if (!blob) throw new Error('The book file is missing');
    return new Uint8Array(await blob.slice(begin, end).arrayBuffer());
  }
  const h = fileOf(id).open();
  try { h.offset = begin; return await h.readBytes(end - begin); } finally { h.close(); }
}
async function localCoverBytes(id: string): Promise<Uint8Array | null> {
  if (web) { const blob = await idb((await idbStore('files')).get(`${id}.cover`)) as Blob | undefined; return blob ? new Uint8Array(await blob.arrayBuffer()) : null; }
  const f = coverOf(id);
  return f.exists ? f.bytes() : null;
}

/* ----- Notes in them ----- */
async function localNotes(): Promise<Note[]> {
  try {
    if (web) return (await idb((await idbStore('notes')).getAll())) as Note[];
    return await readJson<Note[]>('notes.json', []);
  } catch { return []; }
}
async function putNote(n: Note) {
  if (web) { await idb((await idbStore('notes', 'readwrite')).put(n)); return; }
  await writeJson('notes.json', [...(await localNotes()).filter((x) => x.id !== n.id), n]);
}
async function dropNotes(test: (n: Note) => boolean) {
  const all = await localNotes();
  if (web) { for (const n of all.filter(test)) await idb((await idbStore('notes', 'readwrite')).delete(n.id)); return; }
  await writeJson('notes.json', all.filter((n) => !test(n)));
}

/* ----- Answering the shelf's requests about them, as the server would ----- */
class LocalError extends Error { constructor(message: string, public status: number) { super(message); } }

/** The answer to a request about a book kept here; undefined when it isn't about one (it goes to the server). */
export async function localLibrary(method: string, path: string, body?: any): Promise<any | undefined> {
  const m = /^\/api\/(library|library-notes)\/([\w-]+)(?:\/(file|cover|notes|link))?$/.exec(String(path).split('?')[0]);
  if (!m) return undefined;
  const [, kind, id, part] = m;
  if (kind === 'library-notes') {
    if (method === 'PUT' && isLocalId(body?.lib)) { await putNote({ ...body, id }); return { note: { ...body, id } }; }
    if (method === 'DELETE' && (await localNotes()).some((n) => n.id === id)) { await dropNotes((n) => n.id === id); return { ok: true }; }
    return undefined;
  }
  if (!isLocalId(id)) return undefined;
  const book = await localBook(id);
  if (!book) throw new LocalError('Book not found', 404);
  if (part === 'notes') return { notes: (await localNotes()).filter((n) => n.lib === id) };
  if (part === 'file' || part === 'cover' || part === 'link') throw new LocalError('Not here', 400);
  if (method === 'PUT') {
    const b = body || {};
    const next: LocalBook = { ...book, ...(b.title ? { title: String(b.title).trim().slice(0, 200) || book.title } : {}), ...(b.position ? { position: b.position, openedAt: Date.now() } : {}),
      ...('year' in b ? { year: b.year } : {}), ...(b.opened ? { opens: (book.opens || 0) + 1, openedAt: Date.now() } : {}), ...('folder' in b ? { folderId: b.folder } : {}) };
    await putLocal(next);
    return { book: next };
  }
  if (method === 'DELETE') {
    if (web) { const files = await idbStore('files', 'readwrite'); await idb(files.delete(id)); await idb((await idbStore('files', 'readwrite')).delete(`${id}.cover`)); await idb((await idbStore('books', 'readwrite')).delete(id)); }
    else { for (const f of [fileOf(id), coverOf(id)]) if (f.exists) f.delete(); await writeJson('books.json', (await localBooks()).filter((x) => x.id !== id)); }
    await dropNotes((n) => n.lib === id);
    return { ok: true };
  }
  return { book };
}
/** The shelf's API: requests about books kept here are answered here, the rest go to the server. */
export function libraryApi(api: Api): Api {
  return (async (method: string, path: string, body?: unknown) => {
    const local = await localLibrary(method, path, body);
    return local === undefined ? api(method, path, body) : local;
  }) as Api;
}
/** A book kept here's file or cover (fetchBytes's answer for one); undefined when the path isn't about one. */
export async function fetchLocal(path: string): Promise<Uint8Array | undefined> {
  const m = /^\/api\/library\/(local-[\w-]+)\/(file|cover)$/.exec(path);
  if (!m) return undefined;
  if (m[2] === 'file') return localBookBytes(m[1]);
  const c = await localCoverBytes(m[1]);
  if (!c) throw new LocalError('No cover', 404);
  return c;
}
/** A new cover for a book kept here (sendBytes's job for one); false when it isn't one. */
export async function sendLocal(path: string, bytes: Uint8Array): Promise<boolean> {
  const m = /^\/api\/library\/(local-[\w-]+)\/cover$/.exec(path);
  if (!m) return false;
  const book = await localBook(m[1]);
  if (!book) throw new LocalError('Book not found', 404);
  if (web) await idb((await idbStore('files', 'readwrite')).put(new Blob([bytes as any]), `${m[1]}.cover`));
  else coverOf(m[1]).write(bytes);
  await putLocal({ ...book, hasCover: true });
  return true;
}
