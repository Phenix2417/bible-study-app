// Small pieces of the web app's wording and formatting (public/app.js), shared by the reader, notes and account.
import { bookName, isChineseLang, type Note, type Version } from './bible';
import type { QuoteRef, SharedVerse } from './hooks';
import { getLang, t } from './i18n';

type Person = { displayName?: string; username?: string } | null | undefined;

/** Display names can be in any language; @username is the ASCII handle used to add friends. */
export const dn = (u: Person) => u?.displayName || u?.username || t('Someone');
export const firstChar = (s: string) => (Array.from(s)[0] || '?').toUpperCase();

/** A Bible book's name in the interface language (lists, note titles). The reader names it in the translation's. */
export const uiBookName = (id: string) => bookName(id, getLang() === 'zh');

/** "John 3:16" / "John 3:16–18", in the interface language. */
export function ref(n: Pick<Note, 'book' | 'chapter' | 'start' | 'end'>) {
  const b = uiBookName(n.book);
  return n.start.verse === n.end.verse ? `${b} ${n.chapter}:${n.start.verse}` : `${b} ${n.chapter}:${n.start.verse}–${n.end.verse}`;
}

/** A note's title: its reference, plus its Bible version(s) unless it's just the World English Bible. */
export function noteTitle(n: Note, versionInfo: (id: string) => Version) {
  const names = [
    n.version && (n.version !== 'web' || n.alt) ? n.versionLabel || versionInfo(n.version).short : null,
    n.alt ? n.alt.label || versionInfo(n.alt.version).short : null,
  ].filter(Boolean);
  return names.length ? `${ref(n)} · ${names.join(' + ')}` : ref(n);
}

// When a note was made (or last edited, if that was later): the time it shows.
export const noteEdited = (n: Note) => !!(n.updatedAt && n.createdAt && n.updatedAt - n.createdAt > 60000);
export const noteStamp = (n: Note) => (noteEdited(n) ? n.updatedAt : n.createdAt) || n.updatedAt || 0;
/** Most recently made first. */
export const newestFirst = (x: Note, y: Note) => (y.createdAt || y.updatedAt || 0) - (x.createdAt || x.updatedAt || 0);

/** "Today, 2:41 PM", "Nov 6, 2:41 PM" this year, "Nov 6, 2025" before; "Edited …" once changed after it was made. */
export function noteTime(n: Note) {
  const edited = noteEdited(n);
  const d = new Date(noteStamp(n) || Date.now());
  const now = new Date();
  const today = d.toDateString() === now.toDateString();
  const opts: Intl.DateTimeFormatOptions = today
    ? { hour: 'numeric', minute: '2-digit' }
    : d.getFullYear() === now.getFullYear()
      ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
      : { year: 'numeric', month: 'short', day: 'numeric' };
  const locale = getLang() === 'zh' ? 'zh-CN' : undefined;
  let when: string;
  try {
    when = d.toLocaleString(locale, opts);
  } catch {
    when = d.toLocaleString();
  }
  return t(`${edited ? 'Edited ' : ''}${today ? (edited ? 'today, ' : 'Today, ') : ''}${when}`);
}

/** "Chapter 3 of 21" in the interface language. */
export const partOfWhole = (i: number, n: number) => t(`Chapter ${i} of ${n}`);

// Commentary quotes in notes: “quote” — Matthew Henry on John 1:1–5 (or “…” — Name, introduction to John 1).
const QUOTE_REF = /“([^”]+)” — (.+?)(?: on (.+?) (\d+):(\d+)(?:–\d+)?|, introduction to (.+?) (\d+))(?![\d–:])/g;
export function quoteRefs(body: string): QuoteRef[] {
  return [...String(body).matchAll(QUOTE_REF)].map((m) => ({
    index: m.index || 0,
    length: m[0].length,
    quoteLength: m[1].length + 2,
    text: m[1],
    name: m[2],
    bookName: m[3] || m[6],
    chapter: +(m[4] || m[7]),
    from: m[5] ? +m[5] : 0,
  }));
}
/** A note's text in pieces: plain text, and each commentary quote (a link to where it was quoted). */
export function bodyPieces(body: string): (string | QuoteRef)[] {
  const out: (string | QuoteRef)[] = [];
  let last = 0;
  for (const q of quoteRefs(body)) {
    out.push(body.slice(last, q.index), q, body.slice(q.index + q.quoteLength, q.index + q.length));
    last = q.index + q.length;
  }
  out.push(body.slice(last));
  return out.filter((x) => x !== '');
}

/** Two versions' words verse by verse, as the reader shows them: verse 5, ↳ verse 5 in the second, verse 6, ↳ … */
export function interleave(parts: { main: [number, string][]; alt?: [number, string][] }) {
  const verses = [...new Set([...parts.main, ...(parts.alt || [])].map(([v]) => v))].sort((a, b) => a - b);
  const text = (list: [number, string][] | undefined, v: number) =>
    (list || [])
      .filter(([x]) => x === v)
      .map(([, s]) => s)
      .join(' ');
  return verses.map((v) => ({ verse: v, main: text(parts.main, v), alt: text(parts.alt, v) }));
}

/**
 * A note as a shared verse (for chat). A note made while reading two versions side by side can quote both: its words
 * are kept apart, the second version's named.
 */
export function noteVerse(n: Note, versionInfo: (id: string) => Version, parallel: string | null): SharedVerse {
  const version = n.version || 'web';
  const v: SharedVerse = {
    kind: 'note', book: n.book, chapter: n.chapter, start: n.start.verse, end: n.end.verse, version,
    label: n.versionLabel || versionInfo(version).short, text: n.quote.slice(0, 2000),
  };
  if (n.parts && !n.alt) return { ...v, parts: n.parts };
  if (n.alt) {
    return { ...v, ...(n.parts ? { parts: n.parts } : {}), alt: { version: n.alt.version, label: n.alt.label || versionInfo(n.alt.version).short, text: n.alt.quote.slice(0, 2000) } };
  }
  const CJK = /[　-〿㐀-鿿豈-﫿＀-￯「」『』]/;
  const runs = String(n.quote).match(/[　-〿㐀-鿿豈-﫿＀-￯「」『』]+|[^　-〿㐀-鿿豈-﫿＀-￯「」『』]+/g) || [];
  const zh = runs.filter((r) => CJK.test(r)).join('');
  const latin = runs.filter((r) => !CJK.test(r) && /[A-Za-z]/.test(r)).map((r) => r.trim()).join(' ');
  if (!zh || !latin) return v;
  const mainZh = isChineseLang(versionInfo(version).lang);
  const other = parallel && isChineseLang(versionInfo(parallel).lang) !== mainZh ? parallel : null;
  return {
    ...v,
    text: (mainZh ? zh : latin).slice(0, 2000),
    alt: { version: other || version, label: other ? versionInfo(other).short : mainZh ? 'English' : '中文', text: (mainZh ? latin : zh).slice(0, 2000) },
  };
}
