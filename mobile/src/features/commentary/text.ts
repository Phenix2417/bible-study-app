// Commentary text, ported from the web app (public/app.js wrapCommentaryWords, Strong's numbers, commentary quotes in
// notes, shortCommentaryName). Pure functions: no React here.
import { BOOKS, ZH_BOOKS } from '../../lib/bible';
import { findRefs, STRONGS_RE } from '../words/bibleRefs';

// The reference finder and Strong's numbers are shared with the dictionary panel (features/words/bibleRefs.ts).
export { findRefs, numberOf, REF_ZH, STRONGS_RE, strongsIds, type RefHit } from '../words/bibleRefs';

export type CommentaryMeta = {
  id: string;
  name: string;
  about: string;
  lang: string;
  license: string;
  licenseUrl: string | null;
  missingBooks: string[];
  own?: boolean;
  lib?: { id: string; title: string; format: string } | null;
};

/** A commentary's name for a Bible book: in its own language (Chinese or English), not the interface's. */
export function commentaryBookName(meta: Pick<CommentaryMeta, 'lang'> | undefined, id: string) {
  const i = BOOKS.findIndex((b) => b.id === id);
  if (i < 0) return id;
  return /^zh/.test(meta?.lang || '') ? ZH_BOOKS[i] : BOOKS[i].name;
}
export const englishBookName = (id: string) => BOOKS.find((b) => b.id === id)?.name || id;

/** A reference in a comment: the same commentary on that passage when tapped. */
export type Ref = { book: string; ch: number; v1: number | null; v2: number | null };
/* ---------- The text, word by word ---------- */
const CJK = '　-〿㐀-鿿＀-￯';
const CJK_RE = new RegExp(`[${CJK}]`);
const TOKENS = new RegExp(`\\s+|[${CJK}]|[^\\s${CJK}]+`, 'g');

/** One piece of a comment: a word (numbered w, as the web app numbers them) or the space after one. */
export type Piece =
  | { kind: 'w'; t: string; w: number; ref?: number; strongs?: string }
  | { kind: 'g'; t: string; w: number; ref?: number }; // (w: the word before it)
export type Para = Piece[];
export type Wrapped = { paras: Para[]; refs: Ref[]; words: string[]; gapAfter: boolean[] };

/**
 * A comment's text split into paragraphs (at each line break, as `white-space: pre-line` shows it) and words: a word per
 * run of letters or per Chinese character, with its reference (a tappable link) or Strong's number, if it's part of one.
 */
export function wrapText(text: string, book: string | null): Wrapped {
  const refs: Ref[] = [];
  const paras: Para[] = [[]];
  const words: string[] = [];
  const gapAfter: boolean[] = [];
  const hits = findRefs(text, book);
  // Segments: plain text, references, Strong's numbers.
  const segs: { s: string; ref?: number; strongs?: string }[] = [];
  const plain = (s: string) => {
    let at = 0;
    for (const m of s.matchAll(STRONGS_RE)) {
      if (m.index! > at) segs.push({ s: s.slice(at, m.index) });
      segs.push({ s: m[0], strongs: m[1] + m[2] });
      at = m.index! + m[0].length;
    }
    if (at < s.length) segs.push({ s: s.slice(at) });
  };
  let at = 0;
  for (const h of hits) {
    plain(text.slice(at, h.start));
    refs.push({ book: h.book, ch: h.ch, v1: h.v1, v2: h.v2 });
    segs.push({ s: text.slice(h.start, h.end), ref: refs.length - 1 });
    at = h.end;
  }
  plain(text.slice(at));
  let w = -1;
  for (const seg of segs) {
    if (seg.strongs) {
      words.push(seg.s); gapAfter.push(false);
      paras[paras.length - 1].push({ kind: 'w', t: seg.s, w: ++w, strongs: seg.strongs });
      continue;
    }
    for (const [tok] of seg.s.matchAll(TOKENS)) {
      if (/^\s/.test(tok)) {
        if (w < 0) continue;
        gapAfter[w] = true;
        if (tok.includes('\n')) { if (paras[paras.length - 1].length) paras.push([]); }
        else paras[paras.length - 1].push({ kind: 'g', t: ' ', w, ...(seg.ref != null ? { ref: seg.ref } : null) });
      } else {
        words.push(tok); gapAfter.push(false);
        paras[paras.length - 1].push({ kind: 'w', t: tok, w: ++w, ...(seg.ref != null ? { ref: seg.ref } : null) });
      }
    }
  }
  return { paras: paras.filter((p) => p.length), refs, words, gapAfter };
}

