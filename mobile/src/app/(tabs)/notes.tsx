import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';

import { Card, Segmented } from '../../components/ui';
import { noteRef, type Note } from '../../lib/bible';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { NoteBodyText } from '../../features/commentary/QuoteText';

export default function Notes() {
  const c = useColors();
  const app = useApp();
  const [tab, setTab] = useState<'mine' | 'friends'>('mine');
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');

  useFocusEffect(
    useCallback(() => {
      app.refreshNotes().catch(() => {});
    }, [app.refreshNotes]),
  );

  const list = useMemo(() => {
    const src = tab === 'mine' ? app.myNotes : app.friendNotes;
    const q = query.trim().toLowerCase();
    return [...src]
      .filter((n) => !q || `${n.quote} ${n.body} ${n.author?.displayName || ''}`.toLowerCase().includes(q))
      .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
  }, [tab, app.myNotes, app.friendNotes, query]);

  const open = (n: Note) => {
    const known = /^u/.test(n.version) ? app.versions.some((v) => v.id === n.version) : true;
    app.setPosition({ book: n.book, chapter: n.chapter, ...(known ? { version: n.version } : {}), verse: n.start.verse });
    router.navigate('/');
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <View style={styles.top}>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'mine', label: `Mine (${app.myNotes.length})` },
            { value: 'friends', label: `Friends' (${app.friendNotes.length})` },
          ]}
        />
      </View>
      <FlatList
        data={list}
        keyExtractor={(n) => n.id}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={c.primary}
            onRefresh={async () => {
              setRefreshing(true);
              await app.refreshNotes().catch(() => {});
              setRefreshing(false);
            }}
          />
        }
        ListHeaderComponent={list.length || query ? <SearchBox value={query} onChange={setQuery} /> : undefined}
        ListEmptyComponent={
          <Text style={[styles.empty, { color: c.muted }]}>
            {query
              ? 'No notes match.'
              : tab === 'mine'
                ? 'No notes yet. In the reader, tap a word to select it, then pick a colour or tap Note.'
                : 'No shared notes yet. Friends who share their notes with you appear here.'}
          </Text>
        }
        renderItem={({ item: n }) => {
          const chinese = app.isChinese(n.version);
          const v = n.versionLabel || app.versionInfo(n.version).short;
          return (
            <Pressable onPress={() => open(n)}>
              <Card accent={c.highlight[n.color]}>
                <Text style={[styles.ref, { color: c.muted }]}>
                  {noteRef(n, chinese)} · {v}
                  {n.author ? ` · ${n.author.displayName}` : ''}
                </Text>
                <Text style={{ color: c.text, fontStyle: 'italic' }} numberOfLines={3}>
                  “{n.quote}”
                </Text>
                {n.body ? (
                  // (Commentary quotes in it are links to where they were quoted: src/features/commentary/QuoteText.)
                  <NoteBodyText body={n.body} style={{ color: c.text, fontSize: 15 }} numberOfLines={6} />
                ) : null}
              </Card>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

function SearchBox({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  const c = useColors();
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder="Search notes"
      placeholderTextColor={c.muted}
      clearButtonMode="while-editing"
      style={[styles.search, { color: c.text, backgroundColor: c.card, borderColor: c.border }]}
    />
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 16, paddingTop: 12 },
  list: { padding: 16, gap: 12, flexGrow: 1 },
  ref: { fontSize: 13, fontWeight: '600' },
  empty: { textAlign: 'center', marginTop: 40, fontSize: 15, lineHeight: 21, paddingHorizontal: 20 },
  search: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16 },
});
