// One thing in Moments: a post (who, words, pictures, a verse, when; like, comment; the likes and comments under it, as
// in WeChat), a note or highlight a friend shares, or a day of a reading plan read.
import { router } from 'expo-router';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Alert, Image, Platform, Pressable, StyleSheet, TextInput, View, useWindowDimensions, type ViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { VerseCard, FilePreview, chatFileUrl } from '../chat/content';
import { displayName } from '../chat/format';
import { confirmSheet } from '../chat/overlay';
import { Avatar, FilledBtn, Icon, T, TextBtn } from '../chat/ui';
import type { ChatFile, ChatUser } from '../chat/types';
import { openBible, useScreenBack } from '../../lib/back';
import { bookName } from '../../lib/bible';
import { getLang, t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { dropPost, oops, putItem, putPost } from './store';
import { MomentVideo } from './MomentVideo';
import { videoMenu } from './videoMenu';
import { postWithoutRest, retryPostUploads, usePostJob } from './uploads';
import type { Comment, FeedItem, NoteItem, PlanItem, Post, Reactions } from './types';

const zh = () => getLang() === 'zh';
export function timeAgo(at: number) {
  const s = Math.max(0, (Date.now() - at) / 1000);
  if (s < 60) return zh() ? '刚刚' : 'Just now';
  if (s < 3600) return zh() ? `${Math.floor(s / 60)}分钟前` : `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return zh() ? `${Math.floor(s / 3600)}小时前` : `${Math.floor(s / 3600)} h ago`;
  if (s < 172800) return zh() ? '昨天' : 'Yesterday';
  return new Date(at).toLocaleDateString(zh() ? 'zh-CN' : undefined, { month: 'short', day: 'numeric', ...(new Date(at).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
}
const who = (u: ChatUser | null | undefined) => displayName(u) || '?';

/** active: this is the first post with a video on screen (its first video plays by itself). */
export function FeedRow({ item, active = false, videoRef }: { item: FeedItem; active?: boolean; videoRef?: (v: ViewInstance | null) => void }) {
  if (item.kind === 'post') return <PostCard p={item} active={active} videoRef={videoRef} />;
  if (item.kind === 'note') return <NoteRow n={item} />;
  return <PlanRow a={item} />;
}

/** Whether a post has a video (to play the first one on screen). */
export const hasVideo = (x: FeedItem) => x.kind === 'post' && x.files.some((f) => f.kind === 'video' && !f.expired);

function PostCard({ p, active, videoRef }: { p: Post; active: boolean; videoRef?: (v: ViewInstance | null) => void }) {
  useLang();
  const c = useColors();
  const { api, server } = useApp();
  const { width } = useWindowDimensions();
  const [preview, setPreview] = useState<ChatFile | null>(null);
  const job = usePostJob(p.id);
  // (Pictures still on their way: the ones on the phone are shown meanwhile.)
  const local = p.pending && job ? job.files.slice(job.sent) : [];
  const count = p.files.length + local.length;
  const firstVideo = p.files.find((f) => f.kind === 'video' && !f.expired)?.id;
  const textW = Math.min(width, 680) - 32 - 44 - 12;
  const one = count === 1, tile = one ? Math.min(220, textW * 0.7) : Math.min(100, (textW - 8) / 3);
  const remove = async () => {
    if (!(await confirmDelete('Delete this post?'))) return;
    try { await api('DELETE', `/api/moments/${p.id}`); dropPost(p.id); } catch (e) { oops(e); }
  };
  return (
    <View testID="moment-post" style={[styles.item, { borderBottomColor: c.border }]}>
      <Avatar name={who(p.user)} size={44} photo={p.user.avatar} />
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <T style={[styles.name, { color: c.primary }]}>{who(p.user)}</T>
        {p.body.trim() ? <T style={[styles.body, { color: c.text }]} selectable>{p.body}</T> : null}
        {count ? (
          <View style={[styles.grid, { width: one ? undefined : tile * 3 + 8 }]}>
            {p.files.map((f) => f.kind === 'video' && !f.expired ? (
              // (A video plays where it is — the post's first, while it's the one on screen — and full screen when tapped.)
              <MomentVideo key={f.id} uri={chatFileUrl(server, f)} size={tile} single={one} active={active && f.id === firstVideo}
                boxRef={f.id === firstVideo ? videoRef : undefined} onLongPress={() => videoMenu(api, server, f)}
                onOpen={() => router.push({ pathname: '/moments/video', params: { file: JSON.stringify(f) } })} />
            ) : (
              <Pressable key={f.id} testID="moment-photo" accessibilityRole="imagebutton" accessibilityLabel={f.name} onPress={() => setPreview(f)}>
                <Image source={{ uri: chatFileUrl(server, f) }} style={{ width: tile, height: tile, borderRadius: 6, backgroundColor: c.surface }} resizeMode="cover" />
              </Pressable>
            ))}
            {local.map((f, i) => (
              <View key={`local${i}`} testID="moment-photo-local">
                {f.type.startsWith('video') ? (
                  <View style={{ width: tile, height: tile, borderRadius: 6, backgroundColor: '#000' }} />
                ) : (
                  <Image source={{ uri: f.uri }} style={{ width: tile, height: tile, borderRadius: 6, backgroundColor: c.surface }} resizeMode="cover" />
                )}
                <View style={[styles.veil, { width: tile, height: tile }]}>
                  {job?.failed ? <Icon name="close" size={26} color="#fff" /> : <ActivityIndicator color="#fff" />}
                </View>
              </View>
            ))}
          </View>
        ) : null}
        {p.mine && p.pending ? <Pending p={p} /> : null}
        {p.ref ? <View style={{ maxWidth: textW }}><VerseCard v={p.ref} /></View> : null}
        <ReactionsBlock target={{ kind: 'post', id: p.id }} r={p} owner={p.mine} at={p.createdAt}
          extra={p.mine ? <TextBtn small label={t('Delete')} onPress={remove} /> : null} />
      </View>
      {preview ? <FilePreview f={preview} onClose={() => setPreview(null)} /> : null}
    </View>
  );
}

/** My post whose pictures are still coming: how far along; if they failed, try again or post without them. */
function Pending({ p }: { p: Post }) {
  const c = useColors();
  const { api, server } = useApp();
  const job = usePostJob(p.id);
  const give = async () => { try { await postWithoutRest(api, p.id); } catch (e) { oops(e); } };
  if (job && !job.failed) {
    return (
      <T testID="moment-uploading" style={{ color: c.muted, fontSize: 13 }}>
        {zh() ? `正在上传照片 ${Math.round(job.progress * 100)}% · 上传完成后朋友才能看到` : `Uploading photos ${Math.round(job.progress * 100)}% · friends see it once they're up`}
      </T>
    );
  }
  return (
    <View testID="moment-upload-failed" style={{ gap: 4 }}>
      <T style={{ color: c.danger, fontSize: 13 }}>
        {job ? (zh() ? '照片上传失败。' : "The photos couldn't be uploaded.") : (zh() ? '照片没有上传完。只有你能看到这条动态。' : "The photos didn't finish uploading. Only you can see this post.")}
      </T>
      <View style={{ flexDirection: 'row', gap: 4, marginLeft: -10 }}>
        {job ? <TextBtn small testID="moment-upload-retry" label={t('Retry')} onPress={() => retryPostUploads(api, server, p.id)} /> : null}
        <TextBtn small testID="moment-upload-skip" label={zh() ? '不带照片发布' : 'Post without photos'} onPress={give} />
      </View>
    </View>
  );
}