/** Words [a..b] of a comment as text: spaces where the text has them. */
export function wordsText(x: Wrapped, a: number, b: number) {
  let s = '';
  for (let i = a; i <= b && i < x.words.length; i++) s += (i > a && x.gapAfter[i - 1] ? ' ' : '') + x.words[i];
  return s;
}
/** Text from several comments, joined: a space between them unless both sides are Chinese. */
export function joinParts(parts: string[]) {
  return parts.filter(Boolean).reduce((acc, p) => (acc && !(CJK_RE.test(acc.slice(-1)) && CJK_RE.test(p[0])) ? `${acc} ${p}` : acc + p), '');
}

/** Where quoted words are in a comment: [first word, last word], or null. */
export function findQuoted(x: Wrapped, quote: string): [number, number] | null {
  const needle = quote.replace(/…$/, '').replace(/\s+/g, ' ').trim();
  if (!needle) return null;
  let str = '';
  const spans = x.words.map((t, i) => {
    if (i && x.gapAfter[i - 1]) str += ' ';
    const a = str.length;
    str += t;
    return [a, str.length];
  });
  const at = str.indexOf(needle);
  if (at < 0) return null;
  const hit = spans.map((s, i) => [s, i] as const).filter(([s]) => s[1] > at && s[0] < at + needle.length).map(([, i]) => i);
  return hit.length ? [hit[0], hit[hit.length - 1]] : null;
}

/* ---------- Commentary quotes in notes: “quote” — Matthew Henry on John 1:1–5 ---------- */
const QUOTE_REF = /“([^”]+)” — (.+?)(?: on (.+?) (\d+):(\d+)(?:–\d+)?|, introduction to (.+?) (\d+))(?![\d–:])/g;
export type QuoteRef = { index: number; length: number; quoteLength: number; text: string; name: string; bookName: string; chapter: number; from: number };
export function quoteRefs(body: string): QuoteRef[] {
  return [...String(body).matchAll(QUOTE_REF)].map((m) => ({
    index: m.index!, length: m[0].length, quoteLength: m[1].length + 2, text: m[1], name: m[2],
    bookName: m[3] || m[6], chapter: +(m[4] || m[7]), from: m[5] ? +m[5] : 0,
  }));
}
/** The book a quote's reference names (English, as stored; or Chinese). */
export function bookFromName(name: string) {
  const i = BOOKS.findIndex((b) => b.name === name);
  if (i >= 0) return BOOKS[i].id;
  const z = ZH_BOOKS.indexOf(name);
  return z >= 0 ? BOOKS[z].id : null;
}

/**
 * A short name for a commentary from its book's title, when the title is long (web app's shortCommentaryName): without
 * bracketed parts (套装共2册, subtitles), the part before a subtitle's colon, shared endings said once. For adding a
 * commentary from a shelf book (not in the app yet: see CommentaryScreen's TODO).
 */
export function shortCommentaryName(title: string) {
  const t = String(title || '').replace(/\s+/g, ' ').trim();
  const zh = /[一-鿿]/.test(t);
  const max = zh ? 10 : 32;
  const long = (x: string) => x.length > max;
  if (!long(t)) return t;
  let n = t;
  for (let i = 0; i < 3; i++) n = n.replace(/\s*[（(【\[〔][^（）()【】\[\]〔〕]*[）)】\]〕]\s*/g, ' ').trim();
  n = n.replace(/(套装|全集|合集|合辑)?(共?\s*[\d一二三四五六七八九十]+\s*[册卷本])/g, '').trim() || n;
  if (long(n)) n = n.split(/\s*[:：]\s*|\s+[—–-]\s+|——/)[0].trim() || n;
  const parts = n.split(/\s*[·・•/|｜&＆、]\s*/).filter(Boolean);
  if (parts.length > 1) {
    let end = parts[0];
    for (const p of parts.slice(1)) {
      let k = 0;
      while (k < end.length && k < p.length && end[end.length - 1 - k] === p[p.length - 1 - k]) k++;
      end = end.slice(end.length - k);
    }
    end = end.trim().replace(/^[的之]/, '').replace(/^约(?=圣经)/, '');
    n = end.length >= (zh ? 3 : 8) ? end : parts[0];
  }
  const kind = long(n) && /注释|注解|注疏|释义|解经|研读本|Commentary|Commentaries|Study Notes|Exposition/i.exec(n);
  if (kind && kind.index + kind[0].length >= (zh ? 3 : 8)) n = n.slice(0, kind.index + kind[0].length);
  if (long(n)) n = zh ? n.slice(0, max) : n.slice(0, max + 1).replace(/\s+\S*$/, '') || n.slice(0, max);
  return n.replace(/(\s+(on|of|the|and|to|for|a|an|in))+$/i, '').replace(/[\s,，、:：;；·-]+$/, '') || t.slice(0, max);
}
