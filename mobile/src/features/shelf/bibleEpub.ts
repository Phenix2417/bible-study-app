// A Bible ebook the person owns, read into books / chapters / verses — ported from public/epub.js parseBibleEpub (the
// same verse detection: verse ids, chapter and verse number markers, or paragraphs that start with their reference).
import { attr, body, findAll, findFirst, parseDoc, textContent, type DElement, type DNode } from './dom';
import { openEbook, resolvePath, type Ebook } from './epub';
import { CATHOLIC_BOOKS } from '../../lib/bible';
import { ZH_BOOK_NAMES, ZH_CATHOLIC_NAMES } from './zhBookNames';

export type BibleVerse = [string, 1?] | [string];
export type BibleData = Record<string, BibleVerse[][]>;
export type BibleBook = { id: string; name: string; chapters: number };
export type ParsedBible = {
  title: string; lang: string; data: BibleData;
  /** What the ebook calls its books. */
  names?: Record<string, string>;
  report: { verses: number; byIds: number; byMarkers: number; byRefs?: number; books: number };
  alt?: { lang: string; data: BibleData; report: { verses: number; books: number } } | null;
};

const OSIS = ['Gen', 'Exod', 'Lev', 'Num', 'Deut', 'Josh', 'Judg', 'Ruth', '1Sam', '2Sam', '1Kgs', '2Kgs', '1Chr', '2Chr', 'Ezra',
  'Neh', 'Esth', 'Job', 'Ps', 'Prov', 'Eccl', 'Song', 'Isa', 'Jer', 'Lam', 'Ezek', 'Dan', 'Hos', 'Joel', 'Amos', 'Obad', 'Jonah',
  'Mic', 'Nah', 'Hab', 'Zeph', 'Hag', 'Zech', 'Mal', 'Matt', 'Mark', 'Luke', 'John', 'Acts', 'Rom', '1Cor', '2Cor', 'Gal', 'Eph',
  'Phil', 'Col', '1Thess', '2Thess', '1Tim', '2Tim', 'Titus', 'Phlm', 'Heb', 'Jas', '1Pet', '2Pet', '1John', '2John', '3John', 'Jude', 'Rev'];
export function bookKey(name: string) {
  return String(name).toLowerCase()
    .replace(/\bfirst\b|\bi\b(?=\s)/g, '1').replace(/\bsecond\b|\bii\b(?=\s)/g, '2').replace(/\bthird\b|\biii\b(?=\s)/g, '3')
    .replace(/\b(the|book|of|gospel|according|to|letter|letters|epistle|general|paul|apostles?|st|saint|prophet|prophecy)\b/g, ' ')
    .replace(/\bpsalm\b/g, 'psalms').replace(/\bsong\s+songs\b|\bcanticles?\b|\bsong\s+solomon\b/g, 'songofsolomon')
    .replace(/\bqoheleth\b/g, 'ecclesiastes').replace(/\bapocalypse\b|\brevelations\b/g, 'revelation')
    .replace(/[^a-z0-9]/g, '');
}
// The books only Catholic Bibles have, by their English names and OSIS codes. ("Wisdom" alone is a book only in the
// table of contents: in the text it may well be a section's title.)
const CATHOLIC_EN: Record<string, string> = { tobit: 'tobit', judith: 'judith', '1maccabees': '1maccabees', '2maccabees': '2maccabees',
  wisdomsolomon: 'wisdom', sirach: 'sirach', ecclesiasticus: 'sirach', sirachecclesiasticus: 'sirach', ecclesiasticussirach: 'sirach', bensira: 'sirach',
  wisdombensira: 'sirach', wisdombensiraecclesiasticus: 'sirach', wisdomsirach: 'sirach', wisdomjesussonsirach: 'sirach', baruch: 'baruch' };
