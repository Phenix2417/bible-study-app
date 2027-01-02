// Keeping whole Bibles on the phone, so they read with no connection (and with no server at all). While the server can
// be reached, every book of the versions in use — the WEB, the one being read, the parallel one, any opened before and
// the person's own — is downloaded in the background, one book at a time, and kept (bibleStore). Reading looks there
// first (deviceBook), so a kept chapter never waits for the network.
import { useSyncExternalStore } from 'react';
import { BOOKS, type Book, type Verse } from '../../lib/bible';
import { getValue, setJson } from '../../lib/storage';
import { forgetBibleVersion, keptBibleBooks, readBibleBook, writeBibleBook } from './bibleStore';

type Api = <T = any>(method: string, path: string, body?: unknown) => Promise<T>;

/* ----- Books read from the device (a few kept in memory) ----- */
const memory = new Map<string, Promise<Verse[][] | null>>();
export function deviceBook(version: string, book: string): Promise<Verse[][] | null> {
  const k = `${version}/${book}`;
  let p = memory.get(k);
  if (!p) {
    p = readBibleBook(version, book);
    memory.set(k, p);
    if (memory.size > 12) memory.delete(memory.keys().next().value!);
  }
  return p;
}
export async function keepBibleBook(version: string, book: string, chapters: Verse[][]) {
  memory.set(`${version}/${book}`, Promise.resolve(chapters.length ? chapters : null));
  await writeBibleBook(version, book, chapters);
}
/** A version's kept books thrown away (deleted, or replaced by a new upload). */
export async function forgetBible(version: string) {
  for (const k of [...memory.keys()]) if (k.startsWith(`${version}/`)) memory.delete(k);
  state = { ...state, done: { ...state.done, [version]: 0 } };
  emit();
  await forgetBibleVersion(version);
}

/* ----- Which versions: those in use ----- */
const USED = 'bibles.used';
let used: string[] | null = null;
export async function noteBibleUsed(version: string) {
  used ??= await getValue<string[]>(USED, []).then((x) => (Array.isArray(x) ? x : []));
  if (used!.includes(version)) return;
  used = [...used!, version];
  setJson(USED, used);
  wake?.();
}
export async function usedBibles() {
  used ??= await getValue<string[]>(USED, []).then((x) => (Array.isArray(x) ? x : []));
  return used!;
}

/* ----- Progress (shown in the Bible's ⋯ menu) ----- */
type Status = { done: Record<string, number>; total: Record<string, number>; versions: string[]; running: boolean };
let state: Status = { done: {}, total: {}, versions: [], running: false };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());
export const useBibleOffline = () => useSyncExternalStore((f) => (listeners.add(f), () => listeners.delete(f)), () => state, () => state);
/** Whether every book of a version is kept (a Catholic Bible has more than the usual 66). */
export const bibleKept = (v: string) => (state.done[v] || 0) >= (state.total[v] || BOOKS.length);
export const bibleOffline = () => state;

/* ----- The download ----- */
let wake: (() => void) | null = null;
let running = false;
let again = false;
/**
 * Download what's missing of these versions. Stops at the first failure to reach the server (tried again on the next
 * call: the app calls this when it starts, comes back to the front and goes online).
 */
export async function keepBiblesOffline(opts: { server: string; api: Api; versions: () => Promise<string[]>; books: (version: string) => Book[] }) {
  wake = () => keepBiblesOffline(opts);
  if (running) { again = true; return; }
  running = true;
  state = { ...state, running: true };
  emit();
  try {
    do {
      again = false;
      const versions = [...new Set(await opts.versions())];
      state = { ...state, versions };
      for (const v of versions) {
        const have = await keptBibleBooks(v);
        const books = opts.books(v);
        state = { ...state, done: { ...state.done, [v]: have.size }, total: { ...state.total, [v]: books.length } };
        emit();
        for (const b of books) {
          if (have.has(b.id)) continue;
          let chapters: Verse[][];
          try {
            if (v === 'web') {
              const r = await fetch(`${opts.server}/bible/${b.id}.json`);
              if (!r.ok) throw Object.assign(new Error(String(r.status)), { status: r.status });
              chapters = await r.json();
            } else {
              chapters = (await opts.api<{ chapters: Verse[][] }>('GET', `/api/bible/${encodeURIComponent(v)}/${b.id}`)).chapters;
            }
          } catch (e: any) {
            if (e?.status === 404) chapters = []; // (this version has no such book: kept as empty, not asked again)
            else return; // (the server can't be reached: next time)
          }
          await keepBibleBook(v, b.id, chapters);
          have.add(b.id);
          state = { ...state, done: { ...state.done, [v]: have.size } };
          emit();
        }
      }
    } while (again);
  } finally {
    running = false;
    state = { ...state, running: false };
    emit();
  }
}
