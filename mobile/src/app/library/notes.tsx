import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { openBookNoteEditor } from '../../features/shelf/BookNoteEditor';
import { chapterLabel } from '../../features/shelf/BookReader';
import type { Ebook } from '../../features/shelf/epub';
import { shelfHooks } from '../../features/shelf/hooks';
import { BookNoteCard, newestFirst, notesCount, Segmented } from '../../features/shelf/noteCards';
import { placeIn, type PlaceName } from '../../features/shelf/places';
import { openBook } from '../../features/shelf/ShelfScreen';
import {
  bookById, deleteBookNote, getShelf, loadBookNotes, loadLibrary, openedBook, openShelfBook, startShelf, useShelf, type BookNote, type ShelfBook,
} from '../../features/shelf/store';
import { t } from '../../features/shelf/strings';
import { confirmSheet, font, TitleBar, toast, type MenuEntry } from '../../features/shelf/ui';
import { useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';

// Every shelf book's highlights and notes (or one book's: ?lib=), newest first — mine, or friends' in their copies of
// the same books (app.js shelfNotesPage): a full page with the title bar, the Mine / Friends' switch, then the cards.
// A tap opens the book there; each card's ⋯ edits, shares or deletes it.
let tabNow: 'mine' | 'friends' = 'mine';
export default function ShelfNotes() {
  const { lib } = useLocalSearchParams<{ lib?: string }>();
  const c = useColors();
  useLang();
  const app = useApp();
  const insets = useSafeAreaInsets();
  const ctx = { api: app.api, server: app.server };
  const shelf = useShelf();
  const [tab, setTabState] = useState<'mine' | 'friends'>(tabNow);
  const setTab = (v: 'mine' | 'friends') => { tabNow = v; setTabState(v); };
  const [loading, setLoading] = useState(true);
  const [friends, setFriends] = useState<BookNote[] | null>(null);
  const [error, setError] = useState('');
  const [opened, setOpened] = useState<Record<string, Ebook>>({});
  const only = lib ? bookById(lib) : null;

  useEffect(() => {
    (async () => {
      if (app.user?.id) await startShelf(app.user.id);
      const books = (lib ? [bookById(lib)] : null)?.filter(Boolean) as ShelfBook[] | undefined
        || await loadLibrary(ctx).catch(() => getShelf().books || []);
      await Promise.all(books.map((b) => loadBookNotes(ctx, b.id)));
      // (Chapter names from the books themselves.)
      const withNotes = books.filter((b) => b.format !== 'pdf' && (getShelf().notes[b.id] || []).length);
      const got: Record<string, Ebook> = {};
      await Promise.all(withNotes.map((b) => openShelfBook(app.server, b).then((e) => { got[b.id] = e; }).catch(() => {})));
      setOpened(got);
      setLoading(false);
    })();
  }, [lib]);
  useEffect(() => {
    if (tab !== 'friends' || friends) return;
    app.api<{ notes: BookNote[] }>('GET', `/api/friends/library-notes${lib ? `?lib=${encodeURIComponent(lib)}` : ''}`)
      .then((r) => setFriends(r.notes)).catch(() => { setFriends([]); setError(t("Couldn't load friends' notes. Check your connection.")); });
  }, [tab]);

  const mine = useMemo(() => Object.entries(shelf.notes).filter(([id]) => !lib || id === lib).flatMap(([, list]) => list).sort(newestFirst), [shelf.notes, lib]);
  const list = tab === 'mine' ? mine : [...(friends || [])].sort(newestFirst);
  // (Each note's place by what's printed there: the chapter's heading, and the part under it.)
  const [places, setPlaces] = useState<Record<string, PlaceName>>({});
  useEffect(() => {
    let live = true;
    Promise.all(list.map(async (n) => {
      const b = bookById(n.lib);
      if (!b) return [n.id, null] as const;
      return [n.id, await placeIn(b, opened[b.id] || openedBook(b.id), n.chapter, n.page || null, { block: n.start.verse, endBlock: n.end.verse }, false)] as const;
    })).then((xs) => { if (live) setPlaces(Object.fromEntries(xs.filter(([, v]) => v)) as Record<string, PlaceName>); });
    return () => { live = false; };
  }, [list.map((n) => n.id).join(), opened]);
  const placeOf = (n: BookNote, b: ShelfBook | null) => {
    if (places[n.id]) return places[n.id].main;
    if (!b) return n.page ? t(`Page ${n.page}`) : chapterLabel(n.chapter);
    if (b.format === 'pdf') return t(`Page ${n.page || n.chapter + 1}`);
    return (opened[b.id] || openedBook(b.id))?.chapterTitle(n.chapter) || chapterLabel(n.chapter);
  };
  const go = (n: BookNote, b: ShelfBook | null) => {
    if (!b) return;
    const at = { chapter: n.chapter, block: b.format === 'pdf' ? 0 : n.start.verse, word: n.start.word };
    if (lib && router.canGoBack()) router.back();
    setTimeout(() => openBook(b, at), lib ? 50 : 0);
  };
  // (Editing or sharing a note closes the page: the note's sheet, or the chat, shows instead.)
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/shelf'));
  const actions = (n: BookNote, b: ShelfBook | null): MenuEntry[] => [
    { id: `nm-edit-${n.id}`, label: 'Edit note', icon: 'pencil', action: () => { leave(); openBookNoteEditor(n); } },
    { id: `nm-share-${n.id}`, label: 'Share to chat', icon: 'message', action: () => { leave(); if (b) shelfHooks.shareToChat?.({ lib: b.id, title: b.title, format: b.format, chapter: n.chapter, start: n.start, end: n.end, quote: n.quote, where: placeOf(n, b), note: n.body, noteId: n.id }); } },
    { id: `nm-delete-${n.id}`, label: 'Delete', icon: 'close', action: async () => {
      if (!(await confirmSheet({ title: n.body ? 'Delete this note?' : 'Delete this highlight?', message: n.quote }))) return;
      try { await deleteBookNote(ctx, n); toast(n.body ? 'Note deleted' : 'Highlight deleted'); } catch (e: any) { toast(e.message); }
    } },
  ];
  const where = only ? only.title : t('Shelf');
  const busy = tab === 'mine' ? loading : !friends;
  const sub = busy ? where : notesCount(list.length, where, !!only);

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <Stack.Screen options={{ headerShown: false, animation: 'none' }} />
      <TitleBar onBack={() => (router.canGoBack() ? router.back() : router.replace('/shelf'))} backLabel="Back to the book" title={t('Notes')} sub={sub} />
      <ScrollView contentContainerStyle={[styles.list, { paddingBottom: 20 + insets.bottom, paddingLeft: Math.max(16, insets.left), paddingRight: Math.max(16, insets.right) }]}>
        <Segmented value={tab} onChange={setTab} options={[['mine', t('Mine')], ['friends', t("Friends'")]]} />
        {error && tab === 'friends' ? <Text style={[font(16), { color: c.danger }]}>{error}</Text> : <View />}
        {tab === 'friends' && !friends ? <Text style={[font(14), { color: c.muted, marginTop: 4 }]}>{t('Loading…')}</Text> : null}
        {!list.length && !busy ? (
          <Text style={[font(14), { color: c.muted, marginTop: 4 }]}>
            {tab === 'friends' ? t("Nothing here yet. Friends' notes appear once they turn on “Can see my notes” for you.")
              : t(only ? 'No highlights or notes in this book yet. Hold a word to select text, then pick a colour or Note.'
                : 'No highlights or notes in your books yet. Hold a word to select text, then pick a colour or Note.')}
          </Text>
        ) : null}
        {busy ? null : list.map((n) => {
          const b = bookById(n.lib);
          return tab === 'mine'
            ? <BookNoteCard key={n.id} n={n} title={placeOf(n, b)} over={only ? null : b?.title} under={places[n.id]?.sub} onPress={() => go(n, b)} menu={actions(n, b)} />
            : <BookNoteCard key={n.id} n={n} friend title={placeOf(n, b)} over={only ? null : b?.title || n.libBook?.title} under={b ? places[n.id]?.sub : t('Not on your shelf')} onPress={b ? () => go(n, b) : null} />;
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 12, paddingTop: 14 },
});
