// What a message can hold besides words (public/app.js verseCard, bookPassageCard, videoEmbeds, weiboCard, linkCard,
// chatFileView): a shared verse or note, a shelf book's passage, players and cards for links, and files.
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Image, Linking, Modal, Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SvgXml } from 'react-native-svg';

import { NoticesHere } from '../../components/overlay';
import type { Api } from '../../lib/api';
import { getLang, t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { clock, fileExpiry, fileSize, interleave, isBookFile, isEpubFile, verseRef } from './format';
import { openMoreMenu } from './overlay';
import { FilledIcon, FilledBtn, Icon, RoundBtn, T, TextBtn, type IconName } from './ui';
import { ChatBookView } from './bookView';
import { goToReader } from './nav';
import { fitOf } from './embedSize';
import { changed, follow, unfollow, type Media } from './mini';
import { Frame } from './platform/Frame';
import { saveFile } from './platform/save';
import { ChatVideo } from './platform/Video';
import { toast } from './store';
// (Shelf: "Add as Bible" for a Bible ebook received in chat.)
import { addBibleFromChatFile, isBibleChatFile } from '../shelf/chatBooks';
import { isBookRef, type BibleRef, type BookRef, type ChatFile, type VerseRef } from './types';
import { CARD_SITES, embedUrl, siteOf, LINK_RE as URL_RE, videoOf } from './video';

// Card details, remembered for this session (a chat redraws its messages often).
const cardCache = new Map<string, Promise<any>>();
function cachedGet(api: Api, path: string) {
  if (!cardCache.has(path)) {
    const p = api('GET', path);
    cardCache.set(path, p);
    p.catch(() => cardCache.delete(path));
  }
  return cardCache.get(path)!;
}
function useCached<T>(api: Api, path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!path) return;
    let live = true;
    cachedGet(api, path).then((d) => live && setData(d), () => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [api, path]);
  return { data, failed };
}
const absolute = (server: string, u: string | null | undefined) => (!u ? null : /^https?:/i.test(u) ? u : `${server}${u}`);
export const chatFileUrl = (server: string, f: { id: string }) => `${server}/api/chat-file/${f.id}`;

/* ---------------- shared verses ---------------- */

export function VerseCard({ v }: { v: VerseRef }) {
  if (isBookRef(v)) return <BookPassageCard v={v} />;
  return <BibleCard v={v} />;
}

