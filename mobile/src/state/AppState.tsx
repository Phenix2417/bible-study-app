import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState as RNAppState, Platform } from 'react-native';

import { createApi, DEFAULT_SERVER, FIXED_SERVER, normalizeServer, type Api } from '../lib/api';
import { FALLBACK_VERSIONS, canonOf, isChineseLang, type Note, type Place, type Verse, type Version } from '../lib/bible';
import { hooks } from '../lib/hooks';
import { getLang, hasSavedLang, onLangChange, setLang } from '../lib/i18n';
import { getJson, getToken, getValue, removeKey, setJson, setToken } from '../lib/storage';
import { deviceBook, forgetBible, keepBibleBook, keepBiblesOffline, noteBibleUsed, usedBibles } from '../features/offline/keepBibles';

export type User = { id: number; username: string; displayName: string; settings?: Settings | null; commentaries?: string[] | null; /** profile photo (a chat file's id) */ avatar?: string };
export type Position = { book: string; chapter: number; version: string; verse?: number };
export type Prefs = { fontSize: number };
export type Friend = User & { sharing: boolean; sharesWithMe: boolean; unread: number };
export type FriendsPayload = { friends: Friend[]; incoming: User[]; outgoing: User[] };

/**
 * The app's settings, kept with the person's account (and the interface language with them), so every device they sign
 * in on starts from the same ones — the same names and values as the web app's (public/app.js SETTINGS). A change made
 * offline is kept as not yet sent, and sent the next time the app is online. Other parts of the app keep theirs here
 * too (shelfSort, dictSources, commentary): read `settings[key]`, change with `setSetting(key, value)`.
 */
export type Settings = {
  version?: string;
  parallel?: string | null;
  fontSize?: number;
  markWords?: boolean;
  showFriends?: boolean;
  shelfSort?: unknown;
  dictSources?: unknown;
  commentary?: unknown;
  [key: string]: unknown;
};
export const SETTINGS = ['version', 'parallel', 'fontSize', 'markWords', 'showFriends', 'shelfSort', 'dictSources', 'commentary'];
const DEFAULTS = { version: 'web', parallel: null as string | null, fontSize: 22, markWords: true, showFriends: true };
export const FONT_MIN = 16;
export const FONT_MAX = 34;

/** A bookmark (one per chapter or page), in every reader: kept with the account (GET/PUT /api/bookmarks). */
export type Bookmark = {
  id: string;
  kind: 'bible' | 'book' | 'pdf';
  book: string;
  chapter: number;
  verse?: number | null;
  frac?: number | null;
  version?: string | null;
  label?: string;
  title?: string;
  createdAt: number;
};

/** Where goTo went: the reader scrolls there and lights the verses up for a moment (and may select words). */
export type Arrival = { id: number; book: string; chapter: number; verse?: number; until?: number; select?: { start: Place; end: Place } };

type Saved = { server: string; position: { book: string; chapter: number; version?: string }; prefs?: Prefs };
type Mine = { notes: Record<string, Note>; queue: { op: 'put' | 'del'; id: string }[] };
const SAVED_KEY = 'app.state';
const SETTINGS_KEY = 'app.settings';
const DEFAULT_SAVED: Saved = {
  server: FIXED_SERVER || DEFAULT_SERVER,
  position: { book: 'john', chapter: 1 },
};

