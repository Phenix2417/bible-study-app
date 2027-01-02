import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '../../components/Icon';
import { loadBookmarks, removeBookmark, useBookmarks, type Bookmark } from '../../features/shelf/bookmarks';
import { openBook } from '../../features/shelf/ShelfScreen';
import { placeIn, type PlaceName } from '../../features/shelf/places';
import { bookById, openShelfBook } from '../../features/shelf/store';
import { t } from '../../features/shelf/strings';
import { font, TitleBar } from '../../features/shelf/ui';
import { getLang, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';

// The shelf books' bookmarks (or one book's: ?lib=), newest first (app.js bookmarksPage): a full page with the title
// bar; a row slides left to show its trash can; a tap opens the book there.
export default function ShelfBookmarks() {
  const { lib } = useLocalSearchParams<{ lib?: string }>();
  const c = useColors();
  useLang();
  const app = useApp();
  const insets = useSafeAreaInsets();
  const list = useBookmarks();
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { loadBookmarks(app.api); }, []);
  const only = lib ? bookById(lib) : null;
  const marks = (list || []).filter((x) => (x.kind === 'book' || x.kind === 'pdf') && (!lib || x.book === lib)).sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
  // (Each bookmark's place by what's printed there, in its book, opened.)
  const [places, setPlaces] = useState<Record<string, PlaceName>>({});
  useEffect(() => {
    let live = true;
    Promise.all(marks.map(async (x) => {
      const b = bookById(x.book);
      if (!b) return [x.id, { main: x.label, sub: null }] as const;
      const book = b.format === 'pdf' ? null : await openShelfBook(app.server, b).catch(() => null);
      return [x.id, x.kind === 'pdf' ? { main: x.label, sub: null } : await placeIn(b, book, x.chapter, null, { frac: x.frac ?? 0 })] as const;
    })).then((xs) => { if (live) setPlaces(Object.fromEntries(xs)); });
    return () => { live = false; };
  }, [marks.map((x) => x.id).join()]);
  const go = (x: Bookmark) => {
    const b = bookById(x.book);
    if (!b) return;
    if (lib && router.canGoBack()) router.back();
    setTimeout(() => openBook(b, { chapter: x.chapter, frac: x.frac || 0, ...(x.blk ? { block: x.blk, word: x.word || 0 } : null) }), lib ? 50 : 0);
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <Stack.Screen options={{ headerShown: false, animation: 'none' }} />
      <TitleBar onBack={() => (router.canGoBack() ? router.back() : router.replace('/shelf'))} backLabel="Back to the book" title={t('Bookmarks')} sub={only ? only.title : t('Shelf')} />
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom }}>
        {list && !marks.length ? <Text style={[font(14), { color: c.muted, marginTop: 20, marginHorizontal: 20 }]}>{t('No bookmarks yet. Tap the bookmark at the top to keep your place.')}</Text> : null}
        {marks.map((x) => (
          <Row key={x.id} x={x} place={places[x.id]} over={lib ? null : bookById(x.book)?.title || x.title} open={open === x.id} setOpen={(o) => setOpen(o ? x.id : null)}
            onGo={() => go(x)} onRemove={() => removeBookmark(app.api, x.id)} />
        ))}
      </ScrollView>
    </View>
  );
}

const REVEAL = 80;
function Row({ x, place, over, open, setOpen, onGo, onRemove }: { x: Bookmark; place?: PlaceName; over?: string | null; open: boolean; setOpen: (o: boolean) => void; onGo: () => void; onRemove: () => void }) {
  const c = useColors();
  const dx = useRef(new Animated.Value(0)).current;
  const [sliding, setSliding] = useState(false);
  const state = useRef({ open });
  state.current.open = open;
  const native = Platform.OS !== 'web';
  useEffect(() => { Animated.timing(dx, { toValue: open ? -REVEAL : 0, duration: 200, useNativeDriver: native }).start(); }, [open]);
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_e, g) => Math.hypot(g.dx, g.dy) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderGrant: () => setSliding(true),
    onPanResponderMove: (_e, g) => dx.setValue(Math.max(-REVEAL, Math.min(0, (state.current.open ? -REVEAL : 0) + g.dx))),
    onPanResponderRelease: (_e, g) => {
      const o = state.current.open ? g.dx < REVEAL * 0.4 : g.dx < -REVEAL * 0.5;
      setOpen(o);
      Animated.timing(dx, { toValue: o ? -REVEAL : 0, duration: 200, useNativeDriver: native }).start(() => setSliding(false));
    },
    onPanResponderTerminate: () => { Animated.timing(dx, { toValue: state.current.open ? -REVEAL : 0, duration: 200, useNativeDriver: native }).start(() => setSliding(false)); },
  })).current;
  return (
    <View style={[styles.row, { borderBottomColor: c.border }]}>
      {open || sliding ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('Remove bookmark')} onPress={onRemove} style={[styles.trash, { backgroundColor: c.danger }]}>
          <Icon name="trash" size={24} color={c.scheme === 'dark' ? '#690005' : '#ffffff'} strokeWidth={1.75} />
        </Pressable>
      ) : null}
      <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX: dx }], backgroundColor: c.background }}>
        <Pressable accessibilityRole="button" onPress={() => (open ? setOpen(false) : onGo())} style={styles.go}>
          <Icon name="bookmark" size={20} color={c.primary} strokeWidth={1.75} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            {over ? <Text style={[font(13, '400', 1.35), { color: c.muted }]}>{over}</Text> : null}
            <Text style={[font(16, '400', 1.35), { color: c.text }]}>{place?.main ?? ''}</Text>
            {place?.sub ? <Text style={[font(14, '400', 1.35), { color: c.muted }]}>{place.sub}</Text> : null}
          </View>
          <Text style={[font(13), { color: c.muted }]}>{new Date(x.createdAt).toLocaleDateString(getLang() === 'zh' ? 'zh-CN' : undefined)}</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { overflow: 'hidden', borderBottomWidth: 1 },
  go: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  trash: { position: 'absolute', right: 0, top: 0, bottom: 0, width: REVEAL, alignItems: 'center', justifyContent: 'center' },
});
