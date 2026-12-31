// Whole Bible books kept on the phone, for reading with no connection (the app's documents folder, which the system
// doesn't clear). One file per version and book: [[verse, para?], ...] per chapter, as /bible/<book>.json.
import { Directory, File, Paths } from 'expo-file-system';
import type { Verse } from '../../lib/bible';

const safe = (s: string) => s.replace(/[^\w-]/g, '_');
const root = () => new Directory(Paths.document, 'bibles');
const dirOf = (version: string, make = false) => {
  const d = new Directory(root(), safe(version));
  if (make && !d.exists) d.create({ intermediates: true });
  return d;
};

export async function readBibleBook(version: string, book: string): Promise<Verse[][] | null> {
  try {
    const f = new File(dirOf(version), `${safe(book)}.json`);
    if (!f.exists) return null;
    const v = JSON.parse(await f.text());
    return Array.isArray(v) && v.length ? v : null;
  } catch {
    return null;
  }
}
export async function writeBibleBook(version: string, book: string, chapters: Verse[][]) {
  try {
    new File(dirOf(version, true), `${safe(book)}.json`).write(JSON.stringify(chapters));
  } catch {
    /* no room: read from the server */
  }
}
/** The books of a version kept on the phone. */
export async function keptBibleBooks(version: string): Promise<Set<string>> {
  try {
    const d = dirOf(version);
    if (!d.exists) return new Set();
    return new Set(d.list().filter((x): x is File => x instanceof File && x.name.endsWith('.json')).map((f) => f.name.slice(0, -5)));
  } catch {
    return new Set();
  }
}
export async function forgetBibleVersion(version: string) {
  try { const d = dirOf(version); if (d.exists) d.delete(); } catch { /* best effort */ }
}
