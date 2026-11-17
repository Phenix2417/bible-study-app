// Files sent in chat, as the web app sends them (public/app.js uploadChatFile / pageUpload / xhrSend): a file this
// person already sent (or has on their shelf) isn't uploaded again; anything over 2 MB goes in 1 MB pieces that carry
// on from what the server has after a dropped connection or the app being paused. Uploads are kept here, not on the
// chat screen, so they carry on (two at a time) when you leave the chat; the open chat shows its own.
// On phones a file is first sent whole as a background upload task (platform/bgUpload), which the system keeps sending
// while the app is in the background; if the connection fails it goes in pieces, which carry on as soon as the app is
// back.
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
// On the web, those large files go from the service worker instead (src/lib/pwa.web.ts, as the web app's), so they
// carry on when the tab is hidden or closed.
import { AppState as RNAppState, Platform } from 'react-native';
import { useSyncExternalStore } from 'react';

import type { Api } from '../../lib/api';
import { getLang, t } from '../../lib/i18n';
import { backgroundUpload as serviceWorkerUpload } from '../../lib/pwa'; // (web: the service worker)
import { getToken } from '../../lib/storage';
import { backgroundUpload, canSendInBackground, sizeOf } from './platform/bgUpload';
import { announceSent, isOpen, sendToChat, toast } from './store';
import { chatKeyOf, type ChatFile, type ChatTarget, type Message } from './types';
// (Shelf: an EPUB/MOBI's title, author and cover for its card.)
import { chatBookQuery } from '../shelf/chatBooks';

export const MAX_CHAT_FILE = 100 * 1024 * 1024;
const PIECE = 1024 * 1024;

/** A file picked to send: on the web a File; on phones its local address (uri). */
export type PickedFile = { name: string; type: string; size: number; uri: string; file?: Blob | null; duration?: number | null };

export type UploadJob = { id: number; key: string; name: string; progress: number; cancel: () => void };
let jobs: UploadJob[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());
// While files are being sent the screen stays on (as the web app: a phone may pause an app, or a page, whose screen has
// gone off), and on the web leaving the page asks first.
let awake = false;
function keepAwakeWhileSending() {
  if (jobs.length && !awake) {
    awake = true;
    activateKeepAwakeAsync('chat-uploads').catch(() => {});
  } else if (!jobs.length && awake) {
    awake = false;
    deactivateKeepAwake('chat-uploads').catch(() => {});
  }
}
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => {
    if (!jobs.length) return;
    e.preventDefault();
    e.returnValue = '';
  });
}
listeners.add(keepAwakeWhileSending);
const update = (id: number, patch: Partial<UploadJob>) => {
  jobs = jobs.map((j) => (j.id === id ? { ...j, ...patch } : j));
  emit();
};
/** Whether files are being sent (the web build waits for them before reloading for a new version). */
export const uploadsBusy = () => jobs.length > 0;
export function useUploads(key: string) {
  const all = useSyncExternalStore(
    (f) => (listeners.add(f), () => listeners.delete(f)),
    () => jobs,
    () => jobs,
  );
  return all.filter((j) => j.key === key);
}

// Two at a time.
let slots = 2;
const waiting: (() => void)[] = [];
const turn = () => (slots > 0 ? (slots--, Promise.resolve()) : new Promise<void>((r) => waiting.push(r)));
const done = () => {
  const next = waiting.shift();
  if (next) next();
  else slots++;
};

class Cancelled extends Error {
  cancelled = true;
}
type HttpErr = Error & { status?: number; data?: any; stalled?: boolean; cancelled?: boolean };

/** One request with a body and upload progress. stallMs: give up (so it can be sent again) when nothing moves for that long. */
function xhrSend(url: string, body: Blob, token: string | null, { method = 'POST', onProgress, stallMs = 0 }: { method?: string; onProgress?: (p: number) => void; stallMs?: number } = {}) {
  const x = new XMLHttpRequest();
  let stall: ReturnType<typeof setTimeout> | null = null;
  let stalled = false;
  const promise = new Promise<any>((resolve, reject) => {
    const watch = () => {
      if (!stallMs) return;
      if (stall) clearTimeout(stall);
      stall = setTimeout(() => {
        stalled = true;
        x.abort();
      }, stallMs);
    };
    x.open(method, url);
    if (token) x.setRequestHeader('Authorization', `Bearer ${token}`);
    x.setRequestHeader('Content-Type', 'application/octet-stream');
    if (x.upload)
      x.upload.onprogress = (e) => {
        watch();
        if (e.lengthComputable && e.total) onProgress?.(e.loaded / e.total);
      };
    x.onload = () => {
      if (stall) clearTimeout(stall);
      let d: any = {};
      try {
        d = JSON.parse(x.responseText);
      } catch {
        /* not JSON */
      }
      if (x.status >= 200 && x.status < 300) return resolve(d);
      reject(Object.assign(new Error(d.error || `Upload failed (${x.status})`), { status: x.status, data: d }));
    };
    x.onerror = () => {
      if (stall) clearTimeout(stall);
      reject(Object.assign(new Error("You're offline. Try again when connected."), { status: 0 }));
    };
    x.onabort = () => {
      if (stall) clearTimeout(stall);
      reject(Object.assign(new Error(stalled ? 'Stalled' : 'Cancelled'), { cancelled: !stalled, stalled }));
    };
    x.send(body as any);
    watch();
  });
  return {
    promise,
    abort: () => x.abort(),
    /** Give this try up so it's sent again (the app came back from the background with it stuck). */
    kick: () => {
      stalled = true;
      x.abort();
    },
  };
}

