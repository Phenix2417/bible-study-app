// The words of a book's page in the browser (and so in the Android app, which shows the web build). A page's text is
// plain text, not an element for every word — a long Chinese chapter has 120,000 of them, one per character, and with an
// element each the page froze for seconds and lost taps. Each piece of text in a block (an epub PText) is one <span
// data-t="block.piece">; inside it only words that look different (a highlight, the selection) have spans of their own.
// A word is found from a point on the screen, and its boxes from the word, by its place in that text.
import type { Indexed, PText, Tok } from './epub';

export type Pt = { verse: number; word: number };
type Piece = { toks: Tok[]; first: number; last: number }; // (its words' numbers in the block; first > last: none)
type Pieces = { n: Map<PText, number>; of: Map<number, Piece[]> };

const known = new WeakMap<Indexed, Pieces>();
function piecesOf(ix: Indexed): Pieces {
  let p = known.get(ix);
  if (p) return p;
  p = { n: new Map(), of: new Map() };
  for (const [node, { blk, toks }] of ix.tokensOf) {
    const list = p.of.get(blk) || [];
    if (!list.length) p.of.set(blk, list);
    let first = Infinity, last = -1;
    for (const t of toks) if (t.w != null) { if (first === Infinity) first = t.w; last = t.w; }
    p.n.set(node, list.length);
    list.push({ toks, first, last });
  }
  known.set(ix, p);
  return p;
}
/** (ahead of drawing, so the first piece drawn needn't count them all) */
export const countPieces = (ix: Indexed) => { piecesOf(ix); };
/** What data-t says for a piece of text. */
export const pieceId = (ix: Indexed, node: PText, blk: number) => `${blk}.${piecesOf(ix).n.get(node)}`;
/** A token as it's shown: a run of spaces or line ends is one space. */
export const shownTok = (t: Tok) => (t.w == null ? ' ' : t.s);

/** The text in a piece's element, node by node (not a note's mark, drawn among the words). */
function textNodes(el: HTMLElement) {
  const out: { node: Text; at: number }[] = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => ((n as HTMLElement).dataset?.note ? NodeFilter.FILTER_REJECT : n.nodeType === 3 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
  });
  let at = 0;
  for (let n = walk.nextNode(); n; n = walk.nextNode()) { out.push({ node: n as Text, at }); at += (n as Text).data.length; }
  return { nodes: out, length: at };
}
type Nodes = ReturnType<typeof textNodes>;
const ranger = () => document.createRange();
function setEnds(r: Range, { nodes }: Nodes, a: number, z: number) {
  const find = (i: number, end: boolean) => {
    for (let k = nodes.length - 1; k >= 0; k--) if (nodes[k].at < i || (!end && nodes[k].at === i) || !k) return { n: nodes[k].node, o: Math.min(nodes[k].node.data.length, i - nodes[k].at) };
    return null;
  };
  const s = find(a, false), e = find(z, true);
  if (!s || !e) return false;
  r.setStart(s.n, s.o);
  r.setEnd(e.n, e.o);
  return true;
}

/** The character of a piece under a point (or nearest to it along its line): its number and how far off it is. */
function charAt(el: HTMLElement, ns: Nodes, x: number, y: number) {
  if (!ns.length) return null;
  const r = ranger();
  const lh = parseFloat(getComputedStyle(el).lineHeight) || 0;
  const box = (i: number) => { setEnds(r, ns, i, i + 1); const q = r.getClientRects(); return q[q.length - 1] || r.getBoundingClientRect(); };
  const gap = (b: DOMRect) => Math.max(0, (lh - b.height) / 2); // (a line's room above and below its letters is its own)
  let lo = 0, hi = ns.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1, b = box(mid), g = gap(b);
    if (b.bottom + g < y || (b.top - g <= y && b.right <= x)) lo = mid + 1; else hi = mid;
  }
  let i = lo, b = box(i);
  // (past the end of its line: the line's last character, not the next line's first)
  if (i > 0 && b.top - gap(b) > y) { const before = box(i - 1); if (before.bottom + gap(before) >= y) { i--; b = before; } }
  const dx = x < b.left ? b.left - x : x > b.right ? x - b.right : 0;
  const dy = y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0;
  return { i, far: dy * 4 + dx }; // (prefer the same line)
}

