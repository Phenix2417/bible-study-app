// Opening the person's own books: EPUB (a zip of XHTML pages), Kindle books (MOBI/AZW3) and plain text — ported from
// public/epub.js. Book pages are never shown as HTML: each is rebuilt from an allowlist of elements into a small page
// tree (PNode) that the reader draws with React Native views, so nothing in a book file can run code or style the app.
import { decodeText, imageType } from './bytes';
import { slices, type Slices } from '../../lib/slices';
import { attr, body as bodyOf, byTag, elementChildren, parseDoc, parseDocInSlices, textContent, type DElement, type DNode } from './dom';
import { decodeMobi, isMobi } from './mobi';
import { openZip, type Zip } from './zip';

export type TocEntry = { label: string; file?: string; anchor: string; depth: number; chapter: number };
export type BookInfo = { authors: string[]; contributors: string[]; publisher: string; date: string; description: string; subjects: string[]; rights: string; isbn: string };

/** A safe page: text, or an allowed element (tag), with its id, link, picture… */
export type PText = { t: 'text'; s: string };
export type PEl = {
  t: 'el'; tag: string; children: PNode[];
  id?: string; href?: string; link?: { file: string; anchor: string }; img?: string; alt?: string; skip?: boolean; lang?: string;
};
export type PNode = PText | PEl;

export type Ebook = {
  kind: 'epub' | 'mobi' | 'txt';
  title: string; author: string; lang: string; info: BookInfo;
  zip: Zip | null;
  chapters: { href: string }[];
  toc: TocEntry[];
  coverPath: string | null;
  images: string[];
  chapterTitle: (i: number) => string;
  render: (i: number) => Promise<PEl>;
  /** The bytes of a picture (a path in the book). */
  picture: (path: string) => Promise<{ bytes: Uint8Array; type: string } | null>;
};

export function resolvePath(fromFile: string, href: string) {
  let rel = String(href || '').split('#')[0];
  try { rel = decodeURIComponent(rel); } catch { /* keep as is */ }
  if (!rel) return fromFile;
  const parts = rel.startsWith('/') ? [] : fromFile.split('/').slice(0, -1);
  for (const seg of rel.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}
const fragmentOf = (href: string) => { const i = String(href).indexOf('#'); return i < 0 ? '' : String(href).slice(i + 1); };
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const EMPTY_INFO: BookInfo = { authors: [], contributors: [], publisher: '', date: '', description: '', subjects: [], rights: '', isbn: '' };
const IMG_TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };

/* ----- Any ebook: an EPUB, or a Kindle book, told apart by its first bytes ----- */
export async function openEbook(u8: Uint8Array): Promise<Ebook> {
  return isMobi(u8) ? openMobi(u8) : openEpub(u8);
}

function chapterTitleFrom(toc: TocEntry[]) {
  return (i: number) => {
    const t = toc.find((x) => x.chapter === i) || [...toc].reverse().find((x) => x.chapter < i);
    return t?.label || '';
  };
}

function openMobi(u8: Uint8Array): Ebook {
  const m = decodeMobi(u8);
  const pages = new Map(m.chapters.map((c) => [c.href, c.html]));
  const picture = async (path: string) => { const n = /^mobi\/img\/(\d+)$/.exec(path); return n ? m.imageAt(Number(n[1])) : null; };
  const zip: Zip = {
    entries: new Map([...pages.keys()].map((k) => [k, {}])),
    read: async (path) => (await picture(path))?.bytes || null,
    text: async (path) => pages.get(path) ?? null,
  };
  const chapters = m.chapters.map((c) => ({ href: c.href }));
  const book: Ebook = {
    kind: 'mobi', title: m.title, author: m.authors[0] || '', lang: m.lang,
    info: { authors: m.authors, contributors: [], publisher: m.publisher, date: m.date, description: m.description, subjects: m.subjects, rights: m.rights, isbn: m.isbn },
    zip, chapters, toc: m.toc, coverPath: m.cover ? `mobi/img/${m.cover}` : null, images: m.images.map((n) => `mobi/img/${n}`),
    chapterTitle: chapterTitleFrom(m.toc),
    render: (i) => renderEpubPage(zip, chapters[i].href, false),
    picture,
  };
  return book;
}

