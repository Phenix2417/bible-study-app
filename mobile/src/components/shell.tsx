// The app around its screens, as the web app's shell (public/app.js "shell"):
// - RouteMemory: the screen shown (a tab, a conversation, a book, the commentary…) is kept on the device, so opening
//   the app again comes back to it (the web app's saveScreen / restoreScreen);
// - WebApp (web only): the service worker — installable, offline, new versions, files sent in the background
//   (src/lib/pwa.web.ts);
// - (Android) back from the screen's edges does nothing on the main tabs and in the readers (STAY).
import { router, useGlobalSearchParams, usePathname, useSegments } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Platform } from 'react-native';

import { uploadsBusy } from '../features/chat/upload';
import { startPwa } from '../lib/pwa';
import { getValue, setJson } from '../lib/storage';
import { useApp } from '../state/AppState';
import { anyOpen } from './overlay';

const SCREEN_KEY = 'app.screen';
/** The tabs (as their paths), and where each screen inside one goes back up to (for coming back to a saved screen). */
const TAB_PATHS = ['/', '/plan', '/shelf', '/moments', '/chat'];
const parentOf = (path: string) =>
  TAB_PATHS.includes(path) ? path : path === '/notes' ? '/' : path === '/account' ? '/chat' : path.startsWith('/chat/') ? '/chat' : path.startsWith('/library/') ? '/shelf' : path === '/commentary' || path === '/bookmarks' ? '/' : null;
/** Where Android's back does nothing: the tabs (it would leave the app) and a book being read. */
const STAY = /^\/(plan|shelf|moments|chat)?$|^\/library\/(?!add-|bookmarks$|notes$|folder)[^/]+(\/[^/]+)?$/;
// Screens worth coming back to (not the sheets over them: choosing a book, editing a note, a dictionary entry…).
const KEPT = /^\/(notes|shelf|chat|bookmarks|commentary)?$|^\/chat\/[^/]+$|^\/library\/(?!add-bible$)[^/]+(\/[^/]+)?$/;
// Screens that may hold something not saved yet (a reload for a new version waits until they're closed).
const UNSAVED = /^\/(note|picker|versions|library\/add-bible)$/;

/** The address of the screen shown, with its parameters (not those already in the path, like a chat's id). */
function hrefOf(path: string, params: Record<string, string | string[] | undefined>, segments: string[]) {
  const inPath = new Set(segments.map((s) => /^\[\.{0,3}(.+)\]$/.exec(s)?.[1]).filter(Boolean) as string[]);
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (inPath.has(k) || v == null) continue;
    for (const one of Array.isArray(v) ? v : [v]) q.append(k, one);
  }
  const qs = q.toString();
  return qs ? `${path}?${qs}` : path;
}

export function RouteMemory() {
  const { ready, user } = useApp();
  const path = usePathname();
  const params = useGlobalSearchParams();
  const segments = useSegments() as string[];
  const restored = useRef<'no' | 'trying' | 'done'>('no');
  const [settled, setSettled] = useState(false); // (the screen to come back to has been opened: keep each one from now)
  const startPath = useRef(path);

  // Opening the app: back to the screen it was on (opened at the Bible — not when a link opened another screen).
  useEffect(() => {
    if (!ready || !user || restored.current !== 'no') return;
    restored.current = 'trying';
    (async () => {
      const saved = await getValue<{ href: string; path: string } | null>(SCREEN_KEY, null);
      if (saved?.href && saved.path !== '/' && startPath.current === '/' && KEPT.test(saved.path)) {
        const parent = parentOf(saved.path);
        try {
          if (parent && parent !== '/') router.navigate(parent as any);
          if (saved.path !== parent) router.push(saved.href as any);
        } catch {
          /* that screen is gone: stay on the Bible */
        }
      }
      restored.current = 'done';
      setSettled(true);
    })();
  }, [ready, user]);

  // Every screen shown is kept (once the one to come back to has been opened).
  const href = hrefOf(path, params, segments);
  useEffect(() => {
    if (restored.current !== 'done' || !user || !KEPT.test(path)) return;
    setJson(SCREEN_KEY, { href, path });
  }, [href, user, settled]);
  return null;
}

export function WebApp() {
  const path = usePathname();
  const pathRef = useRef(path);
  pathRef.current = path;
  const { user } = useApp();
  const userRef = useRef(user);
  userRef.current = user;

  useEffect(() => {
    startPwa({ canReload: () => !anyOpen() && !uploadsBusy() && !UNSAVED.test(pathRef.current) });
  }, []);

  // No going back (or out of the app) from the screen's edges, as the owner asked ("delete the function that long press
  // the left and right edges to go back or go to android launcher"). The web app's own edge swipes (left: back, right:
  // the next tab) are gone; on phones, Android's back gesture (a swipe in from either edge) is ignored on the main tabs
  // and in the readers — there it only left the app for the launcher, or a book. (Pop-up panels still close with it:
  // a Modal takes the back press before this does.)
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => STAY.test(pathRef.current));
    return () => sub.remove();
  }, []);
  return null;
}
