import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Segmented } from '../../components/ui';
import { BookNoteEditor } from '../../features/shelf/BookNoteEditor';
import { chapterLabel } from '../../features/shelf/BookReader';
import type { Ebook } from '../../features/shelf/epub';
import { shelfHooks } from '../../features/shelf/hooks';
import { openBook } from '../../features/shelf/ShelfScreen';
import { bookById, getShelf, loadBookNotes, loadLibrary, openedBook, openShelfBook, startShelf, useShelf, type BookNote, type ShelfBook } from '../../features/shelf/store';
import { IconButton } from '../../features/shelf/ui';
import { t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';

// Every shelf book's highlights and notes (or one book's: ?lib=), newest first — mine, or friends' in their copies of
// the same books. A tap opens the book there.
export default function ShelfNotes() {
  const { lib } = useLocalSearchParams<{ lib?: string }>();
  const c = useColors();
  useLang();
  const app = useApp();
  const ctx = { api: app.api, server: app.server };
  const shelf = useShelf();
  const [tab, setTab] = useState<'mine' | 'friends'>('mine');
  const [loading, setLoading] = useState(true);
  const [friends, setFriends] = useState<BookNote[] | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<BookNote | null>(null);
  const [opened, setOpened] = useState<Record<string, Ebook>>({});
  const only = lib ? bookById(lib) : null;

  useEffect(() => {
    (async () => {
      if (app.user?.id) await startShelf(app.user.id);
      const books = (lib ? [bookById(lib)] : null)?.filter(Boolean) as ShelfBook[] | undefined
        || await loadLibrary(ctx).catch(() => getShelf().books || []);
      await Promise.all(books.map((b) => loadBookNotes(ctx, b.id)));
      setLoading(false);
      // (Chapter names from the book itself, for one book's notes.)
      if (lib && only && only.format !== 'pdf') openShelfBook(app.server, only).then((e) => setOpened({ [only.id]: e })).catch(() => {});
    })();
  }, [lib]);
  useEffect(() => {
    if (tab !== 'friends' || friends) return;
    app.api<{ notes: BookNote[] }>('GET', `/api/friends/library-notes${lib ? `?lib=${encodeURIComponent(lib)}` : ''}`)
      .then((r) => setFriends(r.notes)).catch(() => { setFriends([]); setError(t("Couldn't load friends' notes. Check your connection.")); });
  }, [tab]);

  const newest = (x: BookNote, y: BookNote) => (y.updatedAt || y.createdAt || 0) - (x.updatedAt || x.createdAt || 0);
  const mine = useMemo(() => Object.entries(shelf.notes).filter(([id]) => !lib || id === lib).flatMap(([, list]) => list).sort(newest), [shelf.notes, lib]);
  const list = tab === 'mine' ? mine : [...(friends || [])].sort(newest);
  const placeOf = (n: BookNote, b: ShelfBook | null) => {
    if (!b) return n.page ? t(`Page ${n.page}`) : chapterLabel(n.chapter);
    if (b.format === 'pdf') return t(`Page ${n.page || n.chapter + 1}`);
    return (opened[b.id] || openedBook(b.id))?.chapterTitle(n.chapter) || chapterLabel(n.chapter);
  };
  const go = (n: BookNote, b: ShelfBook | null) => {
    if (!b) return;
    const at = { chapter: n.chapter, block: b.format === 'pdf' ? 0 : n.start.verse };
    if (lib && router.canGoBack()) router.back();
    setTimeout(() => openBook(b, at), lib ? 50 : 0);
  };
  const sub = only ? only.title : t('Shelf');

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <Stack.Screen options={{ title: t('Notes') }} />
      <ScrollView contentContainerStyle={styles.page}>
        <Text style={{ color: c.muted }}>{sub}</Text>
        <Segmented value={tab} onChange={setTab} options={[{ value: 'mine', label: t('Mine') }, { value: 'friends', label: t("Friends'") }]} />
        {error && tab === 'friends' ? <Text style={{ color: c.danger }}>{error}</Text> : null}
        {(tab === 'mine' ? loading : !friends) ? <ActivityIndicator color={c.primary} style={{ marginTop: 20 }} /> : null}
        {!list.length && !(tab === 'mine' ? loading : !friends) ? (
          <Text style={{ color: c.muted, fontSize: 15, lineHeight: 22 }}>
            {tab === 'friends' ? t("Nothing here yet. Friends' notes appear once they turn on “Can see my notes” for you.")
              : t(only ? 'No highlights or notes in this book yet. Hold a word to select text, then pick a colour or Note.'
                : 'No highlights or notes in your books yet. Hold a word to select text, then pick a colour or Note.')}
          </Text>
        ) : null}
        {list.map((n) => {
          const b = tab === 'mine' ? bookById(n.lib) : n.lib ? bookById(n.lib) : null;
          return (
            <Pressable key={n.id} onPress={() => go(n, b)} style={({ pressed }) => [styles.card, { backgroundColor: c.card, borderLeftColor: c.highlight[n.color] || c.border, opacity: pressed ? 0.8 : 1 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                <View style={{ flex: 1, gap: 2 }}>
                  {!lib ? <Text style={{ color: c.muted, fontSize: 12 }} numberOfLines={1}>{b?.title || n.libBook?.title}</Text> : null}
                  <Text style={{ color: c.text, fontWeight: '600' }} numberOfLines={1}>{placeOf(n, b)}</Text>
                  {tab === 'friends' ? <Text style={{ color: c.muted, fontSize: 12 }}>{n.author?.displayName || t('Someone')}{b ? '' : ` · ${t('Not on your shelf')}`}</Text> : null}
                </View>
                {tab === 'mine' ? <IconButton icon="create-outline" label={t('Edit note')} size={20} onPress={() => setEditing(n)} /> : null}
                {tab === 'mine' && shelfHooks.shareToChat && b ? (
                  <IconButton icon="chatbubble-outline" label={t('Share to chat')} size={20}
                    onPress={() => shelfHooks.shareToChat?.({ lib: b.id, title: b.title, format: b.format, chapter: n.chapter, start: n.start, end: n.end, quote: n.quote, where: placeOf(n, b), note: n.body, noteId: n.id })} />
                ) : null}
              </View>
              <Text style={{ color: c.text, fontStyle: 'italic' }} numberOfLines={4}>“{n.quote}”</Text>
              {n.body ? <Text style={{ color: c.text }}>{n.body}</Text> : null}
            </Pressable>
          );
        })}
      </ScrollView>
      <BookNoteEditor note={editing} onClose={() => setEditing(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, paddingBottom: 48, gap: 12, maxWidth: 720, width: '100%', alignSelf: 'center' },
  card: { borderLeftWidth: 4, borderRadius: 12, padding: 12, gap: 6 },
});
