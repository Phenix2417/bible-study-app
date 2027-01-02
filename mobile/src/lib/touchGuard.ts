// A finger whose element goes away while it's down (a quick second tap as a page turns: the page under it is taken off)
// ends on that element alone, where nobody listens any more — the app went on waiting for it to lift, and the next tap
// was lost. Then its end is passed on to the page itself, as a touch that was broken off.
export function guardTouches() {
  if (typeof document === 'undefined' || typeof TouchEvent === 'undefined') return;
  document.addEventListener('touchstart', (e) => {
    const el = e.target as HTMLElement | null;
    if (!el?.addEventListener) return;
    const end = (ev: TouchEvent) => {
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
      if (el.isConnected) return;
      document.body.dispatchEvent(new TouchEvent('touchcancel', { bubbles: true, changedTouches: [...ev.changedTouches], touches: [...ev.touches].filter((t) => (t.target as Node).isConnected), targetTouches: [] }));
    };
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
  }, { capture: true, passive: true });
}
