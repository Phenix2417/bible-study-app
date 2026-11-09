// The Bible's highlights and notes (as the web app's Notes page): mine, or friends' shared with me, newest first. A
// tap opens one in the reader with its translations, at its verses; its ⋯ edits, shares or deletes it. A friend's note
// made in a Bible this person doesn't have offers to read the place in their own translation instead.
import { router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';

import { NoteCard, noteActions, openFriendNote, openNoteInReader } from '../../components/notes';
import { Segmented } from '../../components/ui';
import { newestFirst, ref } from '../../lib/format';
import { getLang, t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';

export default function Notes() {
  const c = useColors();
  const app = useApp();
  const lang = useLang();
  const nav = useNavigation();
  // (Which list is in the address, so opening the app again comes back to it, as the web app's notesTab.)
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTabState] = useState<'mine' | 'friends'>(params.tab === 'friends' ? 'friends' : 'mine');
  const setTab = (next: 'mine' | 'friends') => {
    setTabState(next);
    router.setParams({ tab: next });
  };
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');

  const refresh = useCallback(async () => {
    try {
      await app.refreshNotes();
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [app.refreshNotes]);
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  const list = useMemo(() => {
    const src = tab === 'mine' ? app.myNotes : app.friendNotes;
    const q = query.trim().toLowerCase();
    return [...src]
      .filter((n) => !q || `${ref(n)} ${n.quote} ${n.alt?.quote || ''} ${n.body} ${n.author?.displayName || ''} ${n.author?.username || ''}`.toLowerCase().includes(q))
      .sort(newestFirst);
  }, [tab, app.myNotes, app.friendNotes, query, lang]);

  // "My notes · 16" under the title.
  const whose = t(tab === 'mine' ? 'My notes' : "Friends' notes");
  const count = tab === 'mine' ? app.myNotes.length : app.friendNotes.length;
  const sub = count ? `${whose} · ${count}${getLang() === 'zh' ? ' 条' : ''}` : whose;
  useEffect(() => nav.setOptions({ title: t('Notes'), headerTitle: () => <Header sub={sub} /> }), [nav, sub, lang]);

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <View style={styles.top}>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'mine', label: 'Mine' },
            { value: 'friends', label: "Friends'" },
          ]}
        />
        {failed || app.offline ? <Text style={{ color: c.danger, fontSize: 14 }}>{t("Couldn't refresh. Showing saved notes.")}</Text> : null}
        {tab === 'mine' && app.pendingSync ? (
          <Text style={{ color: c.muted, fontSize: 13 }}>
            {getLang() === 'zh' ? `${app.pendingSync} 处更改保存在这台设备上，联网后会同步。` : `${app.pendingSync} change${app.pendingSync === 1 ? '' : 's'} saved on this device, to sync when you're back online.`}
          </Text>
        ) : null}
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
              await refresh();
              setRefreshing(false);
            }}
          />
        }
        ListHeaderComponent={list.length || query ? <SearchBox value={query} onChange={setQuery} /> : undefined}
        ListEmptyComponent={
          <Text style={[styles.empty, { color: c.muted }]}>
            {query
              ? t('No notes match.')
              : tab === 'mine'
                ? t('No notes yet. In the Bible tab, hold a word to start a highlight.')
                : t("Nothing here yet. Friends' notes appear once they turn on “Can see my notes” for you.")}
          </Text>
        }
        renderItem={({ item: n }) =>
          tab === 'mine' ? (
            <NoteCard note={n} compact onPress={() => openNoteInReader(app, n)} menu={noteActions(app, n)} />
          ) : (
            <NoteCard note={n} compact friend onPress={() => openFriendNote(app, n)} />
          )
        }
      />
    </View>
  );
}

function Header({ sub }: { sub: string }) {
  const c = useColors();
  return (
    <View>
      <Text style={{ color: c.text, fontSize: 17, fontWeight: '600' }}>{t('Notes')}</Text>
      <Text style={{ color: c.muted, fontSize: 12 }}>{sub}</Text>
    </View>
  );
}

function SearchBox({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  const c = useColors();
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder={t('Search notes')}
      placeholderTextColor={c.muted}
      clearButtonMode="while-editing"
      style={[styles.search, { color: c.text, backgroundColor: c.card, borderColor: c.border }]}
    />
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 16, paddingTop: 12, gap: 8, maxWidth: 720, width: '100%', alignSelf: 'center' },
  list: { padding: 16, gap: 12, flexGrow: 1, maxWidth: 720, width: '100%', alignSelf: 'center' },
  empty: { textAlign: 'center', marginTop: 40, fontSize: 15, lineHeight: 21, paddingHorizontal: 20 },
  search: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16 },
});
