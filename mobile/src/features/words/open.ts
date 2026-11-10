// Opening the dictionary from any reader (the Bible, a commentary, a book): the web app's dictionary bubble over the
// text, by the selected words (./bubble.tsx).
import type { ReactNode } from 'react';

import { inRange, type Place, type Token } from '../../lib/bible';
import { closeDictionary, showDictionaryBubble, type Anchor, type Area } from './bubble';

export type DictionaryParams = {
  /** The selected words as the text has them. */
  words: string[];
  /** Where they are (optional): the book (Hebrew first for the Old Testament), chapter and verse. */
  book?: string;
  chapter?: number;
  verse?: number;
  /** The text's language (e.g. the version's 'en', 'zh-Hans'). */
  lang?: string;
  /** Where the words are on the screen (window coordinates: their middle, top and bottom): the bubble goes just above
   *  them, or below if there's no room, its pointer at them. Without it, it's centred a third of the way down. */
  anchor?: Anchor | null;
  /** The part of the screen showing the text (between the reader's bars); the bubble stays inside it. */
  area?: Area | null;
  /** The selection bubble's row of buttons, drawn above the dictionary as the web app's bubble has it. */
  row?: ReactNode;
  /** Called when it closes (a tap outside it, or closeDictionary()). */
  onClose?: () => void;
};
export { closeDictionary };

export function openDictionary(p: DictionaryParams) {
  showDictionaryBubble({ words: p.words.slice(0, 200), book: p.book || null, anchor: p.anchor, area: p.area, row: p.row, onClose: p.onClose });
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
