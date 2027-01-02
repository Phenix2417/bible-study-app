// An EPUB on the shelf in the Bible reader: the Bible versions added from it (as app.js bibleVersionsOf / openAsBible).
import { router } from 'expo-router';

import type { Version } from '../../lib/bible';
import type { Ebook } from './epub';
import { shelfHooks } from './hooks';
import { isEbook, type Ctx, type ShelfBook } from './store';

export type MyVersion = Version & { source?: string | null; missing?: string[] };

export const KNOWN_VERSIONS: [RegExp, string, string][] = [[/\bNABRE\b|\bNAB\b|new american bible/i, 'NABRE', 'New American Bible, Revised Edition'], [/english standard|\bESV\b/i, 'ESV', 'English Standard Version'], [/new international|\bNIV\b/i, 'NIV', 'New International Version'],
  [/new american standard|\bNASB\b/i, 'NASB', 'New American Standard Bible'], [/new king james|\bNKJV\b/i, 'NKJV', 'New King James Version'],
  [/christian standard|\bCSB\b/i, 'CSB', 'Christian Standard Bible'], [/new living|\bNLT\b/i, 'NLT', 'New Living Translation'],
  [/new revised standard|\bNRSV\b/i, 'NRSV', 'New Revised Standard Version'], [/revised standard|\bRSV\b/i, 'RSV', 'Revised Standard Version'],
  [/king james|\bKJV\b/i, 'KJV', 'King James Version'], [/amplified/i, 'AMP', 'Amplified Bible'], [/the message/i, 'MSG', 'The Message']];
export const KNOWN_CHINESE: [RegExp, string, string][] = [[/和合|\bCUV\b/i, '和合本', '和合本'], [/新译本|\bCNV\b/i, '新译本', '新译本'], [/当代|\bCCB\b/i, '当代译本', '当代译本'], [/思高|SBOFM|Studium Biblicum/i, '思高本', '思高本']];
// (The web app's VERSION_YEARS: when the well-known translations were published.)
export const VERSION_YEARS: Record<string, number> = { ESV: 2001, NIV: 1978, NASB: 1971, NKJV: 1982, CSB: 2017, NLT: 1996, NRSV: 1989, RSV: 1952, KJV: 1611, AMP: 1965, MSG: 2002, NABRE: 2011,
  和合本: 1919, 新译本: 1992, 当代译本: 1979, 思高本: 1968 };

/** Open as Bible is offered for an EPUB or MOBI whose details say it's a Bible. */
const BIBLE_WORD = /圣经|聖經|bible/i;
export function bibleOnShelf(b: ShelfBook, book?: Ebook | null) {
  if (!isEbook(b)) return false;
  const i = book?.info;
  return [b.title, b.author, book?.title, ...(i?.authors || []), ...(i?.contributors || []), i?.publisher, ...(i?.subjects || []), i?.description]
    .some((v) => typeof v === 'string' && BIBLE_WORD.test(v));
}

/** The person's own versions imported from this ebook: by its fingerprint, or (imported before that was recorded) by its title. */
export async function bibleVersionsOf(ctx: Ctx, b: ShelfBook, refreshVersions: () => Promise<Version[]>): Promise<MyVersion[]> {
  if (!isEbook(b)) return [];
  const own = ((await refreshVersions().catch(() => [])) as MyVersion[]).filter((v) => v.mine);
  let found = b.sha256 ? own.filter((v) => v.source === b.sha256) : [];
  if (!found.length && /bible|圣经|聖經|和合|新约|新約/i.test(b.title)) {
    const shorts = [...KNOWN_VERSIONS, ...KNOWN_CHINESE].filter(([re]) => re.test(b.title)).map(([, short]) => short);
    found = own.filter((v) => !v.source && shorts.includes(v.short));
    if (b.sha256) for (const v of found) { v.source = b.sha256; ctx.api('PUT', `/api/my-versions/${v.id}`, { source: b.sha256 }).catch(() => {}); }
    if (!found.length) found = own.filter((v) => shorts.includes(v.short));
  }
  return found.slice(0, 2);
}

/** Read these Bibles in the Bible reader: the first, and the second side by side (when the reader offers it). */
export function openBibleVersions(setPosition: (p: { version: string }) => void, versions: { id: string }[]) {
  if (!versions.length) return;
  setPosition({ version: versions[0].id });
  // HOOK (Bible reader): side by side — the Bible reader's own setting for a second version.
  shelfHooks.setParallel?.(versions[1]?.id || null);
  router.navigate('/');
}
