// Bible references inside dictionary text, as tappable pieces (the web app's osisLinks, withVerseLinks and
// linkBibleRefs). Text becomes segments: plain text, a reference (opens the Bible reader) or a cross-reference to
// another entry (looks that word up).
import { BOOKS } from '../../lib/bible';
import { findRefs, OSIS_BOOKS, REF_EN, REF_ZH } from './bibleRefs';

export type Ref = { book: string; chapter: number; v1: number | null; v2: number | null };
export type Seg = { text: string; ref?: Ref; xref?: string };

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

/**
 * References written out in ordinary text (Wikipedia, theology's key verses, the parts of an entry outside its marked
 * ones): "Exodus 34:6", "1 Cor. 15:10", "约翰福音 3:16", "约 3:16", "诗十一：6", "王上二十二1", "撒母耳记下八章", and after
 * one of them a bare "；3:4" or "，十二29～31" — the same finder as the commentary page's (./bibleRefs). `book`: the one
 * being read, for bare references with nothing before them (the dictionary gives none, as the web app's does).
 */
export function refSegments(text: string, book: string | null = null): Seg[] {
  const out: Seg[] = [];
  let at = 0;
  for (const f of findRefs(String(text), book)) {
    out.push({ text: text.slice(at, f.start) }, { text: text.slice(f.start, f.end), ref: { book: f.book, chapter: f.ch, v1: f.v1, v2: f.v2 ?? f.v1 } });
    at = f.end;
  }
  out.push({ text: text.slice(at) });
  return out.filter((x) => x.text !== '');
}

/** Plain pieces of already-split text, searched for written-out references too. */
export const withPlainRefs = (segs: Seg[], book: string | null = null) => segs.flatMap((s) => (s.ref || s.xref ? [s] : refSegments(s.text, book)));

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