function BibleCard({ v }: { v: BibleRef }) {
  useLang();
  const c = useColors();
  const app = useApp();
  const known = app.versions.some((x) => x.id === v.version);
  // The translations' names: as sent (the sender's own Bible may not be one this person has), else from the list.
  const name = (x: { version: string; label?: string }) => x.label || app.versions.find((y) => y.id === x.version)?.short || (x.version === 'web' ? 'WEB' : '');
  const names = [name(v), v.alt ? name(v.alt) : ''].filter(Boolean).join(' + ');
  const serif = Platform.select({ ios: 'Georgia', android: 'serif', default: '"Noto Serif", Georgia, serif' });
  const verseText = { color: c.text, fontSize: 16, lineHeight: 27.2, fontFamily: serif, marginHorizontal: 12, marginTop: 8, marginBottom: 2 } as const;
  const open = () => {
    // "Open in Bible": the reader at the verses (lit up for a moment), in the version they were sent in when this person
    // has it — and both versions side by side when they have the second one too.
    const altKnown = known && !!v.alt && v.alt.version !== v.version && app.versions.some((x) => x.id === v.alt!.version);
    app.goTo({
      book: v.book,
      chapter: v.chapter,
      verse: v.start,
      ...(v.end > v.start ? { until: v.end } : {}),
      ...(known ? { version: v.version } : {}),
      ...(altKnown ? { parallel: v.alt!.version } : {}),
    });
    goToReader();
  };
  return (
    <View style={[styles.card, { backgroundColor: c.background }]}>
      <T style={[styles.cardHead, { backgroundColor: v.kind === 'note' ? c.highlight.green : c.highlight.yellow, color: c.text }]}>
        {`${t(v.kind === 'note' ? 'Shared note' : 'Shared verse')} · ${verseRef(v)}`}
        {names ? <T style={{ fontSize: 13, fontWeight: '500', opacity: 0.8 }}>{` · ${names}`}</T> : null}
      </T>
      {v.parts?.main?.length ? (
        interleave(v.parts).map((p, i) => (
          <View key={i} style={p.alt ? styles.alt : null}>
            {p.alt ? <AltMark /> : null}
            <T style={[verseText, p.alt && styles.altText, i > 0 && !p.alt && { marginTop: 6 }]}>
              {p.num ? <T style={{ fontSize: 10.4, color: c.muted, fontWeight: '600', lineHeight: 27.2 }}>{`${p.verse} `}</T> : null}
              {p.text}
            </T>
          </View>
        ))
      ) : (
        <>
          <T style={verseText}>{v.text}</T>
          {v.alt ? (
            <View style={styles.alt}>
              <AltMark />
              <T style={[verseText, styles.altText]}>{v.alt.text}</T>
            </View>
          ) : null}
        </>
      )}
      <TextBtn label={t('Open in Bible →')} onPress={open} style={styles.cardOpen} />
    </View>
  );
}
// (.verse-card-alt::before: a small dotted arrow before the second version's words)
function AltMark() {
  const c = useColors();
  return (
    <View style={styles.altMark} pointerEvents="none">
      <SvgXml width={12} height={12} xml={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="${c.muted}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 1.5v8.5h9" stroke-dasharray="0.1 2.6"/><path d="M9.5 7l3 3-3 3"/></svg>`} />
    </View>
  );
}

// A shelf book's passage or note: its book, where in it, the words, and — for someone with the same book on their shelf —
// a link to read it there. (The shelf reader is its own screen: it's asked to open the book at that place.)
function BookPassageCard({ v }: { v: BookRef }) {
  useLang();
  const c = useColors();
  const { api } = useApp();
  const open = async () => {
    try {
      const { books } = await api<{ books: { id: string; sha256?: string; format?: string }[] }>('GET', '/api/library');
      const mine = books.find((b) => b.sha256 === v.sha256);
      if (!mine) return toast('This book isn’t on your shelf.');
      router.push({ pathname: '/library/[id]', params: { id: mine.id, at: JSON.stringify({ chapter: v.chapter, block: mine.format === 'pdf' ? 0 : v.start.verse, word: v.start.word }) } });
    } catch (e: any) {
      toast(e?.message || "You're offline. Try again when connected.");
    }
  };
  const serif = Platform.select({ ios: 'Georgia', android: 'serif', default: '"Noto Serif", Georgia, serif' });
  return (
    <View style={[styles.card, { backgroundColor: c.background }]}>
      <T style={[styles.cardHead, { backgroundColor: v.kind === 'booknote' ? c.highlight.green : c.highlight.yellow, color: c.text }]}>
        {`${t(v.kind === 'booknote' ? 'Shared note' : 'Shared passage')} · ${verseRef(v)}`}
        {v.author ? <T style={{ fontSize: 13, fontWeight: '500', opacity: 0.8 }}>{v.author}</T> : null}
      </T>
      <T style={{ color: c.text, fontSize: 16, lineHeight: 27.2, fontFamily: serif, marginHorizontal: 12, marginTop: 8, marginBottom: 2 }}>{v.text}</T>
      <TextBtn label={t('Open in book →')} onPress={open} style={styles.cardOpen} />
    </View>
  );
}

/* ---------------- links: players, posts and cards ---------------- */

type Shape = { width: number; height?: number; ratio?: number };
// Shape by platform: wide players; tall for Shorts, TikTok and 抖音; posts (X, Instagram) and music players by height.
function shapeOf(r: any, link: string, max: number): Shape {
  const w = (n: number) => Math.min(n, max);
  if (['tiktok', 'douyin'].includes(r.kind) || r.reel || (r.kind === 'youtube' && /\/shorts\//.test(link))) return { width: w(220), ratio: 9 / 16 };
  if (r.kind === 'x') return { width: w(340), height: 520 };
  if (r.kind === 'instagram') return { width: w(340), height: 600 };
  if (r.kind === 'facebook-post') return { width: w(340), height: 560 };
  if (r.kind === 'spotify') return { width: w(340), height: ['track', 'episode'].includes(r.type) ? 152 : 352 };
  if (r.kind === 'soundcloud') return { width: w(340), height: r.set ? 352 : 166 };
  if (r.kind === 'mixcloud') return { width: w(340), height: 120 };
  if (r.kind === 'applemusic' && !r.video) return { width: w(340), height: r.song ? 175 : 450 };
  return { width: w(320), ratio: 16 / 9 };
}

/** Video and post links in a message show inside the chat; any other link shows as a card (up to three). */
export function LinkEmbeds({ text }: { text: string }) {
  const seen = new Set<string>();
  const found: { v: any; link: string }[] = [];
  for (const x of String(text).matchAll(URL_RE)) {
    const v: any = videoOf(x[0]);
    if (!v || seen.has(v.id) || found.length >= 3) continue;
    seen.add(v.id);
    found.push({ v, link: x[0] });
  }
  if (!found.length) return null;
  return (
    <>
      {found.map(({ v, link }) => (
        <Embed key={v.id} v={v} link={link} />
      ))}
    </>
  );
}

function Embed({ v, link }: { v: any; link: string }) {
  const { api } = useApp();
  const { width } = useWindowDimensions();
  const max = Math.max(200, width * 0.72);
  // An app's short link: ask the server where it leads, then show that post.
  const short = useCached<{ url: string }>(api, v.kind === 'short' ? `/api/video-link?url=${encodeURIComponent(v.url)}` : null);
  let r = v,
    at = link;
  if (v.kind === 'short') {
    if (short.failed) return null;
    if (!short.data) return null;
    r = videoOf(short.data.url);
    at = short.data.url;
    if (!r || r.kind === 'short') return null;
  }
  if (r.kind === 'weibo') return <WeiboCard v={r} link={at} max={max} />;
  if (r.kind === 'card') return <LinkCard v={r} max={max} />;
  const src = embedUrl(r);
  if (!src) return null;
  const s = shapeOf(r, at, max);
  return <Frame src={src} fit={fitOf(r.kind)} style={{ width: s.width, height: s.height ?? s.width / (s.ratio || 16 / 9) }} />;
}

function CardShell({ href, max, children }: { href: string; max: number; children: React.ReactNode }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="link" onPress={() => Linking.openURL(href).catch(() => {})} style={[styles.linkCard, { backgroundColor: c.background, width: Math.min(320, max) }]}>
      {children}
    </Pressable>
  );
}

// A 微博 post as a card (Weibo can't be shown in a frame): author, text, picture or video cover; tap opens it in Weibo.
function WeiboCard({ v, link, max }: { v: any; link: string; max: number }) {
  const c = useColors();
  const { api, server } = useApp();
  const href = /^https?:/i.test(link) ? link : `https://${link}`;
  const { data: d, failed } = useCached<any>(api, `/api/weibo/${encodeURIComponent(v.id)}`);
  const brand = <T style={styles.weiboBrand}>微博</T>;
  if (!d)
    return (
      <CardShell href={href} max={max}>
        <View style={styles.cardHeadRow}>
          <T style={{ color: c.text, fontWeight: '700', flex: 1 }}>微博</T>
          {brand}
        </View>
        <T style={{ color: c.primary, fontWeight: '600' }}>{failed ? '在微博查看' : t('Loading…')}</T>
      </CardShell>
    );
  const pic = absolute(server, d.picture);
  return (
    <CardShell href={d.url || href} max={max}>
      <View style={styles.cardHeadRow}>
        {d.avatar ? <Image source={{ uri: absolute(server, d.avatar)! }} style={{ width: 28, height: 28, borderRadius: 14 }} /> : null}
        <T style={{ color: c.text, fontWeight: '700', flex: 1 }} numberOfLines={1}>{d.author || '微博'}</T>
        {brand}
      </View>
      {d.text ? <T style={{ color: c.text, fontSize: 15, lineHeight: 22 }} numberOfLines={6}>{d.text}</T> : null}
      {pic ? (
        <View style={{ borderRadius: 8, overflow: 'hidden' }}>
          <Image source={{ uri: pic }} style={{ width: '100%', height: 200 }} resizeMode="cover" />
          {d.video ? <T style={styles.playOver}>▶</T> : null}
          {d.pictures > 1 ? <T style={styles.picCount}>+{d.pictures - 1}</T> : null}
        </View>
      ) : null}
      <T style={{ color: c.primary, fontWeight: '600' }}>{d.video ? '▶ 在微博观看' : '在微博查看'}</T>
    </CardShell>
  );
}

// Any other page (a profile, channel, 小红书 note, product, article…): a card with its title, description and picture,
// as the page describes itself. Tap opens it.
function LinkCard({ v, max }: { v: any; max: number }) {
  useLang();
  const c = useColors();
  const { api, server } = useApp();
  const host = new URL(v.url).hostname;
  const domain = siteOf(host);
  const site = domain === 'wikipedia.org' && /^https:\/\/zh\./.test(v.url) ? '维基百科' : (domain && (CARD_SITES as Record<string, string>)[domain]) || host;
  const openIn = getLang() === 'zh' ? `在${site}查看` : `Open in ${site}`;
  const { data: d, failed } = useCached<any>(api, `/api/link-card?url=${encodeURIComponent(v.url)}`);
  const [picOk, setPicOk] = useState(true);
  const pic = absolute(server, d?.image);
  return (
    <CardShell href={v.url} max={max}>
      <View style={styles.cardHeadRow}>
        <T style={{ color: c.text, fontWeight: '700', flexShrink: 1, fontSize: 15, lineHeight: d?.title ? 21 : 21.75 }}>{d?.title || site}</T>
        {d?.title ? <T style={[styles.weiboBrand, { color: c.muted, fontSize: 12 }]}>{site}</T> : null}
      </View>
      {!d && !failed ? <T style={{ color: c.muted, fontSize: 14, marginTop: 4 }}>{t('Loading…')}</T> : null}
      {d?.text && d.text !== d.title ? <T style={{ color: c.text, fontSize: 15, lineHeight: 22.5 }} numberOfLines={6}>{d.text}</T> : null}
      {pic && picOk ? <Image source={{ uri: pic }} style={{ width: '100%', aspectRatio: 1.6, maxHeight: 360, borderRadius: 8 }} resizeMode="cover" onError={() => setPicOk(false)} /> : null}
      {d || failed ? <T style={{ color: c.primary, fontWeight: '600', fontSize: 14 }}>{openIn}</T> : null}
    </CardShell>
  );
}

/* ---------------- files ---------------- */

/** How long a file can still be opened, kept current (every second in its last minute). (.file-expiry) */
export function ExpiryLine({ f, align, media }: { f: ChatFile; align?: 'left' | 'right'; media?: boolean }) {
  const c = useColors();
  useLang();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!f.expiresAt) return;
    const left = f.expiresAt - Date.now();
    const timer = setInterval(() => tick((n) => n + 1), left < 120000 ? 1000 : 60000);
    return () => clearInterval(timer);
  }, [f.expiresAt]);
  return (
    <T style={[{ color: c.text, fontSize: 12, opacity: 0.75, marginTop: -2 }, media && { color: c.muted, opacity: 1, paddingTop: 2, paddingHorizontal: 4, marginTop: 0, textAlign: align }]}>
      {fileExpiry(f)}
    </T>
  );
}