/* ----- EPUB ----- */
export async function openEpub(u8: Uint8Array): Promise<Ebook> {
  const zip = openZip(u8);
  const container = await zip.text('META-INF/container.xml');
  const opfPath = container ? attr(byTag(parseDoc(container), 'rootfile')[0] || ({ attrs: {} } as DElement), 'full-path') : null;
  const opfText = opfPath && (await zip.text(opfPath));
  if (!opfPath || !opfText) throw new Error('missing package file');
  const opf = parseDoc(opfText);
  // Dublin Core: <dc:title> and so on (the prefix may be any, or none).
  const dcAll = (name: string) => byTag(opf, name).filter((e) => e.name.includes(':') || e.parent?.local === 'metadata').map((e) => clean(textContent(e))).filter(Boolean);
  const dc = (name: string) => dcAll(name)[0] || '';

  const manifest = new Map<string, { href: string; type: string; props: string[] }>();
  for (const it of byTag(opf, 'item')) {
    manifest.set(attr(it, 'id') || '', { href: resolvePath(opfPath, attr(it, 'href') || ''), type: attr(it, 'media-type') || '', props: (attr(it, 'properties') || '').split(/\s+/) });
  }
  const spineEl = byTag(opf, 'spine')[0];
  const chapters = byTag(opf, 'itemref').map((r) => manifest.get(attr(r, 'idref') || ''))
    .filter((it): it is NonNullable<typeof it> => !!it && /html|xml/.test(it.type)).map((it) => ({ href: it.href }));
  if (!chapters.length) throw new Error('no readable pages');

  const items = [...manifest.entries()];
  const coverId = byTag(opf, 'meta').find((m) => attr(m, 'name') === 'cover')?.attrs.content;
  const cover = items.find(([, it]) => it.props.includes('cover-image'))?.[1]
    || (coverId ? manifest.get(coverId) : undefined)
    || items.find(([id, it]) => /cover/i.test(id + it.href) && it.type.startsWith('image/'))?.[1];

  const toc: TocEntry[] = [];
  const navItem = items.find(([, it]) => it.props.includes('nav'))?.[1];
  if (navItem) {
    const nav = parseDoc((await zip.text(navItem.href)) || '');
    const navs = byTag(nav, 'nav');
    const tocNav = navs.find((n) => /toc/.test(attr(n, 'type') || '')) || navs[0];
    if (tocNav) {
      for (const a of byTag(tocNav, 'a')) {
        let depth = 0;
        for (let el = a.parent; el && el !== tocNav; el = el.parent) if (/^(ol|ul)$/.test(el.local)) depth++;
        const label = clean(textContent(a));
        const href = attr(a, 'href');
        if (label && href) toc.push({ label, file: resolvePath(navItem.href, href), anchor: fragmentOf(href), depth: Math.max(0, depth - 1), chapter: -1 });
      }
    }
  }
  if (!toc.length) {
    const ncxItem = manifest.get(attr(spineEl || ({ attrs: {} } as DElement), 'toc') || '') || items.find(([, it]) => it.type === 'application/x-dtbncx+xml')?.[1];
    const ncxText = ncxItem && (await zip.text(ncxItem.href));
    if (ncxItem && ncxText) {
      const walk = (parent: DElement, depth: number) => {
        for (const np of elementChildren(parent).filter((c) => c.local === 'navpoint')) {
          const label = clean(textContent(byTag(np, 'text')[0] || ({ type: 'text', value: '', parent: null } as DNode)));
          const src = elementChildren(np).find((c) => c.local === 'content')?.attrs.src;
          if (label && src) toc.push({ label, file: resolvePath(ncxItem.href, src), anchor: fragmentOf(src), depth, chapter: -1 });
          walk(np, depth + 1);
        }
      };
      const navMap = byTag(parseDoc(ncxText), 'navmap')[0];
      if (navMap) walk(navMap, 0);
    }
  }
  for (const t of toc) t.chapter = chapters.findIndex((c) => c.href === t.file);
  const tocInBook = toc.filter((t) => t.chapter >= 0);

  const isbn = dcAll('identifier').map((x) => x.replace(/^urn:isbn:/i, '')).find((x) => /^(97[89])?[\d-]{9,}[\dXx]$/.test(x.replace(/\s/g, ''))) || '';
  const info: BookInfo = { authors: dcAll('creator'), contributors: dcAll('contributor'), publisher: dc('publisher'), date: dc('date'),
    description: clean(dc('description').replace(/<[^>]*>/g, ' ')), subjects: dcAll('subject'), rights: dc('rights'), isbn };
  const picture = async (path: string) => {
    const bytes = await zip.read(path).catch(() => null);
    if (!bytes) return null;
    return { bytes, type: imageType(bytes) || IMG_TYPES[path.split('.').pop()!.toLowerCase()] || '' };
  };
  return {
    kind: 'epub', title: dc('title'), author: dc('creator'), lang: dc('language'), info, zip, chapters, toc: tocInBook,
    coverPath: cover?.href || null,
    images: items.map(([, it]) => it).filter((it) => /^image\/(jpeg|png|webp|gif)/.test(it.type)).map((it) => it.href),
    chapterTitle: chapterTitleFrom(tocInBook),
    render: (i) => renderEpubPage(zip, chapters[i].href, true),
    picture,
  };
}

