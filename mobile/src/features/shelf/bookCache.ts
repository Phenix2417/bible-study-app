// Shelf books' files kept on the phone, so every book on the shelf opens at once — and with no connection. All the
// books in the account are downloaded in the background (keepShelfOffline in store.ts) into the app's documents folder
// (the system doesn't clear it), with their covers. Keyed by the book and its content (sha256, else size), so a
// replaced file is fetched again; a book taken off the shelf is removed (pruneCachedBooks).
import { Directory, File, Paths } from 'expo-file-system';

const dir = () => { const d = new Directory(Paths.document, 'shelf-books'); if (!d.exists) d.create({ intermediates: true }); return d; };
const idPart = (id: string) => id.replace(/[^\w-]/g, '_');
const nameOf = (id: string, version: string) => `${idPart(id)}-${version.replace(/[^\w]/g, '').slice(0, 16)}.bin`;
const coverName = (id: string) => `${idPart(id)}.cover`;

export async function readCachedBook(id: string, version: string): Promise<Uint8Array | null> {
  try {
    const f = new File(dir(), nameOf(id, version));
    if (!f.exists) return null;
    return await f.bytes();
  } catch {
    return null;
  }
}
export async function hasCachedBook(id: string, version: string) {
  try { return new File(dir(), nameOf(id, version)).exists; } catch { return false; }
}
/** Part of a kept book (a PDF is read in parts). */
export async function readCachedRange(id: string, version: string, begin: number, end: number): Promise<Uint8Array> {
  const h = new File(dir(), nameOf(id, version)).open();
  try { h.offset = begin; return await h.readBytes(end - begin); } finally { h.close(); }
}
export async function writeCachedBook(id: string, version: string, bytes: Uint8Array) {
  try {
    const d = dir();
    // (An older copy of this book goes.)
    for (const f of d.list()) if (f instanceof File && f.name.startsWith(`${idPart(id)}-`) && f.name.endsWith('.bin')) f.delete();
    new File(d, nameOf(id, version)).write(bytes);
  } catch {
    /* no room: read from the server next time */
  }
}
export async function readCachedCover(id: string): Promise<Uint8Array | null> {
  try { const f = new File(dir(), coverName(id)); return f.exists ? await f.bytes() : null; } catch { return null; }
}
export async function writeCachedCover(id: string, bytes: Uint8Array) {
  try { new File(dir(), coverName(id)).write(bytes); } catch { /* best effort */ }
}
/** Everything kept for books no longer on the shelf goes. */
export async function pruneCachedBooks(ids: string[]) {
  try {
    const keep = new Set(ids.map(idPart));
    for (const f of dir().list()) {
      if (!(f instanceof File)) continue;
      const id = f.name.replace(/\.cover$/, '').replace(/-[^-]*\.bin$/, '');
      if (!keep.has(id)) f.delete();
    }
  } catch { /* best effort */ }
}
