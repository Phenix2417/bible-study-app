// Android's back (a swipe in from either edge, or the back button), as the owner asked in v420: it does what the app's own
// back arrow does. The Android app (shell/, MainActivity.kt) calls window.__bsBack() for each one — not for a finger
// only held at the edge, which does nothing (v411's wish) — and goNow() decides, in this order:
//   1. the panel, menu or question on top closes;
//   2. what's open in the screen itself closes: a selection, the dictionary bubble, the emoji panel, a reply box…
//      (`useBack` / `useScreenBack`: the last one opened goes first);
//   3. the screen's back arrow (every TitleBar says its own here);
//   4. a tab: to the Bible — or, in the Bible opened from somewhere else (a plan's reading, a verse in a chat: `openBible`),
//      back there;
//   5. in the Bible itself: a second one within 2.5 s leaves the app (a swipe that turns pages at the edge mustn't).
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';

type Entry = { run: () => void };
const open: Entry[] = [];
function add(run: () => void) {
  const e = { run };
  open.push(e);
  return () => {
    const i = open.indexOf(e);
    if (i >= 0) open.splice(i, 1);
  };
}

/** While `on`, back does `fn` (for what's drawn over every screen). */
export function useBack(on: boolean, fn: () => void) {
  const now = useRef(fn);
  now.current = fn;
  useEffect(() => (on ? add(() => now.current()) : undefined), [on]);
}
/** While `on` and the screen it's in is the one shown, back does `fn`. */
export function useScreenBack(fn: () => void, on = true) {
  const now = useRef(fn);
  now.current = fn;
  useFocusEffect(useCallback(() => (on ? add(() => now.current()) : undefined), [on]));
}

/** The tabs, and the tab a screen belongs to. */
const TABS = ['/', '/plan', '/shelf', '/moments', '/chat'];
const tabOf = (path: string) => {
  if (path === '/account') return '/chat';
  if (path.startsWith('/library/')) return '/shelf';
  return TABS.find((x) => x !== '/' && (path === x || path.startsWith(`${x}/`))) || '/';
};

const SHEETS = /^\/(note|picker|versions|account)$/; // (screens that are panels over another)

let here = { path: '/', href: '/' }; // (the screen shown: components/shell.tsx says)
let from: { path: string; href: string } | null = null; // where the Bible was opened from
export function nowAt(path: string, href: string) {
  if (path !== '/' && TABS.includes(path)) from = null; // (on another tab since: that's history)
  here = { path, href };
}

/** Show the Bible (its place set before), from a reading, a verse, a note, a bookmark…: back returns there. */
export function openBible() {
  if (here.path !== '/' && !SHEETS.test(here.path)) from = here;
  if (router.canDismiss()) router.dismissTo('/');
  else router.navigate('/');
}

/** A Modal on top (react-native-web's close on Escape, and keep it to themselves): closed, true. */
function closeModal() {
  if (typeof document === 'undefined' || typeof KeyboardEvent === 'undefined') return false;
  let taken = true;
  const reached = () => { taken = false; };
  window.addEventListener('keyup', reached);
  document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', bubbles: true }));
  window.removeEventListener('keyup', reached);
  return taken;
}

let asked = 0;
/** Back, once. False: leave the app (the shell puts it in the background). `sayAgain` tells them a second one leaves. */
export function goNow(signedIn: boolean, sayAgain: () => void): boolean {
  if (closeModal()) return true;
  const top = open[open.length - 1];
  if (top) { top.run(); return true; }
  const { path } = here;
  if (signedIn && path !== '/') {
    if (TABS.includes(path)) router.navigate('/');
    else if (router.canGoBack()) router.back();
    else router.navigate(tabOf(path) as any);
    return true;
  }
  if (signedIn && from) {
    const to = from;
    from = null;
    const tab = tabOf(to.path);
    if (tab !== '/') router.navigate(tab as any);
    if (to.path === '/notes') router.navigate(to.href as any); // (a page beside the tabs)
    else if (to.path !== tab) router.push(to.href as any);
    return true;
  }
  if (Date.now() - asked < 2500) { asked = 0; return false; }
  asked = Date.now();
  sayAgain();
  return true;
}
