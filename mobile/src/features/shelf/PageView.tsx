// One chapter of a book, drawn from its safe page tree (epub.ts PNode) with React Native views, set as the web app sets
// a book's page (.book-body in public/styles.css): its serif at the reader's text size, 1.75 line height (1.9 for
// Chinese), paragraphs .8em apart, headings 600 at 1.4 / 1.25 / 1.1em, quotes with a line at the left, tables with lines
// round each cell; the space above and below each block as the browser's (margins meeting collapse into the larger).
// Each word of a block can be found again (on the web, from its place in the text: pageWords.ts) for selecting, its
// highlight drawn on it.
import { Fragment, memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Image, Linking, Platform, StyleSheet, Text, useWindowDimensions, View, type LayoutChangeEvent, type TextStyle } from 'react-native';

import type { Colors } from '../../theme';
import { dataUri } from './bytes';
import { BOOK_BLOCKS, type Ebook, type Indexed, type PEl, type PNode, type PText, type Tok } from './epub';
import { pieceId, shownTok } from './pageWords';
import { BOOK_SERIF, UI_FONT } from './ui';

const INLINE = new Set(['em', 'i', 'strong', 'b', 'u', 's', 'sup', 'sub', 'small', 'big', 'span', 'code', 'cite', 'q', 'abbr', 'a', 'br', 'font', 'tt', 'var', 'mark', 'ins', 'del', 'strike', 'kbd', 'samp', 'dfn', 'ruby', 'rt', 'rp', 'bdi', 'bdo', 'time', 'wbr']);
const isInline = (n: PNode) => n.t === 'text' || INLINE.has(n.tag);

export type WordStyle = (blk: number, w: number, fs: number) => TextStyle | undefined;
export type GapStyle = (blk: number, w: number) => TextStyle | undefined;
/** Blocks (first, last) of a page, and the words in them when it's only part of one (first, last). */
export type Span = [number, number, number?, number?];
type Draw = {
  ix: Indexed;
  ebook: Ebook;
  c: Colors;
  fontSize: number;
  zh: boolean;
  wordStyle: WordStyle;
  gapStyle: GapStyle;
  /** Phones: a press on a word (the web finds the word under the finger itself). */
  onWordIn?: (blk: number, w: number) => void;
  onLink: (file: string, anchor: string) => void;
  /** Something drawn just after a word (a note's mark), in the line. */
  afterWord?: (blk: number, w: number, fs: number) => ReactNode;
  /** (the font size where it's drawn: a heading's is larger) */
  fs?: number;
  /** Whether any word of these blocks looks different (a highlight, a note or the selection on it): '' if none. */
  sigOf: (span: Span) => string;
};
const web = Platform.OS === 'web';

/** A picture from the book, sized to fit the page (max-width 100%, max-height 80% of the screen, centred, .8em round it). */
function BookImage({ ebook, path, maxWidth, fs }: { ebook: Ebook; path: string; maxWidth: number; fs: number }) {
  const [src, setSrc] = useState<{ uri: string; w: number; h: number } | null>(null);
  const { height } = useWindowDimensions();
  useEffect(() => {
    let live = true;
    ebook.picture(path).then((p) => {
      if (!p || !live) return;
      const uri = dataUri(p.bytes, p.type);
      Image.getSize(uri, (w, h) => live && setSrc({ uri, w, h }), () => live && setSrc({ uri, w: 300, h: 400 }));
    }).catch(() => {});
    return () => { live = false; };
  }, [ebook, path]);
  if (!src) return null;
  let w = Math.min(maxWidth, src.w), h = (w * src.h) / src.w;
  if (h > height * 0.8) { h = height * 0.8; w = (h * src.w) / src.h; }
  return <Image source={{ uri: src.uri }} style={{ width: w, height: h, alignSelf: 'center', marginVertical: fs * 0.8, borderRadius: 4 }} resizeMode="contain" />;
}

