import { cmpPlace, inRange, type Place, type Token } from './bible';

const CJK = /[　-〿㐀-鿿＀-￯]/;

export type Selection = { anchor: Place; start: Place; end: Place };

/** The selection from its anchor to another word, in reading order. */
export function extend(anchor: Place, to: Place): Selection {
  return cmpPlace(anchor, to) <= 0 ? { anchor, start: anchor, end: to } : { anchor, start: to, end: anchor };
}

/**
 * The selected words as text, as the web app's selectedQuote(): words in a verse keep their spaces; between verses
 * (and between words with no space) there's a space unless both sides are Chinese.
 */
function joinWords(words: { t: string; spaced: boolean }[]) {
  return words
    .map((x, i) => {
      if (!i) return x.t;
      const prev = words[i - 1].t;
      const spaced = x.spaced || (!CJK.test(prev.slice(-1)) && !CJK.test(x.t[0]));
      return (spaced ? ' ' : '') + x.t;
    })
    .join('');
}

function wordsIn(tokens: Token[][], start: Place, end: Place, onlyVerse?: number) {
  const out: { t: string; spaced: boolean }[] = [];
  tokens.forEach((verse, vi) => {
    const v = vi + 1;
    if (onlyVerse && v !== onlyVerse) return;
    verse.forEach((tok, w) => {
      if (inRange({ verse: v, word: w }, start, end)) out.push({ t: tok.t, spaced: w > 0 && !!verse[w - 1].gap });
    });
  });
  return out;
}

export function quoteOf(tokens: Token[][], start: Place, end: Place) {
  return joinWords(wordsIn(tokens, start, end));
}

/** Each selected verse's words: [[verse, text], ...] (the note's `parts.main`). */
export function partsOf(tokens: Token[][], start: Place, end: Place): [number, string][] {
  const out: [number, string][] = [];
  for (let v = start.verse; v <= end.verse; v++) {
    const text = joinWords(wordsIn(tokens, start, end, v));
    if (text) out.push([v, text]);
  }
  return out;
}

// ---- The reader's words, with a second version read side by side ----
// The second version's words are numbered as verse v + 0.5, so they sort right after verse v and never mix with its
// words (as the web app). `alt` says which text a word is in.

export type ReaderWord = { verse: number; word: number; t: string; spaced: boolean; alt: boolean };
export const isAltPlace = (p: Place) => p.verse % 1 !== 0;

/** Every word of the chapter in reading order: verse 1, its second version, verse 2, … */
export function readerWords(tokens: Token[][], altTokens?: Token[][] | null): ReaderWord[] {
  const out: ReaderWord[] = [];
  tokens.forEach((verse, vi) => {
    verse.forEach((tok, w) => out.push({ verse: vi + 1, word: w, t: tok.t, spaced: w > 0 && !!verse[w - 1].gap, alt: false }));
    altTokens?.[vi]?.forEach((tok, w, list) => out.push({ verse: vi + 1.5, word: w, t: tok.t, spaced: w > 0 && !!list[w - 1].gap, alt: true }));
  });
  return out;
}

const inSel = (x: ReaderWord, s: { start: Place; end: Place }) => inRange(x, s.start, s.end);

/** The selected words as text; which: only the first ('main') or only the second ('alt') version's. */
export function selectedQuote(words: ReaderWord[], s: { start: Place; end: Place }, which?: 'main' | 'alt') {
  return joinWords(words.filter((x) => inSel(x, s) && (!which || (which === 'alt') === x.alt)));
}

/** The selected words of one version, verse by verse: [[verse, text]…]. */
export function selectedParts(words: ReaderWord[], s: { start: Place; end: Place }, which: 'main' | 'alt'): [number, string][] {
  const out: [number, string][] = [];
  for (const x of words.filter((w) => inSel(w, s) && (which === 'alt') === w.alt)) {
    const v = Math.floor(x.verse);
    const last = out[out.length - 1];
    if (last && last[0] === v) last[1] += (x.spaced ? ' ' : '') + x.t;
    else out.push([v, x.t]);
  }
  return out;
}

/** Does the selection contain at least one whole sentence (from its first word to its . ? or !)? */
export function hasFullSentence(words: ReaderWord[], s: { start: Place; end: Place }) {
  const ends = (i: number) => /[.!?。！？]['"’”)\]）」』]*$/.test(words[i].t);
  const first = words.findIndex((x) => !cmpPlace(x, s.start));
  const last = words.findIndex((x) => !cmpPlace(x, s.end));
  if (first < 0 || last < 0) return false;
  for (let i = first; i <= last; i++) {
    if (!(i === 0 || ends(i - 1))) continue;
    for (let j = i; j <= last; j++) if (ends(j)) return true;
    return false;
  }
  return false;
}
