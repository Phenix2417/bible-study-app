// The Bible's bookmarks, newest first (one per chapter; the bookmark in the reader's title bar adds or removes one).
// A tap goes there; slide one to the left for its trash can, or long-press it (as the web app's bookmarksPage).
// Shelf books' and PDFs' bookmarks are kept in the same list (kind 'book' / 'pdf') and are left alone here.
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useNavigation } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Animated, FlatList, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { confirmSheet } from '../components/overlay';
import { uiBookName } from '../lib/format';
import { getLang, t, useLang } from '../lib/i18n';
import { useApp, type Bookmark } from '../state/AppState';
import { useColors } from '../theme';

export default function Bookmarks() {
  const c = useColors();
  useLang();
  const nav = useNavigation();
  const app = useApp();
  useEffect(() => nav.setOptions({ title: t('Bookmarks') }), [nav, getLang()]);
  const marks = app.bookmarks.filter((b) => b.kind === 'bible').sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
  const go = (b: Bookmark) => {
    app.goTo({ book: b.book, chapter: b.chapter, verse: b.verse || undefined });
    router.back();
    router.navigate('/');
  };
  return (
    <FlatList
      style={{ backgroundColor: c.background }}
      contentContainerStyle={{ paddingVertical: 8, flexGrow: 1 }}
      data={marks}
      keyExtractor={(b) => b.id}
      ListEmptyComponent={<Text style={[styles.empty, { color: c.muted }]}>{t('No bookmarks yet. Tap the bookmark at the top to keep your place.')}</Text>}
      renderItem={({ item }) => <Row b={item} onGo={() => go(item)} onRemove={() => app.removeBookmark(item.id)} />}
    />
  );
}

const REVEAL = 80;
function Row({ b, onGo, onRemove }: { b: Bookmark; onGo: () => void; onRemove: () => void }) {
  const c = useColors();
  const x = useRef(new Animated.Value(0)).current;
  const open = useRef(false);
  const native = Platform.OS !== 'web';
  const settle = (to: number) => {
    open.current = to !== 0;
    Animated.timing(x, { toValue: to, duration: 160, useNativeDriver: native }).start();
  };
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderMove: (_e, g) => x.setValue(Math.max(-REVEAL, Math.min(0, (open.current ? -REVEAL : 0) + g.dx))),
      onPanResponderRelease: (_e, g) => settle(open.current ? (g.dx < REVEAL * 0.4 ? -REVEAL : 0) : g.dx < -REVEAL * 0.5 ? -REVEAL : 0),
      onPanResponderTerminate: () => settle(open.current ? -REVEAL : 0),
    }),
  ).current;
  // (The place as it reads in the interface language, whatever it was saved in.)
  const label = b.verse ? `${uiBookName(b.book)} ${b.chapter}:${b.verse}` : b.label || `${uiBookName(b.book)} ${b.chapter}`;
  return (
    <View style={[styles.row, { borderBottomColor: c.border }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('Remove bookmark')} onPress={onRemove} style={[styles.trash, { backgroundColor: c.danger }]}>
        <Ionicons name="trash-outline" size={22} color={c.scheme === 'dark' ? '#690005' : '#fff'} />
      </Pressable>
      <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX: x }], backgroundColor: c.background }}>
        <Pressable
          onPress={() => (open.current ? settle(0) : onGo())}
          onLongPress={async () => {
            if (await confirmSheet({ title: 'Remove bookmark', message: label, action: 'Remove' })) onRemove();
          }}
          style={styles.front}>
          <Ionicons name="bookmark" size={20} color={c.primary} />
          <Text style={[styles.label, { color: c.text }]}>{label}</Text>
          <Text style={{ color: c.muted, fontSize: 13 }}>{new Date(b.createdAt).toLocaleDateString(getLang() === 'zh' ? 'zh-CN' : undefined)}</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { textAlign: 'center', marginTop: 40, fontSize: 15, lineHeight: 21, paddingHorizontal: 24 },
  row: { borderBottomWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  trash: { position: 'absolute', right: 0, top: 0, bottom: 0, width: REVEAL, alignItems: 'center', justifyContent: 'center' },
  front: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 16 },
  label: { flex: 1, fontSize: 17 },
});
