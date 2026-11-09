// One chapter of a book, drawn from its safe page tree (epub.ts PNode) with React Native views: paragraphs, headings,
// lists, tables, pictures and links; each word of a block selectable, highlights and friends' notes shown on the words.
import { memo, useEffect, useState, type ReactNode } from 'react';
import { Image, Linking, StyleSheet, Text, View, type LayoutChangeEvent, type TextStyle } from 'react-native';

import type { Colors } from '../../theme';
import { dataUri } from './bytes';
import { BOOK_BLOCKS, type Ebook, type Indexed, type PEl, type PNode, type PText } from './epub';

const INLINE = new Set(['em', 'i', 'strong', 'b', 'u', 's', 'sup', 'sub', 'small', 'big', 'span', 'code', 'cite', 'q', 'abbr', 'a', 'br']);
const isInline = (n: PNode) => n.t === 'text' || INLINE.has(n.tag);

export type WordStyle = (blk: number, w: number) => TextStyle | undefined;
export type GapStyle = (blk: number, w: number) => TextStyle | undefined;
type Draw = {
  ix: Indexed;
  ebook: Ebook;
  c: Colors;
  fontSize: number;
  wordStyle: WordStyle;
  gapStyle: GapStyle;
  /** a tap on a word (pageX: where on the screen, for a tap near a side) */
  onWord: (blk: number, w: number, pageX?: number) => void;
  onWordLong: (blk: number, w: number) => void;
  onLink: (file: string, anchor: string) => void;
};

/** A picture from the book, sized to fit the page. */
function BookImage({ ebook, path, maxWidth }: { ebook: Ebook; path: string; maxWidth: number }) {
  const [src, setSrc] = useState<{ uri: string; w: number; h: number } | null>(null);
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
  const w = Math.min(maxWidth, src.w);
  return <Image source={{ uri: src.uri }} style={{ width: w, height: Math.round((w * src.h) / src.w), alignSelf: 'center', marginVertical: 6 }} resizeMode="contain" />;
}

function inlineStyle(tag: string, fontSize: number, c: Colors): TextStyle | undefined {
  switch (tag) {
    case 'em': case 'i': case 'cite': return { fontStyle: 'italic' };
    case 'strong': case 'b': return { fontWeight: '700' };
    case 'u': return { textDecorationLine: 'underline' };
    case 's': return { textDecorationLine: 'line-through' };
    case 'sup': case 'sub': case 'small': return { fontSize: Math.round(fontSize * 0.7) };
    case 'big': return { fontSize: Math.round(fontSize * 1.2) };
    case 'code': return { fontFamily: 'monospace' };
    case 'a': return { color: c.primary, textDecorationLine: 'underline' };
    default: return undefined;
  }
}
function blockStyle(tag: string, fontSize: number): TextStyle {
  const lh = Math.round(fontSize * 1.6);
  const h = { h1: 1.6, h2: 1.4, h3: 1.25, h4: 1.1, h5: 1, h6: 0.95 }[tag];
  if (h) return { fontSize: Math.round(fontSize * h), lineHeight: Math.round(fontSize * h * 1.3), fontWeight: '700', marginTop: Math.round(fontSize * 0.6), marginBottom: Math.round(fontSize * 0.3) };
  if (tag === 'pre') return { fontFamily: 'monospace', fontSize: Math.round(fontSize * 0.85), lineHeight: lh };
  if (tag === 'figcaption' || tag === 'caption') return { fontSize: Math.round(fontSize * 0.85), lineHeight: lh, textAlign: 'center', fontStyle: 'italic' };
  if (tag === 'th') return { fontSize, lineHeight: lh, fontWeight: '700' };
  return { fontSize, lineHeight: lh, marginBottom: tag === 'p' || tag === 'div' ? Math.round(fontSize * 0.55) : 0 };
}

function drawText(n: PText, d: Draw, inLink: boolean, key: string): ReactNode {
  const w = d.ix.tokensOf.get(n);
  if (!w) return n.s.replace(/\s+/g, ' ');
  const { blk, toks } = w;
  return toks.map((tok, i) => {
    if (tok.w == null) {
      // (a space between two words takes their colour when both have it)
      const prev = toks[i - 1]?.w;
      const st = prev != null ? d.gapStyle(blk, prev) : undefined;
      const s = tok.s.includes('\n') ? ' ' : tok.s.replace(/\s+/g, ' ');
      return st ? <Text key={`${key}g${i}`} style={st}>{s}</Text> : s;
    }
    const ww = tok.w;
    return (
      <Text key={`${key}w${i}`} style={d.wordStyle(blk, ww)}
        {...(inLink ? {} : { onPress: (e: { nativeEvent: { pageX: number } }) => d.onWord(blk, ww, e?.nativeEvent?.pageX), onLongPress: () => d.onWordLong(blk, ww) })}>
        {tok.s}
      </Text>
    );
  });
}

function drawInline(n: PNode, d: Draw, inLink: boolean, key: string): ReactNode {
  if (n.t === 'text') return drawText(n, d, inLink, key);
  if (n.tag === 'br') return '\n';
  const link = n.link || n.href;
  const kids = n.children.map((k, i) => drawInline(k, d, inLink || !!link, `${key}.${i}`));
  const st = inlineStyle(link ? 'a' : n.tag, d.fontSize, d.c);
  const onPress = n.link ? () => d.onLink(n.link!.file, n.link!.anchor) : n.href ? () => Linking.openURL(n.href!).catch(() => {}) : undefined;
  if (!st && !onPress) return <Text key={key}>{kids}</Text>;
  return <Text key={key} style={st} onPress={onPress} suppressHighlighting>{kids}</Text>;
}

