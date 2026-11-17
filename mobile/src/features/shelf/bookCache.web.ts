// A shelf book's file kept in the browser after it's first downloaded (Cache Storage), so it opens at once next time —
// and offline. Keyed by the book and its content (sha256, else size); the 30 most recently opened are kept.
const NAME = 'shelf-books-v1';
const MAX_BOOKS = 30;
const urlOf = (id: string, version: string) => `/__shelf-book/${encodeURIComponent(id)}/${encodeURIComponent(version)}`;
const open = () => (typeof caches !== 'undefined' ? caches.open(NAME) : Promise.reject(new Error('no cache')));

export async function readCachedBook(id: string, version: string): Promise<Uint8Array | null> {
  try {
    const c = await open();
    const res = await c.match(urlOf(id, version));
    if (!res) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    // (put back: kept as recently used)
    c.put(urlOf(id, version), new Response(new Blob([bytes as BlobPart]), { headers: { 'x-used': String(Date.now()) } })).catch(() => {});
    return bytes;
  } catch {
    return null;
  }
}
export async function writeCachedBook(id: string, version: string, bytes: Uint8Array) {
  try {
    const c = await open();
    const keys = await c.keys();
    const prefix = `/__shelf-book/${encodeURIComponent(id)}/`;
    await Promise.all(keys.filter((k) => new URL(k.url).pathname.startsWith(prefix)).map((k) => c.delete(k)));
    const rest = await Promise.all(keys.filter((k) => !new URL(k.url).pathname.startsWith(prefix)).map(async (k) => ({ k, used: Number((await c.match(k))?.headers.get('x-used')) || 0 })));
    rest.sort((a, b) => b.used - a.used);
    await Promise.all(rest.slice(MAX_BOOKS - 1).map((x) => c.delete(x.k)));
    await c.put(urlOf(id, version), new Response(new Blob([bytes as BlobPart]), { headers: { 'x-used': String(Date.now()) } }));
  } catch {
    /* no room, or a private window: from the server next time */
  }
}