// The safe copy of one book page (as epub.js renderEpubPage). Pictures are kept as their paths in the book.
const KEEP = new Set(['p', 'div', 'section', 'article', 'aside', 'header', 'footer', 'main', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'blockquote', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'em', 'i', 'strong', 'b', 'u', 's', 'sup', 'sub', 'small', 'big', 'br', 'hr',
  'span', 'pre', 'code', 'cite', 'q', 'abbr', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'figure', 'figcaption', 'center']);
const DROP = new Set(['script', 'style', 'head', 'title', 'meta', 'link', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'select',
  'textarea', 'noscript', 'template', 'audio', 'video', 'canvas', 'math']);

export async function renderEpubPage(zip: Zip, file: string, xml: boolean): Promise<PEl> {
  const s = slices();
  const doc = await parseDocInSlices((await zip.text(file)) || '', { xml }, s);
  const root = bodyOf(doc);
  const conv = (node: DNode): PNode[] => before(node) || wrap(node as DElement, (node as DElement).children.flatMap(conv));
  // (An element with much in it — the chapter's box, or its one giant paragraph — a slice at a time.)
  const convSlowly = async (nodes: DNode[]): Promise<PNode[]> => {
    const out: PNode[] = [];
    for (const n of nodes) {
      if (s.due()) await s.rest();
      const at = n.type !== 'text' && n.children.length > 24 && !before(n) ? wrap(n, await convSlowly(n.children)) : conv(n);
      for (const x of at) out.push(x);
    }
    return out;
  };
  const before = (node: DNode): PNode[] | null => {
    if (node.type === 'text') return [{ t: 'text', s: node.value }];
    const tag = node.local;
    if (DROP.has(tag)) return [];
    if (tag === 'img' || tag === 'image') {
      const src = attr(node, 'src') || attr(node, 'href');
      return [{ t: 'el', tag: 'img', children: [], alt: node.attrs.alt || '', ...(src && !/^[a-z]+:/i.test(src) ? { img: resolvePath(file, src) } : {}) }];
    }
    if (tag === 'svg') { const img = byTag(node, 'image')[0]; return img ? conv(img) : []; }
    return null;
  };
  const wrap = (node: DElement, kids: PNode[]): PNode[] => {
    const tag = node.local, id = node.attrs.id;
    let el: PEl | null = null;
    if (tag === 'a') {
      const href = attr(node, 'href') || '';
      if (/^https?:\/\//i.test(href)) el = { t: 'el', tag: 'a', href, children: kids };
      else if (href && !/^[a-z]+:/i.test(href)) el = { t: 'el', tag: 'span', link: { file: resolvePath(file, href), anchor: fragmentOf(href) }, children: kids };
      else el = { t: 'el', tag: 'span', children: kids };
    } else if (KEEP.has(tag) || tag === 'nav') {
      el = { t: 'el', tag: tag === 'center' || tag === 'nav' ? 'div' : tag, children: kids, ...(tag === 'nav' ? { skip: true } : {}) };
    }
    if (el) {
      if (id) el.id = id;
      const lang = node.attrs.lang || node.attrs['xml:lang'];
      if (lang) el.lang = lang;
      return [el];
    }
    // (any other element: its contents, and a mark where its id was)
    return id ? [{ t: 'el', tag: 'span', id, children: [] }, ...kids] : kids;
  };
  return { t: 'el', tag: 'body', children: await convSlowly(root.children) };
}

/* ----- Plain text ----- */
const HEADING = /^\s*(第\s*[0-9０-９一二三四五六七八九十百千零〇两]+\s*[章回节卷篇部集]|(chapter|book|part)\s+([0-9]+|[ivxlcdm]+|[a-z]+)\b|序[言章]?|前言|引言|后记|尾声|楔子)/i;
export function openText(u8: Uint8Array, fallbackTitle = ''): Ebook {
  const lines = decodeText(u8).split('\n');
  type Part = { title: string; paras: string[] };
  const chapters: Part[] = [];
  let cur: Part = { title: '', paras: [] }, para: string[] = [];
  const endPara = () => { if (para.length) { cur.paras.push(clean(para.join(' '))); para = []; } };
  const isHeading = (l: string) => l.trim().length <= 40 && HEADING.test(l);
  const headings = lines.filter(isHeading).length;
  for (const line of lines) {
    if (headings >= 2 && isHeading(line)) {
      endPara();
      if (cur.title || cur.paras.length) chapters.push(cur);
      cur = { title: line.trim(), paras: [] };
    } else if (!line.trim()) endPara();
    else if (/^[　\s]{2,}/.test(line)) { endPara(); para.push(line.trim()); }
    else para.push(line.trim());
  }
  endPara();
  if (cur.title || cur.paras.length) chapters.push(cur);
  const parts: Part[] = [];
  for (const ch of chapters) {
    let size = 0, piece: Part = { title: ch.title, paras: [] };
    for (const p of ch.paras) {
      if (size > 40000 && piece.paras.length) { parts.push(piece); piece = { title: ch.title ? `${ch.title} (cont.)` : '', paras: [] }; size = 0; }
      piece.paras.push(p); size += p.length;
    }
    parts.push(piece);
  }
  if (!parts.length) parts.push({ title: '', paras: [] });
  parts.forEach((p, i) => { if (!p.title) p.title = parts.length > 1 ? `Part ${i + 1}` : fallbackTitle; });
  return {
    kind: 'txt', title: fallbackTitle, author: '', lang: '', info: EMPTY_INFO, zip: null,
    chapters: parts.map((_, i) => ({ href: `part${i}` })),
    toc: parts.map((p, i) => ({ label: p.title, chapter: i, anchor: '', depth: 0 })),
    coverPath: null, images: [],
    chapterTitle: (i) => parts[i]?.title || '',
    picture: async () => null,
    async render(i) {
      const ch = parts[i];
      const kids: PNode[] = [];
      if (headings >= 2 && ch.title && !ch.title.endsWith('(cont.)')) kids.push({ t: 'el', tag: 'h2', children: [{ t: 'text', s: ch.title }] });
      for (const s of ch.paras) kids.push({ t: 'el', tag: 'p', children: [{ t: 'text', s }] });
      return { t: 'el', tag: 'body', children: kids };
    },
  };
}

/* ----- What's in a page, for selecting and highlighting (as app.js indexBookBlocks / wrapBookBlock) ----- */
// Blocks are the page's innermost paragraphs, headings, list items…; a place in a book is (chapter, block, word). The
// words are counted the web app's way: in each piece of text, runs of letters, or one Chinese character each.
export const BOOK_BLOCKS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'dt', 'dd', 'td', 'th', 'figcaption', 'pre', 'caption']);
const CJK = '　-〿㐀-鿿豈-﫿＀-￯';
export const BOOK_TOKENS = new RegExp(`\\s+|[${CJK}]|[^\\s${CJK}]+`, 'g');
const CJK_CHAR = /[　-〿㐀-鿿＀-￯]/;

