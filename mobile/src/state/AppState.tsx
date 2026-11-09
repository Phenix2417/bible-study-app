import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { createApi, FIXED_SERVER, normalizeServer, type Api } from '../lib/api';
import { FALLBACK_VERSIONS, isChineseLang, type Note, type Verse, type Version } from '../lib/bible';
import { getJson, getToken, setJson, setToken } from '../lib/storage';

export type User = { id: number; username: string; displayName: string };
export type Position = { book: string; chapter: number; version: string; verse?: number };
export type Prefs = { fontSize: number };
export type Friend = User & { sharing: boolean; sharesWithMe: boolean; unread: number };
export type FriendsPayload = { friends: Friend[]; incoming: User[]; outgoing: User[] };

type Saved = { server: string; position: Position; prefs: Prefs };
const SAVED_KEY = 'app.state';
const DEFAULT_SAVED: Saved = {
  server: FIXED_SERVER || normalizeServer(process.env.EXPO_PUBLIC_API_URL || ''),
  position: { book: 'john', chapter: 1, version: 'web' },
  prefs: { fontSize: 18 },
};

type AppState = {
  ready: boolean;
  server: string;
  user: User | null;
  api: Api;
  signIn: (server: string, username: string, password: string, register?: { displayName: string }) => Promise<void>;
  signOut: () => Promise<void>;
  updateUser: (u: User) => void;

  position: Position;
  setPosition: (p: Partial<Position>) => void;
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => void;

  versions: Version[];
  /** Fetch the version list again (after a Bible is added from an ebook on the shelf). */
  refreshVersions: () => Promise<Version[]>;
  versionInfo: (id: string) => Version;
  isChinese: (versionId: string) => boolean;
  loadChapter: (version: string, book: string, chapter: number) => Promise<Verse[]>;

  myNotes: Note[];
  friendNotes: Note[];
  refreshNotes: () => Promise<void>;
  saveNote: (n: Note) => Promise<Note>;
  deleteNote: (id: string) => Promise<void>;
  /** The note open in the editor (a new draft or one of the person's notes). */
  draft: Note | null;
  setDraft: (n: Note | null) => void;
};

