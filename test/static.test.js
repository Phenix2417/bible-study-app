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

test('the Expo web build is served under /app, with its own page for every route', async () => {
  const fsP = fs.promises;
  const os = await import('node:os');
  const appDir = await fsP.mkdtemp(path.join(os.tmpdir(), 'expo-dist-'));
  await fsP.mkdir(path.join(appDir, '_expo/static/js/web'), { recursive: true });
  await fsP.writeFile(path.join(appDir, 'index.html'), '<!doctype html><div id="root"></div>');
  await fsP.writeFile(path.join(appDir, '_expo/static/js/web/entry-abc.js'), 'console.log(1)');
  const s = createServer(openDb(':memory:'), { publicDir, appDir });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const b = `http://127.0.0.1:${s.address().port}`;
  try {
    for (const p of ['/app', '/app/', '/app/notes', '/app/sign-in']) {
      const r = await fetch(b + p);
      assert.equal(r.status, 200, p);
      assert.match(await r.text(), /id="root"/, p);
    }
    const js = await fetch(b + '/app/_expo/static/js/web/entry-abc.js');
    assert.equal(js.status, 200);
    assert.match(js.headers.get('cache-control'), /immutable/);
    assert.equal((await fetch(b + '/app/../server/app.js')).status, 404);
    assert.match(await (await fetch(b + '/')).text(), /app\.js/); // the old web app is still at /
  } finally { s.close(); }
});

test('the Expo web build is installable and works offline: its service worker reaches /app, its manifest is served', async () => {
  const fsP = fs.promises;
  const os = await import('node:os');
  const appDir = await fsP.mkdtemp(path.join(os.tmpdir(), 'expo-dist-'));
  await fsP.writeFile(path.join(appDir, 'index.html'), '<!doctype html><link rel="manifest" href="/app/manifest.webmanifest"><div id="root"></div>');
  await fsP.writeFile(path.join(appDir, 'sw.js'), 'self.addEventListener("fetch", () => {});');
  await fsP.writeFile(path.join(appDir, 'manifest.webmanifest'), JSON.stringify({ name: 'Bible Study', start_url: '/app', scope: '/app', display: 'standalone' }));
  const s = createServer(openDb(':memory:'), { publicDir, appDir });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const b = `http://127.0.0.1:${s.address().port}`;
  try {
    const sw = await fetch(b + '/app/sw.js');
    assert.equal(sw.status, 200);
    assert.match(sw.headers.get('content-type'), /javascript/);
    assert.equal(sw.headers.get('service-worker-allowed'), '/app');
    assert.equal(sw.headers.get('cache-control'), 'no-cache'); // (a new version is seen at once)
    const m = await fetch(b + '/app/manifest.webmanifest');
    assert.equal(m.status, 200);
    assert.match(m.headers.get('content-type'), /manifest\+json/);
    assert.equal((await m.json()).start_url, '/app');
    // The page's CSP lets the app register its worker and read its manifest (both from its own origin).
    const page = await fetch(b + '/app');
    const csp = page.headers.get('content-security-policy');
    assert.match(csp, /default-src 'self'/);
    assert.doesNotMatch(csp, /worker-src|manifest-src/);
    assert.equal((await fetch(b + '/sw.js')).headers.get('service-worker-allowed'), null); // (the web app's own is as it was)
  } finally { s.close(); }
});

test("the web app's service worker leaves /app and the Expo app's caches alone", () => {
  const sw = fs.readFileSync(path.join(publicDir, 'sw.js'), 'utf8');
  assert.match(sw, /url\.pathname === '\/app' \|\| url\.pathname\.startsWith\('\/app\/'\)/);
  assert.match(sw, /k\.startsWith\('bible-study-v'\)/);
});