export type Word = { t: string; spaced: boolean };
/** A text piece inside a block, split into tokens: words (w: its number in the block) and the spaces between. */
export type Tok = { s: string; w: number | null };
export type Indexed = {
  /** block number (from 1) of each block element */
  blockOf: Map<PEl, number>;
  /** each text node inside a block: its tokens */
  tokensOf: Map<PText, { blk: number; toks: Tok[] }>;
  /** each block's words, in order */
  words: Word[][];
  /** each block's plain text */
  texts: string[];
};

const hasBlockInside = (el: PEl): boolean => el.children.some((c) => c.t === 'el' && (BOOK_BLOCKS.has(c.tag) || hasBlockInside(c)));
export function indexPage(root: PEl): Indexed {
  const steps = indexing(root);
  for (;;) { const x = steps.next(); if (x.done) return x.value; }
}
/** The same, a slice at a time. */
export async function indexInSlices(root: PEl, s: Slices = slices()): Promise<Indexed> {
  const steps = indexing(root);
  for (;;) { const x = steps.next(); if (x.done) return x.value; if (s.due()) await s.rest(); }
}
function* indexing(root: PEl): Generator<void, Indexed> {
  const blockOf = new Map<PEl, number>();
  const tokensOf = new Map<PText, { blk: number; toks: Tok[] }>();
  const words: Word[][] = [];
  const texts: string[] = [];
  const walk = function* (el: PEl): Generator<void> {
    for (const c of el.children) {
      if (c.t !== 'el') continue;
      if (BOOK_BLOCKS.has(c.tag) && !hasBlockInside(c)) {
        const blk = words.length + 1;
        blockOf.set(c, blk);
        const list: Word[] = [];
        let text = '';
        const inner = (n: PNode) => {
          if (n.t === 'text') {
            const toks: Tok[] = [];
            let prevGap = false;
            for (const [tok] of n.s.matchAll(BOOK_TOKENS)) {
              if (/^\s/.test(tok)) { toks.push({ s: tok, w: null }); prevGap = list.length > 0; continue; }
              toks.push({ s: tok, w: list.length });
              list.push({ t: tok, spaced: prevGap });
              prevGap = false;
            }
            tokensOf.set(n, { blk, toks });
            text += n.s;
          } else if (n.tag === 'br') text += ' ';
          else n.children.forEach(inner);
        };
        for (let i = 0; i < c.children.length; i++) { inner(c.children[i]); if (i % 20 === 19) yield; }
        words.push(list);
        texts.push(clean(text));
        yield;
      } else yield* walk(c);
    }
  };
  yield* walk(root);
  return { blockOf, tokensOf, words, texts };
}