function inlineStyle(tag: string, d: Draw): TextStyle | undefined {
  switch (tag) {
    case 'em': case 'i': case 'cite': case 'var': case 'dfn': return { fontStyle: 'italic' };
    case 'strong': case 'b': return { fontWeight: '700' };
    case 'u': case 'ins': return { textDecorationLine: 'underline' };
    case 's': case 'strike': case 'del': return { textDecorationLine: 'line-through' };
    case 'sup': case 'sub': case 'small': return { fontSize: d.fontSize * 0.83 };
    case 'big': return { fontSize: d.fontSize * 1.2 };
    case 'code': case 'tt': case 'kbd': case 'samp': return { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) };
    case 'a': return { color: d.c.primary, textDecorationLine: 'underline' };
    default: return undefined;
  }
}
/** A block's own text style, and its margins (top, bottom) in px — the browser's defaults with .book-body's rules. */
function blockLook(tag: string, d: Draw): { text: TextStyle; mt: number; mb: number } {
  const fs = d.fontSize, lh = d.zh ? 1.9 : 1.75;
  const base: TextStyle = { fontFamily: BOOK_SERIF, fontSize: fs, lineHeight: fs * lh, color: d.c.text };
  const head = { h1: 1.4, h2: 1.25, h3: 1.1 }[tag];
  if (head) return { text: { ...base, fontSize: fs * head, lineHeight: fs * head * 1.3, fontWeight: '600' }, mt: fs * head * 1.2, mb: fs * head * 0.6 };
  if (tag === 'h4' || tag === 'h5' || tag === 'h6') return { text: { ...base, fontWeight: '600' }, mt: fs, mb: fs * 0.5 };
  if (tag === 'p') return { text: base, mt: 0, mb: fs * 0.8 };
  if (tag === 'pre') return { text: { ...base, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), fontSize: fs * 0.8, lineHeight: fs * 0.8 * lh }, mt: fs * 0.8, mb: fs * 0.8 };
  if (tag === 'blockquote') return { text: { ...base, color: d.c.muted }, mt: fs * 0.8, mb: fs * 0.8 };
  if (tag === 'ul' || tag === 'ol' || tag === 'dl') return { text: base, mt: fs, mb: fs };
  if (tag === 'table') return { text: { ...base, fontSize: fs * 0.85, lineHeight: fs * 0.85 * lh }, mt: 0, mb: 0 };
  if (tag === 'th') return { text: { ...base, fontWeight: '700', textAlign: 'center' }, mt: 0, mb: 0 };
  if (tag === 'figure') return { text: base, mt: fs, mb: fs };
  if (tag === 'hr') return { text: base, mt: fs * 0.5, mb: fs * 0.5 };
  return { text: base, mt: 0, mb: 0 };
}

/**
 * Phones: which word a press is on. At first each word tells it itself (its own onPressIn) — but that makes every word
 * a pressable element of its own, thousands a chapter, and the book reader slow. A press also says what it landed on
 * (the touched word's element, whose id is its nativeID `w-…`): once a press has shown that it does on this phone
 * (BookReader sets `byTarget`), words are drawn without a handler of their own.
 */
export const wordPress = { byTarget: false };

/** On the web: plain text, with a span only round each run of words that look the same and not as the rest. */
function webText(blk: number, toks: Tok[], d: Draw): ReactNode {
  const first = toks.find((t) => t.w != null)?.w, last = toks.findLast((t) => t.w != null)?.w;
  if (first == null || !d.sigOf([blk, blk, first, last!])) return toks.map(shownTok).join('');
  const fs = d.fs || d.fontSize;
  const out: ReactNode[] = [];
  let run = '', look: TextStyle | undefined, was = '';
  const flush = () => { if (run) out.push(look ? <Text key={out.length} style={look}>{run}</Text> : run); run = ''; };
  const looks = toks.map((t) => (t.w == null ? undefined : d.wordStyle(blk, t.w, fs)));
  const keys = looks.map((l) => (l ? JSON.stringify(l) : ''));
  toks.forEach((t, i) => {
    let st = looks[i], k = keys[i];
    if (t.w == null) {
      // (a space between two words takes their colour when both have it)
      st = i && toks[i - 1].w != null ? d.gapStyle(blk, toks[i - 1].w!) : undefined;
      if (st && keys[i - 1] && keys[i - 1] === keys[i + 1]) { st = looks[i - 1]; k = keys[i - 1]; } else k = st ? JSON.stringify(st) : '';
    }
    if (k !== was) { flush(); look = st; was = k; }
    run += shownTok(t);
    const after = t.w != null ? d.afterWord?.(blk, t.w, fs) : null;
    if (after) { flush(); out.push(<Text key={out.length}>{after}</Text>); }
  });
  flush();
  return out;
}

