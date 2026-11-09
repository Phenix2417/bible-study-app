// HOOK FOR THE DICTIONARY PANEL (word tools). The commentary page offers "Dictionary" in its selection toolbar when one
// word is selected, and opens a Strong's number's word (G3704, H430: shown as the Greek or Hebrew word) when it's
// tapped — but only once a handler is registered here. The word-tools feature registers one at start-up:
//
//   import { setCommentaryDictionary } from '../commentary/dictionaryHook';
//   setCommentaryDictionary((req) => { /* open the dictionary panel for req.word, or req.strongs */ });
//
// Until then the button isn't shown and a Strong's word shows its meaning in a small box on the commentary page.
import { useSyncExternalStore } from 'react';

export type DictionaryRequest = {
  /** The selected word as it appears in the commentary (or the Greek / Hebrew word for a Strong's number). */
  word: string;
  /** The commentary's language: 'en', 'zh-Hans' or 'zh-Hant'. */
  lang: string;
  /** A Strong's number (G3704, H430) when one was tapped. */
  strongs?: string;
  /** Where it was: the commentary and the passage it's on. */
  context: { commentary: string; book: string; chapter: number; verse: number };
};
type Handler = (req: DictionaryRequest) => void;

let handler: Handler | null = null;
const listeners = new Set<() => void>();

/** Register (or with null, remove) the dictionary panel that opens for a word chosen in commentary text. */
export function setCommentaryDictionary(fn: Handler | null) {
  handler = fn;
  listeners.forEach((f) => f());
}
/** Open the dictionary for a word; false when no dictionary is registered. */
export function openCommentaryDictionary(req: DictionaryRequest) {
  if (!handler) return false;
  handler(req);
  return true;
}
/** Whether a dictionary is registered (the toolbar redraws when that changes). */
export function useHasCommentaryDictionary() {
  return useSyncExternalStore(
    (f) => (listeners.add(f), () => listeners.delete(f)),
    () => !!handler,
    () => !!handler,
  );
}
