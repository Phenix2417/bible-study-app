// The web build as an installable app that works offline, as the old web app (public/app.js, now at /web/, "The version of the
// app running" and "Sent by the service worker"): its service worker (/sw.js, made by scripts/web-offline.mjs)
// saves the app and everything it loads; a new version is picked up within a minute and the page reloads to show it
// when nothing would be lost; and large files sent in chat go from the service worker, so they carry on when the tab
// is hidden or closed.
import { inShell } from './shell';
import { notifyTop, toast } from '../components/overlay';
import { FIXED_SERVER } from './api';
import { getLang, t } from './i18n';
import { sayIfUpdated } from './updated';
import type { BackgroundUpload, BackgroundUploadOptions } from './pwa';

export type { BackgroundUpload, BackgroundUploadOptions } from './pwa';

const SW_URL = '/sw.js';
const SCOPE = '/';
const VERSION_KEY = 'app.webVersion';
// (In the Android shell the page's files come from the phone, kept up to date by the shell: no service worker.)
const sw = () => (typeof navigator !== 'undefined' && !inShell ? navigator.serviceWorker : undefined);
let version: string | null = null;
let started = false;

export function webVersion() {
  return version;
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('');
const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* blocked */
    }
  },
};

export function startPwa({ canReload }: { canReload: () => boolean }) {
  if (inShell && !started) {
    // New screens downloaded by the shell: shown (a reload) as soon as that loses nothing, as a new service worker's.
    started = true;
    sayIfUpdated();
    let pending = false;
    const reloadIfIdle = () => { if (pending && !jobs.size && canReload()) location.reload(); };
    (window as any).__bsUiReady = () => { pending = true; reloadIfIdle(); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reloadIfIdle(); });
    document.addEventListener('click', () => setTimeout(reloadIfIdle, 0), true);
    setInterval(reloadIfIdle, 30000);
    return;
  }
  const container = sw();
  if (started || !container || typeof window === 'undefined' || !window.isSecureContext) return;
  started = true;
  sayIfUpdated();

  // The version running, from the service worker (shown in the ⋯ menus). One not seen before here: say so at the top,
  // however it came in (the page reloading itself for it, the app opened again, or the version line tapped).
  container.addEventListener('message', (e: MessageEvent) => {
    if (e.data?.type !== 'version') return;
    version = String(e.data.version);
    store.set(VERSION_KEY, version); // ("App updated · v…" is said by lib/updated.ts, with the app's short number)
  });
  container.ready.then((reg) => (container.controller || reg.active)?.postMessage({ type: 'version' })).catch(() => {});

  // A new version deployed: its service worker takes over, and the page reloads to show it — but never while a sheet
  // (an unsaved note, say) is open, or files are being sent (it waits until they're done).
  // (The first worker taking over — the app's first visit — is the version already running: no reload for that one.)
  let controlled = !!container.controller;
  let pendingReload = false;
  const reloadIfIdle = () => {
    if (!pendingReload || jobs.size || !canReload()) return;
    location.reload();
  };
  container.addEventListener('controllerchange', () => {
    // (The page still runs the version it was opened with: the new one is told after the reload, and said then.)
    if (controlled) {
      pendingReload = true;
      reloadIfIdle();
    } else container.controller?.postMessage({ type: 'version' });
    controlled = true;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') reloadIfIdle();
  });
  document.addEventListener('click', () => setTimeout(reloadIfIdle, 0), true);
  idleListeners.add(() => setTimeout(reloadIfIdle, 1500));

  container
    .register(SW_URL, { scope: SCOPE })
    .then((reg) => {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
      setInterval(() => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {}); // (a new version, within a minute)
      }, 60000);
    })
    .catch(() => {}); // (`expo start --web` has no service worker)

  // Files still being sent from before the page was opened (or reloaded): a notice when each is done.
  container.addEventListener('message', (e: MessageEvent) => {
    const m = e.data || {};
    if (!/^upload-(progress|done|failed)$/.test(m.type)) return;
    const job = jobs.get(m.jobId);
    if (job) {
      job.last = Date.now();
      if (m.type === 'upload-progress') job.onProgress?.(m.progress || 0);
      else {
        jobs.delete(m.jobId);
        if (m.type === 'upload-done') job.resolve(m.result);
        else job.reject(Object.assign(new Error(m.error), { cancelled: !!m.cancelled }));
        if (!jobs.size) idleListeners.forEach((f) => f());
      }
      return;
    }
    if (m.type === 'upload-done') notifyTop({ title: m.name, body: getLang() === 'zh' ? `已发送给${m.label || ''}` : `Sent to ${m.label || ''}`, icon: 'paper-plane-outline' });
    else if (m.type === 'upload-failed' && !m.cancelled) toast(`${m.name}: ${m.error}`);
  });
}

// ---- sent by the service worker ----
type Job = { onProgress?: (p: number) => void; resolve: (v: any) => void; reject: (e: any) => void; last: number };
const jobs = new Map<string, Job>();
const idleListeners = new Set<() => void>();

function swList(): Promise<{ jobId: string }[]> {
  return new Promise((resolve, reject) => {
    const container = sw();
    const worker = container?.controller;
    if (!container || !worker) return reject(new Error('no service worker'));
    const on = (e: MessageEvent) => {
      if (e.data?.type !== 'upload-list') return;
      container.removeEventListener('message', on);
      resolve(e.data.jobs || []);
    };
    container.addEventListener('message', on);
    worker.postMessage({ type: 'upload-list' });
    setTimeout(() => {
      container.removeEventListener('message', on);
      reject(new Error('no answer'));
    }, 3000);
  });
}

export function backgroundUpload(o: BackgroundUploadOptions): BackgroundUpload | null {
  const worker = sw()?.controller;
  // (Only to this page's own server: the worker sends to the address it was given, from its own origin.)
  if (!started || !worker || !o.token || FIXED_SERVER !== location.origin) return null;
  const jobId = newId();
  let settled = false;
  const promise = new Promise<any>((resolve, reject) => {
    const job: Job = {
      onProgress: o.onProgress,
      resolve: (v) => ((settled = true), resolve(v)),
      reject: (e) => ((settled = true), reject(e)),
      last: Date.now(),
    };
    jobs.set(jobId, job);
    worker.postMessage({ type: 'upload', jobId, url: o.url, blob: o.blob, token: o.token, key: o.key, name: o.name, label: o.label, then: o.then });
    // Every 20 seconds in view without news: is it still being sent? If the browser stopped the worker (it no longer
    // knows the upload), the page sends it instead.
    const check = setInterval(async () => {
      if (settled) return clearInterval(check);
      if (document.visibilityState !== 'visible' || Date.now() - job.last < 20000) return;
      const known = await swList().catch(() => null);
      if (settled || !known || known.some((j) => j.jobId === jobId)) return;
      clearInterval(check);
      jobs.delete(jobId);
      job.reject(Object.assign(new Error('Upload lost'), { lost: true }));
      if (!jobs.size) idleListeners.forEach((f) => f());
    }, 5000);
  });
  return { promise, abort: () => sw()?.controller?.postMessage({ type: 'upload-cancel', jobId }) };
}