type AppState = {
  ready: boolean;
  server: string;
  user: User | null;
  api: Api;
  signIn: (server: string, username: string, password: string, register?: { displayName: string }) => Promise<void>;
  signOut: () => Promise<void>;
  updateUser: (u: User) => void;
  /** True after a request found no connection (until one gets through). */
  offline: boolean;

  position: Position;
  setPosition: (p: Partial<Position>) => void;
  /** Go to a chapter (and a verse, lit up for a moment, through `until`); optionally in other versions. */
  goTo: (p: { book: string; chapter: number; verse?: number; until?: number; version?: string; parallel?: string | null; select?: { start: Place; end: Place } }) => void;
  arrival: Arrival | null;
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => void;
  settings: Settings;
  setSetting: (key: string, value: unknown) => void;
  /** A second version shown under each verse (reading two side by side), or null. */
  parallel: string | null;
  showFriends: boolean;

  versions: Version[];
  versionInfo: (id: string) => Version;
  isChinese: (versionId: string) => boolean;
  loadChapter: (version: string, book: string, chapter: number) => Promise<Verse[]>;

  myNotes: Note[];
  friendNotes: Note[];
  refreshNotes: () => Promise<void>;
  /** Saved on the device at once and sent to the server (now, or once back online). */
  saveNote: (n: Note) => Promise<Note>;
  deleteNote: (id: string) => Promise<void>;
  /** My notes changes not yet sent to the server (written offline). */
  pendingSync: number;
  /** The note open in the editor (a new draft or one of the person's notes). */
  draft: Note | null;
  setDraft: (n: Note | null) => void;

  bookmarks: Bookmark[];
  bookmarkAt: (kind: Bookmark['kind'], book: string, chapter: number) => Bookmark | undefined;
  /** Bookmark the place, or take the bookmark off if there is one. Says whether it's bookmarked now. */
  toggleBookmark: (place: Omit<Bookmark, 'id' | 'createdAt'>) => boolean;
  removeBookmark: (id: string) => void;
  /** Ask the server for the version list again (e.g. after a Bible was added or deleted); resolves to it. */
  refreshVersions: () => Promise<Version[]>;
  /** Delete one of the person's own Bibles, and the notes they made in it. */
  deleteMyVersion: (id: string) => Promise<void>;
};

const Ctx = createContext<AppState | null>(null);

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}

