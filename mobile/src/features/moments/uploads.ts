// A post's pictures, uploaded after it's posted (WeChat posts at once and sends the pictures in the background): one
// at a time, each added to the post as it arrives; friends see the post once they're all in. The post shows the
// pictures from the phone meanwhile, with the progress; if one fails: Retry, or post without them.
import { useSyncExternalStore } from 'react';

import type { Api } from '../../lib/api';
import { uploadForPost, type PickedFile } from '../chat/upload';
import { dropPost, putPost } from './store';
import type { Post } from './types';

export type PostJob = { postId: number; files: PickedFile[]; sent: number; progress: number; failed: string | null; running: boolean };
const jobs = new Map<number, PostJob>();
const subs = new Set<() => void>();
let version = 0;
const emit = () => { version++; subs.forEach((f) => f()); };
const set = (id: number, p: Partial<PostJob>) => {
  const j = jobs.get(id);
  if (j) { jobs.set(id, { ...j, ...p }); emit(); }
};
export function usePostJob(postId: number) {
  useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => version, () => version);
  return jobs.get(postId) || null;
}
export const postUploadsBusy = () => [...jobs.values()].some((j) => j.running);

export function startPostUploads(api: Api, server: string, post: Post, files: PickedFile[]) {
  jobs.set(post.id, { postId: post.id, files, sent: 0, progress: 0, failed: null, running: false });
  emit();
  run(api, server, post.id);
}
async function run(api: Api, server: string, id: number) {
  const j = jobs.get(id);
  if (!j || j.running) return;
  set(id, { running: true, failed: null });
  try {
    for (let i = jobs.get(id)!.sent; i < j.files.length; i++) {
      const f = await uploadForPost(server, api, j.files[i], (p) => set(id, { progress: (i + Math.max(0, Math.min(1, p))) / j.files.length }));
      const left = j.files.length - i - 1;
      const r = await api<{ post: Post | null }>('PUT', `/api/moments/${id}/files`, { files: [{ id: f.id }], pending: left });
      set(id, { sent: i + 1, progress: (i + 1) / j.files.length });
      if (r.post) putPost(r.post);
    }
    jobs.delete(id);
    emit();
  } catch (e: any) {
    set(id, { running: false, failed: e?.message || 'Upload failed' });
  }
}
export function retryPostUploads(api: Api, server: string, id: number) {
  run(api, server, id);
}
/** Give up on the pictures still to come: the post goes out with what it has (or goes, if it had nothing else). */
export async function postWithoutRest(api: Api, id: number) {
  const r = await api<{ post: Post | null }>('PUT', `/api/moments/${id}/files`, { pending: 0 });
  jobs.delete(id);
  emit();
  if (r.post) putPost(r.post);
  else dropPost(id);
}
