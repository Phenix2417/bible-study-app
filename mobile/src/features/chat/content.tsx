// What a message can hold besides words (public/app.js verseCard, bookPassageCard, videoEmbeds, weiboCard, linkCard,
// chatFileView): a shared verse or note, a shelf book's passage, players and cards for links, and files.
import Ionicons from '@expo/vector-icons/Ionicons';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Linking, Modal, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NoticesHere } from '../../components/overlay';
import type { Api } from '../../lib/api';
import { getLang, t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { clock, fileExpiry, fileSize, interleave, isBookFile, isEpubFile, verseRef } from './format';
import { menuSheet, type MenuItem } from './components';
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
  const verseText = { color: c.text, fontSize: 16, lineHeight: 26, fontFamily: Platform.select({ ios: 'Georgia', default: 'serif' }) } as const;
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
      <Text style={[styles.cardHead, { backgroundColor: v.kind === 'note' ? c.highlight.green : c.highlight.yellow, color: c.text }]}>
        {t(v.kind === 'note' ? 'Shared note' : 'Shared verse')} · {verseRef(v)}
        {names ? <Text style={{ fontWeight: '500', opacity: 0.8 }}> · {names}</Text> : null}
      </Text>
      <View style={{ paddingHorizontal: 12, paddingTop: 8, gap: 4 }}>
        {v.parts?.main?.length ? (
          interleave(v.parts).map((p, i) => (
            <Text key={i} style={[verseText, p.alt && { color: c.muted, paddingLeft: 14 }]}>
              {p.num ? <Text style={{ fontSize: 11, color: c.primary, fontWeight: '700' }}>{p.verse} </Text> : null}
              {p.text}
            </Text>
          ))
        ) : (
          <>
            <Text style={verseText}>{v.text}</Text>
            {v.alt ? <Text style={[verseText, { color: c.muted, paddingLeft: 14 }]}>{v.alt.text}</Text> : null}
          </>
        )}
      </View>
      <Pressable accessibilityRole="link" onPress={open} style={styles.cardOpen} hitSlop={4}>
        <Text style={{ color: c.primary, fontWeight: '600', fontSize: 14 }}>{t('Open in Bible →')}</Text>
      </Pressable>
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
      router.push({ pathname: '/library/[id]', params: { id: mine.id, at: JSON.stringify({ chapter: v.chapter, block: mine.format === 'pdf' ? 0 : v.start.verse }) } });
    } catch (e: any) {
      toast(e?.message || "You're offline. Try again when connected.");
    }
  };
  return (
    <View style={[styles.card, { backgroundColor: c.background }]}>
      <Text style={[styles.cardHead, { backgroundColor: v.kind === 'booknote' ? c.highlight.green : c.highlight.yellow, color: c.text }]}>
        {t(v.kind === 'booknote' ? 'Shared note' : 'Shared passage')} · {verseRef(v)}
        {v.author ? <Text style={{ fontWeight: '500', opacity: 0.8 }}> · {v.author}</Text> : null}
      </Text>
      <Text style={{ color: c.text, fontSize: 16, lineHeight: 26, paddingHorizontal: 12, paddingTop: 8 }}>{v.text}</Text>
      <Pressable accessibilityRole="link" onPress={open} style={styles.cardOpen}>
        <Text style={{ color: c.primary, fontWeight: '600', fontSize: 14 }}>{t('Open in book →')}</Text>
      </Pressable>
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
  const brand = <Text style={styles.weiboBrand}>微博</Text>;
  if (!d)
    return (
      <CardShell href={href} max={max}>
        <View style={styles.cardHeadRow}>
          <Text style={{ color: c.text, fontWeight: '700', flex: 1 }}>微博</Text>
          {brand}
        </View>
        <Text style={{ color: c.primary, fontWeight: '600' }}>{failed ? '在微博查看' : t('Loading…')}</Text>
      </CardShell>
    );
  const pic = absolute(server, d.picture);
  return (
    <CardShell href={d.url || href} max={max}>
      <View style={styles.cardHeadRow}>
        {d.avatar ? <Image source={{ uri: absolute(server, d.avatar)! }} style={{ width: 28, height: 28, borderRadius: 14 }} /> : null}
        <Text style={{ color: c.text, fontWeight: '700', flex: 1 }} numberOfLines={1}>{d.author || '微博'}</Text>
        {brand}
      </View>
      {d.text ? <Text style={{ color: c.text, fontSize: 15, lineHeight: 22 }} numberOfLines={6}>{d.text}</Text> : null}
      {pic ? (
        <View style={{ borderRadius: 8, overflow: 'hidden' }}>
          <Image source={{ uri: pic }} style={{ width: '100%', height: 200 }} resizeMode="cover" />
          {d.video ? <Text style={styles.playOver}>▶</Text> : null}
          {d.pictures > 1 ? <Text style={styles.picCount}>+{d.pictures - 1}</Text> : null}
        </View>
      ) : null}
      <Text style={{ color: c.primary, fontWeight: '600' }}>{d.video ? '▶ 在微博观看' : '在微博查看'}</Text>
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
        <Text style={{ color: c.text, fontWeight: '700', flex: 1, fontSize: 15, lineHeight: 21 }} numberOfLines={3}>{d?.title || site}</Text>
        {d?.title ? <Text style={{ color: c.muted, fontSize: 12, fontWeight: '700' }}>{site}</Text> : null}
      </View>
      {!d && !failed ? <Text style={{ color: c.muted }}>{t('Loading…')}</Text> : null}
      {d?.text && d.text !== d.title ? <Text style={{ color: c.text, fontSize: 14, lineHeight: 20 }} numberOfLines={5}>{d.text}</Text> : null}
      {pic && picOk ? <Image source={{ uri: pic }} style={{ width: '100%', height: 170, borderRadius: 8 }} resizeMode="cover" onError={() => setPicOk(false)} /> : null}
      <Text style={{ color: c.primary, fontWeight: '600' }}>{openIn}</Text>
    </CardShell>
  );
}

