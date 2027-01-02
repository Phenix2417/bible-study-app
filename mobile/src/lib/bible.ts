// Bible data and rules shared with the web app (public/app.js, server/books.js). Word counting in particular must match
// the web app exactly: a note's place is stored as verse + word index, and both apps highlight from that.

export type Book = { id: string; name: string; chapters: number };

const RAW: [string, string, number][] = [
  ['genesis', 'Genesis', 50], ['exodus', 'Exodus', 40], ['leviticus', 'Leviticus', 27], ['numbers', 'Numbers', 36],
  ['deuteronomy', 'Deuteronomy', 34], ['joshua', 'Joshua', 24], ['judges', 'Judges', 21], ['ruth', 'Ruth', 4],
  ['1samuel', '1 Samuel', 31], ['2samuel', '2 Samuel', 24], ['1kings', '1 Kings', 22], ['2kings', '2 Kings', 25],
  ['1chronicles', '1 Chronicles', 29], ['2chronicles', '2 Chronicles', 36], ['ezra', 'Ezra', 10], ['nehemiah', 'Nehemiah', 13],
  ['esther', 'Esther', 10], ['job', 'Job', 42], ['psalms', 'Psalms', 150], ['proverbs', 'Proverbs', 31],
  ['ecclesiastes', 'Ecclesiastes', 12], ['songofsolomon', 'Song of Solomon', 8], ['isaiah', 'Isaiah', 66], ['jeremiah', 'Jeremiah', 52],
  ['lamentations', 'Lamentations', 5], ['ezekiel', 'Ezekiel', 48], ['daniel', 'Daniel', 12], ['hosea', 'Hosea', 14],
  ['joel', 'Joel', 3], ['amos', 'Amos', 9], ['obadiah', 'Obadiah', 1], ['jonah', 'Jonah', 4], ['micah', 'Micah', 7],
  ['nahum', 'Nahum', 3], ['habakkuk', 'Habakkuk', 3], ['zephaniah', 'Zephaniah', 3], ['haggai', 'Haggai', 2],
  ['zechariah', 'Zechariah', 14], ['malachi', 'Malachi', 4],
  ['matthew', 'Matthew', 28], ['mark', 'Mark', 16], ['luke', 'Luke', 24], ['john', 'John', 21], ['acts', 'Acts', 28],
  ['romans', 'Romans', 16], ['1corinthians', '1 Corinthians', 16], ['2corinthians', '2 Corinthians', 13],
  ['galatians', 'Galatians', 6], ['ephesians', 'Ephesians', 6], ['philippians', 'Philippians', 4], ['colossians', 'Colossians', 4],
  ['1thessalonians', '1 Thessalonians', 5], ['2thessalonians', '2 Thessalonians', 3], ['1timothy', '1 Timothy', 6],
  ['2timothy', '2 Timothy', 4], ['titus', 'Titus', 3], ['philemon', 'Philemon', 1], ['hebrews', 'Hebrews', 13],
  ['james', 'James', 5], ['1peter', '1 Peter', 5], ['2peter', '2 Peter', 3], ['1john', '1 John', 5], ['2john', '2 John', 1],
  ['3john', '3 John', 1], ['jude', 'Jude', 1], ['revelation', 'Revelation', 22],
];
export const BOOKS: Book[] = RAW.map(([id, name, chapters]) => ({ id, name, chapters }));
export const OT_COUNT = 39;