const Ctx = createContext<AppState | null>(null);

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState<Saved>(DEFAULT_SAVED);
  const [token, setTok] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [versions, setVersions] = useState<Version[]>(FALLBACK_VERSIONS);
  const [myNotes, setMyNotes] = useState<Note[]>([]);
  const [friendNotes, setFriendNotes] = useState<Note[]>([]);
  const [draft, setDraft] = useState<Note | null>(null);
  const chapterCache = useRef(new Map<string, Promise<Verse[]>>());

  const persist = useCallback((next: Saved) => {
    setSaved(next);
    setJson(SAVED_KEY, next);
  }, []);

  const signOutLocal = useCallback(async () => {
    await setToken(null);
    setTok(null);
    setUser(null);
    setMyNotes([]);
    setFriendNotes([]);
  }, []);

  const api = useMemo(() => createApi(saved.server, token, signOutLocal), [saved.server, token, signOutLocal]);

  // Start: the saved server, place and token; the account is checked with the server (offline: stay signed in).
  useEffect(() => {
    (async () => {
      const s = await getJson(SAVED_KEY, DEFAULT_SAVED);
      if (FIXED_SERVER) s.server = FIXED_SERVER;
      setSaved(s);
      const t = await getToken();
      if (t && s.server) {
        setTok(t);
        try {
          const { user: u } = await createApi(s.server, t)<{ user: User }>('GET', '/api/me');
          setUser(u);
        } catch (e: any) {
          if (e?.status === 401) {
            await setToken(null);
            setTok(null);
          } else setUser({ id: 0, username: '', displayName: '' }); // offline: keep the session, refresh later
        }
      }
      setReady(true);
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
    persist({ ...saved, server });
    chapterCache.current.clear();
    setTok(r.token);
    setUser(r.user);
  };

  const signOut = async () => {
    try {
      await api('POST', '/api/logout');
    } catch {
      /* signed out here either way */
    }
    await signOutLocal();
  };

  // Signed in: the version list (with the person's own Bibles), their notes and the notes friends share.
  const refreshNotes = useCallback(async () => {
    if (!token) return;
    const [mine, friends] = await Promise.all([
      api<{ notes: Note[] }>('GET', '/api/notes'),
      api<{ notes: Note[] }>('GET', '/api/friends/notes'),
    ]);
    setMyNotes(mine.notes);
    setFriendNotes(friends.notes);
  }, [api, token]);

  useEffect(() => {
    if (!token || !user) return;
    api<{ versions: Version[] }>('GET', '/api/versions').then((r) => setVersions(r.versions)).catch(() => {});
    refreshNotes().catch(() => {});
    if (!user.username) api<{ user: User }>('GET', '/api/me').then((r) => setUser(r.user)).catch(() => {});
  }, [token, user, api, refreshNotes]);

  const refreshVersions = useCallback(async () => {
    const r = await api<{ versions: Version[] }>('GET', '/api/versions');
    setVersions(r.versions);
    return r.versions;
  }, [api]);

  const versionInfo = useCallback(
    (id: string) =>
      versions.find((v) => v.id === id) ||
      FALLBACK_VERSIONS.find((v) => v.id === id) || { id, short: id.replace(/^[a-z]{2,3}_/i, '').toUpperCase(), name: id, lang: /^(cmn|zho|zh)_/i.test(id) ? 'zh-Hans' : 'en' },
    [versions],
  );
  const isChinese = useCallback((id: string) => isChineseLang(versionInfo(id).lang), [versionInfo]);

  // The World English Bible comes as whole books (/bible/<book>.json, as the web app); other versions by chapter.
  const loadChapter = useCallback(
    (version: string, book: string, chapter: number) => {
      const key = version === 'web' ? `web/${book}` : `${version}/${book}/${chapter}`;
      let p = chapterCache.current.get(key) as Promise<any> | undefined;
      if (!p) {
        p =
          version === 'web'
            ? fetch(`${saved.server}/bible/${book}.json`).then((r) => {
                if (!r.ok) throw new Error(`Couldn't load ${book} (${r.status})`);
                return r.json();
              })
            : api<{ verses: Verse[] }>('GET', `/api/bible/${encodeURIComponent(version)}/${book}/${chapter}`).then((r) => r.verses);
        chapterCache.current.set(key, p);
        p.catch(() => chapterCache.current.delete(key));
      }
      return version === 'web' ? p.then((chapters: Verse[][]) => chapters[chapter - 1] || []) : p;
    },
    [api, saved.server],
  );

  const saveNote = async (n: Note) => {
    const { author, versionLabel, ...body } = n;
    const { note } = await api<{ note: Note }>('PUT', `/api/notes/${n.id}`, body);
    setMyNotes((list) => [note, ...list.filter((x) => x.id !== note.id)]);
    return note;
  };

  const deleteNote = async (id: string) => {
    await api('DELETE', `/api/notes/${id}`);
    setMyNotes((list) => list.filter((x) => x.id !== id));
  };

  const value: AppState = {
    ready,
    server: saved.server,
    user,
    api,
    signIn,
    signOut,
    updateUser: setUser,
    position: saved.position,
    setPosition: (p) => persist({ ...saved, position: { ...saved.position, verse: undefined, ...p } }),
    prefs: saved.prefs,
    setPrefs: (p) => persist({ ...saved, prefs: { ...saved.prefs, ...p } }),
    versions,
    refreshVersions,
    versionInfo,
    isChinese,
    loadChapter,
    myNotes,
    friendNotes,
    refreshNotes,
    saveNote,
    deleteNote,
    draft,
    setDraft,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
