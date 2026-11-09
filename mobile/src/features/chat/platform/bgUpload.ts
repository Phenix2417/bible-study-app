// Sending a whole file on phones so that it carries on while the app is in the background: expo-file-system's upload
// task (on iOS a background URL session, which the system keeps sending while the app is suspended; on Android it
// goes on while the app is alive). Resolves to the server's answer; rejects with { status, data } for an answer that
// isn't a success, { status: 0 } when the connection failed, { cancelled } when it was stopped.
import { File, UploadType } from 'expo-file-system';

export const canSendInBackground = (uri: string) => /^file:/i.test(uri);
/** The file's size on the phone (null if it can't be told). */
export function sizeOf(uri: string): number | null {
  try {
    const n = new File(uri).size;
    return typeof n === 'number' && n >= 0 ? n : null;
  } catch {
    return null;
  }
}

export function backgroundUpload(url: string, uri: string, token: string | null, onProgress: (p: number) => void) {
  let task: ReturnType<File['createUploadTask']> | null = null;
  let cancelled = false;
  const promise = (async () => {
    const file = new File(uri);
    task = file.createUploadTask(url, {
      httpMethod: 'POST',
      uploadType: UploadType.BINARY_CONTENT,
      sessionType: 'background',
      headers: { 'Content-Type': 'application/octet-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      onProgress: ({ bytesSent, totalBytes }) => totalBytes > 0 && onProgress(bytesSent / totalBytes),
    });
    let r;
    try {
      r = await task.uploadAsync();
    } catch (e: any) {
      if (cancelled) throw Object.assign(new Error('Cancelled'), { cancelled: true });
      throw Object.assign(new Error("You're offline. Try again when connected."), { status: 0, cause: e });
    } finally {
      task.release?.();
    }
    let d: any = {};
    try {
      d = JSON.parse(r.body || '{}');
    } catch {
      /* not JSON */
    }
    if (r.status >= 200 && r.status < 300) return d;
    throw Object.assign(new Error(d.error || `Upload failed (${r.status})`), { status: r.status, data: d });
  })();
  return {
    promise,
    abort: () => {
      cancelled = true;
      try {
        (task as any)?.cancel();
      } catch {
        /* already done */
      }
    },
  };
}