function drawText(n: PText, d: Draw, inLink: boolean, key: string): ReactNode {
  const w = d.ix.tokensOf.get(n);
  if (!w) return n.s.replace(/\s+/g, ' ');
  const { blk, toks } = w;
  if (web) return <Text key={key} {...({ dataSet: { t: pieceId(d.ix, n, blk) } } as object)}>{webText(blk, toks, d)}</Text>;
  return toks.map((tok, i) => {
    if (tok.w == null) {
      // (a space between two words takes their colour when both have it)
      const prev = toks[i - 1]?.w;
      const st = prev != null ? d.gapStyle(blk, prev) : undefined;
      const s = tok.s.includes('\n') ? ' ' : tok.s.replace(/\s+/g, ' ');
      // (a plain space is plain text: no element of its own — there are as many as words)
      return st ? <Text key={`${key}g${i}`} style={st}>{s}</Text> : s;
    }
    const ww = tok.w;
    const word = (
      <Text key={`${key}w${i}`} nativeID={`w-${blk}-${ww}`} style={d.wordStyle(blk, ww, d.fs || d.fontSize)}
        {...(!web && !inLink && d.onWordIn && !wordPress.byTarget ? { onPressIn: () => d.onWordIn!(blk, ww) } : {})}>
        {tok.s}
      </Text>
    );
    const after = d.afterWord?.(blk, ww, d.fs || d.fontSize);
    return after ? [word, <Text key={`${key}m${i}`}>{after}</Text>] : word;
  });
}

function drawInline(n: PNode, d: Draw, inLink: boolean, key: string): ReactNode {
  if (n.t === 'text') return drawText(n, d, inLink, key);
  if (n.tag === 'br') return '\n';
  const link = n.link || n.href;
  const kids = n.children.map((k, i) => drawInline(k, d, inLink || !!link, `${key}.${i}`));
  const st = inlineStyle(link ? 'a' : n.tag, d);
  // (On the web a link's tap goes through the reader's own tap handling: data-link marks it.)
  const onPress = web ? undefined : n.link ? () => d.onLink(n.link!.file, n.link!.anchor) : n.href ? () => Linking.openURL(n.href!).catch(() => {}) : undefined;
  const ref = n.link ? `${n.link.file}#${n.link.anchor}` : n.href;
  if (!st && !onPress && !ref) return <Text key={key}>{kids}</Text>;
  return <Text key={key} style={st} onPress={onPress} suppressHighlighting {...(web && ref ? { dataSet: { link: ref } } as any : {})}>{kids}</Text>;
}

type Drawn = { el: ReactNode; mt: number; mb: number };
/** Draw a block: a Text when everything in it is inline, else a View of its parts (runs of inline content as Texts), the
 * parts' margins collapsing between them and through the block's own top and bottom. */
