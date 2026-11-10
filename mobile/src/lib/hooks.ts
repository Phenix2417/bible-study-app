// Places where other parts of the app (chat, the dictionary, commentaries) plug into the reader and the notes.
// Each is set by the part that provides it (e.g. the chat screen sets `shareToChat` when it loads); until then the
// reader falls back to a short notice. Assign them; never rename them.
import type { Note } from './bible';

/** A passage (or a note) to send in a chat, in the shape the web app sends as a message's `ref` (see noteVerse). */
export type SharedVerse = {
  kind?: 'note';
  book: string;
  chapter: number;
  start: number;
  end: number;
  version: string;
  label: string;
  text: string;
  parts?: { main: [number, string][]; alt?: [number, string][] };
  alt?: { version: string; label: string; text: string };
};

/** A commentary quote in a note's text: “quote” — Matthew Henry on John 1:1–5. */
export type QuoteRef = { index: number; length: number; quoteLength: number; text: string; name: string; bookName: string; chapter: number; from: number };

export const hooks: {
  /** Share a verse or a note to a chat (`text`: words to send with it, e.g. the note's text). Set by the chat agent. */
  shareToChat?: (verse: SharedVerse, text?: string) => void;
  /** Open a chat with a friend with a draft message (e.g. asking about a Bible version they have). Set by the chat agent. */
  askFriend?: (friend: { id: number; username: string; displayName: string }, prefill: string) => void;
  /** Open the commentary where a note's quote came from. Set by the commentary agent. */
  openQuotedCommentary?: (q: QuoteRef) => void;
  /** Open the commentary page at a verse of the chapter being read. Set by the commentary agent. */
  openCommentary?: (verse: number | null) => void;
  /** A double tap on a word in the reader: its dictionary entry. Set by the dictionary agent. */
  openDictionary?: (word: string, at: { book: string; chapter: number; version: string; verse: number; word: number }) => void;
  /** Close the dictionary's bubble (the selection it was opened on went). Set by the dictionary agent. */
  closeDictionary?: () => void;
  /** Called after a note is saved or deleted (e.g. a shelf reader redrawing). */
  onNotesChanged?: (note: Note | null) => void;
} = {};