/** Draw a block: a Text when everything in it is inline, else a View of its parts (runs of inline content as Texts). */
function drawBlock(n: PEl, d: Draw, key: string, prefix: string | null = null, maxWidth = 680): ReactNode {
  const fs = d.fontSize;
  if (n.tag === 'img') return n.img ? <BookImage key={key} ebook={d.ebook} path={n.img} maxWidth={maxWidth} /> : null;
  if (n.tag === 'hr') return <View key={key} style={{ height: StyleSheet.hairlineWidth, backgroundColor: d.c.border, marginVertical: fs * 0.6 }} />;
  const textStyle = [blockStyle(n.tag, fs), { color: d.c.text }];
  const imgs = n.children.filter((k) => k.t === 'el' && k.tag === 'img') as PEl[];
  const others = n.children.filter((k) => !(k.t === 'el' && k.tag === 'img'));
  if (others.every(isInline)) {
    const hasWords = others.some((k) => k.t === 'el' || k.s.trim());
    const text = hasWords || prefix ? (
      <Text key={`${key}t`} style={textStyle}>
        {prefix}
        {others.map((k, i) => drawInline(k, d, false, `${key}.${i}`))}
      </Text>
    ) : null;
    if (!imgs.length) return text ? <View key={key} style={n.tag === 'blockquote' ? [styles.quote, { borderLeftColor: d.c.border }] : undefined}>{text}</View> : null;
    return <View key={key}>{text}{imgs.map((im, i) => drawBlock(im, d, `${key}i${i}`, null, maxWidth))}</View>;
  }
  // A container: lists number their items, tables lay out their rows.
  const parts: ReactNode[] = [];
  let run: PNode[] = [];
  let item = 0;
  const flush = (i: number) => {
    if (run.some((k) => k.t === 'el' || k.s.trim())) parts.push(<Text key={`${key}r${i}`} style={textStyle}>{run.map((k, j) => drawInline(k, d, false, `${key}.${i}.${j}`))}</Text>);
    run = [];
  };
  n.children.forEach((k, i) => {
    if (isInline(k)) { run.push(k); return; }
    flush(i);
    const el = k as PEl;
    if (el.tag === 'li') {
      item++;
      const mark = n.tag === 'ol' ? `${item}. ` : '• ';
      parts.push(drawBlock(el, d, `${key}.${i}`, mark, maxWidth - 18));
    } else parts.push(drawBlock(el, d, `${key}.${i}`, null, maxWidth));
  });
  flush(n.children.length);
  const box =
    n.tag === 'tr' ? styles.row
    : n.tag === 'td' || n.tag === 'th' ? styles.cell
    : n.tag === 'blockquote' ? [styles.quote, { borderLeftColor: d.c.border }]
    : n.tag === 'ul' || n.tag === 'ol' ? styles.list
    : n.tag === 'table' ? [styles.table, { borderColor: d.c.border }]
    : undefined;
  return <View key={key} style={box}>{prefix ? <Text style={textStyle}>{prefix}</Text> : null}{parts}</View>;
}

/** One top-level part of the page, drawn again only when its words' look changes (sig). */
const Part = memo(
  function Part({ node, d, k, onLayout }: { node: PNode; d: Draw; k: number; sig: string; onLayout: (e: LayoutChangeEvent) => void }) {
    const inner = node.t === 'text' ? (node.s.trim() ? <Text style={[blockStyle('p', d.fontSize), { color: d.c.text }]}>{node.s.trim()}</Text> : null)
      : isInline(node) ? <Text style={[blockStyle('p', d.fontSize), { color: d.c.text }]}>{drawInline(node, d, false, `p${k}`)}</Text>
      : drawBlock(node, d, `p${k}`);
    return <View onLayout={onLayout}>{inner}</View>;
  },
  (a, b) => a.sig === b.sig && a.node === b.node && a.d.fontSize === b.d.fontSize && a.d.c === b.d.c,
);

/** The block numbers in each top-level part (blocks are numbered in page order, so each part has a range). */
export function partRanges(root: PEl, ix: Indexed) {
  return root.children.map((n) => {
    let first = 0, last = -1;
    const walk = (x: PNode) => {
      if (x.t !== 'el') return;
      const b = ix.blockOf.get(x);
      if (b) { if (!first) first = b; last = b; return; }
      x.children.forEach(walk);
    };
    walk(n);
    return [first, last] as [number, number];
  });
}
/** Which top-level part holds this id (an anchor a link goes to). */
export function partOfAnchor(root: PEl, id: string) {
  const has = (x: PNode): boolean => x.t === 'el' && (x.id === id || x.children.some(has));
  return root.children.findIndex(has);
}

export function PageView({ root, ranges, sigOf, onPartLayout, ...d }: Draw & { root: PEl; ranges: [number, number][]; sigOf: (range: [number, number]) => string; onPartLayout: (k: number, y: number) => void }) {
  return (
    <View>
      {root.children.map((n, k) => (
        <Part key={k} node={n} k={k} d={d} sig={sigOf(ranges[k])} onLayout={(e) => onPartLayout(k, e.nativeEvent.layout.y)} />
      ))}
    </View>
  );
}

export { BOOK_BLOCKS };
const styles = StyleSheet.create({
  quote: { borderLeftWidth: 3, paddingLeft: 12, marginVertical: 4 },
  list: { paddingLeft: 8, marginBottom: 8 },
  row: { flexDirection: 'row', gap: 8 },
  cell: { flex: 1 },
  table: { borderWidth: StyleSheet.hairlineWidth, padding: 6, marginBottom: 8, gap: 4 },
});