function drawBlock(n: PEl, d: Draw, key: string, prefix: string | null = null, maxWidth = 680): Drawn | null {
  const look = blockLook(n.tag, d);
  d = { ...d, fs: look.text.fontSize as number };
  const fs = d.fontSize;
  if (n.tag === 'img') return n.img ? { el: <BookImage key={key} ebook={d.ebook} path={n.img} maxWidth={maxWidth} fs={fs} />, mt: 0, mb: 0 } : null;
  if (n.tag === 'hr') return { el: <View key={key} style={{ height: 1, backgroundColor: d.c.border }} />, mt: look.mt, mb: look.mb };
  const quote = n.tag === 'blockquote';
  const imgs = n.children.filter((k) => k.t === 'el' && k.tag === 'img') as PEl[];
  const others = n.children.filter((k) => !(k.t === 'el' && k.tag === 'img'));
  const textStyle = [look.text, d.zh || n.lang?.startsWith('zh') ? { lineHeight: (look.text.fontSize as number) * (n.tag.startsWith('h') ? 1.3 : 1.9) } : null];
  if (others.every(isInline)) {
    const hasWords = others.some((k) => k.t === 'el' || k.s.trim());
    const text = hasWords || prefix ? (
      <Text key={`${key}t`} style={textStyle}>
        {prefix}
        {others.map((k, i) => drawInline(k, d, false, `${key}.${i}`))}
      </Text>
    ) : null;
    if (!text && !imgs.length) return null;
    if (web && text && !imgs.length && !quote) return { el: text, mt: look.mt, mb: look.mb }; // (no box round it: poetry has thousands of lines)
    return {
      el: <View key={key} style={quote ? [styles.quote, { borderLeftColor: d.c.border, paddingLeft: fs }] : undefined}>{text}{imgs.map((im, i) => drawBlock(im, d, `${key}i${i}`, null, maxWidth)?.el)}</View>,
      mt: look.mt, mb: look.mb,
    };
  }
  // A container: its children one under another (lists number their items, tables lay out their rows).
  const parts: Drawn[] = [];
  let run: PNode[] = [];
  let item = 0;
  const flush = (i: number) => {
    if (run.some((k) => k.t === 'el' || k.s.trim())) parts.push({ el: <Text key={`${key}r${i}`} style={textStyle}>{run.map((k, j) => drawInline(k, d, false, `${key}.${i}.${j}`))}</Text>, mt: 0, mb: 0 });
    run = [];
  };
  const list = n.tag === 'ul' || n.tag === 'ol';
  n.children.forEach((k, i) => {
    if (isInline(k)) { run.push(k); return; }
    flush(i);
    const el = k as PEl;
    if (el.tag === 'li') {
      item++;
      const mark = n.tag === 'ol' ? `${item}. ` : '• ';
      const p = drawBlock(el, d, `${key}.${i}`, mark, maxWidth - 40);
      if (p) parts.push(p);
    } else {
      const p = drawBlock(el, d, `${key}.${i}`, null, maxWidth);
      if (p) parts.push(p);
    }
  });
  flush(n.children.length);
  if (!parts.length && !prefix) return null;
  const table = n.tag === 'table', row = n.tag === 'tr', cell = n.tag === 'td' || n.tag === 'th';
  // (Margins meeting between siblings: the larger; the first's top and the last's bottom pass out through the block.)
  const kids = parts.map((p, i) => <View key={i} style={i ? { marginTop: Math.max(parts[i - 1].mb, p.mt) } : null}>{p.el}</View>);
  const box = row ? styles.row : cell ? [styles.cell, { borderColor: d.c.border }] : quote ? [styles.quote, { borderLeftColor: d.c.border, paddingLeft: fs }]
    : list ? { paddingLeft: 40 - 18 } : table ? styles.table : undefined;
  const through = !row && !cell && !table;
  return {
    el: <View key={key} style={box}>{prefix ? <Text style={textStyle}>{prefix}</Text> : null}{kids}</View>,
    mt: through ? Math.max(look.mt, parts[0]?.mt || 0) : look.mt,
    mb: through ? Math.max(look.mb, parts[parts.length - 1]?.mb || 0) : look.mb,
  };
}

const drawPart = (node: PNode, d: Draw, k: number): Drawn | null => {
  if (node.t === 'text') {
    if (!node.s.trim()) return null;
    return { el: <Text style={blockLook('p', d).text}>{node.s.trim()}</Text>, mt: 0, mb: 0 };
  }
  if (isInline(node)) return { el: <Text style={blockLook('div', d).text}>{drawInline(node, d, false, `p${k}`)}</Text>, mt: 0, mb: 0 };
  return drawBlock(node, d, `p${k}`);
};

/**
 * One top-level part of the page, drawn again only when its words' look changes (sig) — or when it's another page's
 * part (`page`: a chapter with the same shape as the one before had the same sigs, so its parts kept the old text).
 */
