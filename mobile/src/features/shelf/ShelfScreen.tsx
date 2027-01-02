// The Shelf: the person's own books (EPUB, MOBI, PDF, text) and folders, as the web app's Shelf tab (app.js
// renderLibrary): its title and ⋯, then a grid of covers — the folders first, then the books not in one. A tap opens a
// book (where you left off); a long press gives its options.
import { router, useNavigation } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '../../components/Icon';
import { getLang, useLang } from '../../lib/i18n';
import { getJson, setJson } from '../../lib/storage';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { addOneBook, pickBooks } from './addBooks';
import { BookOptions } from './BookOptions';
import { deleteFolder, newFolder, renameFolder } from './folders';
import { libraryApi } from './local';
import { PdfWorkerHost } from './pdfTools';
import {
  bookProgress, byFolderName, folderOf, loadCover, loadLibrary, sortShelf, SHELF_SORTS, startShelf, useShelf,
  type Ctx, type Folder, type ShelfBook, type SortKey,
} from './store';
import { t } from './strings';
import { Cover, FilledBtn, font, mix, MoreBtn, OptionRow, Sheet, toast } from './ui';

export type ShelfSort = { key: SortKey; desc?: boolean };
const SORT_KEY = 'shelf.sort';
let sortNow: ShelfSort = { key: 'recent' };
const sortListeners = new Set<(s: ShelfSort) => void>();
getJson<ShelfSort>(SORT_KEY, { key: 'recent' }).then((s) => { sortNow = s; sortListeners.forEach((f) => f(s)); });
export function useShelfSort(): [ShelfSort, (s: ShelfSort) => void] {
  const [s, setS] = useState(sortNow);
  useEffect(() => { sortListeners.add(setS); return () => { sortListeners.delete(setS); }; }, []);
  return [s, (next) => { sortNow = next; sortListeners.forEach((f) => f(next)); setJson(SORT_KEY, next); }];
}

type Upload = { key: string; name: string; progress: number };

/** The grid (.lib-grid): as many columns of at least 104px as fit, 14px apart, in the page (at most 680px, 16px in). */
export function useTileWidth() {
  const { width } = useWindowDimensions();
  const inner = Math.min(width, 680) - 32;
  const cols = Math.max(1, Math.floor((inner + 14) / 118));
  return (inner - (cols - 1) * 14) / cols;
}
export const booksCount = (n: number) => (getLang() === 'zh' ? `${n} 本书` : `${n} ${n === 1 ? 'book' : 'books'}`);

/** A grid card (.lib-card, .lib-open): its cover, a title (2 lines) and a line under it; held down a moment, its options. */
function Card({ label, onPress, onLongPress, width, cover, title, meta }: { label: string; onPress: () => void; onLongPress: () => void; width: number; cover: React.ReactNode; title: string; meta: string }) {
  const c = useColors();
  const [held, setHeld] = useState(false);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} delayLongPress={500}
      onLongPress={() => { setHeld(true); onLongPress(); }} onPressOut={() => setHeld(false)} style={{ width, gap: 6 }}>
      {cover}
      <Text style={[font(14, '500', 1.3), { color: c.text }]} numberOfLines={2}>{title}</Text>
      {meta ? <Text style={[font(12), { color: c.muted }]} numberOfLines={1}>{meta}</Text> : null}
      {held ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.1)' }]} /> : null}
    </Pressable>
  );
}

export function BookTile({ b, width, onPress, onLongPress, label, meta }: { b: ShelfBook; width: number; onPress: () => void; onLongPress: () => void; label?: string; meta?: string }) {
  const { server } = useApp();
  const { covers } = useShelf();
  useEffect(() => { loadCover(server, b); }, [server, b]);
  const pct = bookProgress(b);
  return (
    <Card label={label || t(`Open ${b.title}`)} onPress={onPress} onLongPress={onLongPress} width={width} title={b.title}
      cover={<Cover book={b} uri={covers[b.id]} width={width} />} meta={meta ?? [b.author, pct != null ? `${pct}%` : null].filter(Boolean).join(' · ')} />
  );
}

