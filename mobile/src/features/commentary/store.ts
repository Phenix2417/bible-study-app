// The commentaries: the server's list, the person's own list (in their order, saved to their account as
// `commentaries` on /api/me, as the web app does) and the chapters read so far. Kept here, outside AppState, so this
// feature stays in its own files.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useSyncExternalStore } from 'react';

import type { Api } from '../../lib/api';
import { useApp } from '../../state/AppState';
import type { CommentaryMeta } from './text';

export type Entry = { verse: number; text?: string; at?: unknown };
export type ChapterData = {
  commentary: { id: string; name: string; lang: string; license: string; licenseUrl: string | null };
  book: string;
  chapter: number;
  introduction?: string | null;
  entries: Entry[];
  /** An own commentary read from a shelf book: where each comment is in that book (not shown by the app yet). */
  lib?: { id: string; title: string; format: string };
  introductionAt?: unknown;
};

type State = { list: CommentaryMeta[] | null; saved: string[] | null; current: string | null; user: number | null };
let S: State = { list: null, saved: null, current: null, user: null };
const listeners = new Set<() => void>();
const set = (p: Partial<State>) => {
  S = { ...S, ...p };
  listeners.forEach((f) => f());
};
const LIST_KEY = 'commentary.list';
const SAVED_KEY = 'commentary.mine';
const CURRENT_KEY = 'commentary.current';
const chapters = new Map<string, Promise<ChapterData>>();

/**
 * The starting list for someone who hasn't edited theirs (the web app's defaultCommentaryIds); the others can be added
 * with Edit list, where Chinese ones are listed first.
 */
export const DEFAULT_IDS = ['matthew-henry', 'fhl-zh-hans', 'tyndale'];
export const LANG_ORDER = ['zh-Hans', 'zh-Hant', 'en'];
export const LANG_LABEL: Record<string, string> = { en: 'English', 'zh-Hans': '简体中文', 'zh-Hant': '繁體中文' };

export function myIds(list: CommentaryMeta[], saved: string[] | null) {
  const known = new Set(list.map((c) => c.id));
  return (Array.isArray(saved) ? saved : DEFAULT_IDS).filter((id) => known.has(id));
}

let loading: Promise<void> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null; // (a change to the list waiting to be saved)
async function load(api: Api, userId: number) {
  if (S.user !== userId) {
    chapters.clear();
    const [list, saved, current] = await Promise.all(
      [LIST_KEY, SAVED_KEY, CURRENT_KEY].map((k) => AsyncStorage.getItem(`${k}.${userId}`).then((v) => (v ? JSON.parse(v) : null)).catch(() => null)),
    );
    set({ user: userId, list, saved, current });
  }
  const [l, me] = await Promise.allSettled([
    api<{ commentaries: CommentaryMeta[] }>('GET', '/api/commentaries'),
    api<{ user: { commentaries?: string[] | null } }>('GET', '/api/me'),
  ]);
  if (l.status === 'fulfilled') {
    set({ list: l.value.commentaries });
    AsyncStorage.setItem(`${LIST_KEY}.${userId}`, JSON.stringify(l.value.commentaries)).catch(() => {});
  } else if (!S.list) throw l.reason;
  if (me.status === 'fulfilled' && saveTimer == null) {
    const saved = Array.isArray(me.value.user.commentaries) ? me.value.user.commentaries : null;
    set({ saved });
    AsyncStorage.setItem(`${SAVED_KEY}.${userId}`, JSON.stringify(saved)).catch(() => {});
  }
}


/** The commentary list and the person's own, with ways to change it. */
export function useCommentaries() {
  const { api, user } = useApp();
  const s = useSyncExternalStore(
    (f) => (listeners.add(f), () => listeners.delete(f)),
    () => S,
    () => S,
  );
  const userId = user?.id ?? 0;

  const refresh = useCallback(() => {
    loading = load(api, userId).finally(() => (loading = null));
    return loading;
  }, [api, userId]);
  useEffect(() => {
    if (!loading) refresh().catch(() => {});
  }, [refresh]);

  const ids = s.list ? myIds(s.list, s.saved) : [];

  /** Save the person's list (on the phone at once; to the account half a second later, as the web app). */
  const saveIds = useCallback(
    (next: string[]) => {
      set({ saved: next });
      AsyncStorage.setItem(`${SAVED_KEY}.${userId}`, JSON.stringify(next)).catch(() => {});
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        saveTimer = null;
        api('PUT', '/api/me', { commentaries: next }).catch(() => {
          /* offline: kept on the phone; saved with the next change */
        });
      }, 500);
    },
    [api, userId],
  );
  const setCurrent = useCallback(
    (id: string | null) => {
      set({ current: id });
      AsyncStorage.setItem(`${CURRENT_KEY}.${userId}`, JSON.stringify(id)).catch(() => {});
    },
    [userId],
  );

  /** One chapter of a commentary (kept for the session; the server keeps them too). */
  const chapter = useCallback(
    (id: string, book: string, ch: number) => {
      const key = `${id}/${book}/${ch}`;
      let p = chapters.get(key);
      if (!p) {
        p = api<ChapterData>('GET', `/api/commentaries/${id}/${book}/${ch}`);
        chapters.set(key, p);
        p.catch(() => chapters.delete(key));
      }
      return p;
    },
    [api],
  );

  /** One of the person's own commentaries: renamed, or deleted (it goes from their list too). */
  const rename = useCallback(
    async (id: string, name: string) => {
      await api('PUT', `/api/my-commentaries/${id}`, { name });
      await refresh();
    },
    [api, refresh],
  );
  const remove = useCallback(
    async (id: string) => {
      await api('DELETE', `/api/my-commentaries/${id}`);
      for (const k of [...chapters.keys()]) if (k.startsWith(`${id}/`)) chapters.delete(k);
      if (S.list) saveIds(myIds(S.list, S.saved).filter((x) => x !== id));
      if (S.current === id) setCurrent(null);
      await refresh();
    },
    [api, refresh, saveIds, setCurrent],
  );

  return { list: s.list, ids, current: s.current, setCurrent, saveIds, chapter, refresh, rename, remove };
}

/* ---------- Strong's numbers: the Greek or Hebrew word each stands for ---------- */
export type StrongsWord = { lemma: string; translit: string; def: string; kjv?: string } | null;
const strongs = new Map<string, StrongsWord>();
export async function loadStrongs(api: Api, ids: string[]) {
  const need = ids.filter((id) => !strongs.has(id));
  for (let i = 0; i < need.length; i += 100) {
    const part = need.slice(i, i + 100);
    const { entries } = await api<{ entries: Record<string, StrongsWord> }>('GET', `/api/strongs?ids=${part.join(',')}`);
    for (const id of part) strongs.set(id, entries[id] || null);
  }
  return new Map(ids.map((id) => [id, strongs.get(id) ?? null]));
}