const Part = memo(
  function Part({ drawn, onLayout, mt, k }: { drawn: Drawn; mt: number; k: number; sig: string; page: PEl; onLayout: (e: LayoutChangeEvent) => void }) {
    // (The web asks the page where a part is when it needs to, by data-part: no watching of each part's size.)
    return <View {...(web ? ({ dataSet: { part: String(k) } } as object) : { onLayout })} style={{ marginTop: mt }}>{drawn.el}</View>;
  },
  (a, b) => a.page === b.page && a.sig === b.sig && a.mt === b.mt,
);

/**
 * The page in parts, one under another, each drawn by itself: its top-level blocks — those inside plain boxes (a div round
 * the whole chapter) counted too — and, of a very long block whose lines are broken by hand (some ebooks have a whole
 * chapter in one paragraph), a stretch of its lines each. So a long chapter is drawn a little at a time and only the part
 * a highlight or the selection is in is drawn again. The blocks' and words' numbers (where notes are) don't change.
 */
export type PagePart = { node: PNode; span: Span; ids: string[]; /** a piece of a block: not its first, not its last */ after?: boolean; before?: boolean };
const BOXES = new Set(['div', 'section', 'article', 'main', 'header', 'footer', 'aside']);
const laid = new WeakMap<PEl, PagePart[]>();
export function partsOf(root: PEl, ix: Indexed): PagePart[] {
  const known = laid.get(root);
  if (known) return known;
  const out: PagePart[] = [];
  let ids: string[] = [];
  const blank = (n: PNode) => n.t === 'text' && !n.s.trim();
  const spanOf = (n: PNode): Span => {
    let first = 0, last = -1;
    const walk = (x: PNode) => {
      if (x.t !== 'el') return;
      const b = ix.blockOf.get(x);
      if (b) { if (!first) first = b; last = b; return; }
      x.children.forEach(walk);
    };
    walk(n);
    return [first, last];
  };
  const add = (p: Omit<PagePart, 'ids'>) => { out.push({ ...p, ids }); ids = []; };
  const cut = (n: PEl, blk: number) => {
    const pics = n.children.filter((k) => k.t === 'el' && k.tag === 'img');
    const lines: PNode[][] = [[]];
    let size = 0;
    for (const k of n.children) {
      if (k.t === 'el' && k.tag === 'img') continue;
      lines[lines.length - 1].push(k);
      size += textSize(k);
      if (k.t === 'el' && k.tag === 'br' && size > 1200) { lines.push([]); size = 0; }
    }
    if (!lines[lines.length - 1].length) lines.pop();
    lines[lines.length - 1].push(...pics);
    lines.forEach((children, i) => {
      let first = Infinity, last = -1;
      const walk = (x: PNode) => {
        if (x.t === 'el') { x.children.forEach(walk); return; }
        for (const t of ix.tokensOf.get(x)?.toks || []) if (t.w != null) { if (first === Infinity) first = t.w; last = t.w; }
      };
      children.forEach(walk);
      add({ node: { ...n, children }, span: [blk, blk, first, last], after: i > 0, before: i < lines.length - 1 });
    });
  };
  const walk = (nodes: PNode[]) => {
    for (const n of nodes) {
      if (n.t === 'el' && BOXES.has(n.tag) && !ix.blockOf.has(n) && n.children.some((k) => k.t === 'el') && n.children.every((k) => blank(k) || (k.t === 'el' && !isInline(k)))) {
        if (n.id) ids.push(n.id);
        walk(n.children);
        continue;
      }
      if (blank(n)) continue;
      const blk = n.t === 'el' ? ix.blockOf.get(n) : undefined;
      if (n.t === 'el' && blk && textSize(n) > 3000 && n.children.every((k) => isInline(k) || (k.t === 'el' && k.tag === 'img'))) cut(n, blk);
      else add({ node: n, span: spanOf(n) });
    }
  };
  walk(root.children);
  laid.set(root, out);
  return out;
}
/** The part about this share of the way down the page (by about how high each is). */
export function partAtShare(root: PEl, ix: Indexed, share: number, width: number, fs: number, zh: boolean) {
  const all = partsOf(root, ix), highs = all.map((p) => estimate(p, lineWidth(width), fs, fs * (zh ? 1.9 : 1.75)));
  let left = share * highs.reduce((a, x) => a + x, 0);
  for (let k = 0; k < all.length; k++) { left -= highs[k]; if (left < 0) return k; }
  return Math.max(0, all.length - 1);
}
const lineWidth = (screen: number) => Math.min(680, screen) - 44;
/** Which part holds this id (an anchor a link goes to). */
export function partOfAnchor(root: PEl, ix: Indexed, id: string) {
  const has = (x: PNode): boolean => x.t === 'el' && (x.id === id || x.children.some(has));
  return partsOf(root, ix).findIndex((p) => p.ids.includes(id) || has(p.node));
}

