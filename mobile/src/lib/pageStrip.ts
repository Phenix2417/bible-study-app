// The strip of pages a reader turns like a book's: the page before, this one and the next lie side by side on it, and it
// is moved by the finger and slid by a turn. On phones' native views an Animated value moves it; on the web (and in the
// Android app, which shows the web build) the element itself is moved — no drawing again by React for each frame — and a
// slide is the browser's own animation, run apart from the page's code, so it stays smooth while that is busy.
import { useRef } from 'react';
import { Animated, Easing, Platform } from 'react-native';

const web = Platform.OS === 'web';
type Curve = [number, number, number, number];

export function usePageStrip(start: number) {
  const made = useRef<ReturnType<typeof make> | null>(null);
  if (!made.current) made.current = make(start);
  return made.current;
}

function make(start: number) {
  const value = new Animated.Value(start);
  let at = start;
  let el: HTMLElement | null = null;
  let run: Animation | null = null;
  const put = () => { if (el) el.style.transform = `translate3d(${at}px,0,0)`; };
  return {
    /** The moving view's ref and style. */
    ref: (x: unknown) => { el = web ? (x as HTMLElement | null) : null; put(); },
    style: (web ? { willChange: 'transform' } : { transform: [{ translateX: value }] }) as object,
    /** Where it is now, at once. */
    set(x: number) {
      if (!web) { value.setValue(x); return; }
      run?.cancel();
      run = null;
      at = x;
      put();
    },
    /** Slide there from where it is; `done` when it has arrived. */
    slide(x: number, ms: number, curve: Curve, done?: () => void) {
      if (!web) { Animated.timing(value, { toValue: x, duration: ms, easing: Easing.bezier(...curve), useNativeDriver: true }).start(() => done?.()); return; }
      const from = at;
      run?.cancel();
      run = null;
      at = x;
      put();
      let over = false;
      const end = () => { if (!over) { over = true; done?.(); } };
      if (!el?.animate || from === x) { end(); return; }
      const mine = (run = el.animate([{ transform: `translate3d(${from}px,0,0)` }, { transform: `translate3d(${x}px,0,0)` }], { duration: ms, easing: `cubic-bezier(${curve.join(',')})` }));
      mine.onfinish = end;
      mine.oncancel = () => { over = true; };
      setTimeout(() => { if (run === mine) end(); }, ms + 250); // (a page in the background gets no frames)
    },
  };
}
