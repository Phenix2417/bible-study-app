// The app's service worker on the web (served at /sw.js, controlling the whole site except the old web app at /web/), as the
// web app's public/sw.js. Made by scripts/web-offline.mjs after `expo export`, which fills in the build's version and
// its files, so a new build is a new service worker (the browser sees the bytes change) and is picked up by itself.
// - The app shell and every one of its files (all the JS chunks — the screens not opened yet load offline too — the
//   fonts and pictures) are saved when it installs; a page is network-first (falling back to the saved shell), the
//   build's own files cache-first (their names change with their content).
// - The Bible text (/bible/*.json) is cache-first, kept in the web app's own 'bible-text' cache (shared with it, and
//   never cleared here); the dictionaries and other data files are saved as they're used and refreshed behind.
// - The API is never cached here (the app keeps its own saved copy of notes and chapters).
// - Files sent in chat go from here in 1 MB pieces, so they carry on when the tab is hidden or closed (see below).
const VERSION = '__VERSION__';
const CACHE = `bible-study-app-${VERSION}`;
const TEXT_CACHE = 'bible-text';
const DATA_CACHE = 'bible-study-app-data';
const BASE = '';
const FILES = __FILES__; // (the build's files, as served: '/…')
const DATA = ['/theology.json', '/origins.json']; // (small, and used for the dictionary counts on the Bible text)
const isData = (p) => /^\/(dict|wikt|wordnet|vendor)\//.test(p) || /^\/(theology|origins)\.json$/.test(p);

// A new version takes over at once — unless the one running is sending files: then it waits until they're done.
const channel = new BroadcastChannel('bs-app-uploads');
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
    await caches.open(DATA_CACHE).then((d) => d.addAll(DATA)).catch(() => {});
    if (!(await othersBusy())) return self.skipWaiting();
    channel.addEventListener('message', (m) => { if (m.data === 'idle') self.skipWaiting(); });
  })());
});
function othersBusy() {
  return new Promise((resolve) => {
    const on = (m) => { if (m.data === 'busy') { channel.removeEventListener('message', on); resolve(true); } };
    channel.addEventListener('message', on);
    channel.postMessage('busy?');
    setTimeout(() => { channel.removeEventListener('message', on); resolve(false); }, 400);
  });
}
channel.addEventListener('message', (m) => { if (m.data === 'busy?' && [...jobs.values()].some((j) => !j.finished)) channel.postMessage('busy'); });

// (Only this app's older versions are cleared: the old web app at /web/ keeps its own caches in the same browser.)
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('bible-study-app-') && k !== CACHE && k !== DATA_CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const p = url.pathname;

  if (p.startsWith('/bible/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(TEXT_CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  if (isData(p)) {
    // Saved as used, and refreshed behind (stale-while-revalidate).
    e.respondWith(caches.open(DATA_CACHE).then(async (c) => {
      const hit = await c.match(req);
      const fresh = fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res; });
      if (hit) { e.waitUntil(fresh.catch(() => {})); return hit; }
      return fresh;
    }));
    return;
  }
  // The old web app at /web/ has its own service worker; the server's own pages (none yet) aren't this app's.
  if (p === '/web' || p.startsWith('/web/')) return;
  if (p === '/sw.js') return;

  // A page of the app (any route): the newest from the server, or the saved shell offline.
  if (req.mode === 'navigate' || !/\.[a-z0-9]+$/i.test(p)) {
    e.respondWith(fetch(req).catch(() => caches.match(BASE + '/index.html', { cacheName: CACHE }).then((hit) => hit || caches.match(BASE + '/index.html'))));
    return;
  }
  // The build's files: saved (their names change when their content does); anything else, fetched and saved.
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
    if (res.ok && p.startsWith(BASE + '/_expo/')) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  })));
});

/* ----- Sending files in the background -----
   The app hands a file here (src/lib/pwa.web.ts), and it's sent from here in 1 MB pieces (each sent again, from what
   the server has, if it's cut off), then handed to its place (?upload=<id>) and, for chat, the message is sent — so it
   carries on when you leave the page or close the tab, as long as the browser lets this run. Open pages are told how
   it's going. (As the web app's public/sw.js.) */