export type FileAction = { label: string; icon: IconName; run: () => void };
/** What can be done with a file sent in chat (in its message's menu and its preview): add it to the shelf, save it. */
export function fileActions(api: Api, server: string, f: ChatFile, { save = true, before = () => {} }: { save?: boolean; before?: () => void } = {}): FileAction[] {
  if (f.expired) return [];
  return [
    isBookFile(f) ? { label: 'Add to shelf', icon: 'addBook' as const, run: () => addToShelf(api, f) } : null,
    isBibleChatFile(f) ? { label: 'Add as Bible', icon: 'versions' as const, run: () => { before(); addBibleFromChatFile(f); } } : null, // (shelf)
    save ? { label: 'Save', icon: 'arrowDown' as const, run: () => saveFile(chatFileUrl(server, f), f.name).catch(() => toast("Couldn't save the file.")) } : null,
  ].filter(Boolean) as FileAction[];
}
// Put a book sent in chat on my shelf: the server keeps it as the same file (nothing is downloaded or sent again).
async function addToShelf(api: Api, f: ChatFile) {
  try {
    const title = (f.book?.title || f.name.replace(/\.[^.]+$/, '')).trim();
    const { book, duplicate } = await api<{ book: { title: string }; duplicate?: boolean }>('POST', '/api/library/from-chat', { file: f.id, title, author: f.book?.author || '' });
    toast(duplicate ? `“${book.title}” is already on your shelf` : `Added “${book.title}”`);
  } catch (e: any) {
    toast(e?.status === 0 ? "You're offline. Try again when connected." : e?.message || 'Something went wrong.');
  }
}

