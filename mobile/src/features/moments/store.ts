// Moments (动态): the feed (friends' posts and activity), kept here so the tab and its dot agree; what's new since it
// was last looked at (the dot on the tab).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState as RNAppState } from 'react-native';

import type { Api } from '../../lib/api';
import { getValue, setJson } from '../../lib/storage';
import { toast } from '../chat/store';
import type { FeedItem, Post } from './types';

type State = { items: FeedItem[] | null; more: boolean; error: boolean; loading: boolean };
let state: State = { items: null, more: false, error: false, loading: false };
const subs = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
export function useMoments() {
  return useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => state, () => state);
}
export const oops = (e: any) => toast(e?.status === 0 ? "You're offline. Try again when connected." : e?.message || 'Something went wrong.');

// The feed's first page is kept on the device (per account), so Moments shows with no connection.
let who = '';
/** (quiet: kept in the background — the tab's dot stays.) */
export async function loadMoments(api: Api, uid?: number | string, quiet = false) {
  const k = String(uid ?? '');
  if (k && k !== who) {
    who = k;
    const kept = await getValue<{ items: FeedItem[] | null }>(`moments.kept.${k}`, { items: null });
    if (who === k && !state.items && kept.items) set({ items: kept.items, more: false });
  }
  try {
    const r = await api<{ items: FeedItem[]; more: boolean }>('GET', '/api/moments');
    set({ items: r.items, more: r.more, error: false });
    if (who) setJson(`moments.kept.${who}`, { items: r.items });
    if (!quiet) markSeen();
  } catch {
    set({ error: true });
  }
}
export async function loadMore(api: Api) {
  const last = state.items?.[state.items.length - 1];
  if (!last || !state.more || state.loading) return;
  set({ loading: true });
  try {
    const r = await api<{ items: FeedItem[]; more: boolean }>('GET', `/api/moments?before=${last.createdAt}`);
    const have = new Set((state.items || []).map((x) => `${x.kind}${x.id}`));
    set({ items: [...(state.items || []), ...r.items.filter((x) => !have.has(`${x.kind}${x.id}`))], more: r.more });
  } catch (e) {
    oops(e);
  } finally {
    set({ loading: false });
  }
}
/** A post as the server has it now (after a like or comment), or one just written (put on top). */
export function putPost(p: Post) {
  const items = state.items || [];
  set({ items: items.some((x) => x.kind === 'post' && x.id === p.id) ? items.map((x) => (x.kind === 'post' && x.id === p.id ? p : x)) : [p, ...items] });
}
/** A note's or activity line's likes and comments as the server has them now. */
export function putItem(id: string, r: { likes: any[]; liked: boolean; comments: any[] }) {
  set({ items: (state.items || []).map((x) => (x.kind !== 'post' && x.id === id ? ({ ...x, likes: r.likes, liked: r.liked, comments: r.comments } as FeedItem) : x)) });
}
export function dropPost(id: number) {
  set({ items: (state.items || []).filter((x) => !(x.kind === 'post' && x.id === id)) });
}
export function resetMoments() {
  set({ items: null, more: false, error: false });
  news = { posts: 0, replies: 0 };
  newsSubs.forEach((f) => f());
}

/* ----- what's new (the dot on the Moments tab) ----- */
const SEEN_KEY = 'moments.seen';
let seenAt = 0;
let news = { posts: 0, replies: 0 };
const newsSubs = new Set<() => void>();
AsyncStorage.getItem(SEEN_KEY).then((v) => { if (v) seenAt = Number(v) || 0; }).catch(() => {});
function markSeen() {
  seenAt = Date.now();
  AsyncStorage.setItem(SEEN_KEY, String(seenAt)).catch(() => {});
  news = { posts: 0, replies: 0 };
  newsSubs.forEach((f) => f());
}
export { markSeen as markMomentsSeen };
/** New posts by friends, and likes and comments for me, since Moments was last open (checked every minute). */
export function useMomentsNews(api: Api, signedIn: boolean) {
  const [, redraw] = useState(0);
  const apiRef = useRef(api);
  apiRef.current = api;
  useEffect(() => {
    const f = () => redraw((n) => n + 1);
    newsSubs.add(f);
    return () => { newsSubs.delete(f); };
  }, []);
  useEffect(() => {
    if (!signedIn) return;
    const check = () => apiRef.current<{ posts: number; replies: number }>('GET', `/api/moments/news?since=${seenAt}`)
      .then((r) => { news = r; newsSubs.forEach((f) => f()); }).catch(() => {});
    const first = setTimeout(check, 2000);
    const timer = setInterval(() => { if (RNAppState.currentState === 'active') check(); }, 60000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [signedIn]);
  return news;
}
