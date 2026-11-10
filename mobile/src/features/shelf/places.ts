// Where in a book a note or bookmark is, by what's printed there (as app.js placeIn / printedPlace): the chapter's
// heading (the highest-level heading before the place — or a short title line at the top of a chapter without
// headings) and the subtitle under it (the nearest heading between that and the place). A PDF: its page number.
// The words come out through the interface's translation, as the web app's page text does ("Chapter 2" → 第 2 章).
import { BOOK_BLOCKS, type Ebook, type PEl, type PNode } from './epub';
import type { ShelfBook } from './store';
import { t } from './strings';

const NUMBER_ONLY = /^(第\s*[\d一二三四五六七八九十百千零〇两]+\s*[章节節课課卷篇部回讲講单元]|(chapter|part|lesson|section|unit|book|day|week)\s+([\divxlc]+|[a-z]+)|[\divxlc]+[.)]?)$/i;
const REF = /^[^:：\d]{0,12}?(?:\d\s?\p{L}+\.?\s+)?(\d{1,3})\s*[:：]\s*(\d{1,3})(?!\d)/u;

/** A block's words as read: line breaks as spaces, without footnote numbers. */
function textOf(n: PNode): string {
  const walk = (x: PNode): string => {
    if (x.t === 'text') return x.s;
    if (x.tag === 'br') return ' ';
    if ((x.tag === 'sup' && x.children.some((k) => k.t === 'el' && k.tag === 'a')) || (x.tag === 'a' && x.children.some((k) => k.t === 'el' && k.tag === 'sup'))) {
      const s = x.children.map(walk).join('');
      if (/^\s*\[?\d{1,3}\]?\s*$/.test(s)) return '';
    }
    return x.children.map(walk).join('');
  };
  return walk(n).replace(/\[\d{1,3}\]/g, '').replace(/\s+/g, ' ').trim();
}
const hasBlockInside = (el: PEl): boolean => el.children.some((c) => c.t === 'el' && (BOOK_BLOCKS.has(c.tag) || hasBlockInside(c)));
function blocksOf(root: PEl) {
  const out: PEl[] = [];
  const walk = (el: PEl) => { for (const c of el.children) if (c.t === 'el') { if (BOOK_BLOCKS.has(c.tag) && !hasBlockInside(c)) out.push(c); else walk(c); } };
  walk(root);
  return out;
}
const allLink = (el: PEl) => {
  const links: string[] = [];
  const walk = (x: PNode) => { if (x.t !== 'el') return; if (x.link || x.href || x.tag === 'a') { links.push(textOf(x)); return; } x.children.forEach(walk); };
  walk(el);
  return links.length > 0 && links.join('') === textOf(el);
};

const rendered = new Map<string, Promise<PEl | null>>();
const chapterOf = (b: ShelfBook, book: Ebook, ch: number) => {
  const key = `${b.id}:${ch}`;
  if (!rendered.has(key)) rendered.set(key, book.render(ch).catch(() => null));
  return rendered.get(key)!;
};

async function printedPlace(b: ShelfBook, book: Ebook, chapter: number, { block = 0, endBlock = 0, frac = null as number | null } = {}) {
  for (let ch = chapter, back = 0; ch >= 0 && back < 6; ch--, back++) {
    if (ch >= book.chapters.length) continue;
    const d = await chapterOf(b, book, ch);
    if (!d) return null;
    const blocks = blocksOf(d);
    let upTo = blocks.length;
    if (ch === chapter) upTo = block ? Math.min(block, blocks.length) : frac != null ? Math.max(1, Math.ceil(frac * blocks.length)) : blocks.length;
    while (upTo < blocks.length && upTo > 0 && NUMBER_ONLY.test(textOf(blocks[upTo - 1])) && /^h[1-6]$/.test(blocks[upTo].tag)) upTo++;
    const firstLong = blocks.findIndex((el) => textOf(el).length > 80);
    type Head = { text: string; level: number; i: number; lead?: boolean };
    let heads: Head[] = [];
    blocks.slice(0, upTo).forEach((el, i) => {
      const text = textOf(el);
      if (!text || text.length > 100) return;
      const tag = /^h([1-6])$/.exec(el.tag);
      if (tag) heads.push({ text, level: +tag[1], i });
      else if ((firstLong < 0 || i < firstLong) && text.length <= 60 && !allLink(el) && !/[.。!?！？”":：]$/.test(text)) heads.push({ text, level: 0, lead: true, i });
    });
    heads = heads.reduce<Head[]>((out, x) => {
      const prev = out[out.length - 1];
      if (prev && prev.i === x.i - 1 && NUMBER_ONLY.test(prev.text) && !NUMBER_ONLY.test(x.text)) out[out.length - 1] = { ...prev, text: `${prev.text} ${x.text}`, level: Math.min(prev.level, x.level), i: x.i };
      else out.push(x);
      return out;
    }, []);
    const firstHead = heads.findIndex((x) => !x.lead);
    const cand = firstHead < 0 ? heads : heads.filter((x, k) => !x.lead || k < firstHead);
    if (!cand.length) continue;
    const top = Math.min(...cand.map((x) => x.level));
    const c = top === 0 ? cand.findIndex((x) => x.level === 0) : cand.map((x) => x.level).lastIndexOf(top);
    const sub = cand.slice(c + 1).filter((x) => x.level > top || x.level === 0).at(-1);
    let main = cand[c].text;
    if (ch === chapter && blocks.filter((el) => REF.test(textOf(el).slice(0, 24))).length >= 3) {
      const verseAt = (i: number) => { for (let k = i; k >= 0 && k > i - 12; k--) { const m = REF.exec(textOf(blocks[k]).slice(0, 24)); if (m) return m; } return null; };
      const v1 = verseAt(upTo - 1), v2 = endBlock ? verseAt(Math.min(endBlock, blocks.length) - 1) : null;
      if (v1) {
        const range = v2 && v2[1] === v1[1] && +v2[2] > +v1[2] ? `${v1[2]}–${v2[2]}` : v1[2];
        main = new RegExp(`\\b${v1[1]}$`).test(main) ? `${main}:${range}` : `${main} ${v1[1]}:${range}`;
      }
    }
    return { main, sub: sub?.text || null };
  }
  return null;
}

export type PlaceName = { main: string; sub: string | null };
/** A place's name: { main, sub }. pageText: a PDF's page as printed (else its number). */
/** (translate: false — as on the web app's note cards, whose titles are shown as printed.) */
export async function placeIn(b: ShelfBook, book: Ebook | null, chapter: number, printed: string | null = null, where: { block?: number; endBlock?: number; frac?: number | null } = {}, translate = true): Promise<PlaceName> {
  const tr = (s: string) => (translate ? t(s) : s);
  if (b.format === 'pdf') return { main: t(`Page ${printed || chapter + 1}`), sub: null };
  const seen = book ? await printedPlace(b, book, chapter, where).catch(() => null) : null;
  if (seen) return { main: tr(seen.main), sub: seen.sub ? tr(seen.sub) : null };
  return { main: book?.chapterTitle(chapter) ? tr(book.chapterTitle(chapter)) : t(`Chapter ${chapter + 1}`), sub: null };
}
