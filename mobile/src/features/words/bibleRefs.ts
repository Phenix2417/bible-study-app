// Bible references and Strong's numbers written out in plain text: one finder for the dictionary panel's entries and the
// commentary page (the web app's linkBibleRefs and STRONGS_RE, public/app.js "Bible references in commentary text").
// Pure functions: no React here. features/commentary/text.ts re-exports what it uses.
import { BOOKS, ZH_BOOKS } from '../../lib/bible';

/* ---------- Bible books as references name them ---------- */
// OSIS book abbreviations, in Bible order (the same order as BOOKS).
export const OSIS_BOOKS = 'Gen Exod Lev Num Deut Josh Judg Ruth 1Sam 2Sam 1Kgs 2Kgs 1Chr 2Chr Ezra Neh Esth Job Ps Prov Eccl Song Isa Jer Lam Ezek Dan Hos Joel Amos Obad Jonah Mic Nah Hab Zeph Hag Zech Mal Matt Mark Luke John Acts Rom 1Cor 2Cor Gal Eph Phil Col 1Thess 2Thess 1Tim 2Tim Titus Phlm Heb Jas 1Pet 2Pet 1John 2John 3John Jude Rev'.split(' ');
// The usual Chinese abbreviations (创 出 利 … 启) and short English forms (Ge Ex Le …), in Bible order.
export const REF_ZH = '创 出 利 民 申 书 士 得 撒上 撒下 王上 王下 代上 代下 拉 尼 斯 伯 诗 箴 传 歌 赛 耶 哀 结 但 何 珥 摩 俄 拿 弥 鸿 哈 番 该 亚 玛 太 可 路 约 徒 罗 林前 林后 加 弗 腓 西 帖前 帖后 提前 提后 多 门 来 雅 彼前 彼后 约一 约二 约三 犹 启'.split(' ');
export const REF_EN = 'Ge Ex Le Nu De Jos Jud Ru 1Sa 2Sa 1Ki 2Ki 1Ch 2Ch Ezr Ne Es Job Ps Pr Ec So Isa Jer La Eze Da Ho Joe Am Ob Jon Mic Na Hab Zep Hag Zec Mal Mt Mr Lu Joh Ac Ro 1Co 2Co Ga Eph Php Col 1Th 2Th 1Ti 2Ti Tit Phm Heb Jas 1Pe 2Pe 1Jo 2Jo 3Jo Jude Re'.split(' ');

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

/* ---------- Bible references ---------- */
/** A reference found in text: the book (BOOKS id), chapter, verses (null: the whole chapter), and where it is. */
export type RefHit = { book: string; ch: number; v1: number | null; v2: number | null; start: number; end: number };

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
  // 撒母耳记下八章 · 撒母耳记下二十一15～22 · 王上二十二1 · 诗十一：6 · 六章31～46节 · (after one with a book) ，十二29～31
  const zhRe = new RegExp(`(${names})?(${CN_NUM})(?:([章篇])(?:\\s*(\\d{1,3})(?:\\s*[～~\\-–—至]\\s*(\\d{1,3}))?\\s*节?)?|\\s*[:：]?\\s*(\\d{1,3})(?:\\s*[～~\\-–—至]\\s*(\\d{1,3}))?)`, 'g');
  // Dan 3:28-30 · 2 Sam. 7:1 · Genesis 1:1–3
  const enRe = /\b([123]\s?)?([A-Z][a-z]{1,14})\.?\s+(\d{1,3}):(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?/g;
  // 代下 2:8 · 王上 10:18-20 · 约翰福音 3:16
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
 * The Bible references in a piece of text (as the web app's linkBibleRefs). A Chinese one with no book name is in the
 * same book as the one just before it (，十二29～31), or with 章 in the book being read (六章31～46节, or after a "see":
 * 见九27); bare verse marks like a comment's own 十六42 stay as they are. A bare 3:4 is in the book just named before it
 * (；3:4), else in the book being read. `book`: the one being read (null, as in the dictionary: only those after a named
 * one).
 */
export function findRefs(text: string, book: string | null): RefHit[] {
  const p = (patterns ||= makePatterns());
  if (!/\d|[章篇]/.test(text)) return [];
  const here = book ? BOOKS.findIndex((b) => b.id === book) : -1;
  const found: RefHit[] = [];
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
  const named = [...found];
  let last: { end: number; book: string } | null = null;
  for (const m of text.matchAll(p.zhRe)) {
    const [all, name, cn, zhang, v1a, v2a, v1b, v2b] = m;
    const idx = m.index!;
    const v1 = +(v1a || v1b) || null;
    const v2 = +(v2a || v2b) || null;
    let bk: string | null = name ? BOOKS[p.zh.get(name)!]?.id || null : null;
    if (!name) {
      // (Joined to the one just before it — this kind, or one in digits: 约翰福音 3:16，十二29～31.)
      const prev: { end: number; book: string } | undefined = ([...named.filter((f) => f.end <= idx), ...(last ? [last] : [])] as { end: number; book: string }[]).sort((a, b) => a.end - b.end).pop();
      const joined = prev && /^\s*[，,、；;及和与]\s*$/.test(text.slice(prev.end, idx));
      const see = /(见|参看|参阅|参照|参考|对照|比较|参|cf\.?)\s*第?\s*$/i.test(text.slice(Math.max(0, idx - 6), idx));
      if (joined) bk = prev!.book;
      else if ((zhang && v1) || (see && (zhang || v1))) bk = here >= 0 ? BOOKS[here].id : null;
      else { last = null; continue; }
    } else if (!zhang && !v1) { last = null; continue; }
    const meta: (typeof BOOKS)[number] | undefined = bk ? BOOKS.find((b) => b.id === bk) : undefined;
    const ch = numberOf(cn);
    if (!meta || !(ch >= 1 && ch <= meta.chapters)) { last = null; continue; }
    // (Spaces after it are the text's.)
    const used = all.replace(/[\s:：]+$/, '');
    found.push({ start: idx, end: idx + used.length, book: meta.id, ch, v1, v2 });
    last = { end: idx + used.length, book: meta.id };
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

/* ---------- Strong's numbers ---------- */
/** Strong's numbers in text: G3704, H430, G03704, (and FHL's raw SNG01096) — not inside other words or numbers. */
export const STRONGS_RE = /(?<![A-Za-z0-9])(?:SN)?([GH])0*(\d{1,4})(?![0-9])/g;
/** The Strong's numbers in text, each once, as G3704 / H430. */
export const strongsIds = (text: string) => [...new Set([...text.matchAll(STRONGS_RE)].map((m) => m[1] + m[2]))];
