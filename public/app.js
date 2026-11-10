// Bible Study — single-page app. No build step, no dependencies.
import { openEbook, openText, parseBibleEpub, parseCommentaryBook, leavesIn, numberOf, ANCHOR_PREFIX } from './epub.js';
import { cleanBookName, cleanBookTitle, isBookName } from './booknames.js';
import { videoOf, embedUrl, LINK_RE as VIDEO_LINK_RE, CARD_SITES, siteOf } from './video.js';
import { t as tr, LANG, setLang, CONTENT_CLASS, ZH_BOOKS } from './i18n.js';

const COLORS = ['yellow', 'green', 'blue', 'pink', 'purple'];
const LONG_PRESS_MS = 400;
const $app = document.getElementById('app');

/* ---------------- tiny DOM helper (always uses textContent, never innerHTML for data) ---------------- */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : (k === 'aria-label' || k === 'title' || k === 'placeholder') ? tr(v) : v);
  }
  // Interface text is shown in the chosen language; content (Bible words, notes, entries, names) never is.
  const content = typeof props?.class === 'string' && CONTENT_CLASS.test(props.class);
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : content ? String(kid) : tr(String(kid)));
  return el;
}
const svg = (d) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  // Line icons are written as SVG markup (constants in this file, never user data).
  if (d.startsWith('<')) { s.classList.add('line-icon'); s.innerHTML = d; return s; }
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', d);
  p.setAttribute('fill', 'currentColor');
  s.append(p);
  return s;
};
// One icon set for the whole app: Lucide (https://lucide.dev, ISC License), drawn on the same 24px grid with the
// same line. Read and Dictionary share Lucide's open book (Dictionary adds a magnifier); Commentary is pages of
// text with a speech bubble, and Edit commentary list the same pages with a pen.
// The same purpose always uses the same icon.
const ICONS = {
  image: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  send: '<path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"/><path d="m21.854 2.147-10.94 10.939"/>',
  message: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  read: '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  notes: '<path d="M15.6 3.9H5.7a1.8 1.8 0 0 0-1.8 1.8v12.6a1.8 1.8 0 0 0 1.8 1.8h12.6a1.8 1.8 0 0 0 1.8-1.8V8.4Z"/><path d="M14.7 3.9v3.6a1.8 1.8 0 0 0 1.8 1.8h3.6"/>', // Lucide sticky-note at 90%, so its closed square isn't heavier than the open icons beside it
  books: '<path d="M2 21h20"/><rect width="5" height="13" x="3" y="5" rx="1"/><rect width="5" height="15" x="8" y="3" rx="1"/><path d="M8 7h5"/><path d="M21.3 16.7c.1.5-.2 1.1-.7 1.2l-2 .5c-.5.1-1.1-.2-1.2-.7L14.2 5.6c-.1-.5.2-1.1.7-1.2l2-.5c.5-.1 1.1.2 1.2.7Z"/>', // a bookshelf (Lucide's library, standing on a shelf)
  addBook: '<path d="M12 7v6"/><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/><path d="M9 10h6"/>',
  friends: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  account: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  personAdd: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" x2="19" y1="8" y2="14"/><line x1="22" x2="16" y1="11" y2="11"/>',
  friendsNotes: '<path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M15 18a3 3 0 1 0-6 0"/><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><circle cx="12" cy="13" r="2"/>',
  commentaryBooks: '<path d="M3.5 8v11a3 3 0 0 0 3 3H16"/><path d="M11.5 3H9a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-4.5"/><path d="M10.5 12h1.5M10.5 15.5h6"/><path d="M13.5 4.5A1.5 1.5 0 0 1 15 3h5.5A1.5 1.5 0 0 1 22 4.5v4a1.5 1.5 0 0 1-1.5 1.5H18l-2.5 2.5V10H15a1.5 1.5 0 0 1-1.5-1.5z"/><path d="M16.5 6.5h3"/>', // pages of text with a speech bubble
  editShelf: '<path d="M3.5 8v11a3 3 0 0 0 3 3H16"/><path d="M12 3H9a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-5"/><path d="M10.5 15.5h6"/><path d="M21.4 6.6a1 1 0 0 0-3-3l-4.5 4.5a2 2 0 0 0-.5.9l-.8 2.9a.5.5 0 0 0 .6.6l2.9-.8a2 2 0 0 0 .8-.5z"/>', // the same pages with a pen
  noteLink: '<path d="M20.1 8.4 15.6 3.9H5.7a1.8 1.8 0 0 0-1.8 1.8v12.6a1.8 1.8 0 0 0 1.8 1.8h5.8"/><path d="M20.1 8.4v3.1"/><path d="M14.7 3.9v3.6a1.8 1.8 0 0 0 1.8 1.8h3.6"/><g transform="translate(12.6 12.6) scale(.5)" stroke-width="3.5"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></g>', // the note with Lucide's link in its corner: a note that links to the quoted commentary
  versions: '<path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>', // Lucide languages: Bible versions
  parallel: '<rect width="18" height="7" x="3" y="3" rx="1.5"/><rect width="18" height="7" x="3" y="14" rx="1.5"/>', // two versions, one above the other
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  dictionary: '<path d="M12 21V7"/><circle cx="17" cy="10" r="3"/><path d="m19.2 12.2 2.8 2.8"/><path d="M22 6V4a1 1 0 0 0-1-1h-5a4 4 0 0 0-4 4 4 4 0 0 0-4-4H3a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h6a3 3 0 0 1 3 3 3 3 0 0 1 3-3h6a1 1 0 0 0 1-1v-1.3"/>',
  pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
  contents: '<path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M3 6h.01"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M8 6h13"/>',
  back: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12"/><path d="M11 11.5v-2a1.5 1.5 0 0 1 3 0V12"/><path d="M14 10.5a1.5 1.5 0 0 1 3 0V12"/><path d="M17 11.5a1.5 1.5 0 0 1 3 0V16a6 6 0 0 1-6 6h-2a6 6 0 0 1-5-2.7L4.3 15a1.5 1.5 0 0 1 2.4-1.8L8 15"/>',
  bookmark: '<path d="M6 3h12v18l-6-4.5L6 21z"/>',
  bookmarks: '<path d="M9 3h11v15l-5.5-4L9 18z"/><path d="M5 7v14l5-3.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5h.01"/>',
  flowDown: '<path d="M6 4v16"/><path d="m3 17 3 3 3-3"/><path d="M18 4v16"/><path d="m15 17 3 3 3-3"/>',
  flowAcross: '<path d="M4 6h16"/><path d="m17 3 3 3-3 3"/><path d="M4 18h16"/><path d="m17 15 3 3-3 3"/>',
  enlarge: '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>',
  shrink: '<path d="M4 14h6v6"/><path d="M20 10h-6V4"/><path d="M14 10l7-7"/><path d="M3 21l7-7"/>',
  phone: '<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>',
  mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>',
  video: '<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  pause: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
  flipCamera: '<path d="M11 19H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/><path d="M13 5h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-5"/><circle cx="12" cy="12" r="3"/><path d="m18 22-3-3 3-3"/><path d="m6 2 3 3-3 3"/>',
  forward: '<polyline points="15 17 20 12 15 7"/><path d="M4 18v-2a4 4 0 0 1 4-4h12"/>',
  quote: '<path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/><path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  sliders: '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
  serifAa: '<path d="M21 14h-5"/><path d="M16 16v-3.5a2.5 2.5 0 0 1 5 0V16"/><path d="M4.5 13h6"/><path d="m3 16 4.5-9 4.5 9"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  speaker: '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/>',
  arrowUp: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  sort: '<path d="M7 4v16"/><path d="m3 16 4 4 4-4"/><path d="M17 20V4"/><path d="m13 8 4-4 4 4"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  arrowDown: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  grip: '<circle cx="9" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="19" r="1"/>',
};

/* ---------------- storage ---------------- */
// (A setting changed here is kept with the account too: see SETTINGS.)
const store = {
  get(key, fallback) { try { const v = localStorage.getItem('bs.' + key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(key, v) { try { localStorage.setItem('bs.' + key, JSON.stringify(v)); } catch { /* full or blocked */ } if (SETTINGS.includes(key)) saveSettings(); },
  del(key) { try { localStorage.removeItem('bs.' + key); } catch { /* ignore */ } if (SETTINGS.includes(key)) saveSettings(); },
};

// The app's settings, kept with the person's account (and the interface language with them), so every device they
// sign in on starts from the same ones. The first time (none kept yet), this device's become the account's.
// A change made offline is kept here as not yet sent ('settingsDirty'), and sent the next time the app opens.
const SETTINGS = ['version', 'parallel', 'fontSize', 'markWords', 'showFriends', 'shelfSort', 'dictSources', 'commentary'];
let settingsTimer = null;
function settingsNow() {
  const out = { lang: LANG };
  for (const k of SETTINGS) { const v = store.get(k, undefined); if (v !== undefined) out[k] = v; }
  return out;
}
function saveSettings() {
  if (!state?.auth) return;
  try { localStorage.setItem('bs.settingsDirty', 'true'); } catch { /* blocked */ }
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(() => api('PUT', '/api/me', { settings: settingsNow() })
    .then(() => { try { localStorage.removeItem('bs.settingsDirty'); } catch { /* blocked */ } }).catch(() => {}), 800);
}
// The account's settings, on this device (from signing in, or the app opening). Says whether any changed.
function applySettings(kept) {
  if (!kept || store.get('settingsDirty', false)) { saveSettings(); return false; } // (none kept yet, or this device's are newer)
  let changed = false;
  for (const k of SETTINGS) {
    const now = localStorage.getItem('bs.' + k), next = k in kept ? JSON.stringify(kept[k]) : null;
    if (now === next) continue;
    try { if (next == null) localStorage.removeItem('bs.' + k); else localStorage.setItem('bs.' + k, next); } catch { /* blocked */ }
    changed = true;
  }
  settingsToState();
  if ((kept.lang === 'zh' || kept.lang === 'en') && kept.lang !== LANG) { setLang(kept.lang); localizeBooks(); changed = true; }
  return changed;
}
function settingsToState() {
  Object.assign(state, { version: store.get('version', 'web'), parallel: store.get('parallel', null), fontSize: store.get('fontSize', 22),
    markWords: store.get('markWords', true), showFriends: store.get('showFriends', true) });
}
// The app's defaults (the owner's settings, from the server): any setting this device hasn't got yet starts from them —
// those last fetched straight away, then the server's (redrawing if they changed anything). Says whether any changed.
function fillDefaults(defaults) {
  if (!defaults || state.auth?.user?.settings) return false; // (an account's own settings come first)
  let changed = false;
  for (const k of SETTINGS) {
    if (!(k in defaults) || localStorage.getItem('bs.' + k) != null) continue;
    try { localStorage.setItem('bs.' + k, JSON.stringify(defaults[k])); changed = true; } catch { /* blocked */ }
  }
  if (changed) settingsToState();
  let langSaved = null;
  try { langSaved = localStorage.getItem('bs.lang'); } catch { /* blocked */ }
  if (langSaved == null && (defaults.lang === 'zh' || defaults.lang === 'en')) { setLang(defaults.lang); localizeBooks(); changed = true; }
  return changed;
}
function loadDefaults() {
  fillDefaults(store.get('defaultSettings', null));
  fetch('/api/default-settings').then((r) => (r.ok ? r.json() : null)).then((r) => {
    if (!r) return;
    try { localStorage.setItem('bs.defaultSettings', JSON.stringify(r.settings)); } catch { /* blocked */ }
    if (fillDefaults(r.settings)) { if (state.auth) render(); else renderAuth(lastAuthMode); }
  }).catch(() => {});
}

function newId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

/* ---------------- state ---------------- */
const state = {
  auth: store.get('auth', null), // {token, user}
  tab: 'read',
  books: null,
  pos: store.get('pos', { book: 'john', chapter: 1 }),
  version: store.get('version', 'web'), // Bible version being read; notes remember the version they were made in
  parallel: store.get('parallel', null), // a second version shown under each verse (reading only), or null
  versions: store.get('versions', null),
  showFriends: store.get('showFriends', true),
  markWords: store.get('markWords', true), // colour words with a Bible dictionary entry / Wikipedia article
  fontSize: store.get('fontSize', 22),
  notesTab: 'mine',
  mine: { notes: {}, queue: [] }, // my notes + pending sync ops
  friendNotes: [], // for the current chapter
  friendsFeed: store.get('friendsFeed', []),
  chats: store.get('chats', null), // conversations: { chats, incoming, outgoing }
  friends: store.get('friends', null),
  friendsError: false,
  notesError: false,
  selection: null, // {start:{v,w}, end:{v,w}}
};
const uid = () => state.auth?.user.id;
// Display names can be in any language; @username is the ASCII handle used to add friends.
const dn = (u) => u?.displayName || u?.username || 'Someone';
const firstChar = (s) => (Array.from(s)[0] || '?').toUpperCase();
const mineKey = () => `mine.${uid()}`;
const loadMine = () => { state.mine = store.get(mineKey(), { notes: {}, queue: [] }); };
const saveMine = () => store.set(mineKey(), state.mine);

/* ---------------- API ---------------- */
class OfflineError extends Error {}
async function api(method, path, body) {
  const local = await localLibrary(method, path, body);
  if (local) { const data = await local.json(); if (!local.ok) throw new Error(data.error); return data; }
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(state.auth ? { Authorization: `Bearer ${state.auth.token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw new OfflineError('You seem to be offline.'); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && state.auth && !path.startsWith('/api/login')) { signOut(true); throw new Error(data.error || 'Signed out'); }
  if (!res.ok) { const e = new Error(data.error || `Request failed (${res.status})`); e.status = res.status; throw e; }
  return data;
}

/* ---------------- sync of my notes ---------------- */
let flushing = null;
function queueOp(op, id) {
  state.mine.queue = state.mine.queue.filter((q) => q.id !== id);
  state.mine.queue.push({ op, id });
  saveMine();
  flush().catch(() => {});
}
function flush() {
  if (flushing) return flushing;
  flushing = (async () => {
    while (state.mine.queue.length) {
      const { op, id } = state.mine.queue[0];
      try {
        if (op === 'put') {
          const n = state.mine.notes[id];
          if (n) {
            const { note } = await api('PUT', `/api/notes/${id}`, n);
            if (state.mine.notes[id] && state.mine.notes[id].updatedAt <= note.updatedAt) state.mine.notes[id] = note;
          }
        } else await api('DELETE', `/api/notes/${id}`);
      } catch (e) {
        if (e instanceof OfflineError || !e.status || e.status >= 500 || e.status === 429) throw e;
        // Rejected by the server (bad data): drop the op so the queue doesn't jam.
      }
      state.mine.queue.shift();
      saveMine();
    }
  })().finally(() => { flushing = null; });
  return flushing;
}
async function refreshMine() {
  try {
    await flush();
    const { notes } = await api('GET', '/api/notes');
    const pending = new Set(state.mine.queue.map((q) => q.id));
    const next = {};
    for (const n of notes) next[n.id] = n;
    for (const id of pending) { if (state.mine.notes[id]) next[id] = state.mine.notes[id]; else delete next[id]; }
    state.mine.notes = next;
    saveMine();
    state.notesError = false;
  } catch { state.notesError = true; }
}
function saveNote(n) {
  n.updatedAt = Date.now();
  n.createdAt ??= n.updatedAt;
  state.mine.notes[n.id] = n;
  queueOp('put', n.id);
}
function deleteNote(id) {
  delete state.mine.notes[id];
  queueOp('del', id);
}

/* ---------------- friends ---------------- */
async function refreshFriends() {
  try {
    state.friends = await api('GET', '/api/friends');
    store.set('friends', state.friends);
    state.friendsError = false;
  } catch { state.friendsError = true; }
}
async function refreshChapterFriendNotes() {
  const { book, chapter } = state.pos;
  const key = `fn.${uid()}.${book}.${chapter}`;
  state.friendNotes = store.get(key, []);
  if (!state.showFriends) return;
  try {
    const { notes } = await api('GET', `/api/friends/notes?book=${book}&chapter=${chapter}`);
    if (state.pos.book !== book || state.pos.chapter !== chapter) return;
    state.friendNotes = notes;
    store.set(key, notes);
  } catch { /* keep saved copy */ }
}
async function refreshFeed() {
  try {
    const { notes } = await api('GET', '/api/friends/notes');
    state.friendsFeed = notes;
    store.set('friendsFeed', notes);
    return true;
  } catch { return false; }
}

/* ---------------- Bible text ---------------- */
const bookCache = new Map();
async function loadBooks() {
  if (state.books) return state.books;
  state.books = store.get('books', null);
  if (!state.books) {
    const res = await fetch('/api/books');
    state.books = (await res.json()).books;
    store.set('books', state.books);
  }
  localizeBooks();
  return state.books;
}
// Book names in the interface language (b.name); b.enName keeps the English name, which notes' quote links use.
function localizeBooks() {
  state.books?.forEach((b, i) => { b.enName ??= b.name; b.name = LANG === 'zh' && ZH_BOOKS[i] ? ZH_BOOKS[i] : b.enName; });
}
async function loadBook(id) {
  if (!bookCache.has(id)) {
    const p = fetch(`/bible/${id}.json`).then((r) => { if (!r.ok) throw new Error('missing'); return r.json(); });
    bookCache.set(id, p);
    p.catch(() => bookCache.delete(id));
  }
  return bookCache.get(id);
}
// The Bible versions on offer (the server's list, remembered for offline use).
// The built-in versions (as the server lists them), so their names show even before the list has loaded.
const FALLBACK_VERSIONS = [
  { id: 'web', short: 'WEB', name: 'World English Bible', year: 2000, lang: 'en', credit: 'World English Bible (public domain)' },
  { id: 'BSB', short: 'BSB', name: 'Berean Standard Bible', year: 2016, lang: 'en' },
  { id: 'eng_kjv', short: 'KJV', name: 'King James Version', year: 1611, lang: 'en' },
  { id: 'eng_net', short: 'NET', name: 'NET Bible', year: 2005, lang: 'en' },
  { id: 'eng_asv', short: 'ASV', name: 'American Standard Version', year: 1901, lang: 'en' },
  { id: 'cmn_cu1', short: '和合本', name: '新标点和合本（简体）', year: 1988, lang: 'zh-Hans' },
  { id: 'cmn_cuv', short: '和合本(繁)', name: '新標點和合本（繁體）', year: 1988, lang: 'zh-Hant' },
  { id: 'cmn_cbs', short: '当代译本', name: '圣经当代译本（简体）', year: 2011, lang: 'zh-Hans' },
];
// When a translation was first published, for the person's own Bibles (by their short name).
const VERSION_YEARS = { ESV: 2001, NIV: 1978, NASB: 1971, NKJV: 1982, CSB: 2017, NLT: 1996, NRSV: 1989, RSV: 1952, KJV: 1611, AMP: 1965, MSG: 2002,
  和合本: 1919, 新译本: 1992, 当代译本: 1979, 思高本: 1968 };
const versionYear = (v) => v?.year || (v?.mine ? VERSION_YEARS[v.short] : null) || null;
let versionsAsked = 0, versionsLatest = null;
function loadVersions() { return (versionsLatest = fetchVersions(++versionsAsked)); }
async function fetchVersions(asked) {
  try {
    // (Only the latest answer counts: an older one, asked for before a Bible was added, would undo choosing it.)
    const { versions } = await api('GET', '/api/versions');
    if (asked !== versionsAsked) return versionsLatest;
    state.versions = versions; store.set('versions', state.versions);
    // The version being read is remembered on the phone, not per account: one this account doesn't have (another
    // account's own Bible, or one deleted) falls back to the World English Bible.
    const has = (id) => state.versions.some((v) => v.id === id);
    if (!has(state.version)) { state.version = 'web'; store.set('version', 'web'); if (state.tab === 'read') renderReader(); }
    if (state.parallel && !has(state.parallel)) { state.parallel = null; store.set('parallel', null); if (state.tab === 'read') renderReader(); }
    // The names may have been shown before the list arrived: show them as listed.
    const label = document.querySelector('.r-version');
    if (label) label.textContent = versionsLabel();
    const running = state.tab === 'read' && document.querySelector('.b-running'); // (and the line at the top)
    if (running) running.textContent = running.textContent.replace(/ · [^·]*$/, ` · ${versionsLabel()}`);
  } catch { /* keep the saved list */ }
  return state.versions || FALLBACK_VERSIONS;
}
// The Bible versions being read, as named everywhere (the header, the line at the top): "KJV", or "KJV + ASV" side by side.
const versionsLabel = () => (state.parallel && state.parallel !== state.version ? `${versionInfo().short} + ${versionInfo(state.parallel).short}` : versionInfo().short);
// A version not in the list (not loaded yet, or not this account's) never shows its internal id.
const versionInfo = (id = state.version) => (state.versions || []).find((v) => v.id === id) || FALLBACK_VERSIONS.find((v) => v.id === id)
  || (/^u/.test(id) ? { id, short: tr('Bible'), name: tr('Bible'), lang: 'en' }
    : { id, short: String(id).replace(/^[a-z]{2,3}_/i, '').toUpperCase(), name: id, lang: /^(cmn|zho|zh)_/i.test(id) ? 'zh-Hans' : 'en' });
const isChineseVersion = (id = state.version) => /^zh/.test(versionInfo(id).lang || '');
// A chapter's verses ([[text, para?], ...]) in a version: the built-in World English Bible, or fetched (and kept by the server).
const chapterCache = new Map();
const chapterCacheClear = (version) => { for (const k of [...chapterCache.keys()]) if (k.startsWith(`${version}/`)) chapterCache.delete(k); };
async function loadChapter(book, chapter, version = state.version) {
  if (version === 'web') return (await loadBook(book))[chapter - 1] || [];
  const key = `${version}/${book}/${chapter}`;
  if (!chapterCache.has(key)) {
    const p = (async () => {
      let res;
      try { res = await fetch(`/api/bible/${encodeURIComponent(version)}/${book}/${chapter}`, { headers: state.auth ? { Authorization: `Bearer ${state.auth.token}` } : {} }); } catch { throw new OfflineError('You seem to be offline.'); }
      if (!res.ok) { const e = new Error((await res.json().catch(() => ({}))).error || `Request failed (${res.status})`); e.status = res.status; throw e; }
      return (await res.json()).verses;
    })();
    chapterCache.set(key, p);
    p.catch(() => chapterCache.delete(key));
  }
  return chapterCache.get(key);
}
// The words of a verse as the reader counts them: by spaces, or one Chinese character at a time.
function verseTokens(text, version = state.version) {
  if (!isChineseVersion(version)) return splitWords(text).map((t, i, a) => ({ t, gap: i < a.length - 1 ? ' ' : '' }));
  const out = [];
  for (const [tok] of String(text).matchAll(/\s+|[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]|[^\s\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]+/g)) {
    if (/^\s/.test(tok)) { if (out.length) out[out.length - 1].gap = ' '; } else out.push({ t: tok, gap: '' });
  }
  return out;
}
const verseWords = (text, version) => verseTokens(text, version).map((x) => x.t);

const bookName = (id) => state.books?.find((b) => b.id === id)?.name || id;
const enBookName = (id) => { const b = state.books?.find((x) => x.id === id); return b?.enName || b?.name || id; };
// In the Bible reader, a book is named in the language of the translation being read (KJV: "2 Kings", 和合本: 列王纪下),
// whatever the interface's language.
const textBookName = (id, version = state.version) => {
  const i = state.books?.findIndex((x) => x.id === id) ?? -1;
  return isChineseVersion(version) && ZH_BOOKS[i] ? ZH_BOOKS[i] : enBookName(id);
};
const splitWords = (t) => t.split(/\s+/).filter(Boolean);

function ref(n) {
  if (n.lib || n.libBook) { // a note in one of the person's own books (or a friend's note in theirs)
    const t = lib.books?.find((x) => x.id === n.lib)?.title || n.libBook?.title || lib.current?.title || 'Book';
    const bk = lib.books?.find((x) => x.id === n.lib) || (lib.current?.id === n.lib ? lib.current : null);
    const ch = (bk?.format || n.libBook?.format) === 'pdf' ? pageLabel(n.page || lib.pageOf?.get(n.lib)?.(n.chapter + 1) || n.chapter + 1) : lib.opened.get(n.lib)?.chapterTitle(n.chapter);
    return ch && ch !== t ? `${t} · ${ch}` : t;
  }
  const b = bookName(n.book);
  if (n.start.verse === n.end.verse) return `${b} ${n.chapter}:${n.start.verse}`;
  return `${b} ${n.chapter}:${n.start.verse}–${n.end.verse}`;
}

// A note's title: its reference, plus the Bible version when it isn't the World English Bible.
const noteRef = (n) => {
  if (n.lib) return ref(n);
  const names = [n.version && (n.version !== 'web' || n.alt) ? n.versionLabel || versionInfo(n.version).short : null, n.alt ? n.alt.label || versionInfo(n.alt.version).short : null].filter(Boolean);
  return names.length ? `${ref(n)} · ${names.join(' + ')}` : ref(n);
};

/* ---------------- shared UI ---------------- */
// A small info bubble attached to an element (for long presses). Returns { set(text) } to update it.
let tipEl = null, tipTimer = null;
function hideTip() { clearTimeout(tipTimer); tipEl?.remove(); tipEl = null; }
document.addEventListener('pointerdown', (e) => { if (tipEl && !tipEl.contains(e.target)) hideTip(); }, true);
function tipAt(anchor, text) {
  hideTip();
  const tip = h('div', { class: 'tip', role: 'status' }, text);
  document.body.append(tip);
  tipEl = tip;
  const place = () => {
    const r = anchor.getBoundingClientRect(), w = tip.offsetWidth, hgt = tip.offsetHeight, gap = 8;
    const vh = window.innerHeight;
    // Above the element (below if there's no room), as any pop-up; by the side bar, to its left.
    if (!anchor.closest('.side-dock')) { tip.dataset.side = placePopup(tip, { x: r.left + r.width / 2, top: r.top, bottom: r.bottom, gap }) ? 'below' : 'above'; return; }
    const left = Math.max(8, r.left - w - gap), top = Math.max(8, Math.min(r.top + r.height / 2 - hgt / 2, vh - hgt - 8));
    Object.assign(tip.style, { left: `${left}px`, top: `${top}px` });
    tip.dataset.side = 'left';
    tip.style.setProperty('--arrow-y', `${Math.max(10, Math.min(r.top + r.height / 2 - top, hgt - 10))}px`);
  };
  place();
  const restart = () => { clearTimeout(tipTimer); tipTimer = setTimeout(hideTip, 3000); };
  restart();
  return { set(t) { if (tipEl !== tip) return; tip.textContent = t; place(); restart(); } };
}

let toastTimer;
function toast(msg) {
  document.querySelector('.toast')?.remove();
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), 2800);
}

// A notice sliding down from the top, on whatever page is open: an upload finished. A tap does `onTap` (e.g. opens
// where the file went); it goes after a few seconds, or when swiped up. Several stack.
// The loading circle in the middle of the screen, for anything slow to come: a book opening, a chapter, a file. There is
// only one: loading() asks for it and returns stop(); it stays up (without starting over) while anything still waits,
// fading in only after a moment so a quick load shows nothing.
const spinner = { waiting: 0, el: null };
function loading() {
  if (!spinner.waiting++) {
    spinner.el = h('div', { class: 'page-loading', role: 'status', 'aria-label': tr('Loading…') }, h('span', { class: 'spinner' }));
    document.body.append(spinner.el);
  }
  let done = false;
  return () => { if (done) return; done = true; if (!--spinner.waiting) { spinner.el.remove(); spinner.el = null; } };
}
function notifyTop({ title, body = '', icon = ICONS.check, onTap = null }) {
  let box = document.querySelector('.top-notes');
  if (!box) { box = h('div', { class: 'top-notes', 'aria-live': 'polite' }); document.body.append(box); }
  const note = h('div', { class: 'top-note', role: 'status' },
    h('span', { class: 'top-note-icon' }, svg(icon)),
    h('span', { class: 'top-note-main' }, h('span', { class: 'top-note-title file-name' }, title), body ? h('span', { class: 'top-note-body' }, body) : null));
  const hide = () => { if (!note.isConnected) return; note.classList.add('out'); setTimeout(() => note.remove(), 250); };
  let y0 = null, moved = false;
  note.addEventListener('pointerdown', (e) => { y0 = e.clientY; moved = false; });
  note.addEventListener('pointermove', (e) => { if (y0 != null && y0 - e.clientY > 6) { moved = true; note.style.transform = `translateY(${Math.min(0, e.clientY - y0)}px)`; } });
  note.addEventListener('pointerup', (e) => { if (y0 != null && y0 - e.clientY > 30) hide(); else note.style.transform = ''; y0 = null; });
  note.addEventListener('click', () => { if (moved) return; hide(); onTap?.(); });
  box.prepend(note);
  while (box.children.length > 3) box.lastElementChild.remove();
  setTimeout(hide, 5000);
}

const openSheets = new Map(); // label -> close(); a sheet is never stacked on a copy of itself
// Slide a sheet down to close it: from its top bar at any time, or from anywhere once it's scrolled to the top.
function enableSwipeToClose(sheet, scrim, close) {
  let g = null;
  const scrolledInside = (el) => { for (; el && el !== sheet; el = el.parentElement) if (el.scrollTop > 0) return true; return sheet.scrollTop > 0; };
  const start = (y, target) => {
    const onBar = y - sheet.getBoundingClientRect().top < 40;
    // (Not from a row that's dragged to reorder: that moves the row, not the sheet.)
    g = { y, t: performance.now(), dy: 0, onBar, ok: onBar || (!scrolledInside(target) && !target?.closest?.('.draggable')), dragging: false };
  };
  const move = (y) => {
    if (!g || !g.ok) return false;
    if (sheet.querySelector('.dragging')) { g.ok = false; sheet.style.transform = ''; scrim.style.backgroundColor = ''; return false; }
    g.dy = y - g.y;
    if (!g.dragging) { if (g.dy < 8) return false; g.dragging = true; sheet.style.transition = 'none'; }
    const d = Math.max(0, g.dy);
    sheet.style.transform = `translateY(${d}px)`;
    scrim.style.backgroundColor = `color-mix(in srgb, var(--scrim) ${Math.max(0, 100 - d / 4)}%, transparent)`;
    return true;
  };
  const end = () => {
    if (!g?.dragging) { g = null; return; }
    const fast = g.dy / Math.max(1, performance.now() - g.t) > 0.6;
    const far = g.dy > Math.min(140, sheet.offsetHeight * 0.3);
    sheet.style.transition = 'transform .2s ease';
    if (fast || far) { sheet.style.transform = 'translateY(100%)'; setTimeout(close, 180); }
    else { sheet.style.transform = ''; scrim.style.backgroundColor = ''; }
    g = null;
  };
  sheet.addEventListener('touchstart', (e) => start(e.touches[0].clientY, e.target), { passive: true });
  sheet.addEventListener('touchmove', (e) => { if (move(e.touches[0].clientY)) e.preventDefault(); }, { passive: false });
  sheet.addEventListener('touchend', end);
  sheet.addEventListener('touchcancel', end);
  // With a mouse: drag the top bar.
  sheet.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.clientY - sheet.getBoundingClientRect().top >= 40) return;
    start(e.clientY, e.target);
    const mm = (ev) => move(ev.clientY);
    const up = () => { end(); window.removeEventListener('pointermove', mm); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', mm); window.addEventListener('pointerup', up);
  });
}

// Escape closes it (unless something matching `over` is open on top of it, which closes first). Call what it returns
// when it closes, to stop listening. (Every sheet, menu, full-screen view and page.)
function escapeCloses(close, over = null) {
  const onKey = (e) => { if (e.key === 'Escape' && !(over && document.querySelector(over))) close(); };
  document.addEventListener('keydown', onKey);
  return () => document.removeEventListener('keydown', onKey);
}
function openSheet(build, { label, onClose } = {}) {
  const key = label || 'Dialog';
  openSheets.get(key)?.();
  const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': key });
  const scrim = h('div', { class: 'scrim' }, sheet);
  const close = () => {
    if (!scrim.isConnected) return;
    if (document.querySelector('.more-menu') && sheet.querySelector('.more-btn[aria-expanded="true"]')) closeMenu(); // its menu goes with it
    scrim.remove(); stopEscape();
    onClose?.();
    if (openSheets.get(key) === close) openSheets.delete(key);
  };
  openSheets.set(key, close);
  scrim.addEventListener('click', (e) => { if (e.target === scrim) close(); });
  const stopEscape = escapeCloses(close);
  sheet.append(...[build(close)].flat().filter((x) => x != null && x !== false));
  enableSwipeToClose(sheet, scrim, close);
  document.body.append(scrim);
  sheet.querySelector('[autofocus]')?.focus();
  return close;
}

function swatchRow(selected, onPick) {
  const row = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Highlight color' });
  for (const c of COLORS) {
    row.append(h('button', {
      class: 'swatch', type: 'button', 'aria-label': c, 'aria-pressed': String(c === selected), dataset: { c },
      onclick: () => { row.querySelectorAll('.swatch').forEach((s) => s.setAttribute('aria-pressed', String(s.dataset.c === c))); onPick(c); },
    }));
  }
  return row;
}

// "Today, 2:41 PM", "Nov 6, 2:41 PM" this year, "Nov 6, 2025" before; "Edited …" once changed after it was made.
// When a note was made (or last edited, if that was later): the time it shows.
const noteEdited = (n) => !!(n.updatedAt && n.createdAt && n.updatedAt - n.createdAt > 60000);
const noteStamp = (n) => (noteEdited(n) ? n.updatedAt : n.createdAt) || n.updatedAt || 0;
const newestFirst = (x, y) => (y.createdAt || y.updatedAt || 0) - (x.createdAt || x.updatedAt || 0); // (most recently made first)
function noteTime(n) {
  const edited = noteEdited(n);
  const t = new Date(noteStamp(n) || Date.now()), now = new Date();
  const today = t.toDateString() === now.toDateString();
  const opts = today ? { hour: 'numeric', minute: '2-digit' }
    : t.getFullYear() === now.getFullYear() ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
    : { year: 'numeric', month: 'short', day: 'numeric' };
  const locale = LANG === 'zh' ? 'zh-CN' : undefined;
  return h('span', { class: 'note-time', title: t.toLocaleString(locale) }, `${edited ? 'Edited ' : ''}${today ? (edited ? 'today, ' : 'Today, ') : ''}${t.toLocaleString(locale, opts)}`);
}
// A yes/no question in the app's own sheet (never the browser's grey dialog). Resolves true if confirmed.
function confirmSheet({ title, message = '', action = 'Delete', danger = true }) {
  return new Promise((resolve) => {
    let answered = false;
    const done = (yes, close) => { if (answered) return; answered = true; close(); resolve(yes); };
    openSheet((close) => [
      h('h2', {}, title),
      message ? h('p', { class: 'confirm-text' }, message) : null,
      h('div', { class: 'sheet-actions' },
        h('span', { class: 'spacer' }),
        h('button', { class: 'text-btn', type: 'button', onclick: () => done(false, close) }, 'Cancel'),
        h('button', { class: 'filled-btn' + (danger ? ' danger-btn' : ''), type: 'button', autofocus: true, onclick: () => done(true, close) }, action)),
    ], { label: 'Confirm', onClose: () => { if (!answered) { answered = true; resolve(false); } } }); // closed any other way: no
  });
}

// Delete a note (Bible or book) after asking; then refresh what's on screen.
async function confirmDeleteNote(n, after) {
  if (!await confirmSheet({ title: n.body ? 'Delete this note?' : 'Delete this highlight?', message: n.quote })) return false;
  (n.lib ? deleteBookNote : deleteNote)(n.id);
  rerender(); toast(n.body ? 'Note deleted' : 'Highlight deleted');
  after?.();
  return true;
}
const deleteNoteBtn = (onclick, label = 'Delete') => h('button', { class: 'icon-btn edit-note delete-note', type: 'button', 'aria-label': label, title: label,
  onclick: (e) => { e.stopPropagation(); onclick(); } }, svg(ICONS.close));
const editNoteBtn = (onclick) => h('button', { class: 'icon-btn edit-note', type: 'button', 'aria-label': 'Edit note', title: 'Edit note',
  onclick: (e) => { e.stopPropagation(); onclick(); } }, svg(ICONS.pencil));
// menu: a ⋯ button with these items (e.g. Share to chat, Edit, Delete).
// over: a line above (a shelf note's book); under: one below the title (the section of the chapter).
function noteCard(n, { onClick, friend, onEdit, onDelete, title, menu, over, under } = {}) {
  return h('div', { class: 'card' + (onClick ? ' clickable' : ''), onclick: onClick, tabindex: onClick ? 0 : null,
    onkeydown: onClick ? (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onClick(); } : null },
  // The top line: the book's name (wrapping when long), and the time at the right.
  h('div', { class: 'note-top' }, h('span', { class: 'note-over' }, over || ''), noteTime(n)),
  h('div', { class: 'card-head' }, h('span', { class: 'note-title' }, title || noteRef(n)), friend ? h('span', { class: 'who', title: '@' + n.author.username }, dn(n.author)) : null,
    onEdit || onDelete ? h('span', { class: 'note-actions' }, onEdit ? editNoteBtn(onEdit) : null, onDelete ? deleteNoteBtn(onDelete) : null) : null,
    menu ? h('span', { class: 'card-menu', onclick: (e) => e.stopPropagation(), onkeydown: (e) => e.stopPropagation() }, moreMenu(menu, { lang: false })) : null),
  under ? h('div', { class: 'note-under' }, under) : null,
  noteQuote(n),
  n.body ? h('p', { class: 'note-body' }, noteBodyNodes(n.body)) : null);
}
// A note card in a list of notes, with its ⋯ (Edit, Share to chat, Delete) as everywhere else; close: closes the list.
// A notes page's subtitle: "16 in <book>" (or "Shelf · 16"); just the name when there are none.
const notesCount = (k, where, inBook) => (!k ? where : inBook && LANG !== 'zh' ? `${k} in ${where}` : `${where} · ${k}${LANG === 'zh' ? ' 条' : ''}`);
// (onRemoved: once it's deleted and gone from the list, e.g. to count again.)
function listNoteCard(n, { onClick, close, title, over, under, onRemoved } = {}) {
  const card = noteCard(n, { title, over, under, onClick, menu: noteActions(n, { close, afterDelete: () => { card.remove(); onRemoved?.(); } }) });
  return card;
}
// A note's highlighted words; a note on two versions read side by side shows the second's under the first's.
function noteQuote(n) {
  if (n.parts) return h('div', { class: 'quote', dataset: { c: n.color } }, ...interleave(n.parts, 'quote-main', 'quote-alt'));
  return h('div', { class: 'quote', dataset: { c: n.color } }, n.quote,
    n.alt ? h('span', { class: 'quote-alt', title: n.alt.label || versionInfo(n.alt.version).short }, n.alt.quote) : null);
}
// Two versions' words verse by verse, as the reader shows them: verse 5, ↳ verse 5 in the second, verse 6, ↳ …
function interleave(parts, mainClass, altClass) {
  const verses = [...new Set([...parts.main, ...(parts.alt || [])].map(([v]) => v))].sort((a, b) => a - b);
  const text = (list, v) => (list || []).filter(([x]) => x === v).map(([, t]) => t).join(' ');
  // Each verse starts with its number (on the first version's words, or the second's when only those are there).
  const num = (v) => h('span', { class: 'qv', 'aria-hidden': 'true' }, v);
  return verses.flatMap((v) => {
    const a = text(parts.main, v), b = text(parts.alt, v);
    return [a ? h('span', { class: mainClass }, num(v), a) : null, b ? h('span', { class: altClass }, a ? null : num(v), b) : null];
  }).filter(Boolean);
}

/* ----- Commentary quotes in notes: “quote” — Matthew Henry on John 1:1–5 ----- */
const QUOTE_REF = /“([^”]+)” — (.+?)(?: on (.+?) (\d+):(\d+)(?:–\d+)?|, introduction to (.+?) (\d+))(?![\d–:])/g;
function quoteRefs(body) {
  return [...String(body).matchAll(QUOTE_REF)].map((m) => ({ index: m.index, length: m[0].length, quoteLength: m[1].length + 2, text: m[1], name: m[2],
    bookName: m[3] || m[6], chapter: +(m[4] || m[7]), from: m[5] ? +m[5] : 0 }));
}
// A note's text, with each commentary quote as a link to where it was quoted.
function noteBodyNodes(body) {
  const out = [];
  let last = 0;
  for (const q of quoteRefs(body)) {
    out.push(body.slice(last, q.index), quoteLink(q), body.slice(q.index + q.quoteLength, q.index + q.length));
    last = q.index + q.length;
  }
  out.push(body.slice(last));
  return out.filter((x) => x !== '');
}
const quoteLink = (q) => h('button', { class: 'vref qref', type: 'button', title: `Open in ${q.name}`,
  onclick: (e) => { e.stopPropagation(); openQuotedCommentary(q); } }, `“${q.text}”`);
// In the note editor (a plain text box), the quotes are listed as links below it.
function quoteLinks(ta) {
  const box = h('div', { class: 'quote-links' });
  const draw = () => {
    const qs = quoteRefs(ta.value);
    box.hidden = !qs.length;
    box.replaceChildren(h('div', { class: 'section-label' }, 'Quoted from commentary'),
      ...qs.map((q) => h('p', {}, quoteLink(q), ` — ${q.name}`)));
  };
  ta.addEventListener('input', draw);
  draw();
  return box;
}
async function openQuotedCommentary(q) {
  let list;
  try { list = await loadCommentaryList(); await loadBooks(); } catch { toast("Couldn't load commentaries. Check your connection."); return; }
  const c = list.find((x) => x.name === q.name), book = state.books?.find((b) => (b.enName || b.name) === q.bookName || b.name === q.bookName);
  if (!c || !book) { toast("Couldn't find where this was quoted."); return; }
  closeReaderPages(); // (the Notes page or the note it's in: the commentary shows instead)
  clearSelection();
  state.pos = { book: book.id, chapter: q.chapter }; store.set('pos', state.pos);
  cm.quote = { id: c.id, from: q.from, text: q.text };
  cm.current = c.id;
  openCommentaryPage(q.from || null);
}

// An existing note opens to read (quotes are links); the pencil switches to the editor.
// A note's actions — the same in every note's ⋯: edit it, share it to a chat (Bible notes), delete it (last).
function noteActions(note, { close, afterDelete } = {}) {
  return [
    { id: `nm-edit-${note.id}`, label: 'Edit note', icon: ICONS.pencil, action: () => { close?.(); noteEditor(note); } },
    { id: `nm-share-${note.id}`, label: 'Share to chat', icon: ICONS.message, action: () => { close?.(); if (note.lib) shareBookNote(note, 'booknote', note.body); else shareVerse(noteVerse(note), note.body); } },
    { id: `nm-delete-${note.id}`, label: 'Delete', icon: ICONS.close, action: () => confirmDeleteNote(note, afterDelete || close) },
  ].filter(Boolean);
}
function noteMenu(note, opts = {}) { return moreMenu(noteActions(note, opts), { lang: false }); }

function noteViewer(note) {
  openSheet((close) => [
    h('div', { class: 'note-top' }, h('span', { class: 'note-over' }), noteTime(note)),
    h('div', { class: 'title-row note-view-head' }, h('h2', {}, noteRef(note)), noteMenu(note, { close })),
    noteQuote(note),
    note.body ? h('p', { class: 'note-body' }, noteBodyNodes(note.body)) : null,
  ], { label: 'Note' });
}

function noteEditor(note, { isNew } = {}) {
  let color = note.color;
  openSheet((close) => {
    const ta = h('textarea', { placeholder: 'Write a note (optional)', autofocus: true, maxlength: 10000 });
    ta.value = note.body || '';
    requestAnimationFrame(() => { ta.setSelectionRange(ta.value.length, ta.value.length); ta.scrollTop = ta.scrollHeight; });
    return [
      h('h2', {}, noteRef(note)),
      h('div', { class: 'quote', dataset: { c: color } }, note.quote),
      h('div', { style: 'height:14px' }),
      swatchRow(color, (c) => { color = c; ta.closest('.sheet').querySelector('.quote').dataset.c = c; }),
      h('label', { class: 'field' }, h('span', {}, 'Note'), ta),
      quoteLinks(ta),
      h('div', { class: 'sheet-actions' },
        !isNew ? h('button', { class: 'text-btn danger', type: 'button', onclick: async () => {
          if (!await confirmSheet({ title: 'Delete this note?', message: note.quote })) return;
          (note.lib ? deleteBookNote : deleteNote)(note.id); close(); rerender(); toast('Note deleted');
        } }, 'Delete') : null,
        h('span', { class: 'spacer' }),
        h('button', { class: 'text-btn', type: 'button', onclick: close }, 'Cancel'),
        h('button', { class: 'filled-btn', type: 'button', onclick: () => {
          (note.lib ? saveBookNote : saveNote)({ ...note, color, body: ta.value.trim() });
          clearSelection(); close(); rerender();
        } }, 'Save')),
    ];
  }, { label: 'Edit note' });
}

/* ---------------- Reader ---------------- */
// mode: 'bible' on the Bible page, 'commentary' when the same word selection runs on commentary text.
const reader = { mode: 'bible', words: [], gaps: [], verseEls: [], body: null, handles: null, toolbar: null, chapterData: null };
const cmp = (a, b) => a.v - b.v || a.w - b.w;
const inRange = (p, s, e) => cmp(p, s) >= 0 && cmp(p, e) <= 0;
const noteRange = (n) => [{ v: n.start.verse, w: n.start.word }, { v: n.end.verse, w: n.end.word }];

async function renderReader() {
  const { book, chapter } = state.pos;
  const books = await loadBooks();
  const meta = books.find((b) => b.id === book) || books[42];
  const idx = books.indexOf(meta);
  const prev = chapter > 1 ? { book, chapter: chapter - 1 } : idx > 0 ? { book: books[idx - 1].id, chapter: books[idx - 1].chapters } : null;
  const next = chapter < meta.chapters ? { book, chapter: chapter + 1 } : idx < books.length - 1 ? { book: books[idx + 1].id, chapter: 1 } : null;

  const body = h('div', { class: 'reader-body', style: `--verse-size:${state.fontSize}px` });
  const setShowFriends = async (on) => {
    state.showFriends = on; store.set('showFriends', on);
    paint();
    if (on) { await refreshChapterFriendNotes(); paint(); }
  };
  // A quiet one-line header (tap it to choose a book and chapter); the Bible text scrolls on its own.
  // Swipe sideways on the text, or use the side bar, to change chapter.
  const scroller = h('div', { class: 'r-scroll' }, body);
  const goChapter = (dir) => {
    const to = dir > 0 ? next : prev;
    if (!to) { toast(dir > 0 ? 'This is the last chapter of the Bible.' : 'This is the first chapter of the Bible.'); return; }
    reader.slideFrom = dir;
    reader.hideBars = true; // turning the page hides the title bar and toolbar (a tap in the middle brings them back)
    goTo(to);
  };
  // The bookmark: this chapter (at the verse at the top of the screen).
  const biblePlace = () => { const v = topVisibleVerse() || 1; return { kind: 'bible', book: state.pos.book, chapter: state.pos.chapter, verse: v, version: state.version, label: `${bookName(state.pos.book)} ${state.pos.chapter}:${v}` }; };
  const screen = h('main', { class: 'screen reader-page' },
    h('header', { class: 'r-head' },
      // The book name opens the list of books; the chapter number opens this book's chapters.
      h('h1', { class: 'r-title' },
        h('button', { type: 'button', onclick: () => openPicker(), 'aria-label': `${textBookName(meta.id)}. Choose a book` }, textBookName(meta.id)),
        h('button', { type: 'button', onclick: () => openPicker({ chapters: true }), 'aria-label': `Chapter ${chapter}. Choose a chapter` }, String(chapter)),
        h('button', { type: 'button', class: 'r-version', onclick: () => openVersionPicker(), 'aria-label': `${versionInfo().name}. Choose a Bible version` },
          versionsLabel())),
      bookmarkButton(biblePlace),
      moreMenu(() => [
      { id: 'bible-version', label: 'Bible versions', icon: ICONS.versions, action: () => openVersionPicker() },
      { id: 'open-commentary', label: 'Commentary', icon: ICONS.commentaryBooks, action: () => openCommentaryPage(topVisibleVerse()) },
      { id: 'bible-notes', label: 'Notes', icon: ICONS.notes, action: () => bibleNotesPage() },
      ...bookmarkItems(biblePlace,
        () => bookmarksPage(tr('Bible'), (b) => b.kind === 'bible', (b) => goTo({ book: b.book, chapter: b.chapter }, b.verse || null))),
      { id: 'show-friends', label: "Friends' notes", icon: ICONS.friendsNotes, toggle: { get: () => state.showFriends, set: setShowFriends } },
      { id: 'word-marks', label: 'Dictionary counts', icon: ICONS.dictionary, toggle: { get: () => state.markWords, set: (on) => { state.markWords = on; store.set('markWords', on); markBibleWords(); } } },
      { id: 'text-size', label: 'Text size', icon: ICONS.serifAa, popover: textSizeControl },
      { id: 'bible-info', label: 'Bible info', icon: ICONS.info, action: () => bibleInfo(state.version) },
      gesturesItem('bible'),
    ])),
    scroller);
  enableChapterSwipe(scroller, body, goChapter);
  mount(screen);
  reader.mode = 'bible';
  reader.body = body;
  reader.scroller = scroller;
  const back = backButton();
  if (back) screen.append(back);
  // What's being read and how far through the Bible, above and below the text (as in every reader).
  const info = readerInfo();
  const before = books.slice(0, idx).reduce((t, x) => t + (x.chapters || 0), 0), total = books.reduce((t, x) => t + (x.chapters || 0), 0) || 1;
  const showProgress = () => info.set({ progress: (before + chapter - 1 + scrolledFrac(scroller)) / total });
  info.set({ title: `${textBookName(meta.id)} ${chapter} · ${versionsLabel()}`, at: partOfWhole(false, chapter, meta.chapters || chapter) });
  showProgress();
  scroller.addEventListener('scroll', showProgress, { passive: true });
  screen.append(info.top, info.bottom);
  const turned = reader.hideBars; reader.hideBars = false;
  setBars(!turned);
  // Reading further down slides the bars away; a tap brings them back.
  hideBarsWhileReading(scroller);

  let data;
  const version = state.version;
  try { data = await loadChapter(meta.id, chapter, version); } catch (e) {
    // Say which version and why (a missing chapter, the server restarting…), with a button to try again.
    const why = e instanceof OfflineError ? `${versionInfo(version).name} needs a connection the first time you open a chapter.`
      : e.status >= 500 || e.status === 0 || !e.status ? `${versionInfo(version).short}: the server isn't answering right now (${e.status || e.message}). Try again in a moment.`
      : `${versionInfo(version).short}: ${tr(e.message)}`;
    const own = versionInfo(version).mine && e.status === 404;
    body.append(h('p', { class: 'error' }, own ? `${versionInfo(version).short} doesn't have this chapter — adding it may not have finished. Repair it from the EPUB it came from.` : why),
      h('div', { class: 'row-actions' },
        own ? h('button', { class: 'filled-btn', type: 'button', onclick: () => addBibleFromEpub(versionInfo(version)) }, `Repair ${versionInfo(version).short}`) : null,
        h('button', { class: 'tonal-btn', type: 'button', onclick: () => renderReader() }, 'Try again')));
    return;
  }
  if (state.pos.book !== book || state.pos.chapter !== chapter || state.tab !== 'read' || state.version !== version) return;
  // A second version under each verse, like a parallel Bible (reading only; it may still be loading).
  let alt = null;
  const parallel = state.parallel && state.parallel !== version ? state.parallel : null;
  if (parallel) alt = await loadChapter(meta.id, chapter, parallel).catch(() => null);
  if (state.pos.book !== book || state.pos.chapter !== chapter || state.tab !== 'read' || state.version !== version) return;
  buildVerses(data || [], alt, parallel);
  paint();
  // (Arriving from goTo: at its verse, lit up.)
  // (Kept a few seconds: the chapter drawn again in that time — a switch of version and the chapter coming in after
  // it — arrives there again, rather than losing it.)
  const arrive = reader.arrive;
  if (arrive && arrive.book === book && arrive.chapter === chapter && !(arrive.done < Date.now() - 4000)) {
    arrive.done ??= Date.now();
    arriveAt(arrive);
    setTimeout(() => { if (reader.arrive === arrive) reader.arrive = null; }, 4000);
  }
  // (Back from the commentary: the place it was read at, and the words it was opened from, still selected.)
  const backTo = reader.backTo; reader.backTo = null;
  if (backTo && backTo.book === book && backTo.chapter === chapter) {
    scroller.scrollTop = backTo.scrollTop;
    const o = backTo.select;
    if (o && reader.words.some((x) => !cmp(x, o.start)) && reader.words.some((x) => !cmp(x, o.end))) requestAnimationFrame(() => {
      setSelection(o.start, o.end);
      if (backTo.panel) reader.toolbar?.querySelector('.dict-btn')?.click(); // (reopened, as it was)
    });
  }
  markBibleWords();
  if (reader.slideFrom) { slideIn(body, reader.slideFrom); reader.slideFrom = 0; }
  refreshChapterFriendNotes().then(() => { if (reader.body === body) paint(); });
}

// Mark the words that are in the Bible dictionaries (主题查经/Topical Bible, Easton, ISBE, Wikipedia) with a small
// number: how many have them. English text only; the Read ⋯ menu turns it off.
const wordMarks = { dict: new Map(), lang: LANG }; // dict: word -> ['bd', 'easton', 'isbe']
async function markBibleWords() {
  document.body.classList.toggle('no-word-marks', !state.markWords);
  if (!state.markWords || reader.mode !== 'bible') return;
  if (wordMarks.lang !== LANG) { wordMarks.dict.clear(); wordMarks.lang = LANG; } // the answers depend on the language
  const words = reader.words.filter((x) => !isChineseVersion(Number.isInteger(x.v) ? state.version : reader.altVersion));
  if (!words.length) return;
  const keyOf = new Map(words.map((x) => [x, dictKey(x.el.textContent)]));
  // Names: capitalised words that don't start a sentence ("And Abraham said" — not "And" at the start).
  const capOf = new Map(); // every capitalised word
  const startOf = new Map(), midCaps = new Set();
  words.forEach((x, i) => {
    const prev = words[i - 1];
    const starts = !prev || prev.v !== x.v || /[.?!:;“"‘(—]$/.test(prev.el.textContent) || /^[“"‘(]/.test(x.el.textContent);
    const n = x.el.textContent.replace(/[’']s$/, '').replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
    startOf.set(x, starts);
    if (/^[A-Z][A-Za-z'-]+$/.test(n)) { capOf.set(x, n); if (!starts) midCaps.add(n); }
  });
  // Numbers only on names — people, God, places, named things (capitalised in English: mid-sentence, or at the start of a
  // sentence when the chapter also has it capitalised mid-sentence) — and sacred buildings, written in lower case.
  const BUILDINGS = new Set(['temple', 'tabernacle', 'sanctuary', 'synagogue']);
  const ALWAYS = new Set(['God', 'Lord', 'LORD', 'GOD', 'Yahweh', 'Jesus', 'Christ']); // God's names count even at the start of a sentence
  const isName = (x) => {
    const n = capOf.get(x);
    if (n) return n !== 'I' && (ALWAYS.has(n) || !startOf.get(x) || midCaps.has(n));
    return BUILDINGS.has(keyOf.get(x));
  };
  // A small number after the word: how many of Easton, the ISBE, Theology and Doctrine have it — Easton and the ISBE
  // on names (as above), Theology and Doctrine on any word they have an entry for (God, Spirit, covenant, grace…).
  let terms = null;
  const termOf = (x) => { const k = keyOf.get(x); return terms && k && (terms.get(k) || terms.get(k.replace(/ies$/, 'y')) || terms.get(k.replace(/es$/, '')) || terms.get(k.replace(/s$/, ''))); };
  const apply = () => {
    const seen = new Set(); // only a word's first appearance in the chapter gets its number
    for (const x of words) {
      const t = termOf(x);
      let n = (isName(x) ? (wordMarks.dict.get(keyOf.get(x)) || []).filter((s) => s === 'easton' || s === 'isbe').length : 0) + (t ? (t.doctrine ? 2 : 1) : 0);
      if (n) { if (seen.has(keyOf.get(x))) n = 0; else seen.add(keyOf.get(x)); }
      // An empty marker right after the letters ("vision₃," not "vision,₃"); the number is drawn by CSS, so the
      // word's text (copying, quotes, notes) doesn't change.
      const old = x.el.querySelector('.dn');
      if (old) { if (n && old.dataset.n === String(n)) continue; old.remove(); x.el.normalize(); }
      if (!n) continue;
      const text = x.el.firstChild;
      if (!text || text.nodeType !== 3) continue;
      const end = text.data.search(/[^\p{L}\p{N}'’-]*$/u);
      const mark = h('span', { class: 'dn', dataset: { n } });
      if (end > 0 && end < text.data.length) x.el.insertBefore(mark, text.splitText(end)); else x.el.append(mark);
    }
  };
  const ask = async (kind, list, url, field) => {
    const todo = [...new Set(list)].filter((w) => w && !wordMarks[kind].has(w));
    if (!todo.length) return;
    const r = await api('POST', url, { [field]: todo });
    for (const w of todo) wordMarks.dict.set(w, r.marks?.[w] || []);
  };
  const firstWord = words[0].el;
  try { terms = await theologyTerms(); } catch { /* not loaded: Easton and the ISBE only */ }
  if (!firstWord.isConnected) return;
  apply();
  try { await ask('dict', [...keyOf.values()], '/api/bible-dictionary/marks', 'words'); } catch { /* offline: no colours */ }
  if (firstWord.isConnected) apply();
}

function buildVerses(verses, alt = null, altVersion = null) {
  reader.words = []; reader.gaps = []; reader.verseEls = [];
  const frag = document.createDocumentFragment();
  verses.forEach(([text, para], vi) => {
    const v = vi + 1;
    const verse = h('span', { class: 'verse' + (para && vi ? ' para' : ''), id: `v${v}` },
      h('span', { class: 'vnum', dataset: { v } }, v));
    verseTokens(text).forEach(({ t: word, gap }, w) => {
      const el = h('span', { class: 'w', dataset: { v, w } }, word);
      reader.words.push({ v, w, el });
      verse.append(el);
      if (gap) {
        const g = h('span', { class: 'g' }, gap);
        reader.gaps.push({ v, w, el: g }); // gap after word w
        verse.append(g);
      }
    });
    // The second version's text, under the verse: its words are selectable like the first version's. They're
    // numbered as verse v + 0.5, so they sort right after verse v and never mix with its words.
    const altText = alt?.[vi]?.[0];
    if (altText) {
      // The grey arrow is a real element so it can be tapped (selects this version's verse) and has room for a finger.
      const box = h('span', { class: 'verse-alt', lang: versionInfo(altVersion).lang }, h('span', { class: 'alt-mark', dataset: { v: v + 0.5 }, 'aria-hidden': 'true' }));
      const av = v + 0.5;
      verseTokens(altText, altVersion).forEach(({ t: word, gap }, w) => {
        const el = h('span', { class: 'w', dataset: { v: av, w } }, word);
        reader.words.push({ v: av, w, el });
        box.append(el);
        if (gap) { const g = h('span', { class: 'g' }, gap); reader.gaps.push({ v: av, w, el: g }); box.append(g); }
      });
      verse.append(box);
    }
    reader.verseEls[v] = verse;
    frag.append(verse);
  });
  reader.chapterData = verses;
  reader.altVersion = alt ? altVersion : null;
  reader.body.classList.toggle('parallel', !!alt);
  if (state.version !== 'web') frag.append(h('p', { class: 'version-credit' }, versionInfo().credit || versionInfo().name));
  reader.body.lang = isChineseVersion() ? versionInfo().lang : 'en';
  reader.body.append(frag);
  fitHighlightRows(reader.body);
  attachReaderGestures(reader.body);
}
// Highlighted and selected words are coloured one line high exactly: each word's colour reaches up and down to the
// middle of the space between lines, so the rows of a highlight meet — no gap, and no overlap (where it would show
// darker). How far that is depends on the font and the line spacing, so it's measured, once for each kind of text
// (as a share of the text size, which then fits at any size), and given to the words as --hl-pad.
const hlPads = new Map();
function fitHighlightRows(root) {
  if (!root) return;
  for (const host of new Set([...root.querySelectorAll('.w')].map((w) => w.parentElement))) {
    if (host.style.getPropertyValue('--hl-pad')) continue;
    const cs = getComputedStyle(host);
    const fs = parseFloat(cs.fontSize), lh = parseFloat(cs.lineHeight);
    if (!fs || !lh) continue; // (line-height: normal: the default padding)
    const key = `${cs.fontFamily}|${cs.fontWeight}|${cs.fontStyle}|${(lh / fs).toFixed(4)}|${host.closest('[lang]')?.lang || ''}`;
    let pad = hlPads.get(key);
    if (pad == null) {
      const probe = document.createElement('span');
      probe.style.cssText = 'padding:0;border:0;margin:0;font:inherit';
      probe.textContent = /^zh/.test(host.closest('[lang]')?.lang || '') ? '国g' : 'Hg';
      host.append(probe);
      const ch = probe.getBoundingClientRect().height;
      probe.remove();
      if (!ch) continue;
      pad = Math.max(0, (lh - ch) / 2) / fs;
      hlPads.set(key, pad);
    }
    host.style.setProperty('--hl-pad', `${pad.toFixed(4)}em`);
  }
}

function chapterNotes() {
  const { book, chapter } = state.pos;
  // Only notes made in the version being read: their word positions are counted in that version's text.
  const here = (n) => n.book === book && n.chapter === chapter && (n.version || 'web') === state.version;
  const mine = Object.values(state.mine.notes).filter(here).sort((a, b) => a.createdAt - b.createdAt);
  const friends = state.showFriends ? state.friendNotes.filter(here) : [];
  return { mine, friends };
}

// Notes shown on the text being read: the Bible chapter, or the open chapter of one of the person's books.
const isAltWord = (p) => p.v % 1 !== 0; // a word of the second version's text
function pageNotes() {
  if (reader.mode === 'bible') {
    const { mine, friends } = chapterNotes();
    if (!reader.altVersion) return { mine, friends };
    // Notes made in the second version, placed on its text (verse v + 0.5); _orig is the note itself.
    const { book, chapter } = state.pos;
    const inChapter = (n) => n.book === book && n.chapter === chapter;
    const here = (n) => inChapter(n) && (n.version || 'web') === reader.altVersion;
    const shift = (n) => ({ ...n, start: { ...n.start, verse: n.start.verse + 0.5 }, end: { ...n.end, verse: n.end.verse + 0.5 }, _orig: n });
    // A note covering both versions also highlights its words in the other one (same colour, no second marker).
    const shadows = (list) => list.filter((n) => inChapter(n) && n.alt?.start && n.alt?.end).flatMap((n) => {
      const alt = n.alt;
      if ((n.version || 'web') === state.version && alt.version === reader.altVersion) {
        return [{ ...n, body: '', _shadow: true, start: { ...alt.start, verse: alt.start.verse + 0.5 }, end: { ...alt.end, verse: alt.end.verse + 0.5 }, _orig: n }];
      }
      if ((n.version || 'web') === reader.altVersion && alt.version === state.version) return [{ ...n, body: '', _shadow: true, start: alt.start, end: alt.end, _orig: n }];
      return [];
    });
    const allMine = Object.values(state.mine.notes), allFriends = state.showFriends ? state.friendNotes : [];
    return {
      mine: [...mine, ...allMine.filter(here).sort((a, b) => a.createdAt - b.createdAt).map(shift), ...shadows(allMine)],
      friends: [...friends, ...allFriends.filter(here).map(shift), ...shadows(allFriends)],
    };
  }
  if (reader.mode === 'book') return { mine: bookChapterNotes(), friends: friendBookNotes(lib.current?.id).filter((n) => n.chapter === lib.chapter) };
  return { mine: [], friends: [] };
}
function notesAt(p) {
  const { mine, friends } = pageNotes();
  const at = (n) => { const [s, e] = noteRange(n); return inRange(p, s, e); };
  const orig = (n) => n._orig || n;
  // A note on both versions is placed twice (its words in each): list it once.
  const once = (list) => [...new Map(list.filter(at).map(orig).map((n) => [n.id, n])).values()];
  return { mine: once(mine), friends: once(friends) };
}

// Apply highlight colors, friend underlines, note markers and the selection to the rendered words.
function paint() {
  if (!reader.body) return;
  const { mine, friends } = pageNotes(); // commentary: selection only
  const top = (list, p) => { let hit = null; for (const n of list) { const [s, e] = noteRange(n); if (inRange(p, s, e)) hit = n; } return hit; };
  const sel = state.selection;
  for (const { v, w, el } of reader.words) {
    const p = { v, w };
    const m = top(mine, p), f = top(friends, p);
    setAttr(el, 'data-c', m?.color); setAttr(el, 'data-f', f?.color);
    // (A highlight's first and last words: the marker stroke's rough ends.)
    const [ms, me] = m ? noteRange(m) : [];
    el.classList.toggle('hl-s', !!m && !cmp(p, ms)); el.classList.toggle('hl-e', !!m && !cmp(p, me));
    el.classList.toggle('sel', !!sel && inRange(p, sel.start, sel.end));
  }
  for (const { v, w, el } of reader.gaps) {
    const a = { v, w }, b = { v, w: w + 1 };
    const m1 = top(mine, a), m2 = top(mine, b), f1 = top(friends, a), f2 = top(friends, b);
    setAttr(el, 'data-c', m1 && m1 === m2 ? m1.color : null);
    setAttr(el, 'data-f', f1 && f1 === f2 ? f1.color : null);
    el.classList.toggle('sel', !!sel && inRange(a, sel.start, sel.end) && inRange(b, sel.start, sel.end));
  }
  reader.body.querySelectorAll('.mark').forEach((m) => m.remove());
  const addMark = (n, cls, label, text) => {
    const end = reader.words.find((x) => x.v === n.end.verse && x.w === n.end.word);
    if (!end) return;
    end.el.after(h('button', { class: `mark ${cls}`, 'aria-label': label, title: label,
      onclick: (e) => { e.stopPropagation(); showNotesAt({ v: n.end.verse, w: n.end.word }); } }, text));
  };
  // One mark per note: a note on both versions is placed twice (its words in each), but only its own place gets a mark.
  const marked = new Set();
  const once = (n) => { const id = (n._orig || n).id; if (marked.has(id)) return false; marked.add(id); return true; };
  const ownFirst = (list) => [...list].sort((a, b) => (a._shadow ? 1 : 0) - (b._shadow ? 1 : 0));
  for (const n of ownFirst(mine)) if (n.body && once(n)) addMark(n, 'mine', 'Your note', svg(ICONS.pencil)); // same pencil as Edit note
  for (const n of ownFirst(friends)) if (once(n)) addMark(n, `f-${n.color}`, `Note from ${dn(n.author)}`, firstChar(dn(n.author)));
  positionHandles();
}
function setAttr(el, name, val) { if (val) el.setAttribute(name, val); else el.removeAttribute(name); }

// Which side of the page a tap is on: -1 near the left edge, 1 near the right, 0 elsewhere (the outer fifth, at most 100px).
// A long press on something (half a second: it darkens and the phone buzzes) opens its menu there and then, the finger
// still down — fn(x, y) — and the tap its lifting makes is swallowed (so it neither opens the thing nor closes the menu).
// A right-click with a mouse does the same. The same everywhere: messages, books on the shelf.
// (While a sheet is open over them, a long press on the dimmed backdrop over another such thing closes the sheet and
// opens that one's menu instead.)
const longPressable = new Map(); // element → its menu
function onLongPress(el, fn) {
  for (const k of longPressable.keys()) if (!k.isConnected) longPressable.delete(k); // (gone from the screen)
  longPressable.set(el, fn);
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!e.pointerType || e.pointerType === 'mouse') fn(e.clientX, e.clientY); // (a touch is handled below)
  });
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    const x = e.clientX, y = e.clientY;
    let held = false;
    const timer = setTimeout(() => { held = true; el.classList.add('held'); navigator.vibrate?.(10); fn(x, y); }, 500);
    const done = () => {
      clearTimeout(timer); el.removeEventListener('pointermove', moved);
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', done);
      if (!held) el.classList.remove('held');
    };
    // (Moving before the half second is up: not a long press. After it — the menu already open — the finger can wander.)
    const moved = (ev) => { if (!held && Math.hypot(ev.clientX - x, ev.clientY - y) > 10) { el.classList.remove('held'); done(); } };
    const up = () => {
      const wasHeld = held; done();
      el.classList.remove('held');
      if (!wasHeld) return;
      // The tap the lift makes lands wherever it lands — on what was held, or on the backdrop of the sheet just opened
      // (which would close it at once): swallowed, wherever.
      const swallow = (ev) => { ev.preventDefault(); ev.stopPropagation(); document.removeEventListener('click', swallow, true); };
      document.addEventListener('click', swallow, true);
      setTimeout(() => document.removeEventListener('click', swallow, true), 600);
    };
    el.addEventListener('pointermove', moved);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', done);
  });
}
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' || !e.target.classList?.contains('scrim')) return; // (the backdrop itself, not the sheet)
  const x = e.clientX, y = e.clientY;
  const under = document.elementsFromPoint(x, y).map((n) => n.closest?.('*')).find((n) => n && [...longPressable.keys()].some((k) => k === n || k.contains(n)));
  const el = under && [...longPressable.keys()].find((k) => k === under || k.contains(under));
  if (!el?.isConnected) return;
  let held = false;
  const timer = setTimeout(() => {
    held = true; navigator.vibrate?.(10);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // (the open sheet closes)
    longPressable.get(el)(x, y);
  }, 500);
  const stop = () => { clearTimeout(timer); document.removeEventListener('pointermove', moved, true); document.removeEventListener('pointerup', up, true); document.removeEventListener('pointercancel', stop, true); };
  const moved = (ev) => { if (!held && Math.hypot(ev.clientX - x, ev.clientY - y) > 10) stop(); };
  const up = (ev) => {
    stop();
    if (!held) return;
    ev.preventDefault();
    const swallow = (c) => { c.preventDefault(); c.stopPropagation(); document.removeEventListener('click', swallow, true); };
    document.addEventListener('click', swallow, true);
    setTimeout(() => document.removeEventListener('click', swallow, true), 600);
  };
  document.addEventListener('pointermove', moved, true);
  document.addEventListener('pointerup', up, true);
  document.addEventListener('pointercancel', stop, true);
}, true);
// Every tap that turns a page or moves to another part, in every reader, is in the same narrow strip along the edges
// (12% of the width, at least 42px) — so the rest of the page is free for everything else (zooming, selecting…).
const edgeStrip = (r) => Math.max(42, r.width * 0.12);
function sideOfTap(el, x) {
  const r = el.getBoundingClientRect(), zone = edgeStrip(r);
  return x < r.left + zone ? -1 : x > r.right - zone ? 1 : 0;
}
// The same strip along the top and bottom (-1 top, 1 bottom).
function endOfTap(el, y) {
  const r = el.getBoundingClientRect(), zone = edgeStrip(r);
  return y < r.top + zone ? -1 : y > r.bottom - zone ? 1 : 0;
}
// Sideways swipe on the Bible text (or a book's) changes chapter, and so does a tap near either side of the page —
// left for the one before, right for the next. Ignored while text is selected or being selected. A side tap waits a
// moment, so a double tap there (selecting a verse by its number) isn't taken for turning the page.
// The quiet lines above and below every reader's text (the Bible's, a book's, a PDF's), always there — the bars slide
// over them: what's being read at the top; where in it, and how far through, at the bottom. set() any of them.
function readerInfo() {
  const top = h('div', { class: 'b-running' }), where = h('span'), pct = h('span');
  const bottom = h('div', { class: 'b-progress', 'aria-hidden': 'true' }, where, pct);
  return { top, bottom, set({ title, at, progress } = {}) {
    if (title != null) top.textContent = title;
    if (at != null) where.textContent = at;
    if (progress != null) pct.textContent = `${(Math.min(1, Math.max(0, progress)) * 100).toFixed(1).replace(/\.0$/, '')}%`;
  } };
}
// "Chapter 3 of 21" / "Page 3 of 21", in the interface language.
const partOfWhole = (page, i, n) => (page ? (LANG === 'zh' ? `第 ${i} 页，共 ${n} 页` : `Page ${i} of ${n}`) : tr(`Chapter ${i} of ${n}`));
// How far down a scrolled page is (0–1).
const scrolledFrac = (el) => Math.min(1, Math.max(0, el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight)));
// Every reader's turning: to part `to` (0-based) of `count`, or, past either end, a word that it's the end (or the
// beginning) of the book.
function turnBook(to, count, dir, go) {
  if (to < 0 || to >= count) { toast(dir > 0 ? 'This is the end of the book.' : 'This is the beginning of the book.'); return; }
  go(to);
}
// Links inside a book (its contents, cross-references) go to their chapter and place: go(chapter, anchor).
function followBookLinks(el, book, go) {
  el.addEventListener('click', (e) => {
    const link = e.target.closest('.bk-link');
    if (!link || state.selection) return;
    e.preventDefault();
    const i = book.chapters.findIndex((c) => c.href === link.dataset.file);
    if (i >= 0) go(i, link.dataset.anchor);
  });
}
// Light something up for a moment (the place a link went to), starting again if it's already lit.
// (Started once the page it's on has been drawn on the screen — two frames on — so on a busy phone, after a load, the
// light-up isn't over before it's seen. All the places lit up at once start together.)
const flashQueue = new Set();
function flashEl(el) {
  if (!el) return;
  el.classList.remove('flash');
  if (!flashQueue.size) requestAnimationFrame(() => requestAnimationFrame(() => {
    for (const x of flashQueue) { x.classList.remove('flash'); void x.offsetWidth; x.classList.add('flash'); }
    flashQueue.clear();
  }));
  flashQueue.add(el);
}
// A page coming in from the side it was turned towards (dir > 0: from the right).
function slideIn(el, dir) {
  el.classList.remove('slide-from-right', 'slide-from-left'); void el.offsetWidth;
  el.classList.add(dir > 0 ? 'slide-from-right' : 'slide-from-left');
}
// Every reader: reading on down the page slides the bars away (the reader's own scrolling — not the jump made on opening
// a page — and not while text is selected); the selection's handles and bubble follow the text. reading(): whether
// scrolling counts just now; onHide: also hide; onScroll(top): anything else to do.
function hideBarsWhileReading(scroller, { reading = () => true, onHide = null, onScroll = null } = {}) {
  let lastTop = 0, touched = false;
  for (const ev of ['pointerdown', 'wheel', 'keydown']) scroller.addEventListener(ev, () => { touched = true; }, { passive: true });
  scroller.addEventListener('scroll', () => {
    const top = scroller.scrollTop;
    if (state.selection) { positionHandles(); positionToolbar(); }
    if (touched && reading() && top > lastTop + 6 && top > 60 && !state.selection) { setBars(false); onHide?.(); }
    lastTop = top;
    onScroll?.(top);
  }, { passive: true });
}
// Show the bars if they're hidden, hide them if shown (a tap in the middle of a page).
const toggleBars = () => setBars(document.body.classList.contains('bars-hidden'));
// The same for a full-screen view (a PDF, a file from chat): its title bar, buttons and bar below shown (true), hidden
// (false) or switched (no `show`). Says whether they changed.
function viewBars(el, show = null) {
  const box = el.closest('.file-preview') || el, hidden = box.classList.contains('chrome-hidden');
  const hide = show === null ? !hidden : !show;
  box.classList.toggle('chrome-hidden', hide);
  return hide !== hidden;
}
// Every reader's turning gesture: swipe sideways on el (content follows the finger), or — with sideTaps — tap near
// a side; onSwipe(+1 / -1). content: the element that moves (or a function giving it); blocked(): not now.
// hide(): put the bars away — a swipe or side tap does, everywhere, even at the end of the book.
function enableChapterSwipe(el, content, onSwipe0, { blocked = () => false, sideTaps = true, fade = false, hide = () => setBars(false) } = {}) {
  let g = null, pendingTurn = null;
  const onSwipe = (dir) => { hide(); onSwipe0(dir); };
  const moving = () => (typeof content === 'function' ? content() : content);
  const settle = () => { const c = moving(); c.style.transition = 'transform .18s ease, opacity .18s ease'; c.style.transform = ''; c.style.opacity = ''; };
  el.addEventListener('pointerdown', (e) => {
    clearTimeout(pendingTurn); pendingTurn = null;
    if ((e.pointerType === 'mouse' && e.button !== 0) || blocked() || state.selection || e.target.closest('button, a, input, .handle')) return;
    // (A slide from the very edges is for going back, or to the next tab; a tap there still turns the page.)
    const edge = e.pointerType !== 'mouse' && (e.clientX <= EDGE || e.clientX >= window.innerWidth - EDGE);
    g = { x: e.clientX, y: e.clientY, id: e.pointerId, dx: 0, horiz: null, t: Date.now(), edge };
  });
  el.addEventListener('pointermove', (e) => {
    if (!g || e.pointerId !== g.id) return;
    if (state.selection) { g = null; settle(); return; } // a long-press started a selection
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (g.horiz === null && Math.hypot(dx, dy) > 10) g.horiz = Math.abs(dx) > Math.abs(dy) * 1.3;
    if (!g.horiz || g.edge) return;
    g.dx = dx;
    const c = moving();
    c.style.transition = 'none';
    c.style.transform = `translateX(${dx * 0.5}px)`;
    if (fade) c.style.opacity = String(1 - Math.min(Math.abs(dx) / 500, 0.4));
  });
  const end = (e) => {
    if (!g) return;
    const { dx, horiz, x, y, t, edge } = g;
    g = null;
    settle();
    if (horiz && Math.abs(dx) > 75) { if (!edge) onSwipe(dx < 0 ? 1 : -1); return; }
    // A tap (short, hardly moved) near a side, not on a link, picture or button.
    if (!sideTaps || e.type !== 'pointerup' || horiz || Date.now() - t > 350 || Math.hypot(e.clientX - x, e.clientY - y) > 10 || state.selection) return;
    if (e.target.closest('a, button, input, textarea, img, .bk-link, .handle')) return;
    const side = sideOfTap(el, e.clientX);
    if (side) pendingTurn = setTimeout(() => { pendingTurn = null; if (!state.selection) onSwipe(side); }, 260);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

/* ----- selection with draggable handles ----- */
// A selection may cover both versions read side by side (a note keeps each version's words apart), so it can end in
// either text. (Kept as a hook; it used to keep the selection within the text `anchor` is in.)
function withinOneText(sel) {
  return sel;
}
function setSelection(start, end, anchor = start) {
  if (cmp(start, end) > 0) [start, end] = [end, start];
  state.selection = withinOneText({ start, end }, anchor);
  paint();
  showToolbar();
}
function clearSelection() {
  if (!state.selection) return;
  state.selection = null;
  paint();
  reader.toolbar?.remove(); reader.toolbar = null;
}
const wordEl = (p) => reader.words.find((x) => x.v === p.v && x.w === p.w)?.el;

// Does the selection contain at least one whole sentence (from its first word to its . ? or !)?
function selectionHasFullSentence() {
  const { start, end } = state.selection;
  const ends = (i) => /[.!?。！？]['"’”)\]）」』]*$/.test(reader.words[i].el.textContent);
  const first = reader.words.findIndex((x) => !cmp(x, start)), last = reader.words.findIndex((x) => !cmp(x, end));
  if (first < 0 || last < 0) return false;
  for (let i = first; i <= last; i++) {
    const startsSentence = i === 0 || ends(i - 1);
    if (!startsSentence) continue;
    for (let j = i; j <= last; j++) if (ends(j)) return true;
    return false; // the sentence starting here runs past the selection, and so would any later one
  }
  return false;
}

// The selected words of one version ('main' or 'alt'), verse by verse: [[verse, text]…].
function selectedParts(which) {
  const { start, end } = state.selection;
  const out = [];
  for (const x of reader.words.filter((w) => inRange(w, start, end) && (which === 'alt') !== Number.isInteger(w.v))) {
    const v = Math.floor(x.v), last = out[out.length - 1];
    if (last && last[0] === v) last[1] += (x.el.previousSibling?.classList?.contains('g') ? ' ' : '') + x.el.textContent; else out.push([v, x.el.textContent]);
  }
  return out;
}
// which: 'main' or 'alt' — only the first or only the second version's words (reading two side by side).
function selectedQuote(which = null) {
  const { start, end } = state.selection;
  const ws = reader.words.filter((x) => inRange(x, start, end) && (!which || (which === 'alt') !== Number.isInteger(x.v)));
  const CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;
  return ws.map((x, i) => {
    if (!i) return x.el.textContent;
    const spaced = x.el.previousSibling?.classList?.contains('g') || (!CJK.test(ws[i - 1].el.textContent.slice(-1)) && !CJK.test(x.el.textContent[0]));
    return (spaced ? ' ' : '') + x.el.textContent;
  }).join('');
}

const KNOB = 22;
// A selection handle: a bar the height of the word, with a knob above the start or below the end (any reader's).
const handleEl = () => h('div', { class: 'handle', role: 'slider', tabindex: 0 }, h('div', { class: 'bar' }), h('div', { class: 'knob' }));
// Put a handle at a word: left (a CSS length) at its start or end, top and height (px) its line's.
function layoutHandle(handle, role, left, top, height) {
  handle.dataset.role = role;
  handle.className = `handle ${role}`;
  handle.setAttribute('aria-label', role === 'start' ? 'Selection start' : 'Selection end');
  Object.assign(handle.style, { left, top: `${role === 'start' ? top - KNOB + 2 : top}px`, height: `${height + KNOB}px` });
  Object.assign(handle.firstChild.style, { top: `${role === 'start' ? KNOB - 2 : 0}px`, height: `${height}px` });
  handle.lastChild.style.top = role === 'start' ? '0px' : `${height - 2}px`;
}
function makeHandle() {
  const el = handleEl();
  el.addEventListener('pointerdown', (e) => startHandleDrag(e, el));
  el.addEventListener('keydown', (e) => nudgeHandle(e, el.dataset.role));
  return el;
}
// Handles are persistent elements so an in-progress drag keeps its pointer capture while we repaint.
function positionHandles() {
  if (!state.selection || !reader.body) { reader.handles?.start.remove(); reader.handles?.end.remove(); reader.handles = null; return; }
  if (!reader.handles || !reader.body.contains(reader.handles.start)) {
    reader.handles = { start: makeHandle(), end: makeHandle() };
    reader.body.append(reader.handles.start, reader.handles.end);
  }
  const box = reader.body.getBoundingClientRect();
  for (const role of ['start', 'end']) {
    const handle = reader.handles[role];
    const el = wordEl(state.selection[role]);
    if (!el) continue;
    const rects = el.getClientRects();
    const r = role === 'start' ? rects[0] : rects[rects.length - 1];
    const x = (role === 'start' ? r.left : r.right) - box.left;
    const top = r.top - box.top, height = r.height;
    layoutHandle(handle, role, `${x}px`, top, height);
  }
}

// Find the word nearest to a viewport point.
function wordAtPoint(x, y) {
  const hit = document.elementFromPoint(x, y);
  if (hit?.classList?.contains('w')) return { v: +hit.dataset.v, w: +hit.dataset.w };
  let best = null, bestD = Infinity;
  for (const wd of reader.words) {
    for (const r of wd.el.getClientRects()) {
      const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      const d = dy * 4 + dx; // prefer the same line
      if (d < bestD) { bestD = d; best = wd; }
    }
  }
  return best && { v: best.v, w: best.w };
}

let autoScroll = null;
function autoScrollFor(y, onTick) {
  cancelAnimationFrame(autoScroll?.raf);
  // Scroll when the finger nears the top or bottom of the Bible text area.
  const box = visibleTextArea();
  const edge = box ? box.top + 50 : 70, bottomEdge = box ? box.bottom - 60 : window.innerHeight - 170;
  const speed = y < edge ? -(edge - y) / 4 : y > bottomEdge ? (y - bottomEdge) / 4 : 0;
  if (!speed) { autoScroll = null; return; }
  const tick = () => { (reader.scroller || window).scrollBy(0, speed); onTick(); autoScroll = { raf: requestAnimationFrame(tick) }; };
  autoScroll = { raf: requestAnimationFrame(tick) };
}
function stopAutoScroll() { cancelAnimationFrame(autoScroll?.raf); autoScroll = null; }

function startHandleDrag(e, handle) {
  e.preventDefault(); e.stopPropagation();
  handle.setPointerCapture(e.pointerId);
  reader.toolbar?.remove(); reader.toolbar = null;
  const role = handle.dataset.role;
  const anchor = role === 'start' ? state.selection.end : state.selection.start;
  // Aim at the word the handle is on, as it was when grabbed: keep the finger's offset from that word's edge, so the
  // handle follows the finger wherever on the knob it was taken (a fixed offset could land between two lines).
  const held = wordEl(role === 'start' ? state.selection.start : state.selection.end);
  const rects = held ? [...held.getClientRects()] : [];
  const r = role === 'start' ? rects[0] : rects[rects.length - 1];
  const grab = r ? { dx: e.clientX - (role === 'start' ? r.left + 2 : r.right - 2), dy: e.clientY - (r.top + r.height / 2) } : { dx: 0, dy: role === 'start' ? -24 : 24 };
  let last = { x: e.clientX, y: e.clientY };
  const update = () => {
    const p = wordAtPoint(last.x - grab.dx, last.y - grab.dy);
    if (!p) return;
    const before = cmp(p, anchor) < 0;
    const next = before ? { start: p, end: anchor } : { start: anchor, end: p };
    // If the dragged handle crossed the other one, swap their roles so the finger keeps "its" end.
    const wantRole = before ? 'start' : 'end';
    if (reader.handles[wantRole] !== handle) reader.handles = { start: reader.handles.end, end: reader.handles.start };
    const kept = withinOneText(next, anchor);
    if (cmp(kept.start, state.selection.start) || cmp(kept.end, state.selection.end)) { state.selection = kept; paint(); }
  };
  const move = (ev) => { last = { x: ev.clientX, y: ev.clientY }; update(); autoScrollFor(ev.clientY, update); };
  const up = () => {
    handle.removeEventListener('pointermove', move);
    handle.removeEventListener('pointerup', up);
    handle.removeEventListener('pointercancel', up);
    stopAutoScroll();
    showToolbar();
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', up);
  handle.addEventListener('pointercancel', up);
}

function nudgeHandle(e, which) {
  const dir = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
  if (!dir) return;
  e.preventDefault();
  const i = reader.words.findIndex((x) => !cmp(x, state.selection[which]));
  const j = Math.max(0, Math.min(reader.words.length - 1, i + dir));
  const p = { v: reader.words[j].v, w: reader.words[j].w };
  const other = which === 'start' ? state.selection.end : state.selection.start;
  if (reader.altVersion && isAltWord(p) !== isAltWord(other)) return; // don't step into the other version's text
  setSelection(which === 'start' ? p : other, which === 'start' ? other : p, other);
  reader.handles?.[which]?.focus();
}

function attachReaderGestures(body) {
  let press = null; // {timer, x, y, word, sliding}
  let lastTap = null; // {word, time, timer}: a short tap on a word, waiting to see if a second tap follows
  let lastMarkTap = null; // a tap on a verse number or arrow, waiting to see if it's a double tap
  const cancel = () => { if (press) clearTimeout(press.timer); press = null; };

  body.addEventListener('contextmenu', (e) => e.preventDefault());
  body.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.handle, .mark')) return;
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const gap = body.contains(under) ? under.closest?.('.g') : null; // a press on a space counts as the word before it
    const wEl = e.target.closest('.w') || (body.contains(under) ? under.closest?.('.w') : null)
      || (gap?.previousElementSibling?.classList.contains('w') ? gap.previousElementSibling : null);
    cancel();
    const word = wEl ? { v: +wEl.dataset.v, w: +wEl.dataset.w } : null;
    press = { x: e.clientX, y: e.clientY, word, sliding: false, id: e.pointerId };
    // A long press on a verse number or the grey arrow selects that whole verse (like a double tap there).
    const mark = e.target.closest('.vnum, .alt-mark');
    if (mark) {
      press.timer = setTimeout(() => {
        if (!press) return;
        const v = +mark.dataset.v, ws = reader.words.filter((x) => x.v === v);
        press.done = true; // its release does nothing more
        if (!ws.length) return;
        navigator.vibrate?.(12);
        setSelection({ v, w: 0 }, { v, w: ws.at(-1).w });
      }, LONG_PRESS_MS);
      return;
    }
    if (!word) return;
    press.timer = setTimeout(() => {
      if (!press) return;
      press.sliding = true;
      navigator.vibrate?.(12);
      setSelection(word, word);
      reader.toolbar?.remove(); reader.toolbar = null;
    }, LONG_PRESS_MS);
  });
  body.addEventListener('pointermove', (e) => {
    if (!press || e.pointerId !== press.id) return;
    if (!press.sliding) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) cancel(); // it's a scroll
      return;
    }
    // Hold-and-slide still works: extend from the pressed word.
    const update = () => {
      const p = wordAtPoint(press.lastX, press.lastY);
      if (p) { state.selection = withinOneText(cmp(p, press.word) < 0 ? { start: p, end: press.word } : { start: press.word, end: p }, press.word); paint(); }
    };
    press.lastX = e.clientX; press.lastY = e.clientY;
    update();
    autoScrollFor(e.clientY, () => press && update());
  });
  const end = (e) => {
    if (!press || e.pointerId !== press.id) return;
    const p = press;
    cancel();
    stopAutoScroll();
    if (p.sliding) { showToolbar(); return; }
    if (p.done) return; // a long press on a verse number or arrow: the verse is already selected
    if (e.type === 'pointercancel') return;
    // Short tap. A second tap on the same word soon after is a double tap: straight to the dictionary.
    const now = Date.now();
    if (p.word && lastTap && now - lastTap.time < 320 && !cmp(lastTap.word, p.word)) {
      clearTimeout(lastTap.timer); lastTap = null;
      setBars(false); // (any tap but a single one in the middle hides the bars — everywhere)
      openDictionaryFor(p.word);
      return;
    }
    const target = e.target;
    // Double tap a verse number: select the verse; double tap the grey arrow: the second version's verse.
    // A single tap there acts like any other tap (after a moment, once it's clear no second tap is coming).
    const mark = target.closest('.vnum, .alt-mark');
    if (mark) {
      const v = +mark.dataset.v;
      if (lastMarkTap && lastMarkTap.v === v && now - lastMarkTap.time < 350) {
        clearTimeout(lastMarkTap.timer); lastMarkTap = null;
        const ws = reader.words.filter((x) => x.v === v);
        setBars(false);
        if (ws.length) setSelection({ v, w: 0 }, { v, w: ws.at(-1).w });
        return;
      }
      clearTimeout(lastMarkTap?.timer);
      lastMarkTap = { v, time: now, timer: setTimeout(() => {
        lastMarkTap = null;
        if (state.selection) clearSelection();
        else if (!(reader.scroller && sideOfTap(reader.scroller, p.x))) toggleBars(); // (a side tap turns the page)
      }, 300) };
      return;
    }
    const single = () => {
      if (state.selection) { clearSelection(); return; }
      if (target.closest('a, .bk-link, .c-ref')) return; // a link in a book, or a reference: it does its own thing
      if (reader.scroller && sideOfTap(reader.scroller, p.x)) return; // a tap near a side turns the page, and only that
      // A tap on a word with notes opens them; any other tap shows or hides the top and bottom bars.
      const here = p.word ? notesAt(p.word) : { mine: [], friends: [] };
      if (here.mine.length || here.friends.length) showNotesAt(p.word);
      else toggleBars();
    };
    if (!p.word) { single(); return; } // taps off words can't be double taps: act at once
    clearTimeout(lastTap?.timer);
    lastTap = { word: p.word, time: now, timer: setTimeout(() => { lastTap = null; single(); }, 280) };
  };
  body.addEventListener('pointerup', end);
  body.addEventListener('pointercancel', end);
  // Stop the page scrolling while sliding a selection with a finger.
  body.addEventListener('touchmove', (e) => { if (press?.sliding) e.preventDefault(); }, { passive: false });
}

// Icon-only bubble button; its name shows on long press.
const bubbleBtn = (label, icon, onclick, extra = '') => h('button', {
  class: `bubble-btn ${extra}`.trim(), type: 'button', 'aria-label': label, title: label,
  ...(extra.includes('dict-btn') ? { 'aria-expanded': 'false' } : {}), onclick }, svg(icon));

function showToolbar() {
  reader.toolbar?.remove();
  if (!state.selection) return;
  const { start, end } = state.selection;
  const inAlt = isAltWord(start); // the second version's text: the note belongs to that version
  const textVersion = inAlt ? reader.altVersion : state.version;
  // Reading two versions side by side, a selection can cover both: the note keeps each version's words apart.
  const ownQ = selectedQuote(inAlt ? 'alt' : 'main'), otherQ = reader.altVersion ? selectedQuote(inAlt ? 'main' : 'alt') : '';
  // The note's place: from the first to the last of its own version's selected words (the selection may end in the other).
  const own = reader.words.filter((x) => inRange(x, start, end) && isAltWord(x) === inAlt);
  const others = reader.words.filter((x) => inRange(x, start, end) && isAltWord(x) !== inAlt);
  const otherRange = others.length ? { start: { verse: Math.floor(others[0].v), word: others[0].w }, end: { verse: Math.floor(others.at(-1).v), word: others.at(-1).w } } : {};
  const from = own[0] || start, to = own.at(-1) || end;
  const draft = (color) => ({
    id: newId(), book: state.pos.book, chapter: state.pos.chapter, version: textVersion,
    start: { verse: Math.floor(from.v), word: from.w }, end: { verse: Math.floor(to.v), word: to.w }, color, quote: ownQ || selectedQuote(), body: '',
    // Each version's words verse by verse (shown with verse numbers, in the Bible's order).
    parts: { main: selectedParts(inAlt ? 'alt' : 'main'), alt: ownQ && otherQ ? selectedParts(inAlt ? 'main' : 'alt') : [] },
    ...(ownQ && otherQ ? { alt: { version: inAlt ? state.version : reader.altVersion, quote: otherQ, ...otherRange } } : {}),
  });
  if (reader.mode === 'commentary') return showCommentaryToolbar();
  if (reader.mode === 'book') return showBookToolbar();
  const bar = selectionBubble({
    swatch: (c) => { saveNote(draft(c)); clearSelection(); toast('Highlighted'); },
    note: () => noteEditor(draft('yellow'), { isNew: true }),
    // A complete sentence gets its reference; a word or phrase is copied as is.
    copy: () => (selectionHasFullSentence() ? `${selectedQuote()} — ${ref(draft('yellow'))}` : selectedQuote()),
    done: () => clearSelection(),
    extra: [
      bubbleBtn('Share to chat', ICONS.message, () => {
        // Each version's words apart (reading two side by side), each with its name.
        const main = selectedQuote('main'), alt = reader.altVersion ? selectedQuote('alt') : '';
        const mainVersion = main ? state.version : reader.altVersion;
        const verse = { book: state.pos.book, chapter: state.pos.chapter, start: Math.floor(start.v), end: Math.floor(end.v),
          version: mainVersion, label: versionInfo(mainVersion).short, text: (main || alt).slice(0, 2000),
          parts: main ? { main: selectedParts('main'), alt: alt ? selectedParts('alt') : [] } : { main: selectedParts('alt'), alt: [] },
          ...(main && alt ? { alt: { version: reader.altVersion, label: versionInfo(reader.altVersion).short, text: alt.slice(0, 2000) } } : {}) };
        clearSelection();
        shareVerse(verse);
      }),
      bubbleBtn('Commentary', ICONS.commentaryBooks, () => { const sel = inAlt ? null : { start, end }; clearSelection(); openCommentaryPage(Math.floor(start.v), sel); }),
    ],
    // One word: its dictionary entry. Several words: the selection translated, then each word to look up.
    // (The dictionary is English–Chinese, so it isn't offered on a Chinese version's text.)
    dictionary: !isChineseVersion(textVersion),
  });
  reader.toolbar = bar;
  document.body.append(bar);
  positionToolbar();
}

/* ----- Dictionary inside the selection bubble (ECDICT English–Chinese, words used in the Bible) ----- */
const dictFiles = new Map();
// Built-in data split by first letter: dict (ECDICT), wikt (Wiktionary's Chinese translations), wordnet (WordNet).
const letterFiles = new Map();
function letterFile(dir, letter) {
  const key = `${dir}/${letter}`;
  if (!letterFiles.has(key)) {
    const p = fetch(`/${dir}/${letter}.json`).then((r) => (r.ok ? r.json() : {}));
    letterFiles.set(key, p);
    p.catch(() => letterFiles.delete(key));
  }
  return letterFiles.get(key);
}
const wiktFor = async (w) => (await letterFile('wikt', w[0]).catch(() => ({})))[w] || null;
const wordnetFor = async (w) => (await letterFile('wordnet', w[0]).catch(() => ({})))[w] || null;
// English definitions for words ECDICT has none for: the Free Dictionary (online, Wiktionary), then WordNet (built in).
const definitions = new Map();
function englishFor(w, zhHint = '') {
  // "be的过去式" (past tense of be): an inflected word with no definitions of its own uses its base word's.
  const base = /^([a-z][a-z-]*)的/.exec(zhHint || '')?.[1];
  if (base && base !== w) {
    return englishFor(w).then(async (own) => own || (await englishFor(base).then((r) => (r ? { ...r, via: base } : null))));
  }
  if (!definitions.has(w)) {
    const p = api('GET', `/api/define/${encodeURIComponent(w)}`).then((r) => (r.en?.length ? { src: 'fd', groups: r.en } : null)).catch(() => null)
      .then(async (online) => {
        if (online) return online;
        const wn = await wordnetFor(w);
        if (!wn) return null;
        const groups = [];
        for (const [pos, d, ex] of wn) {
          let g = groups.find((x) => x.p === pos);
          if (!g) groups.push(g = { p: pos, defs: [] });
          if (g.defs.length < 3) g.defs.push(ex ? { d, ex } : { d });
        }
        return { src: 'wn', groups };
      });
    definitions.set(w, p);
    p.then((r) => { if (!r) definitions.delete(w); }); // try again next time (e.g. back online)
  }
  return definitions.get(w);
}
// Chinese lines from Wiktionary's translations by meaning (grouped by part of speech), for words ECDICT lacks.
// Specialist meanings that only clutter a Bible reader's dictionary.
const OFF_TOPIC = /^(computing|programming|chess|card games?|poker|sports?|baseball|cricket|golf|tennis|football|soccer|mathematics|physics|chemistry|electronics|slang|internet|video games?)\b|playing card|playing piece|\bchess\b/i;
function chineseLines(rows) {
  const byPos = [];
  for (const [pos, sense, zh] of rows) {
    if (OFF_TOPIC.test(sense)) continue;
    let g = byPos.find((x) => x.pos === pos);
    if (!g) byPos.push(g = { pos, items: [] });
    if (g.items.length < 4 && !g.items.some(([z]) => z === zh)) g.items.push([zh, sense]); // each Chinese word once
  }
  return h('div', { class: 'dict-zh dict-zh-wikt', lang: 'zh-Hans' }, ...byPos.map((g) => h('p', {},
    g.pos ? h('span', { class: 'dict-pos' }, g.pos + ' ') : null,
    ...g.items.flatMap(([zh, sense], i) => [i ? '；' : '', zh, sense ? h('span', { class: 'dict-sense', lang: 'en' }, ` ${sense}`) : null]))));
}
function englishLines(res, fallback) {
  const box = h('div', { class: 'dict-en' }, fallback ? '' : '…');
  res.then((r) => {
    // Leave out slang and informal meanings, and interjections when the word has others.
    const casual = /^\((?:[^)]*\b)?(slang|informal|vulgar|stereotypically|colloquial|internet|derogatory|offensive)\b/i;
    let groups = r?.groups.map((g) => ({ ...g, defs: g.defs.filter((x) => !casual.test(x.d)) })).filter((g) => g.defs.length) || [];
    if (groups.length > 1) groups = groups.filter((g) => g.p !== 'int.');
    if (r && !groups.length) r = null; else if (r) r = { ...r, groups };
    if (!r) { if (fallback) box.textContent = fallback; else box.remove(); positionToolbar(); return; }
    box.replaceChildren(r.via ? h('p', { class: 'dict-via' }, `From “${r.via}”`) : '', ...r.groups.slice(0, 3).map((g) => h('div', { class: 'dict-en-group' },
      ...g.defs.slice(0, 3).map((x, i) => h('p', {}, i ? null : h('span', { class: 'dict-pos' }, g.p + ' '), x.d, x.ex ? h('span', { class: 'dict-ex' }, ` “${x.ex}”`) : null)))));
    positionToolbar();
  });
  return box;
}
const dictKey = (w) => w.toLowerCase().replace(/[’']s$/, '').replace(/[^a-z-]/g, '').replace(/^-+|-+$/g, '');
function dictFile(letter) {
  if (!dictFiles.has(letter)) {
    const p = fetch(`/dict/${letter}.json`).then((r) => (r.ok ? r.json() : {}));
    dictFiles.set(letter, p);
    p.catch(() => dictFiles.delete(letter));
  }
  return dictFiles.get(letter);
}
async function lookUp(word) {
  const w = dictKey(word);
  if (!w || !/^[a-z]/.test(w)) return null;
  const e = (await dictFile(w[0]))[w];
  if (!e) return { word: w };
  const base = e.b ? { word: e.b, ...(await dictFile(e.b[0]))[e.b] } : null;
  return { word: w, ...e, base };
}

// Recorded pronunciations (fetched and kept by the server). One plays at a time.
let wordAudio = null;
// Fetch the recording (the reply says which source it came from), then play it from memory; nothing is stored.
async function playWord(word, accent, btn) {
  wordAudio?.pause();
  document.querySelectorAll('.pron.playing').forEach((b) => b.classList.remove('playing'));
  btn?.classList.add('playing');
  const fail = () => { btn?.classList.remove('playing'); toast(navigator.onLine === false ? 'Pronunciation needs a connection.' : `No ${tr(accent === 'uk' ? 'British' : 'American')} recording for “${word}”.`); };
  let blob, src;
  try {
    const res = await fetch(`/api/pronounce/${accent}/${encodeURIComponent(word)}`, { cache: 'no-store' });
    if (!res.ok) return fail();
    src = res.headers.get('X-Audio-Source') || '';
    blob = await res.blob();
  } catch { return fail(); }
  if (btn) setAudioSource(btn.querySelector('.au-src'), src);
  const url = URL.createObjectURL(blob);
  const a = new Audio(url);
  wordAudio = a;
  const done = () => { btn?.classList.remove('playing'); URL.revokeObjectURL(url); };
  a.addEventListener('ended', done);
  a.addEventListener('error', () => { done(); if (wordAudio === a) fail(); });
  a.play().catch(() => done());
}
const phoneticsCache = new Map();
function phoneticsFor(word) {
  if (!phoneticsCache.has(word)) {
    const p = api('GET', `/api/phonetics/${encodeURIComponent(word)}`);
    phoneticsCache.set(word, p);
    p.catch(() => phoneticsCache.delete(word));
  }
  return phoneticsCache.get(word);
}
// "UK /ɡreɪs/ 🔊": shows the dictionary's phonetic until the accent-specific one arrives.
// UK/US row for a word missing from the English dictionary (a name or place): shown only when phonetics exist.
function namePronRow(word) {
  const row = h('div', { class: 'dict-prons', hidden: true }, pronButton(word, 'uk'), pronButton(word, 'us'));
  phoneticsFor(word).then((p) => { if (p?.uk || p?.us) { row.hidden = false; positionToolbar(); } }).catch(() => {});
  return row;
}
// Where a phonetic came from: a small badge before it.
const PH_SOURCES = {
  freedict: ['F', 'Free Dictionary API (Wiktionary)'], mw: ['M', 'Merriam-Webster'], youdao: ['Y', 'Youdao'], wiktionary: ['W', 'Wiktionary'], 'ipa-dict': ['i', 'ipa-dict'], ecdict: ['E', 'ECDICT (offline dictionary)'],
};
// Long-press a pronunciation button: show where its phonetic and recording come from (instead of playing it).
function enableSourceLongPress(btn, accentName) {
  let timer = null, fired = false;
  btn.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    fired = false;
    clearTimeout(timer);
    timer = setTimeout(() => {
      fired = true;
      navigator.vibrate?.(8);
      const ph = btn.querySelector('.ph-src:not(.au-src)'), au = btn.querySelector('.au-src');
      const phName = PH_SOURCES[ph?.dataset.src]?.[1];
      let tip = null;
      const say = (rec) => { const t = `${accentName} phonetic: ${phName || 'none found'} · Recording: ${rec}`; if (tip) tip.set(t); else tip = tipAt(btn, t); };
      const auName = AU_SOURCES[au?.dataset.src]?.[1];
      if (auName) { say(auName); return; }
      // Not known yet: ask the server (it finds and keeps the recording; nothing is played or stored here).
      say('checking…');
      api('GET', `/api/pronounce-source/${btn.dataset.accent}/${encodeURIComponent(btn.dataset.word)}`).then(({ src }) => {
        if (src) setAudioSource(au, src);
        say(AU_SOURCES[src]?.[1] || 'none found');
      }).catch(() => say("couldn't check right now"));
    }, 450);
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) btn.addEventListener(ev, () => clearTimeout(timer));
  btn.addEventListener('pointermove', (e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 6) clearTimeout(timer); });
  // A long press shouldn't also play the sound or open the phone's own menu.
  btn.addEventListener('click', (e) => { if (fired) { e.stopImmediatePropagation(); e.preventDefault(); fired = false; } }, true);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
}

// Where a recording came from: a badge after the speaker (shown once known).
const AU_SOURCES = { youdao: ['Y', 'Youdao'], freedict: ['F', 'Free Dictionary API'] };
function setAudioSource(badge, src) {
  const s = AU_SOURCES[src];
  if (!badge || !s) return;
  badge.textContent = s[0];
  badge.dataset.src = src;
  badge.title = tr(`Recording from ${s[1]}`);
  refreshAudioBadge(badge);
}
// The recording badge only shows when the recording came from a different source than the phonetic.
function refreshAudioBadge(badge) {
  if (!badge?.dataset.src) return;
  const ph = badge.parentElement?.querySelector('.ph-src:not(.au-src)');
  // Hidden for Youdao recordings (the default), and when it matches the phonetic's source.
  badge.hidden = badge.dataset.src === 'youdao' || !!(ph && ph.dataset.src === badge.dataset.src);
}
function setPhSource(badge, src) {
  const s = PH_SOURCES[src];
  badge.hidden = !s;
  if (!s) { delete badge.dataset.src; refreshAudioBadge(badge.parentElement?.querySelector('.au-src')); return; }
  badge.textContent = s[0];
  badge.dataset.src = src;
  badge.title = tr(`Phonetic from ${s[1]}`);
  badge.hidden = src === 'youdao'; // Youdao is the default source for phonetics: no badge
  refreshAudioBadge(badge.parentElement?.querySelector('.au-src'));
}
function pronButton(word, accent, fallback) {
  const name = accent === 'uk' ? 'British' : 'American';
  const ipa = h('span', { class: 'ipa' + (fallback ? ' pending' : '') }, fallback ? `/${fallback}/` : '…');
  const badge = h('span', { class: 'ph-src', 'aria-hidden': 'true', hidden: true });
  if (fallback) setPhSource(badge, 'ecdict');
  const auBadge = h('span', { class: 'ph-src au-src', 'aria-hidden': 'true', hidden: true });
  const btn = h('button', { class: 'pron', dataset: { word, accent }, 'aria-label': `Play ${tr(name)} pronunciation of ${word}`, onclick: () => playWord(word, accent, btn) },
    h('span', { class: 'accent' }, accent.toUpperCase()), badge, ipa, svg(ICONS.speaker), auBadge);
  enableSourceLongPress(btn, name);
  phoneticsFor(word).then((p) => {
    const v = p?.[accent];
    setAudioSource(auBadge, p?.audio?.[accent]);
    if (v) { ipa.textContent = `/${v}/`; setPhSource(badge, p.src?.[accent] || 'youdao'); } else if (!fallback) { ipa.textContent = ''; setPhSource(badge, null); }
    ipa.classList.remove('pending');
    btn.setAttribute('aria-label', tr(`Play ${tr(name)} pronunciation of ${word}`) + (v ? `, /${v}/` : ''));
    positionToolbar();
  }).catch(() => { ipa.classList.remove('pending'); if (!fallback) ipa.textContent = ''; });
  return btn;
}

/* ----- Grammar analysis inside the bubble (compromise, MIT, runs on the phone) ----- */
let nlpReady = null;
function loadNlp() {
  nlpReady ??= new Promise((resolve, reject) => {
    if (window.nlp) return resolve(window.nlp);
    const sc = document.createElement('script');
    sc.src = '/vendor/compromise-14.19.0.js';
    sc.onload = () => (window.nlp ? resolve(window.nlp) : reject(new Error('missing')));
    sc.onerror = () => { nlpReady = null; reject(new Error('load')); };
    document.head.append(sc);
  });
  return nlpReady;
}

// Part of speech in Chinese (and English), most specific tag first.
const POS = [
  ['Copula', '系动词', 'linking verb'], ['Modal', '情态动词', 'modal verb'], ['Auxiliary', '助动词', 'auxiliary'],
  ['Verb', '动词', 'verb'], ['Possessive', '物主代词', 'possessive'], ['Pronoun', '代词', 'pronoun'],
  ['ProperNoun', '专有名词', 'proper noun'], ['Noun', '名词', 'noun'], ['Adjective', '形容词', 'adjective'],
  ['Adverb', '副词', 'adverb'], ['Preposition', '介词', 'preposition'], ['Conjunction', '连词', 'conjunction'],
  ['QuestionWord', '关系词', 'relative/question word'], ['Value', '数词', 'number'], ['Negative', '否定词', 'negative'],
];
const ARTICLES = new Set(['the', 'a', 'an']);
function posOf(term) {
  const tags = new Set(term.tags || []);
  if (tags.has('Determiner')) return ARTICLES.has(term.normal) ? ['冠词', 'article'] : ['限定词', 'determiner'];
  const hit = POS.find(([t]) => tags.has(t));
  return hit ? [hit[1], hit[2]] : ['其他', 'other'];
}
const TENSE = { PastTense: '过去时', PresentTense: '现在时', FutureTense: '将来时' };
function describeVerb(v) {
  const g = v.verb?.grammar || {};
  const form = g.form || '';
  const parts = [];
  // has/have/had + past participle is a perfect tense (the library reports "has been made" as plain present).
  const perfect = /\b(has|have|had)(n[’']t)?\s+\S/i.test(v.text) ? (/\bhad/i.test(v.text) ? '过去完成时' : '现在完成时') : '';
  if (perfect) parts.push(perfect);
  else if (/perfect/.test(form)) parts.push(g.tense === 'PastTense' ? '过去完成时' : g.tense === 'FutureTense' ? '将来完成时' : '现在完成时');
  else if (/progressive|continuous/.test(form)) parts.push(`${TENSE[g.tense] ? TENSE[g.tense].replace('时', '') : ''}进行时`);
  else if (g.tense && TENSE[g.tense]) parts.push(`一般${TENSE[g.tense]}`);
  if (g.passive || /passive/.test(form)) parts.push('被动语态');
  if (v.verb?.negative || /n[’']t\b|\bnot\b/i.test(v.text)) parts.push('否定');
  if (/infinitive/.test(form)) parts.push('不定式');
  return parts.join(' · ') || '动词';
}

// Show one explanation at a time in the grammar panel: open this one (or close it if it's already open).
function toggleExplain(btn, exp, text) {
  const wasOpen = btn.getAttribute('aria-expanded') === 'true';
  const scope = btn.closest('.dict') || btn.parentElement;
  scope.querySelectorAll('.g-explain').forEach((e) => { e.hidden = true; });
  scope.querySelectorAll('.g-row, .g-word').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  if (!wasOpen) { exp.textContent = text(); exp.hidden = false; btn.setAttribute('aria-expanded', 'true'); }
  positionToolbar();
}

// What each preposition usually tells you, for explaining prepositional phrases.
const PREP_ROLE = {
  in: '时间或地点（在…里/在…时候）', at: '时间或地点（在…）', on: '时间或地点（在…上）', into: '方向（进入…）',
  to: '方向或对象（到…/向…）', unto: '方向或对象（到…/向…）', toward: '方向（朝着…）', towards: '方向（朝着…）',
  from: '来源或起点（从…）', through: '途径或手段（借着/通过…）', by: '方式或动作的执行者（靠…/被…）',
  with: '伴随或方式（与…一起/用…）', without: '条件或方式（没有…）', for: '目的或对象（为了…/给…）',
  about: '涉及的内容（关于…）', after: '时间（在…之后）', before: '时间或位置（在…之前）', among: '范围（在…中间）',
  upon: '位置或对象（在…上/临到…）', under: '位置（在…下面）', over: '位置或范围（在…之上/遍及…）', of: '所属或性质（…的）',
  as: '身份或方式（作为…/像…）', like: '比较（像…）', against: '对立（反对…/对着…）', within: '范围（在…之内）', out: '方向（向外）',
};
const VERB_MEANING = {
  一般过去时: '一般过去时表示过去发生的动作或过去存在的状态。',
  一般现在时: '一般现在时表示现在的状态、经常发生的动作或普遍的真理。',
  一般将来时: '一般将来时（will/shall + 动词原形）表示将来要发生的动作。',
  现在完成时: '现在完成时（have/has + 过去分词）表示过去发生的动作对现在仍有影响，或一直持续到现在。',
  过去完成时: '过去完成时（had + 过去分词）表示在过去某个时间之前已经完成的动作。',
  将来完成时: '将来完成时（will have + 过去分词）表示到将来某时会已经完成的动作。',
  被动语态: '被动语态（be + 过去分词）：主语是动作的承受者，强调“被怎样”，不强调是谁做的。',
  否定: '句中有 not（或 n’t），表示否定。',
  不定式: '不定式（to + 动词原形）常表示目的或将要做的事。',
};
const q = (x) => `“${x}”`;

// Grammar of a passage, as elements to show in the Translate panel. Every part can be tapped for an
// explanation of what it does in this sentence.
async function analyzeGrammar(text) {
  let nlp;
  try { nlp = await loadNlp(); } catch { return [h('p', { class: 'dict-muted' }, "Couldn't load the grammar tool. Check your connection and try again.")]; }
  const sections = nlp(text).sentences().json().map((sj) => {
    const doc = nlp(sj.text);
    const terms = (doc.json()[0]?.terms || []).filter((t) => t.text.trim()); // drop the hidden "not" of contractions
    const tagsOf = (t) => new Set(t?.tags || []);
    const strip = (x) => String(x || '').split(/[,.;:!?]/)[0].trim();
    const verbs = doc.verbs().json();
    const mainVerb = verbs[0];
    const isPassive = !!(mainVerb && (mainVerb.verb?.grammar?.passive || /passive/.test(mainVerb.verb?.grammar?.form || '')));
    const isCopula = !!(mainVerb && mainVerb.terms?.some((t) => (t.tags || []).includes('Copula')) && !isPassive);
    // "There came a man": there only introduces the sentence; the real subject comes after the verb.
    const isThere = terms[0]?.normal === 'there' && tagsOf(terms[1]).has('Verb');

    const words = h('div', { class: 'g-words' });
    const wordExp = h('p', { class: 'g-explain', hidden: true });
    const labels = terms.map((t, i) => {
      let [zh, en] = posOf(t);
      const next = terms[i + 1];
      if (i > 0 && ['that', 'which', 'who', 'whom', 'whose'].includes(t.normal) && next && ['Verb', 'Auxiliary', 'Copula', 'Modal'].some((g) => tagsOf(next).has(g))) [zh, en] = ['关系代词', 'relative pronoun'];
      if (i === 0 && isThere) [zh, en] = ['引导词', 'introductory there'];
      return [zh, en];
    });

    const rows = [];
    const row = (key, value, explain) => rows.push({ key, value, explain });
    const s = sj.sentence || {};
    const firstSubj = terms.find((t) => t.normal === String(s.subject || '').split(' ')[0]);
    const verbText = strip(s.verb);
    const verbDesc = mainVerb ? describeVerb(mainVerb) : '';
    if (isThere && s.verb) {
      const subj = strip(s.predicate);
      row('主语 Subject', subj, `${q(subj)}是真正的主语。句子以 There 开头，There 只是引导词，本身没有意思；它让主语放到动词${q(verbText)}后面，用来引出一个新出现的人或事物（“有…来了/有…”）。`);
      row('谓语 Verb', verbText, `${q(verbText)}是谓语，说明主语${q(subj)}做了什么或怎样存在。这里是${verbDesc}。`);
    } else if (s.subject && s.verb && firstSubj && !tagsOf(firstSubj).has('Preposition')) {
      const subj = strip(s.subject);
      row('主语 Subject', subj, `${q(subj)}是主语，这句话讲的就是它。` + (isPassive
        ? `本句是被动语态，${q(subj)}是动作${q(verbText)}的承受者（“被…”），而不是发出者。`
        : isCopula ? `谓语是系动词${q(verbText)}，后面的部分用来说明${q(subj)}是什么或怎么样。` : `它是动作${q(verbText)}的发出者。`));
      row('谓语 Verb', verbText, `${q(verbText)}是谓语，说明主语${q(subj)}` + (isPassive ? '遭受了什么动作' : isCopula ? '是什么、在哪里或处于什么状态' : '做了什么') + `。这里是${verbDesc}。`);
      const rest = strip(s.predicate);
      if (rest) {
        const restFirst = terms.find((t) => t.normal === rest.split(' ')[0].toLowerCase());
        const prep = restFirst && tagsOf(restFirst).has('Preposition') ? restFirst.normal : null;
        row('其余 Rest', rest, prep
          ? `${q(rest)}以介词${q(prep)}开头，是介词短语作状语，表示${PREP_ROLE[prep] || '动作的相关情况'}，补充说明谓语${q(verbText)}。`
          : ['that', 'which', 'who', 'whom'].includes(rest.split(' ')[0].toLowerCase())
            ? `${q(rest)}是一个从句，修饰前面的名词，说明它是怎样的。`
            : isCopula ? `${q(rest)}是表语，跟在系动词${q(verbText)}后面，说明主语${q(subj)}是什么或怎么样。`
              : `${q(rest)}是宾语，是动作${q(verbText)}的对象（承受这个动作的人或事物）。`);
      }
    }
    for (const v of verbs) {
      const desc = describeVerb(v);
      const copula = v.terms?.some((t) => (t.tags || []).includes('Copula')) && !/被动语态/.test(desc);
      const meaning = desc.split(' · ').map((p) => VERB_MEANING[p] || '').join('');
      row('动词 Verb', `${strip(v.text)} — ${desc}`, `${q(strip(v.text))}：${meaning}` + (copula ? '它是系动词（be 的一种形式），本身意思很弱，作用是把主语和后面的说明部分连接起来。' : ''));
    }
    const prepPhrases = doc.match('#Preposition (#Determiner|#Possessive)? #Adjective? #Noun+').out('array').map(strip).filter(Boolean);
    const seen = new Set();
    for (const p of prepPhrases) {
      if (seen.has('p' + p)) continue;
      seen.add('p' + p);
      const [prep, ...objWords] = p.split(/\s+/);
      const at = terms.findIndex((t) => t.text.replace(/[,.;:!?]+$/, '') === prep);
      const before = at > 0 ? terms[at - 1] : null;
      // "of" after a noun describes that noun (定语); other prepositions here describe the action (状语).
      const modifiesNoun = prep.toLowerCase() === 'of' && before && tagsOf(before).has('Noun');
      row('介词短语', p, `${q(p)}是介词短语：介词${q(prep)} + ${q(objWords.join(' '))}。它表示${PREP_ROLE[prep.toLowerCase()] || '相关的情况'}，` +
        (modifiesNoun ? `用来修饰前面的名词（作定语）。` : `用来说明动作或状态发生的情况（作状语）。`));
    }
    const subjText = isThere ? strip(s.predicate) : strip(s.subject);
    for (const raw of doc.nouns().out('array')) {
      const np = strip(raw.replace(/^(and|or|but)\s+/i, ''));
      if (np.split(/\s+/).length < 2 || seen.has('n' + np)) continue;
      seen.add('n' + np);
      const head = np.split(/\s+/).pop();
      const inPrep = prepPhrases.find((p) => p.toLowerCase().endsWith(np.toLowerCase()));
      const role = np.toLowerCase() === subjText.toLowerCase() ? '作主语'
        : inPrep ? `作介词${q(inPrep.split(' ')[0])}的宾语，和介词一起组成介词短语${q(inPrep)}`
          : isCopula ? '作表语，说明主语是什么' : '作宾语，是动作的对象';
      row('名词短语', np, `${q(np)}是名词短语，中心词是${q(head)}，前面的词（冠词、形容词或物主代词）修饰它。在这句话里它${role}。`);
    }

    // Each coloured word is a button too: what that word does in this sentence.
    const clean = (t) => t.text.replace(/[,.;:!?]+$/, '');
    const nextContent = (i) => terms.slice(i + 1).find((x) => !tagsOf(x).has('Determiner') && !tagsOf(x).has('Adjective') && !tagsOf(x).has('Possessive')) || terms[i + 1];
    const subjWords = new Set(subjText.toLowerCase().split(/\s+/));
    const explainWord = (t, i) => {
      const [zh] = labels[i];
      const w = clean(t), lw = w.toLowerCase(), nx = nextContent(i), next = nx ? clean(nx) : '';
      const prev = terms.slice(0, i).reverse().find((x) => !tagsOf(x).has('Determiner') && !tagsOf(x).has('Adjective'));
      const phrase = prepPhrases.find((p) => p.split(/\s+/).map((x) => x.toLowerCase()).includes(lw));
      const verbOf = verbs.find((v) => v.terms?.some((x) => x.text.replace(/[,.;:!?]+$/, '').toLowerCase() === lw));
      const nounRole = () => {
        if (prev && tagsOf(prev).has('Preposition') && phrase) return `是介词${q(clean(prev))}的宾语，和它组成介词短语${q(phrase)}。`;
        if (subjWords.has(lw)) return isPassive ? '在这句话里属于主语部分，是动作的承受者。' : '在这句话里属于主语部分，是句子讲述的对象。';
        if (prev && tagsOf(prev).has('Copula')) return `跟在系动词${q(clean(prev))}后面作表语，说明主语是什么。`;
        if (prev && tagsOf(prev).has('Verb')) return `跟在动词${q(clean(prev))}后面作宾语，是这个动作的对象。`;
        return '';
      };
      switch (zh) {
        case '冠词': return lw === 'the'
          ? `${q(w)}是定冠词，表示特指——说的是特定的、双方都知道的那个${next ? q(next) : ''}。`
          : `${q(w)}是不定冠词，表示“一个”，泛指，常用来引出第一次提到的${next ? q(next) : ''}。`;
        case '限定词': return `${q(w)}是限定词，放在名词前面，限定${next ? q(next) : '后面名词'}的范围或数量。`;
        case '引导词': return `${q(w)}在这里是引导词，本身没有“那里”的意思，只是把真正的主语放到动词后面，引出新出现的人或事物。`;
        case '专有名词': return `${q(w)}是专有名词（首字母大写），表示特定的人、事物或称呼。` + nounRole();
        case '名词': return `${q(w)}是名词，表示人、事物或概念。` + nounRole();
        case '代词': return `${q(w)}是代词，代替前面提到过或彼此知道的人或事物，避免重复。` + nounRole();
        case '物主代词': return `${q(w)}是物主代词，表示“…的”，说明后面的${next ? q(next) : '事物'}属于谁。`;
        case '系动词': return `${q(w)}是系动词（be 的${t.tags?.includes('PastTense') ? '过去式' : '一种形式'}），意思是“是/在/存在”，作用是把主语和后面说明主语的部分连接起来。`;
        case '助动词': return `${q(w)}是助动词，本身没有完整意思，帮助${verbOf ? q(strip(verbOf.text)) : '主要动词'}构成时态、语态或否定（${verbOf ? describeVerb(verbOf) : ''}）。`;
        case '情态动词': return `${q(w)}是情态动词，表示能力、可能、允许或必须等语气，后面跟动词原形。`;
        case '动词': {
          const desc = verbOf ? describeVerb(verbOf) : '';
          if (/被动语态/.test(desc) && t.tags?.includes('PastTense')) return `${q(w)}是过去分词，和前面的 be 动词一起构成被动语态${q(strip(verbOf.text))}，表示主语“被${w}”。`;
          return `${q(w)}是动词，表示动作或状态。` + (desc ? `这里是${desc}。` : '');
        }
        case '介词': return `${q(w)}是介词，` + (phrase ? `引出介词短语${q(phrase)}，` : '') + `表示${PREP_ROLE[lw] || '相关的关系'}。`;
        case '连词': {
          const left = terms.slice(0, i).map(clean).join(' ').split(/\band\b|\bbut\b|\bor\b/i).pop().trim();
          const right = terms.slice(i + 1).map(clean).join(' ').split(/\band\b|\bbut\b|\bor\b/i)[0].trim();
          const kind = { and: '并列连词，表示“和/并且”，前后两部分地位相同', but: '转折连词，表示“但是”，后面的意思与前面相对', or: '选择连词，表示“或者”', for: '连词，表示原因“因为”', so: '连词，表示结果“所以”', nor: '连词，表示“也不”' }[lw] || '连词，连接前后两部分';
          return `${q(w)}是${kind}。它连接${left ? q(left) : '前面的部分'}和${right ? q(right) : '后面的部分'}。`;
        }
        case '形容词': return prev && tagsOf(prev).has('Copula')
          ? `${q(w)}是形容词，跟在系动词后面作表语，描述主语的性质或状态。`
          : `${q(w)}是形容词，修饰后面的${next ? q(next) : '名词'}，说明它是什么样的。`;
        case '副词': return `${q(w)}是副词，修饰动词、形容词或整个句子，说明方式、程度、时间或地点。`;
        case '关系代词': return `${q(w)}是关系代词，引导一个从句来修饰前面的${prev ? q(clean(prev)) : '名词'}，说明它是怎样的。`;
        case '关系词': return `${q(w)}是关系词，引导从句，修饰或说明前面的${prev ? q(clean(prev)) : '名词'}。`;
        case '否定词': return `${q(w)}表示否定。`;
        case '数词': return `${q(w)}是数词，表示数量或顺序。`;
        default: return `${q(w)}：${zh}。`;
      }
    };
    terms.forEach((t, i) => {
      const [zh, en] = labels[i];
      const chip = h('button', { class: 'g-word', type: 'button', title: en, 'aria-expanded': 'false', dataset: { pos: en.split(/[ /]/)[0] },
        onclick: () => toggleExplain(chip, wordExp, () => explainWord(t, i)) },
      h('span', { class: 'g-text' }, clean(t)), h('span', { class: 'g-pos' }, zh));
      words.append(chip);
    });

    // Each part is a button; tapping it shows (or hides) what that part does in this sentence.
    const list = h('div', { class: 'g-rows' });
    // Identical parts (e.g. "was — 一般过去时" three times) are listed once, with a count.
    const merged = [];
    for (const r of rows) {
      const same = merged.find((m) => m.key === r.key && m.value === r.value);
      if (same) same.count++; else merged.push({ ...r, count: 1 });
    }
    for (const r of merged) {
      const exp = h('p', { class: 'g-explain', hidden: true });
      const btn = h('button', { class: 'g-row', type: 'button', 'aria-expanded': 'false', onclick: () => toggleExplain(btn, exp, () => r.explain + (r.count > 1 ? `（这句话里出现了 ${r.count} 次。）` : '')) },
        h('span', { class: 'g-key' }, r.key), h('span', { class: 'g-val' }, r.value, r.count > 1 ? h('span', { class: 'g-count' }, ` ×${r.count}`) : null));
      list.append(btn, exp);
    }
    return h('section', { class: 'g-sentence' }, words, wordExp, list);
  });
  return [...sections, h('p', { class: 'g-note' }, 'Tap a part to see what it does. Automatic analysis (compromise) · may be wrong for unusual word order')];
}

// Bible dictionary (Nave's/Torrey's, Chinese and English, via the server).
// Whether a word has topics is a cheap check against the server's built-in index; the text is fetched on tap.
const bibleTopicsCache = new Map();
function bibleTopicsFor(word) {
  const w = String(word || '').toLowerCase();
  if (!w) return Promise.resolve({ topics: [], easton: false, isbe: false });
  if (!bibleTopicsCache.has(w)) {
    bibleTopicsCache.set(w, api('GET', `/api/bible-dictionary/${encodeURIComponent(w)}`)
      .then((r) => ({ topics: r.topics || [], easton: !!r.easton, isbe: !!r.isbe }))
      .catch(() => { bibleTopicsCache.delete(w); return { topics: [], easton: false, isbe: false }; }));
  }
  return bibleTopicsCache.get(w);
}
const bibleTextCache = new Map();
function bibleTextFor(word, lang) {
  const key = `${lang}/${word}`;
  if (!bibleTextCache.has(key)) {
    const p = api('GET', `/api/bible-dictionary/${encodeURIComponent(word)}/${lang}`);
    bibleTextCache.set(key, p);
    p.catch(() => bibleTextCache.delete(key));
  }
  return bibleTextCache.get(key);
}
const wikiCache = new Map();
function wikiFor(word) {
  const w = String(word || '').toLowerCase();
  if (!wikiCache.has(w)) {
    const p = api('GET', `/api/wiki/${encodeURIComponent(w)}`);
    wikiCache.set(w, p);
    p.catch(() => wikiCache.delete(w));
  }
  return wikiCache.get(w);
}
// The Wikipedia entry: Chinese first (when Wikipedia has it), then English, each linking to the full article.
// One language of the Wikipedia entry ('zh': 维基百科, 'en': Wikipedia), linking to the full article.
// Where a word comes from, when English took it straight from Hebrew, Aramaic, Greek… (public/origins.json, built from
// Wiktionary by scripts/build-word-origins.mjs). Loaded the first time it's needed.
const ORIGIN_LANGS = {
  he: ['Hebrew', '希伯来语'], hbo: ['Biblical Hebrew', '希伯来语'], 'he-old': ['Hebrew', '希伯来语'], arc: ['Aramaic', '亚兰语'], 'arc-imp': ['Aramaic', '亚兰语'],
  'arc-bib': ['Aramaic', '亚兰语'], syc: ['Syriac', '叙利亚语'], grc: ['Ancient Greek', '古希腊语'], 'grc-koi': ['Koine Greek', '通用希腊语'], el: ['Greek', '希腊语'],
  akk: ['Akkadian', '阿卡德语'], egy: ['Egyptian', '古埃及语'], peo: ['Old Persian', '古波斯语'], fa: ['Persian', '波斯语'], phn: ['Phoenician', '腓尼基语'],
  uga: ['Ugaritic', '乌加里特语'], sux: ['Sumerian', '苏美尔语'],
};
let originsFile = null;
async function originFor(token, key) {
  originsFile ??= fetch('/origins.json').then((r) => (r.ok ? r.json() : {})).catch(() => { originsFile = null; return {}; });
  const all = await originsFile;
  const o = all[token] || all[key] || all[token.toLowerCase()];
  const names = o && ORIGIN_LANGS[o.lang];
  return names ? { ...o, en: names[0], zh: names[1] } : null;
}

// Translating an entry that isn't in the interface language. Long text goes in pieces (the translation service takes up
// to 600 characters), a few at a time, up to about 4,000 characters; each piece is remembered.
const TRANSLATE_MAX = 4000;
const translatedPieces = new Map();
function translatePiece(piece) {
  if (!translatedPieces.has(piece)) {
    const p = api('POST', '/api/translate', { text: piece }).then((r) => r.text);
    translatedPieces.set(piece, p);
    p.catch(() => translatedPieces.delete(piece));
  }
  return translatedPieces.get(piece);
}
async function translateLong(text) {
  let src = String(text).trim();
  const cut = src.length > TRANSLATE_MAX;
  if (cut) src = src.slice(0, TRANSLATE_MAX).replace(/\s+\S*$/, '');
  // Paragraphs, then sentences, each piece at most ~550 characters.
  const pieces = [];
  for (const para of src.split('\n')) {
    const parts = [];
    let cur = '';
    for (const sentence of para.match(/[^.!?。！？]+[.!?。！？]*[”"’)]*\s*/g) || [para]) {
      if (cur && (cur + sentence).length > 550) { parts.push(cur); cur = ''; }
      cur += sentence.length > 550 ? sentence.slice(0, 550) : sentence;
    }
    if (cur.trim()) parts.push(cur);
    pieces.push(parts.length ? parts : ['']);
  }
  const flat = pieces.flat().filter((x) => x.trim());
  const out = new Map();
  let next = 0, failed = 0, lastErr = null;
  await Promise.all(Array.from({ length: 2 }, async () => {
    while (next < flat.length) {
      const piece = flat[next++];
      // A piece that can't be translated (after one more try) stays as it is.
      let text = null;
      for (let attempt = 0; attempt < 2 && text == null; attempt++) {
        try { text = await translatePiece(piece.trim()); } catch (err) { lastErr = err; if (err instanceof OfflineError || err.status === 404) break; }
      }
      if (text == null) failed++;
      out.set(piece, text ?? piece.trim());
    }
  }));
  if (failed === flat.length && lastErr) throw lastErr;
  const joiner = LANG === 'zh' ? '' : ' ';
  return pieces.map((parts) => parts.filter((x) => x.trim()).map((x) => out.get(x)).join(joiner)).join('\n') + (cut ? '…' : '');
}
// A 翻译 / Translate button for an entry: shows the translation in place of the text; tapped again, the original.
function translateButton(getText, textEl, moreBtn, showOriginal) {
  let translated = false;
  const btn = h('button', { class: 'bd-translate', type: 'button', onclick: async (e) => {
    e.stopPropagation();
    if (translated) {
      translated = false; btn.textContent = tr('Translate'); showOriginal(); if (moreBtn) moreBtn.hidden = false;
      positionToolbar(); return;
    }
    if (btn.classList.contains('loading')) return;
    btn.classList.add('loading');
    try {
      const text = await translateLong(getText());
      translated = true;
      textEl.textContent = text;
      if (moreBtn) moreBtn.hidden = true;
      btn.textContent = tr('Original');
    } catch (err) {
      toast(err instanceof OfflineError ? 'Translation needs a connection.' : err.message);
    }
    btn.classList.remove('loading');
    positionToolbar();
  } }, 'Translate');
  return btn;
}

function wikiSection(found, lang) {
  const zh = lang === 'zh', x = found[lang];
  const LIMIT = zh ? 150 : 300;
  const text = h('p', { class: 'bd-text' + (zh ? '' : ' wiki-en') }, x.text.length > LIMIT ? shorten(x.text, LIMIT) : x.text);
  linkBibleRefs(text, null);
  const more = x.text.length > LIMIT ? h('button', { class: 'text-btn bd-more', type: 'button', onclick: () => {
    const open = more.textContent === tr('More');
    text.textContent = open ? x.text : shorten(x.text, LIMIT);
    linkBibleRefs(text, null);
    more.textContent = tr(open ? 'Less' : 'More');
    positionToolbar();
  } }, 'More') : null;
  return h('section', { class: 'bd wiki src-wiki', lang: zh ? 'zh-Hans' : 'en' },
    h('div', { class: 'bd-head' }, zh ? '维基百科' : 'Wikipedia', h('span', { class: 'bd-src' }, ` · ${found.license}`)),
    h('div', { class: 'bd-entry' },
      h('div', { class: 'bd-term-row' }, h('div', { class: 'bd-term' + (zh ? '' : ' wiki-term-en') }, x.title),
        (zh ? 'zh' : 'en') !== LANG ? translateButton(() => x.text, text, more, () => {
          text.textContent = x.text.length > LIMIT ? shorten(x.text, LIMIT) : x.text; if (more) more.textContent = tr('More');
        }) : null), text,
      h('div', { class: 'wiki-actions' }, more, h('a', { class: 'wiki-link', href: x.url, target: '_blank', rel: 'noopener noreferrer' }, zh ? '在维基百科阅读' : 'Read on Wikipedia'))));
}
// The dictionary bubble's sources, in the person's order (the ✎ after the buttons edits it), and which may open by
// themselves (up to DICT_AUTO_MAX): of those switched on, the first that has the word opens — just that one (English:
// its definition is shown; otherwise it waits behind its button). Theology and Doctrine are one item.
const DICT_SOURCES = ['english', 'theology', 'easton', 'isbe', 'greek', 'topical', 'hebrew', 'wiki']; // (the starting order)
const DICT_AUTO = ['english', 'theology', 'easton', 'isbe']; // (switched on to start with)
const DICT_AUTO_MAX = 4;
function dictPrefs() {
  const p = store.get('dictSources', null) || {};
  const known = (list) => list.filter((k, i) => DICT_SOURCES.includes(k) && list.indexOf(k) === i);
  const order = known(Array.isArray(p.order) ? p.order : []);
  for (const k of DICT_SOURCES) if (!order.includes(k)) order.push(k);
  return { order, auto: new Set((Array.isArray(p.auto) ? known(p.auto) : DICT_AUTO).slice(0, DICT_AUTO_MAX)) };
}
const dictSourceLabel = (k) => ({ english: 'English definition', theology: 'Theology & Doctrine', easton: 'Easton', isbe: 'ISBE',
  topical: LANG === 'zh' ? '主题查经' : 'Topical Bible', greek: LANG === 'zh' ? '希腊文' : 'Greek', hebrew: LANG === 'zh' ? '希伯来文' : 'Hebrew',
  wiki: LANG === 'zh' ? '维基百科' : 'Wikipedia' })[k];
// Edit them: press and hold a row and drag it; its switch says whether it may open by itself. onChange: after each change.
function editDictSources(onChange) {
  openSheet((close) => {
    const p = dictPrefs();
    let list;
    const save = () => {
      store.set('dictSources', { order: [...list.querySelectorAll('.manage-row')].map((r) => r.dataset.id), auto: [...p.auto] });
      onChange?.();
    };
    const rowFor = (k) => {
      const name = dictSourceLabel(k);
      const sw = h('input', { type: 'checkbox', class: 'switch', checked: p.auto.has(k), 'aria-label': `${tr('Opens by itself')}: ${tr(name)}`,
        onchange: () => { if (sw.checked) p.auto.add(k); else p.auto.delete(k); full(); save(); } });
      const row = h('div', { class: 'manage-row draggable', role: 'listitem', tabindex: 0, dataset: { id: k },
        onkeydown: (e) => { // (the arrow keys move it too)
          const sib = { ArrowUp: row.previousElementSibling, ArrowDown: row.nextElementSibling }[e.key];
          if (!sib || e.target !== row) return;
          e.preventDefault();
          if (e.key === 'ArrowUp') sib.before(row); else sib.after(row);
          row.focus(); save();
        } },
      h('span', { class: 'grip', 'aria-hidden': 'true' }, svg(ICONS.grip)),
      h('div', { class: 'manage-info' }, h('div', { class: 'manage-name' }, tr(name))), // (a content class: translated here)
      sw);
      enableHoldToDrag(row, save);
      return row;
    };
    list = h('div', { class: 'mine-list', role: 'list', 'aria-label': 'Dictionary sources, in order' }, ...p.order.map(rowFor));
    // (Four on: the others can't be switched on till one is switched off.)
    const full = () => list.querySelectorAll('.switch').forEach((x) => { x.disabled = !x.checked && p.auto.size >= DICT_AUTO_MAX; });
    full();
    return [
      h('div', { class: 'manage-head' }, h('h2', {}, 'Dictionary buttons'), h('button', { class: 'filled-btn', type: 'button', onclick: close }, 'Done')),
      h('p', { class: 'hint' }, 'Press and hold one, then drag it to change the order. Switch on up to 4: the first of them the word has opens by itself.'),
      list,
      h('div', { class: 'sheet-actions' }, h('button', { class: 'text-btn', type: 'button', onclick: () => {
        store.del('dictSources'); onChange?.(); close(); editDictSources(onChange);
      } }, 'Reset')),
    ];
  }, { label: 'Dictionary buttons' });
}
// Easton's Bible Dictionary and the ISBE (built in on the server, public domain).
const encyclopediaCache = new Map();
function encyclopediaFor(source, word) {
  const key = `${source}/${word}`;
  if (!encyclopediaCache.has(key)) {
    const p = api('GET', `/api/encyclopedia/${source}/${encodeURIComponent(word)}`);
    encyclopediaCache.set(key, p);
    p.catch(() => encyclopediaCache.delete(key));
  }
  return encyclopediaCache.get(key);
}
// OSIS book abbreviations, in Bible order (the same order as state.books).
const OSIS_BOOKS = 'Gen Exod Lev Num Deut Josh Judg Ruth 1Sam 2Sam 1Kgs 2Kgs 1Chr 2Chr Ezra Neh Esth Job Ps Prov Eccl Song Isa Jer Lam Ezek Dan Hos Joel Amos Obad Jonah Mic Nah Hab Zeph Hag Zech Mal Matt Mark Luke John Acts Rom 1Cor 2Cor Gal Eph Phil Col 1Thess 2Thess 1Tim 2Tim Titus Phlm Heb Jas 1Pet 2Pet 1John 2John 3John Jude Rev'.split(' ');
// Text with ⟦Gen.6.8|Gen. 6:8⟧ references -> text and tappable reference buttons (like the Bible dictionary's).
// ⟦@abraham|ABRAHAM⟧ links to another entry: tapping it calls onXref('abraham').
function osisLinks(text, onXref = null) {
  const out = [];
  let last = 0;
  for (const m of String(text).matchAll(/⟦([^|⟧]*)\|([^⟧]*)⟧/g)) {
    out.push(text.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1].startsWith('@')) {
      const key = m[1].slice(1);
      out.push(onXref ? h('button', { class: 'xref', type: 'button', title: `Look up ${key}`, onclick: (e) => { e.stopPropagation(); onXref(key); } }, m[2]) : m[2]);
      continue;
    }
    const [from, to] = m[1].split('-');
    const [b, c, v] = from.split('.'), end = to?.split('.');
    const meta = state.books?.[OSIS_BOOKS.indexOf(b)];
    const ch = +c, v1 = v ? +v : null;
    const v2 = end && end[0] === b && +end[1] === ch && end[2] ? +end[2] : v1;
    if (!meta || !(ch >= 1 && ch <= meta.chapters)) { out.push(m[2]); continue; }
    out.push(h('button', { class: 'vref', type: 'button', title: 'Open in the Bible', onclick: (e) => { e.stopPropagation(); openReference(meta.id, ch, v1, v2); } }, m[2]));
  }
  out.push(text.slice(last));
  return out.filter((x) => x !== '');
}
const plainOsis = (text) => String(text).replace(/⟦[^|⟧]*\|([^⟧]*)⟧/g, '$1');
// Cut text with references at a word boundary, never inside a reference.
function shortenOsis(full, limit) {
  let n = 0, i = 0;
  while (i < full.length && n < limit) {
    if (full[i] === '⟦') { const j = full.indexOf('⟧', i); n += plainOsis(full.slice(i, j + 1)).length; i = j + 1; } else { n++; i++; }
  }
  return i >= full.length ? full : `${full.slice(0, i).replace(/\s+[^\s⟧]*$/, '')}…`;
}
function encyclopediaSection(found, source, onXref) {
  const LIMIT = source === 'isbe' ? 420 : 360;
  return h('section', { class: `bd bd-english src-${source}`, lang: 'en' },
    h('div', { class: 'bd-head' }, source === 'isbe' ? 'ISBE' : 'Easton', h('span', { class: 'bd-src' }, ` · ${found.source}`)),
    ...found.entries.map((entry) => {
      const full = entry.text, long = plainOsis(full).length > LIMIT;
      const text = h('p', { class: 'bd-text' }, ...osisLinks(long ? shortenOsis(full, LIMIT) : full, onXref));
      linkBibleRefs(text, null);
      const more = long ? h('button', { class: 'text-btn bd-more', type: 'button', onclick: () => {
        const open = more.textContent === tr('More');
        text.replaceChildren(...osisLinks(open ? full : shortenOsis(full, LIMIT), onXref));
        linkBibleRefs(text, null);
        more.textContent = tr(open ? 'Less' : 'More');
        positionToolbar();
      } }, 'More') : null;
      // Easton and the ISBE are in English: in the Chinese interface, a 翻译 button.
      const trBtn = LANG === 'zh' ? translateButton(() => plainOsis(full), text, more, () => {
        text.replaceChildren(...osisLinks(long ? shortenOsis(full, LIMIT) : full, onXref)); if (more) more.textContent = tr('More');
      }) : null;
      return h('div', { class: 'bd-entry' }, h('div', { class: 'bd-term-row' }, h('div', { class: 'bd-term bd-term-en' }, entry.term.toLowerCase()), trBtn), text, more);
    }));
}
// Cut a long entry at a word boundary, without leaving an empty bullet line at the end.
const shorten = (full, limit) => `${full.slice(0, limit).replace(/\s+\S*$/, '').replace(/\n[•·\s]*$/, '')}…`;
function bibleSection(found, { english = false } = {}) {
  const LIMIT = english ? 360 : 260;
  return h('section', { class: 'bd src-bd' + (english ? ' bd-english' : ''), lang: english ? 'en' : 'zh-Hans' },
    h('div', { class: 'bd-head' }, english ? 'Topical Bible' : '主题查经', h('span', { class: 'bd-src' }, ` · ${found.source}`)),
    ...found.entries.map((entry) => {
      const full = entry.text;
      const long = full.length > LIMIT;
      const text = h('p', { class: 'bd-text' }, ...withVerseLinks(long ? shorten(full, LIMIT) : full));
      linkBibleRefs(text, null);
      const more = long ? h('button', { class: 'text-btn bd-more', type: 'button', onclick: () => {
        const open = more.textContent === tr('More');
        text.replaceChildren(...withVerseLinks(open ? full : shorten(full, LIMIT)));
        linkBibleRefs(text, null);
        more.textContent = tr(open ? 'Less' : 'More');
        positionToolbar();
      } }, 'More') : null;
      return h('div', { class: 'bd-entry' }, english
        ? h('div', { class: 'bd-term bd-term-en' }, String(entry.english).toLowerCase())
        : h('div', { class: 'bd-term' }, entry.term, h('span', { class: 'bd-en', lang: 'en' }, ` ${String(entry.english).toLowerCase()}`)), text, more);
    }));
}

/* ----- Tappable verse references in Bible dictionary text: （约 4:24; 林后 3:17） / (Joh 4:24; 2Co 3:17) ----- */
const REF_ZH = '创 出 利 民 申 书 士 得 撒上 撒下 王上 王下 代上 代下 拉 尼 斯 伯 诗 箴 传 歌 赛 耶 哀 结 但 何 珥 摩 俄 拿 弥 鸿 哈 番 该 亚 玛 太 可 路 约 徒 罗 林前 林后 加 弗 腓 西 帖前 帖后 提前 提后 多 门 来 雅 彼前 彼后 约一 约二 约三 犹 启'.split(' ');
const REF_EN = 'Ge Ex Le Nu De Jos Jud Ru 1Sa 2Sa 1Ki 2Ki 1Ch 2Ch Ezr Ne Es Job Ps Pr Ec So Isa Jer La Eze Da Ho Joe Am Ob Jon Mic Na Hab Zep Hag Zec Mal Mt Mr Lu Joh Ac Ro 1Co 2Co Ga Eph Php Col 1Th 2Th 1Ti 2Ti Tit Phm Heb Jas 1Pe 2Pe 1Jo 2Jo 3Jo Jude Re'.split(' ');
const REF_BOOK = new Map([...REF_ZH.map((a, i) => [a, i]), ...REF_EN.map((a, i) => [a, i])]);
const REF_BOOK_RE = [...REF_BOOK.keys()].sort((a, b) => b.length - a.length).map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
// One reference inside a group: optional book, then chapter[:verse][-verse] (or just a verse after a comma).
const REF_ONE = new RegExp(`^(${REF_BOOK_RE})?\\s*(\\d+)(?::(\\d+))?(?:[-–](\\d+))?$`);

// Turn text into text nodes and buttons, linking every reference inside （…） or (…).
function withVerseLinks(text) {
  const out = [];
  let last = 0;
  for (const m of String(text).matchAll(/([（(])([^）)]*)([）)])/g)) {
    out.push(text.slice(last, m.index), m[1]);
    let book = null, chapter = null, hadVerse = false;
    for (const part of m[2].split(/([;,；，])/)) {
      if (/^[;,；，]$/.test(part)) { if (part === ';' || part === '；') hadVerse = false; out.push(part); continue; }
      const lead = part.match(/^\s*/)[0];
      const r = part.trim().match(REF_ONE);
      if (!r) { out.push(part); book = null; continue; }
      let [, b, x, y, z] = r;
      let v1, v2, ch;
      if (b) { book = REF_BOOK.get(b); ch = +x; v1 = y ? +y : null; v2 = z ? +z : v1; }
      else if (y) { ch = +x; v1 = +y; v2 = z ? +z : v1; }                         // 9:4-6 (same book)
      else if (hadVerse && chapter) { ch = chapter; v1 = +x; v2 = z ? +z : v1; }    // ,45 or ,57-65 (same chapter)
      else { ch = +x; v1 = null; v2 = null; }                                      // a whole chapter
      const meta = book != null ? state.books?.[book] : null;
      if (!meta || ch < 1 || ch > meta.chapters) { out.push(part); continue; }
      chapter = ch; hadVerse = v1 != null;
      out.push(lead, h('button', { class: 'vref', type: 'button', title: 'Open in the Bible', onclick: (e) => {
        e.stopPropagation();
        openReference(meta.id, ch, v1, v2);
      } }, part.trim()));
    }
    out.push(m[3]);
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out.filter((x) => x !== '');
}

// Go to a passage in the reader and select it (verses v1–v2; a whole chapter just opens at the top).
// Remember where we came from (chapter, scroll, selection, open panel) so a Back button can return there.
const backStack = [];
function openReference(book, chapter, v1, v2) {
  if (document.querySelector('.toc-page')) closeReaderPages(); // (from the Notes page or a note: the Bible shows instead)
  const panel = reader.toolbar?.querySelector('.dict-btn[aria-expanded="true"]') ? 'dict' : null;
  backStack.push({ pos: { ...state.pos }, scrollTop: reader.scroller?.scrollTop || 0, selection: state.selection ? { ...state.selection } : null, panel,
    target: { book, chapter },
    // From the commentary page: come back to it, and keep the Bible words it was opened from.
    commentary: state.tab === 'commentary' ? { current: cm.current, origin: cm.origin, returnVerse: cm.returnVerse, homeTop: cm.homeTop, bookAt: cm.bookAt?.() } : null });
  if (backStack.length > 20) backStack.shift();
  goTo({ book, chapter }, v1 || null, null, v2); // (its verses light up for a moment; nothing is selected)
}
function goBack() {
  const from = backStack.pop();
  if (!from) return;
  clearSelection();
  if (from.commentary) {
    state.pos = from.pos; store.set('pos', state.pos);
    Object.assign(cm, { origin: from.commentary.origin, returnVerse: from.commentary.returnVerse, focusVerse: null, quote: null,
      current: from.commentary.current, restore: { ...from.commentary, scrollTop: from.scrollTop, selection: from.selection, panel: from.panel } });
    state.tab = 'commentary';
    render();
    return;
  }
  state.pos = from.pos; store.set('pos', state.pos); state.tab = 'read';
  // (Applied by the reader once the chapter is drawn: the place, the selection, the Dictionary/Translate panel.)
  reader.backTo = { book: from.pos.book, chapter: from.pos.chapter, scrollTop: from.scrollTop, select: from.selection, panel: from.panel };
  render();
}
// A "Back to …" button on the Bible page while we're on a chapter opened from a reference.
function backButton() {
  const from = backStack[backStack.length - 1];
  if (!from) return null;
  if (from.target.book !== state.pos.book || from.target.chapter !== state.pos.chapter) { backStack.length = 0; return null; } // moved on
  return h('button', { class: 'back-pill', type: 'button', onclick: goBack }, from.commentary ? '‹ Back to commentary' : `‹ Back to ${bookName(from.pos.book)} ${from.pos.chapter}`);
}

// Double tap: select the word and open its dictionary entry in the bubble.
function openDictionaryFor(word) {
  navigator.vibrate?.(8);
  setSelection(word, word);
  const btn = reader.toolbar?.querySelector('.dict-btn');
  if (btn) toggleDictionary(reader.toolbar, btn);
}

// (Words other than the reader's — a PDF's — come as `tokens`, with `place` to put the bubble back by them.)
function toggleDictionary(bar, btn, { tokens = null, place = positionToolbar } = {}) {
  const open = bar.querySelector('.dict');
  if (open) { open.remove(); bar.querySelector('.to-top')?.remove(); btn.setAttribute('aria-expanded', 'false'); place(); return; }
  btn.setAttribute('aria-expanded', 'true');
  const all = tokens || reader.words.filter((x) => inRange(x, state.selection.start, state.selection.end)).map((x) => x.el.textContent);
  const multi = all.length > 1;
  const words = [dictKey(all[0] || '')];
  const body = h('div', { class: 'dict-entry', 'aria-live': 'polite' });
  // Several words: translate the whole selection, and make every word of it tappable for its definition.
  let trans = null;
  // (Chinese is written without spaces: no space between two Chinese characters or their punctuation.)
  const cjk = (t) => new RegExp(`^[${CJK}]`).test(t) || new RegExp(`[${CJK}]$`).test(t);
  const joined = all.reduce((text, t, i) => text + (i && !(cjk(all[i - 1]) || cjk(t)) ? ' ' : '') + t, '');
  const chinese = /[\u3400-\u9fff]/.test(joined);
  if (multi) {
    const zh = h('p', { class: 'trans-zh', lang: 'zh-Hans' }, 'Translating…');
    const en = h('p', { class: 'trans-en', role: 'group', 'aria-label': 'Tap a word for its definition' });
    all.forEach((token, i) => {
      const key = dictKey(token);
      if (i && !(cjk(all[i - 1]) || cjk(token))) en.append(' ');
      en.append(key ? h('button', { class: 'tw', type: 'button', dataset: { w: key }, 'aria-pressed': 'false', onclick: () => show(key) }, token) : token);
    });
    // Grammar of the whole selection, shown below the translation (where word definitions also appear).
    const gBtn = h('button', { class: 'g-btn', type: 'button', 'aria-pressed': 'false', onclick: async () => {
      trans.querySelectorAll('.tw').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      gBtn.setAttribute('aria-pressed', 'true');
      body.replaceChildren(h('p', { class: 'dict-muted' }, 'Analysing…'));
      place();
      const nodes = await analyzeGrammar(joined);
      if (gBtn.getAttribute('aria-pressed') === 'true') { body.replaceChildren(...nodes); place(); }
    } }, 'Grammar');
    if (!chinese) en.append(' ', gBtn); // (the grammar of English; none for Chinese being translated into English)
    trans = h('div', { class: 'trans', 'aria-live': 'polite' }, en, zh);
    api('POST', '/api/translate', { text: joined }).then((r) => { zh.textContent = r.text; place(); }).catch((err) => {
      zh.classList.add('dict-muted');
      zh.textContent = tr(err instanceof OfflineError ? 'Translation needs a connection.' : err.message);
      place();
    });
  }
  // Look up a word; `openSrc` ('easton', 'isbe', …) opens that source's entry straight away (from a "See ABRAHAM" link).
  // English words inside a Chinese definition ("等于Abraham") look that word up when tapped.
  const wordLinks = (text, self) => {
    const out = [];
    let last = 0;
    for (const m of String(text).matchAll(/[A-Za-z][A-Za-z'-]{2,}/g)) {
      const key = dictKey(m[0]);
      if (!key || key === self || /^(sth|sb)$/.test(key)) continue;
      out.push(text.slice(last, m.index), h('button', { class: 'xref', type: 'button', title: `Look up ${m[0]}`, onclick: (e) => { e.stopPropagation(); body.closest('.dict')?.scrollTo({ top: 0 }); byLink = true; show(key); } }, m[0]));
      last = m.index + m[0].length;
    }
    out.push(text.slice(last));
    return out.filter((x) => x !== '');
  };
  let byLink = false; // (opened from a link in an entry: the new entry lights up)
  const show = async (w, openSrc = null) => {
    dictBox.querySelector('.dict-credit').hidden = true; // (out of sight again: see below)
    trans?.querySelectorAll('.tw').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.w === w)));
    trans?.querySelector('.g-btn')?.setAttribute('aria-pressed', 'false');
    body.replaceChildren(h('p', { class: 'dict-muted' }, 'Looking up…'));
    let e;
    try { e = await lookUp(w); } catch { body.replaceChildren(h('p', { class: 'dict-muted' }, "Couldn't load the dictionary. Check your connection.")); place(); return; }
    // Chinese: ECDICT first, Wiktionary when it has none. English: ECDICT first, then Free Dictionary, then WordNet.
    const zhRows = async (x) => wiktFor(x.word);
    const rows = { [e?.word]: e ? await zhRows(e) : null, ...(e?.base ? { [e.base.word]: await zhRows(e.base) } : {}) };
    // (The definitions — Chinese and English — are the English dictionary's entry: `defs`, behind its button when it's
    // switched off.)
    const block = (x, main) => {
      const def = h('div', { class: 'dict-def' },
        x.t ? h('p', { class: 'dict-zh', lang: 'zh-Hans' }, ...wordLinks(x.t, x.word)) : rows[x.word]?.length ? chineseLines(rows[x.word]) : null,
        !main ? null : x.d ? h('p', { class: 'dict-en' }, x.d) : englishLines(enRes = englishFor(x.word, x.t)));
      if (def.childElementCount) defs.push(def);
      return [
        h('div', { class: 'dict-head' }, h('span', { class: 'dict-word' }, x.word)),
        // British and American phonetics; tapping either plays that recording.
        h('div', { class: 'dict-prons' }, pronButton(x.word, 'uk', x.p), pronButton(x.word, 'us', x.p)),
        def.childElementCount ? def : null,
      ];
    };
    const defs = [];
    let enRes = null;
    const bibleSlot = h('div', { class: 'bd-slot' });
    // Not in the English dictionary: still show the word (the Bible dictionary buttons attach to it).
    const noEnglish = !e || (!e.t && !e.d && !e.base && !rows[e.word]?.length);
    if (noEnglish) body.replaceChildren(h('div', { class: 'dict-head' }, h('span', { class: 'dict-word' }, w)),
      // Pronunciations are still looked up; the row is removed if no phonetic symbols are found.
      namePronRow(w),
      h('p', { class: 'dict-muted' }, 'Not in the English dictionary.'), bibleSlot);
    else body.replaceChildren(...[...block(e, !e.base), ...(e.base ? [h('div', { class: 'dict-base' }, `Base form: ${e.base.word}`), ...block(e.base, true)] : []), bibleSlot].filter(Boolean));
    if (byLink || openSrc) { byLink = false; flashEl(body.querySelector('.dict-head')); }
    // The buttons, as each source answers, go in the person's order, the ✎ (to change it) after them, or after the word if
    // the word has none; the entries opened go in that order too.
    const edit = h('button', { class: 'icon-btn bd-edit', type: 'button', 'aria-label': 'Edit the dictionary buttons', title: 'Edit the dictionary buttons',
      onclick: () => editDictSources(arrange) }, svg(ICONS.pencil));
    const arrange = () => {
      const head = body.querySelector('.dict-head');
      if (!head || !bibleSlot.isConnected) return;
      const { order } = dictPrefs();
      const btns = [...head.querySelectorAll('.bd-jump')].sort((a, b) => order.indexOf(a.dataset.key) - order.indexOf(b.dataset.key));
      head.append(...btns, edit);
      place();
    };
    const addButtons = (...btns) => { body.querySelector('.dict-head')?.append(...btns); arrange(); };
    arrange(); // (the ✎ straight after the word until there are buttons)
    // (Doctrine: after Theology, in the same place in the order.)
    const placeSection = (section, key, after = false) => {
      section.dataset.key = key;
      if (after) section.dataset.after = '';
      const { order } = dictPrefs();
      const rank = (x) => order.indexOf(x.dataset.key) + (x.dataset.after != null ? 0.5 : 0);
      const later = [...bibleSlot.children].find((x) => rank(x) > rank(section));
      return bibleSlot.insertBefore(section, later || null);
    };
    // Opening an entry: shown, lit up, and scrolled to — not scrolled when it opens by itself.
    let quiet = false;
    const reveal = (section, still = quiet) => {
      place();
      const box = body.closest('.dict');
      if (!still) if (box) box.scrollBy({ top: section.getBoundingClientRect().top - box.getBoundingClientRect().top - 6, behavior: 'smooth' });
      flashEl(section);
    };
    // Each source says (once it knows) which buttons it has for the word, if any; then those switched on open by
    // themselves — or, if none of them has the word, the first in the order that has it.
    const settle = {};
    const ready = Object.fromEntries(DICT_SOURCES.map((k) => [k, new Promise((r) => { settle[k] = (b) => r(b?.length ? b : null); })]));
    // English: its definition — shown straight away when it's the first switched on; else it waits behind a button like
    // the others, in its place in the order (unless it turns out to be the first switched on the word has).
    const { order, auto } = dictPrefs();
    const showDefs = (on) => defs.forEach((d) => { d.hidden = !on; });
    if (defs.length) {
      showDefs(order.find((k) => auto.has(k)) === 'english');
      const enBtn = h('button', { class: 'bd-jump src-english', type: 'button', dataset: { key: 'english' }, 'aria-label': 'Show the English definition',
        onclick: () => { showDefs(true); reveal(defs[0]); } }, 'English');
      (enRes ? enRes.catch(() => null).then(() => defs.some((d) => d.childElementCount)) : Promise.resolve(true)).then((has) => {
        if (has && defs[0].hidden && bibleSlot.isConnected) addButtons(enBtn);
        settle.english(has ? [enBtn] : null);
      });
    } else settle.english(null);
    if (!openSrc) (async () => {
      for (const k of order) {
        if (!auto.has(k)) continue;
        const b = await ready[k];
        if (!bibleSlot.isConnected) return;
        if (!b) continue;
        if (k === 'english') { showDefs(true); b[0].remove(); arrange(); return; } // (shown: no button)
        quiet = true;
        try { b.forEach((x) => x.click()); } finally { quiet = false; }
        return;
      }
    })();
    // A word English took straight from a language of the Bible's world: say which, under the pronunciations.
    const tokenText = (all.find((t) => dictKey(t) === w) || w).replace(/[’']s$/, '').replace(/^[^A-Za-z]+|[^A-Za-z'-]+$/g, '');
    originFor(tokenText, w).then((o) => {
      if (!o || !bibleSlot.isConnected) return;
      const line = h('p', { class: 'dict-origin' }, LANG === 'zh' ? `源自${o.zh}` : `From ${o.en}`,
        o.word ? h('span', { class: 'origin-word', lang: o.lang.startsWith('grc') || o.lang === 'el' ? 'grc' : o.lang }, ` · ${o.word}`) : null,
        o.tr ? h('span', { class: 'origin-tr' }, ` (${o.tr})`) : null);
      const after = body.querySelector('.dict-prons') || body.querySelector('.dict-head');
      after?.after(line);
      place();
    });
    place();
    // Bible dictionary buttons (主题查经, Topical Bible, Easton, ISBE), only for the sources that have the word
    // (or its base form). The text is fetched on tap.
    let bdWord = w;
    let info = await bibleTopicsFor(w);
    const hasAny = (i) => i.topics.length > 0 || i.easton || i.isbe;
    if (!hasAny(info) && e?.base) { bdWord = e.base.word; info = await bibleTopicsFor(bdWord); }
    const { topics } = info;
    if (!bibleSlot.isConnected) return; // another word was tapped meanwhile
    if (!hasAny(info)) ['easton', 'isbe', 'topical'].forEach((k) => settle[k](null));
    // Wikipedia, after the Bible dictionaries: for words with Bible topics, and for names.
    const token = all.find((t) => dictKey(t) === w) || w;
    const isName = /^[A-Z]/.test(token.replace(/^[^A-Za-z]+/, ''));
    if (hasAny(info) || isName) {
      const wikiBoxes = {};
      // 维基百科 (Chinese) and Wikipedia (English): one lookup.
      const wikiToggle = (lang) => () => {
        let section = wikiBoxes[lang];
        if (!section) {
          if (!bibleSlot.isConnected) return;
          section = wikiBoxes[lang] = placeSection(wikiSection(article, lang), 'wiki');
        }
        reveal(section);
      };
      // The buttons appear only once the article is known to exist (in that language); the lookup is kept.
      let article = null;
      wikiFor(hasAny(info) ? bdWord : w).then((r) => {
        const found = article = r;
        if (!bibleSlot.isConnected) return;
        const btns = [
          // The wiki in the interface language; if Wikipedia has no article in it, the one it has.
          found.zh && (LANG === 'zh' || !found.en) ? h('button', { class: 'bd-jump bd-wiki src-wiki', type: 'button', lang: 'zh-Hans', dataset: { key: 'wiki' }, 'aria-label': 'Show the Chinese Wikipedia article', onclick: wikiToggle('zh') }, '维基百科') : null,
          found.en && (LANG !== 'zh' || !found.zh) ? h('button', { class: 'bd-jump bd-wiki src-wiki', type: 'button', lang: 'en', dataset: { key: 'wiki' }, 'aria-label': 'Show the English Wikipedia article', onclick: wikiToggle('en') }, 'Wikipedia') : null,
        ].filter(Boolean);
        addButtons(...btns);
        settle.wiki(btns);
      }).catch(() => settle.wiki(null)); // (no article, or Wikipedia unreachable: no buttons)
    } else settle.wiki(null);
    // Theology (its names in the Bible's languages and others, related names, origin, definition) and, for a doctrine,
    // Doctrine (what it teaches, how it was defined, the main views): buttons like the others, for the terms this app knows.
    theologyFor(w).catch(() => null).then((t) => {
      if (!t || !bibleSlot.isConnected) return settle.theology(null);
      const sec = (kind) => {
        let section = null;
        return () => {
          section ||= placeSection(kind === 'doctrine' ? doctrineSection(t) : theologySection(t), 'theology', kind === 'doctrine');
          reveal(section);
        };
      };
      const btns = [h('button', { class: 'bd-jump src-theology', type: 'button', dataset: { key: 'theology' }, 'aria-label': `Theology: ${t.title.en}`, onclick: sec('theology') }, 'Theology'),
        t.doctrine ? h('button', { class: 'bd-jump src-doctrine', type: 'button', dataset: { key: 'theology' }, 'aria-label': `Doctrine: ${t.title.en}`, onclick: sec('doctrine') }, 'Doctrine') : null].filter(Boolean);
      addButtons(...btns);
      settle.theology(btns);
    });
    // The Greek or Hebrew behind the word (Strong's words the KJV renders with it: Hebrew when the Old Testament is being
    // read, Greek for the New; both elsewhere), as a button like the others — only if there are any.
    const noOriginal = () => { settle.greek(null); settle.hebrew(null); };
    originalWordsFor(w).then((langs) => {
      if (!langs.length || !bibleSlot.isConnected) return noOriginal();
      for (const { which, words } of langs) {
        const key = which === 'H' ? 'hebrew' : 'greek', label = dictSourceLabel(key);
        let section = null;
        const b = h('button', { class: 'bd-jump src-strongs', type: 'button', dataset: { key }, 'aria-label': `${label}: Strong's`, onclick: () => {
          section ||= placeSection(strongsSection(words, label), key);
          reveal(section);
        } }, label);
        addButtons(b);
        settle[key]([b]);
      }
      noOriginal();
    }).catch(noOriginal); // (offline: no buttons)
    if (!hasAny(info)) { place(); return; }
    const sections = {};
    // Show (fetching the first time) and scroll to the entry; tapping again just scrolls back to it.
    const toggle = (lang) => async (ev) => {
      const btn = ev.currentTarget, still = quiet;
      let section = sections[lang];
      if (!section) {
        if (btn.classList.contains('loading')) return;
        btn.classList.add('loading');
        try {
          section = sections[lang] = lang === 'zh' || lang === 'en'
            ? bibleSection(await bibleTextFor(bdWord, lang), { english: lang === 'en' })
            : encyclopediaSection(await encyclopediaFor(lang, bdWord), lang, (key) => show(key, lang));
        } catch (err) {
          btn.classList.remove('loading');
          toast(err instanceof OfflineError ? 'The topical Bible needs a connection.' : err.message);
          return;
        }
        btn.classList.remove('loading');
        if (!bibleSlot.isConnected) return;
        placeSection(section, lang === 'zh' || lang === 'en' ? 'topical' : lang);
      }
      section.hidden = false;
      reveal(section, still);
    };
    const btn = (lang, label, aria) => h('button', { class: `bd-jump src-${lang === 'zh' || lang === 'en' ? 'bd' : lang}`, type: 'button', lang: lang === 'zh' ? 'zh-Hans' : 'en', dataset: { src: lang, key: lang === 'zh' || lang === 'en' ? 'topical' : lang }, 'aria-label': aria, onclick: toggle(lang) }, label);
    const buttons = [
      // A source in both languages (主题查经 / Topical Bible) shows only the interface language's version;
      // one in a single language (Easton, ISBE: English) shows whatever it has.
      info.easton ? btn('easton', 'Easton', "Show the Easton's Bible Dictionary entry") : null,
      info.isbe ? btn('isbe', 'ISBE', 'Show the International Standard Bible Encyclopedia entry') : null,
      topics.length && LANG === 'zh' ? btn('zh', '主题查经', 'Show the Chinese topical Bible entry') : null,
      topics.length && LANG !== 'zh' ? btn('en', 'Topical Bible', 'Show the English topical Bible entry') : null,
    ].filter(Boolean);
    addButtons(...buttons);
    for (const k of ['easton', 'isbe', 'topical']) settle[k](buttons.filter((b) => b.dataset.key === k));
    // (From a "See ABRAHAM" link: that source's entry.)
    buttons.find((b) => openSrc && b.dataset.src === openSrc)?.click();
  };
  const dictBox = h('div', { class: 'dict' }, trans, body,
    h('p', { class: 'dict-credit', hidden: true }, multi ? 'Translation: Youdao · Chinese: ECDICT, Wiktionary (CC BY-SA) · English: ECDICT, Free Dictionary (Wiktionary), WordNet · Phonetics & audio: Youdao, Free Dictionary API · 主题查经 / Topical Bible (Nave’s, Torrey’s): 信望爱 · Easton (1897), ISBE (1915): public domain, via CrossWire · 维基百科 / Wikipedia (CC BY-SA) · Greek & Hebrew: Strong’s (1890, 1894), Open Scriptures (CC BY-SA) · Recordings: Wikimedia Commons · Theology & doctrine: this app' : 'Chinese: ECDICT, Wiktionary (CC BY-SA) · English: ECDICT, Free Dictionary (Wiktionary), WordNet · Phonetics & audio: Youdao, Free Dictionary API · 主题查经 / Topical Bible (Nave’s, Torrey’s): 信望爱 · Easton (1897), ISBE (1915): public domain, via CrossWire · 维基百科 / Wikipedia (CC BY-SA) · Greek & Hebrew: Strong’s (1890, 1894), Open Scriptures (CC BY-SA) · Recordings: Wikimedia Commons · Theology & doctrine: this app'));
  // An ↑ button appears once the panel is scrolled down, and takes it back to the top.
  const toTop = h('button', { class: 'to-top', type: 'button', hidden: true, 'aria-label': 'Back to top', title: 'Back to top',
    onclick: () => dictBox.scrollTo({ top: 0, behavior: 'smooth' }) }, svg(ICONS.arrowUp));
  dictBox.addEventListener('scroll', () => { toTop.hidden = dictBox.scrollTop < 40; }, { passive: true });
  // The sources' credits stay out of sight until the panel is scrolled on down past the end (or pulled up when it
  // doesn't scroll).
  const credit = dictBox.querySelector('.dict-credit');
  const atEnd = () => dictBox.scrollTop + dictBox.clientHeight >= dictBox.scrollHeight - 2;
  const showCredit = () => { if (!credit.hidden || !atEnd()) return; credit.hidden = false; requestAnimationFrame(() => dictBox.scrollBy({ top: credit.offsetHeight + 8, behavior: 'smooth' })); };
  let touchY = null;
  dictBox.addEventListener('touchstart', (e) => { touchY = atEnd() ? e.touches[0].clientY : null; }, { passive: true }); // (a swipe begun at the end)
  dictBox.addEventListener('touchmove', (e) => { if (touchY != null && touchY - e.touches[0].clientY > 24) { touchY = null; showCredit(); } }, { passive: true });
  dictBox.addEventListener('wheel', (e) => { if (e.deltaY > 0) showCredit(); }, { passive: true });
  bar.append(dictBox, toTop);
  // (The hint says only what can be done: no Grammar for Chinese, and nothing if no word in it can be looked up.)
  if (multi) {
    const lookable = all.some((t) => dictKey(t));
    body.replaceChildren(...(chinese ? (lookable ? [h('p', { class: 'dict-muted' }, 'Tap any word above for its definition.')] : [])
      : [h('p', { class: 'dict-muted' }, 'Tap any word above for its definition, or Grammar to analyse the passage.')]));
  }
  else show(words[0]);
}

// Place the selection bubble just above the selected words (or below them if there's no room),
// centred on the selection and kept on screen. Hidden while the selection is scrolled out of view.
// The dictionary panel is sized to its content without the source credits, which wait just below: scroll down to see them.
function fitDictionary(bar) {
  const box = bar?.querySelector('.dict'), credit = box?.querySelector('.dict-credit');
  if (!box || !credit) return;
  box.style.maxHeight = '';
  const cssMax = parseFloat(getComputedStyle(box).maxHeight) || Infinity;
  const creditRoom = credit.offsetHeight + (parseFloat(getComputedStyle(credit).marginTop) || 0) + (parseFloat(getComputedStyle(credit).marginBottom) || 0);
  const content = box.scrollHeight - creditRoom;
  if (content < cssMax) box.style.maxHeight = `${Math.max(60, content)}px`;
}
function positionToolbar() {
  const bar = reader.toolbar;
  if (!bar || !state.selection) return;
  fitDictionary(bar);
  const startEl = wordEl(state.selection.start), endEl = wordEl(state.selection.end);
  const area = visibleTextArea();
  if (!startEl || !endEl || !area) return;
  const a = startEl.getClientRects()[0], z = [...endEl.getClientRects()].pop();
  const offscreen = z.bottom < area.top || a.top > area.bottom;
  bar.style.visibility = offscreen ? 'hidden' : '';
  if (offscreen) return;
  placeBubble(bar, a, z, area);
}
// Put a selection bubble by the selected words — a: the first one's box, z: the last one's — just above them (below if
// there's no room), its pointer at them, kept inside area (the part of the screen showing the text). Any reader's.
function placeBubble(bar, a, z, area) {
  // Centre on the selection when it's on one line; otherwise on the start of it. (Clear of the handles' knobs.)
  const x = Math.abs(a.top - z.top) < 4 ? (a.left + z.right) / 2 : a.left + Math.min(60, a.width / 2);
  Object.assign(bar.style, { bottom: 'auto', transform: 'none' });
  placePopup(bar, { x, top: a.top, bottom: z.bottom, gap: 36, area });
}
// Put a pop-up (a selection bubble, a message's menu, a tip) just above a spot — top: its top, bottom: its bottom —
// or below it if there's no room, centred on x and kept on screen (inside area), its little pointer at x.
// Says whether it went below.
function placePopup(el, { x, top, bottom, gap = 10, area = { top: 4, bottom: innerHeight - 4 } }) {
  const w = el.offsetWidth, hgt = el.offsetHeight, vw = document.documentElement.clientWidth;
  let y = top - gap - hgt, below = false;
  if (y < area.top + 4) { y = bottom + gap; below = true; }
  y = Math.max(area.top + 4, Math.min(y, area.bottom - hgt - 4));
  const left = Math.max(8, Math.min(x - w / 2, vw - w - 8));
  Object.assign(el.style, { top: `${y}px`, left: `${left}px` });
  el.classList.toggle('below', below);
  el.style.setProperty('--arrow-x', `${Math.max(16, Math.min(x - left, w - 16))}px`);
  return below;
}

function showNotesAt(p) {
  const { mine, friends } = notesAt(p);
  if (!mine.length && !friends.length) return;
  if (mine.length === 1 && !friends.length) return noteViewer(mine[0]);
  openSheet((close) => [
    h('h2', {}, 'Notes here'),
    ...mine.map((n) => {
      const card = noteCard(n, { menu: noteActions(n, { close, afterDelete: () => { card.remove(); if (!document.querySelector('.sheet .card')) close(); } }) });
      return card;
    }),
    ...friends.map((n) => noteCard(n, { friend: true })),
  ], { label: 'Notes on this passage' });
}

/* ---------------- Commentaries ---------------- */
const commentaryCache = new Map(); // "id/book/chapter" -> response
// Add a commentary from a book the person has (on the shelf, or a file): read into books, chapters and comments by
// their verses (see parseCommentaryBook), shown first with what was found, then kept as one of their commentaries.
function addCommentarySheet() {
  const file = h('input', { type: 'file', accept: '.epub,.mobi,.azw3,application/epub+zip,application/x-mobipocket-ebook', hidden: true,
    onchange: () => { const f = file.files[0]; if (f) readIt(f.arrayBuffer(), f.name.replace(/\.[^.]+$/, ''), null, f); } });
  const body = h('div', {}, h('p', { class: 'empty-inline' }, 'Loading…'));
  const close = openSheet(() => [h('h2', {}, 'Add a commentary'), body, file], { label: 'Add a commentary' });
  const pickFrom = (books) => body.replaceChildren(
    h('p', { class: 'confirm-text' }, 'Choose a commentary from your shelf (EPUB or MOBI). The app reads its Bible books, chapters and verses and shows you what it found first.'),
    ...(books.length ? [] : [h('p', { class: 'empty-inline' }, 'No books on your shelf mention 圣经 or Bible in their details.')]),
    ...books.map((b) => h('button', { class: 'option-row', type: 'button', onclick: () => readIt(shelfBookBytes(b), b.title, b) },
      svg(ICONS.books), h('span', { class: 'sort-name' }, b.title), h('span', { class: 'sort-dir' }, b.format.toUpperCase()))),
    h('button', { class: 'option-row', type: 'button', onclick: () => file.click() }, svg(ICONS.plus), h('span', {}, 'Choose a file…')));
  // (Only books that say they're about the Bible: an EPUB or MOBI with 圣经 / Bible in its details.)
  loadLibrary().then((all) => pickFrom(all.filter((b) => bibleOnShelf(b)))).catch(() => pickFrom((lib.books || []).filter((b) => bibleOnShelf(b))));
  // (shelfBook: the shelf book it's read from; or file: one chosen here, put on the shelf when it's added.)
  async function readIt(bufPromise, title, shelfBook, chosen = null) {
    body.replaceChildren(h('p', { class: 'confirm-text' }, 'Reading the commentary…'));
    const stop = loading();
    let parsed, buf;
    try {
      buf = await bufPromise;
      const books = (await loadBooks()).map((b, i) => ({ id: b.id, name: b.enName || b.name, zh: ZH_BOOKS[i], chapters: b.chapters }));
      parsed = await parseCommentaryBook(buf, books);
    } catch (e) { stop(); body.replaceChildren(h('p', { class: 'error' }, `${tr("This book couldn't be read")} (${e.message})`)); return; }
    stop();
    const { books: nBooks, chapters, comments } = parsed.report;
    if (!comments) {
      body.replaceChildren(h('p', { class: 'error' }, "No comments were found in this book. The app looks for Bible books as headings (马太福音 / Matthew), their chapters (第5章 / Chapter 5) and comments starting with their verses (5:3, 3-12节, 一1 for chapter 1 verse 1)."));
      return;
    }
    const all = Object.values(parsed.data).flatMap((chs) => Object.values(chs).flat());
    const zh = /^zh/.test(parsed.lang || '') || /[\u4e00-\u9fff]/.test(all.slice(0, 20).map(([, t]) => t).join(''));
    const samples = [];
    for (const [bid, chs] of Object.entries(parsed.data)) {
      for (const [c, list] of Object.entries(chs)) { const e = list.find(([v]) => v > 0); if (e) samples.push([bid, c, e]); if (samples.length >= 3) break; }
      if (samples.length >= 3) break;
    }
    // A long title gets a short name suggested (the commentary's chip), the full title shown under it.
    const full = (shelfBook && cleanBookTitle(shelfBook.title || '')) || cleanBookTitle(parsed.title || '') || title || ''; // (the shelf's title: perhaps renamed there)
    const nameIn = h('input', { type: 'text', maxlength: 80, value: shortCommentaryName(full) });
    const addBtn = h('button', { class: 'filled-btn', type: 'button', onclick: () => save() }, 'Add');
    body.replaceChildren(
      h('p', { class: 'bible-found' }, LANG === 'zh' ? `找到 ${nBooks} 卷书、${chapters} 章、${comments} 条注释。` : `Found ${[[nBooks, 'book'], [chapters, 'chapter'], [comments, 'comment']].map(([n, w]) => `${n} ${w}${n === 1 ? '' : 's'}`).join(', ').replace(/, ([^,]*)$/, ' and $1')}.`),
      ...samples.map(([bid, c, [v, t]]) => h('div', { class: 'bible-sample' }, h('div', { class: 'handle-sub' }, `${bookName(bid)} ${c}:${v}`), h('p', {}, t.length > 160 ? `${t.slice(0, 160)}…` : t))),
      h('label', { class: 'field' }, h('span', {}, 'Name'), nameIn),
      ...(nameIn.value !== full ? [h('p', { class: 'handle-sub' }, document.createTextNode(`${tr('Full title')}${LANG === 'zh' ? '：' : ': '}${full}`))] : []),
      h('div', { class: 'sheet-actions' }, h('span', { class: 'spacer' }), h('button', { class: 'text-btn', type: 'button', onclick: close }, 'Cancel'), addBtn));
    async function save() {
      const name = nameIn.value.trim();
      if (!name) return;
      addBtn.disabled = true;
      let made;
      try {
        // It's read from the book on the shelf (a file chosen here goes on the shelf first), kept on this phone too.
        if (!shelfBook) {
          addBtn.textContent = tr('Adding to your shelf…');
          shelfBook = await addOneBook(chosen, { cancelled: false, setProgress: () => {} });
          if (!shelfBook) throw new Error(tr("It couldn't be added to your shelf."));
          lib.books = null;
        }
        made = (await api('POST', '/api/my-commentaries', { name, lang: zh ? 'zh-Hans' : 'en', source: await fingerprint(buf), lib: shelfBook.id })).commentary;
        if (!shelfBook.local) keepBook(shelfBook.id, buf);
        // Only where each comment is in the book is saved: { chapter: [[verse, [[ebook chapter, first paragraph, last], …]], …] }.
        const ids = Object.keys(parsed.index);
        for (const [k, bid] of ids.entries()) {
          addBtn.textContent = LANG === 'zh' ? `保存中 ${k + 1} / ${ids.length}…` : `Saving ${k + 1} / ${ids.length}…`;
          await authFetch(`/api/my-commentaries/${made.id}/${bid}`, { method: 'PUT', body: JSON.stringify(parsed.index[bid]) });
        }
      } catch (e) {
        if (made) api('DELETE', `/api/my-commentaries/${made.id}`).catch(() => {});
        addBtn.disabled = false; addBtn.textContent = tr('Add'); toast(e.message); return;
      }
      close();
      // In the list, and shown now.
      state.commentaries = null; store.del('commentaries');
      const list = await loadCommentaryList().catch(() => null);
      if (list) saveMyCommentaryIds([...myCommentaryIds(list), made.id]);
      cm.current = made.id; store.set('commentary', made.id);
      toast(LANG === 'zh' ? `已添加「${name}」` : `Added “${name}”`);
      if (state.tab === 'commentary') loadCommentaryPage();
    }
  }
}
// The comment at the top of the screen, in the shelf book it's from.
function openCommentaryInBook() {
  const top = cm.scroller.getBoundingClientRect().top + (document.querySelector('.c-head')?.offsetHeight || 0);
  const sections = [...cm.listEl.querySelectorAll('.c-entry')];
  (sections.find((el) => el.getBoundingClientRect().bottom > top + 40) || sections[0])?.openBook?.();
}
async function renameOwnCommentary(c) {
  const name = (await askName(tr('Rename commentary'), c.name, tr('Save')))?.trim();
  if (!name || name === c.name) return;
  try { await api('PUT', `/api/my-commentaries/${c.id}`, { name }); } catch (e) { toast(e.message); return; }
  state.commentaries = null; store.del('commentaries');
  cm.list = await loadCommentaryList().catch(() => cm.list);
  drawCommentaryChips(); drawManage();
  toast(LANG === 'zh' ? `已改名为「${name}」` : `Renamed to “${name}”`);
}
// A short name for a commentary from its book's title, when the title is long: without what's in brackets (套装共2册,
// subtitles), the part before a subtitle's colon, and parts sharing their ending said once (新约圣经背景注释·旧约圣经背景注释
// → 圣经背景注释). Short titles stay as they are.
function shortCommentaryName(title) {
  const t = String(title || '').replace(/\s+/g, ' ').trim();
  const zh = /[\u4e00-\u9fff]/.test(t), max = zh ? 10 : 32;
  const long = (x) => x.length > max;
  if (!long(t)) return t;
  let n = t;
  for (let i = 0; i < 3; i++) n = n.replace(/\s*[（(【\[〔][^（）()【】\[\]〔〕]*[）)】\]〕]\s*/g, ' ').trim(); // (bracketed parts)
  n = n.replace(/(套装|全集|合集|合辑)?(共?\s*[\d一二三四五六七八九十]+\s*[册卷本])/g, '').trim() || n;
  if (long(n)) n = n.split(/\s*[:：]\s*|\s+[—–-]\s+|——/)[0].trim() || n; // (before a subtitle)
  const parts = n.split(/\s*[·・•/|｜&＆、]\s*/).filter(Boolean);
  if (parts.length > 1) {
    let end = parts[0];
    for (const p of parts.slice(1)) { let k = 0; while (k < end.length && k < p.length && end[end.length - 1 - k] === p[p.length - 1 - k]) k++; end = end.slice(end.length - k); }
    end = end.trim().replace(/^[的之]/, '').replace(/^约(?=圣经)/, ''); // (新约…·旧约…: 圣经…)
    n = end.length >= (zh ? 3 : 8) ? end : parts[0];
  }
  // (Still long: up to the word that says what it is — 注释, Commentary… — else cut at a word.)
  const kind = long(n) && /注释|注解|注疏|释义|解经|研读本|Commentary|Commentaries|Study Notes|Exposition/i.exec(n);
  if (kind && kind.index + kind[0].length >= (zh ? 3 : 8)) n = n.slice(0, kind.index + kind[0].length);
  if (long(n)) n = zh ? n.slice(0, max) : n.slice(0, max + 1).replace(/\s+\S*$/, '') || n.slice(0, max);
  return n.replace(/(\s+(on|of|the|and|to|for|a|an|in))+$/i, '').replace(/[\s,，、:：;；·-]+$/, '') || t.slice(0, max);
}
async function deleteOwnCommentary(id) {
  const c = cm.list?.find((x) => x.id === id);
  if (!c || !await confirmSheet({ title: tr('Delete this commentary?'), message: tr('It goes from your list; the book it came from stays on your shelf.') })) return;
  try { await api('DELETE', `/api/my-commentaries/${id}`); } catch (e) { toast(e.message); return; }
  saveMyCommentaryIds(myCommentaryIds(cm.list).filter((x) => x !== id));
  for (const k of [...commentaryCache.keys()]) if (k.startsWith(`${id}/`)) commentaryCache.delete(k);
  state.commentaries = null; store.del('commentaries');
  if (cm.current === id) cm.current = null;
  loadCommentaryPage();
}
async function loadCommentaryList() {
  if (state.commentaries) return state.commentaries;
  state.commentaries = store.get('commentaries', null);
  try {
    const { commentaries } = await api('GET', '/api/commentaries');
    state.commentaries = commentaries;
    store.set('commentaries', commentaries);
  } catch (e) { if (!state.commentaries) throw e; }
  return state.commentaries;
}

// The person's own commentary list, in their order. Until they customise it, Chinese readers get the
// Chinese commentary first; everyone gets every English commentary and the cross references.
// The starting list for someone who hasn't edited theirs; the others can be added with Edit list.
function defaultCommentaryIds() {
  return ['matthew-henry', 'fhl-zh-hans', 'tyndale'];
}
function myCommentaryIds(list) {
  const known = new Set(list.map((c) => c.id));
  const saved = state.auth?.user.commentaries;
  return (Array.isArray(saved) ? saved : defaultCommentaryIds(list)).filter((id) => known.has(id));
}
let prefsTimer;
function saveMyCommentaryIds(ids) {
  state.auth = { ...state.auth, user: { ...state.auth.user, commentaries: ids } };
  store.set('auth', state.auth);
  clearTimeout(prefsTimer);
  prefsTimer = setTimeout(() => {
    api('PUT', '/api/me', { commentaries: ids }).catch((e) => {
      toast(e instanceof OfflineError ? "You're offline. Your list is saved on this phone and will sync when you reorder again online." : e.message);
    });
  }, 500);
}
const LANG_LABEL = { en: 'English', 'zh-Hans': '简体中文', 'zh-Hant': '繁體中文' };

/* Commentary has its own page, opened from the side bar or the selection toolbar. */
const cm = { chips: null, manage: null, status: null, listEl: null, list: null, current: null, manageOpen: false, token: 0,
  focusVerse: null, returnVerse: null, origin: null, verses: null, meta: null };

function topVisibleVerse() {
  for (let v = 1; v < reader.verseEls.length; v++) {
    const el = reader.verseEls[v];
    if (el && el.getBoundingClientRect().bottom > (visibleTextArea()?.top ?? 0) + 8) return v;
  }
  return 1;
}

// A− / size / A+ for the Bible text; changes apply immediately and are remembered.
function textSizeControl() {
  const label = h('span', { class: 'size-value', 'aria-live': 'polite' }, `${state.fontSize}`);
  const change = (d) => {
    state.fontSize = Math.max(16, Math.min(34, state.fontSize + d));
    store.set('fontSize', state.fontSize);
    label.textContent = `${state.fontSize}`;
    reader.body?.style.setProperty('--verse-size', `${state.fontSize}px`);
    document.querySelector('.book-body')?.style.setProperty('--verse-size', `${state.fontSize}px`);
    positionHandles(); positionToolbar();
  };
  return [
    h('button', { class: 'size-btn', 'aria-label': 'Smaller text', onclick: () => change(-2) }, h('span', { class: 'size-a small' }, 'A'), '−'),
    label,
    h('button', { class: 'size-btn', 'aria-label': 'Larger text', onclick: () => change(2) }, h('span', { class: 'size-a big' }, 'A'), '+'),
  ];
}

/* Side bar: a tab fixed to the middle of the right edge; tapping it slides out a vertical bar of switches. */
// The ⋯ button in a page's top-right corner: a menu of that page's options (this replaced the side bar).
// Items: { id, label, icon } plus one of: action (run it), toggle { get, set } (ticked when on), popover (a control shown in the menu).
let closeMenu = () => {};
document.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('.more-menu, .more-btn, .msg-pop')) closeMenu(); }, true);
// A menu belongs to where it was opened: scrolling (outside it) or resizing closes it.
document.addEventListener('scroll', (e) => { if (!e.target.closest?.('.more-menu, .msg-pop')) closeMenu(); }, true);
addEventListener('resize', () => closeMenu());
// Switch the interface between English and Chinese, and draw the current page again.
function switchLanguage(lang = LANG === 'zh' ? 'en' : 'zh') {
  setLang(lang);
  saveSettings();
  localizeBooks();
  closeMenu();
  document.querySelectorAll('.scrim, .sheet').forEach((x) => x.remove());
  if (state.auth) render(); else renderAuth(lastAuthMode);
}

function moreMenu(items, { lang: withLanguage = true } = {}) {
  const btn = h('button', { class: 'icon-btn more-btn', type: 'button', 'aria-label': 'More options', title: 'More options',
    'aria-haspopup': 'menu', 'aria-expanded': 'false' }, svg(ICONS.more));
  let menu = null, stopEscape = () => {};
  const close = () => {
    if (!menu) return;
    menu.remove(); menu = null;
    btn.setAttribute('aria-expanded', 'false');
    stopEscape();
  };
  const open = () => {
    closeMenu();
    closeMenu = close; // the menu that's open is the one an outside tap, a scroll or a new screen closes
    // Every ⋯ menu ends with the interface language switch (shown in the other language, so it can be found).
    const list = (typeof items === 'function' ? items() : items).filter(Boolean); // (a function: worked out when opened)
    // (…and, last, the version of the app running: a tap reloads it, bringing in a newer one if there is one.)
    const all = withLanguage ? [...list, { id: 'ui-language', label: LANG === 'zh' ? 'English interface' : '中文界面', icon: ICONS.versions, action: () => switchLanguage(), lang: true },
      ...(appVersion ? [{ id: 'app-version', label: LANG === 'zh' ? `应用版本 ${appVersion} · 点按重新载入` : `App version ${appVersion} · tap to reload`, icon: ICONS.refresh, action: () => location.reload() }] : [])] : list;
    menu = h('div', { class: 'more-menu', role: 'menu', 'aria-label': 'More options' },
      ...all.map(({ id, label, icon, toggle, action, popover, lang }) => {
        const item = h('button', { id, class: 'menu-item', type: 'button', role: toggle ? 'menuitemcheckbox' : 'menuitem' },
          svg(icon), h('span', { class: lang ? 'menu-label lang-switch' : 'menu-label' }, label), toggle ? h('span', { class: 'menu-check' }, svg(ICONS.check)) : null);
        const showState = () => item.setAttribute('aria-checked', String(!!toggle.get()));
        if (toggle) {
          showState();
          item.addEventListener('click', () => {
            const on = !toggle.get(); toggle.set(on); showState(); close();
            if (toggle.announce !== false) toast(LANG === 'zh' ? `${tr(label)}：${on ? '开' : '关'}` : `${label} ${on ? 'on' : 'off'}`);
          });
        } else if (popover) { // the control opens inside the menu, which stays open while it's used
          item.setAttribute('aria-expanded', 'false');
          item.addEventListener('click', () => {
            const existing = menu.querySelector(`.menu-control[data-for="${id}"]`);
            if (existing) { existing.remove(); item.setAttribute('aria-expanded', 'false'); return; }
            item.after(h('div', { class: 'menu-control', role: 'group', 'aria-label': label, dataset: { for: id } }, popover()));
            item.setAttribute('aria-expanded', 'true');
          });
        } else item.addEventListener('click', () => { close(); action(); });
        return item;
      }));
    document.body.append(menu);
    const r = btn.getBoundingClientRect();
    // Below the button, or above it when there's no room underneath (e.g. in a sheet low on the screen).
    const below = r.bottom + 6 + menu.offsetHeight <= innerHeight - 8;
    menu.style.top = `${below ? r.bottom + 6 : Math.max(8, r.top - 6 - menu.offsetHeight)}px`;
    menu.style.right = `${Math.max(8, innerWidth - r.right)}px`;
    btn.setAttribute('aria-expanded', 'true');
    stopEscape = escapeCloses(() => { close(); btn.focus(); });
    menu.querySelector('.menu-item')?.focus({ preventScroll: true });
  };
  btn.addEventListener('click', () => (menu ? close() : open()));
  return btn;
}

function setStatus(...kids) { cm.status?.replaceChildren(...kids.filter(Boolean)); }

function drawCommentaryChips() {
  if (!cm.chips || !cm.list) return;
  const { book } = state.pos;
  const ids = myCommentaryIds(cm.list);
  if (cm.current && !ids.includes(cm.current) && cm.list.some((c) => c.id === cm.current)) ids.push(cm.current); // opened from a quote
  cm.chips.replaceChildren(...ids.map((id) => cm.list.find((c) => c.id === id)).map((c) => h('button', {
    class: 'chip' + (c.missingBooks.includes(book) ? ' unavailable' : ''), 'aria-pressed': String(c.id === cm.current), lang: c.lang,
    title: c.missingBooks.includes(book) ? `${c.name} doesn't cover ${bookName(book)}` : c.about,
    onclick: () => { cm.current = c.id; store.set('commentary', c.id); loadCommentaryPage(); },
  }, c.name)));
  requestAnimationFrame(revealActiveChip);
}

function revealActiveChip() {
  const chip = cm.chips?.querySelector('.chip[aria-pressed="true"]');
  if (chip) cm.chips.scrollTo({ left: chip.offsetLeft - (cm.chips.clientWidth - chip.offsetWidth) / 2, behavior: 'smooth' });
}

// While editing, the page shows only the editor: the commentary buttons and text are hidden until Done.
function setManageOpen(open) {
  cm.manageOpen = open;
  if (cm.manage) cm.manage.hidden = !open;
  for (const el of [cm.chips, cm.status, cm.listEl]) if (el) el.hidden = open;
  if (open) setBars(true); // keep the Done button and tabs in reach while editing
  drawManage(); drawCommentaryChips();
  if (cm.scroller) cm.scroller.scrollTop = 0;
  document.getElementById('side-edit-list')?.setAttribute('aria-pressed', String(open));
  closeMenu();
}

function drawManage() {
  if (!cm.manage || !cm.manageOpen || !cm.list) return;
  const list = cm.list;
  const ids = myCommentaryIds(list);
  const meta = (id) => list.find((c) => c.id === id);
  const info = (c) => h('div', { class: 'manage-info', lang: c.lang }, h('div', { class: 'manage-name' }, c.name),
    h('div', { class: 'manage-about' }, `${LANG_LABEL[c.lang] || c.lang} · ${tr(c.about)}`));
  // One added from the person's own book: theirs to rename or delete.
  const ownActions = (c) => (c.own ? [
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': `${tr('Rename')} ${c.name}`, title: 'Rename', onclick: () => renameOwnCommentary(c) }, svg(ICONS.pencil)),
    h('button', { class: 'icon-btn danger-icon', type: 'button', 'aria-label': `${tr('Delete')} ${c.name}`, title: 'Delete', onclick: () => deleteOwnCommentary(c.id) }, svg(ICONS.trash)),
  ] : []);
  const set = (next) => {
    saveMyCommentaryIds(next);
    drawManage(); drawCommentaryChips();
    if (!next.includes(cm.current)) loadCommentaryPage(); // the open one was removed
  };
  const mine = h('div', { class: 'mine-list', role: 'list', 'aria-label': 'Your commentaries, in order' },
    ...ids.map((id, i) => {
      const c = meta(id);
      const row = h('div', { class: 'manage-row draggable', role: 'listitem', tabindex: 0, dataset: { id },
        'aria-label': `${c.name}, position ${i + 1} of ${ids.length}. Press and hold to drag, or use the arrow keys.`,
        onkeydown: (e) => {
          const d = { ArrowUp: -1, ArrowDown: 1 }[e.key];
          if (!d || !ids[i + d]) return;
          e.preventDefault();
          const next = [...ids]; [next[i], next[i + d]] = [next[i + d], next[i]];
          set(next);
          cm.manage.querySelector(`.manage-row[data-id="${id}"]`)?.focus();
        } },
      h('span', { class: 'grip', 'aria-hidden': 'true' }, svg(ICONS.grip)), info(c),
      h('div', { class: 'manage-actions' }, ...ownActions(c), deleteNoteBtn(() => set(ids.filter((x) => x !== id)), `Remove ${c.name}`)));
      enableHoldToDrag(row, () => set([...mine.querySelectorAll('.manage-row')].map((r) => r.dataset.id)));
      return row;
    }));
  const others = list.filter((c) => !ids.includes(c.id));
  const groups = ['zh-Hans', 'zh-Hant', 'en'].map((lang) => others.filter((c) => c.lang === lang)).filter((g) => g.length);
  cm.manage.replaceChildren(...[
    h('div', { class: 'manage-head' }, h('h2', {}, 'Edit your list'), h('button', { class: 'filled-btn', onclick: () => setManageOpen(false) }, 'Done')),
    h('p', { class: 'hint' }, 'The first one opens by default. Press and hold a commentary, then drag it to change the order.'),
    ids.length ? mine : h('p', { class: 'empty' }, 'Your list is empty. Add commentaries below.'),
    others.length ? h('div', { class: 'section-label' }, 'Add more') : null,
    ...groups.flatMap((g) => g.map((c) => h('div', { class: 'manage-row' }, info(c),
      h('div', { class: 'manage-actions' }, ...ownActions(c), h('button', { class: 'tonal-btn small-btn', onclick: () => set([...ids, c.id]) }, 'Add'))))),
  ].filter(Boolean));
}

// Press and hold a row, then drag it up or down among its siblings. A quick swipe still scrolls the page.
function enableHoldToDrag(row, onDrop) {
  let timer = null, drag = null;
  const cancel = () => { clearTimeout(timer); timer = null; };
  row.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button, input')) return;
    const start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    cancel();
    timer = setTimeout(() => {
      timer = null;
      drag = { grabY: start.y, id: start.id, moved: false };
      try { row.setPointerCapture(start.id); } catch { /* pointer already gone */ }
      row.classList.add('dragging');
      navigator.vibrate?.(12);
    }, 300);
    row.addEventListener('pointermove', function early(ev) {
      if (timer && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 8) cancel(); // it's a scroll
      if (!timer) row.removeEventListener('pointermove', early);
    });
  });
  row.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const y = e.clientY;
    // Swap with a neighbour once the finger passes its middle.
    const prev = row.previousElementSibling, next = row.nextElementSibling;
    if (next && y > next.getBoundingClientRect().top + next.offsetHeight / 2) {
      row.parentNode.insertBefore(next, row); drag.grabY += next.offsetHeight; drag.moved = true;
    } else if (prev && y < prev.getBoundingClientRect().top + prev.offsetHeight / 2) {
      row.parentNode.insertBefore(row, prev); drag.grabY -= prev.offsetHeight; drag.moved = true;
    }
    row.style.transform = `translateY(${y - drag.grabY}px)`;
  });
  const end = () => {
    cancel();
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    row.classList.remove('dragging');
    row.style.transform = '';
    if (moved) onDrop();
  };
  row.addEventListener('pointerup', end);
  row.addEventListener('pointercancel', end);
  row.addEventListener('contextmenu', (e) => e.preventDefault());
  row.addEventListener('touchmove', (e) => { if (drag) e.preventDefault(); }, { passive: false });
}

// A reference tapped in a commentary: the same commentary on that passage, remembering where it was tapped.
function openCommentaryRef(book, chapter, verse) {
  (cm.refStack ||= []).push({ pos: { ...state.pos }, current: cm.current, returnVerse: cm.returnVerse, origin: cm.origin,
    scrollTop: cm.scroller.scrollTop, homeTop: cm.homeTop, bookAt: cm.bookAt?.() });
  if (cm.refStack.length > 20) cm.refStack.shift();
  clearSelection();
  state.pos = { book, chapter }; store.set('pos', state.pos);
  Object.assign(cm, { focusVerse: verse, returnVerse: verse, origin: null, quote: null, restore: null });
  render();
}
// ‹ Back to …: the commentary where the reference was tapped, at the same place.
function commentaryRefBack() {
  const from = cm.refStack?.pop();
  if (!from) return;
  clearSelection();
  state.pos = from.pos; store.set('pos', state.pos);
  Object.assign(cm, { focusVerse: null, quote: null, returnVerse: from.returnVerse, origin: from.origin, current: from.current,
    restore: { current: from.current, scrollTop: from.scrollTop, homeTop: from.homeTop, bookAt: from.bookAt } });
  render();
}
// Back from the commentary to the Bible where it was being read: the same chapter at the same place, its words still
// selected if it was opened from a selection. (Somewhere else by then — after a reference — that chapter, at the verse.)
function backFromCommentary() {
  cm.refStack = []; // (the references followed in it end here)
  const p = cm.biblePlace || store.get('biblePlace', null); // (kept, for when the app reopened on the commentary)
  const o = cm.origin?.book === state.pos.book && cm.origin.chapter === state.pos.chapter ? cm.origin : null;
  if (!p || p.book !== state.pos.book || p.chapter !== state.pos.chapter) { goTo(state.pos, cm.returnVerse, o && { start: o.start, end: o.end }); return; }
  clearSelection();
  reader.backTo = { ...p, select: o && { start: o.start, end: o.end } }; // (applied once the chapter is drawn)
  state.tab = 'read';
  render();
}
function openCommentaryPage(verse, selection) {
  // Where the Bible was being read, to go back to exactly (from the Bible; not when the app reopens here).
  if (state.tab === 'read' && reader.mode === 'bible' && reader.scroller?.isConnected) { cm.biblePlace = { book: state.pos.book, chapter: state.pos.chapter, scrollTop: reader.scroller?.scrollTop || 0 }; store.set('biblePlace', cm.biblePlace); cm.refStack = []; }
  // The Bible words selected when the page was opened: highlights and notes made on commentary text go there.
  cm.origin = selection ? { book: state.pos.book, chapter: state.pos.chapter, start: { ...selection.start }, end: { ...selection.end } } : null;
  cm.focusVerse = verse || null;
  cm.returnVerse = verse || null;
  clearSelection();
  state.tab = 'commentary';
  render();
}

function renderCommentaryPage() {
  const { book, chapter } = state.pos;
  // (Opened before the Bible's book names are in, as when the app reopens here: drawn again once they are.)
  if (!state.books) loadBooks().then(() => { if (state.tab === 'commentary') renderCommentaryPage(); }).catch(() => {});
  const books = state.books || BOOKS_FALLBACK();
  const meta = books.find((b) => b.id === book) || books[0];
  cm.manageOpen = false; // the page always opens showing commentary, not the editor
  cm.chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Commentary' });
  cm.manage = h('div', { class: 'manage-panel', hidden: true });
  cm.status = h('div', { class: 'commentary-status', 'aria-live': 'polite' });
  cm.listEl = h('div', { class: 'c-list' });
  // The header stays put; only this area scrolls. Swiping sideways in it changes commentary.
  cm.scroller = h('div', { class: 'c-scroll', tabindex: 0, 'aria-label': 'Commentary text' }, cm.manage, cm.status, cm.listEl);
  enableCommentarySwipe(cm.scroller);
  // The selection bubble works on commentary text too, with the Bible reader's word selection.
  Object.assign(reader, { mode: 'commentary', body: cm.listEl, scroller: cm.scroller, words: [], gaps: [], verseEls: [], handles: null, toolbar: null });
  cm.listEl.addEventListener('pointerdown', (e) => { const t = e.target.closest('.commentary-text'); if (t) wrapCommentaryWords(t); }, { capture: true });
  attachReaderGestures(cm.listEl);
  // A reference in the text: the same commentary on that passage (its ‹ Back to … returns here). Taken on the finger's
  // lift, not the click: the text is split into words as it's first touched, and the click can be lost with it.
  let refDown = null;
  cm.listEl.addEventListener('pointerdown', (e) => {
    const r = e.target.closest('.c-ref, .strongs');
    refDown = r && !state.selection && e.button === 0 ? { r, x: e.clientX, y: e.clientY, t: Date.now() } : null;
  }, { capture: true });
  cm.listEl.addEventListener('pointerup', (e) => {
    const d = refDown; refDown = null;
    if (!d || Date.now() - d.t > LONG_PRESS_MS - 50 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10 || state.selection) return;
    if (d.r.classList.contains('strongs')) { // (a Greek or Hebrew word: what it is — and the click that follows the lift
      // isn't let through to the sheet's backdrop, which would close it at once)
      const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      document.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 600);
      strongsSheet(d.r.dataset.id);
    }
    else openCommentaryRef(d.r.dataset.book, +d.r.dataset.ch, +d.r.dataset.v1 || null);
  });
  cm.listEl.addEventListener('pointercancel', () => { refDown = null; });
  cm.listEl.addEventListener('click', (e) => { if (e.target.closest('.c-ref, .strongs')) e.preventDefault(); });
  // Same bars as the Read page: a slim title bar on top and the tabs below, both sliding away while reading.
  // Back to the Bible text, with the words selected when the commentary was opened still selected.
  const backToBible = () => backFromCommentary();
  const head = h('div', { class: 'c-head' },
    titleBar({ back: backToBible, backLabel: `Back to ${meta.name} ${chapter}`, title: 'Commentary', sub: h('div', { class: 'fp-sub' }, `${meta.name} ${chapter}`),
      menu: moreMenu(() => [
        { id: 'side-add-commentary', label: 'Add a commentary', icon: ICONS.addBook, action: () => addCommentarySheet() },
        { id: 'side-edit-list', label: 'Edit commentary list', icon: ICONS.editShelf, toggle: { get: () => cm.manageOpen, set: setManageOpen, announce: false } },
        // (One added from the person's own book: theirs to delete.)
        // (One added from a book on the shelf: that book, open where the comment being read is.)
        ...(cm.listEl.querySelector('.c-entry')?.openBook ? [{ id: 'side-open-book', label: 'Open in the book', icon: ICONS.books, action: () => openCommentaryInBook() }] : []),
        ...(cm.list?.find((c) => c.id === cm.current)?.own ? [{ id: 'side-delete-commentary', label: 'Delete this commentary', icon: ICONS.trash, action: () => deleteOwnCommentary(cm.current) }] : []),
        gesturesItem('commentary'),
      ]) }),
    cm.chips);
  new ResizeObserver(() => { cm.scroller.style.paddingTop = `${head.offsetHeight + 10}px`; }).observe(head);
  // The dictionary panel's arrow, once you've scrolled away from where the page opened: it returns there.
  cm.homeTop = 0;
  const toTop = h('button', { class: 'to-top page-top', type: 'button', hidden: true, 'aria-label': 'Back to where you started', title: 'Back to where you started',
    onclick: () => cm.scroller.scrollTo({ top: cm.homeTop, behavior: 'smooth' }) }, svg(ICONS.arrowUp));
  hideBarsWhileReading(cm.scroller, { reading: () => !cm.manageOpen, onScroll: (top) => {
    // Below where the page opened: an up arrow. Above it: a down arrow. Either returns there.
    const dir = cm.manageOpen ? 0 : top > cm.homeTop + 300 ? 1 : top < cm.homeTop - 300 ? -1 : 0;
    toTop.hidden = !dir;
    if (dir) {
      toTop.replaceChildren(svg(dir > 0 ? ICONS.arrowUp : ICONS.arrowDown));
      const name = dir > 0 ? 'Back up to where you started' : 'Back down to where you started';
      toTop.setAttribute('aria-label', name); toTop.title = name;
    }
  } });
  // A tap on the text (not a button, link or the list editor) shows or hides the bars.
  cm.scroller.addEventListener('click', (e) => {
    if (cm.manageOpen || cm.listEl.contains(e.target) || e.target.closest('button, a, input, .manage-panel')) return; // taps on the text are handled with the selection
    toggleBars();
  });
  // (After a reference: back to where it was tapped.)
  const from = cm.refStack?.[cm.refStack.length - 1];
  const backPill = from ? h('button', { class: 'back-pill', type: 'button', onclick: commentaryRefBack }, `‹ Back to ${bookName(from.pos.book)} ${from.pos.chapter}`) : null;
  mount(h('main', { class: 'screen commentary-page' },
    head,
    cm.scroller,
    toTop, backPill));
  loadCommentaryPage();
}
const BOOKS_FALLBACK = () => [{ id: state.pos.book, name: bookName(state.pos.book), chapters: 999 }];

async function loadCommentaryPage() {
  const token = ++cm.token;
  const { book, chapter } = state.pos;
  clearSelection(); reader.words = []; reader.gaps = [];
  const stale = () => token !== cm.token || state.tab !== 'commentary' || state.pos.book !== book || state.pos.chapter !== chapter;
  try { cm.list = await loadCommentaryList(); } catch {
    if (!stale()) setStatus(h('p', { class: 'error' }, "Couldn't load commentaries. Check your connection."));
    return;
  }
  if (stale()) return;
  const ids = myCommentaryIds(cm.list);
  const pinned = cm.quote?.id || cm.restore?.current;
  cm.current = pinned && cm.list.some((c) => c.id === pinned) ? pinned
    : ids.includes(cm.current) ? cm.current : ids.includes(store.get('commentary', null)) ? store.get('commentary', null) : ids[0] || null;
  drawCommentaryChips(); drawManage();
  cm.listEl.replaceChildren();
  if (!cm.current) return setStatus(h('p', { class: 'empty-inline' }, 'Your commentary list is empty. Open the side bar and tap the pencil to add some.'));
  const meta = cm.list.find((c) => c.id === cm.current);
  const credit = h('p', { class: 'credit' }, meta.licenseUrl ? h('a', { href: meta.licenseUrl, target: '_blank', rel: 'noopener' }, meta.license) : meta.license);
  if (meta.missingBooks.includes(book)) return setStatus(h('p', { class: 'empty-inline' }, `${meta.name} doesn't cover ${bookName(book)}. Pick another commentary above.`));

  const key = `${meta.id}/${book}/${chapter}`;
  let data = commentaryCache.get(key);
  if (!data) {
    setStatus(h('p', { class: 'empty-inline' }, `Loading ${meta.name}…`));
    try { data = await api('GET', `/api/commentaries/${meta.id}/${book}/${chapter}`); commentaryCache.set(key, data); } catch (e) {
      if (!stale()) setStatus(h('p', { class: e.status === 404 ? 'empty-inline' : 'error' },
        e instanceof OfflineError ? "You're offline. Commentary needs a connection the first time you open a chapter." : e.message));
      return;
    }
    if (stale()) return;
  }
  // One added from a book on the shelf: its comments shown from the book itself, as printed.
  let fromBook = null;
  if (data.lib) {
    const stop = loading();
    try { fromBook = await openCommentaryBook(data); } catch (e) {
      if (!stale()) setStatus(h('p', { class: 'error' }, e instanceof OfflineError ? shelfOpenError(e) : "The book this commentary is read from couldn't be opened."));
      return;
    } finally { stop(); }
    if (stale()) return;
  }
  let verses = [];
  try { verses = await loadChapter(book, chapter); } catch { /* show commentary without the verse text */ }
  if (stale()) return;
  cm.verses = verses; cm.meta = meta;
  const verseCount = verses.length || Math.max(0, ...data.entries.map((e) => e.verse));
  setStatus(data.entries.length || data.introduction || data.introductionAt ? null : h('p', { class: 'empty-inline' }, `${meta.name} has no comments on this chapter.`),
    h('div', { class: 'c-meta' }, credit, swipeHint()));

  const sections = [];
  if (fromBook) {
    if (data.entries.length || data.introductionAt || cm.restore?.bookAt) await showCommentaryBook(meta, data, fromBook, stale);
    cm.slideFrom = 0; cm.restore = null; cm.quote = null;
    return;
  }
  cm.listEl.style.overflowAnchor = ''; // (as the book view leaves it)
  // (Its headings in the commentary's own language, whatever the interface's.)
  const zh = /^zh/.test(meta.lang || ''), name = commentaryBookName(meta, book);
  if (data.introduction) sections.push(commentarySection(meta, zh ? `${name} ${chapter} 导论` : `Introduction to ${name} ${chapter}`, data.introduction, null, 0, 0));
  data.entries.forEach((e, i) => {
    const last = Math.min(i + 1 < data.entries.length ? data.entries[i + 1].verse - 1 : verseCount, verseCount || e.verse);
    const to = Math.max(last, e.verse);
    const label = zh ? `第 ${e.verse}${to > e.verse ? `–${to}` : ''} 节` : to > e.verse ? `Verses ${e.verse}–${to}` : `Verse ${e.verse}`;
    const text = verses.slice(e.verse - 1, to).map(([t], k) => `${e.verse + k} ${t}`).join(' ');
    sections.push(commentarySection(meta, label, e.text, text, e.verse, to));
  });
  cm.listEl.replaceChildren(...sections);
  if (cm.slideFrom) {
    slideIn(cm.listEl, cm.slideFrom);
    cm.slideFrom = 0;
  }

  const restore = cm.restore; cm.restore = null;
  if (restore && restore.current === meta.id) { restoreCommentaryView(sections, restore); return; }
  const quote = cm.quote; cm.quote = null;
  if (quote && quote.id === meta.id && showQuoted(sections, quote)) return;
  if (cm.focusVerse) {
    const v = cm.focusVerse;
    const target = sections.find((el) => +el.dataset.from <= v && v <= +el.dataset.to);
    if (target) {
      requestAnimationFrame(() => {
        cm.scroller.scrollTop = target.offsetTop - cm.scroller.offsetTop - 8; flashEl(target);
        cm.homeTop = cm.scroller.scrollTop; // where the page opened; the arrow brings you back here
      });
    } else { toast(`No comment on verse ${v} in ${meta.name}. Showing the whole chapter.`); cm.homeTop = cm.scroller.scrollTop; }
  } else { cm.scroller.scrollTop = 0; cm.homeTop = 0; }
}

function swipeHint() {
  const ids = myCommentaryIds(cm.list || []);
  if (ids.length < 2) return null;
  return h('span', { class: 'swipe-hint' }, `‹ swipe › · ${ids.indexOf(cm.current) + 1} of ${ids.length}`);
}

// Move to the next (dir 1) or previous (dir -1) commentary in the person's list.
function switchCommentary(dir) {
  const ids = myCommentaryIds(cm.list || []);
  const i = ids.indexOf(cm.current);
  const next = ids[i + dir];
  if (!next) return false;
  cm.current = next;
  store.set('commentary', next);
  cm.slideFrom = dir; // new content slides in from that side
  loadCommentaryPage();
  return true;
}

// Horizontal swipe on the commentary area (the readers' own gesture), or the arrow keys. Vertical movement is left to scrolling.
function enableCommentarySwipe(el) {
  enableChapterSwipe(el, () => cm.listEl, (dir) => {
    if (!switchCommentary(dir)) toast(dir > 0 ? 'That was the last commentary in your list.' : 'That was the first commentary in your list.');
  }, { blocked: () => cm.manageOpen, sideTaps: false, fade: true });
  el.addEventListener('keydown', (e) => { // keyboard: arrow keys while the commentary area has focus
    if (e.target.closest('.handle') || state.selection) return; // arrows move a selection handle instead
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); switchCommentary(e.key === 'ArrowRight' ? 1 : -1); }
  });
}

// An own commentary, read like the shelf's reader: the shelf book it was added from (kept on this phone after the first
// time), its whole page where this chapter's comments are, at the comment on the verse you came from (else the chapter's
// first) — and ‹ Previous / Next › to the book's pages around it.
async function openCommentaryBook(data) {
  const b = { id: data.lib.id, title: data.lib.title, format: data.lib.format, local: isLocalBookId(data.lib.id) };
  return { b, book: await openShelfBook(b, { keep: true }) };
}
const commentaryMaps = {};
// The Bible book paragraph k of ebook page i is about: the comment it's in, else the last one before it (on that page or
// an earlier one), else the one being read.
function bibleBookAt(pages, i, k) { return commentAt(pages, i, k)?.[2] || state.pos.book; }
// The comment paragraph k of ebook page i is in (or the last one before it): [first, last, book, chapter, verse, last verse].
function commentAt(pages, i, k) {
  const on = pages[i] || [];
  const inIt = on.find(([a, z]) => a <= k && k <= z);
  if (inIt) return inIt;
  const before = on.filter(([, z]) => z < k).pop();
  if (before) return before;
  for (let j = i - 1; j >= Math.max(0, i - 50); j--) if (pages[j]?.length) return pages[j][pages[j].length - 1];
  return null;
}
function showCommentaryBook(meta, data, { b, book }, stale = () => false) {
  const v = cm.focusVerse;
  const quote = cm.quote?.id === meta.id && cm.quote.text ? cm.quote : null; // (from a quote in a note: the words quoted)
  const entries = data.entries;
  const target = (v && [...entries].reverse().find((e) => e.verse <= v)) || null;
  let at = target?.at[0] || data.introductionAt?.[0] || entries[0]?.at[0];
  // (Back from a reference: where you were reading.)
  const back = cm.restore?.current === meta.id ? cm.restore.bookAt : null;
  if (back) at = [back.i, null];
  else if (v && !target) toast(`No comment on verse ${v} in ${meta.name}. Showing the whole chapter.`);
  const next = target && entries[entries.indexOf(target) + 1];
  const from = target?.verse || 0, to = target ? Math.max(target.verse, (next?.verse || cm.verses.length + 1) - 1) : 0;
  const n = book.chapters.length;
  // Which Bible book each paragraph is about (from the index), loaded once per commentary.
  const bookMap = (commentaryMaps[meta.id] ||= api('GET', `/api/my-commentaries/${meta.id}/map`).then((r) => r.pages).catch(() => { delete commentaryMaps[meta.id]; return {}; }));
  // The whole book, one of its pages after another, loaded as you scroll up or down from where you came in.
  // (Each page a section, numbered by its place in the book so selections across them keep their order.)
  const page = async (i) => {
    let frag;
    try { frag = await book.render(i); } catch { frag = document.createDocumentFragment(); }
    const sec = h('section', { class: 'c-entry c-book', lang: meta.lang, dataset: { i, v: i + 1, from: i === at[0] ? from : 0, to: i === at[0] ? to : 0 } },
      h('div', { class: 'commentary-text from-book' }, frag));
    // (References with no book name: in the Bible book that paragraph is about.)
    const where = await bookMap;
    leavesIn(sec).forEach((leaf, k) => linkBibleRefs(leaf, bibleBookAt(where, i, k)));
    showStrongs(sec); // (G3704, H430: the Greek or Hebrew word)
    // ⋯ Open in the book: the shelf's reader, at the paragraph at the top of the screen.
    sec.openBook = () => {
      const top = cm.scroller.getBoundingClientRect().top + (document.querySelector('.c-head')?.offsetHeight || 0);
      const blocks = [...sec.querySelectorAll(BOOK_BLOCKS)].filter((el) => !el.querySelector(BOOK_BLOCKS));
      openShelfBookAt(b.id, { chapter: i, block: blocks.findIndex((el) => el.getBoundingClientRect().bottom > top) + 1 });
    };
    return sec;
  };
  let lo = at[0], hi = at[0], busy = false, watchHeight = null;
  const list = cm.listEl;
  const more = async () => {
    if (busy || stale() || !list.isConnected) return;
    const sc = cm.scroller;
    busy = true;
    try {
      if (hi < n - 1 && sc.scrollTop + sc.clientHeight > sc.scrollHeight - 1500) { // (near the end: the next page)
        const sec = await page(++hi);
        if (!stale()) { list.append(sec); watchHeight?.(sec); }
      } else if (lo > 0 && sc.scrollTop < 1200) { // (near the start: the page before, the place kept where it is)
        const sec = await page(--lo);
        if (stale()) return;
        const before = sc.scrollHeight;
        list.prepend(sec);
        const grew = sc.scrollHeight - before;
        sc.scrollTop += grew; cm.homeTop += grew;
        watchHeight?.(sec);
      } else return;
    } finally { busy = false; }
    requestAnimationFrame(more); // (until there's enough above and below)
  };
  return (async () => {
    const stop = loading();
    const first = await page(at[0]);
    if (stale()) { stop(); return; }
    // (Shown once it's at the place it goes to — not its top first — and the loading circle goes as it's shown.)
    first.style.visibility = 'hidden';
    list.replaceChildren(first);
    list.style.overflowAnchor = 'none';
    // A picture appearing later above the place being read (in a page added above, say): the place stays put.
    watchHeight = (sec) => {
      for (const img of sec.querySelectorAll('img')) {
        if (img.complete && img.naturalHeight) continue;
        const was = img.offsetHeight;
        const grown = () => {
          const now = img.offsetHeight, top = cm.scroller.getBoundingClientRect().top + (document.querySelector('.c-head')?.offsetHeight || 0);
          if (now !== was && list.contains(img) && img.getBoundingClientRect().bottom - (now - was) < top) { cm.scroller.scrollTop += now - was; cm.homeTop += now - was; }
        };
        img.addEventListener('load', grown, { once: true });
        img.addEventListener('error', grown, { once: true });
      }
    };
    watchHeight(first); // (its pictures appearing above the place, a moment later: it stays put)
    if (cm.slideFrom) slideIn(list, cm.slideFrom);
    const posIn = (el) => el.getBoundingClientRect().top - cm.scroller.getBoundingClientRect().top + cm.scroller.scrollTop; // (its place in the scroll)
    // (Where the page is being read: the book's page at the top of the screen, and how far into it.)
    cm.bookAt = () => {
      if (!list.isConnected) return null;
      const top = cm.scroller.getBoundingClientRect().top + (document.querySelector('.c-head')?.offsetHeight || 0);
      const sec = [...list.children].find((x) => x.getBoundingClientRect().bottom > top) || first;
      return { i: +sec.dataset.i, offset: cm.scroller.scrollTop - posIn(sec) }; // (how far down that page it's scrolled)
    };
    requestAnimationFrame(() => {
      if (stale()) { stop(); return; }
      // (The room under the title bar first — otherwise added a moment later, moving the text down after it's placed.)
      const head = document.querySelector('.c-head');
      if (head) cm.scroller.style.paddingTop = `${head.offsetHeight + 10}px`;
      const leaves = leavesIn(first), el = at[1] != null && leaves[at[1]];
      const quoted = quote && markQuoted(first, quote, +first.dataset.v);
      if (quoted) cm.scroller.scrollTop += quoted[0].el.getBoundingClientRect().top - cm.scroller.getBoundingClientRect().top - (document.querySelector('.c-head')?.offsetHeight || 0) - 60;
      else if (back) cm.scroller.scrollTop = posIn(first) + back.offset;
      else if (el) {
        cm.scroller.scrollTop += el.getBoundingClientRect().top - cm.scroller.getBoundingClientRect().top - (document.querySelector('.c-head')?.offsetHeight || 0) - 8;
        // (The whole comment it went to lights up for a moment: its paragraphs on this page.)
        const ranges = (target ? target.at : (data.introductionAt || entries[0]?.at || [])).filter(([i]) => i === at[0]);
        for (const [, a, z] of ranges) for (let k = a; k <= z; k++) flashEl(leaves[k]);
        flashEl(el);
      }
      cm.homeTop = cm.scroller.scrollTop; // where the page opened; the arrow brings you back here
      // The book's pages around it are got ready after the arrival has lit up — preparing them can keep a phone busy
      // for a while, and the light-up would be over before it was seen — or at once if you scroll.
      const placed = cm.scroller.scrollTop, calmUntil = Date.now() + 1700;
      cm.scroller.addEventListener('scroll', function onScroll() {
        if (stale() || !list.contains(first)) { cm.scroller.removeEventListener('scroll', onScroll); return; }
        if (Date.now() < calmUntil && Math.abs(cm.scroller.scrollTop - placed) < 40) return; // (only its own placing)
        more();
      }, { passive: true });
      first.style.visibility = '';
      stop();
      setTimeout(more, 1700);
    });
    if (!(lib.books || []).some((x) => x.id === b.id)) loadLibrary().catch(() => {}); // (for Open in the book)
  })();
}
// A commentary's name for a Bible book: in its own language (Chinese or English), not the interface's.
function commentaryBookName(meta, id) {
  const i = state.books?.findIndex((x) => x.id === id) ?? -1;
  return /^zh/.test(meta.lang || '') && ZH_BOOKS[i] ? ZH_BOOKS[i] : enBookName(id);
}
// (label: already in the commentary's language — given as text nodes, so it isn't translated to the interface's.)
function commentarySection(meta, label, text, verseText, from, to) {
  const { book, chapter } = state.pos;
  const said = (t) => document.createTextNode(t);
  const section = h('section', { class: 'c-entry', lang: meta.lang, dataset: { from, to } },
    from
      ? h('button', { class: 'c-label', title: 'Read these verses', onclick: () => goTo({ book, chapter }, from) }, said(`${commentaryBookName(meta, book)} ${chapter} · ${label} ›`))
      : h('div', { class: 'c-label' }, said(label)),
    verseText ? h('p', { class: 'c-verses', lang: 'en' }, verseText) : null,
    h('div', { class: 'commentary-text' }, text));
  linkBibleRefs(section.querySelector('.commentary-text'));
  showStrongs(section.querySelector('.commentary-text'));
  return section;
}

// Mark the quoted words in their passage and scroll to them. False if the quote can't be found.
function showQuoted(sections, quote) {
  const sec = sections.find((el) => +el.dataset.from === quote.from);
  const hit = sec && markQuoted(sec, quote, sections.indexOf(sec) + 1);
  if (!hit) return false;
  requestAnimationFrame(() => {
    const pad = parseFloat(cm.scroller.style.paddingTop) || 60;
    cm.scroller.scrollTop += hit[0].el.getBoundingClientRect().top - cm.scroller.getBoundingClientRect().top - pad - 60;
    cm.homeTop = cm.scroller.scrollTop;
  });
  return true;
}
// Find the quoted words in a commentary section (its words numbered v) and light them up for a moment: their words, or null.
function markQuoted(sec, quote, v) {
  const textEl = sec.querySelector('.commentary-text');
  if (!textEl) return null;
  wrapCommentaryWords(textEl);
  const ws = reader.words.filter((x) => x.v === v);
  let str = '';
  const spans = ws.map((x, i) => { if (i && x.el.previousSibling?.classList?.contains('g')) str += ' '; const a = str.length; str += x.el.textContent; return [a, str.length]; });
  const needle = quote.text.replace(/…$/, '').replace(/\s+/g, ' ').trim();
  const at = needle ? str.indexOf(needle) : -1;
  if (at < 0) return null;
  const hit = ws.filter((_, i) => spans[i][1] > at && spans[i][0] < at + needle.length);
  const first = hit[0].w, last = hit[hit.length - 1].w;
  // (Lit up for a moment, as every place a link goes to is, then as before.)
  hit.forEach((x) => flashEl(x.el));
  reader.gaps.forEach((g) => { if (g.v === v && g.w >= first && g.w < last) flashEl(g.el); });
  return hit;
}

// Coming back from a verse link: same scroll position, same selected words, dictionary reopened.
function restoreCommentaryView(sections, r) {
  requestAnimationFrame(() => {
    cm.scroller.scrollTop = r.scrollTop; cm.homeTop = r.homeTop ?? r.scrollTop;
    const sel = r.selection, textEl = sel && sections[sel.start.v - 1]?.querySelector('.commentary-text');
    if (!textEl) return;
    for (let v = sel.start.v; v <= sel.end.v; v++) { const t = sections[v - 1]?.querySelector('.commentary-text'); if (t) wrapCommentaryWords(t); }
    setSelection(sel.start, sel.end);
    if (r.panel) reader.toolbar?.querySelector('.dict-btn')?.click();
  });
}

/* ----- Bible references in commentary text, tappable ----- */
// Chinese names (和合本, with 记/纪 either way) and their usual short forms, in Bible order; English names and abbreviations.
const CN_NUM = '[一二三四五六七八九十百零〇]{1,5}';
let refPatterns = null;
function bibleRefPatterns() {
  if (refPatterns || !state.books) return refPatterns;
  const zh = new Map();
  // (The short forms are the dictionary's — REF_ZH — with 约壹/约贰/约叁 for 约一/约二/约三 too.)
  ZH_BOOKS.forEach((n, i) => { for (const x of [n, n.replace('纪', '记'), n.replace('记', '纪'), REF_ZH[i], REF_ZH[i]?.replace(/^约([一二三])$/, (_, d) => `约${'壹贰叁'['一二三'.indexOf(d)]}`)]) if (x) zh.set(x, i); });
  const names = [...zh.keys()].sort((a, b) => b.length - a.length).join('|');
  // 撒母耳记下八章 · 撒母耳记下二十一15～22 · 王上二十二1 · 六章31～46节 · (after one with a book) ，十二29～31
  const zhRe = new RegExp(`(${names})?(${CN_NUM})(?:([章篇])(?:\\s*(\\d{1,3})(?:\\s*[～~\\-–—至]\\s*(\\d{1,3}))?\\s*节?)?|(\\d{1,3})(?:\\s*[～~\\-–—至]\\s*(\\d{1,3}))?)`, 'g');
  // Dan 3:28-30 · 2 Sam. 7:1 · Genesis 1:1–3
  const enRe = /\b([123]\s?)?([A-Z][a-z]{1,14})\.?\s+(\d{1,3}):(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?/g;
  // 代下 2:8 · 王上 10:18-20 (a Chinese name, then chapter:verse in digits)
  const zhNumRe = new RegExp(`(${names})\\s*(\\d{1,3})\\s*[:：]\\s*(\\d{1,3})(?:\\s*[-–—~～]\\s*(\\d{1,3}))?`, 'g');
  // 7:6-7 · 10:18-20 with no book: in the book being read, or the one just named before it (；3:4)
  const bareRe = /(\d{1,3})\s*[:：]\s*(\d{1,3})(?:\s*[-–—~～]\s*(\d{1,3}))?(?![\d:：])/g;
  const SHORT_EN = { mt: 39, mk: 40, lk: 41, jn: 42 };
  const en = (num, word) => {
    const key = `${num ? num.trim() : ''}${word}`.toLowerCase();
    let i = OSIS_BOOKS.findIndex((o) => o.toLowerCase() === key);
    if (i < 0) i = REF_EN.findIndex((o) => o.toLowerCase() === key);
    if (i < 0 && key in SHORT_EN) i = SHORT_EN[key];
    if (i < 0 && word.length >= 2) i = state.books.findIndex((b) => (b.enName || b.name).replace(/\s+/g, '').toLowerCase().startsWith(key));
    return i;
  };
  return (refPatterns = { zh, zhRe, enRe, en, zhNumRe, bareRe });
}
// A reference tapped outside a commentary (a dictionary, the wiki): that passage in the Bible, with a way back.
document.addEventListener('click', (e) => {
  const r = e.target.closest?.('.c-ref');
  if (!r || r.closest('.c-list')) return; // (in a commentary: its own handling, the same commentary there)
  e.preventDefault(); e.stopPropagation();
  openReference(r.dataset.book, +r.dataset.ch, +r.dataset.v1 || null, +r.dataset.v2 || null);
});
// Wrap the references in an element's text in tappable links (tapping one: that passage in the Bible, with a way back).
// A Chinese one with no book name is in the same book as the one just before it (，十二29～31), or with 章 in the book
// being read (六章31～46节, or after a "see": 见九27); bare verse marks like a comment's own 十六42 stay as they are.
function linkBibleRefs(root, book = state.pos.book) {
  const p = bibleRefPatterns();
  if (!p) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest('.c-ref, a, button') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  const texts = [];
  while (walker.nextNode()) texts.push(walker.currentNode);
  const here = book ? state.books.findIndex((b) => b.id === book) : -1; // (none in a dictionary: no bare references there)
  for (const t of texts) {
    const text = t.nodeValue;
    if (!/\d|[章篇]/.test(text)) continue;
    const found = [];
    let last = null;
    for (const m of text.matchAll(p.zhRe)) {
      const [all, name, cn, zhang, v1a, v2a, v1b, v2b] = m;
      const v1 = +(v1a || v1b) || null, v2 = +(v2a || v2b) || null;
      let i = name ? p.zh.get(name) : -1;
      if (!name) {
        const joined = last && /^\s*[，,、；;及和与]\s*$/.test(text.slice(last.end, m.index));
        // (after a "see" — 见九27, 参看十一章, 见第九章 — one in the book being read)
        const see = /(见|参看|参阅|参照|参考|对照|比较|参|cf\.?)\s*第?\s*$/i.test(text.slice(Math.max(0, m.index - 6), m.index));
        if (joined) i = last.i; else if ((zhang && v1) || (see && (zhang || v1))) i = here; else { last = null; continue; }
      } else if (!zhang && !v1) { last = null; continue; }
      const meta = state.books[i], ch = numberOf(cn);
      if (!meta || !(ch >= 1 && ch <= meta.chapters)) { last = null; continue; }
      found.push({ start: m.index, end: m.index + all.length, book: meta.id, ch, v1, v2 });
      last = { end: m.index + all.length, i };
    }
    for (const m of text.matchAll(p.enRe)) {
      const i = p.en(m[1], m[2]), meta = state.books[i];
      if (!meta || !(+m[3] >= 1 && +m[3] <= meta.chapters)) continue;
      found.push({ start: m.index, end: m.index + m[0].length, book: meta.id, ch: +m[3], v1: +m[4], v2: +m[5] || null });
    }
    for (const m of text.matchAll(p.zhNumRe)) {
      const meta = state.books[p.zh.get(m[1])];
      if (!meta || !(+m[2] >= 1 && +m[2] <= meta.chapters)) continue;
      found.push({ start: m.index, end: m.index + m[0].length, book: meta.id, ch: +m[2], v1: +m[3], v2: +m[4] || null });
    }
    // (Bare chapter:verse, last, so a reference with its book named, starting earlier, keeps its place.)
    found.sort((a, b) => a.start - b.start);
    for (const m of text.matchAll(p.bareRe)) {
      if (found.some((f) => m.index < f.end && m.index + m[0].length > f.start)) continue; // (part of one already)
      const before = text.slice(0, m.index);
      // (Not after a book name not known, a number, or a word saying it's a time of day — 下午3:30, 3:30 pm.)
      if (/[A-Za-z]\.?\s*$|[\d.:]$|(上午|下午|晚上|早上|凌晨|中午|傍晚|清晨|夜里|点钟)\s*$/.test(before) || /^\s*([ap]\.?m\b|点|时)/i.test(text.slice(m.index + m[0].length))) continue;
      const prev = [...found].reverse().find((f) => f.end <= m.index);
      const book = prev && /^\s*[;；,，、及和与]\s*$/.test(text.slice(prev.end, m.index)) ? prev.book : (here >= 0 ? state.books[here].id : null);
      const meta = book && state.books.find((b) => b.id === book);
      if (!meta || !(+m[1] >= 1 && +m[1] <= meta.chapters)) continue;
      found.push({ start: m.index, end: m.index + m[0].length, book, ch: +m[1], v1: +m[2], v2: +m[3] || null });
      found.sort((a, b) => a.start - b.start);
    }
    if (!found.length) continue;
    found.sort((a, b) => a.start - b.start);
    const frag = document.createDocumentFragment();
    let at = 0;
    for (const f of found) {
      if (f.start < at) continue;
      frag.append(text.slice(at, f.start), h('span', { class: 'c-ref', role: 'link', tabindex: 0, dataset: { book: f.book, ch: f.ch, v1: f.v1 || '', v2: f.v2 || '' } }, document.createTextNode(text.slice(f.start, f.end))));
      at = f.end;
    }
    frag.append(text.slice(at));
    t.replaceWith(frag);
  }
}

/* ----- Strong's numbers in commentary text (G3704, H430): shown as the Greek or Hebrew word itself ----- */
// A tap on one: its word, transliteration, meaning and number (Strong's dictionaries, Open Scriptures' edition, CC BY-SA).
const strongsWords = new Map(); // "G3704" -> { lemma, translit, def, kjv } | null (not in the dictionary)
const STRONGS_RE = /(?<![A-Za-z0-9])([GH])0*(\d{1,4})(?![0-9])/g;
async function showStrongs(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest('.strongs, .c-ref, a, button') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  const texts = [];
  while (walker.nextNode()) if (/[GH]\d/.test(walker.currentNode.nodeValue)) texts.push(walker.currentNode);
  if (!texts.length) return;
  const ids = [...new Set(texts.flatMap((t) => [...t.nodeValue.matchAll(STRONGS_RE)].map((m) => m[1] + m[2])))].filter((id) => !strongsWords.has(id));
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids.slice(i, i + 100);
    try { const { entries } = await api('GET', `/api/strongs?ids=${part.join(',')}`); for (const id of part) strongsWords.set(id, entries[id] || null); }
    catch { return; } // (offline: the numbers stay as they are)
  }
  for (const t of texts) {
    if (!t.isConnected) continue;
    const text = t.nodeValue, frag = document.createDocumentFragment();
    let at = 0, any = false;
    for (const m of text.matchAll(STRONGS_RE)) {
      const id = m[1] + m[2], w = strongsWords.get(id);
      if (!w?.lemma) continue;
      const greek = m[1] === 'G';
      frag.append(text.slice(at, m.index), h('span', { class: 'strongs', role: 'link', tabindex: 0, lang: greek ? 'grc' : 'he', dir: greek ? 'ltr' : 'rtl',
        title: `${w.translit} · ${id}`, dataset: { id } }, document.createTextNode(w.lemma)));
      at = m.index + m[0].length; any = true;
    }
    if (!any) continue;
    frag.append(text.slice(at));
    t.replaceWith(frag);
  }
}
/* ----- Theology and doctrine (public/theology.json): core terms, their names, origin, definition; doctrines' teaching ----- */
let theology = null;
// Its terms (lower case) → their entries, loaded once.
function theologyTerms() {
  theology ||= fetch('/theology.json').then((r) => r.json()).then((d) => {
    const by = new Map();
    for (const e of d.entries) for (const t of e.terms) by.set(t, e);
    return by;
  }).catch((e) => { theology = null; throw e; });
  return theology;
}
function theologyFor(word) {
  const w = String(word || '').toLowerCase();
  return theologyTerms().then((by) => by.get(w) || by.get(w.replace(/ies$/, 'y')) || by.get(w.replace(/es$/, '')) || by.get(w.replace(/s$/, '')) || null);
}
const LANG_NAMES = { he: ['Hebrew', '希伯来文'], arc: ['Aramaic', '亚兰文'], grc: ['Greek', '希腊文'], la: ['Latin', '拉丁文'], zh: ['Chinese', '中文'], en: ['English', '英文'] };
const inLang = (x) => (x ? (LANG === 'zh' ? x.zh : x.en) || x.en || '' : '');
const tn = (x) => document.createTextNode(x);
// Its key verses, as links (to the Bible).
function versesRow(verses) {
  if (!verses?.length) return null;
  const p = h('p', { class: 'bd-text th-verses' }, tn(verses.join('; ')));
  linkBibleRefs(p, null);
  return h('div', {}, h('div', { class: 'th-label' }, 'Key verses'), p);
}
function theologySection(t) {
  return h('section', { class: 'bd src-theology', lang: LANG === 'zh' ? 'zh-Hans' : 'en' },
    h('div', { class: 'bd-head' }, 'Theology', h('span', { class: 'bd-src' }, tn(` · ${inLang(t.title)}`))),
    h('p', { class: 'bd-text' }, tn(inLang(t.definition))),
    h('div', { class: 'th-label' }, 'Names'),
    h('div', { class: 'th-names' }, ...t.names.map((n) => h('div', { class: 'th-name' },
      h('span', { class: 'th-lang' }, tn(LANG_NAMES[n.lang]?.[LANG === 'zh' ? 1 : 0] || n.lang)),
      h('span', { class: 'th-word', lang: n.lang === 'zh' ? 'zh-Hans' : n.lang, dir: n.lang === 'he' || n.lang === 'arc' ? 'rtl' : 'ltr' }, tn(n.text)),
      n.tr ? h('span', { class: 'th-tr' }, tn(n.tr)) : null,
      n.note ? h('span', { class: 'th-note' }, tn(inLang(n.note))) : null))),
    t.related?.length ? h('div', {}, h('div', { class: 'th-label' }, 'Related names'), h('ul', { class: 'th-list' }, ...t.related.map((r) => h('li', {}, tn(inLang(r)))))) : null,
    t.origin ? h('div', {}, h('div', { class: 'th-label' }, 'Origin'), h('p', { class: 'bd-text' }, tn(inLang(t.origin)))) : null,
    versesRow(t.verses));
}
function doctrineSection(t) {
  const d = t.doctrine;
  return h('section', { class: 'bd src-doctrine', lang: LANG === 'zh' ? 'zh-Hans' : 'en' },
    h('div', { class: 'bd-head' }, 'Doctrine', h('span', { class: 'bd-src' }, tn(` · ${inLang(t.title)}`))),
    h('p', { class: 'bd-text' }, tn(inLang(d.summary))),
    d.history ? h('div', {}, h('div', { class: 'th-label' }, 'How it was defined'), h('p', { class: 'bd-text' }, tn(inLang(d.history)))) : null,
    d.views?.length ? h('div', {}, h('div', { class: 'th-label' }, 'Views'), h('ul', { class: 'th-list' }, ...d.views.map((v) => h('li', {}, tn(inLang(v)))))) : null,
    versesRow(t.verses));
}

// The Greek or Hebrew words the KJV renders with an English word (see the dictionary bubble), kept for the session.
const originalWords = new Map();
// Both, each on its own (so neither crowds the other out): [{ which: 'G' | 'H', words }], the language of the testament
// being read first (the Old: Hebrew; the New: Greek; elsewhere Greek), and only those with any.
function originalWordsFor(word) {
  const i = reader.mode === 'bible' || reader.mode === 'commentary' ? (state.books || []).findIndex((b) => b.id === state.pos.book) : -1;
  const order = i >= 0 && i < 39 ? ['H', 'G'] : ['G', 'H'];
  if (!originalWords.has(word)) {
    originalWords.set(word, Promise.all(['G', 'H'].map((which) => api('GET', `/api/strongs/search?word=${encodeURIComponent(word)}&in=${which}`)
      .then(({ words }) => { for (const x of words) strongsWords.set(x.id, x); return { which, words }; })))
      .catch((e) => { originalWords.delete(word); throw e; }));
  }
  return originalWords.get(word).then((both) => order.map((w) => both.find((x) => x.which === w)).filter((x) => x.words.length));
}
// How to say a Greek or Hebrew word, in English letters (HO-pohs, el-o-HEEM), in the same pill as an English word's
// 英/美 ones. It sounds only when there's a recording of the word (Wikimedia Commons, found by the server): then it
// gets its speaker and a tap plays it; with none, it stays a plain label.
function sayItRow(w, cls = 'strongs-say') {
  if (!w.say) return null;
  const greek = w.id?.[0] !== 'H';
  const btn = h('button', { class: 'pron no-audio', type: 'button', disabled: true, 'aria-label': `/${w.say}/` },
    h('span', { class: 'accent' }, greek ? 'GRK' : 'HEB'), h('span', { class: 'ipa' }, document.createTextNode(`/${w.say}/`)));
  if (w.id) recordingFor(w.id).then((rec) => {
    if (!rec || !btn.isConnected) return;
    btn.disabled = false; btn.classList.remove('no-audio');
    btn.setAttribute('aria-label', `${tr('Hear it')}: /${w.say}/`);
    btn.title = tr(rec.modern ? 'Recording (Modern Greek), Wikimedia Commons' : 'Recording, Wikimedia Commons');
    btn.append(svg(ICONS.speaker));
    btn.onclick = (e) => {
      e.stopPropagation();
      const a = new Audio(rec.url);
      btn.classList.add('playing');
      a.onended = a.onerror = () => btn.classList.remove('playing');
      a.play().catch(() => btn.classList.remove('playing'));
    };
    positionToolbar();
  });
  return h('div', { class: `dict-prons ${cls}` }, btn);
}
// Whether a word has a recording: asked once each (two at a time, so Wiktionary isn't flooded), remembered.
const recordings = new Map(); // id -> Promise<{ url, modern } | null>
let recordingRunning = 0;
const recordingWaiters = [];
function recordingFor(id) {
  if (!recordings.has(id)) {
    const job = async () => {
      if (recordingRunning >= 2) await new Promise((r) => recordingWaiters.push(r));
      recordingRunning++;
      try { const r = await api('GET', `/api/strongs/${id}/audio`); return r?.url ? r : null; }
      catch { recordings.delete(id); return null; } // (not known now: asked again another time)
      finally { recordingRunning--; recordingWaiters.shift()?.(); }
    };
    recordings.set(id, job());
  }
  return recordings.get(id);
}
function strongsSection(words, label) {
  return h('section', { class: 'bd src-strongs bd-english', lang: 'en' },
    h('div', { class: 'bd-head' }, document.createTextNode(label), h('span', { class: 'bd-src' }, document.createTextNode(" · Strong's (1890, 1894) · Open Scriptures, CC BY-SA"))),
    ...words.map((x) => {
      const greek = x.id[0] === 'G';
      return h('div', { class: 'bd-entry' },
        h('div', { class: 'bd-term-row' }, h('span', { class: 'strongs-lemma', lang: greek ? 'grc' : 'he', dir: greek ? 'ltr' : 'rtl' }, document.createTextNode(x.lemma)),
          h('span', { class: 'bd-en' }, document.createTextNode(` ${x.translit} · ${x.id}`))),
        sayItRow(x),
        x.def ? h('p', { class: 'bd-text' }, document.createTextNode(x.def)) : null,
        x.kjv ? h('p', { class: 'bd-text strongs-kjv' }, h('span', { class: 'handle-sub' }, 'KJV: '), document.createTextNode(x.kjv)) : null);
    }));
}
function strongsSheet(id) {
  const w = strongsWords.get(id);
  if (!w) return;
  const greek = id[0] === 'G';
  openSheet(() => [
    h('h2', { class: 'strongs-word', lang: greek ? 'grc' : 'he', dir: greek ? 'ltr' : 'rtl' }, document.createTextNode(w.lemma)),
    h('p', { class: 'handle-sub' }, document.createTextNode(`${w.translit} · ${greek ? (LANG === 'zh' ? '希腊文' : 'Greek') : (LANG === 'zh' ? '希伯来文' : 'Hebrew')} · Strong's ${id}`)),
    sayItRow({ ...w, id }, 'strongs-say big'),
    w.def ? h('p', { class: 'strongs-def', lang: 'en' }, document.createTextNode(w.def)) : null,
    w.kjv ? h('p', { class: 'strongs-kjv', lang: 'en' }, h('span', { class: 'handle-sub' }, 'KJV: '), document.createTextNode(w.kjv)) : null,
    h('p', { class: 'bd-src' }, document.createTextNode("Strong's Greek and Hebrew dictionaries (1890, 1894) · Open Scriptures, CC BY-SA")),
  ].filter(Boolean), { label: `Strong's ${id}` });
}

/* ----- Selecting commentary text ----- */
// Split a commentary passage into selectable words the first time it's touched (Chinese: one character each).
const CJK = '\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef';
const COMMENTARY_TOKENS = new RegExp(`\\s+|[${CJK}]|[^\\s${CJK}]+`, 'g');
function wrapCommentaryWords(textEl) {
  if (textEl.dataset.wrapped) return;
  textEl.dataset.wrapped = '1';
  const sec = textEl.closest('.c-entry');
  const v = +sec.dataset.v || [...cm.listEl.children].indexOf(sec) + 1; // (a book's page: its place in the book)
  let w = -1;
  // (Word by word inside its own text, keeping a book's formatting: its paragraphs, italics, pictures…)
  const walker = document.createTreeWalker(textEl, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walker.nextNode()) texts.push(walker.currentNode);
  for (const t of texts) {
    const frag = document.createDocumentFragment();
    for (const [tok] of t.nodeValue.matchAll(COMMENTARY_TOKENS)) {
      if (/^\s/.test(tok)) frag.append(w < 0 ? document.createTextNode(tok) : h('span', { class: 'g', dataset: { v, w } }, document.createTextNode(tok)));
      else frag.append(h('span', { class: 'w', dataset: { v, w: ++w } }, document.createTextNode(tok)));
    }
    t.replaceWith(frag);
  }
  fitHighlightRows(textEl);
  reader.words = []; reader.gaps = [];
  for (const el of cm.listEl.querySelectorAll('.commentary-text[data-wrapped] .w, .commentary-text[data-wrapped] .g')) {
    (el.classList.contains('w') ? reader.words : reader.gaps).push({ v: +el.dataset.v, w: +el.dataset.w, el });
  }
}

// Where a highlight or note made on commentary text goes in the Bible: the words selected when the page was
// opened (if this passage is about them), otherwise the verses the passage comments on.
async function commentaryTarget() {
  let { book, chapter } = state.pos;
  const startEl = reader.words.find((x) => !cmp(x, state.selection.start))?.el;
  const sec = startEl?.closest('.c-entry');
  let from = +(sec?.dataset.from || 0), to = Math.max(from, +(sec?.dataset.to || 0));
  let verses = cm.verses;
  // A commentary read as its book: the comment the selected words are in, from its index — its book, chapter and verses.
  if (sec?.classList.contains('c-book') && cm.meta && commentaryMaps[cm.meta.id]) {
    const hit = commentAt(await commentaryMaps[cm.meta.id], +sec.dataset.i, leavesIn(sec).findIndex((l) => l.contains(startEl)));
    if (hit) {
      [, , book, chapter, from] = hit;
      if (book !== state.pos.book || chapter !== state.pos.chapter) verses = await loadChapter(book, chapter).catch(() => []);
      to = from ? Math.max(from, hit[5] ?? (verses.length || from)) : 0;
      if (verses.length) to = Math.min(to, verses.length);
    }
  }
  const words = (v) => verseWords(verses?.[v - 1]?.[0] || '');
  const o = cm.origin?.book === book && cm.origin.chapter === chapter ? cm.origin : null;
  let start, end;
  if (o && (!from || (o.start.v <= to && o.end.v >= from))) ({ start, end } = o);
  else if (from) { start = { v: from, w: 0 }; end = { v: to, w: Math.max(0, words(to).length - 1) }; }
  else { start = { v: 1, w: 0 }; end = { v: 1, w: Math.max(0, words(1).length - 1) }; }
  const quote = [];
  for (let v = start.v; v <= end.v; v++) words(v).forEach((t, w) => { if (inRange({ v, w }, start, end)) quote.push(t); });
  // English book names in the stored reference, so the quote link works whichever language the app is in.
  const passage = from ? `${enBookName(book)} ${chapter}:${from}${to > from ? `–${to}` : ''}` : `${enBookName(book)} ${chapter}`;
  const existing = Object.values(state.mine.notes).find((n) => n.book === book && n.chapter === chapter && (n.version || 'web') === state.version
    && n.start.verse === start.v && n.start.word === start.w && n.end.verse === end.v && n.end.word === end.w);
  const note = existing ? { ...existing } : { id: newId(), book, chapter, version: state.version, start: { verse: start.v, word: start.w }, end: { verse: end.v, word: end.w },
    color: 'yellow', quote: (quote.join(isChineseVersion() ? '' : ' ') || `${bookName(book)} ${chapter}:${start.v}`).slice(0, 4000), body: '' };
  let cited = selectedQuote();
  if (cited.length > 1500) cited = cited.slice(0, 1500) + '…';
  const reference = `“${cited}” — ${cm.meta?.name || 'Commentary'}${from ? ` on ${passage}` : `, introduction to ${passage}`}`;
  return { note, isNew: !existing, body: note.body ? `${note.body}\n\n${reference}` : reference };
}

function showCommentaryToolbar() {
  const toBible = async (color) => {
    const { note, body } = await commentaryTarget();
    saveNote({ ...note, color, body: body.slice(0, 10000) });
    clearSelection();
    toast(`Added to your note on ${ref(note)}`);
  };
  const bar = selectionBubble({
    swatch: toBible, swatchLabel: (c) => `Highlight ${tr(c)} in the Bible text, with this quote`,
    note: async () => { const { note, isNew, body } = await commentaryTarget(); noteEditor({ ...note, body: body.slice(0, 10000) }, { isNew }); },
    noteLabel: 'Note on the Bible text, linking to this quote', noteIcon: ICONS.noteLink,
    copy: () => selectedQuote(), done: () => clearSelection(),
  });
  reader.toolbar = bar;
  document.body.append(bar);
  positionToolbar();
}

// Switch Bible version, staying at the same chapter (and the verse at the top of the screen).
function setVersion(id, { quiet = false } = {}) {
  if (id === state.version) return;
  state.version = id; store.set('version', id);
  if (quiet) return;
  const verse = state.tab === 'read' ? topVisibleVerse() : null;
  clearSelection();
  goTo(state.pos, verse > 1 ? verse : null);
  toast(versionInfo(id).name);
}
// Choose one version, or two to read side by side: 1 is shown first (highlights and notes go there), 2 under each verse.
async function openVersionPicker() {
  const versions = await loadVersions();
  let picks = [state.version, state.parallel].filter((id, i, a) => id && a.indexOf(id) === i && versions.some((v) => v.id === id));
  if (!picks.length) picks = ['web'];
  const rows = new Map();
  const done = h('button', { class: 'filled-btn', type: 'button', onclick: () => {
    closeSheet();
    const [main, second = null] = picks;
    const changed = main !== state.version || second !== state.parallel;
    state.parallel = second; store.set('parallel', second);
    if (main !== state.version) setVersion(main);
    else if (changed) { const verse = topVisibleVerse(); clearSelection(); goTo(state.pos, verse > 1 ? verse : null); }
  } }, 'Done');
  const hint = h('p', { class: 'version-note' });
  const show = () => {
    for (const [id, el] of rows) {
      const n = picks.indexOf(id) + 1;
      el.setAttribute('aria-checked', String(n > 0));
      el.querySelector('.pick-n').textContent = n || '';
    }
    done.disabled = !picks.length;
    hint.textContent = picks.length === 2
      ? `${versionInfo(picks[0]).short} with ${versionInfo(picks[1]).short} under each verse. Highlights and notes go on ${versionInfo(picks[0]).short}.`
      : 'Tap a second version to read two side by side.';
  };
  const toggle = (id) => {
    if (picks.includes(id)) picks = picks.filter((x) => x !== id);
    else if (picks.length < 2) picks.push(id);
    else picks = [picks[0], id];
    show();
  };
  const item = (v) => {
    const btn = h('button', { class: 'version-item', type: 'button', role: 'checkbox', 'aria-checked': 'false', lang: v.lang, onclick: () => toggle(v.id) },
      h('span', { class: 'version-short' }, v.short), h('span', { class: 'version-name' }, v.name, versionYear(v) ? h('span', { class: 'version-year' }, /^zh/.test(v.lang) ? `（${versionYear(v)}）` : ` (${versionYear(v)})`) : null), h('span', { class: 'pick-n', 'aria-hidden': 'true' }));
    rows.set(v.id, btn);
    const row = h('div', { class: 'version-row' }, btn, v.mine ? deleteNoteBtn(() => deleteMyVersion(v, closeSheet), `Delete ${v.short}`) : null);
    // One of the person's own Bibles that didn't finish saving: say so, and offer to complete it.
    if (!v.mine || !v.missing?.length) return row;
    return h('div', { class: 'version-incomplete' }, row,
      h('p', { class: 'handle-sub' }, `${v.short} is missing ${v.missing.length} of 66 books.`,
        h('button', { class: 'text-btn', type: 'button', onclick: () => { closeSheet(); addBibleFromEpub(v); } }, 'Repair')));
  };
  const group = (title, list) => list.length ? [h('div', { class: 'section-label' }, title),
    h('div', { class: 'version-list', role: 'group', 'aria-label': title }, ...list.map(item))] : [];
  const builtIn = versions.filter((v) => !v.mine);
  const closeSheet = openSheet(() => [
    h('h2', {}, 'Bible versions'),
    hint,
    ...group('English', builtIn.filter((v) => !/^zh/.test(v.lang))),
    ...group('中文', builtIn.filter((v) => /^zh/.test(v.lang))),
    ...group('Your Bibles', versions.filter((v) => v.mine)),
    h('button', { class: 'text-btn add-version', type: 'button', onclick: () => { closeSheet(); addBibleFromEpub(); } }, svg(ICONS.addBook), 'Add a Bible from an EPUB you own'),
    h('p', { class: 'version-note' }, 'Highlights and notes stay with the version they were made in. A Bible you add is kept privately in your account; friends can\'t read it.'),
    h('div', { class: 'sheet-actions sticky-actions' }, h('span', { class: 'spacer' }), done),
  ], { label: 'Bible version' });
  show();
}

async function deleteMyVersion(v, closePicker) {
  if (!await confirmSheet({ title: `Delete ${v.short}?`, message: `${v.name}, and the highlights and notes you made in it, will be removed from your account.` })) return;
  try {
    await api('DELETE', `/api/my-versions/${v.id}`);
    for (const [id, n] of Object.entries(state.mine.notes)) if (n.version === v.id) delete state.mine.notes[id];
    saveMine();
    closePicker();
    await loadVersions();
    if (state.parallel === v.id) { state.parallel = null; store.set('parallel', null); }
    if (state.version === v.id) setVersion('web'); else toast(`${v.short} deleted`);
  } catch (e) { toast(e.message); }
}

// Add a Bible version from an EPUB the person owns: read it on the phone, show what was found, then keep it privately.
// `repair`: one of the person's own versions that didn't finish saving; the EPUB is read again and saved into it
// (the same version, so its highlights and notes stay).
async function addBibleFromEpub(repair = null) {
  const input = h('input', { type: 'file', accept: '.epub,.mobi,.azw3,application/epub+zip,application/x-mobipocket-ebook', hidden: true, onchange: () => {
    const f = input.files[0];
    if (!f) return;
    close();
    const bytes = f.arrayBuffer(); // read once: used to check the Bible and to put the file on the shelf
    checkBibleEpub(bytes, f.name, { name: f.name, type: f.type, size: f.size, data: bytes }, repair);
  } });
  const close = openSheet(() => [
    h('h2', {}, repair ? `Repair ${repair.short}` : 'Add a Bible'),
    h('p', { class: 'confirm-text' }, repair
      ? `Choose the EPUB ${repair.short} came from. Its books are saved again into ${repair.short}; your highlights and notes in it stay.`
      : 'Choose the EPUB of a Bible you own. The app reads its books, chapters and verses and shows you what it found before adding it.'),
    h('div', { class: 'add-bible-choices' },
      h('button', { class: 'filled-btn', type: 'button', onclick: () => input.click() }, svg(ICONS.addBook), 'From your phone or cloud'),
      h('button', { class: 'tonal-btn', type: 'button', onclick: () => { close(); chooseBibleFromBooks(repair); } }, svg(ICONS.books), 'From your shelf')),
    input,
  ], { label: 'Add a Bible' });
}
// Pick one of the EPUBs already on the shelf.
async function chooseBibleFromBooks(repair = null) {
  const grid = h('div', { class: 'lib-grid pick-grid' }, h('p', { class: 'empty-inline' }, 'Loading your shelf…'));
  const close = openSheet(() => [h('h2', {}, 'Choose from your shelf'), grid], { label: 'Choose from shelf' });
  let books;
  try { books = (await loadLibrary()).filter(isEbook); } catch { books = (lib.books || []).filter(isEbook); }
  if (!books.length) {
    grid.replaceChildren(h('p', { class: 'empty-inline' }, 'There are no EPUB books on your shelf yet. Add the Bible from your phone or cloud instead; it will also be put on your shelf.'));
    return;
  }
  grid.replaceChildren(...books.map((b) => h('button', { class: 'lib-open', type: 'button', 'aria-label': `Use ${b.title}`, onclick: () => {
    close();
    checkBibleEpub(authFetch(`/api/library/${b.id}/file`).then((r) => r.arrayBuffer()), b.title, null, repair);
  } }, coverImg(b), h('span', { class: 'lib-title' }, b.title), b.author ? h('span', { class: 'lib-meta' }, b.author) : null)));
}

const KNOWN_VERSIONS = [[/english standard|\bESV\b/i, 'ESV', 'English Standard Version'], [/new international|\bNIV\b/i, 'NIV', 'New International Version'],
  [/new american standard|\bNASB\b/i, 'NASB', 'New American Standard Bible'], [/new king james|\bNKJV\b/i, 'NKJV', 'New King James Version'],
  [/christian standard|\bCSB\b/i, 'CSB', 'Christian Standard Bible'], [/new living|\bNLT\b/i, 'NLT', 'New Living Translation'],
  [/new revised standard|\bNRSV\b/i, 'NRSV', 'New Revised Standard Version'], [/revised standard|\bRSV\b/i, 'RSV', 'Revised Standard Version'],
  [/king james|\bKJV\b/i, 'KJV', 'King James Version'], [/amplified/i, 'AMP', 'Amplified Bible'], [/the message/i, 'MSG', 'The Message']];
const KNOWN_CHINESE = [[/和合|\bCUV\b/i, '和合本', '和合本'], [/新译本|\bCNV\b/i, '新译本', '新译本'], [/当代|\bCCB\b/i, '当代译本', '当代译本'], [/思高/, '思高本', '思高本']];
// file: set when the EPUB came from the phone (not from the shelf); it's then also put on the shelf, unless it's already there.
// (Or a function that puts it there, e.g. for a book sent in chat.)
// onAdded: what to do once the Bible is added (e.g. open the shelf book in the Bible reader).
async function checkBibleEpub(bufPromise, fileName, file = null, repair = null, onAdded = null) {
  const status = h('p', { class: 'confirm-text' }, 'Reading your Bible…');
  const body = h('div', {}, status);
  const close = openSheet(() => [h('h2', {}, 'Add a Bible'), body], { label: 'Check Bible' });
  let parsed;
  // The ebook's book names are matched against the English names, whatever language the app is in.
  let source = null; // the ebook's fingerprint, so opening it on the shelf later opens the Bible reader
  try {
    const buf = await bufPromise;
    source = await fingerprint(buf);
    parsed = await parseBibleEpub(buf, (await loadBooks()).map((b) => ({ ...b, name: b.enName || b.name })));
  } catch (e) {
    status.textContent = tr(`This file couldn't be read as an EPUB (${e.message}).`); return;
  }
  status.textContent = tr('Checking chapters and verses…');
  const title = (parsed.title || fileName || 'My Bible').replace(/\.(epub|mobi|azw3?)$/i, '');
  // An ebook may hold two translations side by side (e.g. ESV with 和合本): each can be added as its own version.
  const parts = [{ lang: parsed.lang, data: parsed.data, verses: parsed.report.verses }];
  if (parsed.alt) parts.push({ lang: parsed.alt.lang, data: parsed.alt.data, verses: parsed.alt.report.verses });
  const webBooks = {};
  for (const b of state.books) webBooks[b.id] = await loadBook(b.id).catch(() => null);
  for (const part of parts) {
    let chapters = 0, matched = 0;
    part.missing = [];
    for (const b of state.books) {
      const mine = part.data[b.id];
      if (!mine?.some((c) => c?.some((x) => x?.[0]))) { part.missing.push(b.name); continue; }
      mine.forEach((vs, i) => {
        if (!vs?.some((x) => x?.[0])) return;
        chapters++;
        const want = webBooks[b.id]?.[i]?.length || 0;
        if (want && Math.abs(vs.length - want) <= 2) matched++;
      });
    }
    Object.assign(part, { chapters, pct: chapters ? Math.round((matched / chapters) * 100) : 0 });
    const zh = /^zh/.test(part.lang);
    const known = (zh ? KNOWN_CHINESE : KNOWN_VERSIONS).find(([re]) => re.test(title));
    part.short = known?.[1] || (zh ? '中文圣经' : title.replace(/[^A-Za-z ]/g, '').split(/\s+/).filter((w) => w.length > 2).map((w) => w[0]).join('').toUpperCase().slice(0, 6) || 'MINE');
    part.name = known?.[2] || title.slice(0, 80);
  }
  const sample = (part, book, c, v) => { const t = part.data[book]?.[c - 1]?.[v - 1]?.[0]; return t ? h('p', { class: 'bible-sample', lang: part.lang }, h('b', {}, `${bookName(book)} ${c}:${v} `), t) : null; };
  const both = parts.length > 1;
  const sections = parts.map((part) => {
    const good = part.verses > 0;
    part.nameIn = h('input', { value: part.name, maxlength: 80 });
    part.shortIn = h('input', { value: part.short, maxlength: 12 });
    part.yearIn = h('input', { value: VERSION_YEARS[part.short] || '', inputmode: 'numeric', maxlength: 4, placeholder: '2001' });
    // Repairing: only the translation in the version's language is saved.
    part.pick = h('input', { type: 'checkbox', checked: good && (!repair || /^zh/.test(part.lang) === /^zh/.test(repair.lang)) });
    return h('section', { class: 'bible-part' + (both ? ' boxed' : '') }, ...[
      both ? h('label', { class: 'bible-pick' }, part.pick, h('span', {}, /^zh/.test(part.lang) ? 'Add the Chinese translation' : 'Add the English translation')) : null,
      h('p', { class: 'bible-found' }, good
        ? `Found ${66 - part.missing.length} of 66 books, ${part.chapters.toLocaleString()} chapters and ${part.verses.toLocaleString()} verses. ${part.pct}% of chapters match the usual verse numbering.`
        : 'No Bible verses were found in this EPUB.'),
      part.missing.length > 0 && part.missing.length < 66 ? h('p', { class: 'handle-sub' }, `Missing: ${part.missing.slice(0, 12).join(', ')}${part.missing.length > 12 ? '…' : ''}`) : null,
      good && part.pct < 90 ? h('p', { class: 'error' }, "This ebook's layout wasn't fully understood, so some verses may be in the wrong place. Check the samples below.") : null,
      ...(good ? [sample(part, 'genesis', 1, 1), sample(part, 'psalms', 23, 1), sample(part, 'john', 3, 16)].filter(Boolean) : []),
      // Name and year side by side.
      good && !repair ? h('div', { class: 'field-row' },
        h('label', { class: 'field' }, h('span', {}, 'Name'), part.nameIn),
        h('label', { class: 'field field-year' }, h('span', {}, 'Year published'), part.yearIn)) : null,
      good && !repair ? h('label', { class: 'field' }, h('span', {}, 'Short name'), part.shortIn) : null,
    ].filter((x) => x != null && x !== false));
  });
  const anyGood = parts.some((x) => x.verses > 0);
  body.replaceChildren(...[
    both ? h('p', { class: 'confirm-text' }, 'This Bible has two translations side by side. Each can be added as its own version.') : null,
    ...sections,
    h('div', { class: 'sheet-actions' },
      h('span', { class: 'spacer' }),
      h('button', { class: 'text-btn', type: 'button', onclick: close }, 'Cancel'),
      anyGood ? h('button', { class: 'filled-btn', type: 'button', onclick: async (e) => {
        const btn = e.currentTarget;
        const chosen = parts.filter((x) => x.verses > 0 && (!both || x.pick.checked)).slice(0, repair ? 1 : 2);
        if (!chosen.length) { toast('Choose at least one translation to add.'); return; }
        btn.disabled = true;
        const added = [];
        // Saving takes a while: keep the screen on, and ask for the app to stay open.
        const wake = await navigator.wakeLock?.request('screen').catch(() => null);
        // As with files sent in chat: this can be closed, and saving carries on (shown on the shelf, with ✕ to stop it).
        const keepOpen = h('p', { class: 'handle-sub' }, 'You can close this: saving carries on, and shows on your shelf.');
        const j = trackUpload('shelf', `${chosen.map((x) => x.shortIn.value || x.short).join(' + ')} · ${tr(repair ? 'Repair' : 'Bible')}`);
        const stopped = () => { if (j.cancelled) throw Object.assign(new Error(tr('Stopped')), { cancelled: true }); };
        // Progress over everything being saved: each version's books, then the ebook going on the shelf.
        // (The same row as on the shelf and in chat: name, progress, ✕.)
        const track = h('div', { class: 'chat-uploads sheet-uploads' });
        track.append(j.view());
        const totalBooks = chosen.reduce((n, part) => n + Object.keys(part.data).filter((id) => !repair?.missing || repair.missing.includes(id)).length, 0) || 1;
        const shelfShare = file ? 0.2 : 0; let savedBooks = 0;
        const setBar = (p) => j.setProgress(p);
        btn.closest('.sheet-actions')?.before(track, keepOpen);
        try {
          for (const part of chosen) {
            const version = repair || (await api('POST', '/api/my-versions', { short: part.shortIn.value, name: part.nameIn.value, lang: part.lang, source, year: parseInt(part.yearIn.value, 10) || null })).version;
            if (repair && !repair.source && source) api('PUT', `/api/my-versions/${repair.id}`, { source }).catch(() => {});
            if (!repair) added.push(version);
            // Save the books six at a time. A repair saves only the books the version is missing, never over the others.
            const ids = Object.keys(part.data).filter((id) => !repair?.missing || repair.missing.includes(id));
            if (repair && !ids.length) throw new Error(`This EPUB doesn't have the books ${repair.short} is missing.`);
            let next = 0, done = 0;
            await Promise.all(Array.from({ length: 6 }, async () => {
              while (next < ids.length) {
                stopped();
                const id = ids[next++];
                // (Sent again if it's cut off — the app paused, the connection dropped — once the app is back and online.)
                for (let tries = 0; ; tries++) {
                  try { await authFetch(`/api/my-versions/${version.id}/${id}`, { method: 'PUT', body: JSON.stringify(part.data[id].map((c) => c || [])) }); break; }
                  catch (err) { if (tries >= 6 || (err.status && err.status < 500)) throw err; stopped(); await backAndOnline(); await new Promise((r) => setTimeout(r, 1000 * (tries + 1))); }
                }
                btn.textContent = tr(`Saving ${version.short} ${++done} / ${ids.length}…`);
                setBar((++savedBooks / totalBooks) * (1 - shelfShare));
              }
            }));
          }
          // Also keep the ebook on the shelf (unless it's already there) — before the sheet closes, while the screen is
          // kept on, so leaving the app right after can't cut the upload short.
          stopped();
          if (file) {
            btn.textContent = tr('Putting it on your shelf…');
            await (typeof file === 'function' ? file() : addBooks([{ ...file, data: await file.data }], { onProgress: (p) => setBar(1 - shelfShare + p * shelfShare) }));
          }
          setBar(1);
          close();
          await loadVersions();
          if (repair) { chapterCacheClear(repair.id); toast(`${repair.short} repaired`); if (state.tab === 'read') renderReader(); }
          if (!repair) {
            const open = () => { state.version = added[0].id; store.set('version', state.version); state.parallel = added[1]?.id || null; store.set('parallel', state.parallel); goTo(state.pos); };
            notifyTop({ title: added.map((v) => v.short).join(' + '), body: LANG === 'zh' ? '已添加到我的圣经' : 'Added to your Bibles', icon: ICONS.versions, onTap: open });
          }
          // The Bibles being read stay as they were: the new ones are in the list of versions (or a tap on the note
          // above opens them).
          if (!repair) onAdded?.(added); // (asked for by Open as Bible: the new Bibles open)
        } catch (err) {
          // Don't leave half-saved versions behind (a repair keeps its version: try again).
          for (const v of added) await api('DELETE', `/api/my-versions/${v.id}`).catch(() => {});
          btn.disabled = false; btn.textContent = tr(repair ? 'Repair' : 'Add'); track.remove();
          toast(err.cancelled ? tr('Stopped adding the Bible') : err.message);
        } finally { wake?.release().catch(() => {}); keepOpen.remove(); j.remove(); }
      } }, repair ? 'Repair' : both ? 'Add' : 'Add version') : null),
  ].filter((x) => x != null && x !== false));
}

async function openPicker({ chapters = false } = {}) {
  const books = await loadBooks();
  openSheet((close) => {
    const wrap = h('div');
    const showBooks = () => {
      wrap.replaceChildren(h('h2', {}, 'Choose a book'),
        h('div', { class: 'section-label' }, testament(0)),
        h('div', { class: 'books' }, books.slice(0, 39).map(btn)),
        h('div', { class: 'section-label' }, testament(1)),
        h('div', { class: 'books' }, books.slice(39).map(btn)));
      wrap.querySelector('.current')?.scrollIntoView({ block: 'center' });
    };
    const btn = (b) => h('button', { class: b.id === state.pos.book ? 'current' : '', onclick: () => showChapters(b) }, textBookName(b.id));
    // (The testaments too, in the translation's language: 旧约 / Old Testament.)
    const testament = (n) => document.createTextNode(isChineseVersion() ? ['旧约', '新约'][n] : ['Old Testament', 'New Testament'][n]);
    const showChapters = (b) => {
      wrap.replaceChildren(
        h('div', { class: 'title-row' }, h('h2', {}, textBookName(b.id)), h('button', { class: 'text-btn', onclick: showBooks }, 'Books')),
        h('div', { class: 'chapters' }, Array.from({ length: b.chapters }, (_, i) => h('button', {
          class: b.id === state.pos.book && i + 1 === state.pos.chapter ? 'current' : '',
          onclick: () => { close(); goTo({ book: b.id, chapter: i + 1 }); },
        }, i + 1))));
    };
    const current = books.find((b) => b.id === state.pos.book);
    if (chapters && current) showChapters(current); else showBooks();
    return wrap;
  }, { label: 'Choose book and chapter' });
}

// (until: the last verse that lights up with it, for a passage.)
function goTo(pos, verse, select, until = null) {
  if (!pos) return;
  clearSelection();
  state.pos = { book: pos.book, chapter: pos.chapter };
  store.set('pos', state.pos);
  // (Done by the reader once that chapter is drawn — from another tab, it's drawn a moment later.)
  reader.arrive = { book: pos.book, chapter: pos.chapter, verse, select, until };
  state.tab = 'read';
  render();
}
// Where goTo went, once its chapter is drawn: the verse in the middle of the screen, its verses lit up for a moment;
// or the chapter's top. And any words to select again ({start, end}: the selection a commentary was opened from).
function arriveAt({ verse, select, until }) {
  if (verse && reader.verseEls[verse]) {
    reader.verseEls[verse].scrollIntoView({ block: 'center' });
    const last = Math.min(reader.verseEls.length - 1, Math.max(verse, (Array.isArray(select) ? select[1] : select?.end?.v) || until || verse));
    for (let v = verse; v <= last; v++) flashEl(reader.verseEls[v]);
  } else if (reader.scroller) reader.scroller.scrollTop = 0;
  if (select?.start) {
    if (reader.words.some((x) => !cmp(x, select.start)) && reader.words.some((x) => !cmp(x, select.end))) requestAnimationFrame(() => setSelection(select.start, select.end));
    return;
  }
  if (Array.isArray(select) && reader.words.length) { // (verses [from, to] selected)
    const lastV = reader.verseEls.length - 1;
    const from = Math.min(select[0], lastV), to = Math.min(select[1], lastV);
    const lastWord = reader.words.filter((x) => x.v === to).pop();
    if (lastWord) requestAnimationFrame(() => setSelection({ v: from, w: 0 }, { v: to, w: lastWord.w }));
  }
}

/* ---------------- Notes (from the Bible's ⋯) ---------------- */
// The Bible's highlights and notes, as a page like a book's notes: mine (or friends' shared with me), newest first.
// A tap opens one in the reader; its ⋯ edits, shares or deletes it.
async function bibleNotesPage() {
  const list = h('div', { class: 'b-notes-cards' });
  const banner = h('div');
  const sub = h('span');
  const seg = h('div', { class: 'segmented notes-seg', role: 'group', 'aria-label': 'Whose notes' });
  let close = () => {};
  const draw = (failed) => {
    const mine = state.notesTab !== 'friends';
    seg.replaceChildren(
      h('button', { 'aria-pressed': String(mine), onclick: () => { state.notesTab = 'mine'; saveScreen(); show(); } }, 'Mine'),
      h('button', { 'aria-pressed': String(!mine), onclick: () => { state.notesTab = 'friends'; saveScreen(); show(); } }, "Friends'"));
    banner.replaceChildren(failed ? h('p', { class: 'error' }, "Couldn't refresh. Showing saved notes.") : '');
    const notes = (mine ? Object.values(state.mine.notes) : (state.friendsFeed || []).slice()).sort(newestFirst);
    const whose = tr(mine ? 'My notes' : "Friends' notes");
    sub.textContent = notes.length ? `${whose} · ${notes.length}${LANG === 'zh' ? ' 条' : ''}` : whose;
    list.replaceChildren(...(notes.length ? notes.map((n) => {
      if (!mine) return noteCard(n, { friend: true, onClick: () => { close(); if (n.versionLabel || n.alt?.label) friendNoteChoice(n); else openNoteInReader(n); } });
      const card = noteCard(n, { onClick: () => { close(); openNoteInReader(n); }, menu: noteActions(n, { close, afterDelete: () => draw(false) }) });
      return card;
    }) : [h('p', { class: 'empty-inline' }, mine ? 'No notes yet. In the Bible tab, hold a word to start a highlight.'
      : "Nothing here yet. Friends' notes appear once they turn on “Can see my notes” for you.")]));
  };
  const show = async () => {
    const tab = state.notesTab;
    draw(false);
    let failed;
    if (tab !== 'friends') { await refreshMine(); failed = state.notesError; } else failed = !(await refreshFeed());
    if (list.isConnected && state.notesTab === tab) draw(failed);
  };
  await loadBooks();
  readerPage('Notes', sub, (c) => { close = c; return h('div', { class: 'toc-list b-notes-list' }, seg, banner, list); });
  show();
}

/* ---------------- Friends tab ---------------- */
// Open a note in the reader with the note's own translations, in its order (one, or two side by side), at its verse.
function openNoteInReader(n) {
  const has = (id) => (state.versions || FALLBACK_VERSIONS).some((v) => v.id === id);
  const main = n.version || 'web', second = n.alt?.version && has(n.alt.version) ? n.alt.version : null;
  if (has(main)) { state.version = main; store.set('version', main); }
  state.parallel = second && second !== main ? second : null; store.set('parallel', state.parallel);
  goTo({ book: n.book, chapter: n.chapter }, n.start.verse, null, n.end.verse);
}

// Video and post links in a message (YouTube, Vimeo, Bilibili, X, Instagram, TikTok, 抖音, Facebook, 微博 — any of their web, mobile
// or app link forms) show inside the chat; any other link shows as a card.
const URL_RE = VIDEO_LINK_RE;
function videoEmbeds(text) {
  const seen = new Set(), out = [];
  for (const x of String(text).matchAll(URL_RE)) {
    const v = videoOf(x[0]);
    if (!v || seen.has(v.id) || out.length >= 3) continue;
    seen.add(v.id);
    const frame = (src) => h('iframe', { src, title: 'Video', loading: 'lazy', allowfullscreen: true, referrerpolicy: 'strict-origin-when-cross-origin',
      allow: 'accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen' });
    // Shape by platform: wide players; tall for Shorts, TikTok and 抖音; posts (X, Instagram) as cards.
    const shape = (r, link) => (['tiktok', 'douyin'].includes(r.kind) || r.reel || (r.kind === 'youtube' && /\/shorts\//.test(link)) ? ' tall'
      : r.kind === 'x' ? ' post' : r.kind === 'instagram' ? ' post insta' : r.kind === 'facebook-post' ? ' post fb'
      : r.kind === 'spotify' ? (['track', 'episode'].includes(r.type) ? ' audio' : ' audio big') : r.kind === 'soundcloud' ? (r.set ? ' audio big' : ' audio sc')
      : r.kind === 'mixcloud' ? ' audio mix' : r.kind === 'applemusic' && !r.video ? (r.song ? ' audio apple-song' : ' audio apple') : '');
    const box = h('div', { class: 'video-embed' + shape(v, x[0]) });
    const show = (r, link) => {
      if (r.kind === 'weibo') { box.className = 'weibo-card'; weiboCard(box, r, link); }
      else if (r.kind === 'card') { box.className = 'weibo-card'; linkCard(box, r); }
      else { box.className = 'video-embed' + shape(r, link); box.append(frame(embedUrl(r))); }
    };
    if (v.kind === 'short') {
      // An app's short link: ask the server where it leads, then show that post.
      cachedGet(`/api/video-link?url=${encodeURIComponent(v.url)}`).then(({ url }) => {
        const r = videoOf(url);
        if (r && r.kind !== 'short') show(r, url); else box.remove();
      }).catch(() => box.remove());
    } else show(v, x[0]);
    out.push(box);
  }
  return out;
}
// A 微博 post as a card (Weibo can't be shown in a frame): author, text, picture or video cover; tap opens it in Weibo.
function weiboCard(box, v, link) {
  const href = /^https?:/i.test(link) ? link : `https://${link}`;
  box.replaceChildren(h('a', { class: 'weibo-inner', href, target: '_blank', rel: 'noopener noreferrer' }, h('span', { class: 'weibo-brand' }, '微博'), h('span', { class: 'empty-inline' }, 'Loading…')));
  cachedGet(`/api/weibo/${encodeURIComponent(v.id)}`).then((c) => {
    box.replaceChildren(h('a', { class: 'weibo-inner', href: c.url || href, target: '_blank', rel: 'noopener noreferrer' },
      h('div', { class: 'weibo-head' }, c.avatar ? h('img', { class: 'weibo-avatar', src: c.avatar, alt: '' }) : null, h('b', {}, c.author || '微博'), h('span', { class: 'weibo-brand' }, '微博')),
      c.text ? h('p', { class: 'weibo-text' }, c.text) : null,
      c.picture ? h('div', { class: 'weibo-pic' + (c.video ? ' is-video' : '') }, h('img', { src: c.picture, alt: '' }), c.pictures > 1 ? h('span', { class: 'weibo-count' }, `+${c.pictures - 1}`) : null) : null,
      h('span', { class: 'weibo-open' }, c.video ? '▶ 在微博观看' : '在微博查看')));
  }).catch(() => box.replaceChildren(h('a', { class: 'weibo-inner', href, target: '_blank', rel: 'noopener noreferrer' },
    h('div', { class: 'weibo-head' }, h('b', {}, '微博'), h('span', { class: 'weibo-brand' }, '微博')), h('span', { class: 'weibo-open' }, '在微博查看'))));
}

// Any other page on these platforms (a profile, channel, 动态, 小红书 note, photo post…): a card with its title,
// description and picture, as the page describes itself. Tap opens it.
// Card details, remembered for this session (a chat redraws its messages often).
const cardCache = new Map();
function cachedGet(path) {
  if (!cardCache.has(path)) { const p = api('GET', path); cardCache.set(path, p); p.catch(() => cardCache.delete(path)); }
  return cardCache.get(path);
}
function linkCard(box, v) {
  const domain = siteOf(new URL(v.url).hostname);
  const site = domain === 'wikipedia.org' && /^https:\/\/zh\./.test(v.url) ? '维基百科' : CARD_SITES[domain] || new URL(v.url).hostname;
  const shell = (...kids) => h('a', { class: 'weibo-inner', href: v.url, target: '_blank', rel: 'noopener noreferrer' }, ...kids);
  box.replaceChildren(shell(h('div', { class: 'weibo-head' }, h('b', {}, site)), h('span', { class: 'empty-inline' }, 'Loading…')));
  cachedGet(`/api/link-card?url=${encodeURIComponent(v.url)}`).then((c) => {
    box.replaceChildren(shell(
      h('div', { class: 'weibo-head' }, h('b', { class: 'card-title' }, c.title), h('span', { class: 'weibo-brand card-site' }, site)),
      c.text && c.text !== c.title ? h('p', { class: 'weibo-text' }, c.text) : null,
      c.image ? h('div', { class: 'weibo-pic' }, h('img', { src: c.image, alt: '', onerror: (e) => e.target.parentElement.remove() })) : null,
      h('span', { class: 'weibo-open' }, LANG === 'zh' ? `在${site}查看` : `Open in ${site}`)));
  }).catch(() => box.replaceChildren(shell(h('div', { class: 'weibo-head' }, h('b', {}, site)),
    h('span', { class: 'weibo-open' }, LANG === 'zh' ? `在${site}查看` : `Open in ${site}`))));
}

// X and Instagram posts say how tall they are: fit the card to them, so it has no blank space below.
addEventListener('message', (e) => {
  if (!/^https:\/\/(platform\.twitter\.com|www\.instagram\.com)$/.test(e.origin)) return;
  const frame = [...document.querySelectorAll('.video-embed.post iframe')].find((f) => f.contentWindow === e.source);
  if (!frame) return;
  let d = e.data, height = 0;
  try { if (typeof d === 'string') d = JSON.parse(d); } catch { return; }
  const x = d?.['twttr.embed'];
  if (x?.method === 'twttr.private.resize') height = x.params?.[0]?.height;
  else if (d?.type === 'MEASURE') height = d.details?.height;
  if (height > 50 && height < 3000) frame.parentElement.style.height = `${Math.ceil(height)}px`;
});

const TEXT_LINK_RE = new RegExp(`${VIDEO_LINK_RE.source}|(?:https?:\\/\\/|\\bwww\\.)[^\\s<>"'\\u3000-\\u303f\\u3400-\\u9fff\\uff00-\\uffef]+`, 'gi');
// A forwarded message starts with a line "↪ [conversation#id] Name" (where it was first sent, and who wrote it); a
// message that quotes another, with "> [#id] Name: words" (the id of the one quoted). Older ones have no [...].
// head: those lines as they are (kept when the message is edited).
function splitQuote(body) {
  let b = String(body || ''), head = '', fwd = null, quote = '', qid = null;
  const f = b.match(/^\u21aa (?:\[([\w-]+)#(\d+)\] )?([^\n]{1,120})(?:\n|$)/);
  if (f) { fwd = { conv: f[1] || null, id: f[2] ? Number(f[2]) : null, from: f[3] }; head += f[0]; b = b.slice(f[0].length);
    // (a forward of a forward sent before the first place was kept: only the first line counts)
    for (let g; (g = b.match(/^\u21aa (?:\[[\w-]+#\d+\] )?[^\n]{1,120}(?:\n|$)/));) { head += g[0]; b = b.slice(g[0].length); }
  }
  const m = b.match(/^> (?:\[#(\d+)\] )?([^\n]{1,200})\n/);
  if (m) { quote = m[2]; qid = m[1] ? Number(m[1]) : null; head += m[0]; b = b.slice(m[0].length); }
  return { fwd, quote, qid, head, rest: b };
}
// A conversation, the same for everyone in it: a group by its id; two people by both their ids.
const convKey = (chat) => (chat.kind === 'group' ? `g${chat.id}` : `d${[Number(uid()), Number(chat.id)].sort((a, b) => a - b).join('-')}`);
function linkified(text) {
  const out = []; let last = 0;
  // Links: the video/post links (Wikipedia titles may be in Chinese), then any other web address.
  for (const m of String(text).matchAll(TEXT_LINK_RE)) {
    const link = m[0].replace(/[.,;:!?)\]]+$/, ''); // trailing punctuation isn't part of the link
    const href = /^https?:/i.test(link) ? link : `https://${link}`;
    out.push(text.slice(last, m.index), h('a', { href, target: '_blank', rel: 'noopener noreferrer', class: 'chat-link' }, link));
    last = m.index + link.length;
  }
  out.push(text.slice(last));
  return out.filter((x) => x !== '');
}

// Open a conversation with a friend (prefill: a draft to start from).
function openChat(u, prefill = '') { openChatPage({ kind: 'friend', id: u.id, name: dn(u), user: u }, prefill); }

/* ---------------- Chat ---------------- */
async function refreshChats() {
  try { state.chats = await api('GET', '/api/chats'); store.set('chats', state.chats); state.chatsError = false; }
  catch { state.chatsError = true; state.chats ??= store.get('chats', null); }
}
// A round avatar: the person's first letter on a soft colour (always the same for the same name), or a group icon.
const AVATAR_COLORS = ['var(--hl-pink)', 'var(--hl-blue)', 'var(--hl-yellow)', 'var(--hl-green)', 'var(--hl-purple)'];
// (Their chat bubbles take the same colour.)
function avatarColor(name) {
  let n = 0; for (const ch of String(name || '?')) n = (n * 31 + ch.codePointAt(0)) >>> 0;
  return AVATAR_COLORS[n % AVATAR_COLORS.length];
}
function avatar(u, groupName = null) {
  const name = groupName || dn(u) || '?';
  return h('span', { class: 'avatar' + (groupName ? ' group' : ''), 'aria-hidden': 'true', style: `background:${avatarColor(name)}` },
    groupName ? svg(ICONS.friends) : [...name][0].toUpperCase());
}
// 19:02 today; 昨天 / Yesterday; a weekday this week; else the date.
function chatTime(at) {
  const t = new Date(at), now = new Date(), day = 86400000;
  const locale = LANG === 'zh' ? 'zh-CN' : undefined;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (at >= startOfToday) return t.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });
  if (at >= startOfToday - day) return LANG === 'zh' ? '昨天' : 'Yesterday';
  if (at >= startOfToday - 6 * day) return t.toLocaleDateString(locale, { weekday: 'short' });
  return t.toLocaleDateString(locale, { month: 'numeric', day: 'numeric' });
}
const isBookRef = (v) => v?.kind === 'book' || v?.kind === 'booknote'; // (a passage or note from a shelf book)
const verseRef = (v) => (isBookRef(v) ? (v.where && v.where !== v.title ? `${v.title} · ${v.where}` : v.title)
  : `${bookName(v.book)} ${v.chapter}:${v.start}${v.end > v.start ? `–${v.end}` : ''}`);
// A shelf book's passage (kind 'book') or note ('booknote') to send in chat: its book (which file: so a friend with the
// same book opens it there), where in it, the words. Null if the book's file isn't known yet.
function bookPassage(n, kind) {
  const b = (lib.books || []).find((x) => x.id === n.lib) || (lib.current?.id === n.lib ? lib.current : null);
  if (!b?.sha256) return null;
  const full = ref(n), where = full.startsWith(`${b.title} · `) ? full.slice(b.title.length + 3) : '';
  return { kind, title: b.title, ...(b.author ? { author: b.author } : {}), ...(where ? { where } : {}), chapter: n.chapter,
    start: { verse: n.start.verse, word: n.start.word }, end: { verse: n.end.verse, word: n.end.word }, text: String(n.quote).slice(0, 2000), sha256: b.sha256 };
}
const shareBookNote = (n, kind, text = '') => { const p = bookPassage(n, kind); if (p) shareVerse(p, text); else toast("This book can't be shared yet. Try again in a moment."); };
// A shelf book's passage or note in a conversation: its book, where in it, the words, and — for someone with the same
// book on their shelf — a link to read it there.
function bookPassageCard(v) {
  return h('div', { class: 'verse-card book-card' },
    h('div', { class: 'verse-card-head' + (v.kind === 'booknote' ? ' note-head' : '') }, `${tr(v.kind === 'booknote' ? 'Shared note' : 'Shared passage')} · ${verseRef(v)}`,
      v.author ? h('span', { class: 'verse-card-version' }, v.author) : null),
    h('p', { class: 'verse-card-text', lang: /[\u3400-\u9fff]/.test(v.text) ? 'zh-Hans' : 'en' }, v.text),
    h('button', { class: 'text-btn verse-card-open', type: 'button', onclick: async () => {
      if (!lib.books) { try { lib.books = (await api('GET', '/api/library')).books; } catch { /* offline */ } }
      const mine = (lib.books || []).find((b) => b.sha256 === v.sha256);
      if (!mine) return toast(tr('This book isn’t on your shelf.'));
      openShelfBookAt(mine.id, { chapter: v.chapter, block: mine.format === 'pdf' ? 0 : v.start.verse });
    } }, 'Open in book →'));
}

// A shared verse in a conversation: the reference, the text, and a link to read it.
function verseCard(v) {
  if (isBookRef(v)) return bookPassageCard(v);
  const known = (state.versions || []).some((x) => x.id === v.version);
  // The translations' names: as sent (the sender's own Bible may not be one this person has), else from the list.
  const name = (x) => x.label || ((state.versions || []).find((y) => y.id === x.version)?.short) || (x.version === 'web' ? 'WEB' : '');
  const names = [name(v), v.alt ? name(v.alt) : ''].filter(Boolean).join(' + ');
  const zh = (x) => (/[\u3400-\u9fff]/.test(x.text) ? 'zh-Hans' : 'en');
  return h('div', { class: 'verse-card' },
    h('div', { class: 'verse-card-head' + (v.kind === 'note' ? ' note-head' : '') }, `${tr(v.kind === 'note' ? 'Shared note' : 'Shared verse')} · ${verseRef(v)}`, names ? h('span', { class: 'verse-card-version' }, ` · ${names}`) : null),
    ...(v.parts ? interleave(v.parts, 'verse-card-text', 'verse-card-text verse-card-alt').map((el) => { el.setAttribute('lang', zh({ text: el.textContent })); return el; })
      : [h('p', { class: 'verse-card-text', lang: zh(v) }, v.text), v.alt ? h('p', { class: 'verse-card-text verse-card-alt', lang: zh(v.alt) }, v.alt.text) : null]),
    h('button', { class: 'text-btn verse-card-open', type: 'button', onclick: () => {
      if (known) setVersion(v.version, { quiet: true });
      // Both versions side by side, when this person has the second one too.
      if (known && v.alt && (state.versions || []).some((x) => x.id === v.alt.version)) { state.parallel = v.alt.version; store.set('parallel', state.parallel); }
      goTo({ book: v.book, chapter: v.chapter }, v.start, null, v.end); // (its verses lit up for a moment)
    } }, 'Open in Bible →'));
}

// Send a verse (from the reading bubble): to the chat it was picked for, or to one chosen now.
// A note as a shared verse. A note made while reading two versions side by side can quote both (English and Chinese
// mixed): its words are separated by script, the second version's named after the one read alongside.
function noteVerse(n) {
  const version = n.version || 'web';
  const v = { kind: 'note', book: n.book, chapter: n.chapter, start: n.start.verse, end: n.end.verse, version, label: n.versionLabel || versionInfo(version).short, text: n.quote.slice(0, 2000) };
  if (n.parts && !n.alt) return { ...v, parts: n.parts };
  if (n.alt) return { ...v, ...(n.parts ? { parts: n.parts } : {}), alt: { version: n.alt.version, label: n.alt.label || versionInfo(n.alt.version).short, text: n.alt.quote.slice(0, 2000) } };
  const CJK = /[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef「」『』]/;
  const runs = String(n.quote).match(/[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef「」『』]+|[^\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef「」『』]+/g) || [];
  const zh = runs.filter((r) => CJK.test(r)).join(''), latin = runs.filter((r) => !CJK.test(r) && /[A-Za-z]/.test(r)).map((r) => r.trim()).join(' ');
  if (!zh || !latin) return v;
  const mainZh = isChineseVersion(version);
  const other = state.parallel && isChineseVersion(state.parallel) !== mainZh ? state.parallel : null;
  return { ...v, text: (mainZh ? zh : latin).slice(0, 2000),
    alt: { version: other || version, label: other ? versionInfo(other).short : (mainZh ? 'English' : '中文'), text: (mainZh ? latin : zh).slice(0, 2000) } };
}

// text: words to send with it (a note's text).
// A verse opens the chat with it attached, so a comment can be written before sending; a note (text given) is sent as is.
async function shareVerse(verse, text = '') {
  const message = { ref: verse, ...(text ? { body: text } : {}) };
  const isNote = verse.kind === 'note' || verse.kind === 'booknote';
  const attach = (chat) => { state.chatAttach = verse; openChatPage(chat); };
  const target = state.shareTarget;
  if (target) {
    state.shareTarget = null;
    if (!isNote) return attach(target);
    await sendToChat(target, message);
    return openChatPage(target);
  }
  await refreshChats();
  const chats = state.chats?.chats || [];
  openSheet((close) => [
    h('h2', {}, `Share ${verseRef(verse)}`),
    chats.length ? h('div', { class: 'chat-rows' }, ...chats.map((x) => h('button', { class: 'chat-row', type: 'button', onclick: async () => {
      close();
      if (!isNote) return attach(x);
      if (await sendToChat(x, message)) toast(`Sent to ${x.name}`);
    } }, x.kind === 'group' ? avatar(null, x.name) : avatar(x.user), h('div', { class: 'chat-main' }, h('div', { class: 'chat-name' }, x.name)))))
      : h('p', { class: 'empty-inline' }, 'No chats yet. Add a friend in Chat first.'),
  ], { label: 'Share to chat' });
}
async function sendToChat(chat, body) {
  try { return (await api('POST', chat.kind === 'group' ? `/api/groups/${chat.id}/messages` : `/api/messages/${chat.id}`, body)).message; }
  catch (e) { toast(e instanceof OfflineError ? "You're offline. Try again when connected." : e.message); return null; }
}

// Choosing friends: for a new group (with its name), or to add to a group.
function groupMembersSheet({ group = null, onDone } = {}) {
  const friends = (state.friends?.friends || []).filter((u) => !group?.members.some((m) => m.id === u.id));
  const nameIn = h('input', { maxlength: 40, placeholder: 'e.g. 周三查经小组' });
  const picks = new Set();
  openSheet((close) => [
    h('h2', {}, group ? 'Add members' : 'New group chat'),
    group ? null : h('label', { class: 'field' }, h('span', {}, 'Group name'), nameIn),
    h('div', { class: 'section-label' }, 'Friends'),
    friends.length ? h('div', { class: 'chat-rows' }, ...friends.map((u) => h('label', { class: 'chat-row pick' }, avatar(u),
      h('div', { class: 'chat-main' }, h('div', { class: 'chat-name' }, dn(u)), h('div', { class: 'chat-last' }, `@${u.username}`)),
      h('input', { type: 'checkbox', onchange: (e) => { if (e.target.checked) picks.add(u.id); else picks.delete(u.id); } }))))
      : h('p', { class: 'empty-inline' }, group ? 'All your friends are already in this group.' : 'Add friends first, then start a group with them.'),
    h('div', { class: 'sheet-actions' }, h('span', { class: 'spacer' }),
      h('button', { class: 'text-btn', type: 'button', onclick: close }, 'Cancel'),
      h('button', { class: 'filled-btn', type: 'button', onclick: async () => {
        try {
          const r = group ? await api('POST', `/api/groups/${group.id}/members`, { members: [...picks] })
            : await api('POST', '/api/groups', { name: nameIn.value, members: [...picks] });
          close(); onDone?.(r.group);
          if (!group) openChatPage({ kind: 'group', id: r.group.id, name: r.group.name, members: r.group.members.length });
        } catch (e) { toast(e.message); }
      } }, group ? 'Add' : 'Create')),
  ].filter(Boolean), { label: group ? 'Add members' : 'New group chat' });
}

function openChatPage(chat, prefill = '') {
  state.chat = chat; state.chatDraft = prefill;
  clearSelection();
  state.tab = 'chat';
  render();
}

/* ---------------- files in chat ---------------- */
const MAX_CHAT_FILE = 100 * 1024 * 1024;
const chatFileUrl = (f) => `/api/chat-file/${f.id}`;
const clock = (sec) => { const t = Math.max(0, Math.round(sec || 0)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const fileSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(n >= 10485760 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
// How long a file sent in chat can still be opened or saved (files are kept for 30 days).
// Days while a day or more is left; then hours, minutes, and the last minute in seconds.
function fileExpiry(f) {
  if (!f.expiresAt) return '';
  const ms = f.expiresAt - Date.now();
  if (ms <= 0) return tr('Expired (files are kept for 30 days)');
  const [n, unit, zh] = ms >= 86400000 ? [Math.round(ms / 86400000), 'day', '天'] : ms >= 3600000 ? [Math.floor(ms / 3600000), 'hour', '小时']
    : ms >= 60000 ? [Math.floor(ms / 60000), 'minute', '分钟'] : [Math.max(1, Math.floor(ms / 1000)), 'second', '秒'];
  return LANG === 'zh' ? `还可下载 ${n} ${zh}` : `${n} ${unit}${n === 1 ? '' : 's'} left to download`;
}
// The time left on files shown on screen, kept current (every second, for the last minute's countdown).
const expiryLine = (f, cls) => h('div', { class: cls, dataset: { expires: String(f.expiresAt) } }, fileExpiry(f));
setInterval(() => {
  for (const el of document.querySelectorAll('[data-expires]')) {
    const text = fileExpiry({ expiresAt: Number(el.dataset.expires) });
    if (el.textContent !== text) el.textContent = text;
  }
}, 1000);
const fileLabel = (f) => (f.kind === 'image' ? tr('[Photo]') : f.kind === 'video' ? tr('[Video]') : f.kind === 'audio' ? `${tr('[Voice]')}${f.duration ? ` ${clock(f.duration)}` : ''}` : `${tr('[File]')} ${f.name}`);
// Send a file (or bytes) to the server, with progress (0–1); resolves to the server's answer. abort() stops it.
// Anything over 2 MB goes in 1 MB pieces that survive the app being paused or the connection dropping: a piece that
// stops moving for 15 seconds (or fails) is sent again from what the server has, as soon as the app is back and online.
function xhrUpload(url, body, { onProgress, method = 'POST', bg = null } = {}) {
  const blob = body instanceof Blob ? body : new Blob([body]);
  if (blob.size <= 2 * 1024 * 1024 || method !== 'POST') return xhrSend(url, blob, { onProgress, method });
  // In the background when possible (bg: { key, name, label, then }): it carries on when you leave the page or the app.
  if (bg && navigator.serviceWorker?.controller && state.auth) return swUpload(url, blob, { onProgress, ...bg });
  return pageUpload(url, blob, { onProgress });
}
// Sent by the service worker. If the phone stops it (it then no longer knows the upload), the page sends it instead.
const swJobs = new Map(); // jobId -> { onProgress, resolve, reject, last }
function swUpload(url, blob, { onProgress, key, name, label, then }) {
  const jobId = newId();
  let fallback = null, settled = false;
  const promise = new Promise((resolve, reject) => {
    const job = { onProgress, resolve: (v) => { settled = true; resolve(v); }, reject: (e) => { settled = true; reject(e); }, last: Date.now() };
    swJobs.set(jobId, job);
    navigator.serviceWorker.controller.postMessage({ type: 'upload', jobId, url, blob, token: state.auth.token, key, name, label, then });
    // Every 20 seconds in view without news: is it still being sent? If not, the page sends it.
    const check = setInterval(async () => {
      if (settled) return clearInterval(check);
      if (document.visibilityState !== 'visible' || Date.now() - job.last < 20000) return;
      const known = await swList().catch(() => null);
      if (settled || !known || known.some((j) => j.jobId === jobId)) return;
      clearInterval(check); swJobs.delete(jobId);
      fallback = pageUpload(url, blob, { onProgress });
      fallback.promise.then(async (d) => {
        if (then?.url && d.file?.id) d = { ...d, message: (await api('POST', then.url, { file: { id: d.file.id } }).catch(() => ({}))).message };
        job.resolve(d);
      }, job.reject);
    }, 5000);
  });
  return { promise, abort: () => { navigator.serviceWorker.controller?.postMessage({ type: 'upload-cancel', jobId }); fallback?.abort(); } };
}
function swList() {
  return new Promise((resolve, reject) => {
    const sw = navigator.serviceWorker?.controller;
    if (!sw) return reject(new Error('no service worker'));
    const on = (e) => { if (e.data?.type === 'upload-list') { navigator.serviceWorker.removeEventListener('message', on); resolve(e.data.jobs); } };
    navigator.serviceWorker.addEventListener('message', on);
    sw.postMessage({ type: 'upload-list' });
    setTimeout(() => { navigator.serviceWorker.removeEventListener('message', on); reject(new Error('no answer')); }, 3000);
  });
}
// News from the service worker: progress and results for this page's uploads; and uploads still being sent from
// before the page was opened (or reloaded) get their rows back, and their notice when done.
const swOrphans = new Map(); // jobId -> tracked row
if (navigator.serviceWorker) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    const m = e.data || {};
    if (!/^upload-(progress|done|failed)$/.test(m.type)) return;
    const job = swJobs.get(m.jobId);
    if (job) {
      job.last = Date.now();
      if (m.type === 'upload-progress') job.onProgress?.(m.progress);
      else { swJobs.delete(m.jobId); if (m.type === 'upload-done') job.resolve(m.result); else job.reject(Object.assign(new Error(m.error), { cancelled: m.cancelled })); }
      return;
    }
    adoptOrphan(m);
  });
  const reattach = () => swList().then((list) => list.filter((j) => !j.finished && !swJobs.has(j.jobId)).forEach((j) => adoptOrphan({ type: 'upload-progress', ...j }))).catch(() => {});
  navigator.serviceWorker.ready?.then(() => setTimeout(reattach, 500));
}
function adoptOrphan(m) {
  if (!state.auth) return;
  let j = swOrphans.get(m.jobId);
  if (!j && m.type === 'upload-progress') {
    j = trackUpload(m.key, m.name);
    j.jobId = m.jobId;
    j.abort = () => navigator.serviceWorker.controller?.postMessage({ type: 'upload-cancel', jobId: m.jobId });
    swOrphans.set(m.jobId, j);
  }
  if (!j) return;
  if (m.type === 'upload-progress') j.setProgress(m.progress || 0);
  else {
    swOrphans.delete(m.jobId); j.remove();
    if (m.type === 'upload-done') {
      const msg = m.result?.message, book = m.result?.book;
      if (msg && uploadsView?.key === m.key && uploadsView.el.isConnected) uploadsView.onSent(msg);
      if (book) { notifyTop({ title: book.title, body: LANG === 'zh' ? '已加入书架' : 'Added to your shelf', icon: ICONS.books, onTap: () => { state.tab = 'books'; render(); } }); if (state.tab === 'books') renderLibrary(); }
      else notifyTop({ title: m.name, body: LANG === 'zh' ? `已发送给${m.label || ''}` : `Sent to ${m.label || ''}`, icon: ICONS.send });
    } else if (!m.cancelled) toast(`${m.name}: ${m.error}`);
  }
}
// Sent from the page itself, in pieces (see above).
function pageUpload(url, blob, { onProgress } = {}) {
  let stopped = false, current = null, id = null;
  const promise = (async () => {
    ({ id } = await api('POST', '/api/uploads', { size: blob.size }));
    let received = 0, tries = 0;
    while (received < blob.size) {
      if (stopped) throw Object.assign(new Error('Cancelled'), { cancelled: true });
      if (!navigator.onLine || document.visibilityState === 'hidden') { await backAndOnline(); continue; }
      const piece = blob.slice(received, Math.min(blob.size, received + 1024 * 1024));
      current = xhrSend(`/api/uploads/${id}?offset=${received}`, piece, { method: 'PUT', stallMs: 15000,
        onProgress: (p) => onProgress?.((received + p * piece.size) / blob.size) });
      try {
        ({ received } = await current.promise); tries = 0;
      } catch (e) {
        if (stopped || e.cancelled && stopped) throw Object.assign(new Error('Cancelled'), { cancelled: true });
        if (e.status === 404 || e.status === 413) throw e; // the upload is gone, or too large: no use retrying
        if (e.status === 409 && Number.isInteger(e.data?.received)) { received = e.data.received; continue; }
        // Cut short or stalled: ask how much arrived, wait a moment (longer each time), and go on from there.
        await new Promise((r) => setTimeout(r, Math.min(10000, 1000 * 2 ** Math.min(tries++, 4))));
        try { ({ received } = await api('GET', `/api/uploads/${id}`)); } catch (err) { if (err.status === 404) throw err; }
      }
      onProgress?.(received / blob.size);
    }
    current = null;
    const sep = url.includes('?') ? '&' : '?';
    return api('POST', `${url}${sep}upload=${id}`);
  })();
  promise.catch(() => { if (id && stopped) api('DELETE', `/api/uploads/${id}`).catch(() => {}); });
  return { promise, abort: () => { stopped = true; current?.abort(); } };
}
// Resolves once the app is in view and online again.
function backAndOnline() {
  return new Promise((resolve) => {
    const check = () => { if (navigator.onLine && document.visibilityState !== 'hidden') { removeEventListener('online', check); document.removeEventListener('visibilitychange', check); resolve(); } };
    addEventListener('online', check); document.addEventListener('visibilitychange', check);
    setTimeout(check, 1000);
  });
}
// Pieces being sent that can be sent again: coming back to the app, one that hasn't moved for a few seconds (the
// phone likely cut it off while the app was away) is dropped at once and sent again, rather than after its 15 seconds.
const watchedSends = new Set();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  setTimeout(() => { for (const w of watchedSends) if (Date.now() - w.last > 3000) w.restart(); }, 3000);
});
// One request with a body and upload progress. stallMs: give up (so it can be sent again) when nothing moves for that long.
function xhrSend(url, body, { onProgress, method = 'POST', stallMs = 0 } = {}) {
  const x = new XMLHttpRequest();
  let stall = null;
  const w = { last: Date.now(), restart: () => { x.stalled = true; x.abort(); } };
  if (stallMs) watchedSends.add(w);
  const promise = new Promise((resolve, reject) => {
    const watch = () => { w.last = Date.now(); if (!stallMs) return; clearTimeout(stall); stall = setTimeout(w.restart, stallMs); };
    x.open(method, url);
    for (const [k, v] of Object.entries(authHeaders())) x.setRequestHeader(k, v);
    x.setRequestHeader('Content-Type', 'application/octet-stream');
    x.upload.onprogress = (e) => { watch(); if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    x.onload = () => {
      clearTimeout(stall);
      let d = {}; try { d = JSON.parse(x.responseText); } catch { /* not JSON */ }
      if (x.status >= 200 && x.status < 300) return resolve(d);
      if (x.status === 401 && state.auth) signOut(true);
      reject(Object.assign(new Error(d.error || `Upload failed (${x.status})`), { status: x.status, data: d }));
    };
    x.onerror = () => { clearTimeout(stall); reject(new OfflineError("You're offline. Try again when connected.")); };
    x.onabort = () => { clearTimeout(stall); reject(Object.assign(new Error(x.stalled ? 'Stalled' : 'Cancelled'), { cancelled: !x.stalled, stalled: !!x.stalled })); };
    x.send(body);
    watch();
  });
  promise.finally(() => watchedSends.delete(w)).catch(() => {});
  return { promise, abort: () => x.abort() };
}
// A file sent to chat; resolves to { id, name, type, kind, size, duration… }.
// sendTo: the chat (when sent in the background, the message with the file is sent from there too). Resolves to
// { file, message? }.
// A file you've sent before (or have on your shelf) isn't uploaded again: the server uses the copy it has.
function uploadChatFile(blob, { name, duration, onProgress, extra = {}, sendTo = null } = {}) {
  const q = new URLSearchParams({ name: name || blob.name || 'file', type: blob.type || '', ...(duration ? { duration: String(duration) } : {}), ...extra });
  const bg = sendTo ? { key: chatKeyOf(sendTo), name: name || blob.name || 'file', label: sendTo.name,
    then: { url: sendTo.kind === 'group' ? `/api/groups/${sendTo.id}/messages` : `/api/messages/${sendTo.id}` } } : null;
  let stopped = false, job = null;
  const promise = (async () => {
    if (blob.size > 64 * 1024) {
      // (Read once, and the bytes read are what's sent: a phone may not let a file from the cloud be read twice.)
      const buf = await blob.arrayBuffer();
      blob = new Blob([buf], { type: blob.type });
      const sha = await fingerprint(buf).catch(() => null);
      if (stopped) throw Object.assign(new Error('Cancelled'), { cancelled: true });
      if (sha) { try { const r = await api('POST', `/api/chat-files/same?${q}`, { sha256: sha, size: blob.size }); onProgress?.(1); return r; } catch (e) { if (e.status !== 404) console.warn(e); } }
    }
    if (stopped) throw Object.assign(new Error('Cancelled'), { cancelled: true });
    job = xhrUpload(`/api/chat-files?${q}`, blob, { onProgress, bg });
    return job.promise;
  })();
  return { promise, abort: () => { stopped = true; job?.abort(); } };
}
// An ebook read in chapters: an EPUB, or a Kindle book without copy protection (MOBI, AZW3).
const isEpubFile = (f) => f.type === 'application/epub+zip' || f.type === 'application/x-mobipocket-ebook' || /\.(epub|mobi|azw3?)$/i.test(f.name || '');
const isEbook = (b) => b.format === 'epub' || b.format === 'mobi'; // (a shelf book)
const isBookFile = (f) => isEpubFile(f) || /\.(pdf|txt)$/i.test(f.name || '') || f.type === 'application/pdf';
// An EPUB's title and author, and its cover sent to chat as a picture (for the book's card): { title, author, cover }.
// A Bible? Its title says so, or its contents run from Genesis to Matthew (in English or Chinese).
const BIBLE_TITLE = /\bbible\b|圣经|聖經|\btestament\b|新约|旧约|新約|舊約/i;
function looksLikeBible(book) {
  const toc = (book.toc || []).map((t) => t.label).join(' ');
  return BIBLE_TITLE.test(book.title || '') || (/genesis|创世记|創世記/i.test(toc) && /matthew|马太|馬太/i.test(toc));
}
const isBibleFile = (f) => isEpubFile(f) && (f.book?.bible ?? BIBLE_TITLE.test(f.book?.title || f.name || ''));
async function chatBookDetails(bytes) {
  const book = await openEbook(bytes);
  const out = { title: cleanBookTitle(book.title || ''), author: book.author || '', bible: looksLikeBible(book) };
  const cover = book.coverPath ? await coverOf(book) : null;
  if (cover) { try { out.cover = (await uploadChatFile(cover, { name: 'cover.jpg' }).promise).file.id; } catch { /* no cover then */ } }
  return out;
}
// Put a book sent in chat on my shelf: the server keeps it as the same file (nothing is downloaded or sent again).
async function addChatFileToShelf(f, { quiet = false } = {}) {
  try {
    const { book, duplicate } = await api('POST', '/api/library/from-chat', { file: f.id, title: cleanBookTitle(f.book?.title || '') || cleanBookTitle(f.name.replace(/\.[^.]+$/, '')), author: f.book?.author || '' });
    if (!quiet) toast(duplicate ? `“${book.title}” is already on your shelf` : `Added “${book.title}”`);
    if (!duplicate && book.format === 'pdf' && !book.hasCover) await addPdfCover(book);
    if (state.tab === 'books') renderLibrary();
  } catch (e) { toast(e instanceof OfflineError ? "You're offline. Try again when connected." : e.message); }
}
// A Bible sent in chat, added to my Bible versions (the same screen as adding one from the phone); the ebook also
// goes on my shelf, as the same file on the server.
function addChatBible(f) {
  const buf = fetch(chatFileUrl(f)).then((r) => { if (!r.ok) throw new Error(tr('This file has expired')); return r.arrayBuffer(); });
  checkBibleEpub(buf, f.book?.title || f.name, () => addChatFileToShelf(f, { quiet: true }));
}
// What can be done with a file sent in chat (in its message's menu and its preview's ⋯): add it as a Bible, add it to
// the shelf, save it. before(): run first (e.g. closing the preview).
function chatFileActions(f, { save = true, before = () => {} } = {}) {
  if (f.expired) return [];
  return [
    isBookFile(f) ? { id: 'fp-shelf', label: 'Add to shelf', icon: ICONS.addBook, run: () => addChatFileToShelf(f) } : null,
    isBibleFile(f) ? { id: 'fp-bible', label: 'Add as Bible', icon: ICONS.versions, run: () => { before(); addChatBible(f); } } : null,
    save ? { id: 'fp-save', label: 'Save', icon: ICONS.arrowDown, run: () => saveChatFile(f) } : null,
  ].filter(Boolean);
}
// Save a chat file to the phone.
function saveChatFile(f) { const a = h('a', { href: chatFileUrl(f), download: f.name }); document.body.append(a); a.click(); a.remove(); }
// The title bar of every page you go into (a book, a PDF, a file, a conversation, the commentary, a book's contents
// or notes): back on the left, the title in the middle (and a line under it), its ⋯ on the right — all alike.
// actions: buttons before the ⋯ (a bookmark, say).
function titleBar({ back, backLabel = 'Back', title, titleClass = '', sub = null, menu = null, actions = [], className = '' }) {
  return h('header', { class: `title-bar ${className}`.trim() },
    h('button', { class: 'icon-btn tb-back', type: 'button', 'aria-label': backLabel, title: backLabel, onclick: back }, svg(ICONS.back)),
    actions.length ? h('span', { class: 'tb-spacer', 'aria-hidden': 'true' }) : null, // (balancing them, so the title stays in the middle)
    h('div', { class: 'fp-heading' }, h('div', { class: `fp-title ${titleClass}`.trim() }, title), sub),
    ...actions,
    menu || h('span', { class: 'tb-spacer', 'aria-hidden': 'true' })); // (keeps the title in the middle)
}
// A full-screen view (a chat file, a shelf PDF): the same title bar — back, the title (and a line under it), its ⋯ —
// over its body (and a bar below). Back or Escape closes it (a sheet, menu or page on top closes first), running cleanups.
function fullScreenView({ title, titleClass = 'file-name', sub = null, menu = null, actions = [], body, foot = null, cleanups = [] }) {
  const box = h('div', { class: 'file-preview', role: 'dialog', 'aria-label': title },
    titleBar({ back: () => close(), backLabel: 'Close', title, titleClass, sub, menu, actions, className: 'fp-top' }),
    body, foot);
  function close() { closeMenu(); for (const c of cleanups) { try { c(); } catch { /* gone */ } } box.remove(); stopEscape(); }
  const stopEscape = escapeCloses(close, '.scrim, .more-menu, .toc-page');
  document.body.append(box);
  return { box, close };
}
// A chat file, full screen, to see what's in it before saving or adding it (as in WeChat): a picture, a video or sound
// to play, an ebook or text to page through, a PDF's pages, or, for other files, what the file is.
async function previewChatFile(f) {
  const url = chatFileUrl(f), cleanups = [];
  const body = h('div', { class: 'fp-body' });
  const foot = h('div', { class: 'fp-foot', hidden: true });
  let infoOf = null; // (a book's info, once it's open)
  const menu = moreMenu([...(f.expired ? [{ id: 'fp-save', label: 'Save', icon: ICONS.arrowDown, run: () => saveChatFile(f) }] : chatFileActions(f, { before: () => close() })),
    ...(isBookFile(f) && !f.expired ? [{ id: 'fp-info', label: 'Book info', icon: ICONS.info, run: () => (infoOf ? infoOf() : toast('Opening…')) }] : []),
    ...(!f.expired && (isBookFile(f) || /\.pdf$/i.test(f.name) || f.kind === 'pdf') ? [(({ action, ...it }) => ({ ...it, run: action }))(gesturesItem(/\.pdf$/i.test(f.name) ? 'pdf' : 'preview'))] : [])]
    .map(({ run, ...it }) => ({ ...it, action: run })), { lang: false });
  const { box, close } = fullScreenView({ title: cleanBookTitle(f.book?.title || '') || (isBookName(f.name) ? cleanBookName(f.name) : f.name),
    sub: f.expiresAt && !f.expired ? expiryLine(f, 'fp-expiry') : null, menu, body, foot, cleanups });
  const fail = (msg) => body.replaceChildren(h('div', { class: 'fp-info' }, h('span', { class: 'chat-file-icon big' }, svg(ICONS.file)),
    h('div', { class: 'fp-name file-name' }, f.name), h('div', { class: 'fp-meta' }, fileSize(f.size)), h('p', { class: 'fp-note' }, msg),
    h('button', { class: 'filled-btn', type: 'button', onclick: () => saveChatFile(f) }, 'Save')));
  if (f.expired) return fail(tr('Expired (files are kept for 30 days)'));
  if (f.kind === 'image') { body.classList.add('dark'); return body.append(h('img', { class: 'fp-img', src: url, alt: f.name })); }
  if (f.kind === 'video') { body.classList.add('dark'); return body.append(h('video', { class: 'fp-video', src: url, controls: true, autoplay: true, playsinline: true })); }
  if (f.kind === 'audio') {
    const audio = h('audio', { class: 'fp-audio', src: url, controls: true, autoplay: true });
    cleanups.push(() => audio.pause());
    return body.append(h('div', { class: 'fp-info' }, h('span', { class: 'chat-file-icon big' }, svg(ICONS.mic)), h('div', { class: 'fp-name file-name' }, f.name), audio));
  }
  const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name), isText = /\.(txt|md|text)$/i.test(f.name);
  if (!isEpubFile(f) && !isPdf && !isText) return fail(tr("This kind of file can't be shown here. Save it to open it with another app."));
  const stopLoading = loading(); // (until its first page shows, or it's closed)
  cleanups.push(stopLoading);
  let buf;
  try { const res = await fetch(url); if (!res.ok) throw new Error(); buf = await res.arrayBuffer(); }
  catch { stopLoading(); return box.isConnected && fail(tr("Couldn't load this file. Check your connection and try again.")); }
  if (!box.isConnected) return;
  if (isPdf) {
    return previewPdf(buf, body, cleanups)
      .then((ctl) => { infoOf = async () => bookInfoSheet(await pdfInfo(ctl.doc), { format: 'pdf', size: f.size }); })
      .catch(() => fail(tr("This PDF couldn't be shown."))).finally(stopLoading);
  }
  // An ebook or text: page by page, with its contents.
  let book;
  try { book = isEpubFile(f) ? await openEbook(buf) : openText(buf, f.name.replace(/\.[^.]+$/, '')); } catch (e) { stopLoading(); return fail(/copy-protected|compression/.test(e.message) ? e.message : tr("This book couldn't be opened.")); }
  infoOf = () => bookInfoSheet(epubInfo(book), { format: isEpubFile(f) ? book.kind : 'txt', size: f.size });
  cleanups.push(() => { for (const u of book.blobs?.values?.() || []) URL.revokeObjectURL(u); });
  const page = h('div', { class: 'book-body fp-book', style: `--verse-size:${state.fontSize}px` });
  const scroller = h('div', { class: 'fp-scroll' }, page);
  const where = h('button', { class: 'text-btn fp-where', type: 'button', onclick: () => contents() });
  const prev = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Previous', title: 'Previous', onclick: () => show(at - 1) }, svg(ICONS.back));
  const next = h('button', { class: 'icon-btn fp-next', type: 'button', 'aria-label': 'Next', title: 'Next', onclick: () => show(at + 1) }, svg(ICONS.back));
  let at = 0, shown = false, infoFor = null;
  async function show(i, anchor = '') {
    // Turning to another part hides the title bar and the bar below (a tap in the middle brings them back).
    if (shown) viewBars(body, false);
    shown = true;
    at = Math.max(0, Math.min(book.chapters.length - 1, i));
    const stop = loading();
    try { page.replaceChildren(await book.render(at).finally(stop)); } catch { page.replaceChildren(h('p', { class: 'error' }, "Couldn't show this part of the book.")); }
    const target = anchor && page.querySelector(`#${CSS.escape(ANCHOR_PREFIX + anchor)}`);
    if (target) target.scrollIntoView({ block: 'start' }); else scroller.scrollTop = 0;
    where.textContent = `${book.chapterTitle(at) || chapterLabel(at)} · ${at + 1}/${book.chapters.length}`;
    infoFor?.();
    prev.disabled = at === 0; next.disabled = at === book.chapters.length - 1;
  }
  const contents = () => bookContentsPage(book, body.closest('.file-preview')?.querySelector('.fp-title')?.textContent || '', at, (t) => show(t.chapter, t.anchor));
  followBookLinks(page, book, (i, anchor) => show(i, anchor));
  body.replaceChildren(scroller);
  foot.replaceChildren(prev, where, next); foot.hidden = false;
  // The same lines above and below the text as in every reader.
  const title = body.closest('.file-preview')?.querySelector('.fp-title')?.textContent || '';
  const info = readerInfo();
  body.append(info.top, info.bottom);
  const showProgress = () => info.set({ progress: (at + scrolledFrac(scroller)) / book.chapters.length });
  scroller.addEventListener('scroll', showProgress, { passive: true });
  infoFor = () => { const ct = book.chapterTitle(at); info.set({ title: ct && ct !== title ? `${title} · ${ct}` : title, at: partOfWhole(false, at + 1, book.chapters.length) }); showProgress(); };
  // As in the readers: swipe, or tap near a side, to turn; a tap in the middle shows or hides the bars.
  enableChapterSwipe(scroller, page, (dir) => turnBook(at + dir, book.chapters.length, dir, (to) => show(to)), { hide: () => viewBars(body, false) });
  scroller.addEventListener('click', (e) => {
    if (e.target.closest('a, button, input, img, .bk-link') || sideOfTap(scroller, e.clientX)) return;
    viewBars(body);
  });
  await show(0).finally(stopLoading);
}
const chapterLabel = (i) => (LANG === 'zh' ? `第 ${i + 1} 章` : `Chapter ${i + 1}`);
// A PDF's pages, drawn as they scroll into view (Mozilla's PDF.js, loaded only when a PDF is shown).
const pageLabel = (n) => (LANG === 'zh' ? `第 ${n} 页` : `Page ${n}`);
let pdfjsLib = null;
async function loadPdfjs() {
  if (!pdfjsLib) { pdfjsLib = await import('/vendor/pdfjs/pdf.min.mjs'); pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs'; }
  return pdfjsLib;
}
const PDF_OPTIONS = { cMapUrl: '/vendor/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/vendor/pdfjs/standard_fonts/', isEvalSupported: false };
// A PDF from its bytes (a copy is handed over: PDF.js takes the buffer it's given).
async function openPdfBytes(buf) { return (await loadPdfjs()).getDocument({ data: new Uint8Array(buf.slice(0)), ...PDF_OPTIONS }).promise; }
// A PDF on the shelf, read in parts (only what's shown is downloaded); one kept on this phone, from its storage.
async function openShelfPdf(b) {
  if (b.local) return openPdfBytes(await (await authFetch(`/api/library/${b.id}/file`)).arrayBuffer());
  return (await loadPdfjs()).getDocument({ url: `/api/library/${b.id}/file`, httpHeaders: authHeaders(), disableAutoFetch: true, disableStream: true,
    rangeChunkSize: 262144, ...PDF_OPTIONS }).promise;
}
// One page as a cover-sized JPEG.
async function pdfPageCover(doc, n = 1, width = 360) {
  const page = await doc.getPage(n), vp1 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: width / vp1.width });
  const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.min(Math.round(vp.height), Math.round(width * 2));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp }).promise;
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
}
// The pictures in a PDF's first pages (photos and drawings it holds, not its text), as JPEGs; tiny ones are skipped.
async function pdfPictures(doc, pages = 12, max = 24) {
  const { OPS } = await loadPdfjs(), out = [], seen = new Set();
  for (let n = 1; n <= Math.min(doc.numPages, pages) && out.length < max; n++) {
    let page, ops;
    try { page = await doc.getPage(n); ops = await page.getOperatorList(); } catch { continue; }
    for (let i = 0; i < ops.fnArray.length && out.length < max; i++) {
      if (ops.fnArray[i] !== OPS.paintImageXObject) continue;
      const name = ops.argsArray[i][0];
      if (seen.has(name)) continue; seen.add(name);
      const store = String(name).startsWith('g_') ? page.commonObjs : page.objs;
      const img = await new Promise((r) => { try { store.get(name, r); } catch { r(null); } setTimeout(() => r(null), 3000); });
      if (!img || img.width < 160 || img.height < 160) continue;
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d');
      if (img.bitmap) g.drawImage(img.bitmap, 0, 0);
      else if (img.data && (img.kind === 2 || img.kind === 3)) { // RGB or RGBA pixels
        const px = g.createImageData(img.width, img.height), src = img.data, rgb = img.kind === 2;
        for (let p = 0, q = 0; q < px.data.length; q += 4) { px.data[q] = src[p++]; px.data[q + 1] = src[p++]; px.data[q + 2] = src[p++]; px.data[q + 3] = rgb ? 255 : src[p++]; }
        g.putImageData(px, 0, 0);
      } else continue;
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
      if (blob) out.push({ label: pageLabel(n), blob });
    }
  }
  return out;
}
// A PDF's pages side by side like a book, one page to a screen, each fitted to it. Swipe, or tap near a side, to turn
// the page (as in books and the Bible); double-tap or Enlarge to zoom the page (then two fingers move it around; swiping on
// past its edge turns the page). buf: the PDF's bytes, or a PDF already open (left open afterwards); start: the page
// to show first; onPage(n): the page shown now, as it changes.
// opts.trim: show pages without their blank edges (opts.onTrim(on) when that's switched). Resolves to controls for
// the reader's menu: { trim, setTrim(on), goTo(n), pages }.
async function previewPdf(buf, body, cleanups, start = 1, onPage = null, opts = {}) {
  const own = !(buf && typeof buf.getPage === 'function');
  const doc = own ? await openPdfBytes(buf) : buf;
  if (own) cleanups.push(() => doc.destroy());
  const pages = h('div', { class: 'fp-pdf book' });
  // Page numbers as printed: the PDF's own page labels if it has them; else the number printed in the page's top or
  // bottom margin, found as pages are shown, and carried on to the pages around it (front matter shows its place).
  let labels = null;
  try { const l = await doc.getPageLabels(); if (l?.some((x, i) => x && x !== String(i + 1))) labels = l; } catch { /* none */ }
  const printed = new Map();
  let offset = null;
  // (null: a page before the numbering starts — the cover, the front pages)
  const printedOf = (n) => labels?.[n - 1] || (printed.get(n) != null ? String(printed.get(n)) : offset == null ? String(n) : n + offset > 0 ? String(n + offset) : null);
  const labelOf = (n) => printedOf(n) ?? String(n);
  // (While a shelf PDF is open, its notes elsewhere — the Notes page — can show the printed page too.)
  if (opts.bookId) (lib.pageOf ||= new Map()).set(opts.bookId, (n) => printedOf(n));
  const findPrinted = async (n) => {
    if (labels || printed.has(n)) return;
    printed.set(n, null);
    try {
      const page = await doc.getPage(n), vp = page.getViewport({ scale: 1 }), tc = await page.getTextContent(), { Util } = await loadPdfjs();
      for (const it of tc.items) {
        const t = (it.str || '').trim();
        if (!/^\d{1,4}$/.test(t)) continue;
        const y = Util.transform(vp.transform, it.transform)[5] / vp.height;
        if ((y < 0.1 || y > 0.9) && Math.abs(Number(t) - n) <= 100) { printed.set(n, Number(t)); offset = Number(t) - n; break; }
      }
    } catch { /* not readable: carried on from others */ }
    if (n === at) showPageLine();
  };
  // The page shown, floating at the bottom right (it slides away with the buttons): its number as printed, of the last
  // page's number as printed; none on the pages before the numbering starts.
  const pageNo = h('div', { class: 'fp-page-no', 'aria-live': 'polite' });
  const showPageLine = () => { pageNo.textContent = printedOf(at) == null ? '' : `${printedOf(at)} / ${labelOf(doc.numPages)}`; };
  // A page by its printed number (or, failing that, its place in the file).
  const indexOfLabel = (text) => {
    const t = String(text).trim();
    if (labels) { const i = labels.indexOf(t); if (i >= 0) return i + 1; }
    const v = parseInt(t, 10);
    if (!(v >= 1)) return 0;
    return offset != null && !labels ? v - offset : v;
  };

  // Enlarge: the page twice the screen's width, read a part at a time (see `step`); the button then shrinks it back.
  const sizeBtn = h('button', { class: 'fp-size-btn', type: 'button' }); // (a floating icon over the page: Enlarge 2×)
  const flowBtn = h('button', { class: 'fp-size-btn fp-flow-btn', type: 'button' }); // (the page's reading order: down the columns, or across)
  // Enlarged: an arrow on the edge to tap (or swipe towards) for the next part — the right edge for a page read
  // across, the bottom for one in columns. Only a mark: taps go through it to the page.
  const nextHint = h('div', { class: 'fp-next-hint', hidden: true, 'aria-hidden': 'true' });
  // The size it's at, shown in the middle of the screen for a moment whenever it changes (2×, 2.5×; 1× for the whole page).
  const zoomBadge = h('div', { class: 'fp-zoom-badge', role: 'status', hidden: true });
  let zoomBadgeTimer = null;
  const flashZoom = () => {
    zoomBadge.textContent = `${zoom > 1 ? (enlargeBy === 'wider' ? WIDER : 2) : 1}×`;
    zoomBadge.hidden = false;
    clearTimeout(zoomBadgeTimer); zoomBadgeTimer = setTimeout(() => { zoomBadge.hidden = true; }, 2500);
  };
  body.classList.add('grey');
  body.replaceChildren(pages, sizeBtn, flowBtn, pageNo, nextHint, zoomBadge);
  const dpr = Math.min(devicePixelRatio || 1, 3);
  const base = (await doc.getPage(1)).getViewport({ scale: 1 });
  const sheets = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const pg = h('div', { class: 'fp-page', dataset: { n: String(n) } });
    const sheet = h('div', { class: 'fp-sheet', dataset: { n: String(n), ratio: String(base.width / base.height) } }, pg);
    sheets.push(sheet); pages.append(sheet);
  }
  let zoom = 1, at = Math.max(1, Math.min(start, doc.numPages));
  // A page's size on screen: as large as fits (times the zoom, for the page being zoomed).
  // Trim: each page's blank edges are found from the page as drawn (where there's ink), and left out.
  let trim = !!opts.trim;
  const cropOf = (sheet) => (trim && sheet.dataset.crop ? JSON.parse(sheet.dataset.crop) : [0, 0, 1, 1]); // left, top, right, bottom (0–1)
  const ratioOf = (sheet) => { const [l, t, r, b] = cropOf(sheet); return Number(sheet.dataset.ratio) * (r - l) / (b - t); };
  const placeCrop = (sheet) => {
    const [l, t, r, b] = cropOf(sheet), c = sheet.firstChild.querySelector('.fp-base');
    if (c) Object.assign(c.style, { width: `${100 / (r - l)}%`, height: `${100 / (b - t)}%`, left: `${(-l / (r - l)) * 100}%`, top: `${(-t / (b - t)) * 100}%` });
  };
  const findCrop = (canvas) => {
    const W = canvas.width, H = canvas.height, d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
      const k = (y * W + x) * 4;
      if (d[k] < 235 || d[k + 1] < 235 || d[k + 2] < 235) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return [0, 0, 1, 1];
    const pad = 0.012, c = [Math.max(0, x0 / W - pad), Math.max(0, y0 / H - pad), Math.min(1, x1 / W + pad), Math.min(1, y1 / H + pad)];
    return c[2] - c[0] > 0.97 && c[3] - c[1] > 0.97 ? [0, 0, 1, 1] : c;
  };
  const fit = (sheet) => {
    const pg = sheet.firstChild, ratio = ratioOf(sheet);
    const w = sheet.clientWidth - 16, hgt = sheet.clientHeight - 16;
    const fw = Math.min(w, hgt * ratio), z = Number(sheet.dataset.n) === at ? zoom : 1;
    pg.style.width = `${Math.round(fw * z)}px`; pg.style.height = `${Math.round((fw / ratio) * z)}px`;
  };
  const fitAll = () => sheets.forEach(fit);
  const drawn = new Map();
  let showingText = false;
  const outlineText = async (sheet) => {
    const pg = sheet.firstChild;
    pg.querySelectorAll('.pdf-word-box').forEach((el) => el.remove());
    if (!showingText) return;
    for (const wd of await wordsOf(Number(sheet.dataset.n))) pg.append(h('div', { class: 'pdf-word-box', style: boxStyle(sheet, wd) }));
  };
  const draw = async (sheet) => {
    const n = Number(sheet.dataset.n), pg = sheet.firstChild;
    const p = await doc.getPage(n), vp1 = p.getViewport({ scale: 1 });
    if (Math.abs(vp1.width / vp1.height - Number(sheet.dataset.ratio)) > 0.01) { sheet.dataset.ratio = String(vp1.width / vp1.height); fit(sheet); }
    const [cl, , cr] = cropOf(sheet);
    const want = Math.min(2400, Math.round((pg.clientWidth / (cr - cl) / (n === at ? zoom : 1)) * dpr));
    if (drawn.get(n) >= want * 0.9) return; drawn.set(n, want);
    const vp = p.getViewport({ scale: want / vp1.width });
    const canvas = h('canvas', { class: 'fp-base', width: Math.floor(vp.width), height: Math.floor(vp.height) });
    await p.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    pg.querySelector('.fp-base')?.remove();
    pg.prepend(canvas);
    if (!sheet.dataset.crop) { sheet.dataset.crop = JSON.stringify(findCrop(canvas)); if (trim) fit(sheet); }
    paintMarks(sheet).catch(() => {});
    if (showingText) outlineText(sheet).catch(() => {});
    placeCrop(sheet);
  };
  const io = new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) draw(e.target).catch(() => {}); }, { root: pages, rootMargin: '0px 100%' });
  sheets.forEach((sh) => io.observe(sh));
  cleanups.push(() => io.disconnect());
  // Zoomed in: the part of the page on screen, drawn again sharp at the zoom (a whole page that big would blur).
  let task = null;
  const sharpen = async () => {
    task?.cancel?.(); task = null;
    const sheet = sheets[at - 1], pg = sheet?.firstChild;
    pages.querySelectorAll('.fp-detail').forEach((c) => c.remove());
    if (!pg || zoom <= 1) return;
    const pr = pg.getBoundingClientRect(), vr = sheet.getBoundingClientRect();
    const x0 = Math.max(0, vr.left - pr.left), y0 = Math.max(0, vr.top - pr.top);
    const x1 = Math.min(pr.width, vr.right - pr.left), y1 = Math.min(pr.height, vr.bottom - pr.top);
    if (x1 <= x0 || y1 <= y0) return;
    const p = await doc.getPage(at), vp1 = p.getViewport({ scale: 1 });
    const [cl, ct, cr, cb] = cropOf(sheet), fullW = pr.width / (cr - cl), fullH = pr.height / (cb - ct);
    const vp = p.getViewport({ scale: (fullW * dpr) / vp1.width, offsetX: -(x0 + cl * fullW) * dpr, offsetY: -(y0 + ct * fullH) * dpr });
    const c = h('canvas', { class: 'fp-detail', width: Math.ceil((x1 - x0) * dpr), height: Math.ceil((y1 - y0) * dpr), style: `left:${x0}px;top:${y0}px;width:${x1 - x0}px;height:${y1 - y0}px` });
    task = p.render({ canvasContext: c.getContext('2d'), viewport: vp });
    try { await task.promise; } catch { return; }
    pg.append(c);
  };

  // Enlarged: the page about twice the screen's width — a little less, so its left and right parts overlap by a strip
  // (as the bands going down do), and you can see where you left off.
  let enlarged = false, arriveAt = 'start';
  const ENLARGE = 1.82, OVERLAP = 0.15;
  // How far Enlarge goes: about twice the screen's width, or 2.5 times. (Columns aren't detected: the views across the
  // page follow the size — two at 2×, three at 2.5×.)
  let enlargeBy = 'double';
  const WIDER = 2.5;
  // What the size button's next tap does: enlarge 2×, enlarge 2.5×, or shrink. Just after enlarging 2× it offers 2.5×
  // for a moment, then turns into Shrink.
  let choosing = false, choosingTimer = null;
  const sizeNext = () => {
    if (zoom <= 1) return 'double';
    return choosing && enlargeBy !== 'wider' ? 'wider' : 'shrink';
  };
  // Reading order: across (left to right, then down), unless chosen otherwise for a page with its button.
  const flows = { ...(opts.flows || {}) };
  const downOf = (sheet) => flows[sheet?.dataset.n] === 'down';
  const enlargeTimes = () => (enlargeBy === 'wider' ? WIDER : ENLARGE);
  const enlargeZoom = (sheet) => { const ratio = ratioOf(sheet), fw = Math.min(sheet.clientWidth - 16, (sheet.clientHeight - 16) * ratio); return (enlargeTimes(sheet) * sheet.clientWidth) / fw; };
  // Shade, for a moment, the part of the screen that was also on the screen before (where you left off).
  const markSeen = (sheet, from, to) => {
    const pg = sheet.firstChild, w = sheet.clientWidth, hgt = sheet.clientHeight;
    const x0 = Math.max(from[0], to[0]), x1 = Math.min(from[0], to[0]) + w, y0 = Math.max(from[1], to[1]), y1 = Math.min(from[1], to[1]) + hgt;
    if (x1 <= x0 || y1 <= y0) return;
    const pad = parseFloat(getComputedStyle(sheet).paddingLeft) || 0;
    const m = h('div', { class: 'fp-seen', style: `left:${x0 - pad}px;top:${y0 - pad}px;width:${x1 - x0}px;height:${y1 - y0}px` });
    pg.querySelector('.fp-seen')?.remove();
    pg.append(m);
    setTimeout(() => m.classList.add('fade'), 900);
    setTimeout(() => m.remove(), 1900);
  };
  const showSize = () => {
    setTimeout(() => updateHint(), 60);
    // One button: 2× → (2.5× for a moment) → Shrink.
    const next = sizeNext();
    // Enlarge has no number; Shrink shows the size it's at now. (Each change also shows the size mid-screen for a moment.)
    const now = zoom > 1 ? (enlargeBy === 'wider' ? WIDER : 2) : null;
    sizeBtn.replaceChildren(svg(next === 'shrink' ? ICONS.shrink : ICONS.enlarge), next === 'shrink' ? h('span', { class: 'fp-size-n', 'aria-hidden': 'true' }, String(now)) : '');
    const label = next === 'shrink' ? `${tr('Shrink')} (${now}×)` : `${tr('Enlarge')} ${next === 'wider' ? WIDER : 2}×`;
    sizeBtn.setAttribute('aria-label', label); sizeBtn.title = label;
    // The reading-order button shows the page's order now.
    const down = downOf(sheets[at - 1]);
    flowBtn.replaceChildren(svg(down ? ICONS.flowDown : ICONS.flowAcross));
    const fl = tr(down ? 'Reading order: down the columns' : 'Reading order: across');
    flowBtn.setAttribute('aria-label', fl); flowBtn.title = fl;
  };
  // Make the page shown enlarged, at its first part ('start': top left) or its last ('end': bottom right).
  // where: 'start' (its first part), 'end' (its last), or 'same' — from one size to another, the part at the new size
  // nearest to what was in the middle of the view (from the whole page: the first part).
  // (where can also be a spot on the page as shares of it, [x, y]: the part with that spot nearest its middle.)
  const enlargeHere = (where = 'start') => {
    const sheet = sheets[at - 1];
    if (!sheet) return;
    const keep = Array.isArray(where) || (where === 'same' && sheet.classList.contains('zoomed'));
    let fx = (sheet.scrollLeft + sheet.clientWidth / 2) / sheet.scrollWidth, fy = (sheet.scrollTop + sheet.clientHeight / 2) / sheet.scrollHeight;
    zoom = enlargeZoom(sheet); fit(sheet); sheet.classList.add('zoomed');
    pages.querySelectorAll('.fp-detail').forEach((c) => c.remove());
    requestAnimationFrame(() => {
      const { parts } = partsOf(sheet);
      let p = where === 'end' ? parts.at(-1) : parts[0];
      if (keep) {
        if (Array.isArray(where)) {
          // (the page's place within its own sheet — not within the row of pages: on page 100 that's far to the right)
          const pr = sheet.firstChild.getBoundingClientRect(), sr = sheet.getBoundingClientRect();
          const left = pr.left - sr.left - sheet.clientLeft + sheet.scrollLeft, top = pr.top - sr.top - sheet.clientTop + sheet.scrollTop;
          fx = (left + where[0] * pr.width) / sheet.scrollWidth; fy = (top + where[1] * pr.height) / sheet.scrollHeight;
        }
        const tx = fx * sheet.scrollWidth - sheet.clientWidth / 2, ty = fy * sheet.scrollHeight - sheet.clientHeight / 2;
        p = parts.reduce((b, q) => (Math.hypot(q[0] - tx, q[1] - ty) < Math.hypot(b[0] - tx, b[1] - ty) ? q : b), parts[0]);
      }
      sheet.scrollLeft = p[0]; sheet.scrollTop = p[1];
      showSize(); sharpen();
    });
  };
  const shrinkHere = () => { const sheet = sheets[at - 1]; zoom = 1; enlarged = false; sheet?.classList.remove('zoomed'); if (sheet) { fit(sheet); sheet.scrollLeft = sheet.scrollTop = 0; } pages.querySelectorAll('.fp-detail').forEach((c) => c.remove()); showSize(); };
  sizeBtn.addEventListener('click', () => {
    const next = sizeNext();
    clearTimeout(choosingTimer); choosing = false;
    if (next === 'shrink') { shrinkHere(); flashZoom(); return; }
    enlargeBy = next; enlarged = true;
    if (next === 'double') { choosing = true; choosingTimer = setTimeout(() => { choosing = false; showSize(); }, 2500); }
    enlargeHere('same'); flashZoom();
  });
  // Reading order, per page (kept for a shelf book): down each column first, or across then down. It decides which way
  // the left and right taps (and the arrow) go through the page's parts.
  flowBtn.addEventListener('click', () => {
    const sheet = sheets[at - 1];
    if (!sheet) return;
    const v = downOf(sheet) ? 'across' : 'down';
    flows[sheet.dataset.n] = v; opts.onFlow?.(Number(sheet.dataset.n), v);
    toast(v === 'down' ? 'Reading order: down the columns' : 'Reading order: across');
    showSize();
  });
  const pageAt = () => Math.max(1, Math.min(doc.numPages, Math.round(Math.abs(pages.scrollLeft) / pages.clientWidth) + 1));
  // Which page is showing; a new page is shown at its normal size (or enlarged, at its first or last part, if enlarged).
  const show = () => {
    const n = Math.max(1, Math.min(doc.numPages, Math.round(pages.scrollLeft / pages.clientWidth) + 1));
    if (n === at) return;
    if (zoom > 1) { const prev = sheets[at - 1]; zoom = 1; prev.classList.remove('zoomed'); fit(prev); prev.scrollLeft = prev.scrollTop = 0; pages.querySelectorAll('.fp-detail').forEach((c) => c.remove()); }
    at = n; onPage?.(n); showPageLine(); findPrinted(n);
    // A new page hides the bars and buttons (a tap in the middle shows them again).
    viewBars(body, false);
    if (enlarged) enlargeHere(arriveAt); else showSize();
    arriveAt = 'start';
  };
  // Enlarged, a tap moves a part at a time in the page's reading order (forward at the right or bottom, back at the
  // left or top): across then down — or, for a page in small columns, down each side first; past the last part it goes
  // to the next page (its top left), and back from the first, to the page before (its bottom right).
  // An enlarged page's parts: where the view stands across (xs) and down (ys), and all of them in reading order.
  // Across: as many views side by side as the times it's enlarged, rounded up — two at 2×, three at 2.5× — evenly
  // spread from the left edge to the right (so on a page of 3 columns at 2.5×, each column about in the middle).
  const partsOf = (sheet) => {
    const maxX = Math.max(0, sheet.scrollWidth - sheet.clientWidth), maxY = Math.max(0, sheet.scrollHeight - sheet.clientHeight);
    const band = Math.max(1, sheet.clientHeight * (1 - OVERLAP));
    const cols = downOf(sheet);
    const k = maxX > 4 ? Math.max(2, Math.ceil(enlargeTimes(sheet) - 0.01)) : 1;
    const xs = [];
    for (let i = 0; i < k; i++) { const x = k === 1 ? 0 : Math.round((maxX * i) / (k - 1)); if (!xs.length || x - xs[xs.length - 1] > 4) xs.push(x); }
    // Down: bands about a screen tall (overlapping a little), evenly spread so none is just a sliver.
    const nb = maxY > 4 ? Math.ceil(maxY / band - 0.01) : 0, ys = [];
    for (let i = 0; i <= nb; i++) ys.push(nb ? Math.round((maxY * i) / nb) : 0);
    // The page's own reading order: down each column first for a page in small columns, else across, then down.
    const parts = cols ? xs.flatMap((x) => ys.map((y) => [x, y])) : ys.flatMap((y) => xs.map((x) => [x, y]));
    return { xs, ys, parts };
  };
  const nearest = (list, v) => list.reduce((b, x, i) => (Math.abs(x - v) < Math.abs(list[b] - v) ? i : b), 0);
  // The part to go to next (dir +1) or back to (-1) in the page's reading order, from wherever the view is now (moved
  // with two fingers, say): going on, never one behind it; going back, never one ahead. Past either end: -1 or
  // parts.length. (The view counts as in the column, or row, nearest to it; along it, any way on counts.)
  const partTo = (sheet, dir) => {
    const { xs, ys, parts } = partsOf(sheet), down = downOf(sheet);
    const key = (p) => (down ? p : [p[1], p[0]]); // the reading order's first measure, then its second
    const firsts = down ? xs : ys;
    const gap = firsts.length > 1 ? Math.min(...firsts.slice(1).map((v, i) => v - firsts[i])) : Infinity;
    const cur = key([sheet.scrollLeft, sheet.scrollTop]);
    const cmp = (k) => (Math.abs(k[0] - cur[0]) > Math.min(gap * 0.5, 1e9) ? k[0] - cur[0] : Math.abs(k[1] - cur[1]) > 4 ? k[1] - cur[1] : 0);
    let to = -1;
    if (dir > 0) { to = parts.findIndex((p) => cmp(key(p)) > 0); if (to < 0) to = parts.length; } else parts.forEach((p, j) => { if (cmp(key(p)) < 0) to = j; });
    // The view goes exactly to that part, so a view moved with two fingers is put back in line.
    return { parts, to, point: parts[to] || null };
  };
  // Moving to another part hides the bars and buttons, as turning the page does (a tap in the middle shows them again).
  const hideBarsToMove = () => viewBars(body, false); // (they lie over the page: it doesn't move)
  const step = (dir) => {
    hideBarsToMove();
    const sheet = sheets[at - 1];
    const { parts, to, point } = partTo(sheet, dir);
    if (to < 0 || to >= parts.length) { arriveAt = dir > 0 ? 'start' : 'end'; turn(dir); return; }
    markSeen(sheet, [sheet.scrollLeft, sheet.scrollTop], point);
    sheet.scrollTo({ left: point[0], top: point[1], behavior: 'smooth' });
  };
  // Show or hide the title bar, the Enlarge button and the page counter (not the arrow): they slide over the page, which stays put.
  const toggleChrome = () => {
    viewBars(body);
  };
  const updateHint = () => {
    const sheet = sheets[at - 1];
    if (!sheet || zoom <= 1) { nextHint.hidden = true; return; }
    const x = sheet.scrollLeft, y = sheet.scrollTop;
    const { point: next } = partTo(sheet, 1);
    // It stays at the right edge (where to tap or swipe for the next part), and points the way
    // the view will go next: from the bottom of a column up to the top of the next, say; to the right for the next page.
    const angle = next ? (Math.atan2(next[1] - y, next[0] - x) * 180) / Math.PI : 0;
    nextHint.dataset.edge = 'right'; // (where to tap for it)
    if (!nextHint.firstChild) nextHint.append(svg(ICONS.chevronRight));
    nextHint.firstChild.style.transform = `rotate(${Math.round(angle)}deg)`;
    nextHint.hidden = !next && at >= doc.numPages; // (the end of the book: nothing further)
  };
  /* ----- Words on a PDF page: select, highlight and note them, as in an EPUB ----- */
  // A page's words, in reading order, each with its box as shares (0–1) of the whole page.
  const pageWords = new Map();
  const wordsOf = async (n) => {
    if (pageWords.has(n)) return pageWords.get(n);
    const page = await doc.getPage(n), vp = page.getViewport({ scale: 1 }), tc = await page.getTextContent(), { Util } = await loadPdfjs();
    const out = [];
    for (const it of tc.items) {
      const str = it.str || '';
      if (!str.trim()) continue;
      // (Its size: from how it's scaled, or the height pdf.js gives it, whichever is more — big display type is often
      // scaled inside its font, and would come out tiny, leaving its words a sliver at their foot to press on.)
      const m = Util.transform(vp.transform, it.transform), size = Math.max(Math.hypot(m[2], m[3]), (it.height || 0) * vp.scale) || 10;
      if (Math.abs(m[1]) > Math.abs(m[0])) continue; // (turned text)
      // Words: letters and numbers (a Chinese or Japanese character each); text in characters that aren't letters — a
      // PDF that keeps its text in codes of its own — by what's between its spaces, so it can still be selected.
      const re = /[\p{L}\p{M}\p{N}]/u.test(str) ? /[぀-ヿ㐀-鿿豈-﫿]|[\p{L}\p{M}\p{N}'’-]+/gu : /\S+/gu;
      // Where each word sits along its run of text: measured in the run's own kind of type, scaled to the run's width
      // (a run whose width the PDF doesn't give: as wide as that type at its size).
      measureCtx.font = `100px ${tc.styles[it.fontName]?.fontFamily || 'serif'}`;
      const total = measureCtx.measureText(str).width || str.length;
      const w = it.width > 0 ? it.width : (total * size) / 100;
      const along = (i) => (w * (measureCtx.measureText(str.slice(0, i)).width || i)) / total;
      let mm;
      while ((mm = re.exec(str))) {
        const x0 = along(mm.index), x1 = along(mm.index + mm[0].length);
        out.push({ text: mm[0], x: (m[4] + x0) / vp.width, y: (m[5] - size * 0.95) / vp.height, w: (x1 - x0) / vp.width, h: (size * 1.2) / vp.height });
      }
    }
    pageWords.set(n, out);
    return out;
  };
  const measureCtx = document.createElement('canvas').getContext('2d');
  // Words a…b as one box per line (the spaces between them filled in), for highlights and the selection.
  const lineBoxes = (words, a, b) => {
    const out = [];
    for (let i = a; i <= b && i < words.length; i++) {
      const wd = words[i], last = out[out.length - 1];
      if (last && Math.abs(last.y - wd.y) < wd.h * 0.5 && wd.x >= last.x && wd.x - (last.x + last.w) < wd.h * 1.5) {
        last.w = Math.max(last.w, wd.x + wd.w - last.x);
      } else out.push({ ...wd });
    }
    return out;
  };
  // Boxes on lines one above the other meet halfway between the lines rather than overlap (an overlap shows darker).
  const unoverlap = (boxes) => {
    const bs = [...boxes].sort((p, q) => p.y - q.y);
    for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
      const a = bs[i], b = bs[j];
      if (b.y - a.y < Math.min(a.h, b.h) * 0.5) continue; // (the same line)
      if (b.y >= a.y + a.h) continue; // (no overlap)
      if (b.x >= a.x + a.w || a.x >= b.x + b.w) continue; // (side by side)
      const mid = (a.y + a.h + b.y) / 2;
      b.h -= mid - b.y; b.y = mid; a.h = mid - a.y;
    }
    return boxes;
  };
  const cjkChar = /[぀-ヿ㐀-鿿豈-﫿]/;
  const quoteOf = (words, a, b) => words.slice(a, b + 1).reduce((t, wd, i) => (i && !(cjkChar.test(wd.text) && cjkChar.test(t.slice(-1))) ? `${t} ${wd.text}` : t + wd.text), '');
  // A word's box on the page element (percentages, so it follows zoom and trim).
  const boxStyle = (sheet, wd) => {
    const [cl, ct, cr, cb] = cropOf(sheet);
    return `left:${((wd.x - cl) / (cr - cl)) * 100}%;top:${((wd.y - ct) / (cb - ct)) * 100}%;width:${(wd.w / (cr - cl)) * 100}%;height:${(wd.h / (cb - ct)) * 100}%`;
  };
  // The word under a point on the page shown (or, near: the closest one), as its index.
  const wordIndexAt = async (cx, cy, nearest = false) => {
    const sheet = sheets[at - 1], pg = sheet?.firstChild;
    if (!pg) return -1;
    const words = await wordsOf(at), pr = pg.getBoundingClientRect(), [cl, ct, cr, cb] = cropOf(sheet);
    const fx = cl + ((cx - pr.left) / pr.width) * (cr - cl), fy = ct + ((cy - pr.top) / pr.height) * (cb - ct);
    // (Measured on the screen: a word within a fingertip of the point — 24px — counts, the closest first; a line
    // away counts more than letters away.)
    const pxX = pr.width / (cr - cl), pxY = pr.height / (cb - ct);
    let best = -1, bestD = Infinity;
    words.forEach((wd, i) => {
      const dx = fx < wd.x ? wd.x - fx : fx > wd.x + wd.w ? fx - wd.x - wd.w : 0, dy = fy < wd.y ? wd.y - fy : fy > wd.y + wd.h ? fy - wd.y - wd.h : 0;
      const d = Math.hypot(dx * pxX, dy * pxY * 1.5);
      if (d < bestD) { bestD = d; best = i; }
    });
    return best >= 0 && (nearest || bestD < 24) ? best : -1;
  };
  // Highlights and notes saved on this page (a shelf book's): drawn on it; a tap on one opens its note.
  const bookId = opts.bookId || null;
  const notesHere = (n) => (bookId ? (lib.notes.get(bookId) || []).filter((x) => x.chapter === n - 1) : []);
  const friendsHere = (n) => (bookId ? friendBookNotes(bookId).filter((x) => x.chapter === n - 1) : []);
  const paintMarks = async (sheet) => {
    const n = Number(sheet.dataset.n), pg = sheet.firstChild;
    const turn = (sheet.markTurn = (sheet.markTurn || 0) + 1); // (only the latest drawing counts: no doubles)
    const notes = notesHere(n), friends = friendsHere(n);
    const words = notes.length || friends.length ? await wordsOf(n) : [];
    if (turn !== sheet.markTurn) return;
    pg.querySelectorAll('.pdf-mark, .pdf-note-mark, .pdf-friend, .pdf-friend-mark').forEach((el) => el.remove());
    // Each word once, in its latest highlight's colour (where highlights overlap, no second colour shows through).
    const owner = new Map();
    for (const note of [...notes].sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0))) {
      for (let i = note.start.verse; i <= note.end.verse && i < words.length; i++) owner.set(i, note);
    }
    const idx = [...owner.keys()].sort((x, y) => x - y), boxes = [];
    for (let k = 0; k < idx.length;) {
      const note = owner.get(idx[k]); let e = k;
      while (e + 1 < idx.length && idx[e + 1] === idx[e] + 1 && owner.get(idx[e + 1]) === note) e++;
      for (const box of lineBoxes(words, idx[k], idx[e])) boxes.push({ ...box, note });
      k = e + 1;
    }
    for (const box of unoverlap(boxes)) pg.append(h('div', { class: 'pdf-mark', dataset: { c: box.note.color, note: box.note.id }, style: boxStyle(sheet, box) }));
    // A highlight with a note: the same pencil as in the Bible, just after its last word (a tap on it opens the note).
    const [cl, ct, cr, cb] = cropOf(sheet);
    for (const note of new Set(owner.values())) {
      if (!note.body) continue;
      const last = Math.max(...idx.filter((i) => owner.get(i) === note)), wd = words[last];
      if (!wd) continue;
      const size = (wd.h / (cb - ct)) * pg.clientHeight;
      pg.append(h('button', { class: 'mark mine pdf-note-mark', type: 'button', 'aria-label': 'Your note', title: 'Your note',
        style: `left:${((wd.x + wd.w - cl) / (cr - cl)) * 100}%;top:${((wd.y - ct) / (cb - ct)) * 100}%;font-size:${Math.max(9, size * 0.62)}px`,
        onclick: (e) => { e.stopPropagation(); noteViewer(note); } }, svg(ICONS.pencil)));
    }
    // Friends' notes: underlined in their colour, their initial after the last word (a tap shows their note), as in the Bible.
    const [fl, ft, fr, fb] = cropOf(sheet);
    for (const note of friends) {
      const last = Math.min(note.end.verse, words.length - 1);
      if (last < note.start.verse) continue;
      for (const box of lineBoxes(words, note.start.verse, last)) pg.append(h('div', { class: 'pdf-friend', dataset: { f: note.color }, style: boxStyle(sheet, box) }));
      const wd = words[last], size = (wd.h / (fb - ft)) * pg.clientHeight, name = dn(note.author);
      pg.append(h('button', { class: `mark f-${note.color} pdf-friend-mark`, type: 'button', 'aria-label': `Note from ${name}`, title: `Note from ${name}`,
        style: `left:${((wd.x + wd.w - fl) / (fr - fl)) * 100}%;top:${((wd.y - ft) / (fb - ft)) * 100}%;font-size:${Math.max(9, size * 0.62)}px`,
        onclick: (e) => { e.stopPropagation(); openSheet(() => [h('h2', {}, 'Notes here'), noteCard(note, { friend: true })], { label: 'Notes on this passage' }); } }, firstChar(name)));
    }
  };
  const noteAt = async (cx, cy) => {
    if (!bookId) return null;
    const i = await wordIndexAt(cx, cy);
    // (the one shown there: the latest)
    return i < 0 ? null : notesHere(at).filter((x) => i >= x.start.verse && i <= x.end.verse).sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0))[0] || null;
  };
  if (bookId) { onBookNotesChanged = () => sheets.forEach((sh) => { if (drawn.has(Number(sh.dataset.n))) paintMarks(sh).catch(() => {}); }); cleanups.push(() => { onBookNotesChanged = null; }); }
  // The selection: words a…b of the page shown, with handles to drag and the bubble (as in an EPUB).
  let sel = null; // { n, a, b, anchor }
  const clearSel = () => {
    sel = null;
    pages.querySelectorAll('.pdf-sel, .pdf-handle').forEach((el) => el.remove());
    document.querySelectorAll('.pdf-sel-bar').forEach((el) => el.remove());
  };
  // The handles stay the same two elements while the selection changes (moved, not made again), so a drag keeps hold
  // of the finger: as in an EPUB, a bar the height of the word with a knob above the start and below the end.
  const handles = { start: null, end: null };
  const handleFor = (role) => {
    let el = handles[role];
    if (el) return el;
    el = handles[role] = handleEl();
    el.classList.add('pdf-handle');
    el.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true }); // (not a press on the page)
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch { /* fine */ }
      // Where on the knob it was taken: the handle then follows the finger from there, not jumping to it.
      const bar = el.firstChild.getBoundingClientRect();
      grab = [e.clientX - (bar.left + bar.width / 2), e.clientY - (bar.top + bar.height / 2)];
      // The other end stays put; this one moves (whichever side of it the finger goes).
      if (role === 'start') sel = { ...sel, a: Math.max(sel.a, sel.b), b: Math.min(sel.a, sel.b) };
      else sel = { ...sel, a: Math.min(sel.a, sel.b), b: Math.max(sel.a, sel.b) };
      dragging = 'end'; byHandle = true;
      if (selBar) selBar.style.visibility = 'hidden';
    });
    el.addEventListener('pointermove', (e) => { if (dragging && el.hasPointerCapture?.(e.pointerId)) dragTo(e.clientX - grab[0], e.clientY - grab[1]); });
    const done = () => { byHandle = false; if (!dragging) return; dragging = null; grab = [0, 0]; paintSel(); };
    el.addEventListener('pointerup', done); el.addEventListener('pointercancel', done);
    return el;
  };
  let grab = [0, 0], byHandle = false; // (a handle being dragged: its own pointer events move it)
  // Draw the selection (its boxes and handles) — at once, from the page's words already read.
  const paintRange = (sheet, words) => {
    const pg = sheet.firstChild;
    pg.querySelectorAll('.pdf-sel').forEach((el) => el.remove());
    const a = Math.min(sel.a, sel.b), b = Math.max(sel.a, sel.b);
    for (const box of unoverlap(lineBoxes(words, a, b))) pg.append(h('div', { class: 'pdf-sel', style: boxStyle(sheet, box) }));
    const [cl, ct, cr, cb] = cropOf(sheet);
    for (const [role, i] of [['start', a], ['end', b]]) {
      const box = lineBoxes(words, i, i)[0], el = handleFor(role);
      const hgt = (box.h / (cb - ct)) * pg.clientHeight, top = ((box.y - ct) / (cb - ct)) * pg.clientHeight;
      layoutHandle(el, role, `${((role === 'end' ? box.x + box.w : box.x) - cl) / (cr - cl) * 100}%`, top, hgt);
      el.classList.add('pdf-handle');
      if (el.parentNode !== pg) pg.append(el);
    }
    return [a, b];
  };
  const paintSel = async (dict = false) => {
    if (selBar) selBar.style.visibility = '';
    if (!sel) { clearSel(); return; }
    const sheet = sheets[sel.n - 1], words = await wordsOf(sel.n);
    if (!sel) return;
    const [a, b] = paintRange(sheet, words);
    if (dragging) return; // (the bubble comes back when the handle is let go)
    // The same words still selected (the page moved): the bubble stays as it is (its dictionary open, say), just moved.
    const key = `${sel.n}:${a}:${b}`;
    if (selBar?.isConnected && selBar.dataset.key === key && !dict) { placeBar(); return; }
    document.querySelectorAll('.pdf-sel-bar').forEach((el) => el.remove());
    showSelBar(sheet, words, a, b, dict);
    selBar.dataset.key = key;
  };
  // The bubble: the EPUB's own (highlight colours, Note, Copy, Dictionary — the dictionary opening inside it).
  let selBar = null;
  const showSelBar = (sheet, words, a, b, dict = false) => {
    const quote = quoteOf(words, a, b).slice(0, 4000), tokens = words.slice(a, b + 1).map((wd) => wd.text);
    const draft = bookId ? (color) => ({ id: newId(), lib: bookId, chapter: sel.n - 1, start: { verse: a, word: 0 }, end: { verse: b, word: 0 }, color, quote, body: '',
      ...(printedOf(sel.n) != null ? { page: printedOf(sel.n) } : {}) }) : null;
    const bar = bookBubble({ draft, quote: () => quote, done: clearSel, noteFirstDone: true, tokens, place: placeBar, className: 'pdf-sel-bar' });
    selBar = bar;
    document.body.append(bar);
    placeBar();
    if (dict) bar.querySelector('.dict-btn').click();
  };
  // Just above the selected words (below them if there's no room), centred on them, kept on screen — as in an EPUB.
  const placeBar = () => {
    const bar = selBar;
    if (!bar?.isConnected || !sel) return;
    fitDictionary(bar);
    const boxes = [...(sheets[sel.n - 1]?.firstChild.querySelectorAll('.pdf-sel') || [])];
    if (!boxes.length) return;
    const a = boxes[0].getBoundingClientRect(), z = boxes.at(-1).getBoundingClientRect(), area = pages.getBoundingClientRect();
    const offscreen = z.bottom < area.top || a.top > area.bottom || z.right < area.left || a.left > area.right;
    bar.style.visibility = offscreen ? 'hidden' : '';
    if (offscreen) return;
    placeBubble(bar, a, z, area);
  };
  let dragging = null, dragAt = null, dragFrame = 0;
  // Dragging: the moving end follows the finger, redrawn once a frame (only when it reaches another word).
  const dragTo = (cx, cy) => {
    if (!sel || !dragging) return;
    dragAt = [cx, cy];
    if (dragFrame) return;
    dragFrame = requestAnimationFrame(async () => {
      dragFrame = 0;
      if (!sel || !dragging || !dragAt) return;
      const i = await wordIndexAt(dragAt[0], dragAt[1], true);
      if (i < 0 || !sel || i === sel.b) return;
      sel.b = i;
      paintRange(sheets[sel.n - 1], pageWords.get(sel.n) || await wordsOf(sel.n));
    });
  };
  const stopDrag = () => { if (!dragging || byHandle) return; dragging = null; paintSel(); };
  document.addEventListener('touchend', stopDrag); document.addEventListener('mouseup', stopDrag);
  const onDragTouch = (e) => { if (dragging) { e.preventDefault(); if (!byHandle) dragTo(e.touches[0].clientX, e.touches[0].clientY); } };
  const onDragMouse = (e) => { if (dragging) dragTo(e.clientX, e.clientY); };
  document.addEventListener('touchmove', onDragTouch, { passive: false });
  document.addEventListener('mousemove', onDragMouse);
  cleanups.push(() => { document.removeEventListener('touchend', stopDrag); document.removeEventListener('mouseup', stopDrag);
    document.removeEventListener('touchmove', onDragTouch); document.removeEventListener('mousemove', onDragMouse); });
  // A long press on a word selects it (keep the finger down and slide to select more); a double tap zooms.
  const selectAt = async (cx, cy) => {
    const i = await wordIndexAt(cx, cy);
    if (i < 0) return false;
    navigator.vibrate?.(10);
    sel = { n: at, a: i, b: i };
    paintSel();
    return true;
  };
  // A double tap at an edge (the same narrow strip as every page-turning tap) turns the page; anywhere else it zooms.
  const doubleTap = (x, y) => { const side = sideOfTap(pages, x); if (side) { clearSel(); turn(side); } else zoomAt(x, y); };
  // A double tap goes through the sizes — the whole page → 2× → 2.5× → the whole page — landing on the part where it was tapped.
  const zoomAt = (cx, cy) => {
    clearSel();
    clearTimeout(choosingTimer); choosing = false;
    const sheet = sheets[at - 1];
    if (!sheet) return;
    // (A double tap hides the bars and buttons, as any tap on the page but a single one in the middle does.)
    hideBarsToMove();
    if (zoom > 1 && enlargeBy === 'wider') { shrinkHere(); flashZoom(); return; }
    // The part at the new size with the spot tapped (from the whole page, or from 2× on to 2.5×).
    const pr = sheet.firstChild.getBoundingClientRect();
    const spot = [Math.min(1, Math.max(0, (cx - pr.left) / pr.width)), Math.min(1, Math.max(0, (cy - pr.top) / pr.height))];
    enlarged = true; enlargeBy = zoom > 1 ? 'wider' : 'double';
    enlargeHere(spot); flashZoom();
  };
  pages.addEventListener('scroll', () => { if (sel && pageAt() !== sel.n) clearSel(); }, { passive: true });
  cleanups.push(clearSel);
  // Enlarged, a tap at the top or bottom only moves the view a band up or down, in the same column (or side):
  // it stops at the page's top and bottom, and never changes the column or the page (the left and right taps do).
  const nudgeY = (dir) => {
    hideBarsToMove();
    const sheet = sheets[at - 1];
    const { ys } = partsOf(sheet);
    const x = sheet.scrollLeft, y = ys[Math.max(0, Math.min(ys.length - 1, nearest(ys, sheet.scrollTop) + dir))];
    if (Math.abs(y - sheet.scrollTop) < 2) return;
    markSeen(sheet, [x, sheet.scrollTop], [x, y]);
    sheet.scrollTo({ left: x, top: y, behavior: 'smooth' });
  };
  // Where a tap is: near a side (it moves across), else near the top or bottom (it moves down or up), else neither.
  const tapAction = (x, y) => {
    const side = sideOfTap(pages, x), v = endOfTap(pages, y);
    if (zoom <= 1) return side ? () => turn(side) : null; // full view: left and right turn the page; top and bottom do nothing
    // Enlarged, a corner goes to the part that way diagonally (if there's none, as a tap on that side does).
    if (side && v) return () => diagonal(side, v);
    // The right goes on through the page's parts in reading order (and on to the next page); the left goes back the same
    // way. The top and bottom only move up or down.
    if (side) return () => step(side);
    if (v) return () => nudgeY(v);
    return null;
  };
  const diagonal = (dx, dy) => {
    const sheet = sheets[at - 1];
    if (!sheet) return;
    const { xs, ys } = partsOf(sheet);
    const c = nearest(xs, sheet.scrollLeft) + dx, r = nearest(ys, sheet.scrollTop) + dy;
    // None that way: exactly as a tap on that side (right: the next part or page; left: the previous).
    if (c < 0 || c >= xs.length || r < 0 || r >= ys.length) { step(dx); return; }
    hideBarsToMove();
    markSeen(sheet, [sheet.scrollLeft, sheet.scrollTop], [xs[c], ys[r]]);
    sheet.scrollTo({ left: xs[c], top: ys[r], behavior: 'smooth' });
  };
  let settle = null;
  pages.addEventListener('scroll', () => { clearTimeout(settle); settle = setTimeout(show, 80); }, { passive: true });
  const turn = (dir) => {
    hideBarsToMove();
    // (The page it's going to is told at once — a reload during the slide still comes back to it.)
    turnBook(at - 1 + dir, doc.numPages, dir, (i) => { onPage?.(i + 1); pages.scrollTo({ left: i * pages.clientWidth, behavior: 'smooth' }); });
  };
  // Double-tap (or the Enlarge button) to zoom — no pinching; a single tap near a side turns the page (it waits a moment, for a double tap).
  let pinch = null, lastTap = 0, lastTapAt = [0, 0], tapTimer = null, down = null;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const mid = (t) => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2];
  pages.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) { clearTimeout(tapTimer); clearTimeout(longTimer); down = null; pinch = { d: dist(e.touches), z: zoom, mid: mid(e.touches) }; e.preventDefault(); return; }
    if (e.target.closest?.('.pdf-note-mark')) { down = null; return; } // (a note's pencil: its own tap)
    const t = e.touches[0]; down = { x: t.clientX, y: t.clientY, time: Date.now(), hadSel: !!sel };
    // Enlarged, one finger moves the page, all of it within reach: a stretch 7/8 of the screen wide (1.75 times half of it), and as tall
    // as the page's shape makes it (a page 3 wide and 4 tall: 4/3 of that), stands for the whole page — so the page moves
    // the same for the finger's every step either way, and stops at its edges. Each new touch starts from where it is.
    const sheet = sheets[at - 1];
    if (zoom > 1 && sheet) {
      const pg = sheet.firstChild, scale = pg.offsetWidth / (window.innerWidth * 0.875);
      down.pan = { sheet, scale, left: sheet.scrollLeft, top: sheet.scrollTop };
    }
    // A double tap (at the same spot): near a side, straight to the next (or previous) page; elsewhere, it zooms.
    if (Date.now() - lastTap < 300 && Math.hypot(t.clientX - lastTapAt[0], t.clientY - lastTapAt[1]) < 30) { clearTimeout(tapTimer); e.preventDefault(); doubleTap(t.clientX, t.clientY); lastTap = 0; down = null; return; }
    // A long press on a word selects it.
    clearTimeout(longTimer);
    const d = down;
    longTimer = setTimeout(async () => { if (down === d && await selectAt(d.x, d.y)) { d.long = true; } }, 500);
  }, { passive: false });
  // Two fingers move an enlarged page around as it is (spreading or pinching them doesn't zoom); one finger moves it over the whole page (above).
  let longTimer = null;
  pages.addEventListener('touchmove', (e) => {
    if (down && !pinch && e.touches.length === 1) {
      const t = e.touches[0];
      if (down.long) { e.preventDefault(); dragging = 'end'; dragTo(t.clientX, t.clientY); return; } // sliding after a long press selects more
      if (Math.hypot(t.clientX - down.x, t.clientY - down.y) > 10) clearTimeout(longTimer);
      const p = down.pan;
      if (p && (down.panning || Math.hypot(t.clientX - down.x, t.clientY - down.y) > 10)) {
        e.preventDefault();
        if (!down.panning) {
          down.panning = true; clearTimeout(tapTimer); hideBarsToMove();
          p.ox = down.x; p.oy = down.y; p.lock = undefined;
        }
        let dx = t.clientX - p.ox, dy = t.clientY - p.oy;
        // A move within a small angle of straight across (or down) moves the page only that way, so a finger's wobble
        // doesn't shake it; a clearly slanting one moves it both ways. Which it is shows once the finger has gone a
        // little way; till then, only the way it's mostly going.
        if (p.lock === undefined) {
          if (Math.hypot(dx, dy) < 28) { if (Math.abs(dx) >= Math.abs(dy)) dy = 0; else dx = 0; }
          else {
            const ang = Math.atan2(Math.abs(dy), Math.abs(dx)) * 180 / Math.PI;
            p.lock = ang < 25 ? 'x' : ang > 65 ? 'y' : null;
            // Both ways from here on: the way held still so far starts from where the page is (nothing jumps).
            if (p.lock === null) { if (Math.abs(dx) >= Math.abs(dy)) { p.top = p.sheet.scrollTop; p.oy = t.clientY; dy = 0; } else { p.left = p.sheet.scrollLeft; p.ox = t.clientX; dx = 0; } }
          }
        }
        // Going on clearly the other way too, the lock lets go (from where the page is, so nothing jumps).
        if (p.lock === 'x' && Math.abs(dy) > 40 && Math.abs(dy) > Math.abs(dx) * 0.6) { p.top = p.sheet.scrollTop; p.oy = t.clientY; dy = 0; p.lock = null; }
        if (p.lock === 'y' && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 0.6) { p.left = p.sheet.scrollLeft; p.ox = t.clientX; dx = 0; p.lock = null; }
        if (p.lock === 'x') dy = 0;
        if (p.lock === 'y') dx = 0;
        // (The page follows the finger, as when moving paper: finger right, the page goes right — the view, left.)
        p.sheet.scrollLeft = p.left - dx * p.scale; // (the browser stops it at the page's edges)
        p.sheet.scrollTop = p.top - dy * p.scale;
        return;
      }
    }
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const [cx, cy] = mid(e.touches);
    const sheet = sheets[at - 1];
    if (sheet && zoom > 1) { sheet.scrollLeft -= cx - pinch.mid[0]; sheet.scrollTop -= cy - pinch.mid[1]; }
    pinch.mid = [cx, cy];
  }, { passive: false });
  pages.addEventListener('touchend', (e) => {
    clearTimeout(longTimer);
    if (pinch) { if (e.touches.length < 2) { pinch = null; if (zoom <= 1) enlarged = false; showSize(); sharpen(); } return; }
    if (down?.long) { down = null; stopDrag(); return; } // (a long press: the selection stays, its bubble shown)
    const t = e.changedTouches[0];
    if (down?.panning) { down = null; return; } // (the view was moved: not a tap)
    if (!down || Date.now() - down.time > 350 || Math.hypot(t.clientX - down.x, t.clientY - down.y) > 10) { down = null; return; }
    const hadSel = down.hadSel;
    down = null; lastTap = Date.now(); lastTapAt = [t.clientX, t.clientY];
    // With text selected, a tap just clears it (as in an EPUB).
    if (hadSel) { clearSel(); return; }
    // A tap on a highlight opens its note; near an edge it moves; anywhere else it shows or hides the bars and buttons
    // (after a moment, for a double tap).
    const x = t.clientX, y = t.clientY;
    tapLater(x, y, 280);
  });
  // A single tap or click, once it's clear no second one is coming: on a highlight, its note; near an edge, a move;
  // anywhere else, the bars and buttons shown or hidden.
  function tapLater(x, y, wait) {
    clearTimeout(tapTimer);
    tapTimer = setTimeout(async () => { const n = await noteAt(x, y); if (n) noteViewer(n); else (tapAction(x, y) || toggleChrome)(); }, wait); // (a highlight: its note, as everywhere)
  }
  // A mouse: click a side to turn; double-click zooms. Keys: ← → turn the page.
  pages.addEventListener('click', (e) => {
    if (!(e.pointerType === 'mouse' || e.detail && !('ontouchstart' in window)) || e.detail !== 1) return;
    if (mouseSelected) { mouseSelected = false; return; } // (the end of a drag that selected words)
    if (sel) { clearSel(); return; }
    const x = e.clientX, y = e.clientY;
    tapLater(x, y, 250);
  });
  pages.addEventListener('dblclick', (e) => { if (!('ontouchstart' in window)) { clearTimeout(tapTimer); doubleTap(e.clientX, e.clientY); } });
  // With a mouse: press and drag across words to select them.
  let mouseSelected = false;
  pages.addEventListener('mousedown', async (e) => {
    if (e.button !== 0 || ('ontouchstart' in window)) return;
    const i = await wordIndexAt(e.clientX, e.clientY);
    if (i < 0) return;
    const sx = e.clientX, sy = e.clientY;
    let dragged = false;
    const move = (ev) => { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 6) { dragged = true; if (!sel) { sel = { n: at, a: i, b: i }; } dragging = 'end'; document.removeEventListener('mousemove', move); dragTo(ev.clientX, ev.clientY); } };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', () => { document.removeEventListener('mousemove', move); mouseSelected = dragged; }, { once: true });
  });
  pages.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false }); // (no pinch-zoom on a trackpad either)
  const onKey = (e) => {
    const d = e.key === 'ArrowRight' || e.key === 'PageDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'PageUp' ? -1 : 0;
    const v = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (d) (zoom > 1 ? step(d) : turn(d)); else if (v && zoom > 1) { e.preventDefault(); nudgeY(v); }
  };
  document.addEventListener('keydown', onKey); cleanups.push(() => document.removeEventListener('keydown', onKey));
  // Zoomed in, moving around the page: the newly shown part is drawn sharp once it settles.
  // (Moving around the page keeps the selection: its bubble follows.)
  let selMove = null;
  sheets.forEach((sh) => sh.addEventListener('scroll', () => { if (sel) { if (selBar) selBar.style.visibility = 'hidden'; clearTimeout(selMove); selMove = setTimeout(() => paintSel(), 150); } }, { passive: true }));
  pages.addEventListener('contextmenu', (e) => e.preventDefault()); // (a long press selects words, not the phone's own menu)
  sheets.forEach((sh) => sh.addEventListener('scroll', () => { if (zoom > 1) { clearTimeout(pages.panTimer); pages.panTimer = setTimeout(() => { sharpen(); updateHint(); }, 150); } }, { passive: true }));
  const onResize = () => { fitAll(); pages.scrollLeft = (at - 1) * pages.clientWidth; };
  addEventListener('resize', onResize); cleanups.push(() => removeEventListener('resize', onResize));
  requestAnimationFrame(() => { fitAll(); pages.scrollLeft = (at - 1) * pages.clientWidth; showSize(); showPageLine(); findPrinted(doc.numPages).then(() => findPrinted(at)).then(showPageLine); }); // (the last page's number: the whole book's, at once)
  // For the reader's menu.
  return {
    get trim() { return trim; },
    setTrim(on) {
      trim = !!on; opts.onTrim?.(trim);
      if (zoom > 1) shrinkHere();
      pages.querySelectorAll('.fp-detail').forEach((c) => c.remove());
      sheets.forEach((sh) => { fit(sh); placeCrop(sh); });
      requestAnimationFrame(() => { pages.scrollLeft = (at - 1) * pages.clientWidth; });
    },
    goTo(n) { const k = Math.max(1, Math.min(doc.numPages, n)); pages.scrollTo({ left: (k - 1) * pages.clientWidth }); },
    // Outline every word the app can select, on the pages drawn (to see what of a page is text and what isn't).
    get showText() { return showingText; },
    setShowText(on) { showingText = !!on; sheets.forEach((sh) => { if (drawn.has(Number(sh.dataset.n))) outlineText(sh); }); },
    // Go to a page by the number printed on it.
    goToLabel(text) { const n = indexOfLabel(text); if (n >= 1 && n <= doc.numPages) this.goTo(n); else toast('There is no such page.'); },
    get label() { return printedOf(at) ?? ''; },
    labelOf: (n) => printedOf(n),
    get labels() { let first = 1; while (first < doc.numPages && printedOf(first) == null) first++; return [labelOf(first), labelOf(doc.numPages)]; },
    pages: doc.numPages,
    doc,
  };
}
// A PDF's pages as printed, full screen, from a given page. menu: a button for the top bar; onClose: when it's closed.
function openPdfPages(title, doc, start = 1, { onPage = null, menu = null, actions = [], onClose = null, view = {}, onReady = null } = {}) {
  const cleanups = onClose ? [onClose] : [];
  const body = h('div', { class: 'fp-body' });
  const stopLoading = loading(); // (until its pages show, or it's closed)
  cleanups.push(stopLoading);
  fullScreenView({ title, titleClass: 'lib-title', menu, actions, body, cleanups });
  previewPdf(doc, body, cleanups, start, onPage, view).then((ctl) => onReady?.(ctl)).catch(() => body.replaceChildren(h('p', { class: 'error' }, "This PDF couldn't be shown."))).finally(stopLoading);
}
// One voice message plays at a time.
let playingVoice = null;
// A file in a message: a picture or a video shown in place, a voice message to play, or a file to download.
function chatFileView(f) {
  const url = chatFileUrl(f);
  // Files are kept for a month after they're sent. A book's card keeps its title and author, marked expired (its cover is
  // deleted with it; the book itself stays on any shelf it was put on).
  if (f.expired && isEpubFile(f) && f.book?.title) {
    return h('div', { class: 'chat-file chat-book expired' }, h('span', { class: 'chat-book-cover blank' }, svg(ICONS.books)),
      h('span', { class: 'chat-file-main' }, h('span', { class: 'file-name book-title' }, cleanBookTitle(f.book.title || '') || cleanBookName(f.name)),
        f.book.author ? h('span', { class: 'chat-book-author dname' }, f.book.author) : null,
        h('span', { class: 'chat-file-size' }, tr('Expired (files are kept for 30 days)'))));
  }
  if (f.expired) return h('div', { class: 'chat-file expired' }, h('span', { class: 'chat-file-icon' }, svg(f.kind === 'image' ? ICONS.image : f.kind === 'video' ? ICONS.video : f.kind === 'audio' ? ICONS.mic : ICONS.file)),
    h('span', { class: 'chat-file-main' }, f.kind === 'file' ? h('span', { class: 'file-name' }, f.name) : h('span', {}, f.kind === 'image' ? 'Photo' : f.kind === 'video' ? 'Video' : 'Voice message'),
      h('span', { class: 'chat-file-size' }, 'Expired (files are kept for 30 days)')));
  if (f.kind === 'image') return h('img', { class: 'chat-img', src: url, alt: f.name, loading: 'lazy', onclick: () => previewChatFile(f) });
  if (f.kind === 'video') return h('video', { class: 'chat-video', src: `${url}#t=0.1`, controls: true, playsinline: true, preload: 'metadata' });
  if (f.kind === 'audio') {
    const audio = new Audio(); audio.preload = 'none'; audio.src = url;
    const icon = h('span', { class: 'voice-icon' }, svg(ICONS.play));
    const len = h('span', { class: 'voice-len' }, f.duration ? clock(f.duration) : '');
    const btn = h('button', { class: 'voice-msg', type: 'button', 'aria-label': 'Play voice message', style: `width:${Math.round(Math.min(110 + (f.duration || 10) * 2.4, 240))}px`,
      onclick: () => {
        if (!audio.paused) return audio.pause();
        if (playingVoice && playingVoice !== audio) playingVoice.pause();
        playingVoice = audio; audio.currentTime = 0; audio.play().catch(() => toast("Couldn't play this voice message."));
      } }, icon, len);
    const show = (on) => { icon.replaceChildren(svg(on ? ICONS.pause : ICONS.play)); btn.classList.toggle('playing', on); };
    // (The chat's mini player follows it while it's out of sight.)
    audio.onplay = () => { show(true); btn.dispatchEvent(new CustomEvent('chatmedia', { bubbles: true, detail: audio })); };
    audio.onpause = audio.onended = () => show(false);
    audio.ontimeupdate = () => { if (audio.duration && isFinite(audio.duration)) len.textContent = clock(audio.duration - audio.currentTime); };
    audio.onended = () => { show(false); len.textContent = f.duration ? clock(f.duration) : ''; };
    return btn;
  }
  // A book: its cover, title and author.
  if (isEpubFile(f)) {
    return h('a', { class: 'chat-file chat-book', href: url, onclick: (e) => { e.preventDefault(); previewChatFile(f); } },
      f.book?.cover ? h('img', { class: 'chat-book-cover', src: chatFileUrl({ id: f.book.cover }), alt: '', loading: 'lazy' })
        : h('span', { class: 'chat-book-cover blank' }, svg(ICONS.books)),
      h('span', { class: 'chat-file-main' }, h('span', { class: 'file-name book-title' }, cleanBookTitle(f.book?.title || '') || cleanBookName(f.name).replace(/\.(epub|mobi|azw3?)$/i, '')),
        f.book?.author ? h('span', { class: 'chat-book-author dname' }, f.book.author) : null,
        h('span', { class: 'chat-file-size' }, `${f.type === 'application/x-mobipocket-ebook' || /\.(mobi|azw3?)$/i.test(f.name || '') ? 'MOBI' : 'EPUB'} · ${fileSize(f.size)}`)));
  }
  return h('a', { class: 'chat-file', href: url, onclick: (e) => { e.preventDefault(); previewChatFile(f); } },
    h('span', { class: 'chat-file-icon' }, svg(ICONS.file)),
    h('span', { class: 'chat-file-main' }, h('span', { class: 'file-name' }, isBookName(f.name) ? cleanBookName(f.name) : f.name), h('span', { class: 'chat-file-size' }, fileSize(f.size))));
}
// Record up to a minute of video (with sound) or voice, then send it or record again.
function recordSheet(mode, onSend) {
  const isVideo = mode === 'video', LIMIT = 60;
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return toast("This browser can't record here.");
  const pick = (list) => list.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
  const mime = isVideo ? pick(['video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'])
    : pick(['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']);
  let stream = null, rec = null, chunks = [], ticker = null, started = 0, secs = 0, blob = null, reviewUrl = null, facing = 'user';
  const live = h('video', { class: 'rec-live', autoplay: true, muted: true, playsinline: true, hidden: !isVideo });
  live.muted = true;
  const review = h(isVideo ? 'video' : 'audio', { class: isVideo ? 'rec-live' : 'rec-audio', controls: true, playsinline: true, hidden: true });
  const time = h('div', { class: 'rec-clock' }, `0:00 / ${clock(LIMIT)}`);
  const dot = h('span', { class: 'rec-dot' });
  const recBtn = h('button', { class: 'rec-btn', type: 'button', 'aria-label': 'Record', title: 'Record' }, dot);
  const flipBtn = isVideo ? h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Switch camera', title: 'Switch camera', onclick: async () => {
    facing = facing === 'user' ? 'environment' : 'user'; await openDevice();
  } }, svg(ICONS.flipCamera)) : null;
  const retakeBtn = h('button', { class: 'text-btn', type: 'button', hidden: true }, 'Record again');
  const sendBtn = h('button', { class: 'filled-btn', type: 'button', hidden: true }, 'Send');
  const hint = h('p', { class: 'rec-hint' }, isVideo ? 'Tap the red button to record (up to 1 minute).' : 'Tap the red button to record a voice message (up to 1 minute).');
  const stopDevice = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; };
  async function openDevice() {
    stopDevice();
    try {
      stream = await navigator.mediaDevices.getUserMedia(isVideo ? { audio: true, video: { facingMode: facing, width: { ideal: 720 }, height: { ideal: 720 } } } : { audio: true });
    } catch (e) {
      hint.textContent = tr(e?.name === 'NotAllowedError' ? `Allow the ${isVideo ? 'camera and microphone' : 'microphone'} for this site to record.` : "Couldn't start recording on this device.");
      recBtn.disabled = true; return;
    }
    if (isVideo) { live.srcObject = stream; live.classList.toggle('mirror', facing === 'user'); live.play?.().catch(() => {}); }
  }
  const stop = () => { if (rec && rec.state !== 'inactive') rec.stop(); };
  const tick = () => { secs = (Date.now() - started) / 1000; time.textContent = `${clock(secs)} / ${clock(LIMIT)}`; if (secs >= LIMIT) stop(); };
  recBtn.addEventListener('click', () => {
    if (rec && rec.state === 'recording') return stop();
    if (!stream) return;
    chunks = [];
    try { rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 64000, ...(isVideo ? { videoBitsPerSecond: 1200000 } : {}) }); }
    catch { rec = new MediaRecorder(stream); }
    rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
    rec.onstop = () => {
      clearInterval(ticker); recBtn.classList.remove('on'); recBtn.hidden = true; flipBtn && (flipBtn.hidden = true);
      blob = new Blob(chunks, { type: (rec.mimeType || mime || (isVideo ? 'video/webm' : 'audio/webm')).split(';')[0] });
      stopDevice(); live.hidden = true;
      if (reviewUrl) URL.revokeObjectURL(reviewUrl);
      reviewUrl = URL.createObjectURL(blob); review.src = reviewUrl; review.hidden = false;
      retakeBtn.hidden = false; sendBtn.hidden = false;
      hint.textContent = tr('Play it back, then send it or record again.');
    };
    rec.start(1000); started = Date.now(); secs = 0; ticker = setInterval(tick, 200);
    recBtn.classList.add('on'); recBtn.setAttribute('aria-label', tr('Stop')); hint.textContent = tr('Recording… tap again to stop.');
  });
  let close = null;
  retakeBtn.addEventListener('click', async () => {
    review.pause?.(); review.hidden = true; retakeBtn.hidden = true; sendBtn.hidden = true; recBtn.hidden = false; flipBtn && (flipBtn.hidden = false);
    live.hidden = !isVideo; time.textContent = `0:00 / ${clock(LIMIT)}`; recBtn.setAttribute('aria-label', tr('Record'));
    hint.textContent = tr(isVideo ? 'Tap the red button to record (up to 1 minute).' : 'Tap the red button to record a voice message (up to 1 minute).');
    await openDevice();
  });
  sendBtn.addEventListener('click', () => {
    const ext = /mp4/.test(blob.type) ? (isVideo ? 'mp4' : 'm4a') : /ogg/.test(blob.type) ? 'ogg' : 'webm';
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    const b = blob, d = Math.max(1, Math.round(secs * 10) / 10);
    close(); onSend(new File([b], `${isVideo ? 'video' : 'voice'}-${stamp}.${ext}`, { type: b.type }), d);
  });
  close = openSheet(() => [
    h('h2', {}, isVideo ? 'Record video' : 'Voice message'),
    h('div', { class: isVideo ? 'rec-stage' : 'rec-stage voice' }, live, review, isVideo ? null : h('span', { class: 'rec-mic' }, svg(ICONS.mic))),
    hint,
    h('div', { class: 'rec-controls' }, h('span', { class: 'rec-side' }, flipBtn), h('div', { class: 'rec-center' }, time, recBtn), h('span', { class: 'rec-side' })),
    h('div', { class: 'sheet-actions' }, retakeBtn, h('span', { class: 'spacer' }), sendBtn),
  ], { label: isVideo ? 'Record video' : 'Voice message', onClose: () => { clearInterval(ticker); if (rec && rec.state !== 'inactive') { rec.onstop = null; rec.stop(); } stopDevice(); if (reviewUrl) URL.revokeObjectURL(reviewUrl); } });
  openDevice();
}

/* Files being sent in chat. They're kept here, not on the chat page, so they carry on when you leave the chat
   (two at a time); the open chat shows its own, and a file that finishes while you're elsewhere says so. */
const chatUploads = []; // { key, name, bar, row, cancelled, abort }
let uploadsView = null; // the open chat page: { key, el, onSent(message) }
const chatKeyOf = (chat) => `${chat.kind}:${chat.id}`;
let uploadSlots = 2; const uploadWaiting = [];
const uploadTurn = () => (uploadSlots > 0 ? (uploadSlots--, Promise.resolve()) : new Promise((r) => uploadWaiting.push(r)));
const uploadDone = () => { const next = uploadWaiting.shift(); if (next) next(); else uploadSlots++; };
let uploadWake = null;
async function keepAwakeWhileUploading() {
  // The screen stays on while files are being sent (a phone may pause a page whose screen has gone off).
  if (chatUploads.length && !uploadWake) uploadWake = await navigator.wakeLock?.request('screen').catch(() => null) || null;
  if (!chatUploads.length && uploadWake) { uploadWake.release().catch(() => {}); uploadWake = null; }
  if (!chatUploads.length) document.dispatchEvent(new Event('uploads-done')); // (an app update waiting to load can now)
}
addEventListener('beforeunload', (e) => { if (chatUploads.length) { e.preventDefault(); e.returnValue = ''; } });
// A file being sent, shown (name, progress bar, ✕) wherever its `key` is open: a chat ('friend:3'), or 'shelf'.
// j.view(): another copy of its row (e.g. inside the screen that started it), kept in step with the first.
function trackUpload(key, name) {
  const j = { key, name, cancelled: false, abort: null, bars: [], rows: [], progress: 0 };
  j.view = () => {
    const bar = h('span', { class: 'upload-bar', style: `width:${Math.round(j.progress * 100)}%` });
    const row = h('div', { class: 'chat-upload' },
      h('span', { class: 'chat-upload-main' }, h('span', { class: 'file-name' }, name), h('span', { class: 'upload-track' }, bar)),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Cancel', title: 'Cancel', onclick: () => { j.cancelled = true; j.abort?.(); j.remove(); } }, svg(ICONS.close)));
    j.bars.push(bar); j.rows.push(row);
    return row;
  };
  j.row = j.view();
  j.setProgress = (p) => { j.progress = Math.max(0, Math.min(1, p)); for (const b of j.bars) b.style.width = `${Math.round(j.progress * 100)}%`; };
  j.remove = () => { const i = chatUploads.indexOf(j); if (i >= 0) chatUploads.splice(i, 1); j.rows.forEach((r) => r.remove()); keepAwakeWhileUploading(); liftToasts(); };
  chatUploads.push(j); drawUploads(); keepAwakeWhileUploading();
  return j;
}
function drawUploads() {
  const v = uploadsView;
  if (v?.el.isConnected) v.el.replaceChildren(...chatUploads.filter((j) => j.key === v.key).map((j) => j.row));
  liftToasts();
}
// Messages appear above the rows of files being sent at the bottom of the screen, not over them.
function liftToasts() {
  const dock = document.querySelector('.uploads-dock');
  document.documentElement.style.setProperty('--dock-h', `${dock?.isConnected ? dock.offsetHeight : 0}px`);
}
async function uploadToChat(chat, file, duration = null) {
  if (file.size > MAX_CHAT_FILE) return toast(`${file.name}: ${tr('too large (100 MB at most)')}`);
  if (!file.size) return toast(`${file.name}: ${tr('empty file')}`);
  // A book's file name keeps just its title, author and year (no download-site tags, ISBNs, file codes…).
  if (isBookName(file.name)) file = new File([file], cleanBookName(file.name), { type: file.type });
  // The same file already on its way to this chat isn't sent again.
  const sig = `${chatKeyOf(chat)}|${file.name}|${file.size}`;
  if (chatUploads.some((x) => x.sig === sig || (x.key === chatKeyOf(chat) && x.name === file.name && swOrphans.has(x.jobId)))) {
    return toast(LANG === 'zh' ? `“${file.name}”已在发送中` : `“${file.name}” is already being sent`);
  }
  const j = trackUpload(chatKeyOf(chat), file.name), remove = j.remove;
  j.sig = sig;
  await uploadTurn();
  try {
    if (j.cancelled) return;
    let extra = {};
    // (Read once: a phone may not let a file from the cloud be read twice.)
    if (isEpubFile(file)) {
      try { const bytes = await file.arrayBuffer(); file = new File([bytes], file.name, { type: /\.(mobi|azw3?)$/i.test(file.name) ? 'application/x-mobipocket-ebook' : 'application/epub+zip' }); extra = await chatBookDetails(bytes); }
      catch { /* sent as a plain file */ }
    }
    if (j.cancelled) return;
    const job = uploadChatFile(file, { name: file.name, duration, extra, onProgress: j.setProgress, sendTo: chat });
    j.abort = job.abort;
    const done = await job.promise;
    const m = done.message || await sendToChat(chat, { file: { id: done.file.id } });
    if (m) {
      if (uploadsView?.key === j.key && uploadsView.el.isConnected) uploadsView.onSent(m);
      notifyTop({ title: j.name, body: LANG === 'zh' ? `已发送给${chat.name}` : `Sent to ${chat.name}`, icon: ICONS.send,
        onTap: () => { if (!(state.tab === 'chat' && state.chat && chatKeyOf(state.chat) === j.key)) openChatPage(chat); } });
    }
  } catch (e) { if (!e.cancelled && !j.cancelled) toast(`${j.name}: ${e.message}`); }
  finally { uploadDone(); remove(); }
}

// One conversation: header, messages (with date separators and, in groups, who wrote each), and a box to write.
let chatPoll = null;
async function renderChatPage() {
  const chat = state.chat;
  if (!chat) { state.tab = 'friends'; return render(); }
  clearInterval(chatPoll);
  const list = h('div', { class: 'chat-msgs', 'aria-live': 'polite' }, h('p', { class: 'empty-inline' }, 'Loading…'));
  const sub = h('div', { class: 'chat-sub' }, chat.kind === 'group' ? `${chat.members || ''} ${tr('members')}` : chat.user ? `@${chat.user.username}` : '');
  const input = h('textarea', { class: 'chat-input', rows: 1, maxlength: 2000, placeholder: 'Say something…',
    oninput: () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 140)}px`; } });
  // What's typed and not sent yet is kept (per chat), so leaving, a reload or a new version of the app doesn't lose it.
  const draftKey = `draft.${uid()}.${chatKeyOf(chat)}`;
  input.value = state.chatDraft || store.get(draftKey, '') || ''; state.chatDraft = '';
  input.addEventListener('input', () => { if (!editing) { if (input.value.trim()) store.set(draftKey, input.value); else store.del(draftKey); } });
  // A verse waiting to be sent, with a comment if one is written.
  let attached = state.chatAttach || null; state.chatAttach = null;
  const attachBox = h('div', { class: 'chat-attach' });
  const showAttach = () => {
    attachBox.hidden = !attached;
    input.placeholder = tr(attached ? 'Add a comment (optional)' : 'Say something…');
    if (!attached) return attachBox.replaceChildren();
    attachBox.replaceChildren(
      h('div', { class: 'chat-attach-main' },
        h('div', { class: 'chat-attach-head' }, `${tr(isBookRef(attached) ? 'Shared passage' : 'Shared verse')} · ${verseRef(attached)}${attached.label ? ` · ${[attached.label, attached.alt?.label].filter(Boolean).join(' + ')}` : ''}`),
        h('div', { class: 'chat-attach-text' }, attached.text)),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Remove', title: 'Remove', onclick: () => { attached = null; showAttach(); } }, svg(ICONS.close)));
  };
  // While a video or a voice message / audio file in the chat is playing and scrolled partly or wholly out of sight,
  // a small player stays at the bottom of the messages: play/pause, a progress bar to drag, the time, a button back
  // to it in the chat, and ×. `video` is the playing media; `anchor` is where it is in the chat.
  const mini = (() => {
    let video = null, anchor = null, seeking = false;
    const playBtn = h('button', { class: 'icon-btn mini-play', type: 'button', 'aria-label': 'Play', title: 'Play', onclick: () => { if (!video) return; if (video.paused) video.play().catch(() => {}); else video.pause(); } }, svg(ICONS.play));
    const time = h('span', { class: 'mini-time' }, '0:00 / 0:00');
    const seek = h('input', { class: 'mini-seek', type: 'range', min: 0, max: 1000, value: 0, step: 1, 'aria-label': 'Progress' });
    const showBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Show in chat', title: 'Show in chat', onclick: () => anchor?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, svg(ICONS.video));
    const el = h('div', { class: 'mini-player', hidden: true },
      playBtn, h('div', { class: 'mini-mid' }, seek, time),
      showBtn,
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', title: 'Close', onclick: () => { video?.pause(); set(null); } }, svg(ICONS.close)));
    const dur = () => (video && isFinite(video.duration) ? video.duration : 0);
    const paint = () => {
      if (!video) return;
      playBtn.replaceChildren(svg(video.paused ? ICONS.play : ICONS.pause));
      playBtn.setAttribute('aria-label', tr(video.paused ? 'Play' : 'Pause'));
      if (!seeking) seek.value = dur() ? Math.round((video.currentTime / dur()) * 1000) : 0;
      time.textContent = `${clock(video.currentTime)} / ${clock(dur())}`;
    };
    // Shown only while the video isn't fully in view (and is still in the chat).
    const check = () => {
      if (anchor && !anchor.isConnected) return set(null);
      if (!video) { el.hidden = true; return; }
      const v = anchor.getBoundingClientRect(), l = list.getBoundingClientRect();
      const out = v.top < l.top || v.bottom > l.bottom - (el.hidden ? 0 : el.offsetHeight);
      if (el.hidden === out) { el.hidden = !out; paint(); }
    };
    const events = ['play', 'pause', 'timeupdate', 'durationchange', 'loadedmetadata'];
    function set(v, at = v) {
      if (video === v) return;
      anchor = v ? at : null;
      showBtn.replaceChildren(svg(v instanceof HTMLVideoElement ? ICONS.video : ICONS.mic));
      if (video) for (const e of events) video.removeEventListener(e, paint);
      video?.removeEventListener('ended', onEnded);
      video = v;
      if (video) { for (const e of events) video.addEventListener(e, paint); video.addEventListener('ended', onEnded); }
      el.hidden = true; check();
    }
    const onEnded = () => set(null);
    seek.addEventListener('input', () => { seeking = true; if (dur()) time.textContent = `${clock((seek.value / 1000) * dur())} / ${clock(dur())}`; });
    seek.addEventListener('change', () => { if (video && dur()) video.currentTime = (seek.value / 1000) * dur(); seeking = false; });
    // The last chat video to start playing is the one the player follows.
    list.addEventListener('play', (e) => { if (e.target.matches?.('.chat-video')) set(e.target); }, true);
    list.addEventListener('chatmedia', (e) => set(e.detail, e.target));
    list.addEventListener('scroll', () => check(), { passive: true });
    addEventListener('resize', check);
    return { el, check };
  })();
  list.append(mini.el);
  // A book I sent before books got cards: read its title, author and cover once, and show it as a book.
  const repairing = new Set();
  function fileWithRepair(m) {
    const el = chatFileView(m.file);
    const f = m.file;
    if (m.mine && isEpubFile(f) && (!f.book || f.book.bible === undefined) && !f.expired && !repairing.has(f.id)) {
      repairing.add(f.id);
      (async () => {
        const res = await fetch(chatFileUrl(f)); if (!res.ok) return;
        const details = await chatBookDetails(await res.arrayBuffer());
        const { file } = await api('PUT', `/api/chat-files/${f.id}/book`, details);
        for (const x of shown) if (x.file?.id === f.id) x.file = file;
        if (el.isConnected) el.replaceWith(chatFileView(file));
      })().catch(() => {});
    }
    return el;
  }
  let shown = [];
  const sigOf = (m) => `${m.id}:${m.editedAt || ''}:${m.deleted ? 1 : 0}`;
  // New messages are added below the ones shown (so a video or voice message that's playing keeps playing);
  // the whole list is drawn again only when one shown has changed (edited or deleted).
  const draw = (messages) => {
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    const grows = shown.length && messages.length > shown.length && shown.every((m, i) => sigOf(m) === sigOf(messages[i]));
    const from = grows ? shown.length : 0;
    shown = messages;
    const kids = [];
    let prev = from ? messages[from - 1] : null;
    for (const m of messages.slice(from)) {
      if (!prev || m.createdAt - prev.createdAt > 30 * 60000 || new Date(m.createdAt).toDateString() !== new Date(prev.createdAt).toDateString()) {
        const t = new Date(m.createdAt);
        const today = t.toDateString() === new Date().toDateString();
        kids.push(h('div', { class: 'chat-day' }, `${today ? (LANG === 'zh' ? '今天' : 'Today') : chatTime(m.createdAt)} ${t.toLocaleTimeString(LANG === 'zh' ? 'zh-CN' : undefined, { hour: '2-digit', minute: '2-digit', hour12: false })}`));
      }
      // A shared verse first, then any words with it (a shared note's text).
      const content = m.deleted ? [h('div', { class: 'bubble-text deleted' }, tr('This message was deleted'))]
        : [(() => { // forwarded: from whom; a tap goes to the original when it's in this chat
            const { fwd } = splitQuote(m.body);
            if (!fwd) return null;
            const here = fwd.conv && fwd.conv === convKey(chat) && fwd.id != null;
            return h('div', { class: `bubble-fwd${here ? ' link' : ''}`, onclick: here ? (e) => { e.stopPropagation(); goToMessage(fwd.id); } : null },
              svg(ICONS.forward), h('span', {}, LANG === 'zh' ? `转发自 ${fwd.from}` : `Forwarded from ${fwd.from}`));
          })(),
          splitQuote(m.body).quote ? (() => { // a quote: a tap goes to the message quoted
            const { quote, qid } = splitQuote(m.body);
            return h('div', { class: 'bubble-quote link', onclick: (e) => { e.stopPropagation(); goToMessage(qid, quote.replace(/^[^:]{1,60}:\s*/, '')); } }, quote);
          })() : null,
          m.ref ? verseCard(m.ref) : null, splitQuote(m.body).rest.trim() ? h('div', { class: 'bubble-text note-body' }, ...linkified(splitQuote(m.body).rest)) : null,
          m.file ? fileWithRepair(m) : null,
          m.file && !m.file.expired && m.file.expiresAt ? expiryLine(m.file, 'file-expiry') : null,
          ...videoEmbeds(m.body), m.editedAt ? h('span', { class: 'edited-mark' }, tr('Edited')) : null].filter(Boolean);
      // A picture or video on its own fills the bubble.
      const bubbleClass = m.file && !m.file.expired && !m.deleted && !m.ref && !splitQuote(m.body).rest.trim() && ['image', 'video'].includes(m.file.kind) ? 'chat-bubble media' : 'chat-bubble';
      const tint = `--bubble:${avatarColor(m.mine ? dn(state.auth?.user) : dn(m.from || chat.user))}`; // (the colour of the writer's circle)
      if (m.mine) {
        const bubble = h('div', { class: bubbleClass, style: tint }, ...content);
        if (!m.deleted) messageActions(bubble, m);
        kids.push(h('div', { class: 'chat-line mine', dataset: { id: m.id } }, bubble));
      }
      else {
        const from = m.from || chat.user;
        kids.push(h('div', { class: 'chat-line', dataset: { id: m.id } }, from ? avatar(from) : h('span', { class: 'avatar' }, '?'),
          h('div', { class: 'chat-col' }, chat.kind === 'group' ? h('div', { class: 'chat-from' }, from ? dn(from) : '—') : null,
            (() => { const bubble = h('div', { class: bubbleClass, style: tint }, ...content); if (!m.deleted) messageActions(bubble, m); return bubble; })())));
      }
      prev = m;
    }
    if (grows) mini.el.before(...kids);
    else { list.replaceChildren(...(kids.length ? kids : [h('p', { class: 'empty-inline' }, 'No messages yet.')]), mini.el); mini.check(); }
    if (atBottom || !shown.length || list.dataset.first !== '1') { list.scrollTop = list.scrollHeight; list.dataset.first = '1'; }
  };
  const path = chat.kind === 'group' ? `/api/groups/${chat.id}/messages` : `/api/messages/${chat.id}`;
  const load = async () => {
    try {
      const { messages } = await api('GET', path);
      if (state.tab !== 'chat' || state.chat !== chat) return clearInterval(chatPoll);
      const sig = (list) => list.map(sigOf).join(',');
      if (sig(messages) !== sig(shown)) draw(messages);
    } catch (e) { if (!shown.length) list.replaceChildren(h('p', { class: 'error' }, e instanceof OfflineError ? "You're offline. Try again when connected." : e.message)); }
  };
  // Editing one of my messages: the box holds its text; Send saves it.
  let editing = null;
  const editBar = h('div', { class: 'chat-attach edit-bar', hidden: true });
  const stopEditing = () => { editing = null; editBar.hidden = true; input.value = ''; input.style.height = ''; showAttach(); };
  // Quoting a message: shown above the box; sent as a first line "> Name: words".
  let quoting = null, quotingId = null;
  const quoteBar = h('div', { class: 'chat-attach quote-bar', hidden: true });
  const stopQuoting = () => { quoting = null; quotingId = null; quoteBar.hidden = true; quoteBar.replaceChildren(); };
  const plainText = (m) => [m.ref ? `${verseRef(m.ref)} ${m.ref.text || ''}${m.ref.alt?.text ? `\n${m.ref.alt.text}` : ''}` : '', splitQuote(m.body).rest, m.file ? fileLabel(m.file) : ''].filter((x) => x.trim()).join('\n');
  const whoWrote = (m) => dn(m.mine ? state.auth?.user : m.from || chat.user);
  function startEdit(m) {
    stopQuoting();
    editing = m;
    editBar.hidden = false;
    const { rest } = splitQuote(m.body);
    editBar.replaceChildren(h('div', { class: 'chat-attach-main' }, h('div', { class: 'chat-attach-head' }, tr('Edit message')), h('div', { class: 'chat-attach-text' }, rest)),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Cancel', title: 'Cancel', onclick: stopEditing }, svg(ICONS.close)));
    input.value = rest.trim(); input.placeholder = ''; input.focus();
    input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 140)}px`;
  }
  function startQuote(m) {
    if (editing) stopEditing();
    const words = plainText(m).replace(/\s+/g, ' ').trim();
    quoting = `${whoWrote(m)}: ${words.length > 80 ? `${words.slice(0, 80)}…` : words}`;
    quotingId = m.id;
    quoteBar.hidden = false;
    quoteBar.replaceChildren(h('div', { class: 'chat-attach-main' }, h('div', { class: 'chat-attach-text' }, quoting)),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Cancel', title: 'Cancel', onclick: stopQuoting }, svg(ICONS.close)));
    input.focus();
  }
  // Forward a message to a chat, with words of your own after it if you like. It says where it came from (the first
  // place it was sent, when it was already forwarded) and who wrote it.
  async function forward(m) {
    await refreshChats();
    const chats = state.chats?.chats || [];
    const { fwd, rest } = splitQuote(m.body);
    const source = fwd?.conv ? fwd : { conv: convKey(chat), id: m.id, from: whoWrote(m) };
    const body = `\u21aa [${source.conv}#${source.id}] ${String(source.from).replace(/\n/g, ' ').slice(0, 100)}\n${rest.trim()}`;
    const note = h('textarea', { class: 'forward-note', placeholder: tr('Add a message (optional)'), maxlength: 4000, rows: 2 });
    openSheet((close) => [
      h('h2', {}, 'Forward to'),
      h('label', { class: 'field' }, note),
      chats.length ? h('div', { class: 'chat-rows' }, ...chats.map((x) => h('button', { class: 'chat-row', type: 'button', onclick: async () => {
        const extra = note.value.trim();
        close();
        if (await sendToChat(x, { body, ...(m.ref ? { ref: m.ref } : {}), ...(m.file && !m.file.expired ? { file: { id: m.file.id } } : {}) })) {
          if (extra) await sendToChat(x, { body: extra });
          toast(`Sent to ${x.name}`);
          if (x.kind === chat.kind && x.id === chat.id) load();
        }
      } }, x.kind === 'group' ? avatar(null, x.name) : avatar(x.user), h('div', { class: 'chat-main' }, h('div', { class: 'chat-name' }, x.name)))))
        : h('p', { class: 'empty-inline' }, 'No chats yet. Add a friend in Chat first.'),
    ], { label: 'Forward to' });
  }
  // Go to a message in this chat (from a quote of it, or a forward of it): scrolled into view and flashed. By its id;
  // for an older quote (without one), by its words.
  function goToMessage(id, words = '') {
    let line = id != null ? list.querySelector(`.chat-line[data-id="${id}"]`) : null;
    if (!line && words) {
      const want = words.replace(/…$/, '').replace(/\s+/g, ' ').trim();
      const m = shown.find((x) => !x.deleted && want && plainText(x).replace(/\s+/g, ' ').trim().startsWith(want));
      if (m) line = list.querySelector(`.chat-line[data-id="${m.id}"]`);
    }
    if (!line) { toast('The original message isn’t in this chat any more.'); return; }
    line.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const b = line.querySelector('.chat-bubble');
    b?.classList.remove('flash'); void b?.offsetWidth; b?.classList.add('flash');
  }
  async function removeMessage(m) {
    if (!await confirmSheet({ title: 'Delete this message?', message: tr('Everyone in the chat will see “This message was deleted”.') })) return;
    try {
      await api('DELETE', `/api/${chat.kind === 'group' ? 'group' : 'dm'}-messages/${m.id}`);
      draw(shown.map((x) => (x.id === m.id ? { ...x, deleted: true, body: '', ref: null } : x)));
    } catch (e) { toast(e.message); }
  }
  // The menu for a message: a dark bar of buttons just above it (below it when there's no room), as in WeChat.
  // at: the point touched ({x, y}); the menu's pointer aims at it. Without one, at the middle of the message's top.
  function messageMenu(bubble, m, at = null) {
    closeMenu();
    // (In the usual order: copy, quote, forward, edit; what can be done with a file; delete last.)
    const items = [
      m.file && !m.ref && !splitQuote(m.body).rest.trim() ? null : { label: 'Copy', icon: ICONS.copy, run: async () => {
        await copyText(plainText(m));
      } },
      { label: 'Quote', icon: ICONS.quote, run: () => startQuote(m) },
      m.file?.expired && !m.ref && !splitQuote(m.body).rest.trim() ? null : { label: 'Forward', icon: ICONS.forward, run: () => forward(m) },
      m.mine && splitQuote(m.body).rest.trim() ? { label: 'Edit', icon: ICONS.pencil, run: () => startEdit(m) } : null,
      ...(m.file ? chatFileActions(m.file, { save: m.file.kind !== 'audio' }) : []),
      m.mine ? { label: 'Delete', icon: ICONS.trash, run: () => removeMessage(m) } : null,
    ].filter(Boolean);
    const pop = h('div', { class: 'msg-pop', role: 'menu', 'aria-label': tr('Message') },
      ...items.map((it) => h('button', { class: 'msg-pop-item', type: 'button', role: 'menuitem', onclick: () => { close(); it.run(); } },
        svg(it.icon), h('span', {}, it.label))));
    const close = () => { pop.remove(); bubble.classList.remove('menu-on'); stopEscape(); if (closeMenu === close) closeMenu = () => {}; };
    closeMenu = close;
    const stopEscape = escapeCloses(close);
    bubble.classList.add('menu-on'); // (stays marked while its menu is open)
    document.body.append(pop);
    const b = bubble.getBoundingClientRect();
    const px = at ? at.x : b.left + b.width / 2, py = at ? at.y : b.top;
    placePopup(pop, { x: px, top: py, bottom: at ? py : b.bottom, gap: at ? 16 : 10, // (clear of the fingertip)
      area: { top: Math.max(list.getBoundingClientRect().top, 8) - 4, bottom: innerHeight - 4 } });
    pop.querySelector('button')?.focus({ preventScroll: true });
  }
  // A long press anywhere on a message opens its menu, links and cards included (a tap does what it always did).
  function messageActions(bubble, m) { onLongPress(bubble, (x, y) => messageMenu(bubble, m, { x, y })); }
  const send = async () => {
    const text = input.value.trim();
    if (editing) {
      if (!text && !editing.ref) return;
      sendBtn.disabled = true;
      try {
        const { head } = splitQuote(editing.body);
        const { message } = await api('PUT', `/api/${chat.kind === 'group' ? 'group' : 'dm'}-messages/${editing.id}`, { body: (head && !head.endsWith('\n') ? `${head}\n` : head) + text });
        draw(shown.map((x) => (x.id === editing.id ? { ...x, ...message } : x)));
        stopEditing();
      } catch (e) { toast(e.message); }
      sendBtn.disabled = false;
      return;
    }
    if (!text && !attached) return;
    sendBtn.disabled = true;
    const body = text && quoting ? `> ${quotingId != null ? `[#${quotingId}] ` : ''}${quoting.replace(/\n/g, ' ')}\n${text}` : text;
    const m = await sendToChat(chat, { ...(body ? { body } : {}), ...(attached ? { ref: attached } : {}) });
    if (m) { input.value = ''; store.del(draftKey); input.style.height = ''; attached = null; showAttach(); stopQuoting(); draw([...shown, m]); list.scrollTop = list.scrollHeight; }
    sendBtn.disabled = false;
  };
  const sendBtn = h('button', { class: 'chat-send', type: 'button', 'aria-label': 'Send', title: 'Send', onclick: send }, svg(ICONS.send));
  // Files being sent to this chat (they carry on, and are shown again, if you leave the chat and come back).
  const uploads = h('div', { class: 'chat-uploads' });
  uploadsView = { key: chatKeyOf(chat), el: uploads, onSent: (m) => {
    if (shown.some((x) => x.id === m.id)) return;
    draw([...shown, m]); list.scrollTop = list.scrollHeight;
  } };
  const sendFile = (file, duration = null) => uploadToChat(chat, file, duration);
  const pickFiles = (accept) => {
    const inp = h('input', { type: 'file', multiple: true, hidden: true, ...(accept ? { accept } : {}) });
    inp.addEventListener('change', () => { const files = [...inp.files]; inp.remove(); for (const f of files) sendFile(f); });
    document.body.append(inp); inp.click();
  };
  // Choose one of my notes to share here.
  const pickNote = () => {
    const notes = Object.values(state.mine?.notes || {}).filter((n) => !n.lib && n.quote).sort((a, b) => b.updatedAt - a.updatedAt);
    openSheet((close) => [
      h('h2', {}, 'Share a note'),
      notes.length ? h('div', { class: 'note-pick-list' }, ...notes.map((n) => h('button', { class: 'note-pick', type: 'button', onclick: async () => {
        close(); state.shareTarget = chat; await shareVerse(noteVerse(n), n.body);
      } }, h('span', { class: 'note-pick-ref' }, `${verseRef(noteVerse(n))}`), h('span', { class: 'note-pick-quote quote' }, n.quote.slice(0, 120)),
        n.body ? h('span', { class: 'note-pick-body note-body' }, n.body.slice(0, 120)) : null)))
        : h('p', { class: 'empty-inline' }, 'No notes yet. In the Bible tab, hold a word to start a highlight.'),
    ], { label: 'Share a note' });
  };
  const shareVerseHere = () => {
    openSheet((close) => [h('h2', {}, 'Share a verse'),
      h('p', { class: 'confirm-text' }, 'In the Bible tab, select the verses, then tap Share to chat in the bubble: they come back to this chat.'),
      h('div', { class: 'sheet-actions' }, h('span', { class: 'spacer' }), h('button', { class: 'text-btn', type: 'button', onclick: close }, 'Cancel'),
        h('button', { class: 'filled-btn', type: 'button', onclick: () => { close(); state.shareTarget = chat; state.tab = 'read'; render(); toast('Select the verses to share'); } }, 'Go to Bible'))],
    { label: 'Share a verse' });
  };
  // The + panel under the box (as in WeChat): what can be sent besides words.
  const plusPanel = h('div', { class: 'chat-plus-panel', hidden: true },
    ...[
      ['Verse', ICONS.read, shareVerseHere],
      ['Note', ICONS.notes, pickNote],
      ['Photos & videos', ICONS.image, () => pickFiles('image/*,video/*')],
      ['Record video', ICONS.video, () => recordSheet('video', sendFile)],
      ['Voice', ICONS.mic, () => recordSheet('audio', sendFile)],
      ['File', ICONS.file, () => pickFiles('')],
    ].map(([label, icon, run]) => h('button', { class: 'plus-item', type: 'button', onclick: () => { setPlus(false); run(); } },
      h('span', { class: 'plus-icon' }, svg(icon)), h('span', { class: 'plus-label' }, label))));
  const plusBtn = h('button', { class: 'chat-verse chat-plus', type: 'button', 'aria-label': 'Send more', title: 'Send more', 'aria-expanded': 'false', onclick: () => setPlus(plusPanel.hidden) }, svg(ICONS.plus));
  function setPlus(open) {
    plusPanel.hidden = !open; plusBtn.setAttribute('aria-expanded', String(open)); plusBtn.classList.toggle('open', open);
    if (open) { input.blur(); list.scrollTop = list.scrollHeight; }
  }
  input.addEventListener('focus', () => setPlus(false));
  const menu = chat.kind === 'group'
    ? moreMenu([
      { id: 'group-members', label: 'Members', icon: ICONS.friends, action: () => groupMembers() },
      { id: 'group-rename', label: 'Rename group', icon: ICONS.pencil, action: () => renameGroup() },
      { id: 'group-leave', label: 'Leave group', icon: ICONS.close, action: () => leaveGroup() },
    ])
    : moreMenu([
      { id: 'friend-share', label: 'Can see my notes', icon: ICONS.notes, toggle: { get: () => !!friendOf(chat.id)?.sharing, set: (on) => setSharing(on) } },
      { id: 'friend-remove', label: 'Remove friend', icon: ICONS.close, action: () => removeFriend() },
    ]);
  // Scrolled up from the latest messages: the arrow (as in the commentary) goes back down to them.
  const toLatest = h('button', { class: 'to-top chat-down', type: 'button', hidden: true, 'aria-label': 'Down to the latest', title: 'Down to the latest',
    onclick: () => list.scrollTo({ top: list.scrollHeight, behavior: 'smooth' }) }, svg(ICONS.arrowDown));
  list.addEventListener('scroll', () => { toLatest.hidden = list.scrollHeight - list.scrollTop - list.clientHeight < Math.max(300, list.clientHeight * 0.8); }, { passive: true });
  mount(h('main', { class: 'screen chat-screen' },
    titleBar({ back: () => { clearInterval(chatPoll); state.tab = 'friends'; render(); }, backLabel: 'Back to Chat', title: chat.name, sub, menu, className: 'chat-head' }),
    h('div', { class: 'chat-msgs-wrap' }, list, toLatest),
    attachBox,
    quoteBar,
    editBar,
    uploads,
    h('div', { class: 'chat-bar' }, plusBtn, input, sendBtn),
    plusPanel));
  drawUploads();
  showAttach();
  if (attached) input.focus();
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); send(); } });
  if (input.value) input.focus();
  await load();
  chatPoll = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 5000);
  refreshChats().then(updateBadge);
  if (chat.kind === 'group') api('GET', `/api/groups/${chat.id}`).then(({ group }) => { chat.group = group; chat.members = group.members.length; chat.name = group.name; sub.textContent = `${group.members.length} ${tr('members')}`; }).catch(() => {});

  function friendOf(id) { return state.friends?.friends.find((u) => u.id === id); }
  async function setSharing(on) {
    try { state.friends = await api('PUT', `/api/friends/${chat.id}/sharing`, { enabled: on }); store.set('friends', state.friends); toast(on ? `${chat.name} can read all your notes` : `Your notes are hidden from ${chat.name}`); }
    catch (e) { toast(e.message); }
  }
  async function removeFriend() {
    if (!await confirmSheet({ title: `Remove ${chat.name} as a friend?`, message: `@${chat.user?.username} · You'll stop seeing each other's notes.`, action: 'Remove' })) return;
    try { await api('DELETE', `/api/friends/${chat.id}`); await refreshFriends(); state.tab = 'friends'; render(); } catch (e) { toast(e.message); }
  }
  function groupMembers() {
    const g = chat.group;
    openSheet((close) => [h('h2', {}, chat.name),
      h('div', { class: 'chat-rows' }, ...(g?.members || []).map((u) => h('div', { class: 'chat-row' }, avatar(u), h('div', { class: 'chat-main' }, h('div', { class: 'chat-name' }, dn(u)), h('div', { class: 'chat-last' }, `@${u.username}`))))),
      h('div', { class: 'sheet-actions' }, h('span', { class: 'spacer' }), h('button', { class: 'text-btn', type: 'button', onclick: close }, 'Done'),
        h('button', { class: 'filled-btn', type: 'button', onclick: () => { close(); groupMembersSheet({ group: g, onDone: (ng) => { chat.group = ng; chat.members = ng.members.length; sub.textContent = `${ng.members.length} ${tr('members')}`; } }); } }, 'Add members'))],
    { label: 'Members' });
  }
  function renameGroup() {
    const nameIn = h('input', { value: chat.name, maxlength: 40 });
    openSheet((close) => [h('h2', {}, 'Rename group'), h('label', { class: 'field' }, h('span', {}, 'Group name'), nameIn),
      h('div', { class: 'sheet-actions' }, h('span', { class: 'spacer' }), h('button', { class: 'text-btn', type: 'button', onclick: close }, 'Cancel'),
        h('button', { class: 'filled-btn', type: 'button', onclick: async () => {
          try { const { group } = await api('PUT', `/api/groups/${chat.id}`, { name: nameIn.value }); chat.name = group.name; close(); render(); } catch (e) { toast(e.message); }
        } }, 'Save'))], { label: 'Rename group' });
  }
  async function leaveGroup() {
    if (!await confirmSheet({ title: `Leave ${chat.name}?`, message: "You won't see this group's messages any more.", action: 'Leave' })) return;
    try { await api('DELETE', `/api/groups/${chat.id}/members/me`); clearInterval(chatPoll); state.tab = 'friends'; render(); } catch (e) { toast(e.message); }
  }
}

// A friend's note made in a Bible this person doesn't have: read the verse in their own translation, or ask the friend
// about that Bible (where to get the ebook).
async function friendNoteChoice(n) {
  await loadVersions();
  const where = ref(n), label = n.versionLabel, current = versionInfo();
  openSheet((close) => [
    h('h2', {}, `${dn(n.author)}'s note is in ${label}`),
    h('p', { class: 'confirm-text' }, `You don't have ${label}. Read ${where} in ${current.short}, or ask ${dn(n.author)} about ${label} — for example where to get the same ebook.`),
    h('div', { class: 'add-bible-choices' },
      h('button', { class: 'filled-btn', type: 'button', onclick: () => { close(); goTo({ book: n.book, chapter: n.chapter }, n.start.verse, null, n.end.verse); } },
        svg(ICONS.read), `Read ${where} in ${current.short}`),
      h('button', { class: 'tonal-btn', type: 'button', onclick: () => {
        close();
        openChat(n.author, LANG === 'zh'
          ? `你好！我看到你在${where}的笔记用的是 ${label}。你是从哪里得到这本 ${label} 的电子书（EPUB）的？我也想要一份。`
          : `Hi! I saw your note on ${where} in ${label}. Where did you get the ${label} ebook (EPUB)? I'd like a copy too.`);
      } }, svg(ICONS.message), `Ask ${dn(n.author)} about ${label}`)),
  ], { label: 'Friend note' });
}

async function renderFriends() {
  // Chat: private chats with friends and group chats, newest first; friend requests on top.
  const content = h('div', { class: 'chat-rows' });
  const search = h('input', { class: 'chat-search', type: 'search', placeholder: 'Search friends or groups', oninput: () => draw() });
  let filter = state.chatFilter || 'all';
  const chip = (id, label) => h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': String(filter === id), onclick: (e) => {
    filter = state.chatFilter = id;
    e.currentTarget.parentElement.querySelectorAll('.chip-btn').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
    draw();
  } }, label);
  mount(h('main', { class: 'screen chat-page' },
    h('div', { class: 'title-row' }, h('h1', {}, 'Chat'),
      h('span', { class: 'spacer' }),
      h('button', { class: 'round-add', type: 'button', 'aria-label': 'New chat', title: 'New chat', onclick: () => newChatMenu() }, svg(ICONS.plus)),
      moreMenu([
        { id: 'side-new-group', label: 'New group chat', icon: ICONS.friends, action: () => openNewGroup() },
        { id: 'side-add-friend', label: 'Add a friend', icon: ICONS.personAdd, action: () => openAddFriend() },
        { id: 'side-account', label: 'Account', icon: ICONS.account, action: () => openAccount() },
      ])),
    h('label', { class: 'chat-search-box' }, svg(ICONS.search), search),
    h('div', { class: 'chips-row' }, chip('all', 'All'), chip('friend', 'Private'), chip('group', 'Groups')),
    content));

  const act = async (method, path, body, okMsg) => {
    try { await api(method, path, body); if (okMsg) toast(okMsg); }
    catch (e) { toast(e instanceof OfflineError ? "You're offline. Try again when connected." : e.message); }
    await refreshChats(); await refreshFriends(); draw(); updateBadge();
  };
  function draw() {
    const c = state.chats;
    const kids = [];
    if (state.chatsError) kids.push(h('p', { class: 'error' }, c ? "Couldn't refresh. Showing your saved chats." : "Couldn't load chats. Check your connection."));
    if (!c) return content.replaceChildren(...kids, h('p', { class: 'empty-inline' }, 'Loading…'));
    for (const u of c.incoming) kids.push(h('div', { class: 'chat-row request' }, avatar(u),
      h('div', { class: 'chat-main' }, h('div', { class: 'chat-name' }, dn(u)), h('div', { class: 'chat-last' }, `@${u.username} · wants to be friends`)),
      h('div', { class: 'row-actions' },
        h('button', { class: 'text-btn', onclick: () => act('DELETE', `/api/friends/${u.id}`) }, 'Decline'),
        h('button', { class: 'filled-btn small-btn', onclick: () => act('POST', `/api/friends/${u.id}/accept`, null, `You and ${dn(u)} are friends`) }, 'Accept'))));
    const q = search.value.trim().toLowerCase();
    const rows = c.chats.filter((x) => (filter === 'all' || x.kind === filter) && (!q || x.name.toLowerCase().includes(q) || x.user?.username.toLowerCase().includes(q)));
    for (const x of rows) {
      // (A quote's or a forward's own line isn't shown as it's sent: what's quoted, then the words, as in the message.)
      const said = x.last ? (({ rest, quote }) => [quote ? (LANG === 'zh' ? `「${quote}」` : `“${quote}”`) : '', rest.trim()].filter(Boolean).join(' '))(splitQuote(x.last.body)) : '';
      const last = x.last?.deleted ? tr('This message was deleted') : x.last ? `${x.kind === 'group' && x.last.from ? `${dn(x.last.from)}：` : x.last.mine ? (LANG === 'zh' ? '我：' : 'You: ') : ''}${x.last.verse ? `${tr(x.last.verse.kind === 'note' || x.last.verse.kind === 'booknote' ? 'Shared a note' : 'Shared')} ${verseRef(x.last.verse)}${said ? `：${said}` : ''}` : x.last.file ? `${fileLabel(x.last.file)}${said ? ` ${said}` : ''}` : said}` : '';
      kids.push(h('button', { class: 'chat-row', type: 'button', onclick: () => openChatPage(x) },
        x.kind === 'group' ? avatar(null, x.name) : avatar(x.user),
        h('div', { class: 'chat-main' },
          h('div', { class: 'chat-name' }, h('span', { class: 'person-name' }, x.name), x.kind === 'group' ? h('span', { class: 'group-tag' }, `${tr('Group')} · ${x.members}`) : null),
          h('div', { class: 'chat-last' }, last || (x.kind === 'group' ? tr('No messages yet.') : `@${x.user.username}`))),
        h('div', { class: 'chat-side' }, h('span', { class: 'chat-time' }, x.last ? chatTime(x.last.at) : ''),
          x.unread ? h('span', { class: 'unread-count' }, String(x.unread)) : null)));
    }
    if (!c.chats.length && !c.incoming.length) kids.push(h('p', { class: 'empty' }, 'No chats yet. Tap + to add a friend or start a group chat.'));
    else if (!rows.length && q) kids.push(h('p', { class: 'empty-inline' }, 'Nothing found.'));
    if (c.outgoing.length) {
      kids.push(h('div', { class: 'section-label' }, 'Sent requests'));
      for (const u of c.outgoing) kids.push(h('div', { class: 'chat-row request' }, avatar(u),
        h('div', { class: 'chat-main' }, h('div', { class: 'chat-name' }, dn(u)), h('div', { class: 'chat-last' }, `@${u.username}`)),
        h('button', { class: 'text-btn', onclick: () => act('DELETE', `/api/friends/${u.id}`) }, 'Cancel')));
    }
    content.replaceChildren(...kids);
  }
  draw();
  await Promise.all([refreshChats(), refreshFriends()]);
  if (state.tab === 'friends') { draw(); updateBadge(); }

  function newChatMenu() {
    openSheet((close) => [
      h('h2', {}, 'New chat'),
      h('div', { class: 'add-bible-choices' },
        h('button', { class: 'filled-btn', type: 'button', onclick: () => { close(); openAddFriend(); } }, svg(ICONS.personAdd), 'Add a friend'),
        h('button', { class: 'tonal-btn', type: 'button', onclick: () => { close(); openNewGroup(); } }, svg(ICONS.friends), 'New group chat')),
    ], { label: 'New chat' });
  }
  function openNewGroup() { groupMembersSheet({ onDone: () => { refreshChats().then(draw); } }); }
  function openAddFriend() {
    openSheet((close) => {
      const input = h('input', { autofocus: true, autocomplete: 'off', autocapitalize: 'none', spellcheck: false, placeholder: 'username', required: true });
      const err = h('p', { class: 'error' });
      return h('form', { onsubmit: async (e) => {
        e.preventDefault();
        try {
          state.friends = await api('POST', '/api/friends/requests', { username: input.value });
          store.set('friends', state.friends);
          const name = input.value.trim().replace(/^@/, '').toLowerCase();
          close(); await refreshChats(); draw(); updateBadge();
          toast(state.friends.friends.some((u) => u.username.toLowerCase() === name) ? 'You are now friends' : 'Request sent');
        } catch (ex) { err.textContent = tr(ex instanceof OfflineError ? "You're offline." : ex.message); }
      } },
      h('h2', {}, 'Add a friend'),
      h('label', { class: 'field' }, h('span', {}, 'Their username'), input),
      err,
      h('div', { class: 'sheet-actions' },
        h('button', { class: 'text-btn', type: 'button', onclick: close }, 'Cancel'),
        h('button', { class: 'filled-btn', type: 'submit' }, 'Send request')));
    }, { label: 'Add a friend' });
  }
}

function openAccount() {
  openSheet((close) => {
    const size = h('span', {}, `${state.fontSize}px`);
    const setSize = (d) => {
      state.fontSize = Math.max(16, Math.min(32, state.fontSize + d));
      store.set('fontSize', state.fontSize);
      size.textContent = `${state.fontSize}px`;
    };
    const me = state.auth.user;
    const nameInput = h('input', { id: 'display-name', maxlength: 40, value: me.displayName && me.displayName !== me.username ? me.displayName : '', placeholder: me.username });
    const nameErr = h('p', { class: 'error', style: 'margin:6px 0 0' });
    const saveName = h('button', { class: 'tonal-btn', type: 'button', onclick: async () => {
      saveName.disabled = true; nameErr.textContent = '';
      try {
        const { user } = await api('PUT', '/api/me', { displayName: nameInput.value });
        state.auth = { ...state.auth, user: { ...state.auth.user, ...user } };
        store.set('auth', state.auth);
        toast('Display name saved');
      } catch (e) { nameErr.textContent = tr(e instanceof OfflineError ? "You're offline. Try again when connected." : e.message); }
      saveName.disabled = false;
    } }, 'Save');
    return [
      h('h2', {}, 'Account'),
      h('div', { class: 'card' },
        h('label', { class: 'field', style: 'margin:0' }, h('span', {}, 'Display name (any language)'),
          h('div', { class: 'inline-field' }, nameInput, saveName)),
        nameErr,
        h('div', { class: 'hint', style: 'margin:12px 0 0' }, `Your username is @${me.username}. Friends use it to add you; it can't be changed.`)),
      h('div', { class: 'card' }, h('div', { class: 'share-row' }, h('div', { class: 'label' }, 'Reading text size'),
        h('div', { class: 'font-row' },
          h('button', { class: 'tonal-btn', 'aria-label': 'Smaller text', onclick: () => setSize(-2) }, 'A−'), size,
          h('button', { class: 'tonal-btn', 'aria-label': 'Larger text', onclick: () => setSize(2) }, 'A+')))),
      h('p', { class: 'hint' }, 'Scripture: World English Bible (public domain).'),
      h('div', { class: 'sheet-actions' },
        h('button', { class: 'text-btn danger', onclick: () => { close(); signOut(); } }, 'Sign out'),
        h('span', { class: 'spacer' }),
        h('button', { class: 'filled-btn', onclick: close }, 'Done')),
    ];
  }, { label: 'Account' });
}

/* ---------------- Auth ---------------- */
let lastAuthMode = 'login';
function renderAuth(mode = 'login') {
  lastAuthMode = mode;
  const user = h('input', { autocomplete: 'username', autocapitalize: 'none', spellcheck: false, required: true, minlength: 3, maxlength: 20, pattern: '[A-Za-z0-9_]+' });
  const pass = h('input', { type: 'password', autocomplete: mode === 'login' ? 'current-password' : 'new-password', required: true, minlength: mode === 'login' ? 1 : 8 });
  const display = h('input', { autocomplete: 'nickname', maxlength: 40, placeholder: 'e.g. 小明, José, Anna' });
  const err = h('p', { class: 'error', role: 'alert' });
  const submit = h('button', { class: 'filled-btn', type: 'submit' }, mode === 'login' ? 'Sign in' : 'Create account');
  $app.replaceChildren(h('main', { class: 'auth' },
    h('img', { class: 'logo', src: '/icon.svg', alt: '' }),
    h('h1', {}, 'Bible Study'),
    h('p', { class: 'hint' }, 'Highlight, take notes, and read alongside your friends.'),
    h('form', { onsubmit: async (e) => {
      e.preventDefault();
      submit.disabled = true; err.textContent = '';
      try {
        state.auth = await api('POST', mode === 'login' ? '/api/login' : '/api/register',
          { username: user.value.trim(), password: pass.value, ...(mode === 'register' ? { displayName: display.value } : {}) });
        store.set('auth', state.auth);
        applySettings(state.auth.user.settings);
        start();
      } catch (ex) { err.textContent = tr(ex instanceof OfflineError ? "Can't reach the server. Check your connection." : ex.message); submit.disabled = false; }
    } },
    mode === 'register' ? h('label', { class: 'field' }, h('span', {}, 'Display name (any language, optional)'), display) : null,
    h('label', { class: 'field' }, h('span', {}, mode === 'register' ? 'Username (letters, numbers, _ — friends add you with this)' : 'Username'), user),
    h('label', { class: 'field' }, h('span', {}, mode === 'login' ? 'Password' : 'Password (8+ characters)'), pass),
    err, submit,
    h('button', { class: 'text-btn switch-mode', type: 'button', onclick: () => renderAuth(mode === 'login' ? 'register' : 'login') },
      mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'),
    h('button', { class: 'text-btn switch-mode lang-switch', type: 'button', onclick: () => switchLanguage() }, LANG === 'zh' ? 'English' : '中文'))));
  user.focus();
}

function signOut(expired) {
  if (!expired && state.auth) fetch('/api/logout', { method: 'POST', headers: { Authorization: `Bearer ${state.auth.token}` } }).catch(() => {});
  state.auth = null;
  store.del('auth'); store.del('friends'); store.del('friendsFeed'); clearTimeout(settingsTimer); try { localStorage.removeItem('bs.screen'); localStorage.removeItem('bs.settingsDirty'); } catch { /* fine */ } // (the next person starts on the Bible)
  state.friends = null; state.friendsFeed = [];
  state.chats = null; store.del('chats'); state.chat = null; clearInterval(chatPoll);
  // The account's own Bibles go with it: the next account starts on a version everyone has.
  if (/^u/.test(state.version || '')) { state.version = 'web'; store.set('version', 'web'); }
  if (/^u/.test(state.parallel || '')) { state.parallel = null; store.set('parallel', null); }
  state.versions = null; store.del('versions');
  clearSelection();
  renderAuth();
  if (expired) toast('Please sign in again');
}

/* ---------------- Shelf: the person's own digital books ---------------- */
const BOOK_ACCEPT = '.epub,.mobi,.azw3,.pdf,.txt,application/epub+zip,application/x-mobipocket-ebook,application/pdf,text/plain';
const lib = { books: null, opened: new Map(), covers: new Map(), current: null, saveTimer: null, notes: new Map(), friendNotes: new Map(), chapter: 0, blocks: [] };
// Friends' notes in a shelf book (those who share their notes with this person, in their copy of the same book), shown
// on it as in the Bible: fetched when it opens, then again when the app comes back; then: redraw them.
async function loadFriendBookNotes(id, then) {
  if (!state.auth || !id) return;
  try { lib.friendNotes.set(id, (await api('GET', `/api/friends/library-notes?lib=${id}`)).notes); then?.(); } catch { /* offline: as before */ }
}
const friendBookNotes = (id) => (state.showFriends ? lib.friendNotes.get(id) || [] : []);
const authHeaders = () => (state.auth ? { Authorization: `Bearer ${state.auth.token}` } : {});
async function authFetch(path, opts = {}) {
  const local = await localLibrary(opts.method || 'GET', path, opts.body);
  if (local) { if (!local.ok) throw new Error((await local.json()).error); return local; }
  let res;
  try { res = await fetch(path, { ...opts, headers: { ...authHeaders(), ...(opts.headers || {}) } }); } catch { throw new OfflineError('You seem to be offline.'); }
  if (res.status === 401 && state.auth) { signOut(true); throw new Error('Signed out'); }
  if (!res.ok) { const d = await res.json().catch(() => ({})); const e = new Error(d.error || `Request failed (${res.status})`); e.status = res.status; throw e; }
  return res;
}
const formatOf = (file) => {
  const ext = file.name.split('.').pop().toLowerCase();
  return { epub: 'epub', mobi: 'mobi', azw3: 'mobi', azw: 'mobi', pdf: 'pdf', txt: 'txt' }[ext] || { 'application/epub+zip': 'epub', 'application/x-mobipocket-ebook': 'mobi', 'application/pdf': 'pdf', 'text/plain': 'txt' }[file.type] || null;
};
const bookProgress = (b) => (b.position?.progress != null ? Math.round(b.position.progress * 100) : null);
// A generated cover for books without one: the title on a colour chosen from it.
const TILE_COLORS = ['#3d5a80', '#7b4b94', '#2f6f62', '#9c4a3c', '#5b6b2f', '#8a5a2b', '#38577a', '#6d3f5b'];
function bookTile(b) {
  let hsh = 0; for (const ch of b.title) hsh = (hsh * 31 + ch.codePointAt(0)) >>> 0;
  return h('div', { class: 'lib-tile', style: `background:${TILE_COLORS[hsh % TILE_COLORS.length]}` },
    h('span', { class: 'lib-tile-title' }, b.title), b.author ? h('span', { class: 'lib-tile-author' }, b.author) : null);
}
function coverImg(b) {
  // A book kept on this phone only (over 100 MB) is marked in its corner.
  // Its format in the bottom-right corner (PDF, EPUB, MOBI, TXT), over the cover or the made-up one alike.
  const badge = () => [h('span', { class: 'lib-fmt', 'aria-hidden': 'true' }, b.format.toUpperCase()),
    b.local ? h('span', { class: 'lib-local', title: 'On this phone only', 'aria-label': 'On this phone only' }, svg(ICONS.phone)) : null];
  const box = h('div', { class: 'lib-cover' }, bookTile(b), ...badge());
  if (!b.hasCover) return box;
  const show = (url) => box.replaceChildren(...[h('img', { src: url, alt: '' }), ...badge()].filter(Boolean)); // (no badge: nothing, not "null")
  if (lib.covers.has(b.id)) show(lib.covers.get(b.id));
  else authFetch(`/api/library/${b.id}/cover`).then((r) => r.blob()).then((blob) => { const u = URL.createObjectURL(blob); lib.covers.set(b.id, u); show(u); }).catch(() => {});
  return box;
}

/* ----- Books kept on this phone only: over the 100 MB the server takes, they stay in the browser's storage ----- */
const SHELF_MAX = 100 * 1024 * 1024;
const isLocalBookId = (id) => /^local-/.test(String(id || ''));
let localDb = null, localDbUser = null; // (one store per account on this phone)
function localStore(name, mode = 'readonly') {
  if (localDbUser !== uid()) { localDb = null; localDbUser = uid(); }
  localDb ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(`bs-local-${uid()}`, 1);
    req.onupgradeneeded = () => { const db = req.result; db.createObjectStore('books', { keyPath: 'id' }); db.createObjectStore('files'); db.createObjectStore('notes', { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
  });
  return localDb.then((db) => db.transaction(name, mode).objectStore(name));
}
const idb = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
const localBooks = async () => { try { return await idb((await localStore('books')).getAll()); } catch { return []; } };
async function addLocalBook({ title, author, format, size, sha256, data, cover, year = null }) {
  const id = `local-${newId().slice(0, 10)}`, now = Date.now();
  navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear it when space runs low
  await idb((await localStore('files', 'readwrite')).put(new Blob([data]), id));
  if (cover) await idb((await localStore('files', 'readwrite')).put(cover, `${id}.cover`));
  const book = { id, local: true, title, author, format, size, sha256, hasCover: !!cover, position: null, createdAt: now, openedAt: null, year, opens: 0 };
  await idb((await localStore('books', 'readwrite')).put(book));
  return book;
}
// The shelf's requests about a book kept on this phone, answered here (as the server would for one in the account).
async function localLibrary(method, path, body) {
  const m = /^\/api\/(library|library-notes)\/([\w-]+)(?:\/(file|cover|notes|link))?$/.exec(String(path).split('?')[0]);
  if (!m) return null;
  const [, kind, id, part] = m;
  const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  const json = () => (typeof body === 'string' ? JSON.parse(body) : body || {});
  if (kind === 'library-notes') {
    const notes = await localStore('notes', 'readwrite').catch(() => null);
    if (method === 'PUT' && isLocalBookId(json().lib)) { await idb(notes.put({ ...json(), id })); return reply({ note: { ...json(), id } }); }
    if (method === 'DELETE' && notes && await idb(notes.get(id))) { await idb((await localStore('notes', 'readwrite')).delete(id)); return reply({ ok: true }); }
    return null;
  }
  if (!isLocalBookId(id)) return null;
  const book = await idb((await localStore('books')).get(id));
  if (!book) return reply({ error: 'Book not found' }, 404);
  if (part === 'file' || (part === 'cover' && method === 'GET')) {
    const blob = await idb((await localStore('files')).get(part === 'cover' ? `${id}.cover` : id));
    return blob ? new Response(blob) : reply({ error: 'Not found' }, 404);
  }
  if (part === 'cover') { // PUT: a new cover
    await idb((await localStore('files', 'readwrite')).put(body instanceof Blob ? body : new Blob([body]), `${id}.cover`));
    await idb((await localStore('books', 'readwrite')).put({ ...book, hasCover: true }));
    return reply({ ok: true });
  }
  if (part === 'notes') return reply({ notes: (await idb((await localStore('notes')).getAll())).filter((n) => n.lib === id) });
  if (part === 'link') return reply({ url: URL.createObjectURL(await idb((await localStore('files')).get(id))) });
  if (method === 'PUT') {
    const b = json(), next = { ...book, ...(b.title ? { title: String(b.title).trim().slice(0, 200) || book.title } : {}), ...(b.position ? { position: b.position, openedAt: Date.now() } : {}),
      ...('year' in b ? { year: b.year } : {}), ...(b.opened ? { opens: (book.opens || 0) + 1, openedAt: Date.now() } : {}),
      ...('folder' in b ? { folderId: b.folder } : {}) };
    await idb((await localStore('books', 'readwrite')).put(next));
    return reply({ book: next });
  }
  if (method === 'DELETE') {
    const files = await localStore('files', 'readwrite');
    await idb(files.delete(id)); await idb(files.delete(`${id}.cover`));
    await idb((await localStore('books', 'readwrite')).delete(id));
    const notes = await localStore('notes', 'readwrite');
    for (const n of await idb(notes.getAll())) if (n.lib === id) await idb((await localStore('notes', 'readwrite')).delete(n.id));
    return reply({ ok: true });
  }
  return reply(book);
}

// Sorting the shelf (its ⋯ → Sort by…), kept on this phone: [key, name, value, newest/largest first by default, the
// two directions' names]. Books without a value (no year yet, never opened…) go last either way.
const SHELF_SORTS = [
  ['recent', 'Recently opened', (b) => Math.max(b.openedAt || 0, b.createdAt || 0), true, ['Oldest first', 'Latest first']],
  ['name', 'Name', (b) => b.title.toLocaleLowerCase(), false, ['A–Z', 'Z–A']],
  ['author', 'Author', (b) => (b.author || '').toLocaleLowerCase() || null, false, ['A–Z', 'Z–A']],
  ['year', 'Year', (b) => b.year ?? null, true, ['Oldest first', 'Newest first']],
  ['progress', 'Progress', (b) => b.position?.progress ?? null, true, ['Least read first', 'Most read first']],
  ['opens', 'Times opened', (b) => b.opens || 0, true, ['Least opened first', 'Most opened first']],
  ['added', 'Date added', (b) => b.createdAt || 0, true, ['Oldest first', 'Latest first']],
  ['size', 'Size', (b) => b.size || 0, true, ['Smallest first', 'Largest first']],
  ['format', 'Format', (b) => b.format, false, ['A–Z', 'Z–A']],
];
const shelfSort = () => { const { key, desc } = store.get('shelfSort', {}); const s = SHELF_SORTS.find((x) => x[0] === key) || SHELF_SORTS[0]; return { s, desc: desc ?? s[3] }; };
function sortShelf(books) {
  const { s, desc } = shelfSort(), val = s[2], locale = LANG === 'zh' ? 'zh-CN' : undefined;
  const byName = (a, b) => a.title.localeCompare(b.title, locale, { numeric: true });
  return [...books].sort((a, b) => {
    const x = val(a), y = val(b);
    if (x == null || y == null) return (x == null) - (y == null) || byName(a, b);
    const c = typeof x === 'string' ? x.localeCompare(y, locale, { numeric: true }) : x - y;
    return (desc ? -c : c) || byName(a, b);
  });
}
function shelfSortSheet(redraw) {
  openSheet((close) => {
    const { s: now, desc } = shelfSort();
    return [h('h2', {}, 'Sort by'), h('div', { class: 'sort-list' }, ...SHELF_SORTS.map((s) => {
      const on = s === now, d = on ? desc : s[3];
      return h('button', { class: `option-row sort-row${on ? ' on' : ''}`, type: 'button', 'aria-pressed': String(on),
        // (The one already chosen: tapped again, the other way round.)
        onclick: () => { store.set('shelfSort', { key: s[0], desc: on ? !desc : s[3] }); close(); redraw(); } },
        svg(on ? ICONS.check : ICONS.sort), h('span', { class: 'sort-name' }, s[1]), h('span', { class: 'sort-dir' }, tr(s[4][d ? 1 : 0])));
    }))];
  }, { label: 'Sort by' });
}
async function loadLibrary() {
  const { books: inAccount } = await api('GET', '/api/library');
  const recent = (b) => Math.max(b.openedAt || 0, b.createdAt || 0);
  const books = [...inAccount, ...await localBooks()].sort((a, b) => recent(b) - recent(a));
  lib.books = books;
  store.set(`library.${uid()}`, books);
  return books;
}

/* ----- Folders on the shelf: a book is in one, or on the shelf itself ----- */
const folderOf = (b) => (b.folderId && (lib.folders || []).some((f) => f.id === b.folderId) ? b.folderId : null);
async function loadFolders() {
  try { lib.folders = (await api('GET', '/api/library-folders')).folders; store.set(`folders.${uid()}`, lib.folders); }
  catch { lib.folders ??= store.get(`folders.${uid()}`, []); }
  return lib.folders;
}
// A name typed in a small sheet (a folder's, say): resolves to it, or null if cancelled.
function askName(heading, value, action) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'text', maxlength: 60, value: value || '' });
    let done = false;
    const ok = (close) => { const v = input.value.trim(); if (!v) return; done = true; resolve(v); close(); };
    openSheet((close) => [h('h2', {}, heading), h('label', { class: 'field' }, input),
      h('div', { class: 'sheet-actions' }, h('span', { class: 'spacer' }), h('button', { class: 'text-btn', type: 'button', onclick: close }, 'Cancel'),
        h('button', { class: 'filled-btn', type: 'button', onclick: () => ok(close) }, action))],
    { label: heading, onClose: () => { if (!done) resolve(null); } });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') document.querySelector('.sheet .filled-btn')?.click(); });
    setTimeout(() => { input.focus(); input.select(); }, 50);
  });
}
async function newFolder() {
  const name = await askName(tr('New folder'), '', tr('Create'));
  if (!name) return null;
  try { const { folder } = await api('POST', '/api/library-folders', { name }); lib.folders = [...(lib.folders || []), folder]; return folder; }
  catch (e) { toast(e.message); return null; }
}
async function setBookFolder(b, id) {
  try {
    await api('PUT', `/api/library/${b.id}`, { folder: id });
    b.folderId = id;
    toast(id ? `${tr('Moved to')} ${lib.folders.find((f) => f.id === id)?.name || ''}` : tr('Moved to the shelf'));
  } catch (e) { toast(e.message); }
}
// A book's options → Move to folder: one of the folders, a new one, or back on the shelf.
function moveToFolder(b, refresh) {
  const row = (f, closeSheet) => h('button', { class: `option-row sort-row${folderOf(b) === f.id ? ' on' : ''}`, type: 'button', onclick: async () => { closeSheet(); await setBookFolder(b, f.id); refresh(); } },
    svg(folderOf(b) === f.id ? ICONS.check : f.id ? ICONS.folder : ICONS.books), h('span', { class: 'sort-name' }, f.name));
  openSheet((closeSheet) => [h('h2', {}, 'Move to folder'),
    row({ id: null, name: tr('On the shelf (no folder)') }, closeSheet), ...[...(lib.folders || [])].sort(byFolderName).map((f) => row(f, closeSheet)),
    h('button', { class: 'option-row', type: 'button', onclick: async () => { closeSheet(); const f = await newFolder(); if (f) { await setBookFolder(b, f.id); refresh(); } } },
      svg(ICONS.plus), h('span', {}, 'New folder…'))], { label: 'Move to folder' });
}
const byFolderName = (a, b) => a.name.localeCompare(b.name, LANG === 'zh' ? 'zh-CN' : undefined, { numeric: true });
async function renameFolder(f, refresh) {
  const name = await askName(tr('Rename folder'), f.name, tr('Save'));
  if (!name || name === f.name) return;
  try { const { folder } = await api('PUT', `/api/library-folders/${f.id}`, { name }); f.name = folder.name; refresh(); } catch (e) { toast(e.message); }
}
async function deleteFolder(f, after) {
  if (!await confirmSheet({ title: tr('Delete this folder?'), message: tr('Its books go back on the shelf; none are deleted.') })) return;
  try {
    await api('DELETE', `/api/library-folders/${f.id}`);
    for (const b of lib.books || []) if (b.folderId === f.id) { b.folderId = null; if (b.local) api('PUT', `/api/library/${b.id}`, { folder: null }).catch(() => {}); }
    lib.folders = (lib.folders || []).filter((x) => x !== f);
    after();
  } catch (e) { toast(e.message); }
}
const folderActions = (f, refresh, after) => [
  { id: `fd-rename-${f.id}`, label: 'Rename folder', icon: ICONS.pencil, action: () => renameFolder(f, refresh) },
  { id: `fd-delete-${f.id}`, label: 'Delete folder', icon: ICONS.trash, action: () => deleteFolder(f, after) },
];
// A book on the shelf (or in a folder): its cover, title and how far it's read; a long press for its options.
// (beforeOpen: run first — a folder's page steps aside for the book, and comes back after it.)
function shelfCard(b, refresh, beforeOpen = null) {
  const open = h('button', { class: 'lib-open', type: 'button', 'aria-label': `Open ${b.title}`, onclick: () => { beforeOpen?.(); openLibraryBook(b); } },
    coverImg(b),
    h('span', { class: 'lib-title' }, b.title),
    h('span', { class: 'lib-meta' }, [b.author, bookProgress(b) != null ? `${bookProgress(b)}%` : null].filter(Boolean).join(' · ')));
  onLongPress(open, () => bookOptions(b, { onSaved: refresh, onDeleted: refresh })); // (a long press: the book's options)
  return h('div', { class: 'lib-card' }, open);
}
// A folder on the shelf: its name and how many books; a tap opens it, a long press offers rename and delete.
function folderCard(f, books, refresh) {
  const n = books.filter((b) => folderOf(b) === f.id).length;
  const open = h('button', { class: 'lib-open', type: 'button', 'aria-label': `${tr('Open folder')} ${f.name}`, onclick: () => folderPage(f) },
    h('div', { class: 'lib-cover lib-folder' }, svg(ICONS.folder), h('span', { class: 'lib-folder-count' }, String(n))),
    h('span', { class: 'lib-title' }, f.name),
    h('span', { class: 'lib-meta' }, LANG === 'zh' ? `${n} 本书` : `${n} ${n === 1 ? 'book' : 'books'}`));
  onLongPress(open, (x, y) => { openSheet((close) => [h('h2', {}, f.name), ...folderActions(f, refresh, refresh).map((it) =>
    h('button', { class: 'option-row', type: 'button', onclick: () => { close(); it.action(); } }, svg(it.icon), h('span', {}, it.label)))], { label: f.name }); void x; void y; });
  return h('div', { class: 'lib-card' }, open);
}
// A folder's books, as a page over the shelf (back closes it).
function folderPage(f) {
  document.querySelector('.toc-page')?.remove();
  const grid = h('div', { class: 'lib-grid' });
  const sub = h('span');
  const title = h('span');
  lib.inFolder = f.id; // (a book opened from it comes back to it)
  const close = () => { lib.inFolder = null; page.remove(); stopEscape(); if (state.tab === 'books') renderLibrary(); };
  const stepAside = () => { page.remove(); stopEscape(); };
  const draw = () => {
    title.textContent = f.name;
    const books = sortShelf((lib.books || []).filter((b) => folderOf(b) === f.id));
    sub.textContent = LANG === 'zh' ? `${books.length} 本书` : `${books.length} ${books.length === 1 ? 'book' : 'books'}`;
    grid.replaceChildren(...(books.length ? books.map((b) => shelfCard(b, draw, stepAside))
      : [h('p', { class: 'empty-inline' }, 'No books in this folder yet. Long-press a book on the shelf and choose Move to folder.')]));
  };
  const page = h('div', { class: 'toc-page folder-page', role: 'dialog', 'aria-modal': 'true', 'aria-label': f.name },
    titleBar({ back: close, backLabel: 'Back to shelf', title, sub: h('div', { class: 'fp-sub' }, sub), className: 'toc-head',
      menu: moreMenu([...folderActions(f, draw, close), { id: 'fd-sort', label: 'Sort by…', icon: ICONS.sort, action: () => shelfSortSheet(draw) }], { lang: false }) }),
    h('div', { class: 'toc-list folder-body' }, grid));
  document.body.append(page);
  const stopEscape = escapeCloses(close);
  draw();
}

async function renderLibrary() {
  const grid = h('div', { class: 'lib-grid' });
  const status = h('div');
  const input = h('input', { type: 'file', accept: BOOK_ACCEPT, multiple: true, hidden: true, onchange: () => { addBooks([...input.files]); input.value = ''; } });
  const pick = () => input.click();
  // Books being added (they carry on, and are shown again here, if you leave the shelf).
  const uploads = h('div', { class: 'chat-uploads uploads-dock' });
  uploadsView = { key: 'shelf', el: uploads, onSent: () => {} };
  mount(h('main', { class: 'screen library-page' },
    h('div', { class: 'title-row' }, h('h1', {}, 'Shelf'), moreMenu([{ id: 'side-add-book', label: 'Add a book', icon: ICONS.addBook, action: pick },
      { id: 'shelf-notes', label: 'Notes', icon: ICONS.notes, action: () => shelfNotesPage() },
      { id: 'shelf-bookmarks', label: 'Bookmarks', icon: ICONS.bookmarks, action: () => shelfBookmarksPage() },
      { id: 'shelf-new-folder', label: 'New folder', icon: ICONS.folder, action: async () => { if (await newFolder()) redraw(); } },
      { id: 'shelf-sort', label: 'Sort by…', icon: ICONS.sort, action: () => shelfSortSheet(redraw) }])),
    uploads, status, grid, input));
  drawUploads();
  const draw = (books, failed) => {
    status.replaceChildren(failed ? h('p', { class: 'error' }, "Couldn't refresh your shelf. Showing the saved list.") : '');
    if (!books?.length && !lib.folders?.length) {
      grid.replaceChildren(h('div', { class: 'lib-empty' },
        h('p', {}, 'Add EPUB, MOBI, PDF or text books from your phone, Google Drive or Dropbox. They’re kept in your account, so they open on any device you sign in on.'),
        h('button', { class: 'filled-btn', onclick: pick }, 'Add a book')));
      return;
    }
    // The folders first (by name), then the books not in one.
    grid.replaceChildren(...[...(lib.folders || [])].sort(byFolderName).map((f) => folderCard(f, books, redraw)),
      ...sortShelf(books.filter((b) => !folderOf(b))).map((b) => shelfCard(b, redraw)));
  };
  const redraw = () => draw(lib.books || store.get(`library.${uid()}`, null));
  lib.folders ??= store.get(`folders.${uid()}`, []);
  draw(lib.books || store.get(`library.${uid()}`, null));
  try { const [books] = await Promise.all([loadLibrary(), loadFolders()]); draw(books); }
  catch { if (state.tab === 'books') draw(lib.books || store.get(`library.${uid()}`, null), true); }
  { // (back from a book opened in a folder: the folder again)
    const f = lib.inFolder && (lib.folders || []).find((x) => x.id === lib.inFolder);
    if (state.tab === 'books' && f && !document.querySelector('.folder-page')) folderPage(f); else if (!f) lib.inFolder = null;
  }
  // PDFs added before they got covers: their first page becomes the cover (one at a time, each tried once).
  for (const b of (lib.books || []).filter((x) => x.format === 'pdf' && !x.hasCover && !pdfCoverTried.has(x.id))) {
    pdfCoverTried.add(b.id);
    if (await addPdfCover(b) && state.tab === 'books') draw(lib.books);
  }
}
const pdfCoverTried = new Set();
// A PDF's first page as its cover on the shelf (read in parts: the whole book isn't downloaded).
async function addPdfCover(b) {
  try {
    const doc = await openShelfPdf(b), cover = await pdfPageCover(doc);
    doc.destroy();
    if (!cover) return false;
    await authFetch(`/api/library/${b.id}/cover`, { method: 'PUT', body: cover });
    b.hasCover = true; lib.covers.delete(b.id);
    return true;
  } catch { return false; }
}

// A file's fingerprint (SHA-256), to recognise a book already in the library whatever its name.
async function fingerprint(buf) {
  try { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join(''); } catch { return null; }
}
// The phone's file picker offers files on the phone and in Google Drive, Dropbox, etc.; each is copied into the account.
// files: File objects, or { name, type, size, bytes } when the file was already read (a phone may not let a file
// from the cloud be read twice).
async function addBooks(files, { onProgress } = {}) {
  // Each book gets its row (name, progress, ✕) on the shelf at once; they're added one after another.
  // The same file picked twice (or already being added) is added once.
  const sigOf = (f) => `shelf|${f.name}|${f.size ?? f.data?.byteLength}`;
  files = files.filter((f, i) => {
    const dup = files.findIndex((g) => sigOf(g) === sigOf(f)) !== i || chatUploads.some((x) => x.sig === sigOf(f));
    if (dup) toast(LANG === 'zh' ? `“${f.name}”已在添加中` : `“${f.name}” is already being added`);
    return !dup;
  });
  const jobs = files.map((file) => Object.assign(trackUpload('shelf', cleanBookName(file.name || 'book')), { sig: sigOf(file) }));
  for (const [k, file] of files.entries()) {
    const j = jobs[k];
    try { await addOneBook(file, j, onProgress); } finally { j.remove(); }
  }
  if (state.tab === 'books') renderLibrary();
}
// (Gives back the book on the shelf: the one added, or the same one already there.)
async function addOneBook(file, j, onProgress) {
  {
    if (j.cancelled) return;
    const format = formatOf(file);
    if (!format) { toast(`${file.name}: only EPUB, MOBI, PDF and text files can be added.`); return; }
    const onPhone = file.size > SHELF_MAX; // kept on this phone only
    // Read the file once; everything below uses these bytes.
    let bytes;
    // (A real File has its own bytes() method, so the already-read copy goes under `data`.)
    try { bytes = file instanceof Blob ? await file.arrayBuffer() : file.data; } catch { toast(`${file.name} couldn't be read. Try choosing it again.`); return; }
    let title = cleanBookTitle(file.name.replace(/\.[^.]+$/, '')) || file.name, author = '', cover = null, year = null;
    if (format === 'pdf') { try { const doc = await openPdfBytes(bytes); cover = await pdfPageCover(doc); year = yearOf((await pdfInfo(doc)).date); doc.destroy(); } catch { /* no cover then */ } }
    if (format === 'epub' || format === 'mobi') {
      try {
        const book = await openEbook(bytes);
        title = cleanBookTitle(book.title || '') || title; author = book.author || ''; year = yearOf(book.info?.date);
        if (book.coverPath) cover = await coverOf(book);
      } catch (e) { toast(`${file.name} couldn't be opened as a book (${e.message}).`); return; }
    }
    if (onPhone) {
      try {
        const sha = await fingerprint(bytes);
        const same = (await localBooks()).find((x) => sha && x.sha256 === sha);
        if (same) { toast(`“${same.title}” is already on your shelf`); return same; }
        const added = await addLocalBook({ title, author, format, size: bytes.byteLength, sha256: sha, data: bytes, cover, year });
        notifyTop({ title, body: `${LANG === 'zh' ? '已加入书架' : 'Added to your shelf'} · ${tr('over 100 MB, so it stays on this phone only')}`, icon: ICONS.phone,
          onTap: () => { if (state.tab !== 'books') { state.tab = 'books'; render(); } } });
        return added;
      } catch (e) { toast(`${title}: ${tr("couldn't be kept on this phone")} (${e.message})`); }
      return;
    }
    // Already on the shelf (the same file, whatever its name)? Then don't upload it again.
    try {
      const sha = await fingerprint(bytes);
      const { book: same } = sha ? await api('GET', `/api/library/find?sha=${sha}&size=${bytes.byteLength}`) : { book: null };
      if (same) { toast(`“${same.title}” is already on your shelf`); return same; }
      // Sent in chat before: the same file goes on the shelf without being uploaded again.
      if (sha) {
        const r = await api('POST', '/api/library/same', { sha256: sha, size: bytes.byteLength, format, title, author }).catch(() => null);
        if (r?.book) {
          if (cover && !r.duplicate) await authFetch(`/api/library/${r.book.id}/cover`, { method: 'PUT', body: cover }).catch(() => {});
          if (year && !r.duplicate) api('PUT', `/api/library/${r.book.id}`, { year }).catch(() => {});
          j.setProgress(1);
          notifyTop({ title: r.book.title, body: LANG === 'zh' ? '已加入书架' : 'Added to your shelf', icon: ICONS.books, onTap: () => { if (state.tab !== 'books') { state.tab = 'books'; render(); } } });
          return r.book;
        }
      }
    } catch { /* couldn't check: the server still spots a duplicate on upload */ }
    try {
      const q = new URLSearchParams({ format, title, author });
      const job = xhrUpload(`/api/library?${q}`, bytes, { onProgress: (p) => { j.setProgress(p); onProgress?.(p); }, bg: { key: 'shelf', name: title, label: '' } });
      j.abort = job.abort;
      if (j.cancelled) { job.abort(); return; }
      const { book, duplicate } = await job.promise;
      if (duplicate) { toast(`“${book.title}” is already on your shelf`); return book; } // same file, whatever its name
      if (cover) await authFetch(`/api/library/${book.id}/cover`, { method: 'PUT', body: cover }).catch((e) => console.warn('cover not saved', e));
      if (year) await api('PUT', `/api/library/${book.id}`, { year }).catch(() => {});
      notifyTop({ title: book.title, body: LANG === 'zh' ? '已加入书架' : 'Added to your shelf', icon: ICONS.books,
        onTap: () => { if (state.tab !== 'books') { state.tab = 'books'; render(); } } });
      return book;
    } catch (e) { if (!e.cancelled) toast(e instanceof OfflineError ? "You're offline. Try again when you're connected." : `${title}: ${e.message}`); }
  }
}
// The cover for the shelf: a small JPEG, or the book's own picture when the phone can't shrink it.
// A book's year, from the date it gives ("2009-04-01", "c. 1859"…): 1000–2199, else none.
const yearOf = (date) => { const m = /\b(1\d{3}|2[01]\d{2})\b/.exec(String(date || '')); return m ? Number(m[1]) : null; };
async function coverOf(book) {
  try {
    const img = await book.zip.read(book.coverPath);
    if (!img) return null;
    const small = await makeCover(img);
    if (small) return small;
    const jpegOrPng = (img[0] === 0xff && img[1] === 0xd8) || (img[0] === 0x89 && img[1] === 0x50);
    return jpegOrPng && img.length <= 600 * 1024 ? new Blob([img]) : null;
  } catch { return null; }
}
async function saveCover(b, book) {
  const cover = await coverOf(book);
  if (!cover) return;
  try {
    await authFetch(`/api/library/${b.id}/cover`, { method: 'PUT', body: cover });
    b.hasCover = true;
    const old = lib.covers.get(b.id); if (old) URL.revokeObjectURL(old);
    lib.covers.delete(b.id);
  } catch (e) { console.warn('cover not saved', e); }
}
// A small JPEG of the book's cover for the library grid.
async function makeCover(bytes) {
  if (!bytes) return null;
  const url = URL.createObjectURL(new Blob([bytes]));
  try {
    const img = new Image(); img.src = url; await img.decode();
    const w = 360, hgt = Math.round(w * img.naturalHeight / img.naturalWidth) || 540;
    const c = document.createElement('canvas'); c.width = w; c.height = Math.min(hgt, 720);
    c.getContext('2d').drawImage(img, 0, 0, w, hgt);
    return await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}

// Choosing a cover for an EPUB: its pictures, its pages (the page's first picture, or its words set as a cover), or a phone photo.
async function coverPicker(b, { setCover, fromPhone, onOpen }) {
  const pics = h('div', { class: 'cover-grid' }, h('p', { class: 'empty-inline' }, 'Opening…'));
  const pages = h('div', { class: 'cover-grid' });
  const close = openSheet(() => [
    h('h2', {}, 'Change cover'),
    h('div', { class: 'section-label' }, 'Pictures in the book'), pics,
    h('div', { class: 'section-label' }, 'Pages of the book'), pages,
    h('div', { class: 'option-rows' }, h('button', { class: 'option-row', type: 'button', onclick: fromPhone }, svg(ICONS.addBook), h('span', {}, 'A photo from your phone'))),
  ], { label: 'Change cover' });
  onOpen?.(close);
  if (b.format === 'pdf') {
    // A PDF: the pictures in its first pages, and its first pages themselves.
    const tile = (label, blob) => h('button', { class: 'cover-tile', type: 'button', 'aria-label': label, title: label, onclick: async (e) => {
      e.currentTarget.classList.add('loading'); await setCover(await makeCover(await blob.arrayBuffer())); } }, h('img', { src: URL.createObjectURL(blob), alt: '' }), h('span', {}, label));
    let doc;
    try { doc = await openShelfPdf(b); } catch (e) { pics.replaceChildren(h('p', { class: 'error' }, e.message || "This PDF couldn't be read.")); return; }
    pages.replaceChildren(h('p', { class: 'empty-inline' }, 'Opening…'));
    const found = await pdfPictures(doc).catch(() => []);
    pics.replaceChildren(...(found.length ? found.map((p) => tile(p.label, p.blob)) : [h('p', { class: 'empty-inline' }, 'No pictures in this book.')]));
    const tiles = [];
    for (let n = 1; n <= Math.min(doc.numPages, 12); n++) { try { tiles.push(tile(pageLabel(n), await pdfPageCover(doc, n, 240))); } catch { /* skip it */ } }
    pages.replaceChildren(...(tiles.length ? tiles : [h('p', { class: 'empty-inline' }, 'No pages to use.')]));
    doc.destroy();
    return;
  }
  let book;
  try {
    book = await openShelfBook(b);
  } catch (e) { pics.replaceChildren(h('p', { class: 'error' }, shelfOpenError(e))); return; }
  const tile = (label, url, make) => h('button', { class: 'cover-tile', type: 'button', 'aria-label': label, title: label, onclick: async (e) => {
    e.currentTarget.classList.add('loading'); await setCover(await make()); } }, url ? h('img', { src: url, alt: '' }) : null, h('span', {}, label));
  // Pictures: skip tiny ones (icons, ornaments).
  const imgs = [];
  for (const path of (book.images || []).slice(0, 60)) {
    const bytes = await book.zip.read(path).catch(() => null);
    if (!bytes || bytes.length < 8000) continue;
    imgs.push(tile(path.split('/').pop(), book.blobUrl(path, bytes), () => makeCover(bytes)));
  }
  pics.replaceChildren(...(imgs.length ? imgs : [h('p', { class: 'empty-inline' }, 'No pictures in this book.')]));
  // Pages: the first dozen, each previewed as the cover it would make.
  const tiles = [];
  for (let i = 0; i < Math.min(book.chapters.length, 12); i++) {
    let node; try { node = await book.render(i); } catch { continue; }
    const img = node.querySelector?.('img');
    const text = (node.textContent || '').replace(/\s+/g, ' ').trim();
    if (!img && text.length < 2) continue;
    const blob = img ? null : await pageCover(book.chapterTitle(i) || b.title, text, b.title);
    const url = img ? img.src : URL.createObjectURL(blob);
    const label = book.chapterTitle(i) || pageLabel(i + 1);
    tiles.push(tile(label, url, async () => (img ? makeCover(await (await fetch(img.src)).arrayBuffer()) : blob)));
  }
  pages.replaceChildren(...(tiles.length ? tiles : [h('p', { class: 'empty-inline' }, 'No pages to use.')]));
}
// A cover made from a page's words: its heading large, then its opening lines, on the app's colours.
async function pageCover(heading, text, title) {
  const c = document.createElement('canvas'); c.width = 360; c.height = 540;
  const g = c.getContext('2d');
  g.fillStyle = '#f6efe0'; g.fillRect(0, 0, 360, 540);
  g.strokeStyle = '#8a6d3b'; g.lineWidth = 3; g.strokeRect(16, 16, 328, 508);
  const wrap = (str, font, color, x, y, maxW, lineH, maxLines) => {
    g.font = font; g.fillStyle = color;
    const cjk = /[\u3400-\u9fff]/.test(str), tokens = cjk ? [...str] : str.split(' ');
    let line = '', n = 0;
    for (const t of tokens) {
      const next = line ? line + (cjk ? '' : ' ') + t : t;
      if (g.measureText(next).width > maxW && line) { g.fillText(line, x, y); y += lineH; line = t; if (++n >= maxLines - 1) break; }
      else line = next;
    }
    if (line) { g.fillText(n >= maxLines - 1 ? line + '…' : line, x, y); y += lineH; }
    return y;
  };
  let y = wrap(heading.slice(0, 80), '600 30px Georgia, "Noto Serif SC", serif', '#3b2f1e', 36, 90, 288, 38, 4);
  wrap(text.slice(0, 400), '17px Georgia, "Noto Serif SC", serif', '#5a4a33', 36, y + 24, 288, 26, 12);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
}

// Open a shelf book at a place (from the shelf's notes or bookmarks): { chapter (a PDF's page index), frac, block }.
function openShelfBookAt(bookId, at) {
  const b = (lib.books || []).find((x) => x.id === bookId);
  if (!b) { toast('That book is no longer on your shelf.'); return; }
  lib.openAt = { book: b.id, ...at };
  openLibraryBook(b);
}
// Every shelf book's highlights and notes, newest first; each with its ⋯ to edit or delete it.
// (only: one book's, from its options on the shelf or its reader's ⋯; go(note): open it there, from inside the reader.)
async function shelfNotesPage(only = null, { go = null } = {}) {
  const books = only ? [only] : lib.books || (lib.books = (await api('GET', '/api/library')).books);
  await Promise.all(books.map(async (b) => {
    try { lib.notes.set(b.id, (await api('GET', `/api/library/${b.id}/notes`)).notes); } catch { if (!lib.notes.has(b.id)) lib.notes.set(b.id, []); }
  }));
  // Mine, or friends' (as in the Bible's notes): theirs in books they have, each opening in this person's copy when they
  // have the same book too.
  const myBooks = lib.books || books;
  const seg = h('div', { class: 'segmented notes-seg', role: 'group', 'aria-label': 'Whose notes' });
  const banner = h('div'), list = h('div', { class: 'b-notes-cards' }), sub = h('span');
  let close = () => {}, friendsList = null;
  const open = (b, n) => { close(); if (go && b.id === only?.id) go(n); else openShelfBookAt(b.id, { chapter: n.chapter, block: b.format === 'pdf' ? 0 : n.start.verse }); };
  const draw = async () => {
    const mine = state.notesTab !== 'friends';
    seg.replaceChildren(
      h('button', { 'aria-pressed': String(mine), onclick: () => { state.notesTab = 'mine'; saveScreen(); draw(); } }, 'Mine'),
      h('button', { 'aria-pressed': String(!mine), onclick: () => { state.notesTab = 'friends'; saveScreen(); draw(); } }, "Friends'"));
    banner.replaceChildren();
    if (mine) {
      const all = books.flatMap((b) => (lib.notes.get(b.id) || []).map((n) => [b, n])).sort(([, x], [, y]) => newestFirst(x, y));
      const opened = await openedShelfBooks(all.map(([b]) => b));
      const places = await Promise.all(all.map(([b, n]) => placeIn(b, opened.get(b.id), n.chapter, n.page, null, { block: n.start.verse, endBlock: n.end.verse })));
      if (state.notesTab === 'friends') return;
      let left = all.length;
      const count = () => { sub.textContent = notesCount(left, only ? only.title : tr('Shelf'), !!only); };
      count();
      list.replaceChildren(...(all.length ? all.map(([b, n], i) => listNoteCard(n, { title: places[i].main, over: only ? null : b.title, under: places[i].sub, close,
        onRemoved: () => { left--; count(); }, onClick: () => open(b, n) }))
        : [h('p', { class: 'empty-inline' }, only ? 'No highlights or notes in this book yet. Hold a word to select text, then pick a colour or Note.'
          : 'No highlights or notes in your books yet. Hold a word to select text, then pick a colour or Note.')]));
      return;
    }
    if (!friendsList) {
      list.replaceChildren(h('p', { class: 'empty-inline' }, 'Loading…'));
      try { friendsList = (await api('GET', `/api/friends/library-notes${only ? `?lib=${only.id}` : ''}`)).notes; }
      catch { friendsList = []; banner.replaceChildren(h('p', { class: 'error' }, "Couldn't load friends' notes. Check your connection.")); }
    }
    if (state.notesTab !== 'friends') return;
    const notes = [...friendsList].sort(newestFirst);
    const mineOf = (n) => myBooks.find((b) => b.id === n.lib) || null;
    const opened = await openedShelfBooks(notes.map(mineOf).filter(Boolean));
    const places = await Promise.all(notes.map((n) => { const b = mineOf(n); return b ? placeIn(b, opened.get(b.id), n.chapter, n.page, null, { block: n.start.verse, endBlock: n.end.verse }) : null; }));
    if (state.notesTab !== 'friends') return;
    sub.textContent = notesCount(notes.length, only ? only.title : tr('Shelf'), !!only);
    list.replaceChildren(...(notes.length ? notes.map((n, i) => {
      const b = mineOf(n);
      return noteCard(n, { friend: true, title: places[i]?.main || (n.page ? pageLabel(n.page) : undefined), over: only ? null : b?.title || n.libBook?.title, under: b ? places[i].sub : tr('Not on your shelf'),
        onClick: b ? () => open(b, n) : null });
    }) : [h('p', { class: 'empty-inline' }, "Nothing here yet. Friends' notes appear once they turn on “Can see my notes” for you.")]));
  };
  readerPage('Notes', sub, (c) => { close = c; return h('div', { class: 'toc-list b-notes-list' }, seg, banner, list); });
  draw();
}
// The shelf books' bookmarks (or one book's), each with its book, chapter (or printed page), opening the book there.
async function shelfBookmarksPage(only = null, { go = null } = {}) {
  const which = (x) => (x.kind === 'book' || x.kind === 'pdf') && (!only || x.book === only.id);
  const books = lib.books || (lib.books = await api('GET', '/api/library').then((r) => r.books).catch(() => []));
  const byId = new Map(books.map((b) => [b.id, b]));
  if (only) byId.set(only.id, only);
  const marks = (bookmarks.list || []).filter(which);
  const opened = await openedShelfBooks(marks.map((x) => byId.get(x.book)).filter(Boolean));
  const places = new Map(await Promise.all(marks.map(async (x) => {
    const b = byId.get(x.book);
    return [x, b ? await placeIn(b, opened.get(b.id), x.chapter, null, x.kind === 'pdf' ? x.label : null, { frac: x.frac ?? 0 }) : { main: x.label }];
  })));
  bookmarksPage(only ? only.title : tr('Shelf'), which, go || ((x) => openShelfBookAt(x.book, { chapter: x.chapter, frac: x.frac || 0 })), {
    describe: (x) => ({ over: only ? null : byId.get(x.book)?.title || x.title, ...(places.get(x) || { main: x.label }) }) });
}
// These ebooks (once each), opened: book id -> book.
async function openedShelfBooks(list) {
  const opened = new Map();
  await Promise.all([...new Set(list)].map(async (b) => {
    if (b.format === 'pdf') return; // (a PDF's headings are read from its pages)
    try { opened.set(b.id, await openShelfBook(b)); } catch { /* by number then */ }
  }));
  return opened;
}
// Where in a book, by name from its contents (an ebook's, or a PDF's outline): the chapter, and under it the parts it's
// in (subtitle › lesson › section …); a PDF adds its page as printed. A number is shown only where the book prints one:
// an ebook's heading at that place, when it has a number its contents leave out ("Chapter 2: The Beginning"), is used
// instead. Without contents: a PDF's page; an ebook's chapter heading as printed, else "Chapter n".
// where (an ebook): { block } (a note's paragraph) or { frac } (a bookmark's place down the chapter).
async function placeIn(b, book, chapter, printed = null, pageText = null, where = {}) {
  if (b.format === 'pdf') return { main: pageText || pageLabel(printed || chapter + 1) }; // A PDF: only its page number, as printed.
  // An ebook: only what's printed — the chapter's heading and the subtitle above the place, not its contents' names.
  const seen = await printedPlace(b, book, chapter, where);
  if (seen) return seen;
  // (Nothing printed: the book's contents, the chapter's level as printed and the sections under it, without numbers.)
  const toc = book?.toc || [];
  let at = -1;
  toc.forEach((t, k) => { if (t.chapter <= chapter) at = k; });
  if (at < 0) return { main: book?.chapterTitle?.(chapter) || await printedHeading(b, book, { chapter, anchor: '', label: '' }) || chapterLabel(chapter) };
  let path = [toc[at]];
  for (let k = at - 1; k >= 0 && path[0].depth > 0; k--) if (toc[k].depth < path[0].depth) path.unshift(toc[k]);
  if (path.length > 1) path = path.filter((t) => !WRAPPER.test(t.label.trim()));
  // A Bible's chapter ("撒下-2Sa 21" under "撒母耳记下 (2Samuel)", under "旧约"): just the book's full name and the chapter.
  const labels = path.map((t) => t.label);
  const last = /^(.*?)[\s.:：-]*(\d{1,3})$/u.exec(labels.at(-1) || '');
  if (labels.length > 1 && last && shortFor(last[1], labels.at(-2))) return { main: `${withoutNumbers(labels.at(-2))} ${last[2]}`, sub: null };
  const heads = await Promise.all(path.map(async (t) => await printedHeading(b, book, t) || t.label));
  const CHAPTER = /\bchapter\s+[\divxlc]+\b|第\s*[\d一二三四五六七八九十百千零〇两]+\s*章/i;
  let c = heads.length - 1;
  while (c > 0 && !CHAPTER.test(heads[c])) c--;
  return { main: heads[c], sub: labels.slice(c + 1).map(withoutNumbers).join(' › ') || null };
}
const NUMBER_ONLY = /^(第\s*[\d一二三四五六七八九十百千零〇两]+\s*[章节節课課卷篇部回讲講单元]|(chapter|part|lesson|section|unit|book|day|week)\s+([\divxlc]+|[a-z]+)|[\divxlc]+[.)]?)$/i;
// The headings printed above a place in an ebook's chapter: the chapter's (the highest-level heading before it — in a
// Bible without headings, its short title line, "撒下-2Sa 21") and the subtitle (the nearest heading between that and the
// place). Looks back through earlier files of the book when this one has none (a chapter split over files).
async function printedPlace(b, book, chapter, { block = 0, endBlock = 0, frac = null } = {}) {
  for (let ch = chapter, back = 0; ch >= 0 && back < 6; ch--, back++) {
    const d = await renderedChapter(b, book, ch);
    if (!d) return null;
    const blocks = [...d.querySelectorAll(BOOK_BLOCKS)].filter((el) => !el.querySelector(BOOK_BLOCKS));
    let upTo = blocks.length;
    if (ch === chapter) upTo = block ? Math.min(block, blocks.length) : frac != null ? Math.max(1, Math.ceil(frac * blocks.length)) : blocks.length;
    // (A heading that's only a number — 第二节, Chapter 2 — has its title in the heading right after it: that counts too.)
    while (upTo < blocks.length && upTo > 0 && NUMBER_ONLY.test(textOf(blocks[upTo - 1])) && /^H[1-6]$/.test(blocks[upTo].tagName)) upTo++;
    const firstLong = blocks.findIndex((el) => textOf(el).length > 80);
    let heads = [];
    blocks.slice(0, upTo).forEach((el, i) => {
      const text = textOf(el);
      if (!text || text.length > 100) return;
      const tag = /^H([1-6])$/.exec(el.tagName);
      const allLink = el.querySelector('a, .bk-link') && [...el.querySelectorAll('a, .bk-link')].map(textOf).join('') === text;
      if (tag) heads.push({ text, level: +tag[1], i });
      // A short title line before the text begins (not a link, not a sentence, not one leading into what follows —
      // "Imagine the following scenario:"): a heading in all but name.
      else if ((firstLong < 0 || i < firstLong) && text.length <= 60 && !allLink && !/[.。!?！？”":：]$/.test(text)) heads.push({ text, level: 0, lead: true, i });
    });
    // A number-only heading and the heading right after it are one title: "第二节 保险合同的主体", "Chapter 2 The Beginning".
    heads = heads.reduce((out, x) => {
      const prev = out.at(-1);
      if (prev && prev.i === x.i - 1 && NUMBER_ONLY.test(prev.text) && !NUMBER_ONLY.test(x.text)) out[out.length - 1] = { ...prev, text: `${prev.text} ${x.text}`, level: Math.min(prev.level, x.level), i: x.i };
      else out.push(x);
      return out;
    }, []);
    // Title lines count above the headings only at the top, before the first heading; after one, they don't.
    const firstHead = heads.findIndex((x) => !x.lead);
    const cand = firstHead < 0 ? heads : heads.filter((x, k) => !x.lead || k < firstHead);
    if (!cand.length) continue;
    const top = Math.min(...cand.map((x) => x.level));
    // The chapter: a title line's first (the chapter's own title, above its subtitle); a heading's last of its level
    // (this chapter's, in a file that holds more than one). The subtitle: the nearest heading under it before the place.
    const c = top === 0 ? cand.findIndex((x) => x.level === 0) : cand.map((x) => x.level).lastIndexOf(top);
    const sub = cand.slice(c + 1).filter((x) => x.level > top || x.level === 0).at(-1);
    let main = cand[c].text;
    // A Bible's verse, as printed at the place ("Psa 55:1 …"; a line in the other language without one: the one above).
    const REF = /^[^:：\d]{0,12}?(?:\d\s?\p{L}+\.?\s+)?(\d{1,3})\s*[:：]\s*(\d{1,3})(?!\d)/u; // ("Psa 55:1", "2Sa 21:1", "创 1:1")
    if (ch === chapter && blocks.filter((el) => REF.test(textOf(el).slice(0, 24))).length >= 3) { // (a Bible's chapter: verses printed with their references)
      const verseAt = (i) => { for (let k = i; k >= 0 && k > i - 12; k--) { const m = REF.exec(textOf(blocks[k]).slice(0, 24)); if (m) return m; } return null; };
      const v1 = verseAt(upTo - 1), v2 = endBlock ? verseAt(Math.min(endBlock, blocks.length) - 1) : null;
      if (v1) {
        const range = v2 && v2[1] === v1[1] && +v2[2] > +v1[2] ? `${v1[2]}–${v2[2]}` : v1[2];
        main = new RegExp(`\\b${v1[1]}$`).test(main) ? `${main}:${range}` : `${main} ${v1[1]}:${range}`;
      }
    }
    return { main, sub: sub?.text || null };
  }
  return null;
}
const textOf = (el) => { const c = el.cloneNode(true); c.querySelectorAll('br').forEach((br) => br.replaceWith(' '));
  c.querySelectorAll('sup a, a sup').forEach((x) => { if (/^\s*\[?\d{1,3}\]?\s*$/.test(x.textContent)) x.remove(); });
  return c.textContent.replace(/\[\d{1,3}\]/g, '').replace(/\s+/g, ' ').trim(); };
async function renderedChapter(b, book, ch) {
  if (!book?.render || ch < 0 || ch >= (book.chapters?.length ?? Infinity)) return null;
  const key = `${b.id}:${ch}`;
  if (!chapterPages.has(key)) chapterPages.set(key, book.render(ch).then((f) => { const d = document.createElement('div'); d.append(f); return d; }).catch(() => null));
  return chapterPages.get(key);
}
// Is short a short form of full ("撒下-2Sa" of "撒母耳记下 (2Samuel)", "Gen" of "Genesis")? Its letters and digits, in order, in full's.
function shortFor(short, full) {
  const keep = (x) => String(x).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const a = keep(short), b = keep(full);
  if (!a || a.length >= b.length) return false;
  let i = 0;
  for (const ch of b) if (ch === a[i]) i++;
  return i === a.length && a[0] === b[0];
}
// A name without its numbers ("58 We will see …", "Space debris 84", "Lesson 5: Mercy" → "Mercy"): the numbers kept are
// only the printed page (a PDF) and the chapter (an ebook), shown apart. ("2Samuel", a name, isn't a number.)
function withoutNumbers(label) {
  const out = String(label)
    .replace(/\b(chapter|part|lesson|section|unit|book|volume|vol\.?|day|week|session|module|step|appendix|no\.?)\s+(\d+(?:[.:：]\d+)*)\s*[:：.,，-]?\s*/giu, '')
    .replace(/第\s*[\d一二三四五六七八九十百千零〇两]+\s*[章节節课課卷篇部回]\s*[:：.,，-]?\s*/gu, '')
    .replace(/(^|[\s(（\[·…,，:：-])\d+(?:[.:：]\d+)*(?=$|[\s)）\].·…,，:：;-])/gu, '$1')
    .replace(/[(（\[]\s*[)）\]]/g, '').replace(/\s+/g, ' ').replace(/^[\s.·…,，:：;-]+|[\s.·…,，:：;-]+$/gu, '').trim();
  return out || label;
}
// A contents entry that only holds the others ("Contents", "Table of contents", "目录") isn't a part of the book.
const WRAPPER = /^(contents|table of contents|toc|bookmarks|目录|目錄)$/i;
// The heading printed at a contents entry in an ebook, if it numbers what the entry doesn't (its label: '' = any heading).
const NUMBERED = /\d|\b[ivxlc]+\b|[一二三四五六七八九十百千零〇两]/i;
const chapterPages = new Map(); // `${book id}:${chapter}` -> the chapter, rendered (once)
async function printedHeading(b, book, entry) {
  if (!book?.render || (entry.label && NUMBERED.test(entry.label))) return null;
  const key = `${b.id}:${entry.chapter}`;
  if (!chapterPages.has(key)) chapterPages.set(key, book.render(entry.chapter).then((f) => { const d = document.createElement('div'); d.append(f); return d; }).catch(() => null));
  const d = await chapterPages.get(key);
  if (!d) return null;
  const heads = [...d.querySelectorAll('h1, h2, h3, h4, h5, h6')];
  const el = entry.anchor ? d.querySelector(`[id="${CSS.escape(ANCHOR_PREFIX + entry.anchor)}"]`) : null; // (ids as rendered)
  const hd = !el ? heads[0] : /^H[1-6]$/.test(el.tagName) ? el : el.querySelector('h1, h2, h3, h4, h5, h6')
    || heads.find((x) => el.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING);
  hd?.querySelectorAll('br').forEach((br) => br.replaceWith(' ')); // ("Chapter 2⏎Title" reads "Chapter 2 Title")
  const text = hd?.textContent.replace(/\[\d{1,3}\]|[*†‡]+$/g, '').replace(/\s+/g, ' ').trim() || ''; // (no footnote marks)
  if (!text || text.length > 80 || !NUMBERED.test(text)) return null;
  const want = entry.label.toLowerCase().replace(/\s+/g, ' ').trim();
  return !want || text.toLowerCase().includes(want) ? text : null;
}
// An EPUB on the shelf, in the Bible reader: its translations side by side, if it's been added as a Bible. If not, it's
// offered to be added (the app reads its books, chapters and verses and shows what it found first), and once added
// the new Bibles open. (From the shelf's book options and the ebook reader's ⋯.)
async function openAsBible(b) {
  const found = await bibleVersionsOf(b);
  if (found.length) {
    if (state.tab === 'book') saveBookPosition(true);
    state.version = found[0].id; store.set('version', state.version);
    state.parallel = found[1]?.id || null; store.set('parallel', state.parallel);
    clearSelection(); state.tab = 'read'; render();
    toast(found.map((v) => v.short).join(' + '));
    return;
  }
  if (!await confirmSheet({ title: 'Open as Bible', message: `“${b.title}” isn't in the Bible reader yet. Add it as a Bible? The app reads its books, chapters and verses and shows you what it found first.`, action: 'Add as Bible', danger: false })) return;
  checkBibleEpub(authFetch(`/api/library/${b.id}/file`).then((r) => r.arrayBuffer()), b.title, null, null, (added) => {
    if (state.tab === 'book') saveBookPosition(true);
    state.version = added[0].id; store.set('version', state.version);
    state.parallel = added[1]?.id || null; store.set('parallel', state.parallel);
    clearSelection(); state.tab = 'read'; render();
  });
}
// Open as Bible, and the books to add a commentary from, are offered only for an EPUB or MOBI whose details say it's a Bible (圣经 / 聖經 / Bible in its title, authors,
// publisher, subjects or description): from the shelf's title and author, and all of the book's own details once it's been opened.
const BIBLE_WORD = /圣经|聖經|bible/i;
function bibleOnShelf(b, info = lib.opened.get(b.id) && epubInfo(lib.opened.get(b.id))) {
  if (!isEbook(b)) return false;
  const i = info || {};
  return [b.title, b.author, i.title, ...(i.authors || []), ...(i.contributors || []), i.publisher, ...(i.subjects || []), i.description]
    .some((v) => typeof v === 'string' && BIBLE_WORD.test(v));
}
function bookOptions(b, { onSaved = renderLibrary, onDeleted = renderLibrary } = {}) {
  // Open in the Bible reader (adding it as a Bible first, when it isn't one yet).
  const bibleRow = h('button', { class: 'option-row', type: 'button', onclick: () => { closeSheet(); openAsBible(b); } }, svg(ICONS.read), h('span', {}, 'Open as Bible'));
  // A new cover: a picture from the book, a page of the book, or a photo from the phone — shrunk to a small JPEG.
  const setCover = async (cover) => {
    if (!cover) { toast("That picture couldn't be used."); return; }
    try {
      await authFetch(`/api/library/${b.id}/cover`, { method: 'PUT', body: cover });
      b.hasCover = true;
      const old = lib.covers.get(b.id); if (old) URL.revokeObjectURL(old);
      lib.covers.delete(b.id);
      closeSheet(); closePicker?.(); toast('Cover changed'); onSaved();
    } catch (e) { toast(e instanceof OfflineError ? "You're offline. Try again when you're connected." : e.message); }
  };
  let closePicker = null;
  const coverInput = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
    const f = coverInput.files[0];
    if (f) setCover(await makeCover(await f.arrayBuffer()));
  } });
  const chooseCover = () => coverPicker(b, { setCover, fromPhone: () => coverInput.click(), onOpen: (close) => { closePicker = close; } });
  let closeSheet = () => {};
  openSheet((close) => {
    closeSheet = close;
    const input = h('input', { value: b.title, maxlength: 200, required: true });
    return [
      h('h2', {}, 'Book options'),
      h('label', { class: 'field' }, h('span', {}, 'Title'), input),
      h('p', { class: 'handle-sub' }, `${b.format.toUpperCase()} · ${(b.size / 1048576).toFixed(b.size < 10485760 ? 1 : 0)} MB${b.local ? ` · ${tr('On this phone only (over 100 MB)')}` : ''}`),
      // Other ways to open it, and its cover.
      h('div', { class: 'option-rows' },
        bibleOnShelf(b) ? bibleRow : null,
        h('button', { class: 'option-row', type: 'button', onclick: () => { close(); moveToFolder(b, onSaved); } }, svg(ICONS.folder),
          h('span', {}, 'Move to folder…'), folderOf(b) ? h('span', { class: 'sort-dir' }, lib.folders.find((f) => f.id === folderOf(b))?.name || '') : null),
        h('button', { class: 'option-row', type: 'button', onclick: () => { close(); shelfNotesPage(b); } }, svg(ICONS.notes), h('span', {}, 'Notes')),
        h('button', { class: 'option-row', type: 'button', onclick: () => { close(); shelfBookmarksPage(b); } }, svg(ICONS.bookmarks), h('span', {}, 'Bookmarks')),
        h('button', { class: 'option-row', type: 'button', onclick: () => (isEbook(b) || b.format === 'pdf' ? chooseCover() : coverInput.click()) }, svg(ICONS.image), h('span', {}, 'Change cover')),
        h('button', { class: 'option-row', type: 'button', onclick: () => { close(); shelfBookInfo(b); } }, svg(ICONS.info), h('span', {}, 'Book info')),
        coverInput),
      h('div', { class: 'sheet-actions' },
        h('button', { class: 'text-btn danger', type: 'button', onclick: async () => {
          const fromIt = (state.commentaries || store.get('commentaries', null) || []).filter((c) => c.own && c.lib?.id === b.id);
          const message = `${tr(`“${b.title}” and its highlights and notes will be removed from your shelf.`)}${fromIt.length ? ` ${tr(`The commentary read from it goes too: ${fromIt.map((c) => c.name).join(', ')}.`)}` : ''}`;
          if (!await confirmSheet({ title: 'Delete this book?', message })) return;
          try {
            await api('DELETE', `/api/library/${b.id}`); close(); toast('Book deleted');
            // (Off the shelf at once: the list it's drawn from, and its cover.)
            lib.books = (lib.books || []).filter((x) => x.id !== b.id); store.set(`library.${uid()}`, lib.books);
            const cover = lib.covers.get(b.id); if (cover) { URL.revokeObjectURL(cover); lib.covers.delete(b.id); }
            onDeleted();
            forgetKeptBook(b.id); lib.opened.delete(b.id);
            if (fromIt.length) {
              const saved = state.auth?.user.commentaries;
              if (Array.isArray(saved)) saveMyCommentaryIds(saved.filter((id) => !fromIt.some((c) => c.id === id)));
              state.commentaries = null; store.del('commentaries');
            }
          } catch (e) { toast(e.message); }
        } }, 'Delete'),
        h('span', { class: 'spacer' }),
        h('button', { class: 'text-btn', type: 'button', onclick: close }, 'Cancel'),
        h('button', { class: 'filled-btn', type: 'button', onclick: async () => {
          try { const r = await api('PUT', `/api/library/${b.id}`, { title: input.value }); b.title = r.book.title; close(); onSaved(); } catch (e) { toast(e.message); }
        } }, 'Save')),
    ];
  }, { label: 'Book options' });
}

// The person's own Bible versions imported from this ebook: linked by its fingerprint, or — for versions imported before
// that was recorded — recognised from the title ("HOLY BIBLE (ESV-CUV)" -> ESV and 和合本), then linked for next time.
async function bibleVersionsOf(b) {
  if (!isEbook(b)) return [];
  const own = (await loadVersions().catch(() => state.versions || [])).filter((v) => v.mine);
  let found = b.sha256 ? own.filter((v) => v.source === b.sha256) : [];
  if (!found.length && /bible|圣经|聖經|和合|新约|新約/i.test(b.title)) {
    const shorts = [...KNOWN_VERSIONS, ...KNOWN_CHINESE].filter(([re]) => re.test(b.title)).map(([, short]) => short);
    // Versions not linked to an ebook yet come first; failing those, any with the same short name (the same translation).
    found = own.filter((v) => !v.source && shorts.includes(v.short));
    if (b.sha256) for (const v of found) { v.source = b.sha256; api('PUT', `/api/my-versions/${v.id}`, { source: b.sha256 }).catch(() => {}); }
    if (!found.length) found = own.filter((v) => shorts.includes(v.short));
  }
  // In the ebook's own order: its translations are imported (and listed by the server) in the order the book prints them.
  return found.slice(0, 2);
}

/* ----- Bookmarks, in every reader (the Bible, shelf books, PDFs): kept with the account ----- */
// Each: { id, kind: 'bible' | 'book' | 'pdf', book (a Bible book, or a shelf book's id), chapter (a Bible chapter; a
// book's part, or a PDF's page, counted from 0), verse / frac (the place in it), version, label, title, createdAt }.
const bookmarks = { list: null };
async function loadBookmarks() {
  try { bookmarks.list = (await api('GET', '/api/bookmarks')).bookmarks; store.set(`bookmarks.${uid()}`, bookmarks.list); }
  catch { bookmarks.list ??= store.get(`bookmarks.${uid()}`, []); }
  refreshBookmarkButtons();
  return bookmarks.list;
}
function saveBookmarks() {
  store.set(`bookmarks.${uid()}`, bookmarks.list);
  refreshBookmarkButtons();
  api('PUT', '/api/bookmarks', { bookmarks: bookmarks.list }).catch((e) => toast(e instanceof OfflineError ? "You're offline: the bookmark is kept on this phone for now." : e.message));
}
const bookmarkAt = (kind, book, chapter) => (bookmarks.list || []).find((b) => b.kind === kind && b.book === book && b.chapter === chapter);
// Bookmark the place (one per chapter or page), or take the bookmark off if there is one.
function toggleBookmark(place) {
  bookmarks.list ||= store.get(`bookmarks.${uid()}`, []);
  const had = bookmarkAt(place.kind, place.book, place.chapter);
  bookmarks.list = had ? bookmarks.list.filter((b) => b !== had) : [...bookmarks.list, { ...place, id: newId(), createdAt: Date.now() }];
  saveBookmarks();
  toast(had ? 'Bookmark removed' : 'Bookmarked');
}
// In every reader: a bookmark button in the title bar (filled when this chapter or page has one; a tap adds it or takes
// it off), and Bookmarks (the list) in the ⋯ menu.
const bookmarkButtons = new Set();
function bookmarkButton(place) {
  const btn = h('button', { class: 'icon-btn bm-btn', type: 'button', 'aria-pressed': 'false', onclick: () => { let p = null; try { p = place(); } catch { /* still opening */ } if (p) toggleBookmark(p); } }, svg(ICONS.bookmark));
  btn.refresh = () => {
    let p = null;
    try { p = place(); } catch { /* (the reader still opening) */ }
    const on = !!(p && bookmarkAt(p.kind, p.book, p.chapter));
    btn.setAttribute('aria-pressed', String(on));
    const label = tr(on ? 'Remove bookmark' : 'Bookmark'); btn.setAttribute('aria-label', label); btn.title = label;
  };
  btn.refresh();
  for (const b of bookmarkButtons) if (!b.isConnected && b !== btn) bookmarkButtons.delete(b);
  bookmarkButtons.add(btn);
  return btn;
}
const refreshBookmarkButtons = () => bookmarkButtons.forEach((b) => b.isConnected && b.refresh());
function bookmarkItems(place, list) {
  return [{ id: 'bookmarks', label: 'Bookmarks', icon: ICONS.bookmarks, action: list }];
}
// A reader's bookmarks as a full page, newest first; a tap goes there; slide one to the left for its trash can.
// describe(bookmark): { over, main, sub } — its book above, where it is, and a section under it (the shelf's list).
function bookmarksPage(sub, which, go, { describe = null } = {}) {
  const marks = (bookmarks.list || []).filter(which).sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)); // newest first
  readerPage('Bookmarks', sub, (close) => h('div', { class: 'toc-list' }, ...(marks.length ? marks.map((b) => {
    const remove = () => { if (!row.isConnected) return; bookmarks.list = bookmarks.list.filter((x) => x !== b); saveBookmarks(); row.remove(); };
    // (On the finger lifting, not the click: a phone holds back the click of a tap just after the slide.)
    let down = null;
    const trash = h('button', { class: 'row-trash', type: 'button', 'aria-label': 'Remove bookmark', title: 'Remove bookmark', onclick: remove,
      onpointerdown: (e) => { down = { x: e.clientX, y: e.clientY, id: e.pointerId }; },
      onpointerup: (e) => {
        if (down && e.pointerId === down.id && e.pointerType !== 'mouse' && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 12) {
          remove();
          // (The tap's own click, if it comes, would land on the row moving up into its place: it's swallowed.)
          const swallow = (c) => { c.preventDefault(); c.stopPropagation(); document.removeEventListener('click', swallow, true); };
          document.addEventListener('click', swallow, true); setTimeout(() => document.removeEventListener('click', swallow, true), 600);
        }
        down = null;
      } }, svg(ICONS.trash));
    const front = h('button', { class: 'bookmark-go', type: 'button', onclick: () => { if (row.classList.contains('open')) { row.classList.remove('open'); return; } close(); go(b); } },
      svg(ICONS.bookmark), (() => {
        const d = describe ? describe(b) : { main: b.label };
        return h('span', { class: 'bookmark-label' }, d.over ? h('span', { class: 'bookmark-book' }, d.over) : null, h('span', {}, d.main),
          d.sub ? h('span', { class: 'bookmark-sub' }, d.sub) : null);
      })(),
      h('span', { class: 'bookmark-when' }, new Date(b.createdAt).toLocaleDateString(LANG === 'zh' ? 'zh-CN' : undefined)));
    const row = h('div', { class: 'bookmark-row' }, trash, front);
    slideToReveal(row, front);
    return row;
  }) : [h('p', { class: 'empty-inline' }, 'No bookmarks yet. Tap the bookmark at the top to keep your place.')])));
}
// A list row that slides left to show what's behind it (a trash can) — one open at a time; a tap closes it again.
function slideToReveal(row, front, width = 80) {
  let g = null;
  row.style.setProperty('--reveal', `${width}px`);
  front.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    row.parentElement?.querySelectorAll('.open').forEach((r) => { if (r !== row) r.classList.remove('open'); });
    g = { x: e.clientX, y: e.clientY, open: row.classList.contains('open'), horiz: null };
  });
  front.addEventListener('pointermove', (e) => {
    if (!g) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (g.horiz === null && Math.hypot(dx, dy) > 8) g.horiz = Math.abs(dx) > Math.abs(dy);
    if (!g.horiz) return;
    const x = Math.max(-width, Math.min(0, (g.open ? -width : 0) + dx));
    row.classList.add('sliding');
    front.style.transition = 'none'; front.style.transform = `translateX(${x}px)`;
  });
  const end = (e) => {
    if (!g) return;
    const { horiz, open, x: x0 } = g; g = null;
    front.style.transition = ''; front.style.transform = '';
    setTimeout(() => row.classList.remove('sliding'), 220);
    if (!horiz) return;
    const dx = e.clientX - x0;
    row.classList.toggle('open', open ? dx < width * 0.4 : dx < -width * 0.5);
    const swallow = (c) => { c.preventDefault(); c.stopPropagation(); front.removeEventListener('click', swallow, true); };
    front.addEventListener('click', swallow, true); setTimeout(() => front.removeEventListener('click', swallow, true), 300); // (a slide isn't a tap)
  };
  front.addEventListener('pointerup', end);
  front.addEventListener('pointercancel', end);
}

/* ----- Shared by every reader (shelf books, PDFs, books opened from a chat) ----- */
// Gestures: how to use the page, for each kind of reader (in its ⋯ menu, near the end, before the language switch).
const GESTURES = {
  bible: [
    ['Tap at an edge, or swipe', 'Next or previous chapter'],
    ['Tap in the middle', 'Show or hide the bars'],
    ['Hold a word', 'Select text; drag the handles to select more'],
    ['Double tap a word', 'Its dictionary entry'],
    ['Tap a verse number twice, or hold it', 'Select the whole verse'],
    ['Tap a highlight', 'Its note'],
    ['Read on down the page', 'The bars slide away'],
  ],
  book: [
    ['Tap at an edge, or swipe', 'Next or previous chapter'],
    ['Tap in the middle', 'Show or hide the bars'],
    ['Hold a word', 'Select text; drag the handles to select more'],
    ['Double tap a word', 'Its dictionary entry'],
    ['Tap a highlight', 'Its note'],
    ['Tap a link', 'Go to that place in the book'],
  ],
  pdf: [
    ['Tap at the left or right edge', 'Next or previous page (enlarged: the next or previous part)'],
    ['Tap at the top or bottom edge (enlarged)', 'Up or down'],
    ['Tap a corner (enlarged)', 'The part that way, diagonally (else as a tap on that side)'],
    ['Double tap at an edge', 'Straight to the next or previous page'],
    ['Double tap elsewhere', 'Zoom: whole page, 2×, 2.5×'],
    ['Tap in the middle', 'Show or hide the bars and buttons'],
    ['One finger (enlarged)', 'Move the page'],
    ['Two fingers (enlarged)', 'Move the page as it is'],
    ['Hold a word', 'Select text; drag the handles to select more'],
    ['Tap a highlight', 'Its note'],
  ],
  commentary: [
    ['Swipe', 'Next or previous commentary'],
    ['Tap in the middle', 'Show or hide the bars'],
    ['Hold a word', 'Select text; drag the handles to select more'],
    ['Double tap a word', 'Its dictionary entry'],
  ],
  preview: [
    ['Tap at an edge, or swipe', 'Next or previous chapter'],
    ['Tap in the middle', 'Show or hide the bars'],
  ],
};
function gesturesSheet(kind) {
  openSheet(() => [h('h2', {}, 'Gestures'),
    h('div', { class: 'info-rows' }, ...GESTURES[kind].map(([g, does]) => h('div', { class: 'info-row' }, h('span', { class: 'info-label' }, g), h('span', { class: 'info-value' }, does))))], { label: 'Gestures' });
}
const gesturesItem = (kind) => ({ id: `gestures-${kind}`, label: 'Gestures', icon: ICONS.hand, action: () => gesturesSheet(kind) });
// What a book says about itself — an EPUB's details, a PDF's document properties — as one plain record.
function epubInfo(book) {
  const i = book.info || {};
  return { title: book.title, authors: i.authors?.length ? i.authors : [book.author].filter(Boolean), contributors: i.contributors, publisher: i.publisher,
    date: i.date, language: book.lang, isbn: i.isbn, subjects: i.subjects, description: i.description, rights: i.rights, parts: book.chapters?.length };
}
async function pdfInfo(doc) {
  let info = {}, xmp = null;
  try { ({ info = {}, metadata: xmp } = await doc.getMetadata()); } catch { /* none */ }
  const x = (k) => { try { const v = xmp?.get(k); return Array.isArray(v) ? v.join(', ') : v || ''; } catch { return ''; } };
  const pdfDate = (d) => { const m = /^D:(\d{4})(\d{2})?(\d{2})?/.exec(d || ''); return m ? [m[1], m[2], m[3]].filter(Boolean).join('-') : ''; };
  return { title: info.Title || x('dc:title'), authors: [info.Author || x('dc:creator')].filter(Boolean), publisher: x('dc:publisher'),
    date: x('xmp:createdate')?.slice(0, 10) || pdfDate(info.CreationDate), language: x('dc:language') || info.Language || '',
    subjects: [info.Subject, info.Keywords].filter(Boolean), description: x('dc:description'), rights: x('dc:rights'),
    made: [info.Creator, info.Producer].filter(Boolean).join(' · '), pages: doc.numPages };
}
// Book info: what's known about a book (its own details, and the shelf's: format, size, added), in a sheet. Any book.
function bookInfoSheet(i, b = null) {
  const row = (label, value) => (value && String(value).trim() ? h('div', { class: 'info-row' }, h('span', { class: 'info-label' }, label), h('span', { class: 'info-value' }, value)) : null);
  const list = (v) => (Array.isArray(v) ? v.filter(Boolean).join(', ') : v);
  const date = (d) => { const t = /^\d{4}(-\d{2}(-\d{2})?)?/.exec(d || '')?.[0]; if (!t) return d; if (t.length === 4) return t; try { return new Date(t).toLocaleDateString(LANG === 'zh' ? 'zh-CN' : undefined, { year: 'numeric', month: t.length > 7 ? 'long' : 'long', ...(t.length > 7 ? { day: 'numeric' } : {}) }); } catch { return t; } };
  const size = b?.size ? fileSize(b.size) : null;
  const langName = (code) => { try { return new Intl.DisplayNames([LANG === 'zh' ? 'zh-CN' : 'en'], { type: 'language' }).of(code) || code; } catch { return code; } };
  openSheet(() => [h('h2', {}, i.heading || 'Book info'),
    h('div', { class: 'info-rows' },
      row(tr('Title'), i.title || b?.title),
      row(tr('Short name'), i.short),
      row(tr('Author'), list(i.authors)),
      row(tr('Contributors'), list(i.contributors)),
      row(tr('Publisher'), i.publisher),
      row(tr('Date'), date(i.date)),
      row(tr('Language'), i.language && langName(i.language)),
      row('ISBN', i.isbn),
      row(tr('Subjects'), list(i.subjects)),
      row(i.pages ? tr('Pages') : tr('Chapters'), i.pages || i.parts),
      row(tr('Books'), i.books),
      row(tr('Source'), i.source),
      row(tr('Format'), b?.format?.toUpperCase() || i.format),
      row(tr('Size'), size),
      row(tr('Added on'), b?.createdAt ? new Date(b.createdAt).toLocaleDateString(LANG === 'zh' ? 'zh-CN' : undefined) : null),
      row(tr('Made with'), i.made),
      row(tr('Rights'), i.rights)),
    i.description ? h('p', { class: 'info-desc' }, i.description) : null], { label: 'Book info' });
}
// A Bible version's info, in the same sheet as a book's: its name, year, language, how many books it has and where it
// came from; for one added from an ebook on the shelf, what that ebook says about itself too (publisher, ISBN…).
async function bibleInfo(id = state.version) {
  const v = versionInfo(id);
  const have = 66 - (v.missing?.length || 0);
  let more = {}, b = null;
  if (v.mine && v.source) {
    try {
      const books = lib.books || (await api('GET', '/api/library')).books;
      b = books.find((x) => x.sha256 === v.source && isEbook(x)) || null;
      if (b) more = epubInfo(await openShelfBook(b));
    } catch { /* offline: what's known here */ }
  }
  bookInfoSheet({ ...more, heading: 'Bible info', title: v.name, short: v.short, date: more.date || (v.year ? String(v.year) : ''), language: v.lang,
    books: v.mine ? `${have} / 66` : '66', source: v.mine ? tr(b ? 'Added from an ebook on your shelf' : 'Added from your own copy') : tr('Built in'),
    rights: more.rights || (v.mine ? '' : v.credit), parts: null }, b && { ...b, format: null });
}
// A shelf book's info (its file is opened to read what it says about itself).
async function shelfBookInfo(b) {
  try {
    if (b.format === 'pdf') { const doc = await openShelfPdf(b); const i = await pdfInfo(doc); doc.destroy(); return bookInfoSheet(i, b); }
    if (isEbook(b)) return bookInfoSheet(epubInfo(await openShelfBook(b)), b);
  } catch (e) { if (e instanceof OfflineError) { toast(shelfOpenError(e)); return; } }
  bookInfoSheet({ title: b.title, authors: [b.author].filter(Boolean) }, b);
}
// A full page over the reader (a book's contents, its notes): a back button, its heading and the book's title beside it.
// Back or Escape closes it. content(close) gives what's on it.
function readerPage(heading, sub, content, onOpen = null) {
  document.querySelector('.toc-page')?.remove();
  const close = () => { page.remove(); stopEscape(); };
  const page = h('div', { class: 'toc-page', role: 'dialog', 'aria-modal': 'true', 'aria-label': heading },
    titleBar({ back: close, backLabel: 'Back to the book', title: heading, sub: h('div', { class: 'fp-sub' }, sub), className: 'toc-head' }),
    content(close));
  page.close = close; // (a link that goes elsewhere closes it: closeReaderPages)
  document.body.append(page);
  const stopEscape = escapeCloses(close);
  requestAnimationFrame(() => { onOpen?.(page); page.querySelector('.tb-back').focus(); });
}
// Close the full pages over the screen (Notes, Bookmarks, a book's contents) and any sheets: a link is going elsewhere.
function closeReaderPages() {
  for (const close of [...openSheets.values()]) close();
  for (const p of document.querySelectorAll('.toc-page')) (p.close || (() => p.remove()))();
}
// A book's contents (an EPUB's or a text's), the part being read marked and in view; go(entry) opens one.
function bookContentsPage(book, title, chapter, go) {
  const entries = (book.toc.length ? book.toc : book.chapters.map((_, i) => ({ label: book.chapterTitle(i) || chapterLabel(i), chapter: i, depth: 0 })))
    .filter((t) => t.chapter >= 0);
  const here = entries.reduce((best, t, i) => (t.chapter <= chapter ? i : best), 0); // the last entry at or before it
  readerPage('Contents', title, (close) => h('div', { class: 'toc-list' }, ...entries.map((t, i) => h('button', {
    class: 'toc-item' + (i === here ? ' current' : ''), 'aria-current': i === here ? 'true' : null,
    style: `padding-left:${16 + Math.min(t.depth || 0, 4) * 18}px`, onclick: () => { close(); go(t); } }, t.label))),
  (page) => page.querySelector('.current')?.scrollIntoView({ block: 'center' }));
}
// Go to a page or a chapter by its number (1–max), from a small sheet.
// free: the number as typed is passed on (a page as printed, which may not be a plain count); range: [first, last] shown.
function askNumber(what, max, value, go, { free = false, range = [1, max] } = {}) {
  const page = what === 'page';
  const input = h('input', free ? { type: 'text', inputmode: 'numeric', value: String(value) } : { type: 'number', min: 1, max, inputmode: 'numeric', value: String(value) });
  const submit = (close) => {
    if (free) { if (input.value.trim()) { close(); go(input.value.trim()); } return; }
    const n = parseInt(input.value, 10); if (n >= 1) { close(); go(Math.min(n, max)); }
  };
  openSheet((close) => [h('h2', {}, page ? 'Go to page' : 'Go to chapter'),
    h('label', { class: 'field' }, h('span', {}, `${tr(page ? 'Page' : 'Chapter')} (${range[0]}–${range[1]})`), input),
    h('div', { class: 'sheet-actions' }, h('span', { class: 'spacer' }), h('button', { class: 'text-btn', type: 'button', onclick: close }, 'Cancel'),
      h('button', { class: 'filled-btn', type: 'button', onclick: () => submit(close) }, 'Go'))], { label: page ? 'Go to page' : 'Go to chapter' });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') document.querySelector('.sheet .filled-btn')?.click(); });
  setTimeout(() => { input.focus(); input.select(); }, 50);
}

// A shelf EPUB or text, opened once and kept while the app is open; and what to say if it can't be.
// (keep: kept on this phone after the first time — a book a commentary is read from.)
async function openShelfBook(b, { keep = false } = {}) {
  let book = lib.opened.get(b.id);
  if (!book) {
    const kept = keep && !isLocalBookId(b.id) ? await keptBook(b.id) : null;
    const buf = kept ? await kept.arrayBuffer() : await (await authFetch(`/api/library/${b.id}/file`)).arrayBuffer();
    if (keep && !kept && !isLocalBookId(b.id)) keepBook(b.id, buf);
    book = isEbook(b) ? await openEbook(buf) : openText(buf, b.title);
    lib.opened.set(b.id, book);
  }
  return book;
}
// A shelf book's bytes: kept on this phone, or from the server.
async function shelfBookBytes(b) {
  const kept = !isLocalBookId(b.id) && await keptBook(b.id);
  return kept ? kept.arrayBuffer() : (await authFetch(`/api/library/${b.id}/file`)).arrayBuffer();
}
// Books commentaries are read from, kept on this phone: their comments show at once, and offline.
async function keptBook(id) { try { return await idb((await localStore('files')).get(`keep:${id}`)) || null; } catch { return null; } }
async function keepBook(id, data) {
  try { navigator.storage?.persist?.().catch(() => {}); await idb((await localStore('files', 'readwrite')).put(new Blob([data]), `keep:${id}`)); } catch { /* not kept then */ }
}
async function forgetKeptBook(id) { try { await idb((await localStore('files', 'readwrite')).delete(`keep:${id}`)); } catch { /* none */ } }
const shelfOpenError = (e) => (e instanceof OfflineError ? tr("You're offline. Books on your shelf need a connection to open.") : `${tr("This book couldn't be opened.").replace(/[.。]$/, '')} (${e.message})`);
// A shelf book, in its reader: an EPUB always as an ebook (even one added as a Bible: Open as Bible opens that).
async function openLibraryBook(b) {
  // From the tap, a loading circle until the reader is up (and a second tap while it opens does nothing).
  if (lib.opening) return;
  const stop = loading();
  lib.opening = () => { stop(); lib.opening = null; };
  setTimeout(() => lib.opening?.(), 30000);
  // (One more time it's been opened, for sorting the shelf by it.)
  b.opens = (b.opens || 0) + 1; b.openedAt = Date.now();
  api('PUT', `/api/library/${b.id}`, { opened: true }).catch(() => {});
  try { await openLibraryBookNow(b); } finally { if (b.format === 'pdf') lib.opening?.(); }
}
async function openLibraryBookNow(b) {
  // A PDF is read as it is: its pages as printed, from the page where you left off (kept as you read).
  if (b.format === 'pdf') {
    let doc;
    try { doc = await openShelfPdf(b); } catch (e) { toast(shelfOpenError(e)); return; }
    if (b.year == null) pdfInfo(doc).then((i) => { const year = yearOf(i.date); if (year) { b.year = year; api('PUT', `/api/library/${b.id}`, { year }).catch(() => {}); } }).catch(() => {}); // (a book added before years were kept)
    let timer = null;
    const save = (n) => {
      b.position = { chapter: n - 1, frac: 0, progress: n / doc.numPages };
      state.pdfAt = b.position; saveScreen(); markBtn.refresh();
      clearTimeout(timer); timer = setTimeout(() => api('PUT', `/api/library/${b.id}`, { position: b.position }).catch(() => {}), 800);
    };
    // The reader's ⋯: only what works while reading (the book's own options are on the shelf).
    let ctl = null;
    const pdfPlace = () => { const ch = b.position?.chapter ?? 0; return { kind: 'pdf', book: b.id, chapter: ch, title: b.title, label: pageLabel(ctl?.labelOf(ch + 1) || ch + 1) }; };
    const markBtn = bookmarkButton(pdfPlace);
    const menu = moreMenu([
      { id: 'pdf-goto', label: 'Go to page…', icon: ICONS.contents, action: () => ctl && askNumber('page', ctl.pages, ctl.label, (t) => ctl.goToLabel(t), { free: true, range: ctl.labels }) },
      ...bookmarkItems(pdfPlace,
        () => shelfBookmarksPage(b, { go: (x) => ctl?.goTo(x.chapter + 1) })),
      { id: 'pdf-notes', label: 'Notes', icon: ICONS.notes, action: () => shelfNotesPage(b, { go: (n) => ctl?.goTo(n.chapter + 1) }) },
      { id: 'pdf-friends', label: "Friends' notes", icon: ICONS.friendsNotes, toggle: { get: () => state.showFriends, set: (on) => {
        state.showFriends = on; store.set('showFriends', on); onBookNotesChanged?.(); if (on) loadFriendBookNotes(b.id, () => onBookNotesChanged?.());
      } } },
      { id: 'pdf-trim', label: 'Trim edges', icon: ICONS.crop, toggle: { get: () => !!ctl?.trim, set: (on) => ctl?.setTrim(on) } },
      { id: 'pdf-show-text', label: 'Show where the text is', icon: ICONS.serifAa, toggle: { get: () => !!ctl?.showText, set: (on) => ctl?.setShowText(on) } },
      { id: 'pdf-info', label: 'Book info', icon: ICONS.info, action: async () => bookInfoSheet(await pdfInfo(doc), b) },
      gesturesItem('pdf'),
    ], { lang: false });
    try { lib.notes.set(b.id, (await api('GET', `/api/library/${b.id}/notes`)).notes); } catch { if (!lib.notes.has(b.id)) lib.notes.set(b.id, []); }
    loadFriendBookNotes(b.id, () => onBookNotesChanged?.());
    state.openPdf = b.id; saveScreen();
    const at = lib.openAt?.book === b.id ? lib.openAt : null; lib.openAt = null; // (from the shelf's notes or bookmarks)
    openPdfPages(b.title, doc, (at ? at.chapter : b.position?.chapter ?? 0) + 1, { onPage: save, menu, actions: [markBtn],
      view: { bookId: b.id, flows: store.get(`pdfFlow.${b.id}`, {}), onFlow: (n, v) => store.set(`pdfFlow.${b.id}`, { ...store.get(`pdfFlow.${b.id}`, {}), [n]: v }), trim: store.get(`pdfTrim.${b.id}`, false), onTrim: (on) => store.set(`pdfTrim.${b.id}`, on) }, onReady: (c) => { ctl = c; },
      onClose: () => { state.openPdf = null; saveScreen(); clearTimeout(timer); if (b.position) api('PUT', `/api/library/${b.id}`, { position: b.position }).catch(() => {}); doc.destroy(); if (state.tab === 'books') renderLibrary(); } });
    return;
  }
  lib.current = b;
  state.tab = 'book';
  render();
}

// Reading an EPUB or text book: one chapter at a time, like the Bible reader.
async function renderBookReader() {
  const b = lib.current;
  if (!b) { state.tab = 'books'; return render(); }
  // Full screen, no title bar or tabs: a quiet line of book and chapter on top, where you are at the bottom,
  // and two buttons (back to the library, contents) that show on a tap and slide away while reading.
  const info = readerInfo();
  info.set({ title: b.title });
  lib.info = info;
  const body = h('div', { class: 'book-body', style: `--verse-size:${state.fontSize}px` });
  const stopLoading = loading(); // (the same circle as the tap's, until the first chapter shows)
  const scroller = h('div', { class: 'c-scroll b-scroll', tabindex: 0 }, body);
  // Reader bars: shown on opening and on a tap, slid away while reading.
  const toLibrary = () => { clearSelection(); saveBookPosition(true); state.tab = 'books'; render(); };
  const barBtn = (label, icon, onclick) => h('button', { class: 'icon-btn b-bar-btn', type: 'button', 'aria-label': label, title: label, onclick }, svg(icon));
  const sizePanel = h('div', { class: 'b-size-panel', role: 'group', 'aria-label': 'Text size', hidden: true }, textSizeControl());
  const sizeBtn = barBtn('Text size', ICONS.sliders, () => { sizePanel.hidden = !sizePanel.hidden; sizeBtn.setAttribute('aria-expanded', String(!sizePanel.hidden)); });
  sizeBtn.setAttribute('aria-expanded', 'false');
  // (The same title bar as a PDF's or a file's: back, the book's title, its bookmark, its options.)
  const bookPlace = () => { if (!book || !lib.where) return null; const w = lib.where(); return { kind: 'book', book: b.id, chapter: w.chapter, frac: w.frac, title: b.title, label: book.chapterTitle(w.chapter) || chapterLabel(w.chapter) }; };
  const markBtn = bookmarkButton(bookPlace);
  const topBar = titleBar({ back: toLibrary, backLabel: 'Back to shelf', title: b.title, titleClass: 'lib-title', className: 'b-topbar', actions: [markBtn],
    // ⋯: only what works while reading (the book's own options — rename, cover, delete — are on the shelf).
    menu: moreMenu(() => [
      { id: 'bk-contents', label: 'Contents', icon: ICONS.contents, action: () => showContents() },
      { id: 'bk-goto', label: 'Go to chapter…', icon: ICONS.read, action: () => goToChapter() },
      { id: 'bk-notes', label: 'Notes', icon: ICONS.notes, action: () => showBookNotes() },
      { id: 'bk-friends', label: "Friends' notes", icon: ICONS.friendsNotes, toggle: { get: () => state.showFriends, set: (on) => {
        state.showFriends = on; store.set('showFriends', on); paint();
        if (on) loadFriendBookNotes(b.id, () => { if (lib.current === b) { for (const n of pageNotes().friends) for (let v = n.start.verse; v <= n.end.verse; v++) wrapBookBlock(lib.blocks[v - 1]); paint(); } });
      } } },
      ...bookmarkItems(bookPlace,
        () => shelfBookmarksPage(b, { go: (x) => show(x.chapter, { frac: x.frac || 0 }) })),
      bibleOnShelf(b) ? { id: 'bk-bible', label: 'Open as Bible', icon: ICONS.read, action: () => { saveBookPosition(true); openAsBible(b); } } : null,
      { id: 'bk-size', label: 'Text size', icon: ICONS.sliders, action: () => { setBars(true); sizePanel.hidden = false; sizeBtn.setAttribute('aria-expanded', 'true'); } },
      { id: 'bk-info', label: 'Book info', icon: ICONS.info, action: () => (book ? bookInfoSheet(epubInfo(book), b) : shelfBookInfo(b)) },
      gesturesItem('book'),
    ], { lang: false }) });
  const toolbar = h('nav', { class: 'b-toolbar', 'aria-label': 'Book' }, barBtn('Contents', ICONS.contents, () => showContents()),
    barBtn('Notes', ICONS.notes, () => showBookNotes()), sizeBtn,
);
  const screen = h('main', { class: 'screen commentary-page book-page' }, info.top, scroller, info.bottom, topBar, sizePanel, toolbar);
  mount(screen);
  lib.opening?.(); // (the reader is up and holds the circle itself while the book loads)

  let book;
  try {
    book = await openShelfBook(b);
  } catch (e) {
    stopLoading();
    body.replaceChildren(h('p', { class: 'error' }, shelfOpenError(e)));
    return;
  }
  if (!b.hasCover && book.coverPath) saveCover(b, book); // a book added without its cover gets it now
  if (b.year == null && yearOf(book.info?.date)) { b.year = yearOf(book.info.date); api('PUT', `/api/library/${b.id}`, { year: b.year }).catch(() => {}); } // (or its year)
  if (state.tab !== 'book' || lib.current !== b) return stopLoading();

  let chapter = Math.min(b.position?.chapter ?? 0, book.chapters.length - 1);
  // The selection bubble works here as on the Bible text: the same word selection, highlights and notes.
  try { lib.notes.set(b.id, (await api('GET', `/api/library/${b.id}/notes`)).notes); } catch { if (!lib.notes.has(b.id)) lib.notes.set(b.id, []); }
  if (state.tab !== 'book' || lib.current !== b) return stopLoading();
  loadFriendBookNotes(b.id, () => { if (lib.current === b && reader.mode === 'book') { for (const n of pageNotes().friends) for (let v = n.start.verse; v <= n.end.verse; v++) wrapBookBlock(lib.blocks[v - 1]); paint(); } });
  Object.assign(reader, { mode: 'book', body, scroller, words: [], gaps: [], verseEls: [], handles: null, toolbar: null });
  body.addEventListener('pointerdown', (e) => { const blk = bookBlockAt(e.target); if (blk) wrapBookBlock(blk); }, { capture: true });
  attachReaderGestures(body);
  let settlingUntil = 0, opened = false; // (the scrolling done when a chapter opens isn't reading)
  const show = async (i, { frac = 0, anchor = '', slide = 0, block = 0 } = {}) => {
    settlingUntil = Date.now() + 400;
    // Turning to another page or chapter hides the bars (a tap in the middle brings them back); opening the book doesn't.
    if (opened) { setBars(false); sizePanel.hidden = true; sizeBtn.setAttribute('aria-expanded', 'false'); }
    opened = true;
    chapter = Math.max(0, Math.min(book.chapters.length - 1, i));
    clearSelection();
    const stop = loading();
    const content = await book.render(chapter).finally(stop);
    if (state.tab !== 'book' || lib.current !== b) return;
    lib.chapter = chapter;
    const nav = h('div', { class: 'b-nav' },
      chapter > 0 ? h('button', { class: 'text-btn', onclick: () => show(chapter - 1, { slide: -1 }) }, '‹ Previous') : h('span'),
      chapter < book.chapters.length - 1 ? h('button', { class: 'text-btn', onclick: () => show(chapter + 1, { slide: 1 }) }, 'Next ›') : h('span', { class: 'handle-sub' }, 'The end'));
    body.replaceChildren(content, nav);
    reader.words = []; reader.gaps = []; reader.handles = null;
    indexBookBlocks(body);
    for (const n of [...bookChapterNotes(), ...pageNotes().friends]) for (let v = n.start.verse; v <= n.end.verse; v++) wrapBookBlock(lib.blocks[v - 1]); // so highlights show
    paint();
    const ct = book.chapterTitle(chapter);
    info.set({ title: ct && ct !== b.title ? `${b.title} · ${ct}` : b.title, at: partOfWhole(book.kind === 'pdf', chapter + 1, book.chapters.length) });
    markBtn.refresh();
    if (slide) slideIn(body, slide);
    requestAnimationFrame(() => {
      const target = (anchor && body.querySelector(`#${CSS.escape(ANCHOR_PREFIX + anchor)}`)) || (block && lib.blocks[block - 1]);
      // (Where a link, a note or a bookmark went: lit up for a moment — for an anchor, its paragraph.)
      if (target) flashEl(block ? target : target.closest(BOOK_BLOCKS) || (target.textContent.trim() ? target : target.nextElementSibling));
      if (target) scroller.scrollTop += target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 56;
      else scroller.scrollTop = frac * Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      saveBookPosition();
    });
  };
  lib.show = show;
  // Contents, notes and Go to chapter: the same pages and sheet as every reader's.
  const showContents = () => bookContentsPage(book, b.title, chapter, (t) => show(t.chapter, { anchor: t.anchor }));
  const showBookNotes = () => shelfNotesPage(b, { go: (n) => show(n.chapter, { block: n.start.verse }) });
  const goToChapter = () => askNumber('chapter', book.chapters.length, chapter + 1, (n) => show(n - 1));
  lib.where = () => {
    const max = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
    const frac = Math.min(1, Math.max(0, scroller.scrollTop / max));
    return { chapter, frac, progress: Math.min(1, (chapter + frac) / book.chapters.length) };
  };

  followBookLinks(body, book, (i, anchor) => show(i, { anchor }));
  // Bars slide away while reading; a tap brings them back.
  hideBarsWhileReading(scroller, { reading: () => Date.now() > settlingUntil, onScroll: () => saveBookPosition(),
    onHide: () => { sizePanel.hidden = true; sizeBtn.setAttribute('aria-expanded', 'false'); } });
  scroller.addEventListener('click', (e) => {
    if (body.contains(e.target) || e.target.closest('button, a, .bk-link')) return; // taps on the text are handled with the selection
    if (sideOfTap(scroller, e.clientX)) return; // a tap near a side turns the page instead
    const show = document.body.classList.contains('bars-hidden');
    toggleBars();
    if (!show) { sizePanel.hidden = true; sizeBtn.setAttribute('aria-expanded', 'false'); }
  });
  enableChapterSwipe(scroller, body, (dir) => turnBook(chapter + dir, book.chapters.length, dir, (to) => show(to, { slide: dir })));
  // (Opened from the shelf's notes or bookmarks: at that place, not where you left off.)
  const at = lib.openAt?.book === b.id ? lib.openAt : null; lib.openAt = null;
  (at ? show(at.chapter, { frac: at.frac || 0, block: at.block || 0 }) : show(chapter, { frac: b.position?.frac || 0 })).finally(stopLoading);
}
/* ----- Selecting text in a book ----- */
// Blocks are the page's paragraphs, headings, list items…; a place in the book is (chapter, block, word).
const BOOK_BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li, blockquote, dt, dd, td, th, figcaption, pre, caption';
function indexBookBlocks(body) {
  const all = [...body.querySelectorAll(BOOK_BLOCKS)].filter((el) => !el.closest('.b-nav'));
  lib.blocks = all.filter((el) => !el.querySelector(BOOK_BLOCKS)); // innermost only
  lib.blocks.forEach((el, i) => { el.dataset.blk = i + 1; });
}
const bookBlockAt = (el) => el?.closest?.('[data-blk]');
// Split a block's text into selectable words, keeping its formatting and links (Chinese: one character each).
function wrapBookBlock(blk) {
  if (!blk || blk.dataset.wrapped) return;
  blk.dataset.wrapped = '1';
  const v = +blk.dataset.blk;
  let w = -1;
  const walker = document.createTreeWalker(blk, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walker.nextNode()) texts.push(walker.currentNode);
  for (const t of texts) {
    const frag = document.createDocumentFragment();
    for (const [tok] of t.nodeValue.matchAll(COMMENTARY_TOKENS)) {
      if (/^\s/.test(tok)) frag.append(w < 0 ? document.createTextNode(tok) : h('span', { class: 'g', dataset: { v, w } }, tok));
      else frag.append(h('span', { class: 'w', dataset: { v, w: ++w } }, tok));
    }
    t.replaceWith(frag);
  }
  fitHighlightRows(blk);
  reader.words = []; reader.gaps = [];
  for (const el of reader.body.querySelectorAll('[data-wrapped] .w, [data-wrapped] .g')) (el.classList.contains('w') ? reader.words : reader.gaps).push({ v: +el.dataset.v, w: +el.dataset.w, el });
}
const bookChapterNotes = () => (lib.notes.get(lib.current?.id) || []).filter((n) => n.chapter === lib.chapter).sort((a, b) => a.createdAt - b.createdAt);
// Set while a PDF on the shelf is open, so its highlights redraw when a note changes.
let onBookNotesChanged = null;
function saveBookNote(n) {
  n.updatedAt = Date.now(); n.createdAt ??= n.updatedAt;
  const list = lib.notes.get(n.lib) || [];
  lib.notes.set(n.lib, [...list.filter((x) => x.id !== n.id), n]);
  onBookNotesChanged?.();
  api('PUT', `/api/library-notes/${n.id}`, n).catch((e) => toast(e instanceof OfflineError ? "You're offline: this note wasn't saved." : `Couldn't save the note: ${e.message}`));
}
function deleteBookNote(id) {
  for (const [k, list] of lib.notes) lib.notes.set(k, list.filter((x) => x.id !== id));
  onBookNotesChanged?.();
  api('DELETE', `/api/library-notes/${id}`).catch(() => toast("Couldn't delete the note. Try again when you're connected."));
}
// The selection bubble, the same over any text (the Bible, a commentary, a book, a PDF): highlight colours and a note
// (when there's somewhere to keep them), Copy, any buttons of its own, and Dictionary, which opens inside it.
// swatch(colour): highlight; note(): write a note; copy(): the text to copy; done(): clear the selection;
// tokens and place: for the dictionary (the words, when not the reader's, and putting the bubble back by them).
function selectionBubble({ swatch = null, swatchLabel = (c) => `Highlight ${tr(c)}`, note = null, noteLabel = 'Note', noteIcon = ICONS.notes,
  copy, extra = [], dictionary = true, done, tokens = null, place = positionToolbar, className = '' }) {
  const dictBtn = dictionary ? bubbleBtn('Dictionary', ICONS.dictionary, () => toggleDictionary(bar, dictBtn, { tokens, place }), 'dict-btn') : null;
  const bar = h('div', { class: `sel-toolbar ${className}`.trim(), role: 'toolbar', 'aria-label': 'Selection actions' },
    h('div', { class: 'row' },
      ...(swatch ? [...COLORS.map((c) => h('button', { class: 'swatch', dataset: { c }, 'aria-label': swatchLabel(c), onclick: () => swatch(c) })),
        h('span', { class: 'sel-divider', 'aria-hidden': 'true' })] : []),
      note ? bubbleBtn(noteLabel, noteIcon, note) : null,
      bubbleBtn('Copy', ICONS.copy, async () => { await copyText(copy()); done(); }),
      ...extra, dictBtn));
  return bar;
}
// Copy text, saying whether it worked.
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied'); return true; } catch { toast("Couldn't copy"); return false; }
}
// A book's (an EPUB's or a PDF's) bubble: highlighting and notes are kept with the book (draft(colour) gives the note).
function bookBubble({ draft = null, quote, done, noteFirstDone = false, extra = [], ...rest }) {
  // (Share to chat: the passage, from its book — as a verse is from the Bible.)
  const share = draft && bubbleBtn('Share to chat', ICONS.message, () => { const d = draft('yellow'); done(); shareBookNote(d, 'book'); });
  return selectionBubble({ ...rest, copy: quote, done, extra: [...(share ? [share] : []), ...extra],
    swatch: draft && ((c) => { saveBookNote(draft(c)); done(); toast('Highlighted'); }),
    note: draft && (() => { const d = draft('yellow'); if (noteFirstDone) done(); noteEditor(d, { isNew: true }); }) });
}
function showBookToolbar() {
  const { start, end } = state.selection;
  const draft = (color) => ({ id: newId(), lib: lib.current.id, chapter: lib.chapter, start: { verse: start.v, word: start.w }, end: { verse: end.v, word: end.w },
    color, quote: selectedQuote().slice(0, 4000), body: '' });
  const bar = bookBubble({ draft, quote: () => selectedQuote(), done: () => clearSelection() });
  reader.toolbar = bar;
  document.body.append(bar);
  positionToolbar();
}

// Remember where the reader is, on the server (so other devices open there too).
function saveBookPosition(now) {
  const b = lib.current;
  if (!b || !lib.where) return;
  clearTimeout(lib.screenTimer); lib.screenTimer = setTimeout(saveScreen, 200); // (the place, on the phone, at once)
  lib.info?.set({ progress: lib.where().progress });
  clearTimeout(lib.saveTimer);
  const go = () => {
    const pos = lib.where();
    b.position = pos;
    api('PUT', `/api/library/${b.id}`, { position: pos }).catch(() => {});
  };
  if (now) go(); else lib.saveTimer = setTimeout(go, 1500);
}

/* ---------------- shell ---------------- */
let navEl;
function mount(screen) {
  closeMenu();
  $app.replaceChildren(screen, navEl);
  liftToasts();
}
function buildNav() {
  const item = (tab, label) => h('button', { 'aria-current': state.tab === tab || (tab === 'read' && state.tab === 'commentary') || (tab === 'books' && state.tab === 'book') || (tab === 'friends' && state.tab === 'chat') ? 'page' : null, dataset: { tab },
    onclick: () => {
      if (state.tab === tab && tab === 'read') return;
      if (state.tab === 'book') saveBookPosition(true);
      clearSelection(); state.tab = tab; render(); window.scrollTo(0, 0); // re-tapping Notes/Books/Friends refreshes
    } },
  h('span', { class: 'icon badge' }, svg(tab === 'friends' ? ICONS.message : ICONS[tab])), label);
  navEl = h('nav', { class: 'bottom-nav', 'aria-label': 'Main' }, item('read', 'Bible'), item('books', 'Shelf'), item('friends', 'Chat'));
}
function updateBadge() {
  const b = navEl?.querySelector('[data-tab="friends"] .badge');
  // Friend requests and unread messages.
  const n = (state.friends?.incoming.length || 0) + (state.chats?.chats || []).reduce((sum, c) => sum + (c.unread || 0), 0);
  if (b) { if (n) b.dataset.count = n; else delete b.dataset.count; }
}
function rerender() { if (state.tab === 'read' || state.tab === 'book') paint(); else if (state.tab !== 'commentary') render(); }
// The part of the Bible text not covered by the top and bottom bars.
function visibleTextArea() {
  const box = reader.scroller?.getBoundingClientRect();
  if (!box) return null;
  if (document.body.classList.contains('bars-hidden')) return { top: box.top, bottom: box.bottom };
  const head = document.querySelector({ commentary: '.c-head', book: '.b-topbar' }[reader.mode] || '.r-head')?.getBoundingClientRect();
  const nav = (reader.mode === 'book' ? document.querySelector('.b-toolbar') : navEl)?.getBoundingClientRect();
  return { top: head ? head.bottom : box.top, bottom: nav ? Math.min(box.bottom, nav.top) : box.bottom };
}

// Top and bottom bars on the Read page slide away while reading (body.bars-hidden).
function setBars(visible) { document.body.classList.toggle('bars-hidden', !visible); }

// The screen being shown (a tab, a conversation, a book, a PDF, the commentary), kept on this phone — so a reload (for
// a new version, say), or opening the app again, comes back to it.
function saveScreen() {
  try {
    localStorage.setItem('bs.screen', JSON.stringify({ tab: state.tab, notesTab: state.notesTab,
      chat: state.tab === 'chat' && state.chat ? state.chat : null, book: state.tab === 'book' ? lib.current?.id : null,
      pdf: state.openPdf || null, verse: state.tab === 'commentary' ? cm.returnVerse : null,
      // Where in it, at once (the server hears a moment later — a reload can come first).
      at: state.openPdf ? state.pdfAt : state.tab === 'book' && lib.where ? lib.where() : null }));
  } catch { /* fine */ }
}
async function restoreScreen() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem('bs.screen') || 'null'); } catch { /* none */ }
  if (!s?.tab) return false;
  if (s.notesTab) state.notesTab = s.notesTab;
  if (s.tab === 'chat' && s.chat) { state.chat = s.chat; state.tab = 'chat'; }
  else if (s.tab === 'commentary') { openCommentaryPage(s.verse || null); return true; }
  else if (s.tab === 'book' || s.pdf) {
    try {
      const books = lib.books || (lib.books = (await api('GET', '/api/library')).books);
      const b = books.find((x) => x.id === (s.pdf || s.book));
      if (b && s.at && Number.isInteger(s.at.chapter)) b.position = { ...(b.position || {}), ...s.at }; // (the place it was left)
      if (b && s.pdf) { state.tab = 'books'; render(); openLibraryBook(b); return true; }
      if (b) { lib.current = b; state.tab = 'book'; }
      else state.tab = 'books';
    } catch { state.tab = 'books'; }
  } else if (['read', 'books', 'friends'].includes(s.tab)) state.tab = s.tab;
  else if (s.tab === 'notes') state.tab = 'read'; // (the Notes tab is now the Bible's ⋯ → Notes)
  render();
  return true;
}
// Going back — with the phone's back, or a slide from the very left edge — goes up, never back and forth: from a screen
// inside a tab to the tab's own screen (a conversation → Chat, a book → Shelf, the commentary → the Bible); from a tab,
// to the tab on its left (Chat → Shelf → Notes → the Bible); from the Bible, out of the app. Anything open on top (a
// sheet, a menu, a PDF, a book's contents) closes first.
const TAB_ORDER = ['read', 'books', 'friends'];
const PARENT = { chat: 'friends', book: 'books', commentary: 'read' };
function closeTopmost() {
  if (!document.querySelector('.scrim, .more-menu, .msg-pop, .toc-page, .file-preview')) return false;
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return true;
}
// The phone's history mirrors the way back up from the screen shown: one step for each tab from the Bible up to this
// screen's tab, and one more for a screen opened inside it — [Bible, Notes, Shelf, Chat, a conversation], say. Its back
// gesture then goes back along them, and shows a picture of the step it leads to: the one taken when that step was
// left, with that screen on it — the real screen, no flash. (A tab not yet seen this session has a blank picture until
// it's been shown.) Before the Bible's step: out of the app.
const backNav = { expect: null, fromPop: false, ahead: null }; // ahead: the longest chain of steps the history holds
// (going back keeps the steps after: going on again moves over them, keeping their pictures)
const chainOf = (tab) => { const t = PARENT[tab] || tab; const i = TAB_ORDER.indexOf(t); return i < 0 ? null : [...TAB_ORDER.slice(0, i + 1), ...(PARENT[tab] ? [tab] : [])]; };
const blankThen = (fn) => {
  document.documentElement.classList.add('nav-blank');
  requestAnimationFrame(() => requestAnimationFrame(() => { fn(); document.documentElement.classList.remove('nav-blank'); }));
};
const pushStep = (chain, i) => { try { history.pushState({ app: 1, chain, i }, ''); backNav.ahead = chain.slice(0, i); } catch { /* fine */ } };
// Bring the phone's history to the screen about to be shown. True: show it now; false: it'll be shown once the
// history has moved (a step back is the browser's to take, a moment later).
function syncSteps() {
  if (backNav.fromPop) return true;
  const want = chainOf(state.tab);
  if (!want) return true;
  const st = history.state?.app ? history.state : null;
  const have = st ? st.chain.slice(0, st.i) : [];
  if (have.length === want.length && have.every((t, k) => t === want[k])) return true; // (the same screen again)
  let p = 0; while (p < have.length && p < want.length && have[p] === want[p]) p++; // (the part they share)
  const show = () => { backNav.fromPop = true; try { render(); } finally { backNav.fromPop = false; } };
  // From where they part, the steps to add: the first one leaves the screen on show now — the right picture only if
  // that's the step before (the screen shown is its own step); the others, blank for an instant.
  const forward = () => {
    const add = want.slice(p);
    if (!add.length) { show(); return; }
    // Steps already ahead in the history (gone back from) that lead this way: move over them, keeping their pictures.
    const ahead = backNav.ahead || [];
    let m = p; while (m < ahead.length && m < want.length && ahead[m] === want[m]) m++;
    if (m > p && p === (history.state?.app ? history.state.i : 0)) {
      const from = p; p = m;
      backNav.expect = () => {
        if (history.state?.chain) history.replaceState({ ...history.state, chain: want }, '');
        forward();
      };
      history.go(m - from);
      return;
    }
    let k = p + 1;
    // The first step (the Bible's) is the page's own place in the history, not one added after it: before it there's
    // nothing of the app, so going back from the Bible is the phone's — out of the app, with its own preview.
    if (!history.state?.app && p === 0) { try { history.replaceState({ app: 1, chain: want, i: 1 }, ''); backNav.ahead = want.slice(0, 1); } catch { /* fine */ } k = 2; }
    else if (p === have.length) pushStep(want, k++); // (the screen on show is the last shared step: its picture, the real one)
    if (k > want.length) { show(); return; }
    blankThen(() => { for (; k <= want.length; k++) pushStep(want, k); show(); }); // (steps for screens not on show: blank)
  };
  if (p < have.length) { backNav.expect = forward; history.go(p - have.length); return false; } // (back to the shared part first)
  forward();
  return false;
}
// Going back: the phone's back, or a slide from the very left edge.
window.addEventListener('popstate', () => {
  if (backNav.expect) { const fn = backNav.expect; backNav.expect = null; fn(); return; }
  if (closeTopmost()) { backNav.expect = () => {}; history.forward(); return; } // (something open on top closes; the screen stays)
  const st = history.state;
  if (!st?.app) { history.back(); return; } // (before the Bible: out of the app)
  const tab = st.chain[st.i - 1];
  if (state.tab === 'chat') clearInterval(chatPoll);
  if (state.tab === 'book') saveBookPosition?.(true);
  clearSelection();
  backNav.fromPop = true;
  try {
    if (tab === 'commentary') openCommentaryPage(cm.returnVerse || null);
    else if (tab === 'read' && state.tab === 'commentary') backFromCommentary(); // (to where the Bible was being read)
    else { state.tab = tab; render(); }
  } finally { backNav.fromPop = false; }
});
function slideBack() { history.back(); } // (the same as the phone's back: up a step, or out of the app)
// Slides in from the very edges (24px), everywhere but over a PDF or a file being looked at (which have their own):
// from the left, back (as the phone's back: up a step, or out of the app); from the right, on to the tab on the right
// (Bible → Notes → Shelf → Chat) — only from a tab's own screen, and nothing past the last. (The page-turning slides
// leave the edges to these.)
const EDGE = 24;
function nextTab() {
  const i = TAB_ORDER.indexOf(state.tab);
  if (i < 0 || i === TAB_ORDER.length - 1 || document.querySelector('.scrim, .more-menu, .msg-pop, .toc-page, .file-preview')) return;
  clearSelection();
  state.tab = TAB_ORDER[i + 1];
  render();
}
{
  let start = null;
  document.addEventListener('touchstart', (e) => {
    start = null;
    if (e.touches.length !== 1 || !state.auth || document.querySelector('.file-preview')) return;
    const t = e.touches[0], side = t.clientX <= EDGE ? 'left' : t.clientX >= window.innerWidth - EDGE ? 'right' : null;
    if (side) start = { side, x: t.clientX, y: t.clientY, time: Date.now() };
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!start) return;
    const t = e.changedTouches[0], dx = t.clientX - start.x, dy = t.clientY - start.y, { side } = start;
    const ok = Math.abs(dx) > 80 && Math.abs(dy) < Math.abs(dx) * 0.5 && Date.now() - start.time < 700;
    start = null;
    if (!ok) return;
    if (side === 'left' && dx > 0) slideBack();
    if (side === 'right' && dx < 0) nextTab();
  }, { passive: true });
}
async function render() {
  if (state.tab === 'notes') state.tab = 'read'; // (the Notes tab is now the Bible's ⋯ → Notes)
  if (!syncSteps()) return; // (shown once the phone's history has caught up)
  saveScreen();
  if (state.tab !== 'read') setBars(true);
  document.body.classList.toggle('book-mode', state.tab === 'book'); // the book reader is full screen
  buildNav();
  updateBadge();
  if (state.tab === 'read') return renderReader();
  if (state.tab === 'commentary') return renderCommentaryPage();
  if (state.tab === 'books') return renderLibrary();
  if (state.tab === 'book') return renderBookReader();
  if (state.tab === 'chat') return renderChatPage();
  if (state.tab !== 'chat') clearInterval(chatPoll);
  return renderFriends();
}

function start() {
  loadMine();
  loadBookmarks();
  loadVersions();
  restoreScreen().then((done) => { if (!done) render(); }).catch(() => render());
  refreshMine().then(() => { if (state.tab === 'read') paint(); });
  Promise.all([refreshFriends(), refreshChats()]).then(updateBadge);
  // Detects revoked sessions and picks up display-name changes made on another device.
  // (And brings the account's settings, if they were changed on another device.)
  api('GET', '/api/me').then(({ user }) => {
    if (!state.auth) return;
    state.auth = { ...state.auth, user: { ...state.auth.user, ...user } };
    store.set('auth', state.auth);
    if (applySettings(user.settings)) { closeMenu(); document.querySelectorAll('.scrim, .sheet').forEach((x) => x.remove()); render(); }
  }).catch(() => {});
}

window.addEventListener('online', () => { if (state.auth) flush().catch(() => {}); });
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !state.auth) return;
  flush().catch(() => {});
  if (state.tab === 'read' && state.showFriends) { await refreshChapterFriendNotes(); paint(); }
  // (A shelf book open: its friends' notes again too.)
  if (state.showFriends && state.tab === 'book' && reader.mode === 'book' && lib.current) {
    const b = lib.current;
    loadFriendBookNotes(b.id, () => { if (lib.current === b) { for (const n of pageNotes().friends) for (let v = n.start.verse; v <= n.end.verse; v++) wrapBookBlock(lib.blocks[v - 1]); paint(); } });
  }
  if (state.showFriends && state.openPdf) loadFriendBookNotes(state.openPdf, () => onBookNotesChanged?.());
  Promise.all([refreshFriends(), refreshChats()]).then(updateBadge);
});
// New messages show on the Chat tab's badge within a minute.
setInterval(() => { if (document.visibilityState === 'visible' && state.auth && state.tab !== 'chat') refreshChats().then(updateBadge); }, 60000);
// A shelf book or PDF open: friends' notes on it show up while it's being read (every 15 seconds, while the page is in
// view and nothing is being selected).
setInterval(() => {
  if (document.visibilityState !== 'visible' || !state.auth || !state.showFriends || state.selection) return;
  // (Redrawn only when a friend's notes changed.)
  const changed = (id, then) => { const before = JSON.stringify(lib.friendNotes.get(id) || []); return () => { if (JSON.stringify(lib.friendNotes.get(id) || []) !== before) then(); }; };
  if (state.openPdf) return loadFriendBookNotes(state.openPdf, changed(state.openPdf, () => onBookNotesChanged?.()));
  if (state.tab === 'book' && reader.mode === 'book' && lib.current) {
    const b = lib.current;
    loadFriendBookNotes(b.id, changed(b.id, () => { if (lib.current === b && !state.selection) { for (const n of pageNotes().friends) for (let v = n.start.verse; v <= n.end.verse; v++) wrapBookBlock(lib.blocks[v - 1]); paint(); } }));
  }
}, 15000);
setInterval(async () => {
  if (document.visibilityState !== 'visible' || !state.auth || state.tab !== 'read' || !state.showFriends || state.selection) return;
  await refreshChapterFriendNotes(); paint();
}, 60000);
window.addEventListener('resize', () => { positionHandles(); positionToolbar(); });

// Long-press any icon-only button to see what it does (its accessible name), without pressing it.
const ICON_BUTTONS = '.swatch, .icon-btn, .to-top, .size-btn, .bubble-btn';
{
  let timer = null, target = null, fired = null;
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest?.(ICON_BUTTONS);
    clearTimeout(timer);
    if (!el || (e.pointerType === 'mouse' && e.button !== 0)) { target = null; return; }
    target = el;
    timer = setTimeout(() => {
      const name = el.getAttribute('aria-label') || el.title || el.dataset.c;
      if (!name) return;
      fired = el;
      navigator.vibrate?.(8);
      tipAt(el, name.charAt(0).toUpperCase() + name.slice(1));
    }, 450);
  }, true);
  const cancel = () => clearTimeout(timer);
  document.addEventListener('pointerup', cancel, true);
  document.addEventListener('pointercancel', cancel, true);
  document.addEventListener('pointermove', (e) => { if (target && Math.abs(e.movementX) + Math.abs(e.movementY) > 6) cancel(); }, true);
  // The long press shouldn't also press the button.
  document.addEventListener('click', (e) => {
    if (fired && fired.contains(e.target)) { e.stopImmediatePropagation(); e.preventDefault(); }
    fired = null;
  }, true);
  document.addEventListener('contextmenu', (e) => { if (e.target.closest?.(ICON_BUTTONS)) e.preventDefault(); }, true);
}

// The version of the app running, from its service worker (for the Bible's ⋯).
let appVersion = null;
if (navigator.serviceWorker) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type !== 'version') return;
    appVersion = e.data.version;
    // A version not seen before on this phone: say so at the top, however it came in (the app reloading itself for it,
    // closed and opened again, or the version line in the ⋯ tapped).
    const seen = store.get('appVersion', null);
    if (seen !== appVersion) {
      store.set('appVersion', appVersion);
      if (seen) setTimeout(() => notifyTop({ title: tr('App updated'), body: LANG === 'zh' ? `新版本已就绪 · ${appVersion}` : `The new version is ready · ${appVersion}`, icon: ICONS.refresh }), 800);
    }
  });
  navigator.serviceWorker.ready?.then((reg) => (navigator.serviceWorker.controller || reg.active)?.postMessage({ type: 'version' })).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => navigator.serviceWorker.controller?.postMessage({ type: 'version' }));
}
if ('serviceWorker' in navigator && window.isSecureContext) {
  // When a new version of the app is deployed, its service worker takes over; reload to show it,
  // but never while a sheet (like an unsaved note) is open, or while files are being sent (a reload would cut them off:
  // it waits until the last one is done).
  const hadController = !!navigator.serviceWorker.controller;
  let pendingReload = false;
  const reloadIfIdle = () => {
    if (!pendingReload || document.querySelector('.scrim') || state.selection || chatUploads.length) return;
    location.reload();
  };
  document.addEventListener('uploads-done', () => setTimeout(reloadIfIdle, 1500));
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) { pendingReload = true; reloadIfIdle(); } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reloadIfIdle(); });
  document.addEventListener('click', () => setTimeout(reloadIfIdle, 0));
  navigator.serviceWorker.register('/web/sw.js', { scope: '/web/' }).then((reg) => { // (the app at / has its own)
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg?.update?.().catch(() => {}); });
    setInterval(() => { if (document.visibilityState === 'visible') reg?.update?.().catch(() => {}); }, 60000); // (a new version, within a minute)
  }).catch(() => {});
  // (Saying a new version came in: when its version is first seen, above.)
}
loadDefaults();
if (state.auth) start(); else renderAuth();
