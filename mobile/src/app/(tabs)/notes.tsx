// The Bible's highlights and notes, as the web app's Notes page (public/app.js bibleNotesPage): a full page over the
// reader with its title bar (Notes, and "My notes · 16" under it), Mine / Friends', and the notes as cards, newest
// first. A tap opens one in the reader with its translations, at its verses; its ⋯ edits, shares or deletes it. A
// friend's note made in a Bible this person doesn't have offers to read the place in their own translation instead.
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NoteCard, noteActions, openFriendNote, openNoteInReader } from '../../components/notes';
import { Segmented, TitleBar } from '../../components/ui';
import { newestFirst } from '../../lib/format';
import { getLang, t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';

export default function Notes() {
  const c = useColors();
  const app = useApp();
  const lang = useLang();
  const insets = useSafeAreaInsets();
  // (Which list is in the address, so opening the app again comes back to it, as the web app's notesTab.)
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTabState] = useState<'mine' | 'friends'>(params.tab === 'friends' ? 'friends' : 'mine');
  const setTab = (next: 'mine' | 'friends') => {
    setTabState(next);
    router.setParams({ tab: next });
  };
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);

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

  const list = useMemo(() => [...(tab === 'mine' ? app.myNotes : app.friendNotes)].sort(newestFirst), [tab, app.myNotes, app.friendNotes, lang]);
  // "My notes · 16" under the title.
  const whose = t(tab === 'mine' ? 'My notes' : "Friends' notes");
  const sub = list.length ? `${whose} · ${list.length}${getLang() === 'zh' ? ' 条' : ''}` : whose;
  const back = () => (router.canGoBack() ? router.back() : router.navigate('/'));

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <TitleBar title={t('Notes')} sub={sub} onBack={back} backLabel="Back to the book" />
      <FlatList
        data={list}
        keyExtractor={(n) => n.id}
        // .b-notes-list { grid; gap 12px; padding: 14px 16px 20px } (the segmented, the banner and the cards, 12px apart)
        contentContainerStyle={[styles.list, { paddingBottom: 20 + insets.bottom }]}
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
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            <Segmented
              value={tab}
              onChange={setTab}
              options={[
                { value: 'mine', label: 'Mine' },
                { value: 'friends', label: "Friends'" },
              ]}
            />
            <View>
              {failed || app.offline ? <Text style={{ color: c.danger, fontSize: 16, lineHeight: 23.2, marginBottom: 16 }}>{t("Couldn't refresh. Showing saved notes.")}</Text> : null}
              {tab === 'mine' && app.pendingSync ? (
                <Text style={{ color: c.muted, fontSize: 14 }}>
                  {getLang() === 'zh' ? `${app.pendingSync} 处更改保存在这台设备上，联网后会同步。` : `${app.pendingSync} change${app.pendingSync === 1 ? '' : 's'} saved on this device, to sync when you're back online.`}
                </Text>
              ) : null}
            </View>
          </View>
        }
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        ListHeaderComponentStyle={{ marginBottom: 12 }}
        ListEmptyComponent={
          <Text style={[styles.empty, { color: c.muted }]}>
            {tab === 'mine' ? t('No notes yet. In the Bible tab, hold a word to start a highlight.') : t("Nothing here yet. Friends' notes appear once they turn on “Can see my notes” for you.")}
          </Text>
        }
        renderItem={({ item: n }) =>
          tab === 'mine' ? (
            <NoteCard note={n} onPress={() => openNoteInReader(app, n)} menu={noteActions(app, n)} />
          ) : (
            <NoteCard note={n} friend onPress={() => (n.versionLabel || n.alt?.label ? openFriendNote(app, n) : openNoteInReader(app, n))} />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingTop: 14, paddingHorizontal: 16, maxWidth: 680, width: '100%', alignSelf: 'center' },
  // .empty-inline { muted; 14px; margin: 4px 0 0 }
  empty: { fontSize: 14, lineHeight: 20.3, marginTop: 4 },
});