function randomId() {
  let s = '';
  for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

// Chapters read are kept on the device (the most recent ones), so they open again offline.
const CHAPTER_INDEX = 'chapters.index';
const CHAPTERS_KEPT = 150;
let chapterIndex: string[] | null = null;
async function keepChapter(key: string, verses: Verse[]) {
  chapterIndex ??= await getValue<string[]>(CHAPTER_INDEX, []).then((x) => (Array.isArray(x) ? x : []));
  if (chapterIndex![0] === key) return;
  const had = chapterIndex!.includes(key);
  chapterIndex = [key, ...(chapterIndex || []).filter((k) => k !== key)];
  const drop = chapterIndex.slice(CHAPTERS_KEPT);
  chapterIndex = chapterIndex.slice(0, CHAPTERS_KEPT);
  if (!had) await setJson(`chapter.${key}`, verses);
  await setJson(CHAPTER_INDEX, chapterIndex);
  for (const k of drop) removeKey(`chapter.${k}`);
}
async function keptChapter(key: string): Promise<Verse[] | null> {
  const v = await getValue<Verse[] | null>(`chapter.${key}`, null);
  return Array.isArray(v) && v.length ? v : null;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState<Saved>(DEFAULT_SAVED);
  const [token, setTok] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [offline, setOffline] = useState(false);
  const [versions, setVersions] = useState<Version[]>(FALLBACK_VERSIONS);
  const versionsReal = useRef(false); // (the server's list, not just the built-in one)
  const [friendNotes, setFriendNotes] = useState<Note[]>([]);
  const [draft, setDraft] = useState<Note | null>(null);
  const [arrival, setArrival] = useState<Arrival | null>(null);
  const arrivals = useRef(0);
  const chapterCache = useRef(new Map<string, Promise<any>>());

  // ---- settings ----
  const [settings, setSettingsState] = useState<Settings>({});
  const settingsRef = useRef<{ values: Settings; dirty: boolean }>({ values: {}, dirty: false });
  const settingsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const applyingLang = useRef(false);

  // ---- my notes (kept on the device, with the changes not yet sent) ----
  const mineRef = useRef<Mine>({ notes: {}, queue: [] });
  const [mineTick, setMineTick] = useState(0);
  const uidRef = useRef<number | null>(null);
  const flushing = useRef<Promise<void> | null>(null);

  // ---- bookmarks ----
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const bookmarksRef = useRef<{ list: Bookmark[]; dirty: boolean }>({ list: [], dirty: false });

  const persist = useCallback((next: Saved) => {
    setSaved(next);
    setJson(SAVED_KEY, next);
  }, []);
  const savedRef = useRef(saved);
  savedRef.current = saved;

  const signOutLocal = useCallback(async () => {
    await setToken(null);
    setTok(null);
    setUser(null);
    setJson('app.user', null);
    uidRef.current = null;
    mineRef.current = { notes: {}, queue: [] };
    setMineTick((t) => t + 1);
    setFriendNotes([]);
    bookmarksRef.current = { list: [], dirty: false };
    setBookmarks([]);
  }, []);

  const rawApi = useMemo(() => createApi(saved.server, token, signOutLocal), [saved.server, token, signOutLocal]);
  // Every call notes whether the server could be reached.
  const api: Api = useCallback(
    async (method, path, body) => {
      try {
        const r = await rawApi(method, path, body);
        setOffline(false);
        return r;
      } catch (e: any) {
        if (e?.status === 0) setOffline(true);
        throw e;
      }
    },
    [rawApi],
  ) as Api;
  const apiRef = useRef(api);
  apiRef.current = api;
  const tokenRef = useRef(token);
  tokenRef.current = token;

  // -------- settings --------
  const settingsNow = () => {
    const out: Settings = { lang: getLang() };
    for (const k of SETTINGS) if (settingsRef.current.values[k] !== undefined) out[k] = settingsRef.current.values[k];
    return out;
  };
  const storeSettings = () => {
    setSettingsState({ ...settingsRef.current.values });
    setJson(SETTINGS_KEY, settingsRef.current);
  };
  const pushSettings = useCallback(() => {
    if (!tokenRef.current) return;
    settingsRef.current.dirty = true;
    setJson(SETTINGS_KEY, settingsRef.current);
    if (settingsTimer.current) clearTimeout(settingsTimer.current);
    settingsTimer.current = setTimeout(() => {
      apiRef
        .current('PUT', '/api/me', { settings: settingsNow() })
        .then(() => {
          settingsRef.current.dirty = false;
          setJson(SETTINGS_KEY, settingsRef.current);
        })
        .catch(() => {});
    }, 800);
  }, []);
  const setSetting = useCallback(
    (key: string, value: unknown) => {
      const values = { ...settingsRef.current.values };
      if (value === undefined) delete values[key];
      else values[key] = value;
      settingsRef.current = { ...settingsRef.current, values };
      storeSettings();
      if (SETTINGS.includes(key)) pushSettings();
    },
    [pushSettings],
  );
  // The account's settings, on this device (from signing in, or the app opening) — unless this device's are newer.
  const applySettings = useCallback(
    (kept: Settings | null | undefined) => {
      if (!kept || settingsRef.current.dirty) {
        pushSettings();
        return;
      }
      const values = { ...settingsRef.current.values };
      for (const k of SETTINGS) {
        if (k in kept) values[k] = kept[k];
        else delete values[k];
      }
      settingsRef.current = { values, dirty: false };
      storeSettings();
      if ((kept.lang === 'zh' || kept.lang === 'en') && kept.lang !== getLang()) {
        applyingLang.current = true;
        setLang(kept.lang);
        applyingLang.current = false;
      }
    },
    [pushSettings],
  );
  // The account's own interface language (undefined: not known yet; null: it has none).
  const accountLang = useRef<string | null | undefined>(undefined);
  // The app's defaults (the owner's settings, from the server): any setting this device hasn't got yet starts from them
  // — and the interface language too, when neither this device nor the account has one (as the web app's fillDefaults).
  const fillDefaults = useCallback((defaults: Settings | null) => {
    if (!defaults) return;
    const lang = defaults.lang;
    if ((lang === 'zh' || lang === 'en') && !accountLang.current)
      hasSavedLang().then((saved) => {
        if (saved || accountLang.current || lang === getLang()) return;
        applyingLang.current = true; // (the device's default, not a choice to keep with the account)
        try {
          setLang(lang);
        } finally {
          applyingLang.current = false;
        }
      });
    const values = { ...settingsRef.current.values };
    let changed = false;
    for (const k of SETTINGS) {
      if (!(k in defaults) || values[k] !== undefined) continue;
      values[k] = defaults[k];
      changed = true;
    }
    if (changed) {
      settingsRef.current = { ...settingsRef.current, values };
      storeSettings();
    }
  }, []);
  // Switching the interface language is kept with the account too.
  useEffect(
    () =>
      onLangChange(() => {
        if (!applyingLang.current) pushSettings();
      }),
    [pushSettings],
  );

  // -------- my notes --------
  const commitMine = () => {
    if (uidRef.current != null) setJson(`mine.${uidRef.current}`, mineRef.current);
    setMineTick((t) => t + 1);
  };
  const loadMine = async (uid: number) => {
    uidRef.current = uid;
    const m = await getJson<Mine>(`mine.${uid}`, { notes: {}, queue: [] });
    mineRef.current = { notes: m.notes || {}, queue: Array.isArray(m.queue) ? m.queue : [] };
    setMineTick((t) => t + 1);
    const f = await getJson<{ notes: Note[] }>(`friendNotes.${uid}`, { notes: [] });
    setFriendNotes(Array.isArray(f.notes) ? f.notes : []);
    const b = await getJson<{ list: Bookmark[]; dirty: boolean }>(`bookmarks.${uid}`, { list: [], dirty: false });
    bookmarksRef.current = { list: Array.isArray(b.list) ? b.list : [], dirty: !!b.dirty };
    setBookmarks(bookmarksRef.current.list);
  };

  // Send what's waiting, in order. Offline (or the server down): stop, and try again later. Rejected (bad data): dropped.
  const flush = useCallback(() => {
    if (flushing.current) return flushing.current;
    if (!tokenRef.current) return Promise.resolve();
    flushing.current = (async () => {
      const m = mineRef.current;
      while (m.queue.length && mineRef.current === m) {
        const { op, id } = m.queue[0];
        try {
          if (op === 'put') {
            const n = m.notes[id];
            if (n) {
              const { author, versionLabel, ...body } = n;
              const { note } = await apiRef.current<{ note: Note }>('PUT', `/api/notes/${id}`, body);
              if (m.notes[id] && (m.notes[id].updatedAt || 0) <= (note.updatedAt || 0)) m.notes[id] = note;
            }
          } else await apiRef.current('DELETE', `/api/notes/${id}`);
        } catch (e: any) {
          if (!e?.status || e.status >= 500 || e.status === 429) throw e;
        }
        m.queue.shift();
        commitMine();
      }
      if (bookmarksRef.current.dirty) {
        await apiRef.current('PUT', '/api/bookmarks', { bookmarks: bookmarksRef.current.list });
        bookmarksRef.current.dirty = false;
        if (uidRef.current != null) setJson(`bookmarks.${uidRef.current}`, bookmarksRef.current);
      }
      if (settingsRef.current.dirty) {
        await apiRef.current('PUT', '/api/me', { settings: settingsNow() });
        settingsRef.current.dirty = false;
        setJson(SETTINGS_KEY, settingsRef.current);
      }
    })().finally(() => {
      flushing.current = null;
    });
    return flushing.current;
  }, []);

  const queueOp = (op: 'put' | 'del', id: string) => {
    const m = mineRef.current;
    m.queue = m.queue.filter((q) => q.id !== id);
    m.queue.push({ op, id });
    commitMine();
    flush().catch(() => {});
  };

  // -------- start --------
  // The saved server, place, settings and token; the account is checked with the server (offline: stay signed in).
  useEffect(() => {
    (async () => {
      const s = await getJson(SAVED_KEY, DEFAULT_SAVED);
      if (FIXED_SERVER) s.server = FIXED_SERVER;
      else if (!s.server) s.server = DEFAULT_SERVER; // (saved before the default was set: empty)
      // Settings (older versions of this app kept the version and text size with the place).
      const kept = await getJson<{ values: Settings; dirty: boolean } | null>(SETTINGS_KEY, null as any);
      settingsRef.current = kept?.values ? { values: kept.values, dirty: !!kept.dirty } : { values: { ...(s.position.version ? { version: s.position.version } : {}) }, dirty: false };
      setSettingsState({ ...settingsRef.current.values });
      setSaved(s);
      const cachedVersions = await getJson<{ list: Version[] | null }>('app.versions', { list: null });
      if (Array.isArray(cachedVersions.list) && cachedVersions.list.length) setVersions(cachedVersions.list);
      const defaults = await getJson<{ settings: Settings | null }>('app.defaultSettings', { settings: null });
      fillDefaults(defaults.settings);
      const t = await getToken();
      if (t && s.server) {
        setTok(t);
        tokenRef.current = t;
        const savedUser = await getJson<{ user: User | null }>('app.user', { user: null });
        try {
          const { user: u } = await createApi(s.server, t)<{ user: User }>('GET', '/api/me');
          accountLang.current = (u.settings?.lang as string) || null;
          await loadMine(u.id);
          setUser(u);
          setJson('app.user', { user: u });
          if (!u.settings && defaults.settings) fillDefaults(defaults.settings);
          applySettings(u.settings);
        } catch (e: any) {
          if (e?.status === 401) {
            await setToken(null);
            setTok(null);
          } else {
            // offline: keep the session (as it was last seen), refresh later
            setOffline(true);
            if (savedUser.user?.id) await loadMine(savedUser.user.id);
            setUser(savedUser.user || { id: 0, username: '', displayName: '' });
          }
        }
      }
      setReady(true);
      if (s.server)
        fetch(`${s.server}/api/default-settings`)
          .then((r) => (r.ok ? r.json() : null))
          .then((r) => {
            if (!r) return;
            setJson('app.defaultSettings', { settings: r.settings });
            fillDefaults(r.settings);
          })
          .catch(() => {});
    })();
  }, []);

  const signIn: AppState['signIn'] = async (serverInput, username, password, register) => {
    const server = normalizeServer(serverInput);
    if (!server) throw new Error('Please enter the server address.');
    const call = createApi(server, null);
    const r = register
      ? await call<{ token: string; user: User }>('POST', '/api/register', { username, password, displayName: register.displayName })
      : await call<{ token: string; user: User }>('POST', '/api/login', { username, password });
    await setToken(r.token);
    accountLang.current = (r.user.settings?.lang as string) || null;
    persist({ ...saved, server });
    chapterCache.current.clear();
    tokenRef.current = r.token;
    setTok(r.token);
    await loadMine(r.user.id);
    setUser(r.user);
    setJson('app.user', { user: r.user });
    applySettings(r.user.settings);
  };

  const signOut = async () => {
    try {
      await api('POST', '/api/logout');
    } catch {
      /* signed out here either way */
    }
    await signOutLocal();
  };

  // -------- notes from the server --------
  const refreshNotes = useCallback(async () => {
    if (!tokenRef.current) return;
    await flush().catch(() => {});
    const [mine, friends] = await Promise.all([
      apiRef.current<{ notes: Note[] }>('GET', '/api/notes'),
      apiRef.current<{ notes: Note[] }>('GET', '/api/friends/notes'),
    ]);
    const m = mineRef.current;
    const pending = new Set(m.queue.map((q) => q.id));
    const next: Record<string, Note> = {};
    for (const n of mine.notes) next[n.id] = n;
    for (const id of pending) {
      if (m.notes[id]) next[id] = m.notes[id];
      else delete next[id];
    }
    m.notes = next;
    commitMine();
    setFriendNotes(friends.notes);
    if (uidRef.current != null) setJson(`friendNotes.${uidRef.current}`, { notes: friends.notes });
  }, [flush]);

  const loadBookmarks = useCallback(async () => {
    if (bookmarksRef.current.dirty) return flush().catch(() => {});
    const r = await apiRef.current<{ bookmarks: Bookmark[] }>('GET', '/api/bookmarks');
    if (bookmarksRef.current.dirty) return;
    bookmarksRef.current = { list: r.bookmarks, dirty: false };
    setBookmarks(r.bookmarks);
    if (uidRef.current != null) setJson(`bookmarks.${uidRef.current}`, bookmarksRef.current);
  }, [flush]);

  // Signed in: the version list (with the person's own Bibles), their notes, friends' notes and bookmarks.
  const loadVersions = useCallback(async () => {
    const r = await apiRef.current<{ versions: Version[] }>('GET', '/api/versions');
    versionsReal.current = true;
    setVersions(r.versions);
    setJson('app.versions', { list: r.versions });
    // The version being read is remembered on the device: one this account doesn't have falls back to the WEB.
    const has = (id: string) => r.versions.some((v) => v.id === id);
    const s = settingsRef.current.values;
    if (typeof s.version === 'string' && !has(s.version)) setSetting('version', 'web');
    if (typeof s.parallel === 'string' && !has(s.parallel)) setSetting('parallel', null);
    return r.versions;
  }, [setSetting]);

  useEffect(() => {
    if (!token || !user) return;
    loadVersions().catch(() => {});
    refreshNotes().catch(() => {});
    loadBookmarks().catch(() => {});
    if (!user.username)
      api<{ user: User }>('GET', '/api/me')
        .then((r) => {
          setUser(r.user);
          setJson('app.user', { user: r.user });
          loadMine(r.user.id).then(() => refreshNotes().catch(() => {}));
          applySettings(r.user.settings);
        })
        .catch(() => {});
  }, [token, user?.id]);

  // Back online (the app coming to the front, the browser's online event, or every half minute while something
  // waits): send what was saved offline, and see friends' new notes.
  useEffect(() => {
    if (!token) return;
    const retry = () => flush().catch(() => {});
    const sub = RNAppState.addEventListener('change', (s) => {
      if (s === 'active') {
        retry();
        refreshNotes().catch(() => {});
      }
    });
    const onOnline = () => {
      retry();
      refreshNotes().catch(() => {});
    };
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.addEventListener('online', onOnline);
    const timer = setInterval(() => {
      if (mineRef.current.queue.length || bookmarksRef.current.dirty || settingsRef.current.dirty) retry();
    }, 30000);
    // Friends' notes, within a minute, while the app is open.
    const friendsTimer = setInterval(() => {
      if (RNAppState.currentState === 'active') refreshNotes().catch(() => {});
    }, 60000);
    return () => {
      sub.remove();
      if (Platform.OS === 'web' && typeof window !== 'undefined') window.removeEventListener('online', onOnline);
      clearInterval(timer);
      clearInterval(friendsTimer);
    };
  }, [token, flush, refreshNotes]);

  const versionInfo = useCallback(
    (id: string): Version =>
      versions.find((v) => v.id === id) ||
      FALLBACK_VERSIONS.find((v) => v.id === id) ||
      // A version not in the list (not loaded yet, or not this account's) never shows its internal id.
      (/^u/.test(id)
        ? { id, short: 'Bible', name: 'Bible', lang: 'en' }
        : { id, short: id.replace(/^[a-z]{2,3}_/i, '').toUpperCase(), name: id, lang: /^(cmn|zho|zh)_/i.test(id) ? 'zh-Hans' : 'en' }),
    [versions],
  );
  const isChinese = useCallback((id: string) => isChineseLang(versionInfo(id).lang), [versionInfo]);

  // A chapter: from the whole book kept on the device if it's there (features/offline: every book of the versions in
  // use is downloaded in the background, so the Bible reads with no connection); else the World English Bible as a
  // whole book (/bible/<book>.json, as the web app), other versions by chapter. Each chapter read is kept too.
  const loadChapter = useCallback(
    (version: string, book: string, chapter: number): Promise<Verse[]> => {
      const memKey = version === 'web' ? `web/${book}` : `${version}/${book}/${chapter}`;
      const keepKey = `${version}/${book}/${chapter}`;
      noteBibleUsed(version).catch(() => {});
      let p = chapterCache.current.get(memKey);
      if (!p) {
        const network = (): Promise<any> =>
          version === 'web'
            ? fetch(`${saved.server}/bible/${book}.json`).then((r) => {
                if (!r.ok) throw Object.assign(new Error(`Couldn't load ${book} (${r.status})`), { status: r.status });
                return r.json().then((chapters: Verse[][]) => { keepBibleBook('web', book, chapters).catch(() => {}); return chapters; });
              })
            : api<{ verses: Verse[] }>('GET', `/api/bible/${encodeURIComponent(version)}/${book}/${chapter}`).then((r) => r.verses);
        p = deviceBook(version, book).then((kept) => {
          if (kept && version === 'web') return kept;
          if (kept?.[chapter - 1]?.length) return kept[chapter - 1];
          return network();
        });
        chapterCache.current.set(memKey, p);
        p.catch(() => chapterCache.current.delete(memKey));
      }
      const got: Promise<Verse[]> = version === 'web' ? p.then((chapters: Verse[][]) => chapters[chapter - 1] || []) : p;
      return got.then(
        (verses) => {
          if (verses.length) keepChapter(keepKey, verses).catch(() => {});
          return verses;
        },
        async (e) => {
          const kept = await keptChapter(keepKey);
          if (kept) return kept;
          throw e;
        },
      );
    },
    [api, saved.server],
  );

  // Whole Bibles kept on the device while the server can be reached: on start, back in front and back online.
  const versionsRef = useRef(versions);
  versionsRef.current = versions;
  useEffect(() => {
    if (!token || !user) return;
    const go = () =>
      keepBiblesOffline({
        server: saved.server,
        api,
        books: (id) => canonOf(versionsRef.current.find((v) => v.id === id)),
        versions: async () => {
          const s = settingsRef.current.values;
          const known = new Set(versionsRef.current.map((v) => v.id));
          const own = versionsRef.current.filter((v) => /^u/.test(v.id)).map((v) => v.id);
          const list = ['web', s.version, s.parallel, ...(await usedBibles()), ...own].filter((v): v is string => typeof v === 'string' && !!v);
          // (only versions this account has, once the server's list is in)
          return versionsReal.current ? list.filter((v) => v === 'web' || known.has(v)) : list.filter((v) => !/^u/.test(v));
        },
      }).catch(() => {});
    const first = setTimeout(go, 4000);
    const sub = RNAppState.addEventListener('change', (st) => { if (st === 'active') go(); });
    const onOnline = () => go();
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.addEventListener('online', onOnline);
    return () => {
      clearTimeout(first);
      sub.remove();
      if (Platform.OS === 'web' && typeof window !== 'undefined') window.removeEventListener('online', onOnline);
    };
  }, [token, user?.id, saved.server, versions]);

  // -------- my notes: changed here at once, sent when possible --------
  const myNotes = useMemo(() => Object.values(mineRef.current.notes), [mineTick]);
  const saveNote = async (n: Note) => {
    const note: Note = { ...n, updatedAt: Date.now() };
    note.createdAt ??= note.updatedAt;
    mineRef.current.notes[note.id] = note;
    queueOp('put', note.id);
    hooks.onNotesChanged?.(note);
    return note;
  };
  const deleteNote = async (id: string) => {
    delete mineRef.current.notes[id];
    queueOp('del', id);
    hooks.onNotesChanged?.(null);
  };

  // -------- bookmarks --------
  const saveBookmarks = (list: Bookmark[]) => {
    bookmarksRef.current = { list, dirty: true };
    setBookmarks(list);
    if (uidRef.current != null) setJson(`bookmarks.${uidRef.current}`, bookmarksRef.current);
    flush().catch(() => {});
  };
  const bookmarkAt = (kind: Bookmark['kind'], book: string, chapter: number) =>
    bookmarks.find((b) => b.kind === kind && b.book === book && b.chapter === chapter);
  const toggleBookmark: AppState['toggleBookmark'] = (place) => {
    const list = bookmarksRef.current.list;
    const had = list.find((b) => b.kind === place.kind && b.book === place.book && b.chapter === place.chapter);
    saveBookmarks(had ? list.filter((b) => b !== had) : [...list, { ...place, id: randomId(), createdAt: Date.now() }]);
    return !had;
  };
  const removeBookmark = (id: string) => saveBookmarks(bookmarksRef.current.list.filter((b) => b.id !== id));

  // -------- the place being read --------
  const version = typeof settings.version === 'string' ? settings.version : DEFAULTS.version;
  const parallelRaw = typeof settings.parallel === 'string' ? settings.parallel : null;
  const position: Position = { ...saved.position, version, verse: (saved.position as Position).verse };
  const setPosition = (p: Partial<Position>) => {
    const { version: v, ...rest } = p;
    if (v !== undefined && v !== version) setSetting('version', v);
    const next = { ...savedRef.current.position, verse: undefined, ...rest };
    delete (next as any).version;
    persist({ ...savedRef.current, position: next });
    if (rest.verse) setArrival({ id: ++arrivals.current, book: next.book, chapter: next.chapter, verse: rest.verse });
  };
  const goTo: AppState['goTo'] = ({ book, chapter, verse, until, version: v, parallel, select }) => {
    if (v !== undefined) setSetting('version', v);
    if (parallel !== undefined) setSetting('parallel', parallel);
    persist({ ...savedRef.current, position: { book, chapter, ...(verse ? { verse } : {}) } as any });
    setArrival({ id: ++arrivals.current, book, chapter, verse, until, select });
  };
  const fontSize = typeof settings.fontSize === 'number' ? settings.fontSize : DEFAULTS.fontSize;

  const value: AppState = {
    ready,
    server: saved.server,
    user,
    api,
    signIn,
    signOut,
    updateUser: (u) => {
      setUser((old) => ({ ...(old || {}), ...u }) as User);
      setJson('app.user', { user: { ...(user || {}), ...u } });
    },
    offline,
    position,
    setPosition,
    goTo,
    arrival,
    prefs: { fontSize },
    setPrefs: (p) => {
      if (p.fontSize != null) setSetting('fontSize', Math.max(FONT_MIN, Math.min(FONT_MAX, p.fontSize)));
    },
    settings,
    setSetting,
    parallel: parallelRaw && parallelRaw !== version ? parallelRaw : null,
    showFriends: settings.showFriends !== false,
    versions,
    versionInfo,
    isChinese,
    loadChapter,
    myNotes,
    friendNotes,
    refreshNotes,
    saveNote,
    deleteNote,
    pendingSync: mineRef.current.queue.length,
    draft,
    setDraft,
    bookmarks,
    bookmarkAt,
    toggleBookmark,
    removeBookmark,
    refreshVersions: loadVersions,
    deleteMyVersion: async (id) => {
      await api('DELETE', `/api/my-versions/${id}`);
      const m = mineRef.current;
      for (const [nid, n] of Object.entries(m.notes)) if (n.version === id) delete m.notes[nid];
      commitMine();
      for (const k of [...chapterCache.current.keys()]) if (k.startsWith(`${id}/`)) chapterCache.current.delete(k);
      forgetBible(id).catch(() => {});
      await loadVersions().catch(() => {});
    },
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
