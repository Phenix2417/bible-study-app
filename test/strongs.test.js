import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createServer } from '../server/app.js';

test("Strong's numbers: the Greek or Hebrew word, its transliteration and meaning", async () => {
  const server = createServer(openDb(':memory:'), {});
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const res = await fetch(`${base}/api/strongs?ids=G3588,g3704,H0430,G99999,nonsense,G3588`);
    assert.equal(res.status, 200);
    const { entries, license } = await res.json();
    assert.deepEqual(Object.keys(entries).sort(), ['G3588', 'G3704', 'H430']);
    assert.equal(entries.G3704.lemma, 'ὅπως');
    assert.equal(entries.G3704.translit, 'hópōs');
    assert.equal(entries.H430.lemma, 'אֱלֹהִים');
    assert.match(entries.G3588.def, /the/);
    assert.equal(license, 'CC BY-SA');
  } finally { server.close(); }
});

test("Strong's: the Greek or Hebrew words the KJV renders with an English word", async () => {
  const server = createServer(openDb(':memory:'), {});
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const find = async (q) => (await (await fetch(`${base}/api/strongs/search?${q}`)).json()).words;
  try {
    assert.equal((await find('word=corners&in=G'))[0].lemma, 'γωνία'); // (corners → corner)
    assert.ok((await find('word=street&in=G')).some((w) => w.id === 'G4113'));
    assert.ok((await find('word=lamb&in=G')).every((w) => w.id.startsWith('G')));
    assert.ok((await find('word=shepherd&in=H')).some((w) => w.id === 'H7462'));
    assert.deepEqual(await find('word=the&in=G'), []); // (too common to say)
    assert.deepEqual(await find('word=xyzzy'), []);
  } finally { server.close(); }
});

test("Strong's recordings: found from Wiktionary, the right language chosen, remembered", async () => {
  const { createStrongsAudio } = await import('../server/strongsaudio.js');
  const fsm = await import('node:fs'), os = await import('node:os'), pathm = await import('node:path');
  const dir = fsm.mkdtempSync(pathm.join(os.tmpdir(), 'strongs-audio-'));
  const asked = [];
  const pages = { 'λόγος': ['Grc-logos.ogg', 'En-us-logos.ogg', 'Some picture.jpg'], 'שלום': ['LL-Q9288 (heb)-Someone-שלום.wav'], 'θεός': ['En-us-theos.ogg'] };
  const fetchImpl = async (url) => {
    const p = Object.fromEntries(new URL(url).searchParams);
    asked.push(p.action === 'parse' ? p.page : p.titles);
    if (p.action === 'parse') return new Response(JSON.stringify(pages[p.page] ? { parse: { images: pages[p.page] } } : { error: { code: 'missingtitle' } }));
    return new Response(JSON.stringify({ query: { pages: [{ imageinfo: [{ url: `https://upload.wikimedia.org/x/${encodeURIComponent(p.titles)}`, descriptionurl: `https://commons.wikimedia.org/wiki/${p.titles}` }] }] } }));
  };
  try {
    const audioFor = createStrongsAudio({ cacheDir: dir, fetchImpl });
    const g = await audioFor('G3056', 'λόγος');
    assert.match(g.url, /Grc-logos\.ogg/); // (the Ancient Greek one, not the English)
    assert.equal(g.modern, false);
    const h = await audioFor('H7965', 'שָׁלוֹם'); // (looked up without its vowel points)
    assert.match(h.url, /heb/);
    assert.ok(asked.includes('שלום'));
    assert.equal((await audioFor('G2316', 'θεός')).url, null); // (only an English recording: none)
    const n = asked.length;
    assert.match((await createStrongsAudio({ cacheDir: dir, fetchImpl })('G3056', 'λόγος')).url, /Grc-logos/); // (remembered on disk)
    assert.equal(asked.length, n);
  } finally { fsm.rmSync(dir, { recursive: true, force: true }); }
});