/* ---------------- files ---------------- */

/** How long a file can still be opened, kept current (every second in its last minute). */
export function ExpiryLine({ f, align }: { f: ChatFile; align?: 'left' | 'right' }) {
  const c = useColors();
  useLang();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!f.expiresAt) return;
    const left = f.expiresAt - Date.now();
    const timer = setInterval(() => tick((n) => n + 1), left < 120000 ? 1000 : 60000);
    return () => clearInterval(timer);
  }, [f.expiresAt]);
  return <Text style={{ color: c.muted, fontSize: 11, textAlign: align, alignSelf: 'stretch' }}>{fileExpiry(f)}</Text>;
}

/** What can be done with a file sent in chat (in its message's menu and its preview): add it to the shelf, save it. */
export function fileActions(api: Api, server: string, f: ChatFile, { save = true } = {}): MenuItem[] {
  if (f.expired) return [];
  return [
    isBookFile(f) ? { label: 'Add to shelf', icon: 'library-outline' as const, run: () => addToShelf(api, f) } : null,
    isBibleChatFile(f) ? { label: 'Add as Bible', icon: 'book-outline' as const, run: () => addBibleFromChatFile(f) } : null, // (shelf)
    save ? { label: 'Save', icon: 'download-outline' as const, run: () => saveFile(chatFileUrl(server, f), f.name).catch(() => toast("Couldn't save the file.")) } : null,
  ].filter(Boolean) as MenuItem[];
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

/** A file in a message. anchor: the message's id (the mini player follows a video or voice message playing there). */
export function FileView({ f, mine, anchor }: { f: ChatFile; mine: boolean; anchor?: number }) {
  useLang();
  const c = useColors();
  const { api, server } = useApp();
  const { width } = useWindowDimensions();
  const url = chatFileUrl(server, f);
  const iconFor = f.kind === 'image' ? 'image-outline' : f.kind === 'video' ? 'videocam-outline' : f.kind === 'audio' ? 'mic-outline' : 'document-outline';
  if (f.expired) {
    const book = isEpubFile(f) && f.book?.title;
    return (
      <View style={[styles.fileRow, { opacity: 0.6 }]}>
        <Ionicons name={book ? 'book-outline' : iconFor} size={28} color={c.muted} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: c.text, fontWeight: '600' }} numberOfLines={2}>
            {book ? f.book!.title : f.kind === 'file' ? f.name : t(f.kind === 'image' ? 'Photo' : f.kind === 'video' ? 'Video' : 'Voice message')}
          </Text>
          {book && f.book?.author ? <Text style={{ color: c.muted, fontSize: 13 }}>{f.book.author}</Text> : null}
          <Text style={{ color: c.muted, fontSize: 12 }}>{t('Expired (files are kept for 30 days)')}</Text>
        </View>
      </View>
    );
  }
  if (f.kind === 'image') return <ChatImage url={url} f={f} maxW={Math.min(240, width * 0.6)} />;
  if (f.kind === 'video') {
    const w = Math.min(280, width * 0.66);
    return <ChatVideo uri={url} anchor={anchor} style={{ width: w, height: w * 0.75 }} />;
  }
  if (f.kind === 'audio') return <Voice url={url} f={f} mine={mine} anchor={anchor} />;
  const open = () => menuSheet(f.name, fileActions(api, server, f));
  // A book: its cover, title and author.
  if (isEpubFile(f)) {
    return (
      <Pressable onPress={open} style={styles.fileRow} accessibilityRole="button">
        {f.book?.cover ? (
          <Image source={{ uri: chatFileUrl(server, { id: f.book.cover }) }} style={styles.cover} />
        ) : (
          <View style={[styles.cover, { backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' }]}>
            <Ionicons name="book-outline" size={24} color={c.muted} />
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={{ color: c.text, fontWeight: '700' }} numberOfLines={3}>{f.book?.title || f.name.replace(/\.(epub|mobi|azw3?)$/i, '')}</Text>
          {f.book?.author ? <Text style={{ color: c.muted, fontSize: 13 }} numberOfLines={1}>{f.book.author}</Text> : null}
          <Text style={{ color: c.muted, fontSize: 12 }}>{f.type === 'application/x-mobipocket-ebook' || /\.(mobi|azw3?)$/i.test(f.name) ? 'MOBI' : 'EPUB'} · {fileSize(f.size)}</Text>
        </View>
      </Pressable>
    );
  }
  return (
    <Pressable onPress={open} style={styles.fileRow} accessibilityRole="button">
      <Ionicons name="document-outline" size={30} color={c.text} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: c.text, fontWeight: '600' }} numberOfLines={2}>{f.name}</Text>
        <Text style={{ color: c.muted, fontSize: 12 }}>{fileSize(f.size)}</Text>
      </View>
    </Pressable>
  );
}

function ChatImage({ url, f, maxW }: { url: string; f: ChatFile; maxW: number }) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    Image.getSize(url, (w, h) => setSize({ w, h }), () => setSize({ w: 4, h: 3 }));
  }, [url]);
  const scale = size ? Math.min(1, maxW / size.w, 320 / size.h) : 1;
  const w = size ? Math.max(80, size.w * scale) : maxW,
    h = size ? Math.max(60, size.h * scale) : maxW * 0.75;
  return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="imagebutton" accessibilityLabel={f.name}>
        <Image source={{ uri: url }} style={{ width: w, height: h, borderRadius: 10 }} resizeMode="cover" />
      </Pressable>
      {open ? <ImagePreview url={url} f={f} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** A picture full screen: close, and its ⋯ (save). */
function ImagePreview({ url, f, onClose }: { url: string; f: ChatFile; onClose: () => void }) {
  const { api, server } = useApp();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <View style={[styles.previewBar, { paddingTop: insets.top + 6 }]}>
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel={t('Close')}>
            <Ionicons name="close" size={28} color="#fff" />
          </Pressable>
          <Text style={{ color: '#fff', flex: 1, textAlign: 'center' }} numberOfLines={1}>{f.name}</Text>
          <Pressable onPress={() => saveFile(url, f.name).catch(() => toast("Couldn't save the file."))} hitSlop={10} accessibilityLabel={t('Save')}>
            <Ionicons name="download-outline" size={26} color="#fff" />
          </Pressable>
        </View>
        <Pressable style={{ flex: 1 }} onPress={onClose}>
          <Image source={{ uri: url }} style={{ flex: 1 }} resizeMode="contain" />
        </Pressable>
        {f.expiresAt ? (
          <View style={{ paddingBottom: insets.bottom + 10, alignItems: 'center' }}>
            <Text style={{ color: '#bbb', fontSize: 12 }}>{fileExpiry(f)}</Text>
          </View>
        ) : null}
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
  const [loading, setLoading] = useState(false);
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
        if (s.isBuffering && !s.playing) setLoading(true);
        else setLoading(false);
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
  const width = Math.round(Math.min(110 + (f.duration || 10) * 2.4, 240));
  return (
    <Pressable onPress={toggle} accessibilityRole="button" accessibilityLabel={t(playing ? 'Pause' : 'Play voice message')} style={[styles.voice, { width, flexDirection: mine ? 'row-reverse' : 'row' }]}>
      {loading ? <ActivityIndicator size="small" color={c.text} /> : <Ionicons name={playing ? 'pause' : 'play'} size={22} color={c.text} />}
      <Text style={{ color: c.text, fontVariant: ['tabular-nums'] }}>{left != null ? clock(left) : f.duration ? clock(f.duration) : ''}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 12, overflow: 'hidden', marginHorizontal: -5 },
  cardHead: { fontSize: 13, fontWeight: '600', paddingVertical: 6, paddingHorizontal: 12 },
  cardOpen: { paddingHorizontal: 12, paddingVertical: 8, alignSelf: 'flex-start' },
  linkCard: { gap: 8, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12 },
  cardHeadRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  weiboBrand: { fontSize: 12, fontWeight: '700', color: '#e6162d' },
  playOver: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, textAlign: 'center', textAlignVertical: 'center', lineHeight: 200, fontSize: 42, color: '#fff' },
  picCount: { position: 'absolute', right: 8, bottom: 8, backgroundColor: 'rgba(0,0,0,0.6)', color: '#fff', fontSize: 12, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 1, overflow: 'hidden' },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 200, maxWidth: 280 },
  cover: { width: 48, height: 68, borderRadius: 4 },
  voice: { alignItems: 'center', gap: 8, minWidth: 96, paddingVertical: 2 },
  previewBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingBottom: 8 },
});

