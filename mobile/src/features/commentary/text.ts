// Commentary text, ported from the web app (public/app.js "Bible references in commentary text", wrapCommentaryWords,
// Strong's numbers, commentary quotes in notes, shortCommentaryName). Pure functions: no React here.
import { BOOKS, ZH_BOOKS } from '../../lib/bible';

/* ---------- Bible books as commentaries name them ---------- */
const OSIS_BOOKS = 'Gen Exod Lev Num Deut Josh Judg Ruth 1Sam 2Sam 1Kgs 2Kgs 1Chr 2Chr Ezra Neh Esth Job Ps Prov Eccl Song Isa Jer Lam Ezek Dan Hos Joel Amos Obad Jonah Mic Nah Hab Zeph Hag Zech Mal Matt Mark Luke John Acts Rom 1Cor 2Cor Gal Eph Phil Col 1Thess 2Thess 1Tim 2Tim Titus Phlm Heb Jas 1Pet 2Pet 1John 2John 3John Jude Rev'.split(' ');
// The usual Chinese abbreviations (创 出 利 … 启) and short English forms (Ge Ex Le …), in Bible order.
export const REF_ZH = '创 出 利 民 申 书 士 得 撒上 撒下 王上 王下 代上 代下 拉 尼 斯 伯 诗 箴 传 歌 赛 耶 哀 结 但 何 珥 摩 俄 拿 弥 鸿 哈 番 该 亚 玛 太 可 路 约 徒 罗 林前 林后 加 弗 腓 西 帖前 帖后 提前 提后 多 门 来 雅 彼前 彼后 约一 约二 约三 犹 启'.split(' ');
const REF_EN = 'Ge Ex Le Nu De Jos Jud Ru 1Sa 2Sa 1Ki 2Ki 1Ch 2Ch Ezr Ne Es Job Ps Pr Ec So Isa Jer La Eze Da Ho Joe Am Ob Jon Mic Na Hab Zep Hag Zec Mal Mt Mr Lu Joh Ac Ro 1Co 2Co Ga Eph Php Col 1Th 2Th 1Ti 2Ti Tit Phm Heb Jas 1Pe 2Pe 1Jo 2Jo 3Jo Jude Re'.split(' ');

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

const CN_DIGITS: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
/** A number in digits or Chinese numerals (二十二, 一百一十九); 0 if it isn't one (public/epub.js numberOf). */
export function numberOf(s: string) {
  if (/^\d+$/.test(s)) return Number(s);
  let n = 0;
  let cur = 0;
  for (const ch of s) {
    if (ch === '百') { n += (cur || 1) * 100; cur = 0; }
    else if (ch === '十') { n += (cur || 1) * 10; cur = 0; }
    else if (ch in CN_DIGITS) cur = CN_DIGITS[ch];
    else return 0;
  }
  return n + cur;
}

/* ---------- Bible references in commentary text ---------- */
export type Ref = { book: string; ch: number; v1: number | null; v2: number | null };
export type RefHit = Ref & { start: number; end: number };