const CATHOLIC_OSIS: Record<string, string> = { tob: 'tobit', jdt: 'judith', '1macc': '1maccabees', '2macc': '2maccabees', wis: 'wisdom', sir: 'sirach', bar: 'baruch' };
// English names that differ from the usual ones, kept as the ebook has them.
const EN_OTHER_NAMES = /^(song of songs|canticle of canticles|qoheleth|ecclesiasticus|ben sira|wisdom of ben sira|wisdom of solomon|apocalypse|acts of the apostles)$/i;
// Esther's Greek additions, which 思高 numbers 甲:1, 乙:1 … among the chapter's own verses. They're kept where they stand
// in the story, in the verse before them, each marked 〔甲1〕.
const ESTHER_ADDITION = /^\s*([甲乙丙丁戊己庚])\s*[:：]\s*(\d{1,2})\s*$/;
// (The edge of a line: nothing, a line break or a block.)
const lineEdge = (n?: DNode) => !n || (n.type !== 'text' && (n.local === 'br' || /^(p|div|h[1-6]|li|section)$/.test(n.local)));
const BLOCK = /^(p|div|li|blockquote|section|article|table|tr|td|dd|dt|ul|ol|pre|figure|h[1-6])$/;
const SKIP_CLASS = /foot|note|xref|cross|crossref|ref-?list|annotation|chapter-?title|psalm-?title|superscription|subtitle|heading|^title|\btitle\b|toc|copyright|(^|\s)(chap|sec|end)?fn\w*/i;
// (A page: as XHTML, or for a Kindle book's pages, as HTML.)
const pageDoc = (ep: Ebook, href: string, text: string) => parseDoc(text, { xml: ep.kind !== 'mobi' });
// A chapter's number marked by its id (ch_12, chap12, chapter-3), or the letter of one of Esther's Greek additions (ch_A).
const CHAPTER_ID = /^ch(?:ap(?:ter)?)?[-_.]?(\d{1,3}|[A-F])$/i;
const isBold = (el: DNode) => el.type !== 'text' && (el.local === 'b' || el.local === 'strong');
const chapterIdOf = (el: DElement) => { const m = CHAPTER_ID.exec(el.attrs.id || ''); return m && textContent(el).trim().toUpperCase() === m[1].toUpperCase() ? m[1].toUpperCase() : null; };
/** Links in pairs between the text and its notes: the note's side of each, by "page#id" (its link goes back to a letter
 *  or a sign standing earlier in the book, whose own link comes here). */
