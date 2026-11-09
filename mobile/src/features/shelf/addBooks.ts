// Adding books to the shelf (as app.js addBooks / addOneBook): the phone's file picker (files on the phone, iCloud,
// Google Drive, Dropbox…); each book's title, author, year and cover read from it; the same file already on the shelf
// (by fingerprint) isn't sent again; then it's uploaded into the account.
import * as DocumentPicker from 'expo-document-picker';
import { File, UploadType } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';

import { getToken } from '../../lib/storage';
import { t } from '../../lib/i18n';
import { cleanBookTitle } from './booknames';
import { dataUri, fingerprint, fromBase64, imageType } from './bytes';
import { openEbook } from './epub';
import { addLocalBook, localBooks } from './local';
import { pdfDetails, pdfDetailsOnShelf } from './pdfTools';
import { putBook, sendBytes, yearOf, type Ctx, type Format, type ShelfBook } from './store';

export const SHELF_MAX = 100 * 1024 * 1024;
export const BOOK_TYPES = ['application/epub+zip', 'application/x-mobipocket-ebook', 'application/pdf', 'text/plain', 'application/octet-stream', '*/*'];

export type Picked = { name: string; size?: number; mimeType?: string; uri: string; file?: globalThis.File };

export const formatOf = (f: { name: string; mimeType?: string }): Format | null => {
  const ext = f.name.split('.').pop()!.toLowerCase();
  return ({ epub: 'epub', mobi: 'mobi', azw3: 'mobi', azw: 'mobi', pdf: 'pdf', txt: 'txt' } as Record<string, Format>)[ext]
    || ({ 'application/epub+zip': 'epub', 'application/x-mobipocket-ebook': 'mobi', 'application/pdf': 'pdf', 'text/plain': 'txt' } as Record<string, Format>)[f.mimeType || '']
    || null;
};

/** The file picker; resolves to the files chosen (none if cancelled). */
export async function pickBooks(): Promise<Picked[]> {
  const r = await DocumentPicker.getDocumentAsync({
    multiple: true,
    copyToCacheDirectory: true,
    // (Phones don't all know the ebook types: anything is offered, and what isn't a book is said so.)
    type: Platform.OS === 'web' ? '.epub,.mobi,.azw3,.pdf,.txt,application/epub+zip,application/x-mobipocket-ebook,application/pdf,text/plain' : '*/*',
  });
  if (r.canceled) return [];
  return r.assets.map((a) => ({ name: a.name, size: a.size, mimeType: a.mimeType, uri: a.uri, file: (a as any).file }));
}

export async function readPicked(f: Picked): Promise<Uint8Array> {
  if (f.file) return new Uint8Array(await f.file.arrayBuffer());
  if (Platform.OS === 'web') return new Uint8Array(await (await fetch(f.uri)).arrayBuffer());
  return new File(f.uri).bytes();
}

/** A small JPEG for the shelf (360 px wide), or the picture itself when it can't be shrunk and is small enough. */
export async function makeCover(bytes: Uint8Array | null): Promise<Uint8Array | null> {
  if (!bytes) return null;
  try {
    const ctx = ImageManipulator.manipulate(dataUri(bytes));
    ctx.resize({ width: 360 });
    const img = await ctx.renderAsync();
    const out = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.85, base64: true });
    if (out.base64) {
      const u8 = fromBase64(out.base64.replace(/^data:[^,]*,/, ''));
      if (u8.length && u8.length <= 600 * 1024) return u8;
    }
  } catch {
    /* not shrinkable here */
  }
  const t2 = imageType(bytes);
  return (t2 === 'image/jpeg' || t2 === 'image/png') && bytes.length <= 600 * 1024 ? bytes : null;
}

export async function uploadCover(ctx: Ctx, id: string, cover: Uint8Array) {
  await sendBytes(ctx.server, 'PUT', `/api/library/${id}/cover`, cover, imageType(cover) || 'image/jpeg');
}

/** Send the book's bytes to the shelf, with progress (0–1). */
async function uploadBook(ctx: Ctx, f: Picked, bytes: Uint8Array, q: string, onProgress: (p: number) => void): Promise<{ book: ShelfBook; duplicate?: boolean }> {
  const url = `${ctx.server}/api/library?${q}`;
  const token = await getToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const fail = (status: number, body: string) => {
    let msg = `Request failed (${status})`;
    try { msg = JSON.parse(body).error || msg; } catch { /* as is */ }
    throw Object.assign(new Error(msg), { status });
  };
  if (Platform.OS !== 'web' && f.uri && !f.file) {
    const r = await new File(f.uri).upload(url, { httpMethod: 'POST', uploadType: UploadType.BINARY_CONTENT, headers,
      onProgress: ({ bytesSent, totalBytes }) => onProgress(totalBytes ? bytesSent / totalBytes : 0) });
    if (r.status < 200 || r.status >= 300) fail(r.status, r.body);
    return JSON.parse(r.body);
  }
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      try {
        if (xhr.status < 200 || xhr.status >= 300) fail(xhr.status, xhr.responseText);
        resolve(JSON.parse(xhr.responseText));
      } catch (e) { reject(e); }
    };
    xhr.onerror = () => reject(new Error("You're offline. Try again when you're connected."));
    xhr.send(bytes as any);
  });
}

