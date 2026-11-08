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
