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

/** Registers the service worker and watches for new versions (web). `canReload`: whether reloading now loses nothing. */
export function startPwa(_opts: { canReload: () => boolean }) {}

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