// One voice message plays at a time.
let playingVoice: { player: AudioPlayer; stop: () => void } | null = null;

/** .chat-file-icon: a file's icon on a soft square. */
function FileIcon({ name, big }: { name: IconName; big?: boolean }) {
  const c = useColors();
  return (
    <View style={[styles.fileIcon, big && styles.fileIconBig]}>
      <Icon name={name} size={big ? 36 : 22} color={c.text} />
    </View>
  );
}

/** A file in a message. anchor: the message's id (the mini player follows a video or voice message playing there). */
export function FileView({ f, mine, anchor }: { f: ChatFile; mine: boolean; anchor?: number }) {
  useLang();
  const c = useColors();
  const { server } = useApp();
  const { width } = useWindowDimensions();
  const [preview, setPreview] = useState(false);
  const url = chatFileUrl(server, f);
  const fileMax = Math.min(260, width * 0.64);
  const pv = preview ? <FilePreview f={f} onClose={() => setPreview(false)} /> : null;
  // Files are kept for a month after they're sent. A book's card keeps its title and author, marked expired.
  if (f.expired) {
    const book = isEpubFile(f) && f.book?.title;
    if (book) {
      return (
        <View style={[styles.file, styles.book, { maxWidth: fileMax, opacity: 0.7 }]}>
          <View style={[styles.cover, styles.coverBlank]}><Icon name="books" size={26} color={c.text} /></View>
          <View style={[styles.fileMain, { gap: 3, paddingTop: 2 }]}>
            <T style={[styles.fileName, { color: c.text, fontWeight: '600' }]} numberOfLines={3}>{f.book!.title}</T>
            {f.book?.author ? <T style={{ color: c.text, fontSize: 13, opacity: 0.85 }}>{f.book.author}</T> : null}
            <T style={[styles.fileSize, { color: c.text }]}>{t('Expired (files are kept for 30 days)')}</T>
          </View>
        </View>
      );
    }
    return (
      <View style={[styles.file, { maxWidth: fileMax, opacity: 0.7 }]}>
        <FileIcon name={f.kind === 'image' ? 'image' : f.kind === 'video' ? 'video' : f.kind === 'audio' ? 'mic' : 'file'} />
        <View style={styles.fileMain}>
          <T style={[f.kind === 'file' ? styles.fileName : null, { color: c.text }]} numberOfLines={2}>{f.kind === 'file' ? f.name : t(f.kind === 'image' ? 'Photo' : f.kind === 'video' ? 'Video' : 'Voice message')}</T>
          <T style={[styles.fileSize, { color: c.text }]}>{t('Expired (files are kept for 30 days)')}</T>
        </View>
      </View>
    );
  }
  if (f.kind === 'image') return <ChatImage url={url} f={f} maxW={Math.min(240, width * 0.6)} />;
  if (f.kind === 'video') {
    // (The frame takes the video's own shape, its longer side up to 260.)
    return <ChatVideo uri={url} anchor={anchor} fit={Math.min(260, width * 0.64)} />;
  }
  if (f.kind === 'audio') return <Voice url={url} f={f} mine={mine} anchor={anchor} />;
  // A book: its cover, title and author.
  if (isEpubFile(f)) {
    return (
      <>
        <Pressable onPress={() => setPreview(true)} style={[styles.file, styles.book, { maxWidth: fileMax }]} accessibilityRole="link">
          {f.book?.cover ? (
            <Image source={{ uri: chatFileUrl(server, { id: f.book.cover }) }} style={[styles.cover, { backgroundColor: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,0.25)' }]} />
          ) : (
            <View style={[styles.cover, styles.coverBlank]}><Icon name="books" size={26} color={c.text} /></View>
          )}
          <View style={[styles.fileMain, { gap: 3, paddingTop: 2 }]}>
            <T style={[styles.fileName, { color: c.text, fontWeight: '600' }]} numberOfLines={3}>{f.book?.title || f.name.replace(/\.(epub|mobi|azw3?)$/i, '')}</T>
            {f.book?.author ? <T style={{ color: c.text, fontSize: 13, opacity: 0.85 }} numberOfLines={1}>{f.book.author}</T> : null}
            <T style={[styles.fileSize, { color: c.text }]}>{`${f.type === 'application/x-mobipocket-ebook' || /\.(mobi|azw3?)$/i.test(f.name) ? 'MOBI' : 'EPUB'} · ${fileSize(f.size)}`}</T>
          </View>
        </Pressable>
        {pv}
      </>
    );
  }
  return (
    <>
      <Pressable onPress={() => setPreview(true)} style={[styles.file, { maxWidth: fileMax }]} accessibilityRole="link">
        <FileIcon name="file" />
        <View style={styles.fileMain}>
          <T style={[styles.fileName, { color: c.text }]} numberOfLines={2}>{f.name}</T>
          <T style={[styles.fileSize, { color: c.text }]}>{fileSize(f.size)}</T>
        </View>
      </Pressable>
      {pv}
    </>
  );
}

function ChatImage({ url, f, maxW }: { url: string; f: ChatFile; maxW: number }) {
  const c = useColors();
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    Image.getSize(url, (w, h) => setSize({ w, h }), () => setSize({ w: 4, h: 3 }));
  }, [url]);
  // (.chat-img: at most 240 wide (60% of the screen) and 320 high, its own shape)
  const scale = size ? Math.min(1, maxW / size.w, 320 / size.h) : 1;
  const w = size ? size.w * scale : maxW,
    h = size ? size.h * scale : maxW * 0.75;
  return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="imagebutton" accessibilityLabel={f.name}>
        <Image source={{ uri: url }} style={{ width: w, height: h, borderRadius: 10, backgroundColor: c.surface }} resizeMode="cover" />
      </Pressable>
      {open ? <FilePreview f={f} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/**
 * A chat file full screen, to see what's in it before saving it (public/app.js previewChatFile): the title bar (back,
 * its name and how long it's kept, ⋯ with what can be done with it) over a picture or video on black, a voice
 * message to play, or what the file is.
 */
export function FilePreview({ f, onClose }: { f: ChatFile; onClose: () => void }) {
  useLang();
  const c = useColors();
  const { api, server } = useApp();
  const insets = useSafeAreaInsets();
  const url = chatFileUrl(server, f);
  const more = useRef<any>(null);
  const [menuOn, setMenuOn] = useState(false);
  const actions = f.expired
    ? [{ label: 'Save', icon: 'arrowDown' as const, run: () => saveFile(url, f.name).catch(() => toast("Couldn't save the file.")) }]
    : fileActions(api, server, f, { before: onClose });
  const openMenu = () =>
    more.current?.measureInWindow((x: number, y: number, width: number, height: number) => {
      setMenuOn(true);
      openMoreMenu({ x, y, width, height }, actions.map((a) => ({ label: a.label, icon: a.icon, run: a.run })), { lang: false, onClose: () => setMenuOn(false) });
    });
  const dark = !f.expired && (f.kind === 'image' || f.kind === 'video');
  const info = (icon: IconName, note?: string, audio?: boolean) => (
    <View style={styles.fpInfo}>
      <FileIcon name={icon} big />
      <T style={{ color: c.text, fontWeight: '600', textAlign: 'center' }}>{f.name}</T>
      {audio ? null : <T style={{ color: c.muted, fontSize: 14 }}>{fileSize(f.size)}</T>}
      {note ? <T style={{ color: c.muted, fontSize: 14, textAlign: 'center' }}>{t(note)}</T> : null}
      {audio ? <Voice url={url} f={f} mine={false} /> : <FilledBtn label={t('Save')} onPress={() => saveFile(url, f.name).catch(() => toast("Couldn't save the file."))} />}
    </View>
  );
  return (
    <Modal visible animationType="none" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: c.background }}>
        <View style={[{ flex: 1 }, dark && { backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }]}>
          {f.expired ? info('file', 'Expired (files are kept for 30 days)')
            : f.kind === 'image' ? <Image source={{ uri: url }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
              : f.kind === 'video' ? <ChatVideo uri={url} style={{ width: '100%', height: '100%', borderRadius: 0 }} />
                : f.kind === 'audio' ? info('mic', undefined, true)
                  : isEpubFile(f) || /\.(txt|md|text)$/i.test(f.name) ? <ChatBookView url={url} name={f.name} epub={isEpubFile(f)} />
                    : info(isBookFile(f) ? 'books' : 'file', isBookFile(f) ? 'Add it to your shelf to read it.' : "This kind of file can't be shown here. Save it to open it with another app.")}
        </View>
        <View style={[styles.fpTop, { backgroundColor: c.card, paddingTop: 6 + insets.top }]}>
          <RoundBtn icon="back" label="Close" size={48} iconSize={26} onPress={onClose} />
          <View style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
            <T style={{ color: c.text, fontSize: 16, fontWeight: '600' }} numberOfLines={1}>{f.book?.title || f.name}</T>
            {f.expiresAt && !f.expired ? <T style={{ color: c.muted, fontSize: 12 }}>{fileExpiry(f)}</T> : null}
          </View>
          {actions.length ? <RoundBtn ref={more} icon="more" label="More options" size={48} iconSize={26} on={menuOn} onPress={openMenu} /> : <View style={{ width: 48 }} />}
        </View>
      </View>
      <NoticesHere />
    </Modal>
  );
}

/** A voice message (or a sound file): play / pause, and the time left while it plays. A tap plays it from the start. */
function Voice({ url, f, mine, anchor }: { url: string; f: ChatFile; mine: boolean; anchor?: number }) {
  const c = useColors();
  const player = useRef<AudioPlayer | null>(null);
  const [playing, setPlaying] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  // What the mini player sees and does (it plays on from where it is).
  const media = useRef<Media | null>(null);
  if (!media.current && anchor != null) {
    media.current = {
      anchor,
      kind: 'audio',
      play: () => start(false),
      pause: () => player.current?.pause(),
      seek: (sec) => void player.current?.seekTo(sec).catch(() => {}),
      playing: () => !!player.current?.playing,
      time: () => player.current?.currentTime || 0,
      duration: () => player.current?.duration || f.duration || 0,
    };
  }
  useEffect(
    () => () => {
      if (playingVoice?.player === player.current) playingVoice = null;
      if (media.current) unfollow(media.current);
      player.current?.remove();
    },
    [],
  );
  const stop = () => {
    player.current?.pause();
    setPlaying(false);
    setLeft(null);
  };
  function start(fromStart: boolean) {
    if (playingVoice && playingVoice.player !== player.current) playingVoice.stop();
    if (!player.current) {
      const p = createAudioPlayer({ uri: url }, { updateInterval: 250 });
      p.addListener('playbackStatusUpdate', (s) => {
        setPlaying(s.playing);
        if (s.duration && (s.playing || s.currentTime > 0)) setLeft(Math.max(0, s.duration - s.currentTime));
        if (media.current) changed(media.current);
        if (s.didJustFinish) {
          setPlaying(false);
          setLeft(null);
          p.pause();
          p.seekTo(0).catch(() => {});
          if (media.current) unfollow(media.current);
        }
      });
      player.current = p;
    }
    const p = player.current;
    playingVoice = { player: p, stop };
    if (fromStart) p.seekTo(0).catch(() => {});
    p.play();
    setPlaying(true);
    // (On phones a recording that can't be loaded or played fails quietly: if it hasn't started after a few seconds,
    // stop and say so, rather than show it playing.)
    if (Platform.OS !== 'web') {
      setTimeout(() => {
        if (player.current === p && playingVoice?.player === p && !p.playing && !(p.currentTime > 0)) {
          stop();
          toast("Couldn't play this voice message.");
        }
      }, 6000);
    }
    if (media.current) follow(media.current);
  }
  const toggle = () => {
    if (playing) return stop();
    try {
      start(true);
    } catch {
      toast("Couldn't play this voice message.");
    }
  };
  // (.voice-msg: wider the longer it is; its icon pulses while it plays)
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!playing) {
      pulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.4, duration: 500, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(pulse, { toValue: 1, duration: 500, useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [playing]);
  const width = Math.round(Math.min(110 + (f.duration || 10) * 2.4, 240));
  return (
    <Pressable testID="voice" onPress={toggle} accessibilityRole="button" accessibilityLabel={t(playing ? 'Pause' : 'Play voice message')} style={[styles.voice, { width, flexDirection: mine ? 'row-reverse' : 'row' }]}>
      {/* (the icon's box is its line's height, the icon at its top, as the web app lays it out) */}
      <Animated.View style={{ opacity: pulse, height: 24.2, alignSelf: 'flex-start' }}>
        <FilledIcon name={playing ? 'pause' : 'play'} size={18} color={c.text} />
      </Animated.View>
      <T style={{ color: c.text, fontSize: 14, opacity: 0.85, fontVariant: ['tabular-nums'] }}>{left != null ? clock(left) : f.duration ? clock(f.duration) : ''}</T>
    </Pressable>
  );
}

// (styles.css .verse-card, .weibo-*, .chat-file, .chat-book, .voice-msg, .fp-*)
const styles = StyleSheet.create({
  card: { borderRadius: 12, overflow: 'hidden', marginHorizontal: -5 },
  cardHead: { fontSize: 13, fontWeight: '600', paddingVertical: 6, paddingHorizontal: 12 },
  cardOpen: { marginHorizontal: 4, marginBottom: 4, alignSelf: 'flex-start' },
  alt: { marginTop: 4 },
  altText: { paddingLeft: 19.2 },
  altMark: { position: 'absolute', left: 12, top: 8 + 8.8, width: 12, height: 12 },
  linkCard: { gap: 8, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12 },
  cardHeadRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  weiboBrand: { fontSize: 12, fontWeight: '700', color: '#e6162d', marginLeft: 'auto' },
  playOver: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, textAlign: 'center', textAlignVertical: 'center', lineHeight: 200, fontSize: 42, color: '#fff' },
  picCount: { position: 'absolute', right: 8, bottom: 8, backgroundColor: 'rgba(0,0,0,0.6)', color: '#fff', fontSize: 12, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 1, overflow: 'hidden' },
  file: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 180 },
  book: { alignItems: 'flex-start' },
  fileMain: { flexShrink: 1, minWidth: 0 },
  fileName: { fontSize: 15 },
  fileSize: { fontSize: 12, opacity: 0.7 },
  fileIcon: { width: 40, height: 40, borderRadius: 8, backgroundColor: 'rgba(127,127,127,0.18)', alignItems: 'center', justifyContent: 'center' },
  fileIconBig: { width: 72, height: 72, borderRadius: 16 },
  cover: { width: 60, height: 84, borderRadius: 4 },
  coverBlank: { backgroundColor: 'rgba(127,127,127,0.18)', alignItems: 'center', justifyContent: 'center' },
  voice: { alignItems: 'center', gap: 8, minWidth: 96, maxWidth: '100%', paddingVertical: 2 },
  fpTop: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 5, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingBottom: 6, boxShadow: '0 0 10px rgba(0,0,0,0.12)' },
  fpInfo: { margin: 'auto', alignItems: 'center', gap: 10, padding: 24, maxWidth: 420 },
});