export type BPlace = { verse: number; word: number };
const cmp = (a: BPlace, b: BPlace) => a.verse - b.verse || a.word - b.word;
/** The selected words as text (as app.js selectedQuote). */
export function quoteIn(ix: Indexed, start: BPlace, end: BPlace) {
  const ws: Word[] = [];
  ix.words.forEach((list, bi) => list.forEach((x, w) => {
    const p = { verse: bi + 1, word: w };
    if (cmp(p, start) >= 0 && cmp(p, end) <= 0) ws.push(x);
  }));
  return ws.map((x, i) => {
    if (!i) return x.t;
    const spaced = x.spaced || (!CJK_CHAR.test(ws[i - 1].t.slice(-1)) && !CJK_CHAR.test(x.t[0]));
    return (spaced ? ' ' : '') + x.t;
  }).join('');
}

/** A page's plain text (for a cover made from a page, or a check that it isn't empty). */
export const pageText = (n: PNode): string => (n.t === 'text' ? n.s : n.tag === 'br' ? ' ' : n.children.map(pageText).join(''));
export const firstImage = (n: PNode): string | null => {
  if (n.t === 'text') return null;
  if (n.tag === 'img' && n.img) return n.img;
  for (const c of n.children) { const f = firstImage(c); if (f) return f; }
  return null;
};

/* ----- A Bible? Its title says so, or its contents run from Genesis to Matthew ----- */
const BIBLE_TITLE = /\bbible\b|圣经|聖經|\btestament\b|新约|旧约|新約|舊約/i;
export function looksLikeBible(book: Pick<Ebook, 'title' | 'toc'>) {
  const toc = (book.toc || []).map((t) => t.label).join(' ');
  return BIBLE_TITLE.test(book.title || '') || (/genesis|创世记|創世記/i.test(toc) && /matthew|马太|馬太/i.test(toc));
}
