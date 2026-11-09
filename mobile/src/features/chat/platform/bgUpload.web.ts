// On the web, files are sent by the page (upload.ts); sending in the background there is the service worker's job.
export const canSendInBackground = (_uri: string) => false;
export const sizeOf = (_uri: string): number | null => null;

export function backgroundUpload(_url: string, _uri: string, _token: string | null, _onProgress: (p: number) => void): { promise: Promise<any>; abort: () => void } {
  return { promise: Promise.reject(new Error('Not on the web')), abort: () => {} };
}
