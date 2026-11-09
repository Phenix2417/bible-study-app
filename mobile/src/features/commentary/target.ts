// Where a highlight or note made on commentary text goes in the Bible (the web app's commentaryTarget): the words
// selected when the page was opened (if this comment is about them), otherwise the verses the comment is on (the
// chapter's first verse for its introduction). The note says what was quoted: “…” — Matthew Henry on John 1:1–5, which
// the Notes page shows as a link back to the quote (see QuoteText).
import { cmpPlace, newId, verseTokens, type Note, type Place, type Verse } from '../../lib/bible';
import { partsOf, quoteOf } from '../../lib/selection';
import { englishBookName } from './text';

export type Origin = { book: string; chapter: number; start: Place; end: Place };

export function commentaryTarget({
  book, chapter, version, chinese, verses, from, to, origin, myNotes, cited, name,
}: {
  book: string;
  chapter: number;
  version: string;
  chinese: boolean;
  verses: Verse[];
  /** The verses the comment is on (0: the introduction). */
  from: number;
  to: number;
  origin: Origin | null;
  myNotes: Note[];
  /** The commentary words selected. */
  cited: string;
  name: string;
}) {
  const tokens = verses.map(([t]) => verseTokens(t, chinese));
  const last = (v: number) => Math.max(0, (tokens[v - 1]?.length || 1) - 1);
  const o = origin && origin.book === book && origin.chapter === chapter ? origin : null;
  let start: Place, end: Place;
  if (o && (!from || (o.start.verse <= to && o.end.verse >= from))) ({ start, end } = o);
  else if (from) { start = { verse: from, word: 0 }; end = { verse: to, word: last(to) }; }
  else { start = { verse: 1, word: 0 }; end = { verse: 1, word: last(1) }; }

  // English book names in the stored reference, so the quote link works whichever language the app is in.
  const passage = from ? `${englishBookName(book)} ${chapter}:${from}${to > from ? `–${to}` : ''}` : `${englishBookName(book)} ${chapter}`;
  const existing = myNotes.find((n) => n.book === book && n.chapter === chapter && (n.version || 'web') === version && !cmpPlace(n.start, start) && !cmpPlace(n.end, end));
  const quote = (tokens.length ? quoteOf(tokens, start, end) : '') || `${englishBookName(book)} ${chapter}:${start.verse}`;
  const note: Note = existing
    ? { ...existing }
    : { id: newId(), book, chapter, version, start: { ...start }, end: { ...end }, color: 'yellow', quote: quote.slice(0, 4000), body: '',
        parts: { main: tokens.length ? partsOf(tokens, start, end) : [], alt: [] }, createdAt: Date.now() };
  const c = cited.length > 1500 ? `${cited.slice(0, 1500)}…` : cited;
  const reference = `“${c}” — ${name || 'Commentary'}${from ? ` on ${passage}` : `, introduction to ${passage}`}`;
  const body = (note.body ? `${note.body}\n\n${reference}` : reference).slice(0, 10000);
  return { note, isNew: !existing, body };
}