/** How much text a part holds (characters), to share out the drawing. */
const sizeOf = new WeakMap<PNode, number>();
const textSize = (n: PNode): number => {
  if (n.t === 'text') return n.s.length;
  let x = sizeOf.get(n);
  if (x == null) { x = n.children.reduce((a, k) => a + textSize(k), 0) + 40; sizeOf.set(n, x); }
  return x;
};
/** The parts that hold the first `budget` characters (at least one). */
const partsFor = (all: PagePart[], from: number, budget: number) => {
  let k = from, used = 0;
  while (k < all.length && (k === from || used < budget)) used += textSize(all[k++].node) + 100; // (a short line costs nearly as much as a long one)
  return k;
};

/**
 * `firstChars`: draw only the parts holding about this much text at first, then the rest a little at a time, frame
 * by frame — a chapter turned to shows its top at once instead of holding everything up while all of it is built.
 * `onlyChars`: draw only that much and no more (a chapter lying beside the one read: only its top can show).
 */
export const PageView = memo(PageOf, (a, b) => a.root === b.root && a.ix === b.ix && a.look === b.look && a.c === b.c && a.fontSize === b.fontSize && a.zh === b.zh && a.onlyChars === b.onlyChars && a.firstChars === b.firstChars && a.near === b.near && web);
/** About how high a part will be (px): the lines its text takes — a Chinese letter is as wide as the type, another about
 * .46 of it — and the room after each block. */
