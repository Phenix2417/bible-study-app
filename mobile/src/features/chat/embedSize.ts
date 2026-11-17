// X, Instagram and TikTok posts in chat fit their frame to what they show, so there's no blank space below (as
// public/app.js does for X and Instagram): the embed page says how tall it is in a message to the page around it.
// On the web that's a postMessage to the chat's page; on phones (a WebView, where the embed is the top page) a small
// script in the WebView passes the same messages on, and measures the post itself when it says nothing.

/** Which embeds fit themselves. */
export type Fit = 'x' | 'instagram' | 'tiktok';
export const fitOf = (kind: string): Fit | undefined => (kind === 'x' || kind === 'instagram' || kind === 'tiktok' ? kind : undefined);

/** The sites whose messages are listened to (web). */
export const FIT_ORIGIN = /^https:\/\/(platform\.twitter\.com|www\.instagram\.com|www\.tiktok\.com)$/;

/** The height an embed's message gives (X: twttr.private.resize; Instagram: MEASURE; any other: { height }), or 0. */
export function heightFromMessage(data: unknown): number {
  let d: any = data;
  try {
    if (typeof d === 'string') d = JSON.parse(d);
  } catch {
    return 0;
  }
  if (!d || typeof d !== 'object') return 0;
  const x = d['twttr.embed'];
  let h = 0;
  if (x?.method === 'twttr.private.resize') h = Number(x.params?.[0]?.height);
  else if (d.type === 'MEASURE') h = Number(d.details?.height);
  else if (typeof d.height === 'number') h = d.height;
  return h > 50 && h < 3000 ? Math.ceil(h) : 0;
}

/**
 * The script run in a phone's WebView before the embed page loads: it posts { fit: height } (a post's height) or
 * { fitRatio: h/w } (a TikTok video's shape) to the app.
 */
export const FIT_SCRIPT = `(function () {
  var last = 0, lastR = 0;
  // (The page at the frame's own width: a viewport tag, for a page that has none.)
  function viewport() {
    if (!document.head || document.querySelector('meta[name=viewport]')) return;
    var m = document.createElement('meta'); m.name = 'viewport'; m.content = 'width=device-width, initial-scale=1'; document.head.appendChild(m);
  }
  document.addEventListener('DOMContentLoaded', viewport);
  function post(o) { try { window.ReactNativeWebView.postMessage(JSON.stringify(o)); } catch (e) {} }
  function height(h) { h = Math.ceil(h); if (h > 50 && h < 3000 && Math.abs(h - last) > 1) { last = h; post({ fit: h }); } }
  // What the embed tells the page around it (here it is the top page, so its messages come to itself).
  window.addEventListener('message', function (e) {
    var d = e.data, h = 0;
    try { if (typeof d === 'string') d = JSON.parse(d); } catch (x) { return; }
    if (!d || typeof d !== 'object') return;
    var t = d['twttr.embed'];
    if (t && t.method === 'twttr.private.resize') h = t.params && t.params[0] && t.params[0].height;
    else if (d.type === 'MEASURE') h = d.details && d.details.height;
    if (h) { saidSo = true; height(h); }
  });
  var saidSo = false;
  // Otherwise: how far down the post reaches (not the window's height, which is the frame's own).
  function measure() {
    var v = document.querySelector('video');
    if (location.hostname.indexOf('tiktok.com') >= 0) {
      if (v && v.videoWidth && v.videoHeight) { var r = v.videoHeight / v.videoWidth; if (Math.abs(r - lastR) > 0.01) { lastR = r; post({ fitRatio: r }); } }
      return;
    }
    if (saidSo || !document.body) return;
    var bottom = 0, kids = document.body.children;
    for (var i = 0; i < kids.length; i++) { var b = kids[i].getBoundingClientRect(); if (b.height > 0) bottom = Math.max(bottom, b.bottom + window.scrollY); }
    if (bottom && Math.abs(bottom - window.innerHeight) > 2) height(bottom);
  }
  var n = 0, timer = setInterval(function () { measure(); if (++n > 40) clearInterval(timer); }, 500);
  window.addEventListener('load', measure);
  document.addEventListener('loadedmetadata', measure, true);
})(); true;`;
