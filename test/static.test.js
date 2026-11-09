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

test('the app (the Expo web build) is at /, the old web app at /web/, and /app is gone', async () => {
  const fsP = fs.promises;
  const os = await import('node:os');
  const appDir = await fsP.mkdtemp(path.join(os.tmpdir(), 'expo-dist-'));
  await fsP.mkdir(path.join(appDir, '_expo/static/js/web'), { recursive: true });
  await fsP.writeFile(path.join(appDir, 'index.html'), '<!doctype html><link rel="manifest" href="/manifest.webmanifest"><div id="root"></div>');
  await fsP.writeFile(path.join(appDir, '_expo/static/js/web/entry-abc.js'), 'console.log(1)');
  await fsP.writeFile(path.join(appDir, 'sw.js'), 'self.addEventListener("fetch", () => {});');
  await fsP.writeFile(path.join(appDir, 'manifest.webmanifest'), JSON.stringify({ name: 'Bible Study', start_url: '/', scope: '/', display: 'standalone' }));
  const s = createServer(openDb(':memory:'), { publicDir, appDir });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const b = `http://127.0.0.1:${s.address().port}`;
  try {
    // The app: its page for every route, its files cached for good, its worker and manifest.
    for (const p of ['/', '/notes', '/chat/friend-2', '/library/abc123']) {
      const r = await fetch(b + p);
      assert.equal(r.status, 200, p);
      assert.match(await r.text(), /id="root"/, p);
    }
    const js = await fetch(b + '/_expo/static/js/web/entry-abc.js');
    assert.equal(js.status, 200);
    assert.match(js.headers.get('cache-control'), /immutable/);
    const sw = await fetch(b + '/sw.js');
    assert.equal(await sw.text(), 'self.addEventListener("fetch", () => {});'); // (the app's, not the old one's)
    assert.equal(sw.headers.get('cache-control'), 'no-cache');
    assert.equal((await (await fetch(b + '/manifest.webmanifest')).json()).start_url, '/');
    const csp = (await fetch(b + '/')).headers.get('content-security-policy');
    assert.match(csp, /default-src 'self'/);
    // The data both apps use is still at / (from public/).
    assert.equal((await fetch(b + '/bible/john.json')).status, 200);
    assert.equal((await fetch(b + '/theology.json')).status, 200);
    // The old web app at /web/ (its files, its pages, its own worker and manifest).
    const web = await fetch(b + '/web', { redirect: 'manual' });
    assert.equal(web.status, 301);
    assert.equal(web.headers.get('location'), '/web/');
    for (const p of ['/web/', '/web/anything']) assert.match(await (await fetch(b + p)).text(), /\/web\/app\.js/, p);
    assert.equal((await fetch(b + '/web/app.js')).status, 200);
    assert.match(await (await fetch(b + '/web/sw.js')).text(), /bible-study-v/);
    assert.equal((await (await fetch(b + '/web/manifest.webmanifest')).json()).scope, '/web/');
    // /app is no longer the app's: no page of its own and no files under it.
    assert.equal((await fetch(b + '/app/_expo/static/js/web/entry-abc.js')).status, 404);
    assert.equal((await fetch(b + '/app/sw.js')).status, 404);
    for (const p of ['/app', '/app/', '/app/notes']) assert.equal((await fetch(b + p)).status, 404, p);
    // Nothing outside the two folders.
    assert.equal((await fetch(b + '/../server/app.js')).status, 404);
    assert.equal((await fetch(b + '/web/../server/app.js')).status, 404);
  } finally { s.close(); }
});

test("the old web app's service worker keeps to /web/ and leaves the app's caches alone", () => {
  const sw = fs.readFileSync(path.join(publicDir, 'sw.js'), 'utf8');
  assert.match(sw, /'\/web\/index\.html'/);
  assert.match(sw, /k\.startsWith\('bible-study-v'\)/);
  const app = fs.readFileSync(path.join(publicDir, 'app.js'), 'utf8');
  assert.match(app, /register\('\/web\/sw\.js', \{ scope: '\/web\/' \}\)/);
});