/** What's liked and commented on: a post (by its number) or another thing in Moments (by its id: 'n…', 'a…'). */
type Target = { kind: 'post'; id: number } | { kind: 'item'; id: string };
const reactPath = (x: Target, what: 'like' | 'comments') => (x.kind === 'post' ? `/api/moments/${x.id}/${what}` : `/api/moment-items/${x.id}/${what}`);
/** The server's answer put in the feed. */
function applyAnswer(x: Target, r: any) {
  if (x.kind === 'post') { if (r.post) putPost(r.post); }
  else putItem(x.id, r);
}

/**
 * Under each thing in Moments (as in WeChat): when, then like (♡) and comment; under that, who liked it and the
 * comments. Tap a comment: reply to them (or delete one's own); hold: its owner deletes any.
 */
function ReactionsBlock({ target, r, owner, at, extra }: { target: Target; r: Reactions; owner: boolean; at: number; extra?: React.ReactNode }) {
  const c = useColors();
  const { api } = useApp();
  const like = async () => {
    try { applyAnswer(target, await api('PUT', reactPath(target, 'like'), { on: !r.liked })); } catch (e) { oops(e); }
  };
  const block = useRef<ViewInstance>(null);
  const lines = useRef(new Map<number, ViewInstance>());
  // (Replying to the post: its comments' end sits on the box; to a comment: that comment does.)
  const comment = (to?: ChatUser, cm?: Comment) => setReplying({ target, to, under: (cm && lines.current.get(cm.id)) || block.current });
  const del = async (cm: Comment) => {
    if (!(await confirmDelete('Delete this comment?'))) return;
    try { applyAnswer(target, await api('DELETE', target.kind === 'post' ? `/api/moment-comments/${cm.id}` : `/api/moment-item-comments/${cm.id}`)); } catch (e) { oops(e); }
  };
  return (
    <View ref={block} collapsable={false}>
      <View style={styles.meta}>
        <T style={{ color: c.muted, fontSize: 13, flex: 1 }}>{timeAgo(at)}</T>
        {extra}
        <Pressable testID="moment-like" accessibilityRole="button" accessibilityLabel={t(r.liked ? 'Unlike' : 'Like')} onPress={like} style={styles.act}>
          <Icon name="heart" size={20} color={r.liked ? c.danger : c.muted} />
        </Pressable>
        <Pressable testID="moment-comment" accessibilityRole="button" accessibilityLabel={t('Comment')} onPress={() => comment()} style={styles.act}>
          <Icon name="messageCircle" size={20} color={c.muted} />
        </Pressable>
      </View>
      {r.likes.length || r.comments.length ? (
        <View style={[styles.replies, { backgroundColor: c.surface }]}>
          {r.likes.length ? (
            <View style={[styles.likes, r.comments.length ? { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border, paddingBottom: 6 } : null]}>
              <Icon name="heart" size={15} color={c.primary} />
              <T style={{ flex: 1, color: c.primary, fontSize: 14, fontWeight: '500' }}>{r.likes.map(who).join(zh() ? '，' : ', ')}</T>
            </View>
          ) : null}
          {r.comments.map((cm) => (
            <Pressable key={cm.id} ref={(v) => { if (v) lines.current.set(cm.id, v); else lines.current.delete(cm.id); }}
              testID="moment-comment-line" onPress={() => (cm.mine ? del(cm) : comment(cm.user, cm))} onLongPress={() => (cm.mine || owner) && del(cm)} delayLongPress={450} style={{ paddingVertical: 2 }}>
              <T style={{ color: c.text, fontSize: 14, lineHeight: 20 }}>
                <T style={{ color: c.primary, fontWeight: '500' }}>{who(cm.user)}</T>
                {cm.replyTo ? <>{zh() ? '回复' : ' → '}<T style={{ color: c.primary, fontWeight: '500' }}>{who(cm.replyTo)}</T></> : null}
                {`${zh() ? '：' : ': '}${cm.body}`}
              </T>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

// What's being commented on / replied to, shown as the box at the bottom of Moments (CommentBar).
type Replying = { target: Target; to?: ChatUser; under?: ViewInstance | null } | null;
let replying: Replying = null;
const replyingSubs = new Set<() => void>();
export const setReplying = (r: Replying) => { replying = r; replyingSubs.forEach((f) => f()); };
export const useReplying = () => useSyncExternalStore((f) => (replyingSubs.add(f), () => replyingSubs.delete(f)), () => replying, () => replying);

/** The box to comment or reply in, at the bottom of Moments, just above the keyboard (WeChat's): a tap on a post's
 *  speech bubble or on a comment opens it; tapping away with nothing typed closes it. */
/** "Delete …?" — on phones the system's own dialog (the app's pop-up panel didn't show on the owner's Android phone
 *  from Moments: "can't delete post"), in a browser the app's confirm panel. */
function confirmDelete(title: string) {
  if (Platform.OS === 'web') return confirmSheet({ title: t(title) });
  return new Promise<boolean>((resolve) =>
    Alert.alert(t(title), undefined, [
      { text: t('Cancel'), style: 'cancel', onPress: () => resolve(false) },
      { text: t('Delete'), style: 'destructive', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) }));
}

export function CommentBar({ scrollBy }: { scrollBy: (dy: number) => void }) {
  const r = useReplying();
  useEffect(() => () => setReplying(null), []);
  if (!r) return null;
  return <CommentBox key={`${r.target.kind}${r.target.id}/${r.to?.id ?? ''}`} target={r.target} to={r.to} under={r.under} scrollBy={scrollBy} />;
}

function CommentBox({ target, to, under, scrollBy }: { target: Target; to?: ChatUser; under?: ViewInstance | null; scrollBy: (dy: number) => void }) {
  useLang();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { api } = useApp();
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  useScreenBack(() => setReplying(null));
  const input = useRef<any>(null);
  useEffect(() => { const id = setTimeout(() => input.current?.focus(), 60); return () => clearTimeout(id); }, []);
  // What's replied to (the post's last comment, or the comment answered) is scrolled to sit right on top of the box,
  // once the box has settled above the keyboard (its place changes as the keyboard comes up: it's lined up each time).
  const box = useRef<ViewInstance>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lineUp = () => {
    clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      if (!under || !box.current) return;
      box.current.measureInWindow((_x, barTop) => under.measureInWindow((_ux, uy, _uw, uh) => {
        const dy = uy + uh - barTop;
        if (Math.abs(dy) > 2) scrollBy(dy);
      }));
    }, Platform.OS === 'web' ? 60 : 120);
  };
  useEffect(() => () => clearTimeout(settle.current), []);
  const send = async () => {
    if (!v.trim() || sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      applyAnswer(target, await api('POST', reactPath(target, 'comments'), { body: v.trim(), ...(to ? { replyTo: to.id } : {}) }));
      setReplying(null);
    } catch (e) { oops(e); } finally { sending.current = false; setBusy(false); }
  };
  return (
    <View ref={box} onLayout={lineUp} testID="moment-comment-bar" style={[styles.bar, { backgroundColor: c.card, borderTopColor: c.border, paddingBottom: 8 + insets.bottom }]}>
      <TextInput
        ref={input}
        testID="moment-comment-input"
        value={v}
        onChangeText={setV}
        multiline
        maxLength={1000}
        placeholder={to ? (zh() ? `回复 ${who(to)}` : `Reply to ${who(to)}`) : t('Write a comment')}
        placeholderTextColor={c.muted}
        returnKeyType="send"
        submitBehavior="submit"
        onSubmitEditing={send}
        onBlur={() => { if (!v.trim() && !sending.current) setReplying(null); }}
        // (browsers: Enter sends, Shift+Enter a new line)
        onKeyPress={(e) => { const k = e.nativeEvent as { key: string; shiftKey?: boolean }; if (Platform.OS === 'web' && k.key === 'Enter' && !k.shiftKey) { e.preventDefault(); send(); } }}
        style={[styles.barInput, { backgroundColor: c.surface, color: c.text }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
      />
      <FilledBtn testID="moment-comment-send" small label={t('Send')} disabled={busy || !v.trim()} onPress={send} />
    </View>
  );
}

/** A friend's note or highlight (from notes they share): the verses quoted, their words. Tap: the Bible there. */
function NoteRow({ n }: { n: NoteItem }) {
  useLang();
  const c = useColors();
  const { goTo } = useApp();
  const x = n.note;
  const where = `${bookName(x.book, zh())} ${x.chapter}:${x.verseStart}${x.verseEnd !== x.verseStart ? `–${x.verseEnd}` : ''}`;
  const open = () => goToBible(goTo, { book: x.book, chapter: x.chapter, verse: x.verseStart });
  return (
    <View testID="moment-note" style={[styles.item, { borderBottomColor: c.border }]}>
      <Avatar name={who(n.user)} size={44} photo={n.user.avatar} />
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <T style={{ color: c.text, fontSize: 15 }}>
          <T style={[styles.name, { color: c.primary }]}>{who(n.user)}</T>
          {zh() ? (x.body ? ` 在 ${where} 写了笔记` : ` 标记了 ${where}`) : (x.body ? ` wrote a note on ${where}` : ` highlighted ${where}`)}
        </T>
        <Pressable accessibilityRole="link" onPress={open} style={[styles.quote, { backgroundColor: c.surface, borderLeftColor: x.color || c.primary }]}>
          <T style={{ color: c.text, fontSize: 15, lineHeight: 22 }} numberOfLines={4}>{x.quote}</T>
        </Pressable>
        {x.body ? <T style={{ color: c.text, fontSize: 15, lineHeight: 22 }} numberOfLines={6}>{x.body}</T> : null}
        <ReactionsBlock target={{ kind: 'item', id: n.id }} r={n} owner={false} at={n.createdAt} />
      </View>
    </View>
  );
}

function PlanRow({ a }: { a: PlanItem }) {
  useLang();
  const c = useColors();
  const d = a.data;
  const line = a.kind === 'plan_done'
    ? (zh() ? ` 完成了「${d.title}」🎉` : ` finished “${d.title}” 🎉`)
    : (zh() ? ` 读了「${d.title}」（${d.done}/${d.total}）` : ` read in “${d.title}” (${d.done} of ${d.total} days)`);
  return (
    <View testID="moment-plan" style={[styles.item, { borderBottomColor: c.border }]}>
      <Avatar name={who(a.user)} size={44} photo={a.user.avatar} />
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
          <View style={[styles.planIcon, { backgroundColor: c.pill }]}><Icon name={a.kind === 'plan_done' ? 'check' : 'calendarCheck'} size={16} color={c.primary} /></View>
          <T style={{ flex: 1, color: c.text, fontSize: 15, lineHeight: 21 }}><T style={[styles.name, { color: c.primary }]}>{a.mine ? (zh() ? '我' : 'You') : who(a.user)}</T>{line}</T>
        </View>
        <ReactionsBlock target={{ kind: 'item', id: a.id }} r={a} owner={a.mine} at={a.createdAt} />
      </View>
    </View>
  );
}

export function goToBible(goTo: (p: { book: string; chapter: number; verse?: number }) => void, p: { book: string; chapter: number; verse?: number }) {
  goTo(p);
  openBible();
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth },
  barInput: { flex: 1, minHeight: 40, maxHeight: 120, borderRadius: 8, paddingHorizontal: 12, paddingTop: 9, paddingBottom: 9, fontSize: 16, lineHeight: 22 },
  item: { flexDirection: 'row', gap: 12, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  small: { paddingVertical: 10, alignItems: 'center' },
  name: { fontSize: 16, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 23 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  act: { width: 36, height: 32, alignItems: 'center', justifyContent: 'center' },
  replies: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, gap: 2 },
  likes: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  veil: { position: 'absolute', top: 0, left: 0, borderRadius: 6, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  quote: { borderLeftWidth: 3, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 6 },
  planIcon: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: -1 },
});
