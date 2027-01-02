import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BookOptions } from '../../../features/shelf/BookOptions';
import { deleteFolder, renameFolder } from '../../../features/shelf/folders';
import { libraryApi } from '../../../features/shelf/local';
import { BookTile, booksCount, FolderOptions, SortSheet, openBook, useShelfSort, useTileWidth } from '../../../features/shelf/ShelfScreen';
import { folderOf, loadLibrary, sortShelf, startShelf, useShelf, type ShelfBook } from '../../../features/shelf/store';
import { t } from '../../../features/shelf/strings';
import { BarMoreBtn, font, TitleBar } from '../../../features/shelf/ui';
import { useLang } from '../../../lib/i18n';
import { useApp } from '../../../state/AppState';
import { useColors } from '../../../theme';

// A folder's books, as a page over the shelf (app.js folderPage): the title bar (back, its name and how many books, ⋯ —
// rename, delete, sort), then its books in the shelf's grid.
export default function FolderScreen() {
  const { id, options: openOptions } = useLocalSearchParams<{ id: string; options?: string }>();
  const c = useColors();
  useLang();
  const app = useApp();
  const insets = useSafeAreaInsets();
  const ctx = { api: libraryApi(app.api), server: app.server };
  const shelf = useShelf();
  const width = useTileWidth();
  const [sort, setSort] = useShelfSort();
  const [sorting, setSorting] = useState(false);
  const [options, setOptions] = useState<ShelfBook | null>(null);
  const f = shelf.folders.find((x) => x.id === id);
  const [folderOptions, setFolderOptions] = useState(openOptions === '1');
  // (Opened straight here — the app reloaded on this page, for an update say — the shelf isn't read yet: it was blank.)
  const uid = app.user?.id;
  useEffect(() => {
    if (shelf.books || !uid) return;
    startShelf(uid).then(() => loadLibrary(ctx)).catch(() => {});
  }, [uid]);
  useEffect(() => { if (shelf.books && !f) back(); }, [f, shelf.books]);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/shelf'));
  if (!f) return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <Stack.Screen options={{ headerShown: false, animation: 'none' }} />
      <TitleBar onBack={back} backLabel="Back to shelf" title="" />
      {shelf.failed ? <Text style={[font(14), { color: c.muted, margin: 20 }]}>{t("Couldn't load your shelf. Try again when connected.")}</Text> : <ActivityIndicator color={c.primary} style={{ marginTop: 40 }} />}
    </View>
  );
  const books = sortShelf((shelf.books || []).filter((b) => folderOf(b) === f.id), sort);
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <Stack.Screen options={{ headerShown: false, animation: 'none' }} />
      <TitleBar onBack={back} backLabel="Back to shelf" title={f.name} sub={booksCount(books.length)}
        menu={<BarMoreBtn lang={false} items={() => [
          { id: `fd-rename-${f.id}`, label: 'Rename folder', icon: 'pencil', action: () => renameFolder(ctx, f) },
          { id: `fd-delete-${f.id}`, label: 'Delete folder', icon: 'trash', action: async () => { if (await deleteFolder(ctx, f)) back(); } },
          { id: 'fd-sort', label: 'Sort by…', icon: 'sort', action: () => setSorting(true) },
        ]} />} />
      <ScrollView contentContainerStyle={[styles.page, { paddingBottom: 16 + insets.bottom }]}>
        {!books.length ? <Text style={[font(14), { color: c.muted, marginTop: 4 }]}>{t('No books in this folder yet. Long-press a book on the shelf and choose Move to folder.')}</Text> : null}
        <View style={styles.grid}>
          {books.map((b) => <BookTile key={b.id} b={b} width={width} onPress={() => openBook(b)} onLongPress={() => setOptions(b)} />)}
        </View>
      </ScrollView>
      <SortSheet visible={sorting} onClose={() => setSorting(false)} sort={sort} onSort={setSort} />
      <BookOptions book={options} onClose={() => setOptions(null)} />
      <FolderOptions f={folderOptions ? f : null} ctx={ctx} onClose={() => setFolderOptions(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, maxWidth: 680, width: '100%', alignSelf: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 22 },
});
