// Moments (动态): what friends post (words, photos, verses; like and comment, as in WeChat Moments) mixed by time with
// what they do — notes and highlights they share with you, days of reading plans read, plans finished. The round
// button writes a post; ⋯ chooses whether your own activity shows to friends.
import { useFocusEffect, useIsFocused, useNavigation } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View, type ScrollViewInstance, type ViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { openMoreMenu } from '../../features/chat/overlay';
import { Icon, RoundBtn, T } from '../../features/chat/ui';
import { openCompose } from '../../features/moments/Compose';
import { CommentBar, useReplying } from '../../features/moments/PostCard';
import { VideoMenuLayer } from '../../features/moments/videoMenu';
import { FeedRow, hasVideo } from '../../features/moments/PostCard';
import { loadMoments, loadMore, markMomentsSeen, oops, useMoments } from '../../features/moments/store';
import { t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';

let activityOn: boolean | null = null;

export default function MomentsTab() {
  useLang();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { api, user } = useApp();
  const { items, more, error, loading } = useMoments();
  const navigation = useNavigation();
  const [refreshing, setRefreshing] = useState(false);
  const [menuOn, setMenuOn] = useState(false);
  const moreBtn = useRef<ViewInstance>(null);
  // The first post whose video is wholly on screen: that video plays by itself (WeChat). Each post's first video
  // registers its box (`videos`); where it is on screen is measured against the list's own box.
  const focused = useIsFocused();
  const videos = useRef(new Map<string, ViewInstance>());
  const list = useRef<ScrollViewInstance>(null);
  const view = useRef({ y: 0, h: 800 });
  const [playing, setPlaying] = useState<string | null>(null);
  const picking = useRef(0);
  const pick = () => {
    const n = ++picking.current;
    const box = list.current as unknown as ViewInstance | null;
    if (!box) return;
    box.measureInWindow((_x, top, _w, h) => {
      const found = [...videos.current].map(([key, v]) => new Promise<{ key: string; y: number } | null>((done) => {
        try { v.measureInWindow((_vx, y, _vw, vh) => done(vh > 0 && y >= top - 1 && y + vh <= top + h + 1 ? { key, y } : null)); } catch { done(null); }
      }));
      Promise.all(found).then((seen) => {
        if (n !== picking.current) return; // (a newer look has started)
        const best = seen.filter(Boolean).sort((a, b) => a!.y - b!.y)[0]?.key ?? null;
        setPlaying((cur) => (cur === best ? cur : best));
      });
    });
  };
  // Commenting: the box at the bottom, with what's replied to scrolled to sit right on top of it (WeChat).
  const replying = useReplying();
  const scrollBy = (dy: number) => list.current?.scrollTo({ y: Math.max(0, view.current.y + dy), animated: true });
  useLayoutEffect(() => navigation.setOptions({ headerShown: false }), [navigation]);
  useFocusEffect(useCallback(() => {
    loadMoments(api, user?.id);
    markMomentsSeen();
    api<{ activity: boolean }>('GET', '/api/moments/settings').then((r) => (activityOn = r.activity)).catch(() => {});
  }, [api, user?.id]));
  const menu = () =>
    moreBtn.current?.measureInWindow((x, y, width, height) => {
      setMenuOn(true);
      openMoreMenu({ x, y, width, height }, [
        { id: 'moments-activity', label: 'Show my activity to friends', icon: 'friends', toggle: {
          get: () => activityOn !== false,
          set: async (on: boolean) => {
            try { activityOn = (await api<{ activity: boolean }>('PUT', '/api/moments/settings', { activity: on })).activity; } catch (e) { oops(e); }
          },
        } },
      ], { onClose: () => setMenuOn(false) });
    });
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
    <ScrollView
      ref={list}
      testID="moments-page"
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: c.background }}
      contentContainerStyle={[styles.page, { paddingTop: 24 + insets.top }, replying ? { paddingBottom: 600 } : null]}
      scrollEventThrottle={200}
      onLayout={(e) => { view.current.h = e.nativeEvent.layout.height; pick(); }}
      onScroll={(e) => {
        const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
        view.current = { y: contentOffset.y, h: layoutMeasurement.height };
        pick();
        if (contentSize.height - contentOffset.y - layoutMeasurement.height < 600) loadMore(api);
      }}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={c.primary} onRefresh={async () => { setRefreshing(true); await loadMoments(api, user?.id); setRefreshing(false); }} />}>
      <View style={styles.titleRow}>
        <T style={[styles.h1, { color: c.text }]} accessibilityRole="header">{t('Moments')}</T>
        <Pressable testID="moment-new" accessibilityRole="button" accessibilityLabel={t('New post')} onPress={openCompose} style={[styles.roundAdd, { backgroundColor: c.surface }]}>
          <Icon name="camera" size={22} color={c.primary} />
        </Pressable>
        <RoundBtn ref={moreBtn} testID="moments-more" icon="more" label="More options" on={menuOn} onPress={menu} style={{ marginRight: -8 }} />
      </View>
      {!items && error ? <T style={{ color: c.danger, fontSize: 14 }}>{t("Couldn't load Moments.")}</T> : null}
      {!items && !error ? <ActivityIndicator color={c.primary} style={{ marginTop: 30 }} /> : null}
      {items && !items.length ? (
        <T style={[styles.empty, { color: c.muted }]}>{t('Nothing here yet. Share something with your friends, or add friends in Chat to see theirs.')}</T>
      ) : null}
      {items?.map((x) => {
        const key = `${x.kind}${x.id}`;
        if (!hasVideo(x)) return <FeedRow key={key} item={x} />;
        return <FeedRow key={key} item={x} active={focused && playing === key} videoRef={(v) => { if (v) { videos.current.set(key, v); setTimeout(pick, 50); } else videos.current.delete(key); }} />;
      })}
      {loading ? <ActivityIndicator color={c.primary} style={{ marginVertical: 16 }} /> : null}
      {items?.length && !more ? <T style={{ color: c.muted, fontSize: 13, textAlign: 'center', marginVertical: 16 }}>{t('That’s everything')}</T> : null}
    </ScrollView>
    {/* Commenting and replying: a box at the bottom, just above the keyboard (as in WeChat), not a pop-up panel. */}
    {focused ? <CommentBar scrollBy={scrollBy} /> : null}
    {/* A held video's options, over the feed. */}
    {focused ? <VideoMenuLayer /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingBottom: 28, maxWidth: 680, width: '100%', alignSelf: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  h1: { flex: 1, fontSize: 28, fontWeight: '500', marginTop: 18, marginBottom: 16 },
  roundAdd: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', boxShadow: '0 1px 4px rgba(0,0,0,0.12)' },
  empty: { textAlign: 'center', paddingVertical: 40, paddingHorizontal: 12, fontSize: 15, lineHeight: 22 },
});
