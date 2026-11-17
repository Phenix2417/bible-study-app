// A shelf book's file kept on the phone after it's first downloaded (the app's cache folder), so it opens at once next
// time — and without a connection. Keyed by the book and its content (sha256, else size), so a replaced file is
// fetched again. The system may clear the cache folder when space runs low; then it's simply downloaded again.
import { Directory, File, Paths } from 'expo-file-system';

const MAX_BOOKS = 30; // (the 30 most recently downloaded are kept)
const dir = () => { const d = new Directory(Paths.cache, 'shelf-books'); if (!d.exists) d.create({ intermediates: true }); return d; };
const nameOf = (id: string, version: string) => `${id.replace(/[^\w-]/g, '_')}-${version.replace(/[^\w]/g, '').slice(0, 16)}.bin`;

export async function readCachedBook(id: string, version: string): Promise<Uint8Array | null> {
  try {
    const f = new File(dir(), nameOf(id, version));
    if (!f.exists) return null;
    return await f.bytes();
  } catch {
    return null;
  }
}
export async function writeCachedBook(id: string, version: string, bytes: Uint8Array) {
  try {
    const d = dir();
    // (Older copies of this book, and the least recently used beyond MAX_BOOKS, go.)
    const files = d.list().filter((x): x is File => x instanceof File);
    for (const f of files) if (f.name.startsWith(`${id.replace(/[^\w-]/g, '_')}-`)) f.delete();
    const rest = files.filter((f) => f.exists).sort((a, b) => (b.modificationTime || 0) - (a.modificationTime || 0));
    for (const f of rest.slice(MAX_BOOKS - 1)) f.delete();
    new File(d, nameOf(id, version)).write(bytes);
  } catch {
    /* no room: read from the server next time */
  }
}
