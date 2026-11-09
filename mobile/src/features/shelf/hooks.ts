// Where the shelf's readers hand over to other parts of the app, built by others. Each is a slot the other feature
// fills in (once, at start) — until it does, the button for it isn't shown.
//
//   import { shelfHooks } from '../features/shelf/hooks';
//   shelfHooks.openDictionary = ({ text, words, lang }) => router.push({ pathname: '/dictionary', params: { q: text } });
//   shelfHooks.shareToChat = (passage) => router.push({ pathname: '/share', params: { … } });
//   shelfHooks.setParallel = (versionId) => …the Bible reader's side-by-side version…;

export type BookPassage = {
  /** the shelf book's id, title and format */
  lib: string; title: string; format: string;
  /** where in it: chapter (a PDF's page, from 0), and the block/word range (as saved with book notes) */
  chapter: number; start: { verse: number; word: number }; end: { verse: number; word: number };
  /** the words selected, the chapter's heading, and the note written on them, if any */
  quote: string; where: string; note?: string; noteId?: string;
};

export const shelfHooks: {
  /** HOOK (dictionary): words selected in a book — look them up. `words`: each selected word; `lang`: the book's language. */
  openDictionary: null | ((q: { text: string; words: string[]; lang?: string }) => void);
  /** HOOK (chat): a passage or a note from a book, shared to a chat. */
  shareToChat: null | ((p: BookPassage) => void);
  /** HOOK (Bible reader): show this version side by side with the one being read (null: none). Used by "Open as Bible"
   * for an ebook holding two translations (e.g. ESV with 和合本). */
  setParallel: null | ((versionId: string | null) => void);
} = { openDictionary: null, shareToChat: null, setParallel: null };
