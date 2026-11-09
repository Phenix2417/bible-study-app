// The word tools (dictionary, pronunciation, Bible dictionaries, Strong's, grammar), for any reader to use.
export { WordPanel, type WordPanelProps } from './WordPanel';
export { openDictionary, selectionWords, doubleTap, type DictionaryParams } from './open';
export { useWordMarks, wordMarks, markText } from './marks';
export { dictKey, strongsEntries, STRONGS_RE, type StrongsWord, type WordCtx } from './data';
export { StrongsEntry } from './sections';
export type { Ref as BibleRef } from './refs';
