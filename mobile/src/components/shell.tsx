// The app around its screens, as the web app's shell (public/app.js "shell"):
// - RouteMemory: the screen shown (a tab, a conversation, a book, the commentary…) is kept on the device, so opening
//   the app again comes back to it (the web app's saveScreen / restoreScreen);
// - WebApp (web only): the service worker — installable, offline, new versions, files sent in the background
//   (src/lib/pwa.web.ts) — and the slides in from the very edges of the screen: from the left, back (up a step: a
//   screen inside a tab to the tab, a tab to the one on its left); from the right, on to the tab on the right.
import { useColors } from '../theme';
import { shell } from '../lib/shell';
import { watchForNewApk } from '../lib/newApk';
import { router, useGlobalSearchParams, usePathname, useSegments } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Platform } from 'react-native';

import { uploadsBusy } from '../features/chat/upload';
import { startPwa } from '../lib/pwa';
import { getValue, setJson } from '../lib/storage';
import { useApp } from '../state/AppState';
import { anyOpen } from './overlay';

const SCREEN_KEY = 'app.screen';

// Android's back does nothing in the app — its edge gesture (a hold or a swipe at either side) and the back button —
// as the owner chose: "long press at the side edges trigger the android system going back gesture … long press do
// nothing at the edges"; Android doesn't tell an app a hold from a swipe, nor let it turn the gesture off. The app's
// own back arrows and ✕ buttons are the way back. (A pop-up panel, a Modal, still closes with it: Android gives the
// Modal the back press first.) The listener is added again after every change of screen, so it's always the last
// added — the one Android asks first, before the navigation's own.
function useNoSystemBack(path: string) {
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let sub: { remove: () => void } | null = null;
    const id = setTimeout(() => { sub = BackHandler.addEventListener('hardwareBackPress', () => true); }, 300);
    return () => { clearTimeout(id); sub?.remove(); };
  }, [path]);
}
/** The tabs, left to right (as their paths), and where each screen inside one goes back up to. */
export const TAB_PATHS = ['/', '/shelf', '/chat'];
const parentOf = (path: string) =>
  TAB_PATHS.includes(path) ? path : path === '/notes' ? '/' : path === '/account' ? '/chat' : path.startsWith('/chat/') ? '/chat' : path.startsWith('/library/') ? '/shelf' : path === '/commentary' || path === '/bookmarks' ? '/' : null;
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
  useNoSystemBack(usePathname());
  const path = usePathname();
  const pathRef = useRef(path);
  pathRef.current = path;
  const { user, server } = useApp();
  const userRef = useRef(user);
  userRef.current = user;
  const serverRef = useRef(server);
  serverRef.current = server;

  // (In the Android shell: the status bar as the phones' dark strip, the bottom bar as the tab bar.)
  const colors = useColors();
  useEffect(() => { shell()?.setBars('#0f1514', colors.card, colors.scheme === 'dark'); }, [colors.card, colors.scheme]);

  useEffect(() => {
    startPwa({ canReload: () => !anyOpen() && !uploadsBusy() && !UNSAVED.test(pathRef.current) });
    watchForNewApk(() => serverRef.current); // (a new APK on our server: offered once a day)
  }, []);

  // Slides in from the very edges (24px), as the web app: from the left, back; from the right, the next tab.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const EDGE = 24;
    let start: { side: 'left' | 'right'; x: number; y: number; time: number } | null = null;
    const down = (e: TouchEvent) => {
      start = null;
      if (e.touches.length !== 1 || !userRef.current) return;
      const t = e.touches[0];
      const side = t.clientX <= EDGE ? 'left' : t.clientX >= window.innerWidth - EDGE ? 'right' : null;
      if (side) start = { side, x: t.clientX, y: t.clientY, time: Date.now() };
    };
    const up = (e: TouchEvent) => {
      if (!start) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      const { side } = start;
      const ok = Math.abs(dx) > 80 && Math.abs(dy) < Math.abs(dx) * 0.5 && Date.now() - start.time < 700;
      start = null;
      if (!ok || anyOpen()) return;
      const p = pathRef.current;
      const tab = TAB_PATHS.indexOf(p);
      if (side === 'left' && dx > 0) {
        if (tab < 0) {
          if (router.canGoBack()) router.back();
          else router.navigate((parentOf(p) || '/') as any);
        } else if (tab > 0) router.navigate(TAB_PATHS[tab - 1] as any);
      }
      if (side === 'right' && dx < 0 && tab >= 0 && tab < TAB_PATHS.length - 1) router.navigate(TAB_PATHS[tab + 1] as any);
    };
    document.addEventListener('touchstart', down, { passive: true });
    document.addEventListener('touchend', up, { passive: true });
    return () => {
      document.removeEventListener('touchstart', down);
      document.removeEventListener('touchend', up);
    };
  }, []);
  return null;
}
