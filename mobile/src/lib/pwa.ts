import * as Updates from 'expo-updates';
import { AppState as RNAppState } from 'react-native';

import { sayIfUpdated } from './updated';

// The web build's service worker (installable, offline, files sent in the background): see pwa.web.ts. On phones
// there's none — these do nothing (the phone app works offline and sends files by itself).

export type BackgroundUpload = { promise: Promise<any>; abort: () => void };
export type BackgroundUploadOptions = {
  /** Where the file goes once it's all there (e.g. `/api/chat-files?name=…`), on this server. */
  url: string;
  blob: Blob;
  token: string;
  /** What it's for (the chat's key), its name, and who it's for (shown when it's done). */
  key: string;
  name: string;
  label: string;
  /** Then, from the service worker too: the message with the file (POST { file: { id } } to this address). */
  then?: { url: string };
  onProgress?: (p: number) => void;
};

/**
 * Watches for new versions. On phones: the app's over-the-air update (EAS Update, published from GitHub on every push)
 * is looked for when the app opens, whenever it comes back to the screen, and every 5 minutes while it's open; a new
 * one is downloaded, and the app switches to it as soon as that loses nothing (`canReload`: no sheet or unsaved note
 * open, no files being sent), then says "App updated · v…". (Web: pwa.web.ts, through its service worker.)
 */
export function startPwa({ canReload }: { canReload: () => boolean }) {
  if (started) return;
  started = true;
  sayIfUpdated();
  if (!Updates.isEnabled) return; // (development, Expo Go: no updates of our own)
  let ready = false;
  let busy = false;
  const applyIfIdle = () => {
    if (ready && canReload()) Updates.reloadAsync().catch(() => {});
  };
  const look = async () => {
    if (busy || ready) return applyIfIdle();
    busy = true;
    try {
      const found = await Updates.checkForUpdateAsync();
      if (found.isAvailable) ready = (await Updates.fetchUpdateAsync()).isNew;
    } catch {
      /* offline: next time */
    } finally {
      busy = false;
    }
    applyIfIdle();
  };
  look();
  RNAppState.addEventListener('change', (s) => {
    if (s === 'active') look();
  });
  setInterval(() => {
    if (RNAppState.currentState === 'active') look();
  }, 5 * 60 * 1000);
  // (Waiting for a sheet or an upload to finish: tried again each half minute.)
  setInterval(applyIfIdle, 30 * 1000);
}
let started = false;

/** The service worker's version of the app (web), or null. */
export function webVersion(): string | null {
  return null;
}

/** Send a large file from the service worker, so it carries on when the tab is hidden or closed (web); null when it
 * can't (no service worker yet, another server): the caller sends it itself. Rejects with `lost: true` if the browser
 * stopped the worker and the upload with it (the caller sends it itself then too). */
export function backgroundUpload(_o: BackgroundUploadOptions): BackgroundUpload | null {
  return null;
}
