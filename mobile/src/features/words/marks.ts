// Marking words in the Bible text that have dictionary entries (the web app's markBibleWords): a small number after a
// word, on its first appearance in the chapter, saying how many of Easton, the ISBE, Theology and Doctrine have it —
// Easton and the ISBE on names (capitalised mid-sentence, or at a sentence's start when the chapter also has it
// mid-sentence; God's names always; temple, tabernacle, sanctuary, synagogue), Theology and Doctrine on any word they
// have an entry for. English text only.
//
// For the reader: `const marks = useWordMarks(tokens, enabled)`; then `marks.get(`${verse}:${word}`)` is the number to
// draw after that word (undefined for none). Nothing changes in the text itself.
import { useEffect, useState } from 'react';

import type { Token } from '../../lib/bible';
import { useApp } from '../../state/AppState';
import { bibleMarks, dictKey, theologyIn, theologyTerms, type TheologyEntry, type WordCtx } from './data';

const BUILDINGS = new Set(['temple', 'tabernacle', 'sanctuary', 'synagogue']);
const ALWAYS = new Set(['God', 'Lord', 'LORD', 'GOD', 'Yahweh', 'Jesus', 'Christ']);

/** Word place ("verse:word", verse from 1) -> its number. Fetches once per word; offline it uses what it has. */
export async function wordMarks(ctx: WordCtx, tokens: Token[][]): Promise<Map<string, number>> {
  const words: { k: string; text: string; v: number }[] = [];
  tokens.forEach((verse, vi) => verse.forEach((tok, w) => words.push({ k: `${vi + 1}:${w}`, text: tok.t, v: vi + 1 })));
  const out = new Map<string, number>();
  if (!words.length) return out;
  const keyOf = words.map((x) => dictKey(x.text));
  const capOf: (string | null)[] = [];
  const startOf: boolean[] = [];
  const midCaps = new Set<string>();
  words.forEach((x, i) => {
    const prev = words[i - 1];
    const starts = !prev || prev.v !== x.v || /[.?!:;“"‘(—]$/.test(prev.text) || /^[“"‘(]/.test(x.text);
    const n = x.text.replace(/[’']s$/, '').replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
    startOf[i] = starts;
    capOf[i] = /^[A-Z][A-Za-z'-]+$/.test(n) ? n : null;
    if (capOf[i] && !starts) midCaps.add(n);
  });
  const isName = (i: number) => {
    const n = capOf[i];
    if (n) return n !== 'I' && (ALWAYS.has(n) || !startOf[i] || midCaps.has(n));
    return BUILDINGS.has(keyOf[i]);
  };
  let terms: Map<string, TheologyEntry> | null = null;
  try {
    terms = await theologyTerms(ctx);
  } catch {
    /* not loaded: Easton and the ISBE only */
  }
  let has: (w: string) => string[] = () => [];
  try {
    has = await bibleMarks(ctx, keyOf.filter(Boolean));
  } catch {
    /* offline */
  }
  const seen = new Set<string>(); // only a word's first appearance gets its number
  words.forEach((x, i) => {
    const k = keyOf[i];
    if (!k) return;
    const th = terms ? theologyIn(terms, k) : null;
    const n = (isName(i) ? has(k).filter((s) => s === 'easton' || s === 'isbe').length : 0) + (th ? (th.doctrine ? 2 : 1) : 0);
    if (!n || seen.has(k)) return;
    seen.add(k);
    out.set(x.k, n);
  });
  return out;
}

/** The marks for a chapter's words (empty while loading, when off, or for Chinese text: pass enabled = false). */
export function useWordMarks(tokens: Token[][], enabled: boolean) {
  const { server, api } = useApp();
  const [marks, setMarks] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    setMarks(new Map());
    if (!enabled || !tokens.length) return;
    let live = true;
    wordMarks({ server, api }, tokens).then((m) => live && setMarks(m)).catch(() => {});
    return () => {
      live = false;
    };
  }, [tokens, enabled, server, api]);
  return marks;
}

/** The small raised number for a word: ¹ ² ³ (as plain characters, so it can sit inside the verse's Text). */
export const markText = (n: number) => String(n).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[+d]);