const CN_NUM = '[一二三四五六七八九十百零〇]{1,5}';
let patterns: ReturnType<typeof makePatterns> | null = null;
function makePatterns() {
  const zh = new Map<string, number>();
  // (和合本 names with 记/纪 either way, and the short forms, with 约壹/约贰/约叁 for 约一/约二/约三 too.)
  ZH_BOOKS.forEach((n, i) => {
    const short = REF_ZH[i];
    for (const x of [n, n.replace('纪', '记'), n.replace('记', '纪'), short, short?.replace(/^约([一二三])$/, (_m, d) => `约${'壹贰叁'['一二三'.indexOf(d)]}`)]) if (x) zh.set(x, i);
  });
  const names = [...zh.keys()].sort((a, b) => b.length - a.length).join('|');
  // 撒母耳记下八章 · 撒母耳记下二十一15～22 · 王上二十二1 · 六章31～46节 · (after one with a book) ，十二29～31
  const zhRe = new RegExp(`(${names})?(${CN_NUM})(?:([章篇])(?:\\s*(\\d{1,3})(?:\\s*[～~\\-–—至]\\s*(\\d{1,3}))?\\s*节?)?|(\\d{1,3})(?:\\s*[～~\\-–—至]\\s*(\\d{1,3}))?)`, 'g');
  // Dan 3:28-30 · 2 Sam. 7:1 · Genesis 1:1–3
  const enRe = /\b([123]\s?)?([A-Z][a-z]{1,14})\.?\s+(\d{1,3}):(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?/g;
  // 代下 2:8 · 王上 10:18-20
  const zhNumRe = new RegExp(`(${names})\\s*(\\d{1,3})\\s*[:：]\\s*(\\d{1,3})(?:\\s*[-–—~～]\\s*(\\d{1,3}))?`, 'g');
  // 7:6-7 with no book: in the book being read, or the one just named before it (；3:4)
  const bareRe = /(\d{1,3})\s*[:：]\s*(\d{1,3})(?:\s*[-–—~～]\s*(\d{1,3}))?(?![\d:：])/g;
  const SHORT_EN: Record<string, number> = { mt: 39, mk: 40, lk: 41, jn: 42 };
  const en = (num: string | undefined, word: string) => {
    const key = `${num ? num.trim() : ''}${word}`.toLowerCase();
    let i = OSIS_BOOKS.findIndex((o) => o.toLowerCase() === key);
    if (i < 0) i = REF_EN.findIndex((o) => o.toLowerCase() === key);
    if (i < 0 && key in SHORT_EN) i = SHORT_EN[key];
    if (i < 0 && word.length >= 2) i = BOOKS.findIndex((b) => b.name.replace(/\s+/g, '').toLowerCase().startsWith(key));
    return i;
  };
  return { zh, zhRe, enRe, en, zhNumRe, bareRe };
}

/**
 * The Bible references in a piece of commentary text (as the web app's linkBibleRefs). A Chinese one with no book name is
 * in the same book as the one just before it (，十二29～31), or with 章 in the book being read (六章31～46节, or after a
 * "see": 见九27); bare verse marks like a comment's own 十六42 stay as they are. `book`: the one being read (null: no
 * bare references).
 */
export function findRefs(text: string, book: string | null): RefHit[] {
  const p = (patterns ||= makePatterns());
  if (!/\d|[章篇]/.test(text)) return [];
  const here = book ? BOOKS.findIndex((b) => b.id === book) : -1;
  const found: RefHit[] = [];
  let last: { end: number; i: number } | null = null;
  for (const m of text.matchAll(p.zhRe)) {
    const [all, name, cn, zhang, v1a, v2a, v1b, v2b] = m;
    const idx = m.index!;
    const v1 = +(v1a || v1b) || null;
    const v2 = +(v2a || v2b) || null;
    let i = name ? p.zh.get(name)! : -1;
    if (!name) {
      const joined = last && /^\s*[，,、；;及和与]\s*$/.test(text.slice(last.end, idx));
      const see = /(见|参看|参阅|参照|参考|对照|比较|参|cf\.?)\s*第?\s*$/i.test(text.slice(Math.max(0, idx - 6), idx));
      if (joined) i = last!.i;
      else if ((zhang && v1) || (see && (zhang || v1))) i = here;
      else { last = null; continue; }
    } else if (!zhang && !v1) { last = null; continue; }
    const meta = BOOKS[i];
    const ch = numberOf(cn);
    if (!meta || !(ch >= 1 && ch <= meta.chapters)) { last = null; continue; }
    found.push({ start: idx, end: idx + all.length, book: meta.id, ch, v1, v2 });
    last = { end: idx + all.length, i };
  }
  for (const m of text.matchAll(p.enRe)) {
    const meta = BOOKS[p.en(m[1], m[2])];
    if (!meta || !(+m[3] >= 1 && +m[3] <= meta.chapters)) continue;
    found.push({ start: m.index!, end: m.index! + m[0].length, book: meta.id, ch: +m[3], v1: +m[4], v2: +m[5] || null });
  }
  for (const m of text.matchAll(p.zhNumRe)) {
    const meta = BOOKS[p.zh.get(m[1])!];
    if (!meta || !(+m[2] >= 1 && +m[2] <= meta.chapters)) continue;
    found.push({ start: m.index!, end: m.index! + m[0].length, book: meta.id, ch: +m[2], v1: +m[3], v2: +m[4] || null });
  }
  // (Bare chapter:verse, last, so a reference with its book named, starting earlier, keeps its place.)
  found.sort((a, b) => a.start - b.start);
  for (const m of text.matchAll(p.bareRe)) {
    const idx = m.index!;
    if (found.some((f) => idx < f.end && idx + m[0].length > f.start)) continue;
    const before = text.slice(0, idx);
    // (Not after an unknown book name, a number, or a time of day — 下午3:30, 3:30 pm.)
    if (/[A-Za-z]\.?\s*$|[\d.:]$|(上午|下午|晚上|早上|凌晨|中午|傍晚|清晨|夜里|点钟)\s*$/.test(before) || /^\s*([ap]\.?m\b|点|时)/i.test(text.slice(idx + m[0].length))) continue;
    const prev = [...found].reverse().find((f) => f.end <= idx);
    const bk = prev && /^\s*[;；,，、及和与]\s*$/.test(text.slice(prev.end, idx)) ? prev.book : here >= 0 ? BOOKS[here].id : null;
    const meta = bk ? BOOKS.find((b) => b.id === bk) : undefined;
    if (!meta || !(+m[1] >= 1 && +m[1] <= meta.chapters)) continue;
    found.push({ start: idx, end: idx + m[0].length, book: meta.id, ch: +m[1], v1: +m[2], v2: +m[3] || null });
    found.sort((a, b) => a.start - b.start);
  }
  // (Overlapping ones: the first wins.)
  const out: RefHit[] = [];
  for (const f of found.sort((a, b) => a.start - b.start)) if (!out.length || f.start >= out[out.length - 1].end) out.push(f);
  return out;
}

/* ---------- Strong's numbers (G3704, H430) ---------- */
export const STRONGS_RE = /(?<![A-Za-z0-9])([GH])0*(\d{1,4})(?![0-9])/g;
export const strongsIds = (text: string) => [...new Set([...text.matchAll(STRONGS_RE)].map((m) => m[1] + m[2]))];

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
