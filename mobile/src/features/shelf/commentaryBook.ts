// A commentary in a book the person owns (EPUB or MOBI on the shelf, or a file), read into the app's commentary form —
// ported from public/epub.js parseCommentaryBook — and an own commentary's comments read back out of that book for
// the commentary page. Many commentaries are laid out alike: a Bible book's name as a heading (马太福音 / Matthew),
// its chapters as headings (第5章 / Chapter 5 / 5), and each comment starting with the verses it's on ("5:3-12 …",
// "3-12节", "v. 3", "一1"). The index kept on the server says where each comment is in the book: runs of paragraphs
// [ebook chapter, first, last], paragraphs counted as the web app counts them (commentaryLeaves), so both apps agree.
import { BOOKS, ZH_BOOKS } from '../../lib/bible';
import { bookKey } from './bibleEpub';
import { openEbook, type PEl, type PNode } from './epub';
import { fetchBytes, openShelfBook, type Ctx, type ShelfBook } from './store';

export type CommentaryBookRef = { id: string; name: string; zh: string; chapters: number };
/** comments: [[verse, text], …] by book and chapter; index: [[verse, [[ebook chapter, first paragraph, last], …]], …]. */
export type ParsedCommentary = {
  title: string; lang: string;
  data: Record<string, Record<string, [number, string][]>>;
  index: Record<string, Record<string, [number, [number, number, number][]][]>>;
  report: { books: number; chapters: number; comments: number };
};

const CN_DIGITS: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
/** A number in digits or in Chinese numerals (二十二, 一百一十九): its value; 0 if it isn't one. */
export function numberOf(s: string) {
  if (/^\d+$/.test(s)) return Number(s);
  let n = 0, cur = 0;
  for (const ch of s) {
    if (ch === '百') { n += (cur || 1) * 100; cur = 0; } else if (ch === '十') { n += (cur || 1) * 10; cur = 0; }
    else if (ch in CN_DIGITS) cur = CN_DIGITS[ch]; else return 0;
  }
  return n + cur;
}
const NUM = '(\\d{1,3}|[零〇一二两三四五六七八九十百]{1,5})';
const CHAPTER_HEAD = new RegExp(`^(?:第\\s*${NUM}\\s*[章篇]|(?:chapter|ch\\.?|psalm)\\s+(\\d{1,3})\\b|(\\d{1,3})$)`, 'i');
const REF_START = /^\s*[（(【\[]?\s*(\d{1,3})\s*[:：]\s*(\d{1,3})(?:\s*[-–—~～至]\s*(?:\d{1,3}\s*[:：]\s*)?\d{1,3})?\s*[)）】\]]?\s*[.,，。、:：]?\s*/;
const VERSE_START = /^\s*(?:第\s*(\d{1,3})\s*(?:[-–—~～至]\s*\d{1,3}\s*)?节|(\d{1,3})\s*(?:[-–—~～至]\s*\d{1,3}\s*)?节|v{1,2}\.\s*(\d{1,3})(?:\s*[-–—]\s*\d{1,3})?)\s*[.,，。、:：]?\s*/i;
const CN_REF_START = /^\s*([一二三四五六七八九十百]{1,6})\s*(\d{1,3})(?:\s*[-–—~～至]\s*[一二三四五六七八九十百]{0,6}\s*\d{1,3})?\s*[.,，。、:：]?\s*/;

// A page's paragraphs, as a commentary counts them: the innermost text blocks, a contents list left out (the web
// app's leavesIn: p, h1–h6, li, blockquote, dt, dd, div, pre, td, th, figcaption with none of those inside).
const LEAF = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'dt', 'dd', 'div', 'pre', 'td', 'th', 'figcaption']);
export function commentaryLeaves(root: PEl): PEl[] {
  const out: PEl[] = [];
  const hasLeaf = (n: PEl): boolean => n.children.some((k) => k.t === 'el' && (LEAF.has(k.tag) || hasLeaf(k)));
  const walk = (n: PNode, skipped: boolean) => {
    if (n.t !== 'el') return;
    const skip = skipped || !!n.skip;
    if (LEAF.has(n.tag) && !skip && !hasLeaf(n)) out.push(n);
    n.children.forEach((k) => walk(k, skip));
  };
  root.children.forEach((k) => walk(k, false));
  return out;
}
/** The text of a part of a page, as the browser's textContent gives it (a line break adds nothing). */
export const textOf = (n: PNode): string => (n.t === 'text' ? n.s : n.children.map(textOf).join(''));
const hasImg = (n: PNode): boolean => n.t === 'el' && (n.tag === 'img' || n.children.some(hasImg));

