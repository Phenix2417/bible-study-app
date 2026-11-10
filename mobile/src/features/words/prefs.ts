// The dictionary's sources, in the person's order, and which may open by themselves (up to 4): of those switched on, the
// first the word has opens (English: its definition shows; the others wait behind their buttons). As the web app's
// dictPrefs() (kept on the device, under the same name).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { getLang } from '../../lib/i18n';

export const DICT_SOURCES = ['english', 'theology', 'easton', 'isbe', 'greek', 'topical', 'hebrew', 'wiki'] as const;
export type SourceKey = (typeof DICT_SOURCES)[number];
const DICT_AUTO: SourceKey[] = ['english', 'theology', 'easton', 'isbe']; // (switched on to start with)
export const DICT_AUTO_MAX = 4;
const KEY = 'dictSources';

export type DictPrefs = { order: SourceKey[]; auto: SourceKey[] };

function normalize(p: any): DictPrefs {
  const known = (list: any[]) => list.filter((k, i) => DICT_SOURCES.includes(k) && list.indexOf(k) === i) as SourceKey[];
  const order = known(Array.isArray(p?.order) ? p.order : []);
  for (const k of DICT_SOURCES) if (!order.includes(k)) order.push(k);
  return { order, auto: (Array.isArray(p?.auto) ? known(p.auto) : DICT_AUTO).slice(0, DICT_AUTO_MAX) };
}

let prefs = normalize(null);
const listeners = new Set<() => void>();
AsyncStorage.getItem(KEY)
  .then((raw) => {
    if (raw) {
      prefs = normalize(JSON.parse(raw));
      listeners.forEach((f) => f());
    }
  })
  .catch(() => {});

export const getDictPrefs = () => prefs;
export function setDictPrefs(next: DictPrefs | null) {
  prefs = normalize(next);
  if (next) AsyncStorage.setItem(KEY, JSON.stringify(prefs)).catch(() => {});
  else AsyncStorage.removeItem(KEY).catch(() => {});
  listeners.forEach((f) => f());
}
export function useDictPrefs() {
  return useSyncExternalStore(
    (f) => (listeners.add(f), () => listeners.delete(f)),
    () => prefs,
    () => prefs,
  );
}

export const dictSourceLabel = (k: SourceKey) => {
  const zh = getLang() === 'zh';
  return ({
    english: 'English definition', theology: 'Theology & Doctrine', easton: 'Easton', isbe: 'ISBE',
    topical: zh ? '主题查经' : 'Topical Bible', greek: zh ? '希腊文' : 'Greek', hebrew: zh ? '希伯来文' : 'Hebrew', wiki: zh ? '维基百科' : 'Wikipedia',
  } as Record<SourceKey, string>)[k];
};
