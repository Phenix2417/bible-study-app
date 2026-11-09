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