const pieceAt = (ix: Indexed, el: HTMLElement) => {
  const m = /^(\d+)\.(\d+)$/.exec(el.dataset.t || '');
  const p = m && piecesOf(ix).of.get(+m[1])?.[+m[2]];
  return p ? { blk: +m![1], p } : null;
};

/** The word under a point (a space counts as the word before it); or, with `near`, the nearest word to it. */
export function wordAtPoint(ix: Indexed | null, x: number, y: number, root: HTMLElement | null, near = false): Pt | null {
  if (!ix || !root) return null;
  // (Between two lines counts as the line nearest: the letters fill only part of a line's height.)
  let on: HTMLElement | null = null;
  for (const dy of [0, -6, 6, -11, 11]) {
    const hit = document.elementFromPoint(x, y + dy) as HTMLElement | null;
    if (!hit || !root.contains(hit)) { if (!dy) break; continue; } // (something else is on top there)
    on = hit.closest('[data-t]') as HTMLElement | null;
    if (on) { y += dy; break; }
  }
  let tries: HTMLElement[] = on ? [on] : [];
  if (!on) {
    if (!near) return null;
    let best = Infinity;
    // (Among the parts of the page nearest in height only: asking for a box in one not drawn yet makes the browser lay it out.)
    let parts: HTMLElement[] = [], least = Infinity;
    for (const el of root.querySelectorAll<HTMLElement>('[data-part]')) {
      const b = el.getBoundingClientRect();
      if (!b.height) continue;
      const d = y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0;
      if (d < least) { least = d; parts = [el]; } else if (d === least) parts.push(el);
    }
    for (const el of parts.flatMap((p) => [...p.querySelectorAll<HTMLElement>('[data-t]')])) {
      const b = el.getBoundingClientRect();
      if (!b.height) continue;
      const d = (y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0) * 4 + (x < b.left ? b.left - x : x > b.right ? x - b.right : 0);
      if (d < best) { best = d; tries = [el]; } else if (d === best && tries.length < 8) tries.push(el);
    }
  }
  let found: Pt | null = null, far = Infinity;
  for (const el of tries) {
    const at = pieceAt(ix, el);
    if (!at || at.p.last < at.p.first) continue;
    const c = charAt(el, textNodes(el), x, y);
    if (!c || c.far >= far) continue;
    let n = 0, word = at.p.first;
    for (const t of at.p.toks) { if (t.w != null) word = t.w; n += shownTok(t).length; if (n > c.i) break; }
    far = c.far;
    found = { verse: at.blk, word };
  }
  return found;
}

export type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number };
/** A word's boxes on the screen (two when it's broken over a line), with the colour drawn round it. */
export function wordBoxes(ix: Indexed | null, p: Pt, root: HTMLElement | null): Box[] {
  const list = ix && piecesOf(ix).of.get(p.verse);
  if (!list || !root) return [];
  const k = list.findIndex((x) => p.word >= x.first && p.word <= x.last);
  const el = k >= 0 ? root.querySelector<HTMLElement>(`[data-t="${p.verse}.${k}"]`) : null;
  if (!el) return [];
  let a = 0, z = 0;
  for (const t of list[k].toks) { z = a + shownTok(t).length; if (t.w === p.word) break; a = z; }
  const r = ranger();
  if (!setEnds(r, textNodes(el), a, z)) return [];
  const own = r.startContainer.parentElement;
  const pad = own && own !== el ? parseFloat(getComputedStyle(own).paddingTop) || 0 : 0;
  const side = pad ? 1 : 0;
  return [...r.getClientRects()].map((q) => ({ left: q.left - side, right: q.right + side, top: q.top - pad, bottom: q.bottom + pad, width: q.width + 2 * side, height: q.height + 2 * pad }));
}
