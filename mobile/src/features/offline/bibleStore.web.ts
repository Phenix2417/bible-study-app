// Whole Bible books kept in the browser (Cache Storage), for reading with no connection. See bibleStore.ts.
import type { Verse } from '../../lib/bible';

const NAME = 'bibles-offline-v1';
const urlOf = (version: string, book: string) => `/__bible/${encodeURIComponent(version)}/${encodeURIComponent(book)}`;
const open = () => (typeof caches !== 'undefined' ? caches.open(NAME) : Promise.reject(new Error('no cache')));

export async function readBibleBook(version: string, book: string): Promise<Verse[][] | null> {
  try {
    const res = await (await open()).match(urlOf(version, book));
    if (!res) return null;
    const v = await res.json();
    return Array.isArray(v) && v.length ? v : null;
  } catch {
    return null;
  }
}
export async function writeBibleBook(version: string, book: string, chapters: Verse[][]) {
  try {
    await (await open()).put(urlOf(version, book), new Response(JSON.stringify(chapters), { headers: { 'Content-Type': 'application/json' } }));
  } catch {
    /* no room, or a private window */
  }
}
export async function keptBibleBooks(version: string): Promise<Set<string>> {
  try {
    const prefix = `/__bible/${encodeURIComponent(version)}/`;
    const keys = await (await open()).keys();
    return new Set(keys.map((k) => new URL(k.url).pathname).filter((p) => p.startsWith(prefix)).map((p) => decodeURIComponent(p.slice(prefix.length))));
  } catch {
    return new Set();
  }
}
export async function forgetBibleVersion(version: string) {
  try {
    const c = await open();
    const prefix = `/__bible/${encodeURIComponent(version)}/`;
    await Promise.all((await c.keys()).filter((k) => new URL(k.url).pathname.startsWith(prefix)).map((k) => c.delete(k)));
  } catch { /* best effort */ }
}
