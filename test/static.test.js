import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { createServer } from '../server/app.js';
import { openDb } from '../server/db.js';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
let server, base;
before(async () => {
  server = createServer(openDb(':memory:'), { publicDir });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

// (fetch decompresses on its own, so these go through node:http to see the bytes as sent.)
import http from 'node:http';
const get = (p, headers = {}) => new Promise((resolve, reject) => {
  http.get(base + p, { headers }, (res) => { const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ res, body: Buffer.concat(chunks) })); }).on('error', reject);
});

test('app files are sent compressed when the browser takes it, and come back whole', async () => {
  const plain = fs.readFileSync(path.join(publicDir, 'app.js'));
  const br = await get('/app.js', { 'accept-encoding': 'br, gzip' });
  assert.equal(br.res.headers['content-encoding'], 'br');
  assert.ok(br.body.length < plain.length / 2);
  assert.deepEqual(zlib.brotliDecompressSync(br.body), plain);
  const gz = await get('/app.js', { 'accept-encoding': 'gzip' });
  assert.equal(gz.res.headers['content-encoding'], 'gzip');
  assert.deepEqual(zlib.gunzipSync(gz.body), plain);
  const none = await get('/app.js');
  assert.equal(none.res.headers['content-encoding'], undefined);
  assert.deepEqual(none.body, plain);
});

test('a browser that has the file already gets "not modified"', async () => {
  const first = await get('/styles.css');
  const etag = first.res.headers.etag;
  assert.ok(etag);
  const again = await get('/styles.css', { 'if-none-match': etag });
  assert.equal(again.res.statusCode, 304);
  assert.equal(again.body.length, 0);
});

test('JSON answers are compressed too', async () => {
  const r = await get('/api/versions', { 'accept-encoding': 'gzip' });
  assert.equal(r.res.statusCode, 200);
  assert.equal(r.res.headers['content-encoding'], 'gzip');
  assert.ok(JSON.parse(zlib.gunzipSync(r.body)).versions.length > 0);
  const small = await get('/api/no-such-thing', { 'accept-encoding': 'gzip' }); // (a short answer goes as it is)
  assert.equal(small.res.headers['content-encoding'], undefined);
});
