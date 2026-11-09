// The word tools' data (the web app's dictionary bubble, public/app.js): the built-in dictionaries the server serves as
// static files (/dict, /wikt, /wordnet split by first letter; /origins.json; /theology.json) and its API (definitions,
// phonetics, Bible dictionaries, Easton/ISBE, Wikipedia, Strong's, translation). Everything is asked once per session
// and remembered; a failed request is forgotten so it's tried again next time (e.g. back online).
import type { Api } from '../../lib/api';
import { getLang } from '../../lib/i18n';

export type WordCtx = { server: string; api: Api };

const memo = new Map<string, Promise<any>>();
function once<T>(key: string, make: () => Promise<T>): Promise<T> {
  let p = memo.get(key) as Promise<T> | undefined;
  if (!p) {
    p = make();
    memo.set(key, p);
    p.catch(() => memo.delete(key));
  }
  return p;
}
const fetchJson = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : {}));

/** The form a word is looked up by: lower case letters and hyphens, without a possessive 's. */
export const dictKey = (w: string) =>
  String(w || '')
    .toLowerCase()
    .replace(/[’']s$/, '')
    .replace(/[^a-z-]/g, '')
    .replace(/^-+|-+$/g, '');

/** A word's letters as written (for names, origins): "Abraham’s," -> "Abraham". */
export const tokenText = (t: string) => String(t || '').replace(/[’']s$/, '').replace(/^[^A-Za-z]+|[^A-Za-z'-]+$/g, '');

const CJK_RE = /[　-〿㐀-鿿豈-﫿＀-￯]/;
export const isCjk = (s: string) => CJK_RE.test(s);
/** Words joined as text: no space next to Chinese. */
export function joinTokens(all: string[]) {
  const cjk = (t: string) => CJK_RE.test(t[0] || '') || CJK_RE.test(t.slice(-1));
  return all.reduce((text, t, i) => text + (i && !(cjk(all[i - 1]) || cjk(t)) ? ' ' : '') + t, '');
}

/* ----- Built-in dictionaries by first letter ----- */
function letterFile(ctx: WordCtx, dir: 'dict' | 'wikt' | 'wordnet', letter: string): Promise<Record<string, any>> {
  return once(`${ctx.server}|${dir}/${letter}`, () => fetchJson(`${ctx.server}/${dir}/${letter}.json`));
}

/** ECDICT: p phonetic, t Chinese, d English, b base form ("began" -> "begin"). */
export type DictEntry = { word: string; p?: string; t?: string; d?: string; b?: string; base?: DictEntry | null };

export async function lookUp(ctx: WordCtx, word: string): Promise<DictEntry | null> {
  const w = dictKey(word);
  if (!w || !/^[a-z]/.test(w)) return null;
  const e = (await letterFile(ctx, 'dict', w[0]))[w];
  if (!e) return { word: w };
  const base = e.b ? { word: e.b, ...((await letterFile(ctx, 'dict', e.b[0]))[e.b] || {}) } : null;
  return { word: w, ...e, base };
}

/** Wiktionary's Chinese translations: [pos, sense, zh][] for words ECDICT lacks. */
export const wiktFor = async (ctx: WordCtx, w: string): Promise<[string, string, string][] | null> =>
  (await letterFile(ctx, 'wikt', w[0]).catch(() => ({} as Record<string, any>)))[w] || null;
const wordnetFor = async (ctx: WordCtx, w: string): Promise<[string, string, string?][] | null> =>
  (await letterFile(ctx, 'wordnet', w[0]).catch(() => ({} as Record<string, any>)))[w] || null;

// Specialist meanings that only clutter a Bible reader's dictionary.
const OFF_TOPIC = /^(computing|programming|chess|card games?|poker|sports?|baseball|cricket|golf|tennis|football|soccer|mathematics|physics|chemistry|electronics|slang|internet|video games?)\b|playing card|playing piece|\bchess\b/i;
/** Wiktionary rows grouped by part of speech, up to 4 Chinese words each (each once). */
export function chineseGroups(rows: [string, string, string][]) {
  const byPos: { pos: string; items: [string, string][] }[] = [];
  for (const [pos, sense, zh] of rows) {
    if (OFF_TOPIC.test(sense)) continue;
    let g = byPos.find((x) => x.pos === pos);
    if (!g) byPos.push((g = { pos, items: [] }));
    if (g.items.length < 4 && !g.items.some(([z]) => z === zh)) g.items.push([zh, sense]);
  }
  return byPos;
}

export type EnglishDefs = { src: 'fd' | 'wn'; groups: { p: string; defs: { d: string; ex?: string }[] }[]; via?: string };

/** English definitions for words ECDICT has none for: the Free Dictionary (online), then WordNet (built in). */
export function englishFor(ctx: WordCtx, w: string, zhHint = ''): Promise<EnglishDefs | null> {
  // "be的过去式": an inflected word with no definitions of its own uses its base word's.
  const base = /^([a-z][a-z-]*)的/.exec(zhHint || '')?.[1];
  if (base && base !== w) {
    return englishFor(ctx, w).then(async (own) => own || (await englishFor(ctx, base).then((r) => (r ? { ...r, via: base } : null))));
  }
  const key = `${ctx.server}|define/${w}`;
  const p = once(key, () =>
    ctx
      .api<{ en?: EnglishDefs['groups'] }>('GET', `/api/define/${encodeURIComponent(w)}`)
      .then((r) => (r.en?.length ? ({ src: 'fd', groups: r.en } as EnglishDefs) : null))
      .catch(() => null)
      .then(async (online) => {
        if (online) return online;
        const wn = await wordnetFor(ctx, w);
        if (!wn) return null;
        const groups: EnglishDefs['groups'] = [];
        for (const [pos, d, ex] of wn) {
          let g = groups.find((x) => x.p === pos);
          if (!g) groups.push((g = { p: pos, defs: [] }));
          if (g.defs.length < 3) g.defs.push(ex ? { d, ex } : { d });
        }
        return { src: 'wn', groups } as EnglishDefs;
      }),
  );
  p.then((r) => {
    if (!r) memo.delete(key); // try again next time
  });
  return p.then(tidyEnglish);
}
// Leave out slang and informal meanings, and interjections when the word has others.
function tidyEnglish(r: EnglishDefs | null): EnglishDefs | null {
  if (!r) return null;
  const casual = /^\((?:[^)]*\b)?(slang|informal|vulgar|stereotypically|colloquial|internet|derogatory|offensive)\b/i;
  let groups = r.groups.map((g) => ({ ...g, defs: g.defs.filter((x) => !casual.test(x.d)) })).filter((g) => g.defs.length);
  if (groups.length > 1) groups = groups.filter((g) => g.p !== 'int.');
  return groups.length ? { ...r, groups } : null;
}

/* ----- Pronunciation ----- */
export type Phonetics = { uk?: string; us?: string; src?: { uk?: string; us?: string }; audio?: { uk?: string; us?: string } };
export const phoneticsFor = (ctx: WordCtx, word: string) =>
  once<Phonetics>(`${ctx.server}|ph/${word}`, () => ctx.api('GET', `/api/phonetics/${encodeURIComponent(word)}`));
/** Where the recording comes from (the server finds and keeps it; nothing is downloaded here). '' when there's none. */
export const pronounceSource = (ctx: WordCtx, accent: 'uk' | 'us', word: string) =>
  once<string>(`${ctx.server}|ps/${accent}/${word}`, () =>
    ctx.api<{ src: string }>('GET', `/api/pronounce-source/${accent}/${encodeURIComponent(word)}`).then((r) => r.src || ''),
  );
/** The recording's address (no sign-in needed, so a player can stream it). */
export const pronounceUrl = (ctx: WordCtx, accent: 'uk' | 'us', word: string) => `${ctx.server}/api/pronounce/${accent}/${encodeURIComponent(word)}`;

// Badges: where a phonetic and a recording came from.
export const PH_SOURCES: Record<string, [string, string]> = {
  freedict: ['F', 'Free Dictionary API (Wiktionary)'], mw: ['M', 'Merriam-Webster'], youdao: ['Y', 'Youdao'], wiktionary: ['W', 'Wiktionary'],
  'ipa-dict': ['i', 'ipa-dict'], ecdict: ['E', 'ECDICT (offline dictionary)'],
};
export const AU_SOURCES: Record<string, [string, string]> = { youdao: ['Y', 'Youdao'], freedict: ['F', 'Free Dictionary API'] };

/* ----- Bible dictionaries ----- */
export type TopicsInfo = { topics: string[]; easton: boolean; isbe: boolean };
export const hasBibleEntry = (i: TopicsInfo) => i.topics.length > 0 || i.easton || i.isbe;
export function bibleTopicsFor(ctx: WordCtx, word: string): Promise<TopicsInfo> {
  const w = String(word || '').toLowerCase();
  if (!w) return Promise.resolve({ topics: [], easton: false, isbe: false });
  return once(`${ctx.server}|bt/${w}`, () =>
    ctx.api<any>('GET', `/api/bible-dictionary/${encodeURIComponent(w)}`).then((r) => ({ topics: r.topics || [], easton: !!r.easton, isbe: !!r.isbe })),
  ).catch(() => ({ topics: [], easton: false, isbe: false }));
}
export type TopicEntry = { source: string; entries: { term: string; english: string; text: string }[] };
export const bibleTextFor = (ctx: WordCtx, word: string, lang: 'zh' | 'en') =>
  once<TopicEntry>(`${ctx.server}|bd/${lang}/${word}`, () => ctx.api('GET', `/api/bible-dictionary/${encodeURIComponent(word)}/${lang}`));
export type EncyclopediaEntry = { source: string; entries: { term: string; text: string }[] };
export const encyclopediaFor = (ctx: WordCtx, source: 'easton' | 'isbe', word: string) =>
  once<EncyclopediaEntry>(`${ctx.server}|enc/${source}/${word}`, () => ctx.api('GET', `/api/encyclopedia/${source}/${encodeURIComponent(word)}`));
export type WikiArticle = { title: string; text: string; url: string };
export type WikiEntry = { source: string; license: string; en: WikiArticle | null; zh: WikiArticle | null };
export const wikiFor = (ctx: WordCtx, word: string) =>
  once<WikiEntry>(`${ctx.server}|wiki/${String(word).toLowerCase()}`, () => ctx.api('GET', `/api/wiki/${encodeURIComponent(String(word).toLowerCase())}`));

/* ----- Theology and doctrine (public/theology.json) ----- */
type Bi = { en: string; zh?: string };
export type TheologyEntry = {
  id: string; terms: string[]; title: Bi; definition: Bi;
  names: { lang: string; text: string; tr?: string; note?: Bi }[];
  related?: Bi[]; origin?: Bi; verses?: string[];
  doctrine?: { summary: Bi; history?: Bi; views?: Bi[] };
};
export function theologyTerms(ctx: WordCtx): Promise<Map<string, TheologyEntry>> {
  return once(`${ctx.server}|theology`, () =>
    fetch(`${ctx.server}/theology.json`)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((d: { entries: TheologyEntry[] }) => {
        const by = new Map<string, TheologyEntry>();
        for (const e of d.entries) for (const t of e.terms) by.set(t, e);
        return by;
      }),
  );
}
export const theologyIn = (by: Map<string, TheologyEntry>, w: string) =>
  by.get(w) || by.get(w.replace(/ies$/, 'y')) || by.get(w.replace(/es$/, '')) || by.get(w.replace(/s$/, '')) || null;
export const theologyFor = (ctx: WordCtx, word: string) => theologyTerms(ctx).then((by) => theologyIn(by, String(word || '').toLowerCase()));
/** A two-language text in the interface language. */
export const inLang = (x?: Bi | null) => (x ? (getLang() === 'zh' ? x.zh : x.en) || x.en || '' : '');
export const LANG_NAMES: Record<string, [string, string]> = {
  he: ['Hebrew', '希伯来文'], arc: ['Aramaic', '亚兰文'], grc: ['Greek', '希腊文'], la: ['Latin', '拉丁文'], zh: ['Chinese', '中文'], en: ['English', '英文'],
};

/* ----- Word origins (public/origins.json) ----- */
const ORIGIN_LANGS: Record<string, [string, string]> = {
  he: ['Hebrew', '希伯来语'], hbo: ['Biblical Hebrew', '希伯来语'], 'he-old': ['Hebrew', '希伯来语'], arc: ['Aramaic', '亚兰语'], 'arc-imp': ['Aramaic', '亚兰语'],
  'arc-bib': ['Aramaic', '亚兰语'], syc: ['Syriac', '叙利亚语'], grc: ['Ancient Greek', '古希腊语'], 'grc-koi': ['Koine Greek', '通用希腊语'], el: ['Greek', '希腊语'],
  akk: ['Akkadian', '阿卡德语'], egy: ['Egyptian', '古埃及语'], peo: ['Old Persian', '古波斯语'], fa: ['Persian', '波斯语'], phn: ['Phoenician', '腓尼基语'],
  uga: ['Ugaritic', '乌加里特语'], sux: ['Sumerian', '苏美尔语'],
};
export type Origin = { lang: string; word?: string; tr?: string; en: string; zh: string };
export async function originFor(ctx: WordCtx, token: string, key: string): Promise<Origin | null> {
  const all = await once<Record<string, any>>(`${ctx.server}|origins`, () => fetchJson(`${ctx.server}/origins.json`)).catch(() => ({} as Record<string, any>));
  const o = all[token] || all[key] || all[token.toLowerCase()];
  const names = o && ORIGIN_LANGS[o.lang];
  return names ? { ...o, en: names[0], zh: names[1] } : null;
}

/* ----- Strong's: the Greek and Hebrew behind a word ----- */
export type StrongsWord = { id: string; lemma: string; translit: string; def?: string; kjv?: string; say?: string };
const strongsWords = new Map<string, StrongsWord | null>();
/** The Greek (G) or Hebrew (H) words the KJV renders with a word; the testament being read first (OT: Hebrew). */
export async function originalWordsFor(ctx: WordCtx, word: string, oldTestament: boolean | null) {
  const both = await once(`${ctx.server}|orig/${word}`, () =>
    Promise.all(
      (['G', 'H'] as const).map((which) =>
        ctx.api<{ words: StrongsWord[] }>('GET', `/api/strongs/search?word=${encodeURIComponent(word)}&in=${which}`).then(({ words }) => {
          for (const x of words) strongsWords.set(x.id, x);
          return { which, words };
        }),
      ),
    ),
  );
  const order = oldTestament ? ['H', 'G'] : ['G', 'H'];
  return order.map((w) => both.find((x) => x.which === w)!).filter((x) => x.words.length);
}
/** Strong's entries by number (G3704, H430), up to 100 at a time; null for numbers not in the dictionaries. */
export async function strongsEntries(ctx: WordCtx, ids: string[]) {
  const todo = [...new Set(ids)].filter((id) => !strongsWords.has(id));
  for (let i = 0; i < todo.length; i += 100) {
    const part = todo.slice(i, i + 100);
    const { entries } = await ctx.api<{ entries: Record<string, Omit<StrongsWord, 'id'>> }>('GET', `/api/strongs?ids=${part.join(',')}`);
    for (const id of part) strongsWords.set(id, entries[id] ? { id, ...entries[id] } : null);
  }
  return new Map(ids.map((id) => [id, strongsWords.get(id) || null]));
}
/** Strong's numbers in text: G3704, H430 (not inside other words or numbers). */
export const STRONGS_RE = /(?<![A-Za-z0-9])([GH])0*(\d{1,4})(?![0-9])/g;

// A recording of a Strong's word (Wikimedia Commons, found by the server): asked two at a time, remembered.
const recordings = new Map<string, Promise<{ url: string; modern?: boolean } | null>>();
let running = 0;
const waiters: (() => void)[] = [];
export function recordingFor(ctx: WordCtx, id: string) {
  const key = `${ctx.server}|${id}`;
  if (!recordings.has(key)) {
    const job = async () => {
      if (running >= 2) await new Promise<void>((r) => waiters.push(r));
      running++;
      try {
        const r = await ctx.api<{ url: string | null; modern?: boolean }>('GET', `/api/strongs/${id}/audio`);
        return r?.url ? { url: r.url, modern: r.modern } : null;
      } catch {
        recordings.delete(key); // not known now: asked again another time
        return null;
      } finally {
        running--;
        waiters.shift()?.();
      }
    };
    recordings.set(key, job());
  }
  return recordings.get(key)!;
}

/* ----- Translation (Youdao, via the server) ----- */
export const translate = (ctx: WordCtx, text: string) =>
  once<string>(`${ctx.server}|tr/${text}`, () => ctx.api<{ text: string }>('POST', '/api/translate', { text }).then((r) => r.text));

const TRANSLATE_MAX = 4000;
/** Long text in pieces (the service takes up to 600 characters), two at a time, up to ~4,000 characters. */
export async function translateLong(ctx: WordCtx, text: string) {
  let src = String(text).trim();
  const cut = src.length > TRANSLATE_MAX;
  if (cut) src = src.slice(0, TRANSLATE_MAX).replace(/\s+\S*$/, '');
  const pieces: string[][] = [];
  for (const para of src.split('\n')) {
    const parts: string[] = [];
    let cur = '';
    for (const sentence of para.match(/[^.!?。！？]+[.!?。！？]*[”"’)]*\s*/g) || [para]) {
      if (cur && (cur + sentence).length > 550) {
        parts.push(cur);
        cur = '';
      }
      cur += sentence.length > 550 ? sentence.slice(0, 550) : sentence;
    }
    if (cur.trim()) parts.push(cur);
    pieces.push(parts.length ? parts : ['']);
  }
  const flat = pieces.flat().filter((x) => x.trim());
  const out = new Map<string, string>();
  let next = 0, failed = 0;
  let lastErr: any = null;
  await Promise.all(
    Array.from({ length: 2 }, async () => {
      while (next < flat.length) {
        const piece = flat[next++];
        let done: string | null = null;
        for (let attempt = 0; attempt < 2 && done == null; attempt++) {
          try {
            done = await translate(ctx, piece.trim());
          } catch (err: any) {
            lastErr = err;
            if (err?.status === 0 || err?.status === 404) break;
          }
        }
        if (done == null) failed++;
        out.set(piece, done ?? piece.trim()); // a piece that can't be translated stays as it is
      }
    }),
  );
  if (failed === flat.length && lastErr) throw lastErr;
  const joiner = getLang() === 'zh' ? '' : ' ';
  return pieces.map((parts) => parts.filter((x) => x.trim()).map((x) => out.get(x)).join(joiner)).join('\n') + (cut ? '…' : '');
}

/** Words → which Bible dictionaries have them (['bd', 'easton', 'isbe']), for the reader's marks. Remembered. */
const markCache = new Map<string, string[]>();
export async function bibleMarks(ctx: WordCtx, words: string[]) {
  const todo = [...new Set(words)].filter((w) => w && !markCache.has(`${ctx.server}|${w}`));
  for (let i = 0; i < todo.length; i += 2000) {
    const part = todo.slice(i, i + 2000);
    const r = await ctx.api<{ marks: Record<string, string[]> }>('POST', '/api/bible-dictionary/marks', { words: part });
    for (const w of part) markCache.set(`${ctx.server}|${w}`, r.marks?.[w] || []);
  }
  return (w: string) => markCache.get(`${ctx.server}|${w}`) || [];
}