export const commentaryBooks = (): CommentaryBookRef[] => BOOKS.map((b, i) => ({ id: b.id, name: b.name, zh: ZH_BOOKS[i], chapters: b.chapters }));

export async function parseCommentaryBook(u8: Uint8Array, books: CommentaryBookRef[] = commentaryBooks()): Promise<ParsedCommentary> {
  const ep = await openEbook(u8);
  const byKey = new Map(books.map((b) => [bookKey(b.name), b]));
  const zhNames = books.filter((b) => b.zh).map((b) => [b.zh, b] as const).sort((a, b) => b[0].length - a[0].length);
  const bookIn = (text: string) => {
    const t = text.replace(/[《》【】「」“”"]/g, '').trim();
    if (!t || t.length > 40 || /\d\s*[:：]\s*\d/.test(t)) return null;
    for (const [zh, b] of zhNames) if (t.startsWith(zh)) return { book: b, rest: t.slice(zh.length).trim() };
    const m = /^(.*?)(?:\s+(\d{1,3}))?$/.exec(t)!;
    const b = byKey.get(bookKey(m[1])) || byKey.get(bookKey(m[1].replace(/^(the\s+)?(book|gospel|epistle|letter)\s+(of|to)\s+(the\s+)?/i, '')));
    return b ? { book: b, rest: m[2] || '' } : null;
  };
  type Piece = { text: string; at: [number, number] };
  type E = { v: number; text: string; at: [number, number, number][] };
  const data: Record<string, Record<number, E[]>> = {};
  let book: CommentaryBookRef | null = null, chapter = 0, entry: E | null = null, lastEntry: E | null = null, comments = 0, from = 0, inPassage = false;
  let pre: Piece[] = [];
  let pending: Piece[] = [];
  const extend = (e: E, [i, k]: [number, number]) => {
    const last = e.at[e.at.length - 1];
    if (last && last[0] === i && last[2] === k - 1) last[2] = k; else if (!last || last[0] !== i || last[2] !== k) e.at.push([i, k, k]);
  };
  const put = (e: E, piece: Piece) => { if (piece.text) e.text += (e.text ? '\n' : '') + piece.text; extend(e, piece.at); };
  const open = (c: number, v: number) => {
    const e: E = { v, text: '', at: [] };
    ((data[book!.id] ||= {})[c] ||= []).push(e);
    if (v > 0) comments++;
    return (lastEntry = e);
  };
  const setChapter = (c: number) => {
    chapter = c; entry = null; inPassage = false;
    if (pre.length) { const e = (entry = open(c, 0)); pre.forEach((x) => put(e, x)); pre = []; }
  };
  const startEntry = (c: number, v: number) => {
    if (!book || !(c >= 1 && c <= book.chapters)) return false;
    if (c !== chapter || pre.length) setChapter(c);
    const e = (entry = open(c, v)); inPassage = false;
    pending.forEach((x) => put(e, x)); pending = [];
    return true;
  };
  const add = (piece: Piece) => {
    if (entry) { put(entry, piece); return; }
    if (!book || !chapter) { pre.push(piece); return; }
    const e = (entry = open(chapter, inPassage ? from : 0)); inPassage = false;
    pending.forEach((x) => put(e, x)); pending = [];
    put(e, piece);
  };
  const passage = (c: number, v: number, rest: string, piece: Piece) => {
    if (rest || !book || !(c >= 1 && c <= book.chapters)) return false;
    if (c !== chapter || pre.length) setChapter(c);
    entry = null; from = v; inPassage = true; pending.push(piece);
    return true;
  };
  for (let i = 0; i < ep.chapters.length; i++) {
    let leaves: PEl[];
    try { leaves = commentaryLeaves(await ep.render(i)); } catch { continue; }
    for (const [k, el] of leaves.entries()) {
      const text = textOf(el).replace(/\s+/g, ' ').trim();
      const piece: Piece = { text, at: [i, k] };
      if (!text) { if (hasImg(el)) add(piece); continue; }
      const heading = /^h[1-6]$/i.test(el.tag) || (text.length <= 40 && !/[。.!?！？；;]$/.test(text));
      if (heading) {
        const named = bookIn(text);
        const c = named && (CHAPTER_HEAD.exec(named.rest) || /^(\d{1,3})$/.exec(named.rest));
        if (named && (named.book !== book || c)) {
          if (lastEntry && chapter) { const le = lastEntry; pending.forEach((x) => put(le, x)); } else pre.push(...pending);
          pending = [];
          book = named.book; chapter = 0; entry = null; inPassage = false;
          pre.push(piece);
          if (c) setChapter(numberOf(c[1] || c[2] || c[3] || c[0]));
          continue;
        }
        const ch = book && CHAPTER_HEAD.exec(text);
        const n = ch ? numberOf(ch[1] || ch[2] || ch[3]) : 0;
        if (book && n >= 1 && n <= book.chapters) {
          if (n !== chapter || pre.length) setChapter(n); else { entry = null; inPassage = false; }
          if (entry) put(entry, piece); else pending.push(piece);
          continue;
        }
      }
      let m = REF_START.exec(text);
      if (m && passage(Number(m[1]), Number(m[2]), text.slice(m[0].length), piece)) continue;
      if (m && book && startEntry(Number(m[1]), Number(m[2]))) { put(entry!, { text: text.slice(m[0].length) || text, at: piece.at }); continue; }
      m = CN_REF_START.exec(text);
      if (m && passage(numberOf(m[1]), Number(m[2]), text.slice(m[0].length), piece)) continue;
      if (m && book && startEntry(numberOf(m[1]), Number(m[2]))) { put(entry!, { text: text.slice(m[0].length) || text, at: piece.at }); continue; }
      if (inPassage && !entry && heading && text.length <= 40) { pending.push(piece); continue; }
      m = VERSE_START.exec(text);
      if (m && book && chapter && startEntry(chapter, Number(m[1] || m[2] || m[3]))) { put(entry!, { text: text.slice(m[0].length) || text, at: piece.at }); continue; }
      add(piece);
    }
  }
  if (lastEntry) { const le: E = lastEntry; for (const x of [...pending, ...(chapter ? [] : pre)]) put(le, x); }
  const out: ParsedCommentary['data'] = {}, index: ParsedCommentary['index'] = {};
  for (const [b, chs] of Object.entries(data)) {
    if (!Object.values(chs).some((list) => list.some((e) => e.v > 0))) continue;
    for (const [c, list] of Object.entries(chs)) {
      const kept = list.filter((e) => e.at.length);
      if (!kept.length) continue;
      (index[b] ||= {})[c] = kept.map((e) => [e.v, e.at]);
      (out[b] ||= {})[c] = kept.map((e) => [e.v, e.text]);
    }
  }
  const chapters = Object.values(out).reduce((n, chs) => n + Object.keys(chs).length, 0);
  return { title: ep.title, lang: ep.lang, data: out, index, report: { books: Object.keys(out).length, chapters, comments } };
}

/* ----- Reading an own commentary's chapter from its shelf book ----- */
type At = [number, number, number][];
type OwnChapter = { lib?: { id: string; title: string; format: string }; introductionAt?: unknown; introduction?: string | null; entries: { verse: number; text?: string; at?: unknown }[] };

/** An own commentary's chapter as the server gives it (where each comment is in the shelf book), with each comment's
 * text read from the book (opened once and kept while the app is open): { introduction, entries: [{ verse, text }] }. */
export async function readOwnCommentary<T extends OwnChapter>(ctx: Ctx, d: T): Promise<T> {
  if (!d.lib) return d;
  const b = { id: d.lib.id, title: d.lib.title, format: d.lib.format as ShelfBook['format'], local: /^local-/.test(d.lib.id) } as ShelfBook;
  const book = await openShelfBook(ctx.server, b);
  const pages = new Map<number, PEl[]>();
  const leavesOf = async (i: number) => {
    if (!pages.has(i)) pages.set(i, commentaryLeaves(await book.render(i).catch(() => ({ t: 'el', tag: 'body', children: [] }) as PEl)));
    return pages.get(i)!;
  };
  const textAt = async (at: unknown) => {
    const parts: string[] = [];
    for (const [i, a, z] of (Array.isArray(at) ? at : []) as At) {
      const leaves = await leavesOf(i);
      for (let k = a; k <= z && k < leaves.length; k++) { const s = textOf(leaves[k]).replace(/\s+/g, ' ').trim(); if (s) parts.push(s); }
    }
    return parts.join('\n\n');
  };
  const entries = [];
  for (const e of d.entries) entries.push({ verse: e.verse, text: await textAt(e.at) });
  const { lib: _lib, introductionAt, ...rest } = d;
  return { ...rest, introduction: introductionAt ? (await textAt(introductionAt)) || null : null, entries } as T;
}

/** A shelf book's bytes (for reading a commentary from it). */
export const shelfBookBytes = (ctx: Ctx, b: ShelfBook) => fetchBytes(ctx.server, `/api/library/${b.id}/file`);
