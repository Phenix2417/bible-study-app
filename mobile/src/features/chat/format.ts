// Chat helpers ported from public/app.js: quotes and forwards in a message's text, times, file labels, verse names,
// links in text, avatar colours, and a note as a shared verse.
import { HIGHLIGHT, bookName, type Note, type Version } from '../../lib/bible';
import { getLang, t } from '../../lib/i18n';
import { isBookRef, type BibleRef, type ChatFile, type ChatSummary, type VerseRef } from './types';
import { LINK_RE as VIDEO_LINK_RE } from './video';

// A forwarded message starts with a line "↪ [conversation#id] Name" (where it was first sent, and who wrote it); a
// message that quotes another, with "> [#id] Name: words" (the id of the one quoted). Older ones have no [...].
// head: those lines as they are (kept when the message is edited).
export type Split = { fwd: { conv: string | null; id: number | null; from: string } | null; quote: string; qid: number | null; head: string; rest: string };
export function splitQuote(body: string | null | undefined): Split {
  let b = String(body || ''),
    head = '',
    fwd: Split['fwd'] = null,
    quote = '',
    qid: number | null = null;
  const f = b.match(/^↪ (?:\[([\w-]+)#(\d+)\] )?([^\n]{1,120})(?:\n|$)/);
  if (f) {
    fwd = { conv: f[1] || null, id: f[2] ? Number(f[2]) : null, from: f[3] };
    head += f[0];
    b = b.slice(f[0].length);
    // (a forward of a forward sent before the first place was kept: only the first line counts)
    for (let g; (g = b.match(/^↪ (?:\[[\w-]+#\d+\] )?[^\n]{1,120}(?:\n|$)/)); ) {
      head += g[0];
      b = b.slice(g[0].length);
    }
  }
  const m = b.match(/^> (?:\[#(\d+)\] )?([^\n]{1,200})\n/);
  if (m) {
    quote = m[2];
    qid = m[1] ? Number(m[1]) : null;
    head += m[0];
    b = b.slice(m[0].length);
  }
  return { fwd, quote, qid, head, rest: b };
}

/** A conversation, the same for everyone in it: a group by its id; two people by both their ids (as the web app). */
export const convKey = (chat: { kind: string; id: number }, myId: number) =>
  chat.kind === 'group' ? `g${chat.id}` : `d${[Number(myId), Number(chat.id)].sort((a, b) => a - b).join('-')}`;

const locale = () => (getLang() === 'zh' ? 'zh-CN' : undefined);
const hhmm = (at: number) => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hour12: false });

/** 19:02 today; 昨天 / Yesterday; a weekday this week; else the date. */
export function chatTime(at: number) {
  const d = new Date(at),
    now = new Date(),
    day = 86400000;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (at >= startOfToday) return hhmm(at);
  if (at >= startOfToday - day) return getLang() === 'zh' ? '昨天' : 'Yesterday';
  if (at >= startOfToday - 6 * day) return d.toLocaleDateString(locale(), { weekday: 'short' });
  return d.toLocaleDateString(locale(), { month: 'numeric', day: 'numeric' });
}
/** The line between messages more than half an hour apart (or on another day): "Today 19:02", "Yesterday 08:15"… */
export function dayLine(at: number) {
  const today = new Date(at).toDateString() === new Date().toDateString();
  return `${today ? (getLang() === 'zh' ? '今天' : 'Today') : chatTime(at)} ${hhmm(at)}`;
}

export const clock = (sec?: number) => {
  const s = Math.max(0, Math.round(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
export const fileSize = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(n >= 10485760 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** How long a file sent in chat can still be opened or saved (files are kept for 30 days). */
export function fileExpiry(f: Pick<ChatFile, 'expiresAt'>) {
  if (!f.expiresAt) return '';
  const ms = f.expiresAt - Date.now();
  if (ms <= 0) return t('Expired (files are kept for 30 days)');
  const [n, unit, zh] =
    ms >= 86400000 ? [Math.round(ms / 86400000), 'day', '天']
      : ms >= 3600000 ? [Math.floor(ms / 3600000), 'hour', '小时']
        : ms >= 60000 ? [Math.floor(ms / 60000), 'minute', '分钟']
          : [Math.max(1, Math.floor(ms / 1000)), 'second', '秒'];
  return getLang() === 'zh' ? `还可下载 ${n} ${zh}` : `${n} ${unit}${n === 1 ? '' : 's'} left to download`;
}

export const fileLabel = (f: Pick<ChatFile, 'kind' | 'name' | 'duration'>) =>
  f.kind === 'image' ? t('[Photo]')
    : f.kind === 'video' ? t('[Video]')
      : f.kind === 'audio' ? `${t('[Voice]')}${f.duration ? ` ${clock(f.duration)}` : ''}`
        : `${t('[File]')} ${f.name}`;

/** "John 3:16–17", or a shelf book's "Title · Chapter 3". */
export const verseRef = (v: VerseRef) =>
  isBookRef(v)
    ? v.where && v.where !== v.title ? `${v.title} · ${v.where}` : v.title
    : `${bookName(v.book, getLang() === 'zh')} ${v.chapter}:${v.start}${v.end > v.start ? `–${v.end}` : ''}`;

export const isEpubFile = (f: Pick<ChatFile, 'type' | 'name'>) =>
  f.type === 'application/epub+zip' || f.type === 'application/x-mobipocket-ebook' || /\.(epub|mobi|azw3?)$/i.test(f.name || '');
export const isBookFile = (f: Pick<ChatFile, 'type' | 'name'>) => isEpubFile(f) || /\.(pdf|txt)$/i.test(f.name || '') || f.type === 'application/pdf';

// A round avatar's colour: always the same for the same name (their chat bubbles take it too).
const AVATAR_KEYS = ['pink', 'blue', 'yellow', 'green', 'purple'] as const;
export function avatarColor(name: string | undefined, scheme: 'light' | 'dark') {
  let n = 0;
  for (const ch of String(name || '?')) n = (n * 31 + (ch.codePointAt(0) || 0)) >>> 0;
  return HIGHLIGHT[scheme][AVATAR_KEYS[n % AVATAR_KEYS.length]];
}
export const displayName = (u: { displayName?: string; username?: string } | null | undefined) => u?.displayName || u?.username || '';

// Links in text: the video/post links (Wikipedia titles may be in Chinese), then any other web address.
const TEXT_LINK_RE = new RegExp(`${VIDEO_LINK_RE.source}|(?:https?:\\/\\/|\\bwww\\.)[^\\s<>"'\\u3000-\\u303f\\u3400-\\u9fff\\uff00-\\uffef]+`, 'gi');
export type TextPart = { text: string; href?: string };
export function linkParts(text: string): TextPart[] {
  const out: TextPart[] = [];
  let last = 0;
  for (const m of String(text).matchAll(TEXT_LINK_RE)) {
    const link = m[0].replace(/[.,;:!?)\]]+$/, ''); // trailing punctuation isn't part of the link
    const href = /^https?:/i.test(link) ? link : `https://${link}`;
    out.push({ text: text.slice(last, m.index) }, { text: link, href });
    last = (m.index || 0) + link.length;
  }
  out.push({ text: text.slice(last) });
  return out.filter((x) => x.text !== '');
}

/** Two versions' words verse by verse (as the reader shows them): verse 5, ↳ verse 5 in the second, verse 6, ↳ … */
export function interleave(parts: NonNullable<BibleRef['parts']>) {
  const verses = [...new Set([...parts.main, ...(parts.alt || [])].map(([v]) => v))].sort((a, b) => a - b);
  const text = (list: [number, string][] | undefined, v: number) => (list || []).filter(([x]) => x === v).map(([, s]) => s).join(' ');
  const out: { verse: number; text: string; alt: boolean; num: boolean }[] = [];
  for (const v of verses) {
    const a = text(parts.main, v),
      b = text(parts.alt, v);
    if (a) out.push({ verse: v, text: a, alt: false, num: true });
    if (b) out.push({ verse: v, text: b, alt: true, num: !a });
  }
  return out;
}

/** A note as a shared verse (the web app's noteVerse; a note made on two versions side by side quotes both). */
export function noteVerse(n: Note, versionInfo: (id: string) => Version, isChinese: (id: string) => boolean): BibleRef {
  const version = n.version || 'web';
  const v: BibleRef = { kind: 'note', book: n.book, chapter: n.chapter, start: n.start.verse, end: n.end.verse, version, label: n.versionLabel || versionInfo(version).short, text: n.quote.slice(0, 2000) };
  if (n.parts && !n.alt && n.parts.main?.length) return { ...v, parts: n.parts };
  if (n.alt) return { ...v, ...(n.parts?.main?.length ? { parts: n.parts } : {}), alt: { version: n.alt.version, label: n.alt.label || versionInfo(n.alt.version).short, text: n.alt.quote.slice(0, 2000) } };
  const CJK = /[　-〿㐀-鿿豈-﫿＀-￯「」『』]/;
  const runs = String(n.quote).match(/[　-〿㐀-鿿豈-﫿＀-￯「」『』]+|[^　-〿㐀-鿿豈-﫿＀-￯「」『』]+/g) || [];
  const zh = runs.filter((r) => CJK.test(r)).join(''),
    latin = runs.filter((r) => !CJK.test(r) && /[A-Za-z]/.test(r)).map((r) => r.trim()).join(' ');
  if (!zh || !latin) return v;
  const mainZh = isChinese(version);
  return { ...v, text: (mainZh ? zh : latin).slice(0, 2000), alt: { version, label: mainZh ? 'English' : '中文', text: (mainZh ? latin : zh).slice(0, 2000) } };
}

/** The chat list's line under a conversation's name: who said what last. */
export function lastLine(x: ChatSummary) {
  const l = x.last;
  if (!l) return '';
  if (l.deleted) return t('This message was deleted');
  const zh = getLang() === 'zh';
  // (A quote's or a forward's own line isn't shown as it's sent: what's quoted, then the words, as in the message.)
  const { rest, quote } = splitQuote(l.body);
  const said = [quote ? (zh ? `「${quote}」` : `“${quote}”`) : '', rest.trim()].filter(Boolean).join(' ');
  const who = x.kind === 'group' && l.from ? `${displayName(l.from)}：` : l.mine ? (zh ? '我：' : 'You: ') : '';
  const what = l.verse
    ? `${t(l.verse.kind === 'note' || l.verse.kind === 'booknote' ? 'Shared a note' : 'Shared')} ${verseRef(l.verse)}${said ? `：${said}` : ''}`
    : l.file ? `${fileLabel(l.file)}${said ? ` ${said}` : ''}` : said;
  return who + what;
}