// The seven books only Catholic Bibles have, each with the book it follows there (and its Chinese name, 思高's). They're
// not in BOOKS — whose order much else goes by (plans, references, commentaries) — but in a Bible that holds them.
const CATHOLIC: [id: string, name: string, chapters: number, after: string, zh: string][] = [
  ['tobit', 'Tobit', 14, 'nehemiah', '多俾亚传'], ['judith', 'Judith', 16, 'tobit', '友弟德传'],
  ['1maccabees', '1 Maccabees', 16, 'esther', '玛加伯上'], ['2maccabees', '2 Maccabees', 15, '1maccabees', '玛加伯下'],
  ['wisdom', 'Wisdom', 19, 'songofsolomon', '智慧篇'], ['sirach', 'Sirach', 51, 'wisdom', '德训篇'],
  ['baruch', 'Baruch', 6, 'lamentations', '巴路克'],
];
export const CATHOLIC_BOOKS: Book[] = CATHOLIC.map(([id, name, chapters]) => ({ id, name, chapters }));
export const isCatholicBook = (id: string) => CATHOLIC.some((b) => b[0] === id);
/** All 73, in a Catholic Bible's order. */
export const ALL_BOOKS: Book[] = (() => {
  const out = [...BOOKS];
  CATHOLIC.forEach(([, , , after], i) => out.splice(out.findIndex((b) => b.id === after) + 1, 0, CATHOLIC_BOOKS[i]));
  return out;
})();
const canons = new WeakMap<object, Book[]>();
/**
 * The books of a version, in order, with how many chapters each has in it: the usual 66, or for one of the person's own
 * Bibles what it holds (`chapters`, from the server) — a Catholic one has the seven more, 14 chapters in Daniel, 4 in
 * Joel. (One of the 66 it's missing keeps its place: the reader says so there.)
 */
export function canonOf(v?: Version | null): Book[] {
  const n = v?.chapters;
  if (!n || !Object.keys(n).length) return BOOKS;
  let list = canons.get(n);
  if (!list) {
    list = ALL_BOOKS.filter((b) => n[b.id] || !isCatholicBook(b.id)).map((b) => (n[b.id] && n[b.id] !== b.chapters ? { ...b, chapters: n[b.id] } : b));
    canons.set(n, list);
  }
  return list;
}

export const ZH_BOOKS = '创世记 出埃及记 利未记 民数记 申命记 约书亚记 士师记 路得记 撒母耳记上 撒母耳记下 列王纪上 列王纪下 历代志上 历代志下 以斯拉记 尼希米记 以斯帖记 约伯记 诗篇 箴言 传道书 雅歌 以赛亚书 耶利米书 耶利米哀歌 以西结书 但以理书 何西阿书 约珥书 阿摩司书 俄巴底亚书 约拿书 弥迦书 那鸿书 哈巴谷书 西番雅书 哈该书 撒迦利亚书 玛拉基书 马太福音 马可福音 路加福音 约翰福音 使徒行传 罗马书 哥林多前书 哥林多后书 加拉太书 以弗所书 腓立比书 歌罗西书 帖撒罗尼迦前书 帖撒罗尼迦后书 提摩太前书 提摩太后书 提多书 腓利门书 希伯来书 雅各书 彼得前书 彼得后书 约翰一书 约翰二书 约翰三书 犹大书 启示录'.split(' ');

export type Version = { id: string; short: string; name: string; lang?: string; year?: number | null; credit?: string; mine?: boolean; chapters?: Record<string, number> };

// Used until the server's list arrives (the same built-in list as server/versions.js).
export const FALLBACK_VERSIONS: Version[] = [
  { id: 'web', short: 'WEB', name: 'World English Bible', year: 2000, lang: 'en', credit: 'World English Bible (public domain)' },
  { id: 'BSB', short: 'BSB', name: 'Berean Standard Bible', year: 2016, lang: 'en' },
  { id: 'eng_kjv', short: 'KJV', name: 'King James Version', year: 1611, lang: 'en' },
  { id: 'eng_net', short: 'NET', name: 'NET Bible', year: 2005, lang: 'en' },
  { id: 'eng_asv', short: 'ASV', name: 'American Standard Version', year: 1901, lang: 'en' },
  { id: 'cmn_cu1', short: '和合本', name: '新标点和合本（简体）', year: 1988, lang: 'zh-Hans' },
  { id: 'cmn_cuv', short: '和合本(繁)', name: '新標點和合本（繁體）', year: 1988, lang: 'zh-Hant' },
  { id: 'cmn_cbs', short: '当代译本', name: '圣经当代译本（简体）', year: 2011, lang: 'zh-Hans' },
];

export const isChineseLang = (lang?: string) => /^zh/.test(lang || '');