/** A folder in the grid like a book (.lib-folder): a big folder, how many books it holds in a round badge, its name. */
export function FolderTile({ f, count, width, onPress, onLongPress }: { f: Folder; count: number; width: number; onPress: () => void; onLongPress: () => void }) {
  const c = useColors();
  const icon = width * 0.46;
  return (
    <Card label={`${t('Open folder')} ${f.name}`} onPress={onPress} onLongPress={onLongPress} width={width} title={f.name} meta={booksCount(count)}
      cover={
        <View style={[styles.folder, { width, height: (width * 3) / 2, backgroundColor: mix(c.primary, 0.14, c.surface) }]}>
          <Icon name="folder" size={icon} color={c.primary} strokeWidth={1.4} />
          <View style={[styles.count, { backgroundColor: c.primary }]}><Text style={[font(12, '600', 1.3), { color: c.onPrimary, textAlign: 'center' }]}>{count}</Text></View>
        </View>
      } />
  );
}

/** Shelf ⋯ → Sort by (.sort-row): the one chosen ticked, each with which way round it goes; it again, the other way. */
export function SortSheet({ visible, onClose, sort, onSort }: { visible: boolean; onClose: () => void; sort: ShelfSort; onSort: (s: ShelfSort) => void }) {
  return (
    <Sheet visible={visible} onClose={onClose} title={t('Sort by')}>
      {SHELF_SORTS.map((s) => {
        const on = s[0] === sort.key, desc = on ? (sort.desc ?? s[3]) : s[3];
        return <OptionRow key={s[0]} icon={on ? 'check' : 'sort'} on={on} label={t(s[1])} detail={t(s[4][desc ? 1 : 0])}
          onPress={() => { onSort({ key: s[0], desc: on ? !desc : s[3] }); onClose(); }} />;
      })}
    </Sheet>
  );
}

/** A folder's options (a long press on it): rename, delete. */
export function FolderOptions({ f, ctx, onClose }: { f: Folder | null; ctx: Ctx; onClose: () => void }) {
  return (
    <Sheet visible={!!f} onClose={onClose} title={f?.name}>
      {f ? (
        <>
          <OptionRow icon="pencil" label={t('Rename folder')} onPress={() => { onClose(); renameFolder(ctx, f); }} />
          <OptionRow icon="trash" label={t('Delete folder')} onPress={() => { onClose(); deleteFolder(ctx, f); }} />
        </>
      ) : null}
    </Sheet>
  );
}

/** Open a shelf book in its reader (and count one more time it's been opened, for sorting by it). */
export function openBook(b: ShelfBook, at?: { chapter: number; frac?: number; block?: number; word?: number }) {
  router.push({ pathname: '/library/[id]', params: { id: b.id, ...(at ? { at: JSON.stringify(at) } : {}) } });
}

