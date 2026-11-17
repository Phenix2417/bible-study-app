// Reading plans (the Plan tab): the ready-made ones, worked out here from the books' chapter counts (the server keeps
// only which one, its start day and the days ticked off), and one's own (a list of things to read, one a day).
import { BOOKS, OT_COUNT, ZH_BOOKS, bookName } from '../../lib/bible';
import { getLang } from '../../lib/i18n';

/** Some chapters of one book: chapter `from` to `to`. */
export type Reading = { book: string; from: number; to: number };
export type PlanDay = { index: number; date: string; readings: Reading[]; text?: string; id: string };
export type Plan = {
  id: number; template: string | null; title: string; startDay: string; total: number;
  items?: { id: string; text: string; ref?: { book: string; chapter: number; toChapter?: number } }[];
  done: string[]; createdAt: number; finishedAt: number | null;
};
export type Template = { id: string; title: [string, string]; about: [string, string]; days: number; books: string[]; extra?: string[] };

const ids = BOOKS.map((b) => b.id);
const GOSPELS = ['matthew', 'mark', 'luke', 'john'];
export const TEMPLATES: Template[] = [
  { id: 'bible-year', title: ['Bible in a Year', '一年读完圣经'], about: ['The whole Bible, Genesis to Revelation, about 3–4 chapters a day.', '从创世记到启示录，每天约三四章。'], days: 365, books: ids },
  { id: 'nt-90', title: ['New Testament in 90 Days', '90天读完新约'], about: ['Matthew to Revelation, about 3 chapters a day.', '从马太福音到启示录，每天约三章。'], days: 90, books: ids.slice(OT_COUNT) },
  { id: 'ot-year', title: ['Old Testament in a Year', '一年读完旧约'], about: ['Genesis to Malachi, about 3 chapters a day.', '从创世记到玛拉基书，每天约三章。'], days: 365, books: ids.slice(0, OT_COUNT) },
  { id: 'gospels-30', title: ['The Gospels in 30 Days', '30天读完四福音'], about: ['Matthew, Mark, Luke and John, about 3 chapters a day.', '马太、马可、路加、约翰福音，每天约三章。'], days: 30, books: GOSPELS },
  { id: 'psalms-30', title: ['Psalms in 30 Days', '30天读完诗篇'], about: ['All 150 psalms, 5 a day.', '全部150篇诗篇，每天5篇。'], days: 30, books: ['psalms'] },
  { id: 'psalms-proverbs-31', title: ['Psalms & Proverbs in a Month', '一个月读完诗篇和箴言'], about: ['5 psalms and a chapter of Proverbs every day.', '每天5篇诗篇和1章箴言。'], days: 31, books: ['psalms'], extra: ['proverbs'] },
];
export const templateOf = (id: string | null) => TEMPLATES.find((x) => x.id === id) || null;
const zh = () => getLang() === 'zh';
export const templateTitle = (x: Template) => x.title[zh() ? 1 : 0];
export const templateAbout = (x: Template) => x.about[zh() ? 1 : 0];

/** Chapters spread evenly over the days, as runs of chapters within a book. */
function spread(books: string[], days: number): Reading[][] {
  const chapters: [string, number][] = [];
  for (const id of books) for (let c = 1; c <= (BOOKS.find((b) => b.id === id)?.chapters || 0); c++) chapters.push([id, c]);
  const out: Reading[][] = [];
  for (let d = 0; d < days; d++) {
    const part = chapters.slice(Math.floor((d * chapters.length) / days), Math.floor(((d + 1) * chapters.length) / days));
    const day: Reading[] = [];
    for (const [book, c] of part) {
      const last = day[day.length - 1];
      if (last && last.book === book && last.to === c - 1) last.to = c;
      else day.push({ book, from: c, to: c });
    }
    out.push(day);
  }
  return out;
}

export function addDays(day: string, n: number) {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + n);
  return localDay(d);
}
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Days from one day to another (today: `to` left out). */
export const daysBetween = (from: string, to = localDay()) => Math.round((new Date(`${to}T12:00:00`).getTime() - new Date(`${from}T12:00:00`).getTime()) / 86400000);

const cache = new Map<string, Reading[][]>();
/** Every day of a plan: its date, what to read, and its id (what's stored when it's ticked off). */
export function planDays(p: Plan): PlanDay[] {
  const t = templateOf(p.template);
  if (t) {
    let all = cache.get(t.id);
    if (!all) {
      all = spread(t.books, t.days);
      if (t.extra) spread(t.extra, t.days).forEach((r, i) => all![i].push(...r));
      cache.set(t.id, all);
    }
    return all.map((readings, i) => ({ index: i, id: String(i), date: addDays(p.startDay, i), readings }));
  }
  return (p.items || []).map((x, i) => ({
    index: i, id: x.id, date: addDays(p.startDay, i), text: x.text,
    readings: x.ref ? [{ book: x.ref.book, from: x.ref.chapter, to: x.ref.toChapter || x.ref.chapter }] : [],
  }));
}
/** How many days a ready-made plan has. */
export const templateDays = (id: string) => templateOf(id)?.days || 0;

export function readingLabel(r: Reading) {
  const name = bookName(r.book, zh());
  return r.from === r.to ? `${name} ${r.from}` : `${name} ${r.from}–${r.to}`;
}
export const dayLabel = (d: PlanDay) => d.readings.length ? d.readings.map(readingLabel).join(zh() ? '；' : '; ') : d.text || '';

/** Where a plan stands today: the day it's on, how many are done, the first day not done. */
export function planStatus(p: Plan) {
  const days = planDays(p);
  const done = new Set(p.done);
  const today = Math.max(0, Math.min(days.length - 1, daysBetween(p.startDay)));
  const next = days.find((d) => !done.has(d.id)) || null;
  const behind = next ? Math.max(0, Math.min(days.length - 1, daysBetween(p.startDay)) - next.index) : 0;
  return { days, done, today, next, behind, started: daysBetween(p.startDay) >= 0, count: days.filter((d) => done.has(d.id)).length };
}

/**
 * "Romans 1", "Romans 1-3", "1 Cor 13", "罗马书 8", "约3": a book and chapters, if the words start with a book's name
 * (or the start of one, 3 letters or more); else null (the words are kept as they are).
 */
export function parseReading(text: string): { book: string; chapter: number; toChapter?: number } | null {
  const s = text.trim().replace(/\s+/g, ' ');
  const m = /^(.+?)\s*(\d{1,3})(?:\s*[-–—~至到]\s*(\d{1,3}))?\s*(?:章)?\s*$/.exec(s);
  if (!m) return null;
  const name = m[1].replace(/[.\s]/g, '').toLowerCase();
  if (!name) return null;
  let hit = BOOKS.findIndex((b) => b.id === name || b.name.replace(/\s/g, '').toLowerCase() === name || ZH_BOOKS[BOOKS.indexOf(b)] === m[1].trim());
  if (hit < 0 && name.length >= 3) hit = BOOKS.findIndex((b) => b.id.startsWith(name) || b.name.replace(/\s/g, '').toLowerCase().startsWith(name));
  if (hit < 0 && /[一-鿿]/.test(name)) hit = ZH_BOOKS.findIndex((z) => z.startsWith(m[1].trim()));
  if (hit < 0) return null;
  const b = BOOKS[hit];
  const from = Number(m[2]), to = m[3] ? Number(m[3]) : 0;
  if (from < 1 || from > b.chapters) return null;
  return { book: b.id, chapter: from, ...(to > from && to <= b.chapters ? { toChapter: to } : {}) };
}
