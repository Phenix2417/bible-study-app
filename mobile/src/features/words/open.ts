// Opening the dictionary from any reader (the Bible, a commentary, a book): the /dictionary route with the words.
import { router } from 'expo-router';

import { inRange, type Place, type Token } from '../../lib/bible';

export type DictionaryParams = {
  /** The selected words as the text has them. */
  words: string[];
  /** Where they are (optional): the book (Hebrew first for the Old Testament), chapter and verse. */
  book?: string;
  chapter?: number;
  verse?: number;
  /** The text's language (e.g. the version's 'en', 'zh-Hans'). */
  lang?: string;
};

export function openDictionary(p: DictionaryParams) {
  router.push({
    pathname: '/dictionary',
    params: {
      words: JSON.stringify(p.words.slice(0, 200)),
      ...(p.book ? { book: p.book } : {}),
      ...(p.chapter ? { chapter: String(p.chapter) } : {}),
      ...(p.verse ? { verse: String(p.verse) } : {}),
      ...(p.lang ? { lang: p.lang } : {}),
    },
  });
}

/** The words of a reader selection (tokens by verse, as verseTokens gives them), in order. */
export function selectionWords(tokens: Token[][], start: Place, end: Place) {
  const out: string[] = [];
  tokens.forEach((verse, vi) => verse.forEach((tok, w) => inRange({ verse: vi + 1, word: w }, start, end) && out.push(tok.t)));
  return out;
}

/** A double-tap detector: call it with what was tapped; true when it's the second tap on the same thing in time. */
export function doubleTap(ms = 320) {
  let last = { key: '', at: 0 };
  return (key: string) => {
    const now = Date.now();
    const hit = last.key === key && now - last.at < ms;
    last = hit ? { key: '', at: 0 } : { key, at: now };
    return hit;
  };
}