async function noteLinks(ep: Ebook) {
  const at = new Map<string, { to: string; sign: boolean; n: number }>();
  let n = 0;
  for (const { href } of ep.chapters) {
    const text = (await ep.zip!.text(href)) || '';
    for (const m of text.matchAll(/<a\b([^>]*)>([\s\S]{0,80}?)<\/a>/gi)) {
      const id = /\bid\s*=\s*["']([^"']+)/.exec(m[1])?.[1], to = /\bhref\s*=\s*["']([^"']*#[^"']+)/.exec(m[1])?.[1];
      if (!id || !to) continue;
      const [file, anchor] = to.split('#');
      at.set(`${href}#${id}`, { to: `${file ? resolvePath(href, file) : href}#${anchor}`, sign: /^(\[?[a-z]{1,2}\]?|[*†‡§¶]+)$/i.test(m[2].replace(/<[^>]*>/g, '').trim()), n: n++ });
    }
  }
  const notes = new Set<string>();
  for (const [id, x] of at) { const back = at.get(x.to); if (back && back.to === id && back.sign && back.n < x.n) notes.add(id); }
  return notes;
}
const isFootnoteLink = (el: DElement) => {
  if (el.local !== 'a') return false;
  const id = el.attrs.id || '', href = el.attrs.href || '';
  return (id.startsWith('f') && href.includes('#')) || id.startsWith('fn') || (href.includes('#b') && !!el.attrs.id);
};

export async function parseBibleEpub(u8: Uint8Array, books: BibleBook[]): Promise<ParsedBible> {
  const ep = await openEbook(u8);
  const byKey = new Map(books.map((b) => [bookKey(b.name), b]));
  byKey.set('psalms', books.find((b) => b.id === 'psalms')!); byKey.set('songofsolomon', books.find((b) => b.id === 'songofsolomon')!);
  const catholic = new Map(CATHOLIC_BOOKS.map((b) => [b.id, b]));
  for (const [k, id] of Object.entries(CATHOLIC_EN)) byKey.set(k, catholic.get(id)!);
  // (Chinese names: 和合本 and 思高, simplified and traditional.)
  const zhBook = new Map<string, BibleBook>();
  ZH_BOOK_NAMES.forEach((names, i) => { if (books[i]) for (const n of names) zhBook.set(n, books[i]); });
  for (const [id, names] of Object.entries(ZH_CATHOLIC_NAMES)) for (const n of names) zhBook.set(n, catholic.get(id)!);
  const zhKey = (text: string) => text.replace(/[\s　·・.、:：]/g, '').replace(/^(聖經|圣经)/, '');
  const findZh = (text: string) => {
    const t = zhKey(text);
    if (!t || t.length > 12) return null;
    return zhBook.get(t) || zhBook.get(t.replace(/[篇书書传傳]$/, '')) || null;
  };
  const findBook = (text: string) => (CJK_RE.test(text) ? findZh(text) : findEn(text));
  const names: Record<string, string> = {};
  const noteName = (b: BibleBook, text: string) => {
    if (names[b.id]) return;
    if (CJK_RE.test(text)) {
      const t = zhKey(text);
      names[b.id] = zhBook.has(t) ? t : t.replace(/[篇書书传傳]$/, '');
    } else if (EN_OTHER_NAMES.test(text.trim().replace(/^the\s+/i, ''))) names[b.id] = text.trim().replace(/^the\s+/i, '').toLowerCase().replace(/(^| )(?!of |the )[a-z]/g, (c) => c.toUpperCase());
  };
  const findEn = (text: string) => {
    const k = bookKey(text);
    if (!k || k.length > 24) return null;
    return byKey.get(k) || books.find((b) => bookKey(b.name) === k.replace(/s$/, '')) || null;
  };
  const osis = new Map(OSIS.map((c, i) => [c.toLowerCase(), books[i]]));
  for (const [k, id] of Object.entries(CATHOLIC_OSIS)) osis.set(k, catholic.get(id)!);
  const refParas = await countRefParagraphs(ep);
  if (refParas >= 50) return parseRefParagraphs(ep, books, findBook);

  const tocBook = new Map<string, BibleBook>();
  // (Books that start inside a page, at an anchor: "page#anchor" → the book.)
  const anchorBook = new Map<string, BibleBook>();
  for (const t of ep.toc) {
    const b = findBook(t.label) || (/^\s*(the\s+)?(book\s+of\s+)?wisdom\s*$/i.test(t.label) ? catholic.get('wisdom')! : null), href = ep.chapters[t.chapter]?.href;
    if (!b || !href) continue;
    noteName(b, t.label);
    if (t.anchor) { if (!anchorBook.has(`${href}#${t.anchor}`)) anchorBook.set(`${href}#${t.anchor}`, b); }
    else if (!tocBook.has(href)) tocBook.set(href, b);
  }
  let page = '';
  const notes = await noteLinks(ep);
  // (A block that is a note: it begins with the link back to where it belongs.)
  const isNote = (el: DElement) => {
    let x: DNode | undefined = el;
    while (x && x.type !== 'text') {
      if (x.local === 'a' && x.attrs.id && notes.has(`${page}#${x.attrs.id}`)) return true;
      x = x.children.find((k) => k.type !== 'text' || /\S/.test(k.value));
    }
    return false;
  };
  // Chapters marked by ids ("ch_12" round the number), as in the NABRE: then every chapter and verse is where its number
  // says, in whatever order, and what's in bold is a heading (within the verses' paragraphs too).
  let marked = 0;
  for (const { href } of ep.chapters) marked += ((await ep.zip!.text(href)) || '').match(/\bid\s*=\s*["']ch(?:ap(?:ter)?)?[-_.]?\d{1,3}["']/gi)?.length || 0;
  const strict = marked >= 100;
  let mute = 0, extra = '', joined = false, home = 0, away = false; // (in a heading; in one of Esther's additions; verses given together)

  const data: BibleData = {};
  let book: BibleBook | null = null, ch = 0, v = 0, blockStart = true, byIds = 0, byMarkers = 0;
  // (an addition standing before its chapter's first verse goes at that verse's start; `adding`: its text is being read)
  let lead: string | null = null, adding = false;
  const setVerse = (b: BibleBook, c: number, n: number) => {
    book = b; ch = c; v = n;
    const chapters = (data[b.id] ||= []);
    const verses = (chapters[ch - 1] ||= []);
    if (!verses[v - 1]) verses[v - 1] = blockStart || v === 1 ? ['', 1] : [''];
    if (lead) verses[v - 1][0] += `${lead} 〔${c}:${n}〕 `;
    lead = null; adding = false;
    blockStart = false;
  };
  const append = (t: string) => { if (mute) return; if (book && ch && v) data[book.id][ch - 1][v - 1][0] += t; else if (adding && lead !== null) lead += t; };
  // (a number: an element with at most a few characters of text)
  const num = (el: DElement) => { const t = el.children.length <= 3 ? textContent(el) : ''; const m = t.length <= 8 ? /^\s*(\d{1,3})\s*$/.exec(t) : null; return m ? +m[1] : 0; };
  const cls = (el: DElement) => `${el.attrs.class || ''} ${attr(el, 'type') || ''}`;

  const walk = (node: DNode, prev?: DNode, next?: DNode) => {
    if (node.type === 'text') {
      // (A verse's number the ebook forgot to mark, at a paragraph's start or after a heading: "18 The one who…", "7[But]…",
      // "12:1 for…" — only the very next one.)
      const at = strict && book && ch && !extra && !mute && (!prev || isBold(prev)) ? /^\s*(?:(\d{1,3}):)?(\d{1,3})(?=[\s[“‘(A-Z])\s*/.exec(node.value) : null;
      if (at && (at[1] ? +at[1] === ch + 1 && at[2] === '1' : +at[2] === v + 1)) { setVerse(book!, at[1] ? +at[1] : ch, +at[2]); append(node.value.slice(at[0].length)); return; }
      append(node.value);
      return;
    }
    const tag = node.local, c = cls(node), id = node.attrs.id || '';
    if (/^(script|style|head|nav|aside|title|meta|link)$/.test(tag)) return;
    // A book starting here (the table of contents points at this element).
    if (id && anchorBook.has(`${page}#${id}`)) {
      const b = anchorBook.get(`${page}#${id}`)!;
      book = b; ch = 0; v = 0; lead = null;
    }
    let m = /^v?(\d{1,2})(\d{3})(\d{3})$/.exec(id), idVerse = false;
    if (m && +m[1] >= 1 && +m[1] <= 66 && +m[2] >= 1 && +m[3] >= 1) { setVerse(books[+m[1] - 1], +m[2], +m[3]); byIds++; idVerse = true; }
    else if ((m = /^(?:v-?)?([1-3]?[A-Za-z]{2,6})[._](\d{1,3})[._](\d{1,3})$/.exec(id)) && osis.has(m[1].toLowerCase())) { setVerse(osis.get(m[1].toLowerCase())!, +m[2], +m[3]); byIds++; idVerse = true; }
    let txt: string | null = null;
    const text = () => (txt ??= textContent(node));
    if (idVerse && /^\s*\d{1,3}(\s*:\s*\d{1,3})?\s*$/.test(text())) return;
    if (tag === 'a' && /#/.test(node.attrs.href || '') && /^\s*(\[\w{1,5}\]|[a-z]{1,2}|\*|†|‡)\s*$/.test(text())) return;
    if (tag === 'a' && /^#/.test(node.attrs.href || '') && !/^\s*\d{1,3}\s*$/.test(text())) return;
    if (BLOCK.test(tag) && (findFirst(node, isFootnoteLink) || isNote(node))) return;
    if (strict && book) {
      const id = chapterIdOf(node);
      if (id) {
        if (/\d/.test(id)) { ch = home = +id; away = false; v = 0; extra = ''; adding = false; blockStart = true; byMarkers++; }
        else if ((book as BibleBook).id === 'esther') { extra = id; if (!v) { lead ??= ''; adding = true; } }
        return;
      }
      // ("(3)": back in the chapter after an addition; "Psalm 12", a title that's a paragraph)
      const t = text().length <= 24 ? text().replace(/[*†‡]/g, '').trim() : '';
      const back = !BLOCK.test(tag) && extra ? /^\((\d{1,2})\)$/.exec(t) : null;
      if (back) { ch = +back[1]; v = 0; extra = ''; return; }
      const titled = BLOCK.test(tag) ? /^(?:psalm|chapter)\s+(\d{1,3})$/i.exec(t) : null;
      if (titled) { ch = +titled[1]; v = 0; blockStart = true; byMarkers++; return; }
      if (tag === 'sup') {
        const at = /^(?:(\d{1,3}):)?(\d{1,3})\s*[a-d]?$/.exec(t);
        if (at && !findFirst(node, (e) => e.local === 'a')) {
          // ("7:53" under chapter 8's number: that verse's own chapter; then, numbers starting again, chapter 8.)
          if (at[1]) { ch = +at[1]; away = ch !== home; } else if (away && +at[2] <= v) { ch = home; away = false; }
          if (!ch && (book as BibleBook).chapters === 1) ch = 1;
          if (extra) append(` 〔${extra}${at[2]}〕 `);
          else if (ch && !(joined && data[(book as BibleBook).id]?.[ch - 1]?.[v - 1]?.[0].trim() === '')) setVerse(book, ch, +at[2]);
          joined = false;
          byMarkers++;
          return;
        }
        const run = /^(\d{1,3})([A-Z]\w*)$/.exec(t); // ("1I": the number and the word after it)
        if (run && ch) { setVerse(book, ch, +run[1]); append(run[2]); return; }
        if (t === ',') { joined = true; return; }
        if (/^[a-z*†‡]{0,2}$/.test(t) && node.children.some((k) => k.type !== 'text')) return; // (a note's letter)
      }
      if (isBold(node)) {
        mute++;
        node.children.forEach((k) => walk(k));
        mute--;
        return;
      }
    }
    if (SKIP_CLASS.test(c) && !/verse|chapter/i.test(c) && !(strict && findFirst(node, (e) => !!chapterIdOf(e)))) return;
    // Chinese Bibles: "27:40" in a small element starts that verse; "第28章" marks a chapter (what follows it, until the
    // next verse, is navigation); a short line of its own without sentence punctuation is a section title.
    if (!byIds && node.children.length <= 3 && !BLOCK.test(tag)) {
      const t = text();
      // (also "24:29,30", "24:29-30", "29:17~18": verses given together, the text kept in the first; "4:6a": part of a
      // verse the edition has moved; and "17:l1", a one typed as an L)
      const cv = t.length <= 16 ? /^\s*(\d{1,3})\s*[:：]\s*([\dl]{1,3})[a-d]{0,3}(?:\s*[-–~,，]\s*\d{1,3})?\s*$/.exec(t) : null;
      if (cv && book) { setVerse(book, +cv[1], +cv[2].replace(/l/g, '1')); byMarkers++; return; }
      const add = book && (book as BibleBook).id === 'esther' ? ESTHER_ADDITION.exec(t) : null;
      if (add) { if (!v) { lead ??= ''; adding = true; } append(` 〔${add[1]}${add[2]}〕 `); return; }
      if (t.length <= 12 && /^\s*第\s*[0-9一二三四五六七八九十百零〇]+\s*[章篇]\s*$/.test(t)) { v = 0; adding = false; blockStart = true; return; }
      const named = CJK_RE.test(t) && t.length <= 12 && (findFirst(node, (e) => anchorBook.has(`${page}#${e.attrs.id || ''}`)) || lineEdge(prev)) ? findBook(t) : null;
      if (named) { noteName(named, t); book = named; ch = 0; v = 0; lead = null; return; } // (a book's title)
      // (A title may name the verses it covers: "第一幕 互相傾慕（1:2-2:7）".)
      const title = t.trim().replace(/[（(][^（()）]*\d[^（()）]*[)）]$/, '').replace(/[:：](?=.)/, '');
      if ((v || lead !== null) && CJK_RE.test(t) && title.length <= 30 && !/[。，；：！？,;:!?]/.test(title) && lineEdge(prev) && lineEdge(next)) { blockStart = true; return; }
    }
    if (/^h[1-6]$/.test(tag)) {
      const t = text().replace(/\s+/g, ' ').trim();
      const b = findBook(t);
      if (b) { noteName(b, t); book = b; ch = 0; v = 0; return; }
      const cm = /^(?:chapter|psalm)\s+(\d{1,3})$/i.exec(t) || /^(\d{1,3})$/.exec(t);
      if (cm && book && !byIds) { setVerse(book, +cm[1], 1); byMarkers++; }
      blockStart = true;
      return;
    }
    const n = num(node);
    if (n && book && /chapter|chap-?num|chapnum|drop-?cap|\bc-?num/i.test(c)) { if (n !== ch) setVerse(book, n, 1); byMarkers++; return; }
    if (n === 1 && book && !ch && (book as BibleBook).chapters === 1 && tag === 'sup') ch = 1; // (a book of one chapter: no number for it)
    if (n && book && ch && (/verse|vnum|v-?num|versenum|\bv\b/i.test(c) || (tag === 'sup' && !findFirst(node, (e) => e.local === 'a')))) {
      if (n === 1 && v > 1) setVerse(book, ch + 1, 1);
      else if (n > v) setVerse(book, ch, n);
      byMarkers++;
      return;
    }
    if (n && byIds && (n === v || n === ch)) return;
    if (BLOCK.test(tag)) { blockStart = true; if (book && v) append(' '); }
    // (each child with its neighbours, not counting blank text)
    const kids = node.children, solid = (k?: DNode) => !!k && (k.type !== 'text' || /\S/.test(k.value));
    for (let i = 0; i < kids.length; i++) {
      let a = i - 1, z = i + 1;
      while (a >= 0 && !solid(kids[a])) a--;
      while (z < kids.length && !solid(kids[z])) z++;
      walk(kids[i], kids[a], kids[z]);
    }
    if (BLOCK.test(tag)) { blockStart = true; if (book && v) append(' '); }
  };

  for (const { href } of ep.chapters) {
    page = href;
    const text = await ep.zip!.text(href);
    if (!text) continue;
    const doc = pageDoc(ep, href, text);
    if (tocBook.has(href) && !byIds) { book = tocBook.get(href)!; ch = 0; }
    else if (strict && !/\bid\s*=\s*["']ch|psalm\s+\d/i.test(text)) ch = 0; // (an introduction between books)
    extra = '';
    v = 0;
    blockStart = true;
    walk(body(doc));
  }

  let verses = 0, cjk = 0, letters = 0;
  for (const chapters of Object.values(data)) {
    for (let c = 0; c < chapters.length; c++) {
      const vs = (chapters[c] ||= []);
      for (let i = 0; i < vs.length; i++) {
        vs[i] ||= [''];
        vs[i][0] = vs[i][0].replace(/\s*[*＊]\s*完\s*[*＊]\s*$/, '').replace(/\s+/g, ' ').replace(/ ([,.;:!?’”)\]，。；：！？、」』）])/g, '$1').replace(/([(\[“‘「『（]) /g, '$1').trim();
        if (vs[i][0]) verses++;
        // (A verse this translation leaves out, its number in brackets — "[21]": blank, and the brackets off the text round it.)
        if (strict && vs[i][0] && !/[\p{L}\p{N}]/u.test(vs[i][0])) {
          const left = vs[i][0], before = vs.slice(0, i).reverse().find((x) => x[0]);
          if (before) before[0] = before[0].replace(/\s*\[$/, '') + left.replace(/[[\]\s]/g, '');
          if (/\]\s*\[$/.test(left) && vs[i + 1]) vs[i + 1][0] = `[${vs[i + 1][0]}`;
          vs[i][0] = ''; verses--;
        }
        for (const x of vs[i][0].slice(0, 40)) { if (/[㐀-鿿]/.test(x)) cjk++; else if (/[a-z]/i.test(x)) letters++; }
      }
    }
  }
  const lang = cjk > letters ? (/[們這說來為與們對]/.test(JSON.stringify(data).slice(0, 20000)) ? 'zh-Hant' : 'zh-Hans') : 'en';
  return { title: ep.title, lang, data, names, report: { verses, byIds, byMarkers, books: Object.keys(data).length } };
}

const REF_PARA = /^\s*([1-3]?\s?[A-Za-z]{2,12})\.?\s+(\d{1,3})\s*:\s*(\d{1,3})\s+([\s\S]*)$/;
const CJK_RE = /[㐀-鿿]/;
const paragraphs = (doc: DElement) => findAll(doc, (el) => (el.local === 'p' || el.local === 'div') && !findFirst(el, (e) => e.local === 'p' || e.local === 'div'));
async function countRefParagraphs(ep: Ebook) {
  let n = 0;
  for (const { href } of ep.chapters.slice(0, 80)) {
    const text = await ep.zip!.text(href);
    if (text) for (const p of paragraphs(pageDoc(ep, href, text))) if (REF_PARA.test(textContent(p))) n++;
    if (n >= 50) break;
  }
  return n;
}
async function parseRefParagraphs(ep: Ebook, books: BibleBook[], findBook: (t: string) => BibleBook | null): Promise<ParsedBible> {
  const data: BibleData = {}, alt: BibleData = {};
  const byAbbr = new Map<string, BibleBook>();
  const fromAbbr = (abbr: string, fileBook: BibleBook | null) => {
    const key = abbr.toLowerCase().replace(/\s+/g, '');
    if (byAbbr.has(key)) return byAbbr.get(key)!;
    const n = /^[1-3]/.test(key) ? key[0] : '';
    const letters = key.replace(/^[1-3]/, '');
    const cands = books.filter((b) => { const nm = b.name.toLowerCase(); const bn = /^[1-3] /.test(nm) ? nm[0] : ''; return bn === n && nm.replace(/^[1-3] /, '').replace(/[^a-z]/g, '').startsWith(letters); });
    const b = (fileBook && cands.includes(fileBook) ? fileBook : null) || (cands.length === 1 ? cands[0] : null)
      || (fileBook && !cands.length ? fileBook : null) || cands[0] || null;
    if (b) byAbbr.set(key, b);
    return b;
  };
  const put = (set: BibleData, b: BibleBook, c: number, v: number, t: string) => {
    const vs = ((set[b.id] ||= [])[c - 1] ||= []);
    if (vs[v - 1]) vs[v - 1][0] += ` ${t}`;
    else vs[v - 1] = v === 1 ? [t, 1] : [t];
  };
  let verses = 0;
  for (const { href } of ep.chapters) {
    const text = await ep.zip!.text(href);
    if (!text) continue;
    let fileBook: BibleBook | null = null, cur: { b: BibleBook; c: number; v: number } | null = null;
    for (const p of paragraphs(pageDoc(ep, href, text))) {
      const t = textContent(p).replace(/\s+/g, ' ').trim();
      if (!t) continue;
      const m = REF_PARA.exec(t);
      if (m) {
        const b = fromAbbr(m[1], fileBook);
        if (!b) { cur = null; continue; }
        cur = { b, c: +m[2], v: +m[3] };
        put(data, b, cur.c, cur.v, m[4].trim());
        verses++;
        continue;
      }
      const named = /\(([A-Za-z0-9 ]{3,30})\)\s*$/.exec(t);
      if (named && !cur) { fileBook = findBook(named[1]) || fileBook; continue; }
      if (cur && CJK_RE.test(t) && !findFirst(p, (e) => e.local === 'a')) put(alt, cur.b, cur.c, cur.v, t);
    }
  }
  const tidy = (set: BibleData) => { for (const chs of Object.values(set)) for (let c = 0; c < chs.length; c++) { chs[c] ||= []; for (let i = 0; i < chs[c].length; i++) chs[c][i] ||= ['']; } };
  tidy(data); tidy(alt);
  const altVerses = Object.values(alt).reduce((n, chs) => n + chs.reduce((m, vs) => m + vs.filter((x) => x[0]).length, 0), 0);
  const sampleZh = JSON.stringify(alt).slice(0, 30000);
  const zhLang = /[們這說來為與對個裡麼]/.test(sampleZh) && !/[们这说来为与对个里么]/.test(sampleZh) ? 'zh-Hant' : 'zh-Hans';
  return { title: ep.title, lang: 'en', data, report: { verses, byIds: 0, byMarkers: 0, byRefs: verses, books: Object.keys(data).length },
    alt: altVerses ? { lang: zhLang, data: alt, report: { verses: altVerses, books: Object.keys(alt).length } } : null };
}
