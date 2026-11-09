// The Shelf: the person's own books (EPUB, MOBI, PDF, text) and folders, as in the web app's Shelf tab. A tap opens a
// book (where you left off); a long press gives its options. Folders first, then the books not in one.
import { router, useNavigation } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Button } from '../../components/ui';
import { getLang, t, useLang } from '../../lib/i18n';
import { getJson, setJson } from '../../lib/storage';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { addOneBook, pickBooks } from './addBooks';
import { BookOptions } from './BookOptions';
import { newFolder } from './folders';
import { libraryApi } from './local';
import { PdfWorkerHost } from './pdfTools';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  bookProgress, byFolderName, folderOf, loadCover, loadLibrary, sortShelf, SHELF_SORTS, startShelf, useShelf,
  type Folder, type ShelfBook, type SortKey,
} from './store';
import { Cover, IconButton, OptionRow, Sheet, toast } from './ui';

export type ShelfSort = { key: SortKey; desc?: boolean };
const SORT_KEY = 'shelf.sort';
let sortNow: ShelfSort = { key: 'recent' };
getJson<ShelfSort>(SORT_KEY, { key: 'recent' }).then((s) => { sortNow = s; });
export function useShelfSort(): [ShelfSort, (s: ShelfSort) => void] {
  const [s, setS] = useState(sortNow);
  return [s, (next) => { sortNow = next; setS(next); setJson(SORT_KEY, next); }];
}

type Upload = { key: string; name: string; progress: number };

/** Book tiles in a grid: as many across as fit. */
export function useTileWidth() {
  const { width } = useWindowDimensions();
  const inner = Math.min(width, 980) - 32;
  const cols = Math.max(3, Math.floor((inner + 14) / 134));
  return Math.floor((inner - (cols - 1) * 14) / cols);
}

export function BookTile({ b, width, onPress, onLongPress }: { b: ShelfBook; width: number; onPress: () => void; onLongPress: () => void }) {
  const c = useColors();
  const { server } = useApp();
  const { covers } = useShelf();
  useEffect(() => { loadCover(server, b); }, [server, b]);
  const pct = bookProgress(b);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t(`Open ${b.title}`)} onPress={onPress} onLongPress={onLongPress} delayLongPress={450}
      style={({ pressed }) => [{ width, gap: 4, opacity: pressed ? 0.7 : 1 }]}>
      <Cover book={b} uri={covers[b.id]} width={width} />
      <Text style={[styles.tileTitle, { color: c.text }]} numberOfLines={2}>{b.title}</Text>
      <Text style={[styles.tileMeta, { color: c.muted }]} numberOfLines={1}>{[b.author, pct != null ? `${pct}%` : null].filter(Boolean).join(' · ')}</Text>
    </Pressable>
  );
}

