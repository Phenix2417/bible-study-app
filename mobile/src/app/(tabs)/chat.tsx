// Chat (public/app.js renderFriends): private chats with friends and group chats, newest first, with search and
// All / Private / Groups; friend requests on top and the ones you sent at the bottom. + starts a chat; ⋯ has more
// (and Account). Drawn as the old web app's .chat-page, size for size.
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Platform, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View, type ViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { Avatar, Row, addFriendSheet, chatAvatar, groupMembersSheet } from '../../features/chat/components';
import { chatTime, displayName, lastLine } from '../../features/chat/format';
import { openChat } from '../../features/chat/nav';
import { SheetTitle, openMoreMenu, openSheet } from '../../features/chat/overlay';
import { refreshChats, refreshFriends, toast, useChatStore } from '../../features/chat/store';
import { chatKeyOf, type ChatSummary } from '../../features/chat/types';
import { FONT, FilledBtn, LH, RoundBtn, T, TextBtn, TonalBtn, Icon, PLACEHOLDER } from '../../features/chat/ui';
import type { User } from '../../state/AppState';

type Filter = 'all' | 'friend' | 'group';
let lastFilter: Filter = 'all'; // (as the web app's state.chatFilter: kept while the app is open)

export default function ChatTab() {
  useLang();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { api } = useApp();
  const { chats, chatsError, friends } = useChatStore();
  const navigation = useNavigation();
  const [q, setQ] = useState('');
  const [filter, setFilterState] = useState<Filter>(lastFilter);
  const setFilter = (f: Filter) => setFilterState((lastFilter = f));
  const [refreshing, setRefreshing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const moreBtn = useRef<ViewInstance>(null);

  const load = useCallback(() => Promise.all([refreshChats(api), refreshFriends(api)]), [api]);
  // Fresh when the tab is opened, and every few seconds while it's in view.
  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(() => refreshChats(api), 10000);
      return () => clearInterval(timer);
    }, [load, api]),
  );
  // (The page has its own title row, as the web app's; no bar above it.)
  useLayoutEffect(() => {
    navigation.setOptions({ headerShown: false });
  }, [navigation]);

  const newGroup = () => groupMembersSheet({ api, friends, onDone: (g) => { load(); openChat({ kind: 'group', id: g.id, name: g.name }); } });
  const addFriend = () => addFriendSheet({ api, onDone: () => load() });
  const newChatMenu = () =>
    openSheet(
      (close) => (
        <>
          <SheetTitle>{t('New chat')}</SheetTitle>
          <View style={styles.choices}>
            <FilledBtn label={t('Add a friend')} icon="personAdd" onPress={() => { close(); addFriend(); }} />
            <TonalBtn label={t('New group chat')} icon="friends" onPress={() => { close(); newGroup(); }} />
          </View>
        </>
      ),
      { label: 'New chat' },
    );
  const moreMenu = () =>
    moreBtn.current?.measureInWindow((x, y, width, height) => {
      setMenuOpen(true);
      openMoreMenu(
        { x, y, width, height },
        [
          { id: 'side-new-group', label: 'New group chat', icon: 'friends', run: newGroup },
          { id: 'side-add-friend', label: 'Add a friend', icon: 'personAdd', run: addFriend },
          { id: 'side-account', label: 'Account', icon: 'account', run: () => router.navigate('/account') },
        ],
        { onClose: () => setMenuOpen(false) },
      );
    });

  const act = async (method: string, path: string, okMsg?: string) => {
    try {
      await api(method, path);
      if (okMsg) toast(okMsg);
    } catch (e: any) {
      toast(e?.status === 0 ? "You're offline. Try again when connected." : e?.message || 'Something went wrong.');
    }
    await load();
  };

  const query = q.trim().toLowerCase();
  const rows = (chats?.chats || []).filter(
    (x) => (filter === 'all' || x.kind === filter) && (!query || x.name.toLowerCase().includes(query) || (x.kind === 'friend' && x.user.username.toLowerCase().includes(query))),
  );
  const chip = (id: Filter, label: string) => {
    const on = filter === id;
    return (
      <Pressable key={id} testID={`chip-${id}`} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setFilter(id)} style={[styles.chip, { backgroundColor: on ? c.primary : c.surface }]}>
        <T style={{ color: on ? c.onPrimary : c.text, textAlign: 'center' }}>{t(label)}</T>
      </Pressable>
    );
  };
  const request = (u: User) => (
    <Row
      key={`in-${u.id}`}
      testID="request-row"
      left={<Avatar name={displayName(u)} />}
      title={displayName(u)}
      sub={t(`@${u.username} · wants to be friends`)}
      right={
        // (.row-actions: 12 above it)
        <View style={{ flexDirection: 'row', gap: 4, marginTop: 12 }}>
          <TextBtn label={t('Decline')} onPress={() => act('DELETE', `/api/friends/${u.id}`)} />
          <FilledBtn small label={t('Accept')} onPress={() => act('POST', `/api/friends/${u.id}/accept`, `You and ${displayName(u)} are friends`)} />
        </View>
      }
    />
  );
  const chatRow = (x: ChatSummary) => (
    <Row
      key={chatKeyOf(x)}
      testID="chat-row"
      onPress={() => openChat(x)}
      left={chatAvatar(x)}
      title={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {/* (.person-name: the web app's name style gives it 14 below, so the line under it sits lower) */}
          <T style={[styles.name, { color: c.text, marginBottom: 14 }]} numberOfLines={1}>{x.name}</T>
          {x.kind === 'group' ? <T style={[styles.tag, { color: c.primary, backgroundColor: c.pill }]}>{`${t('Group')} · ${x.members}`}</T> : null}
        </View>
      }
      sub={lastLine(x) || (x.kind === 'group' ? t('No messages yet.') : `@${x.user.username}`)}
      right={
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <T style={{ color: c.muted, fontSize: 12 }}>{x.last ? chatTime(x.last.at) : ''}</T>
          {x.unread ? (
            <View style={[styles.unread, { backgroundColor: c.danger }]}>
              <T style={{ color: c.scheme === 'dark' ? '#690005' : '#ffffff', fontSize: 12, lineHeight: 20, textAlign: 'center' }}>{String(x.unread)}</T>
            </View>
          ) : null}
        </View>
      }
    />
  );

  return (
    <ScrollView
      testID="chat-page"
      style={{ backgroundColor: c.background }}
      contentContainerStyle={[styles.page, { paddingTop: 24 + insets.top }]}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={c.primary}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }>
      <View style={styles.titleRow}>
        <T style={[styles.h1, { color: c.text }]} accessibilityRole="header">{t('Chat')}</T>
        <Pressable testID="round-add" accessibilityRole="button" accessibilityLabel={t('New chat')} onPress={newChatMenu} style={[styles.roundAdd, { backgroundColor: c.surface }]}>
          <Icon name="plus" size={22} color={c.primary} />
        </Pressable>
        <RoundBtn ref={moreBtn} testID="list-more" icon="more" label="More options" on={menuOpen} onPress={moreMenu} style={{ marginRight: -8 }} />
      </View>
      <View style={[styles.search, { backgroundColor: c.surface }]}>
        <Icon name="search" size={20} color={c.muted} />
        <TextInput
          testID="chat-search"
          value={q}
          onChangeText={setQ}
          placeholder={t('Search friends or groups')}
          placeholderTextColor={PLACEHOLDER}
          autoCapitalize="none"
          autoCorrect={false}
          inputMode="search"
          style={[styles.searchInput, { color: c.text }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as any)]}
        />
      </View>
      <View style={styles.chips}>{[chip('all', 'All'), chip('friend', 'Private'), chip('group', 'Groups')]}</View>

      {chatsError ? <T style={{ color: c.danger, marginBottom: 16 }}>{t(chats ? "Couldn't refresh. Showing your saved chats." : "Couldn't load chats. Check your connection.")}</T> : null}
      {!chats ? <T style={{ color: c.muted, fontSize: 14, marginTop: 4 }}>{t('Loading…')}</T> : null}
      {chats?.incoming.map(request)}
      {rows.map(chatRow)}
      {chats && !chats.chats.length && !chats.incoming.length ? (
        <T style={[styles.empty, { color: c.muted }]}>{t('No chats yet. Tap + to add a friend or start a group chat.')}</T>
      ) : chats && !rows.length && query ? (
        <T style={{ color: c.muted, fontSize: 14, marginTop: 4 }}>{t('Nothing found.')}</T>
      ) : null}
      {chats?.outgoing.length ? (
        <>
          <T style={[styles.section, { color: c.muted }]}>{t('Sent requests')}</T>
          {chats.outgoing.map((u) => (
            <Row
              key={`out-${u.id}`}
              left={<Avatar name={displayName(u)} />}
              title={displayName(u)}
              sub={`@${u.username}`}
              right={<TextBtn label={t('Cancel')} onPress={() => act('DELETE', `/api/friends/${u.id}`)} />}
            />
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}

// (.screen: 680 wide at most, 16 at the sides; its 110 at the bottom less the bottom nav's own height, which here
// isn't over the page but under it.)
const styles = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingBottom: 28, maxWidth: 680, width: '100%', alignSelf: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  h1: { flex: 1, fontSize: 28, fontWeight: '500', marginTop: 18, marginBottom: 24 },
  roundAdd: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', boxShadow: '0 1px 4px rgba(0,0,0,0.12)' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 24, paddingHorizontal: 16, marginTop: 6, marginBottom: 12 },
  searchInput: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 16 * LH, paddingVertical: 12, fontFamily: FONT },
  chips: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  chip: { flex: 1, borderRadius: 20, paddingVertical: 9 },
  name: { fontSize: 17, fontWeight: '600', flexShrink: 1 },
  tag: { fontSize: 12, fontWeight: '600', paddingHorizontal: 8, paddingVertical: 1, borderRadius: 10, overflow: 'hidden' },
  unread: { minWidth: 20, borderRadius: 10, paddingHorizontal: 6 },
  section: { fontWeight: '500', marginTop: 18, marginBottom: 12 },
  empty: { textAlign: 'center', paddingVertical: 40, paddingHorizontal: 12 },
  choices: { gap: 10, marginBottom: 4 }, // (its 6 above is inside the title's 16)
});
