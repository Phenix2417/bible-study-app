// The Bible's bookmarks, newest first (one per chapter; the bookmark in the reader's title bar adds or removes one), as
// the web app's bookmarksPage: a full page with its title bar, a row per bookmark — a tap goes there; slide one to the
// left for its trash can. Shelf books' and PDFs' bookmarks are kept in the same list (kind 'book' / 'pdf') and are
// left alone here.
import { router } from 'expo-router';
import { useRef } from 'react';
import { Animated, Easing, FlatList, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '../components/Icon';
import { TitleBar } from '../components/ui';
import { openBible } from '../lib/back';
import { uiBookName } from '../lib/format';
import { getLang, t, useLang } from '../lib/i18n';
import { useApp, type Bookmark } from '../state/AppState';
import { useColors } from '../theme';

export default function Bookmarks() {
  const c = useColors();
  useLang();
  const app = useApp();
  const insets = useSafeAreaInsets();
  const marks = app.bookmarks.filter((b) => b.kind === 'bible').sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
  const back = () => (router.canGoBack() ? router.back() : router.navigate('/'));
  const go = (b: Bookmark) => {
    app.goTo({ book: b.book, chapter: b.chapter, verse: b.verse || undefined });
    openBible();
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <TitleBar title={t('Bookmarks')} sub={t('Bible')} onBack={back} backLabel="Back to the book" />
      <FlatList
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: insets.bottom }}
        data={marks}
        keyExtractor={(b) => b.id}
        ListEmptyComponent={<Text style={[styles.empty, { color: c.muted }]}>{t('No bookmarks yet. Tap the bookmark at the top to keep your place.')}</Text>}
        renderItem={({ item }) => <Row b={item} onGo={() => go(item)} onRemove={() => app.removeBookmark(item.id)} />}
      />
    </View>
  );
}

const REVEAL = 80;
// (.bookmark-row: slides left to show its trash can, .2s ease; one open at a time is enough here.)
function Row({ b, onGo, onRemove }: { b: Bookmark; onGo: () => void; onRemove: () => void }) {
  const c = useColors();
  const x = useRef(new Animated.Value(0)).current;
  const open = useRef(false);
  const native = Platform.OS !== 'web';
  const settle = (to: number) => {
    open.current = to !== 0;
    Animated.timing(x, { toValue: to, duration: 200, easing: Easing.ease, useNativeDriver: native }).start();
  };
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.hypot(g.dx, g.dy) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderMove: (_e, g) => x.setValue(Math.max(-REVEAL, Math.min(0, (open.current ? -REVEAL : 0) + g.dx))),
      onPanResponderRelease: (_e, g) => settle((open.current ? g.dx < REVEAL * 0.4 : g.dx < -REVEAL * 0.5) ? -REVEAL : 0),
      onPanResponderTerminate: () => settle(open.current ? -REVEAL : 0),
    }),
  ).current;
  // (The place as it reads in the interface language, whatever it was saved in.)
  const label = b.verse ? `${uiBookName(b.book)} ${b.chapter}:${b.verse}` : b.label || `${uiBookName(b.book)} ${b.chapter}`;
  return (
    <View style={[styles.row, { borderBottomColor: c.border }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('Remove bookmark')} onPress={onRemove} style={[styles.trash, { backgroundColor: c.danger }]}>
        <Icon name="trash" size={24} color={c.onError} />
      </Pressable>
      <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX: x }], backgroundColor: c.background }}>
        <Pressable onPress={() => (open.current ? settle(0) : onGo())} style={styles.front}>
          <Icon name="bookmark" size={20} color={c.primary} />
          <Text style={[styles.label, { color: c.text }]}>{label}</Text>
          <Text style={[styles.when, { color: c.muted }]}>{new Date(b.createdAt).toLocaleDateString(getLang() === 'zh' ? 'zh-CN' : undefined)}</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  // .empty-inline { muted; 14px; margin: 4px 0 0 }
  empty: { fontSize: 14, marginTop: 20, marginHorizontal: 20 },
  // .bookmark-row { a line under it } .bookmark-go { gap 12; padding 16; 16px } .bookmark-when { muted 13px }
  row: { borderBottomWidth: 1, overflow: 'hidden' },
  trash: { position: 'absolute', right: 0, top: 0, bottom: 0, width: REVEAL, alignItems: 'center', justifyContent: 'center' },
  front: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  label: { flex: 1, fontSize: 16, lineHeight: 21.6 },
  when: { fontSize: 13, lineHeight: 18.85 },
});
