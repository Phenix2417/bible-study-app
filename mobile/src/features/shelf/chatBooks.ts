// What the shelf gives Chat for books (as app.js chatBookDetails / addChatBible): a book's details for its card when
// it's sent, and "Add as Bible" for a book received in chat.
import { router } from 'expo-router';

import { makeCover } from './addBooks';
import { cleanBookTitle } from './booknames';
import { openEbook, looksLikeBible } from './epub';
import { sendBytes } from './store';

const BIBLE_TITLE = /\bbible\b|圣经|聖經|\btestament\b|新约|旧约|新約|舊約/i;
/** A chat file that's a Bible ebook (by what its sender's app read from it, else its name): offered "Add as Bible". */
export const isBibleChatFile = (f: { name: string; type?: string; book?: { title?: string; bible?: boolean } }) =>
  /\.(epub|mobi|azw3?)$/i.test(f.name || '') || /epub|mobipocket/.test(f.type || '')
    ? f.book?.bible ?? BIBLE_TITLE.test(f.book?.title || f.name || '')
    : false;

/** An EPUB/MOBI's title, author, whether it's a Bible, and its cover (a small JPEG), read from its bytes. */
export async function readBookMeta(bytes: Uint8Array): Promise<{ title: string; author: string; bible: boolean; cover: Uint8Array | null }> {
  const book = await openEbook(bytes);
  const cover = book.coverPath ? await makeCover((await book.picture(book.coverPath).catch(() => null))?.bytes || null) : null;
  return { title: cleanBookTitle(book.title || ''), author: book.author || '', bible: looksLikeBible(book), cover };
}

/** For a book being sent in chat: what goes in its upload's address (title, author, bible, and cover — the cover sent
 * first as a picture of its own), so its card shows them. {} when it can't be read. */
export async function chatBookQuery(server: string, bytes: Uint8Array): Promise<Record<string, string>> {
  try {
    const m = await readBookMeta(bytes);
    const out: Record<string, string> = { title: m.title, author: m.author, bible: String(m.bible) };
    if (m.cover) {
      const r = await sendBytes(server, 'POST', `/api/chat-files?${new URLSearchParams({ name: 'cover.jpg', type: 'image/jpeg' })}`, m.cover, 'application/octet-stream').catch(() => null);
      if (r?.file?.id) out.cover = r.file.id;
    }
    return out;
  } catch {
    return {};
  }
}

/** "Add as Bible" for a book received in chat: the add-a-Bible page reads it (and puts it on the shelf when it's added). */
export function addBibleFromChatFile(f: { id: string; name: string; book?: { title?: string; author?: string } }) {
  router.push({ pathname: '/library/add-bible', params: { chat: f.id, name: f.book?.title || f.name, author: f.book?.author || '' } });
}
