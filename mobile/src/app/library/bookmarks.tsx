import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { loadBookmarks, removeBookmark, useBookmarks } from '../../features/shelf/bookmarks';
import { openBook } from '../../features/shelf/ShelfScreen';
import { bookById } from '../../features/shelf/store';
import { IconButton } from '../../features/shelf/ui';
import { getLang, t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';

// The shelf books' bookmarks (or one book's: ?lib=), newest first; a tap opens the book there.
export default function ShelfBookmarks() {
  const { lib } = useLocalSearchParams<{ lib?: string }>();
  const c = useColors();
  useLang();
  const app = useApp();
  const list = useBookmarks();
  useEffect(() => { loadBookmarks(app.api); }, []);
  const only = lib ? bookById(lib) : null;
  const marks = (list || []).filter((x) => (x.kind === 'book' || x.kind === 'pdf') && (!lib || x.book === lib)).sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <Stack.Screen options={{ title: t('Bookmarks') }} />
      <ScrollView contentContainerStyle={styles.page}>
        <Text style={{ color: c.muted }}>{only ? only.title : t('Shelf')}</Text>
        {!list ? <ActivityIndicator color={c.primary} /> : null}
        {list && !marks.length ? <Text style={{ color: c.muted, fontSize: 15 }}>{t('No bookmarks yet. Tap the bookmark at the top to keep your place.')}</Text> : null}
        {marks.map((x) => {
          const b = bookById(x.book);
          return (
            <View key={x.id} style={[styles.row, { borderBottomColor: c.border }]}>
              <Pressable style={{ flex: 1, gap: 2 }} onPress={() => {
                if (!b) return;
                if (lib && router.canGoBack()) router.back();
                setTimeout(() => openBook(b, { chapter: x.chapter, frac: x.frac || 0 }), lib ? 50 : 0);
              }}>
                {!lib ? <Text style={{ color: c.muted, fontSize: 12 }} numberOfLines={1}>{b?.title || x.title}</Text> : null}
                <Text style={{ color: c.text, fontSize: 15 }} numberOfLines={2}>{x.label}</Text>
                <Text style={{ color: c.muted, fontSize: 12 }}>{new Date(x.createdAt).toLocaleDateString(getLang() === 'zh' ? 'zh-CN' : undefined)}</Text>
              </Pressable>
              <IconButton icon="trash-outline" label={t('Remove bookmark')} onPress={() => removeBookmark(app.api, x.id)} size={20} />
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, paddingBottom: 48, gap: 6, maxWidth: 720, width: '100%', alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
});