export function bookName(id: string, chinese = false) {
  const i = BOOKS.findIndex((b) => b.id === id);
  if (i < 0) {
    const x = CATHOLIC.find((b) => b[0] === id);
    return x ? (chinese ? x[4] : x[1]) : id;
  }
  return chinese && ZH_BOOKS[i] ? ZH_BOOKS[i] : BOOKS[i].name;
}

/** A chapter's verses as the server sends them: [[text, para?], ...], verse 1 first. */
export type Verse = [string, 1?] | [string];

export type Token = { t: string; gap: string };
const CJK_TOKEN = /\s+|[　-〿㐀-鿿豈-﫿＀-￯]|[^\s　-〿㐀-鿿豈-﫿＀-￯]+/g;

/** The words of a verse as the reader counts them: by spaces, or one Chinese character at a time (as the web app). */
export function verseTokens(text: string, chinese: boolean): Token[] {
  if (!chinese) {
    const words = text.split(/\s+/).filter(Boolean);
    return words.map((t, i) => ({ t, gap: i < words.length - 1 ? ' ' : '' }));
  }
  const out: Token[] = [];
  for (const [tok] of String(text).matchAll(CJK_TOKEN)) {
    if (/^\s/.test(tok)) {
      if (out.length) out[out.length - 1].gap = ' ';
    } else out.push({ t: tok, gap: '' });
  }
  return out;
}

export type Place = { verse: number; word: number };
export const cmpPlace = (a: Place, b: Place) => a.verse - b.verse || a.word - b.word;
export const inRange = (p: Place, start: Place, end: Place) => cmpPlace(p, start) >= 0 && cmpPlace(p, end) <= 0;

export const COLORS = ['yellow', 'green', 'blue', 'pink', 'purple'] as const;
export type Color = (typeof COLORS)[number];

// The web app's highlight colours (public/styles.css --hl-*), light and dark.
export const HIGHLIGHT: Record<'light' | 'dark', Record<Color, string>> = {
  light: { yellow: '#f6e08e', green: '#b9e4c6', blue: '#bdd6f5', pink: '#f3c3d9', purple: '#dacbf5' },
  dark: { yellow: '#857027', green: '#2f6b45', blue: '#33547d', pink: '#6e3150', purple: '#5a4287' },
};

// Friends' notes: an underline in their colour, and a round badge with the friend's initial (styles.css .w[data-f], .mark.f-*).
export const UNDERLINE: Record<Color, string> = { yellow: '#d9b44a', green: '#5fbf80', blue: '#6c9de0', pink: '#e27aa9', purple: '#a78be6' };
export const BADGE: Record<Color, string> = { yellow: '#a8862a', green: '#37844f', blue: '#3f6aa6', pink: '#a3466f', purple: '#7356b0' };

// When a translation was first published, for the person's own Bibles (by their short name).
const VERSION_YEARS: Record<string, number> = { ESV: 2001, NIV: 1978, NASB: 1971, NKJV: 1982, CSB: 2017, NLT: 1996, NRSV: 1989, RSV: 1952, KJV: 1611, AMP: 1965, MSG: 2002,
  和合本: 1919, 新译本: 1992, 当代译本: 1979, 思高本: 1968 };
export const versionYear = (v?: Version) => v?.year || (v?.mine ? VERSION_YEARS[v.short] : null) || null;

export type Note = {
  id: string;
  book: string;
  chapter: number;
  version: string;
  start: Place;
  end: Place;
  color: Color;
  quote: string;
  body: string;
  createdAt?: number;
  updatedAt?: number;
  parts?: { main: [number, string][]; alt?: [number, string][] };
  alt?: { version: string; quote: string; label?: string; start?: Place; end?: Place };
  versionLabel?: string;
  author?: { id: number; username: string; displayName: string };
};

export function noteRef(n: Pick<Note, 'book' | 'chapter' | 'start' | 'end'>, chinese = false) {
  const b = bookName(n.book, chinese);
  return n.start.verse === n.end.verse
    ? `${b} ${n.chapter}:${n.start.verse}`
    : `${b} ${n.chapter}:${n.start.verse}–${n.end.verse}`;
}

/** A random 32-hex-digit id, as the web app's newId(). */
export function newId() {
  let s = '';
  for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}
