// The shape of each video (width ÷ height), so its frame — in chat and in Moments — is fitted to it instead of being a
// fixed box with black bars (the owner: "all video frame should be tailored to the ratio of the video"). Learned the
// first time a video is shown (phones: from its first frame, which is turned upright as it plays — the video track's
// own size isn't, for a phone's upright video; browsers: the video's own size) and kept on the device by its address,
// so it's the right shape from the start next time.
import { useSyncExternalStore } from 'react';

import { getJson, setJson } from '../../lib/storage';

const KEY = 'video.aspects';
const known = new Map<string, number>();
const subs = new Set<() => void>();
let loaded = false;
getJson<[string, number][]>(KEY, []).then((list) => {
  for (const [u, r] of list) if (!known.has(u)) known.set(u, r);
  loaded = true;
  subs.forEach((f) => f());
}).catch(() => { loaded = true; });

/** The shape the video at `uri` turned out to have. */
export function noteAspect(uri: string, ratio: number) {
  if (!(ratio > 0.1 && ratio < 10) || Math.abs((known.get(uri) ?? 0) - ratio) < 0.01) return;
  known.set(uri, ratio);
  subs.forEach((f) => f());
  if (loaded) setJson(KEY, [...known].slice(-400)).catch(() => {});
}
export const aspectKnown = (uri: string) => known.has(uri);
/** The video's shape, once known (undefined until then). */
export function useAspect(uri: string) {
  return useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => known.get(uri), () => known.get(uri));
}
/** A frame for a video of shape `ratio` whose longer side is `long` (the shorter at least `min`); before the shape is
 *  known, `fallback`. */
export function fitBox(ratio: number | undefined, long: number, fallback: { width: number; height: number }, min = 90) {
  if (!ratio) return fallback;
  return ratio >= 1 ? { width: long, height: Math.max(min, long / ratio) } : { width: Math.max(min, long * ratio), height: long };
}