export type AddResult = { book: ShelfBook | null; message: string };
/** Add one book. onProgress: how far the upload is. */
export async function addOneBook(ctx: Ctx, f: Picked, onProgress: (p: number) => void = () => {}): Promise<AddResult> {
  const format = formatOf(f);
  if (!format) return { book: null, message: t(`${f.name}: only EPUB, MOBI, PDF and text files can be added.`) };
  // Over the 100 MB the server takes: kept on this device only (as the web app does). (A big PDF on a phone isn't read
  // into the app at all: it's copied, fingerprinted by the phone, and read in parts.)
  const phoneFile = Platform.OS !== 'web' && !f.file && !!f.uri;
  const skipRead = phoneFile && format === 'pdf' && (f.size ?? 0) > SHELF_MAX;
  let bytes: Uint8Array = new Uint8Array(0);
  if (!skipRead) try { bytes = await readPicked(f); } catch { return { book: null, message: t(`${f.name} couldn't be read. Try choosing it again.`) }; }
  const size = Math.max(f.size ?? 0, bytes.length);
  const onDevice = size > SHELF_MAX;
  let title = cleanBookTitle(f.name.replace(/\.[^.]+$/, '')) || f.name, author = '', cover: Uint8Array | null = null, year: number | null = null;
  if (format === 'pdf' && !onDevice) {
    const d = await pdfDetails(ctx.server, bytes);
    cover = d.cover; year = yearOf(d.date);
  }
  if (format === 'epub' || format === 'mobi') {
    try {
      const book = await openEbook(bytes);
      title = cleanBookTitle(book.title || '') || title; author = book.author || ''; year = yearOf(book.info?.date);
      if (book.coverPath) cover = await makeCover((await book.picture(book.coverPath))?.bytes || null);
    } catch (e: any) {
      return { book: null, message: `${f.name} couldn't be opened as a book (${e?.message || e}).` };
    }
  }
  if (onDevice) {
    try {
      const sha = skipRead ? await new File(f.uri).digest('SHA-256').then((h) => String(h).toLowerCase()).catch(() => null) : await fingerprint(bytes);
      const same = (await localBooks()).find((x) => sha && x.sha256 === sha);
      if (same) return { book: same as ShelfBook, message: t(`“${same.title}” is already on your shelf`) };
      const local = await addLocalBook({ title, author, format, size, sha256: sha, year }, phoneFile ? { uri: f.uri } : { bytes }, cover);
      let b = local as ShelfBook;
      // (a PDF's first page as its cover, once it's kept: read in parts)
      if (format === 'pdf') {
        const d = await pdfDetailsOnShelf(ctx.server, b);
        const c2 = d.cover ? await makeCover(d.cover) : null;
        if (c2) { await sendBytes(ctx.server, 'PUT', `/api/library/${b.id}/cover`, c2).catch(() => {}); b = { ...b, hasCover: true }; }
        if (yearOf(d.date)) { await ctx.api('PUT', `/api/library/${b.id}`, { year: yearOf(d.date) }).catch(() => {}); b = { ...b, year: yearOf(d.date) }; }
      }
      putBook(b);
      return { book: b, message: `${t(`Added “${title}”`)} · ${t('over 100 MB, so it stays on this device only')}` };
    } catch (e: any) {
      return { book: null, message: `${title}: ${t("couldn't be kept on this device")} (${e?.message || e})` };
    }
  }
  const after = async (b: ShelfBook) => {
    // (a phone can't read a PDF before it's sent: its first page as the cover, read from the shelf now)
    if (!cover && format === 'pdf') { const d = await pdfDetailsOnShelf(ctx.server, b); cover = d.cover ? await makeCover(d.cover) : null; year ||= yearOf(d.date); }
    if (cover) await uploadCover(ctx, b.id, cover).then(() => { b = { ...b, hasCover: true }; }).catch(() => {});
    if (year) await ctx.api('PUT', `/api/library/${b.id}`, { year }).then(() => { b = { ...b, year }; }).catch(() => {});
    putBook(b);
    return b;
  };
  // Already on the shelf (the same file, whatever its name)? Sent in chat before? Then it isn't uploaded again.
  const sha = await fingerprint(bytes);
  try {
    if (sha) {
      const { book: same } = await ctx.api<{ book: ShelfBook | null }>('GET', `/api/library/find?sha=${sha}&size=${bytes.length}`);
      if (same) return { book: same, message: t(`“${same.title}” is already on your shelf`) };
      const r = await ctx.api<{ book: ShelfBook; duplicate?: boolean }>('POST', '/api/library/same', { sha256: sha, size: bytes.length, format, title, author }).catch(() => null);
      if (r?.book) return { book: r.duplicate ? r.book : await after(r.book), message: r.duplicate ? t(`“${r.book.title}” is already on your shelf`) : t(`Added “${r.book.title}”`) };
    }
  } catch { /* couldn't check: the server still spots a duplicate on upload */ }
  try {
    const q = new URLSearchParams({ format, title, author }).toString();
    const { book, duplicate } = await uploadBook(ctx, f, bytes, q, onProgress);
    if (duplicate) return { book, message: t(`“${book.title}” is already on your shelf`) };
    return { book: await after(book), message: t(`Added “${book.title}”`) };
  } catch (e: any) {
    return { book: null, message: `${title}: ${e?.message || e}` };
  }
}
