// Shelf books' files kept in the browser (Cache Storage), so every book on the shelf opens at once — and offline. See
// bookCache.ts.
const NAME = 'shelf-books-v1';
const urlOf = (id: string, version: string) => `/__shelf-book/${encodeURIComponent(id)}/${encodeURIComponent(version)}`;
const coverUrl = (id: string) => `/__shelf-cover/${encodeURIComponent(id)}`;
const open = () => (typeof caches !== 'undefined' ? caches.open(NAME) : Promise.reject(new Error('no cache')));
const put = async (url: string, bytes: Uint8Array) => (await open()).put(url, new Response(new Blob([bytes as BlobPart])));

export async function readCachedBook(id: string, version: string): Promise<Uint8Array | null> {
  try {
    const res = await (await open()).match(urlOf(id, version));
    return res ? new Uint8Array(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
}
export async function hasCachedBook(id: string, version: string) {
  try { return !!(await (await open()).match(urlOf(id, version))); } catch { return false; }
}
export async function readCachedRange(id: string, version: string, begin: number, end: number): Promise<Uint8Array> {
  const bytes = await readCachedBook(id, version);
  if (!bytes) throw new Error('The book file is missing');
  return bytes.slice(begin, end);
}
export async function writeCachedBook(id: string, version: string, bytes: Uint8Array) {
  try {
    const c = await open();
    const prefix = `/__shelf-book/${encodeURIComponent(id)}/`;
    await Promise.all((await c.keys()).filter((k) => new URL(k.url).pathname.startsWith(prefix)).map((k) => c.delete(k)));
    await put(urlOf(id, version), bytes);
  } catch {
    /* no room, or a private window: from the server next time */
  }
}
export async function readCachedCover(id: string): Promise<Uint8Array | null> {
  try { const res = await (await open()).match(coverUrl(id)); return res ? new Uint8Array(await res.arrayBuffer()) : null; } catch { return null; }
}
export async function writeCachedCover(id: string, bytes: Uint8Array) {
  try { await put(coverUrl(id), bytes); } catch { /* best effort */ }
}
export async function pruneCachedBooks(ids: string[]) {
  try {
    const keep = new Set(ids);
    const c = await open();
    await Promise.all((await c.keys()).map((k) => {
      const m = new URL(k.url).pathname.match(/^\/__shelf-(?:book|cover)\/([^/]+)/);
      return m && !keep.has(decodeURIComponent(m[1])) ? c.delete(k) : null;
    }));
  } catch { /* best effort */ }
}