export default function ShelfScreen() {
  const c = useColors();
  useLang();
  const app = useApp();
  const insets = useSafeAreaInsets();
  const ctx = { api: libraryApi(app.api), server: app.server };
  const shelf = useShelf();
  const width = useTileWidth();
  const [sort, setSort] = useShelfSort();
  const [refreshing, setRefreshing] = useState(false);
  const [sorting, setSorting] = useState(false);
  const [options, setOptions] = useState<ShelfBook | null>(null);
  const [folderOptions, setFolderOptions] = useState<Folder | null>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);

  const refresh = useCallback(() => loadLibrary(ctx).catch(() => {}), [app.api, app.server]);
  useEffect(() => {
    if (!app.user?.id) return;
    startShelf(app.user.id).then(refresh);
  }, [app.user?.id, refresh]);

  const add = async () => {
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

  // (The page draws its own title, as the web app's: no navigation header.)
  const navigation = useNavigation();
  useLayoutEffect(() => { navigation.setOptions({ headerShown: false }); }, [navigation]);

  const books = shelf.books;
  const folders = [...shelf.folders].sort(byFolderName);
  const loose = books ? sortShelf(books.filter((b) => !folderOf(b)), sort) : [];

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView contentContainerStyle={[styles.page, { paddingTop: 24 + (Platform.OS === 'web' ? 0 : insets.top) }]}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={c.primary} onRefresh={async () => { setRefreshing(true); await refresh(); setRefreshing(false); }} />}>
        <View style={styles.titleRow}>
          <Text accessibilityRole="header" style={[font(28, '500'), styles.h1, { color: c.text }]}>{t('Shelf')}</Text>
          <MoreBtn style={{ marginRight: -8 }} items={() => [
            { id: 'side-add-book', label: 'Add a book', icon: 'addBook', action: add },
            { id: 'shelf-notes', label: 'Notes', icon: 'notes', action: () => router.push('/library/notes') },
            { id: 'shelf-bookmarks', label: 'Bookmarks', icon: 'bookmarks', action: () => router.push('/library/bookmarks') },
            { id: 'shelf-new-folder', label: 'New folder', icon: 'folder', action: () => newFolder(ctx) },
            { id: 'shelf-sort', label: 'Sort by…', icon: 'sort', action: () => setSorting(true) },
          ]} />
        </View>
        {uploads.map((u) => (
          <View key={u.key} style={[styles.upload, { backgroundColor: c.surface }]}>
            <ActivityIndicator color={c.primary} />
            <Text style={[font(15), { color: c.text, flex: 1 }]} numberOfLines={1}>{u.name}</Text>
            <Text style={[font(13), { color: c.muted }]}>{Math.round(u.progress * 100)}%</Text>
          </View>
        ))}
        {shelf.failed && books ? <Text style={[font(16), { color: c.danger, marginBottom: 16 }]}>{t("Couldn't refresh your shelf. Showing the saved list.")}</Text> : null}
        {books && !books.length && !folders.length ? (
          <View>
            <Text style={[font(16), { color: c.muted, marginVertical: 16 }]}>
              {t('Add EPUB, MOBI, PDF or text books from your phone, Google Drive or Dropbox. They’re kept in your account, so they open on any device you sign in on.')}
            </Text>
            <FilledBtn label={t('Add a book')} onPress={add} style={{ alignSelf: 'flex-start', marginTop: 8 }} />
          </View>
        ) : (
          <View style={styles.grid}>
            {books ? folders.map((f) => (
              <FolderTile key={f.id} f={f} width={width} count={books.filter((b) => folderOf(b) === f.id).length}
                onPress={() => router.push({ pathname: '/library/folder/[id]', params: { id: f.id } })} onLongPress={() => setFolderOptions(f)} />
            )) : null}
            {loose.map((b) => <BookTile key={b.id} b={b} width={width} onPress={() => openBook(b)} onLongPress={() => setOptions(b)} />)}
          </View>
        )}
      </ScrollView>

      <SortSheet visible={sorting} onClose={() => setSorting(false)} sort={sort} onSort={setSort} />
      <BookOptions book={options} onClose={() => setOptions(null)} />
      <FolderOptions f={folderOptions} ctx={ctx} onClose={() => setFolderOptions(null)} />
      {/* (phones: reads PDFs and draws covers for the shelf, out of sight) */}
      <PdfWorkerHost server={app.server} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingBottom: 110, maxWidth: 680, width: '100%', alignSelf: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  h1: { flex: 1, marginTop: 18, marginBottom: 24 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 22 },
  folder: { borderRadius: 6, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 8px rgba(0,0,0,0.25)' } as any,
  count: { position: 'absolute', right: 6, bottom: 6, minWidth: 22, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 11 },
  upload: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, padding: 12, marginBottom: 12 },
});
