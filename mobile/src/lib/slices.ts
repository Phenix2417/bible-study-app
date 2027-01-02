// Long work done a slice at a time, so the app goes on answering: a big chapter (hundreds of thousands of letters) read
// and counted in one go held everything up for a second or more — a book tapped on the shelf seemed stuck there.
// `const s = slices(); … if (s.due()) await s.rest();`: after each ~8 ms of work the browser gets to draw and to take taps.
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const rest = (): Promise<void> => {
  const y = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler?.yield;
  if (y) return y.call((globalThis as any).scheduler);
  return new Promise((r) => {
    if (typeof MessageChannel === 'undefined') { setTimeout(r, 0); return; }
    const c = new MessageChannel();
    c.port1.onmessage = () => { c.port1.close(); r(); };
    c.port2.postMessage(0);
  });
};
export type Slices = { due: () => boolean; rest: () => Promise<void> };
export function slices(ms = 8): Slices {
  let from = now();
  return { due: () => now() - from >= ms, rest: async () => { await rest(); from = now(); } };
}
