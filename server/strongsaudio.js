// Recordings of Greek and Hebrew words (Strong's numbers), where Wikimedia has one: found from the word's Wiktionary
// page (its audio files), the right language's chosen — Ancient Greek, else Modern Greek; Hebrew — and its address on
// Wikimedia Commons given, for the phone to play from there. Each word is looked up once and remembered (not having one
// for a month, then looked up again); a lookup that fails (Wiktionary busy) isn't remembered.
import fs from 'node:fs';
import path from 'node:path';

const API = 'https://en.wiktionary.org/w/api.php';
const AUDIO = /\.(ogg|oga|opus|wav|mp3|flac)$/i;
const MONTH = 30 * 24 * 3600 * 1000;

export function createStrongsAudio({ cacheDir, fetchImpl = fetch, now = Date.now } = {}) {
  const mem = new Map();
  const cacheFile = (id) => path.join(cacheDir, `${id}.json`);
  const ask = async (params) => {
    const url = new URL(API);
    for (const [k, v] of Object.entries({ ...params, format: 'json', formatversion: '2' })) url.searchParams.set(k, v);
    const res = await fetchImpl(url, { headers: { 'User-Agent': 'BibleStudyApp/1.0 (Bible study app: pronunciations of Strong’s Greek and Hebrew words)' } });
    if (!res.ok) throw new Error(`Wiktionary answered ${res.status}`);
    return res.json();
  };
  // How well a file suits the word: by the language its name says (Commons' usual names: "Grc-…", "El-…", "He-…",
  // or Lingua Libre's "LL-Q… (ell)-…"). English or other languages' recordings don't count.
  const suits = (file, hebrew) => {
    const n = file.toLowerCase();
    if (hebrew) return /^(file:)?he[-_ ]|\(heb\)|hebrew/.test(n) ? 2 : /^(file:)?[a-z]{2,3}[-_ ]|\([a-z]{3}\)/.test(n) ? 0 : 1;
    if (/^(file:)?grc[-_ ]|\(grc\)|ancient/.test(n)) return 3;
    if (/^(file:)?el[-_ ]|\(ell\)|greek/.test(n)) return 2;
    return /^(file:)?[a-z]{2,3}[-_ ]|\([a-z]{3}\)/.test(n) ? 0 : 1;
  };
  return async function audioFor(id, lemma) {
    if (mem.has(id)) return mem.get(id);
    try {
      const kept = JSON.parse(await fs.promises.readFile(cacheFile(id), 'utf8'));
      if (kept.url || now() - kept.at < MONTH) { mem.set(id, kept); return kept; }
    } catch { /* not looked up yet */ }
    const hebrew = id[0] === 'H';
    // (Wiktionary's Hebrew pages are titled without vowel points; Greek ones with their accents, in composed form.)
    const title = hebrew ? lemma.replace(/[֑-ׇ]/g, '') : lemma.normalize('NFC');
    const page = await ask({ action: 'parse', prop: 'images', page: title, redirects: '1' });
    const files = (page.parse?.images || []).filter((f) => AUDIO.test(f));
    const best = files.map((f) => [f, suits(f, hebrew)]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1])[0];
    let out = { url: null, at: now() };
    if (best) {
      const info = await ask({ action: 'query', prop: 'imageinfo', iiprop: 'url', titles: `File:${best[0].replace(/^File:/i, '')}` });
      const ii = info.query?.pages?.[0]?.imageinfo?.[0];
      if (ii?.url) out = { url: ii.url, page: ii.descriptionurl || null, file: best[0], modern: !hebrew && best[1] === 2, at: now() };
    }
    mem.set(id, out);
    await fs.promises.mkdir(cacheDir, { recursive: true }).catch(() => {});
    await fs.promises.writeFile(cacheFile(id), JSON.stringify(out)).catch(() => {});
    return out;
  };
}