// Calls f when the app comes back to the front after being away (phones); returns a function to stop.
function onBack(f: () => void) {
  if (Platform.OS === 'web') return () => {};
  let away = RNAppState.currentState !== 'active';
  const sub = RNAppState.addEventListener('change', (st) => {
    if (st === 'active' && away) f();
    away = st !== 'active';
  });
  return () => sub.remove();
}

// Resolves once the app is in front again (a phone stops uploads while the app is away).
const inFront = () =>
  new Promise<void>((resolve) => {
    if (RNAppState.currentState === 'active' || Platform.OS === 'web') return resolve();
    const sub = RNAppState.addEventListener('change', (s) => {
      if (s === 'active') {
        sub.remove();
        resolve();
      }
    });
  });

async function sha256Of(picked: PickedFile, blob: Blob | null): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      const subtle = (globalThis as any).crypto?.subtle;
      if (!subtle || !blob) return null;
      const buf = await blob.arrayBuffer();
      return [...new Uint8Array(await subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    const { File } = await import('expo-file-system');
    const f: any = new File(picked.uri);
    return typeof f.digest === 'function' ? String(await f.digest('SHA-256')).toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Send a file to the server: resolves to { file } (and { message } when the service worker sent that too: `bg`). */
async function uploadFile(
  server: string,
  api: Api,
  picked: PickedFile,
  onProgress: (p: number) => void,
  isStopped: () => boolean,
  setAbort: (f: () => void) => void,
  bg?: { key: string; label: string; then: { url: string } },
): Promise<{ file: ChatFile; message?: Message | null }> {
  const token = await getToken();
  const q = new URLSearchParams({ name: picked.name || 'file', type: picked.type || '', ...(picked.duration ? { duration: String(picked.duration) } : {}) });
  // (On phones the file is read here only when it goes in pieces: a background upload sends it from where it is.)
  const background = !picked.file && canSendInBackground(picked.uri);
  let loaded: Blob | null = picked.file || null;
  const getBlob = async () => (loaded ??= await (await fetch(picked.uri)).blob());
  const size = background ? (sizeOf(picked.uri) ?? picked.size) : (await getBlob()).size;
  if (size > MAX_CHAT_FILE) throw new Error(t('too large (100 MB at most)'));
  if (!size) throw new Error(t('empty file'));
  // A book: its details (title, author, cover, whether it's a Bible) go with it, read by the shelf (web: chatBookDetails).
  if (/\.(epub|mobi|azw3?)$/i.test(picked.name || '')) {
    if (!/epub|mobipocket/.test(q.get('type') || '')) q.set('type', /\.(mobi|azw3?)$/i.test(picked.name) ? 'application/x-mobipocket-ebook' : 'application/epub+zip');
    for (const [k, v] of Object.entries(await chatBookQuery(server, new Uint8Array(await (await getBlob()).arrayBuffer())))) q.set(k, v);
  }
  const stop = () => {
    if (isStopped()) throw new Cancelled('Cancelled');
  };
  if (size > 64 * 1024) {
    const sha = await sha256Of(picked, loaded);
    stop();
    if (sha) {
      try {
        const r = await api<{ file: ChatFile }>('POST', `/api/chat-files/same?${q}`, { sha256: sha, size });
        onProgress(1);
        return r;
      } catch (e: any) {
        if (e?.status !== 404) console.warn(e);
      }
    }
  }
  stop();
  if (background) {
    const job = backgroundUpload(`${server}/api/chat-files?${q}`, picked.uri, token, onProgress);
    setAbort(job.abort);
    try {
      return (await job.promise) as { file: ChatFile };
    } catch (e: any) {
      const err = e as HttpErr;
      if (isStopped() || err.cancelled) throw new Cancelled('Cancelled');
      if (err.status) throw err; // the server said no (too large, no room…): sending it again won't help
      onProgress(0); // the connection failed: in pieces, then, carrying on from what the server has
    }
    stop();
  }
  const blob = await getBlob();
  if (blob.size <= 2 * 1024 * 1024) {
    const job = xhrSend(`${server}/api/chat-files?${q}`, blob, token, { onProgress });
    setAbort(job.abort);
    return job.promise as Promise<{ file: ChatFile }>;
  }
  // Web: from the service worker (null when there's none; if the browser stops it, sent from here after all).
  const sent = bg && token ? serviceWorkerUpload({ url: `/api/chat-files?${q}`, blob, token, key: bg.key, name: picked.name, label: bg.label, then: bg.then, onProgress }) : null;
  if (sent) {
    setAbort(sent.abort);
    try {
      return await sent.promise;
    } catch (e: any) {
      if (!e?.lost) throw e?.cancelled ? new Cancelled('Cancelled') : e;
      onProgress(0);
    }
  }
  // In pieces.
  const { id } = await api<{ id: string }>('POST', '/api/uploads', { size: blob.size });
  // Back from the background with a piece under way: a phone has usually stopped it, so it's sent again at once.
  let current: ReturnType<typeof xhrSend> | null = null;
  const stopWatching = onBack(() => current?.kick());
  try {
    let received = 0,
      tries = 0;
    while (received < blob.size) {
      stop();
      await inFront();
      const piece = blob.slice(received, Math.min(blob.size, received + PIECE));
      const job = xhrSend(`${server}/api/uploads/${id}?offset=${received}`, piece, token, {
        method: 'PUT',
        stallMs: 15000,
        onProgress: (p) => onProgress((received + p * piece.size) / blob.size),
      });
      setAbort(job.abort);
      current = job;
      try {
        ({ received } = await job.promise);
        tries = 0;
      } catch (e: any) {
        const err = e as HttpErr;
        if (isStopped() || err.cancelled) throw new Cancelled('Cancelled');
        if (err.status === 404 || err.status === 413) throw err; // the upload is gone, or too large: no use retrying
        if (err.status === 409 && Number.isInteger(err.data?.received)) {
          received = err.data.received;
          continue;
        }
        // Cut short or stalled: ask how much arrived, wait a moment (longer each time), and go on from there.
        await new Promise((r) => setTimeout(r, Math.min(10000, 1000 * 2 ** Math.min(tries++, 4))));
        try {
          ({ received } = await api<{ received: number }>('GET', `/api/uploads/${id}`));
        } catch (e2: any) {
          if (e2?.status === 404) throw e2;
        }
      } finally {
        current = null;
      }
      onProgress(received / blob.size);
    }
    return await api<{ file: ChatFile }>('POST', `/api/chat-files?${q}&upload=${id}`);
  } catch (e) {
    if (isStopped()) api('DELETE', `/api/uploads/${id}`).catch(() => {});
    throw e;
  } finally {
    stopWatching();
  }
}

/** Upload a picture or video for a Moments post (kept as long as the post is); resolves to the uploaded file. */
export async function uploadForPost(server: string, api: Api, picked: PickedFile, onProgress: (p: number) => void = () => {}) {
  if (picked.size > MAX_CHAT_FILE) throw new Error(`${picked.name}: ${t('too large (100 MB at most)')}`);
  return (await uploadFile(server, api, picked, onProgress, () => false, () => {})).file;
}

/** Send a file to a chat: upload it, then the message with it. Shown (name, progress, ✕) in that chat while it goes. */
export async function uploadToChat(server: string, api: Api, chat: ChatTarget, picked: PickedFile) {
  if (picked.size > MAX_CHAT_FILE) return toast(`${picked.name}: ${t('too large (100 MB at most)')}`);
  const key = chatKeyOf(chat);
  if (jobs.some((j) => j.key === key && j.name === picked.name)) {
    return toast(getLang() === 'zh' ? `“${picked.name}”已在发送中` : `“${picked.name}” is already being sent`);
  }
  let stopped = false,
    abort = () => {};
  const id = nextId++;
  jobs = [...jobs, { id, key, name: picked.name, progress: 0, cancel: () => ((stopped = true), abort(), remove()) }];
  emit();
  const remove = () => {
    jobs = jobs.filter((j) => j.id !== id);
    emit();
  };
  await turn();
  try {
    if (stopped) return;
    const then = { url: chat.kind === 'group' ? `/api/groups/${chat.id}/messages` : `/api/messages/${chat.id}` };
    const r = await uploadFile(server, api, picked, (p) => update(id, { progress: Math.max(0, Math.min(1, p)) }), () => stopped, (f) => (abort = f), { key, label: chat.name, then });
    if (stopped) return;
    // (Sent with the file by the service worker on the web; else now.)
    const m: Message | null = r.message || (await sendToChat(api, chat, { file: { id: r.file.id } }));
    if (m) {
      announceSent(chat, m);
      if (!isOpen(chat)) toast(`${picked.name} · ${t(`Sent to ${chat.name}`)}`);
    }
  } catch (e: any) {
    if (!e?.cancelled && !stopped) toast(`${picked.name}: ${t(e?.message || 'Upload failed')}`);
  } finally {
    done();
    remove();
  }
}
