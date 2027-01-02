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

export type Version = { id: string; short: string; name: string; lang?: string; year?: number | null; credit?: string; mine?: boolean; chapters?: Record<string, number>; names?: Record<string, string> | null };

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

// The books' names as particular Chinese Bibles have them: 和合本 in traditional characters (as ZH_BOOKS), and 思高's 73
// (the order of ALL_BOOKS), in both.
const ZH_BOOKS_HANT = '創世記 出埃及記 利未記 民數記 申命記 約書亞記 士師記 路得記 撒母耳記上 撒母耳記下 列王紀上 列王紀下 歷代志上 歷代志下 以斯拉記 尼希米記 以斯帖記 約伯記 詩篇 箴言 傳道書 雅歌 以賽亞書 耶利米書 耶利米哀歌 以西結書 但以理書 何西阿書 約珥書 阿摩司書 俄巴底亞書 約拿書 彌迦書 那鴻書 哈巴谷書 西番雅書 哈該書 撒迦利亞書 瑪拉基書 馬太福音 馬可福音 路加福音 約翰福音 使徒行傳 羅馬書 哥林多前書 哥林多後書 加拉太書 以弗所書 腓立比書 歌羅西書 帖撒羅尼迦前書 帖撒羅尼迦後書 提摩太前書 提摩太後書 提多書 腓利門書 希伯來書 雅各書 彼得前書 彼得後書 約翰一書 約翰二書 約翰三書 猶大書 啟示錄'.split(' ');
const CATHOLIC_ZH: Record<'zh-Hant' | 'zh-Hans', string[]> = {
  'zh-Hant': '創世紀 出谷紀 肋未紀 戶籍紀 申命紀 若蘇厄書 民長紀 盧德傳 撒慕爾紀上 撒慕爾紀下 列王紀上 列王紀下 編年紀上 編年紀下 厄斯德拉上 厄斯德拉下 多俾亞傳 友弟德傳 艾斯德爾傳 瑪加伯上 瑪加伯下 約伯傳 聖詠集 箴言 訓道篇 雅歌 智慧篇 德訓篇 依撒意亞 耶肋米亞 哀歌 巴路克 厄則克耳 達尼爾 歐瑟亞 岳厄爾 亞毛斯 亞北底亞 約納 米該亞 納鴻 哈巴谷 索福尼亞 哈蓋 匝加利亞 瑪拉基亞 瑪竇福音 馬爾谷福音 路加福音 若望福音 宗徒大事錄 羅馬書 格林多前書 格林多後書 迦拉達書 厄弗所書 斐理伯書 哥羅森書 得撒洛尼前書 得撒洛尼後書 弟茂德前書 弟茂德後書 弟鐸書 費肋孟書 希伯來書 雅各伯書 伯多祿前書 伯多祿後書 若望一書 若望二書 若望三書 猶達書 若望默示錄'.split(' '),
  'zh-Hans': '创世纪 出谷纪 肋未纪 户籍纪 申命纪 若苏厄书 民长纪 卢德传 撒慕尔纪上 撒慕尔纪下 列王纪上 列王纪下 编年纪上 编年纪下 厄斯德拉上 厄斯德拉下 多俾亚传 友弟德传 艾斯德尔传 玛加伯上 玛加伯下 约伯传 圣咏集 箴言 训道篇 雅歌 智慧篇 德训篇 依撒意亚 耶肋米亚 哀歌 巴路克 厄则克耳 达尼尔 欧瑟亚 岳厄尔 亚毛斯 亚北底亚 约纳 米该亚 纳鸿 哈巴谷 索福尼亚 哈盖 匝加利亚 玛拉基亚 玛窦福音 马尔谷福音 路加福音 若望福音 宗徒大事录 罗马书 格林多前书 格林多后书 迦拉达书 厄弗所书 斐理伯书 哥罗森书 得撒洛尼前书 得撒洛尼后书 弟茂德前书 弟茂德后书 弟铎书 费肋孟书 希伯来书 雅各伯书 伯多禄前书 伯多禄后书 若望一书 若望二书 若望三书 犹达书 若望默示录'.split(' '),
};
/**
 * A book's name as this version has it: its own (read from the ebook when it was added: `names`), 思高's in a Chinese
 * Catholic Bible, else the usual one in its language and characters. Use this wherever a version is being read; lists in
 * the interface's language (notes, plans, chat) use bookName.
 */
export function bookNameIn(v: Version | null | undefined, id: string): string {
  const own = v?.names?.[id];
  if (own) return own;
  if (!isChineseLang(v?.lang)) return bookName(id);
  const script = v!.lang === 'zh-Hant' ? 'zh-Hant' : 'zh-Hans';
  if (v!.mine && v!.chapters?.tobit) return CATHOLIC_ZH[script][ALL_BOOKS.findIndex((b) => b.id === id)] || bookName(id, true);
  const i = BOOKS.findIndex((b) => b.id === id);
  return (script === 'zh-Hant' && ZH_BOOKS_HANT[i]) || (isCatholicBook(id) ? CATHOLIC_ZH[script][ALL_BOOKS.findIndex((b) => b.id === id)] : bookName(id, true));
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