export function FolderTile({ f, count, width, onPress, onLongPress }: { f: Folder; count: number; width: number; onPress: () => void; onLongPress: () => void }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${t('Open folder')} ${f.name}`} onPress={onPress} onLongPress={onLongPress} delayLongPress={450}
      style={({ pressed }) => [{ width, gap: 4, opacity: pressed ? 0.7 : 1 }]}>
      <View style={[styles.folder, { width, height: Math.round(width * 1.5), backgroundColor: c.surface, borderColor: c.border }]}>
        <Ionicons name="folder-outline" size={Math.round(width * 0.4)} color={c.primary} />
        <Text style={{ color: c.muted, fontWeight: '700' }}>{count}</Text>
      </View>
      <Text style={[styles.tileTitle, { color: c.text }]} numberOfLines={2}>{f.name}</Text>
      <Text style={[styles.tileMeta, { color: c.muted }]}>{getLang() === 'zh' ? `${count} 本书` : `${count} ${count === 1 ? 'book' : 'books'}`}</Text>
    </Pressable>
  );
}

export function SortSheet({ visible, onClose, sort, onSort }: { visible: boolean; onClose: () => void; sort: ShelfSort; onSort: (s: ShelfSort) => void }) {
  return (
    <Sheet visible={visible} onClose={onClose} title={t('Sort by')}>
      {SHELF_SORTS.map((s) => {
        const on = s[0] === sort.key, desc = on ? (sort.desc ?? s[3]) : s[3];
        return <OptionRow key={s[0]} icon={on ? 'checkmark' : 'swap-vertical'} on={on} label={t(s[1])} detail={t(s[4][desc ? 1 : 0])}
          onPress={() => { onSort({ key: s[0], desc: on ? !desc : s[3] }); onClose(); }} />;
      })}
    </Sheet>
  );
}

/** Open a shelf book in its reader (and count one more time it's been opened, for sorting by it). */
export function openBook(b: ShelfBook, at?: { chapter: number; frac?: number; block?: number }) {
  router.push({ pathname: '/library/[id]', params: { id: b.id, ...(at ? { at: JSON.stringify(at) } : {}) } });
}

export default function ShelfScreen() {
  const c = useColors();
  useLang();
  const app = useApp();
  const ctx = { api: libraryApi(app.api), server: app.server };
  const shelf = useShelf();
  const width = useTileWidth();
  const [sort, setSort] = useShelfSort();
  const [refreshing, setRefreshing] = useState(false);
  const [menu, setMenu] = useState(false);
  const [sorting, setSorting] = useState(false);
  const [options, setOptions] = useState<ShelfBook | null>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);

  const refresh = useCallback(() => loadLibrary(ctx).catch(() => {}), [app.api, app.server]);
  useEffect(() => {
    if (!app.user?.id) return;
    startShelf(app.user.id).then(refresh);
  }, [app.user?.id, refresh]);

  const add = async () => {
    setMenu(false);
    const files = await pickBooks().catch(() => []);
    for (const f of files) {
      const key = `${f.name}|${f.size}|${Date.now()}`;
      setUploads((u) => [...u, { key, name: f.name, progress: 0 }]);
      const r = await addOneBook(ctx, f, (p) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, progress: p } : x))));
      setUploads((u) => u.filter((x) => x.key !== key));
      toast(r.message);
    }
    if (files.length) refresh();
  };

  const navigation = useNavigation();
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={{ flexDirection: 'row', marginRight: 6 }}>
          <IconButton icon="add" label={t('Add a book')} onPress={add} color={c.primary} />
          <IconButton icon="ellipsis-horizontal" label={t('More options')} onPress={() => setMenu(true)} />
        </View>
      ),
    });
  });

  const books = shelf.books;
  const folders = [...shelf.folders].sort(byFolderName);
  const loose = books ? sortShelf(books.filter((b) => !folderOf(b)), sort) : [];

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView contentContainerStyle={styles.page}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={c.primary} onRefresh={async () => { setRefreshing(true); await refresh(); setRefreshing(false); }} />}>
        {shelf.failed && books ? <Text style={{ color: c.danger }}>{t("Couldn't refresh your shelf. Showing the saved list.")}</Text> : null}
        {uploads.map((u) => (
          <View key={u.key} style={[styles.upload, { backgroundColor: c.card, borderColor: c.border }]}>
            <ActivityIndicator color={c.primary} />
            <Text style={{ color: c.text, flex: 1 }} numberOfLines={1}>{u.name}</Text>
            <Text style={{ color: c.muted }}>{Math.round(u.progress * 100)}%</Text>
          </View>
        ))}
        {!books ? <ActivityIndicator color={c.primary} style={{ marginTop: 40 }} /> : null}
        {books && !books.length && !folders.length ? (
          <View style={{ gap: 14, alignItems: 'flex-start', paddingTop: 20 }}>
            <Text style={{ color: c.text, fontSize: 15, lineHeight: 22 }}>
              {t('Add EPUB, MOBI, PDF or text books from your phone, Google Drive or Dropbox. They’re kept in your account, so they open on any device you sign in on.')}
            </Text>
            <Button label={t('Add a book')} onPress={add} />
          </View>
        ) : null}
        <View style={styles.grid}>
          {books ? folders.map((f) => (
            <FolderTile key={f.id} f={f} width={width} count={books.filter((b) => folderOf(b) === f.id).length}
              onPress={() => router.push({ pathname: '/library/folder/[id]', params: { id: f.id } })}
              onLongPress={() => router.push({ pathname: '/library/folder/[id]', params: { id: f.id, options: '1' } })} />
          )) : null}
          {loose.map((b) => <BookTile key={b.id} b={b} width={width} onPress={() => openBook(b)} onLongPress={() => setOptions(b)} />)}
        </View>
      </ScrollView>

      <Sheet visible={menu} onClose={() => setMenu(false)} title={t('Shelf')}>
        <OptionRow icon="add-circle-outline" label={t('Add a book')} onPress={add} />
        <OptionRow icon="create-outline" label={t('Notes')} onPress={() => { setMenu(false); router.push('/library/notes'); }} />
        <OptionRow icon="bookmarks-outline" label={t('Bookmarks')} onPress={() => { setMenu(false); router.push('/library/bookmarks'); }} />
        <OptionRow icon="book-outline" label={t('Add a Bible')} onPress={() => { setMenu(false); router.push('/library/add-bible'); }} />
        <OptionRow icon="folder-outline" label={t('New folder')} onPress={async () => { setMenu(false); await newFolder(ctx); }} />
        <OptionRow icon="swap-vertical" label={t('Sort by…')} onPress={() => { setMenu(false); setSorting(true); }} />
      </Sheet>
      <SortSheet visible={sorting} onClose={() => setSorting(false)} sort={sort} onSort={setSort} />
      <BookOptions book={options} onClose={() => setOptions(null)} />
      {/* (phones: reads PDFs and draws covers for the shelf, out of sight) */}
      <PdfWorkerHost server={app.server} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, paddingBottom: 48, gap: 12, maxWidth: 980, width: '100%', alignSelf: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, rowGap: 18 },
  tileTitle: { fontSize: 13, fontWeight: '600' },
  tileMeta: { fontSize: 12 },
  folder: { borderRadius: 6, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center', gap: 6 },
  upload: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 12 },
});
