// Bible references inside dictionary text, as tappable pieces (the web app's osisLinks, withVerseLinks and a lighter
// linkBibleRefs). Text becomes segments: plain text, a reference (opens the Bible reader) or a cross-reference to
// another entry (looks that word up).
import { BOOKS, ZH_BOOKS } from '../../lib/bible';

export type Ref = { book: string; chapter: number; v1: number | null; v2: number | null };
export type Seg = { text: string; ref?: Ref; xref?: string };

// OSIS book abbreviations, in Bible order (the same order as BOOKS).
const OSIS_BOOKS = 'Gen Exod Lev Num Deut Josh Judg Ruth 1Sam 2Sam 1Kgs 2Kgs 1Chr 2Chr Ezra Neh Esth Job Ps Prov Eccl Song Isa Jer Lam Ezek Dan Hos Joel Amos Obad Jonah Mic Nah Hab Zeph Hag Zech Mal Matt Mark Luke John Acts Rom 1Cor 2Cor Gal Eph Phil Col 1Thess 2Thess 1Tim 2Tim Titus Phlm Heb Jas 1Pet 2Pet 1John 2John 3John Jude Rev'.split(' ');
// The topical Bible's short forms (Chinese and English).
const REF_ZH = '创 出 利 民 申 书 士 得 撒上 撒下 王上 王下 代上 代下 拉 尼 斯 伯 诗 箴 传 歌 赛 耶 哀 结 但 何 珥 摩 俄 拿 弥 鸿 哈 番 该 亚 玛 太 可 路 约 徒 罗 林前 林后 加 弗 腓 西 帖前 帖后 提前 提后 多 门 来 雅 彼前 彼后 约一 约二 约三 犹 启'.split(' ');
const REF_EN = 'Ge Ex Le Nu De Jos Jud Ru 1Sa 2Sa 1Ki 2Ki 1Ch 2Ch Ezr Ne Es Job Ps Pr Ec So Isa Jer La Eze Da Ho Joe Am Ob Jon Mic Na Hab Zep Hag Zec Mal Mt Mr Lu Joh Ac Ro 1Co 2Co Ga Eph Php Col 1Th 2Th 1Ti 2Ti Tit Phm Heb Jas 1Pe 2Pe 1Jo 2Jo 3Jo Jude Re'.split(' ');
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const REF_BOOK = new Map<string, number>([...REF_ZH.map((a, i) => [a, i] as [string, number]), ...REF_EN.map((a, i) => [a, i] as [string, number])]);
const REF_BOOK_RE = [...REF_BOOK.keys()].sort((a, b) => b.length - a.length).map(esc).join('|');
const REF_ONE = new RegExp(`^(${REF_BOOK_RE})?\\s*(\\d+)(?::(\\d+))?(?:[-–](\\d+))?$`);

const okChapter = (i: number, ch: number) => i >= 0 && i < BOOKS.length && ch >= 1 && ch <= BOOKS[i].chapters;
const mkRef = (i: number, ch: number, v1: number | null, v2: number | null): Ref => ({ book: BOOKS[i].id, chapter: ch, v1, v2: v2 ?? v1 });

/** Text without the ⟦…|…⟧ marks. */
export const plainOsis = (text: string) => String(text).replace(/⟦[^|⟧]*\|([^⟧]*)⟧/g, '$1');

/** Cut a long entry at a word boundary, without leaving an empty bullet line at the end. */
export const shorten = (full: string, limit: number) => (full.length > limit ? `${full.slice(0, limit).replace(/\s+\S*$/, '').replace(/\n[•·\s]*$/, '')}…` : full);

/** Cut text with ⟦references⟧ at a word boundary, never inside a reference. */
export function shortenOsis(full: string, limit: number) {
  let n = 0, i = 0;
  while (i < full.length && n < limit) {
    if (full[i] === '⟦') {
      const j = full.indexOf('⟧', i);
      n += plainOsis(full.slice(i, j + 1)).length;
      i = j + 1;
    } else {
      n++;
      i++;
    }
  }
  return i >= full.length ? full : `${full.slice(0, i).replace(/\s+[^\s⟧]*$/, '')}…`;
}

/** Easton / ISBE text: ⟦Gen.6.8|Gen. 6:8⟧ is a reference, ⟦@abraham|ABRAHAM⟧ another entry. */
export function osisSegments(text: string): Seg[] {
  const out: Seg[] = [];
  let last = 0;
  for (const m of String(text).matchAll(/⟦([^|⟧]*)\|([^⟧]*)⟧/g)) {
    out.push({ text: text.slice(last, m.index) });
    last = m.index! + m[0].length;
    if (m[1].startsWith('@')) {
      out.push({ text: m[2], xref: m[1].slice(1) });
      continue;
    }
    const [from, to] = m[1].split('-');
    const [b, c, v] = from.split('.');
    const end = to?.split('.');
    const i = OSIS_BOOKS.indexOf(b), ch = +c, v1 = v ? +v : null;
    const v2 = end && end[0] === b && +end[1] === ch && end[2] ? +end[2] : v1;
    out.push(okChapter(i, ch) ? { text: m[2], ref: mkRef(i, ch, v1, v2) } : { text: m[2] });
  }
  out.push({ text: text.slice(last) });
  return out.filter((x) => x.text !== '');
}