const lengths = new WeakMap<PNode, { /** each line as broken by hand, in ems */ lines: number[]; blocks: number }>();
const estimate = (p: PagePart, width: number, fs: number, lh: number) => {
  let x = lengths.get(p.node);
  if (!x) {
    const lines: number[] = [];
    let w = 0, blocks = 0;
    const end = () => { if (w) lines.push(w); w = 0; };
    const walk = (n: PNode) => {
      if (n.t === 'text') { for (let i = 0; i < n.s.length; i++) { const c = n.s.charCodeAt(i); w += c >= 0x2e80 ? 1 : c > 32 && c !== 160 ? 0.47 : w ? 0.25 : 0; } return; }
      if (n.tag === 'br') { lines.push(w); w = 0; return; }
      const block = !isInline(n);
      if (block) end();
      const had = lines.length;
      n.children.forEach(walk);
      if (block) { end(); if (lines.length > had && /^(p|h\d|ul|ol|blockquote|pre|figure)$/.test(n.tag)) blocks++; }
    };
    walk(p.node);
    end();
    x = { lines, blocks };
    lengths.set(p.node, x);
  }
  const room = width / fs;
  let rows = 0;
  for (const w of x.lines) rows += Math.max(1, Math.ceil(w / room));
  return rows * lh + (p.before ? 0 : x.blocks * 0.8 * fs);
};
/** The parts in bunches (see PageOf's cache): where each begins, and the end. At most 24 parts, or about 5000 letters. */
const bunched = new WeakMap<PagePart[], number[]>();
const bunchesOf = (all: PagePart[]) => {
  let at = bunched.get(all);
  if (at) return at;
  at = [0];
  for (let k = 0, n = 0, used = 0; k < all.length; k++) {
    const size = textSize(all[k].node);
    if (n && (n >= 24 || used + size > 5000)) { at.push(k); n = used = 0; }
    n++; used += size;
  }
  at.push(all.length);
  bunched.set(all, at);
  return at;
};
/** A chapter with more text than this (characters) is a very long one. */
const LONG = 60000;
type Bunch = { a: number; z: number; before: number; mb: number; sig: string; el: ReactNode };
function PageOf({ root, sigOf, onPartLayout, firstChars, onlyChars, near, onRest, look: _look, ...d }: Draw & { root: PEl; onPartLayout: (k: number, y: number) => void; firstChars?: number; onlyChars?: number;
  /** The part to open at: it and those round it first, then the rest both ways (room for what's above is kept meanwhile). */
  near?: number;
  /** About how high what isn't drawn yet is, below what is; and whether all of it is drawn now and its height exact. */
  onRest?: (px: number, exact: boolean) => void;
  /** Something new each time the words' looks (wordStyle, sigOf…) may have changed: the page is gone through again. */
  look: unknown }) {
  const all = partsOf(root, d.ix);
  const total = all.length;
  const { width: winW } = useWindowDimensions();
  const lineW = lineWidth(winW), lh = d.fontSize * (d.zh ? 1.9 : 1.75);
  const back = (from: number, budget: number) => { let k = from, used = 0; while (k > 0 && used < budget) used += textSize(all[--k].node) + 100; return k; };
  const start = (): [number, number] => (onlyChars ? [0, partsFor(all, 0, onlyChars)] : firstChars ? [0, partsFor(all, 0, firstChars)]
    : near != null && web ? [back(near, 2500), partsFor(all, near, 4500)] : [0, total]);
  const at = near != null && web ? near : firstChars ? 0 : null; // (what must be drawn first)
  const [shown, setShown] = useState(() => ({ root, r: start() }));
  // (A chapter beside the one read, once it's turned to, keeps what's drawn of it and goes on from there — unless it's
  // opened at a place that isn't drawn yet.)
  const whole = !onlyChars && at == null;
  const [from, upTo] = shown.root !== root ? start() : whole ? [0, total] : at != null && !onlyChars && (at < shown.r[0] || at >= shown.r[1]) ? start() : shown.r;
  const budget = useRef(8000), began = useRef(0);
  useEffect(() => {
    // (Each step about as much as is drawn in 40 ms on this device.)
    if (began.current) { const took = performance.now() - began.current; began.current = 0; budget.current = Math.max(3000, Math.min(30000, budget.current * Math.max(0.5, Math.min(2, 40 / took)))); }
    if (shown.root !== root || shown.r[0] !== from || shown.r[1] !== upTo) { setShown({ root, r: [from, upTo] }); return; }
    if (onlyChars || (!from && upTo >= total)) return;
    const id = setTimeout(() => {
      began.current = performance.now();
      const n = from && upTo < total ? budget.current / 2 : budget.current;
      setShown({ root, r: [from ? back(from, n) : 0, upTo < total ? partsFor(all, upTo, n) : total] });
    }, 16);
    return () => clearTimeout(id);
  }, [shown, from, upTo, total, root, onlyChars]);
  // (About how high the parts are, added up: room is kept above what's drawn, and the reader told how much is below.)
  const highTo = useMemo(() => {
    if (whole) return null;
    const sums = new Float64Array(total + 1);
    for (let k = 0; k < total; k++) sums[k + 1] = sums[k] + estimate(all[k], lineW, d.fontSize, lh);
    return sums;
  }, [all, lineW, lh, whole]);
  // (A very long chapter's bunches are laid out by the browser only as they come near the screen, each holding about its
  // height until then: all of a 200,000 px chapter laid out took four times as long. Shorter ones are laid out whole, so
  // a share of the way down is exact.)
  const long = useMemo(() => all.reduce((x, p) => x + textSize(p.node), 0) > LONG, [all]);
  const above = highTo && from ? Math.round(highTo[from]) : 0;
  useEffect(() => { onRest?.(highTo ? highTo[total] - highTo[upTo] : 0, !from && upTo >= total && !long); }, [from, upTo, highTo, long]);
  // A part is laid out (drawPart) only when its look changed — the same rule `Part` redraws by — so the reader's other
  // renders (the bars, the selection's handles, the progress) don't lay out the whole chapter again for nothing. And the
  // parts are in bunches: a bunch whose parts are as they were is the very same element, so a step that adds a few lines
  // to a long chapter costs those few lines, not a pass over the thousands already there.
  const now = [root, d.ix, _look, d.c, d.fontSize, d.zh, wordPress.byTarget];
  const cache = useRef<{ for: unknown[]; parts: Map<number, { sig: string; drawn: Drawn | null }>; bunches: Map<number, Bunch> }>({ for: [], parts: new Map(), bunches: new Map() });
  if (cache.current.for[0] !== root) cache.current = { for: now, parts: new Map(), bunches: new Map() };
  const same = web && cache.current.for.every((x, i) => x === now[i]);
  cache.current.for = now;
  const sigFor = (k: number) => `${sigOf(all[k].span)}|${d.fontSize}|${d.c.scheme}|${d.zh}|${wordPress.byTarget}`;
  const draw = (k: number, sig: string) => {
    const hit = cache.current.parts.get(k);
    if (hit && hit.sig === sig) return hit.drawn;
    const n = all[k], made = drawPart(n.node, { ...d, sigOf }, k);
    // (Its margins collapse with the parts beside it, the first's top kept.)
    const fresh = made && (n.after || n.before) ? { el: made.el, mt: n.after ? 0 : made.mt, mb: n.before ? 0 : made.mb } : made;
    cache.current.parts.set(k, { sig, drawn: fresh });
    return fresh;
  };
  const rows: ReactNode[] = [];
  let mb = -1; // (the bottom margin of the part before; -1: there's none)
  const ends = bunchesOf(all);
  for (let j = 0; j + 1 < ends.length && ends[j] < upTo; j++) {
    if (ends[j + 1] <= from) continue;
    const a = Math.max(from, ends[j]), z = Math.min(upTo, ends[j + 1]), hit = cache.current.bunches.get(j);
    const fits = !!hit && hit.a === a && hit.z === z && hit.before === mb;
    if (fits && same) { rows.push(hit.el); mb = hit.mb; continue; }
    const sigs: string[] = [];
    for (let k = a; k < z; k++) sigs.push(sigFor(k));
    const sig = sigs.join('\n');
    if (fits && hit.sig === sig) { rows.push(hit.el); mb = hit.mb; continue; }
    const before = mb, kids: ReactNode[] = [];
    for (let k = a; k < z; k++) {
      const p = draw(k, sigs[k - a]);
      if (!p) continue;
      kids.push(<Part key={k} k={k} drawn={p} mt={mb < 0 ? p.mt : Math.max(mb, p.mt)} sig={sigs[k - a]} page={root} onLayout={(e) => onPartLayout(k, e.nativeEvent.layout.y)} />);
      mb = p.mb;
    }
    // (`auto`: once it's been laid out, its real height — not that of a bunch still being filled.)
    const el = web ? <View key={j} style={long && highTo ? ([styles.bunch, { containIntrinsicSize: `${a === ends[j] && z === ends[j + 1] ? 'auto ' : ''}${Math.round(highTo[z] - highTo[a])}px` }] as object) : undefined}>{kids}</View> : <Fragment key={j}>{kids}</Fragment>;
    cache.current.bunches.set(j, { a, z, before, mb, sig, el });
    rows.push(el);
  }
  return (
    <View>
      {above ? <View style={{ height: above }} /> : null}
      {rows}
      {/* (the last margin meets the chapter buttons' 28px above them: only what's more) */}
      <View style={{ height: Math.max(0, mb - 28) }} />
    </View>
  );
}

export { BOOK_BLOCKS };
export const NAV_FONT = UI_FONT;
const styles = StyleSheet.create({
  quote: { borderLeftWidth: 3 },
  // (6 either side: what sticks out of the text — a highlight's ends — isn't cut off at the bunch's edge)
  bunch: { contentVisibility: 'auto', marginHorizontal: -6, paddingHorizontal: 6 } as object,
  row: { flexDirection: 'row' },
  cell: { flex: 1, borderWidth: 1, paddingVertical: 4, paddingHorizontal: 8 },
  table: { alignSelf: 'flex-start', maxWidth: '100%' },
});
