import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { BookOptions } from '../../../features/shelf/BookOptions';
import { deleteFolder, renameFolder } from '../../../features/shelf/folders';
import { libraryApi } from '../../../features/shelf/local';
import { BookTile, SortSheet, openBook, useShelfSort, useTileWidth } from '../../../features/shelf/ShelfScreen';
import { folderOf, sortShelf, useShelf, type ShelfBook } from '../../../features/shelf/store';
import { IconButton, OptionRow, Sheet } from '../../../features/shelf/ui';
import { getLang, t, useLang } from '../../../lib/i18n';
import { useApp } from '../../../state/AppState';
import { useColors } from '../../../theme';

// A folder's books, over the shelf (back goes back to it). Its ⋯: rename, delete, sort.
export default function FolderScreen() {
  const { id, options: openOptions } = useLocalSearchParams<{ id: string; options?: string }>();
  const c = useColors();
  useLang();
  const app = useApp();
  const ctx = { api: libraryApi(app.api), server: app.server };
  const shelf = useShelf();
  const width = useTileWidth();
  const [sort, setSort] = useShelfSort();
  const [menu, setMenu] = useState(openOptions === '1');
  const [sorting, setSorting] = useState(false);
  const [options, setOptions] = useState<ShelfBook | null>(null);
  const f = shelf.folders.find((x) => x.id === id);
  useEffect(() => { if (shelf.books && !f) router.back(); }, [f, shelf.books]);
  if (!f) return null;
  const books = sortShelf((shelf.books || []).filter((b) => folderOf(b) === f.id), sort);
  const count = getLang() === 'zh' ? `${books.length} 本书` : `${books.length} ${books.length === 1 ? 'book' : 'books'}`;
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <Stack.Screen options={{ title: f.name, headerRight: () => <IconButton icon="ellipsis-horizontal" label={t('More options')} onPress={() => setMenu(true)} /> }} />
      <ScrollView contentContainerStyle={styles.page}>
        <Text style={{ color: c.muted }}>{count}</Text>
        {!books.length ? <Text style={{ color: c.muted, fontSize: 15, lineHeight: 22 }}>{t('No books in this folder yet. Long-press a book on the shelf and choose Move to folder.')}</Text> : null}
        <View style={styles.grid}>
          {books.map((b) => <BookTile key={b.id} b={b} width={width} onPress={() => openBook(b)} onLongPress={() => setOptions(b)} />)}
        </View>
      </ScrollView>
      <Sheet visible={menu} onClose={() => setMenu(false)} title={f.name}>
        <OptionRow icon="pencil" label={t('Rename folder')} onPress={async () => { setMenu(false); await renameFolder(ctx, f); }} />
        <OptionRow icon="trash-outline" danger label={t('Delete folder')} onPress={async () => { setMenu(false); if (await deleteFolder(ctx, f)) router.back(); }} />
        <OptionRow icon="swap-vertical" label={t('Sort by…')} onPress={() => { setMenu(false); setSorting(true); }} />
      </Sheet>
      <SortSheet visible={sorting} onClose={() => setSorting(false)} sort={sort} onSort={setSort} />
      <BookOptions book={options} onClose={() => setOptions(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, paddingBottom: 48, gap: 12, maxWidth: 980, width: '100%', alignSelf: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, rowGap: 18 },
});