/** The topical Bible's references, inside （…） or (…): （约 4:24; 林后 3:17） / (Joh 4:24; 2Co 3:17; 9:4-6, 45). */
export function topicSegments(text: string): Seg[] {
  const out: Seg[] = [];
  let last = 0;
  for (const m of String(text).matchAll(/([（(])([^）)]*)([）)])/g)) {
    out.push({ text: text.slice(last, m.index) + m[1] });
    let book: number | null = null, chapter: number | null = null, hadVerse = false;
    for (const part of m[2].split(/([;,；，])/)) {
      if (/^[;,；，]$/.test(part)) {
        if (part === ';' || part === '；') hadVerse = false;
        out.push({ text: part });
        continue;
      }
      const lead = part.match(/^\s*/)![0];
      const r = part.trim().match(REF_ONE);
      if (!r) {
        out.push({ text: part });
        book = null;
        continue;
      }
      const [, b, x, y, z] = r;
      let v1: number | null, v2: number | null, ch: number;
      if (b) { book = REF_BOOK.get(b)!; ch = +x; v1 = y ? +y : null; v2 = z ? +z : v1; }
      else if (y) { ch = +x; v1 = +y; v2 = z ? +z : v1; } // 9:4-6 (same book)
      else if (hadVerse && chapter) { ch = chapter; v1 = +x; v2 = z ? +z : v1; } // ,45 (same chapter)
      else { ch = +x; v1 = null; v2 = null; } // a whole chapter
      if (book == null || !okChapter(book, ch)) {
        out.push({ text: part });
        continue;
      }
      chapter = ch;
      hadVerse = v1 != null;
      out.push({ text: lead }, { text: part.trim(), ref: mkRef(book, ch, v1, v2) });
    }
    out.push({ text: m[3] });
    last = m.index! + m[0].length;
  }
  out.push({ text: text.slice(last) });
  return merge(out.filter((x) => x.text !== ''));
}

// Plain text references: "Exodus 34:6", "1 Cor. 15:10", "John 1:16-17", "约翰福音 3:16", "约 3:16".
const ZH_NAMES = new Map<string, number>();
ZH_BOOKS.forEach((n, i) => {
  for (const x of [n, n.replace('纪', '记'), n.replace('记', '纪'), REF_ZH[i]]) if (x) ZH_NAMES.set(x, i);
});
const ZH_RE = new RegExp(`(${[...ZH_NAMES.keys()].sort((a, b) => b.length - a.length).map(esc).join('|')})\\s*(\\d{1,3})\\s*[:：]\\s*(\\d{1,3})(?:\\s*[-–—~～]\\s*(\\d{1,3}))?`, 'g');
const EN_RE = /\b([123]\s?)?([A-Z][a-z]{1,14})\.?\s+(\d{1,3}):(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?/g;
const SHORT_EN: Record<string, number> = { mt: 39, mk: 40, lk: 41, jn: 42 };
function enBook(num: string | undefined, word: string) {
  const key = `${num ? num.trim() : ''}${word}`.toLowerCase();
  let i = OSIS_BOOKS.findIndex((o) => o.toLowerCase() === key);
  if (i < 0) i = REF_EN.findIndex((o) => o.toLowerCase() === key);
  if (i < 0 && key in SHORT_EN) i = SHORT_EN[key];
  if (i < 0 && word.length >= 2) i = BOOKS.findIndex((b) => b.name.replace(/\s+/g, '').toLowerCase().startsWith(key));
  return i;
}

/** Find references written out in ordinary text (Wikipedia, theology's key verses). */
export function refSegments(text: string): Seg[] {
  const found: { start: number; end: number; ref: Ref }[] = [];
  for (const m of String(text).matchAll(EN_RE)) {
    const i = enBook(m[1], m[2]);
    if (!okChapter(i, +m[3])) continue;
    found.push({ start: m.index!, end: m.index! + m[0].length, ref: mkRef(i, +m[3], +m[4], m[5] ? +m[5] : null) });
  }
  for (const m of String(text).matchAll(ZH_RE)) {
    const i = ZH_NAMES.get(m[1])!;
    if (!okChapter(i, +m[2])) continue;
    found.push({ start: m.index!, end: m.index! + m[0].length, ref: mkRef(i, +m[2], +m[3], m[4] ? +m[4] : null) });
  }
  found.sort((a, b) => a.start - b.start);
  const out: Seg[] = [];
  let at = 0;
  for (const f of found) {
    if (f.start < at) continue;
    out.push({ text: text.slice(at, f.start) }, { text: text.slice(f.start, f.end), ref: f.ref });
    at = f.end;
  }
  out.push({ text: text.slice(at) });
  return out.filter((x) => x.text !== '');
}

/** Plain pieces of already-split text, searched for written-out references too. */
export const withPlainRefs = (segs: Seg[]) => segs.flatMap((s) => (s.ref || s.xref ? [s] : refSegments(s.text)));

function merge(segs: Seg[]) {
  const out: Seg[] = [];
  for (const s of segs) {
    const prev = out[out.length - 1];
    if (prev && !prev.ref && !prev.xref && !s.ref && !s.xref) prev.text += s.text;
    else out.push({ ...s });
  }
  return out;
}

/** "John 1:16–17", for an accessibility label. */
export const refLabel = (r: Ref) => `${BOOKS.find((b) => b.id === r.book)?.name || r.book} ${r.chapter}${r.v1 ? `:${r.v1}${r.v2 && r.v2 !== r.v1 ? `–${r.v2}` : ''}` : ''}`;