const jobs = new Map(); // jobId -> { jobId, key, name, label, progress, uploadId, finished, result, error }
const pub = (j) => ({ jobId: j.jobId, key: j.key, name: j.name, label: j.label, progress: j.progress, uploadId: j.uploadId, finished: j.finished, result: j.result, error: j.error });
async function tell(msg) { for (const c of await self.clients.matchAll({ includeUncontrolled: true, type: 'window' })) c.postMessage(msg); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function send(url, opts, ms = 60000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ctl.signal }); } finally { clearTimeout(t); }
}
self.addEventListener('message', (e) => {
  const m = e.data || {};
  if (m.type === 'upload') e.waitUntil(runUpload(m));
  else if (m.type === 'upload-cancel') { const j = jobs.get(m.jobId); if (j) j.cancelled = true; }
  else if (m.type === 'upload-list') e.source?.postMessage({ type: 'upload-list', jobs: [...jobs.values()].map(pub) });
  else if (m.type === 'version') e.source?.postMessage({ type: 'version', version: VERSION }); // (shown in the ⋯ menus)
});
async function runUpload({ jobId, url, blob, token, key, name, label, then }) {
  const j = { jobId, key, name, label, progress: 0, finished: false };
  jobs.set(jobId, j);
  const H = { Authorization: `Bearer ${token}` };
  const fail = (msg, fatal) => Object.assign(new Error(msg), { fatal });
  try {
    let r = await send('/api/uploads', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ size: blob.size }) });
    if (!r.ok) throw fail((await r.json().catch(() => ({}))).error || `Upload failed (${r.status})`, true);
    const { id } = await r.json();
    j.uploadId = id; tell({ type: 'upload-progress', ...pub(j) });
    let received = 0, tries = 0;
    while (received < blob.size) {
      if (j.cancelled) throw fail('Cancelled', true);
      try {
        r = await send(`/api/uploads/${id}?offset=${received}`, { method: 'PUT', headers: H, body: blob.slice(received, received + 1024 * 1024) }, 45000);
        const d = await r.json().catch(() => ({}));
        if (r.status === 409 && Number.isInteger(d.received)) { received = d.received; continue; }
        if (r.status === 404 || r.status === 413 || r.status === 401) throw fail(d.error || `Upload failed (${r.status})`, true);
        if (!r.ok) throw fail(d.error || `Upload failed (${r.status})`);
        received = d.received; tries = 0;
      } catch (err) {
        if (err.fatal) throw err;
        await sleep(Math.min(10000, 1000 * 2 ** Math.min(tries++, 4)));
        try { const st = await send(`/api/uploads/${id}`, { headers: H }, 15000); if (st.ok) received = (await st.json()).received; else if (st.status === 404) throw fail('That upload has expired. Try again.', true); } catch (e2) { if (e2.fatal) throw e2; }
      }
      j.progress = received / blob.size;
      tell({ type: 'upload-progress', ...pub(j) });
    }
    r = await send(`${url}${url.includes('?') ? '&' : '?'}upload=${id}`, { method: 'POST', headers: H });
    let result = await r.json().catch(() => ({}));
    if (!r.ok) throw fail(result.error || `Upload failed (${r.status})`, true);
    // Then, for a chat: the message with the file.
    if (then?.url && result.file?.id) {
      const m = await send(then.url, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ file: { id: result.file.id } }) });
      result = { ...result, message: (await m.json().catch(() => ({}))).message };
    }
    j.finished = true; j.result = result;
    tell({ type: 'upload-done', ...pub(j) });
  } catch (err) {
    j.finished = true; j.error = err.message || 'Upload failed';
    tell({ type: 'upload-failed', ...pub(j), cancelled: err.message === 'Cancelled' });
  } finally {
    setTimeout(() => jobs.delete(jobId), 10 * 60000); // (kept a while, so a page opened later can still be told)
    if (![...jobs.values()].some((x) => !x.finished)) channel.postMessage('idle');
  }
}
