// Chat: private chats with friends and group chats, newest first, with search and All / Private / Groups; friend
// requests on top and the ones you sent at the bottom (public/app.js renderFriends). + starts a chat; ⋯ has more.
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useLayoutEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '../../components/ui';
import { t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { Avatar, Row, addFriendSheet, chatAvatar, groupMembersSheet, menuSheet } from '../../features/chat/components';
import { chatTime, displayName, lastLine } from '../../features/chat/format';
import { openChat } from '../../features/chat/nav';
import { refreshChats, refreshFriends, toast, useChatStore } from '../../features/chat/store';
import { chatKeyOf, type ChatSummary } from '../../features/chat/types';
import type { User } from '../../state/AppState';

type Filter = 'all' | 'friend' | 'group';

export default function ChatTab() {
  useLang();
  const c = useColors();
  const { api } = useApp();
  const { chats, chatsError, friends } = useChatStore();
  const navigation = useNavigation();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(() => Promise.all([refreshChats(api), refreshFriends(api)]), [api]);
  // Fresh when the tab is opened, and every few seconds while it's in view.
  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(() => refreshChats(api), 10000);
      return () => clearInterval(timer);
    }, [load, api]),
  );

  const newGroup = () => groupMembersSheet({ api, friends, onDone: (g) => { load(); openChat({ kind: 'group', id: g.id, name: g.name }); } });
  const addFriend = () => addFriendSheet({ api, onDone: () => load() });
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={{ flexDirection: 'row', gap: 6, paddingRight: 10 }}>
          <Pressable
            accessibilityLabel={t('New chat')}
            hitSlop={8}
            style={[styles.round, { backgroundColor: c.primary }]}
            onPress={() =>
              menuSheet(t('New chat'), [
                { label: 'Add a friend', icon: 'person-add-outline', run: addFriend },
                { label: 'New group chat', icon: 'people-outline', run: newGroup },
              ])
            }>
            <Ionicons name="add" size={22} color={c.onPrimary} />
          </Pressable>
          <Pressable
            accessibilityLabel={t('More options')}
            hitSlop={8}
            style={styles.round}
            onPress={() =>
              menuSheet(null, [
                { label: 'New group chat', icon: 'people-outline', run: newGroup },
                { label: 'Add a friend', icon: 'person-add-outline', run: addFriend },
                { label: 'Account', icon: 'person-circle-outline', run: () => router.navigate('/account') },
              ])
            }>
            <Ionicons name="ellipsis-horizontal" size={22} color={c.text} />
          </Pressable>
        </View>
      ),
    });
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
      <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setFilter(id)} style={[styles.chip, { borderColor: on ? c.primary : c.border, backgroundColor: on ? c.primary : 'transparent' }]}>
        <Text style={{ color: on ? c.onPrimary : c.text, fontWeight: '600' }}>{t(label)}</Text>
      </Pressable>
    );
  };
  const request = (u: User) => (
    <Row
      key={`in-${u.id}`}
      left={<Avatar name={displayName(u)} />}
      title={displayName(u)}
      sub={t(`@${u.username} · wants to be friends`)}
      right={
        <View style={{ flexDirection: 'row', gap: 4 }}>
          <Button label={t('Decline')} variant="plain" onPress={() => act('DELETE', `/api/friends/${u.id}`)} />
          <Button
            label={t('Accept')}
            onPress={() => act('POST', `/api/friends/${u.id}/accept`, `You and ${displayName(u)} are friends`)}
          />
        </View>
      }
    />
  );
  const chatRow = (x: ChatSummary) => (
    <Row
      key={chatKeyOf(x)}
      onPress={() => openChat(x)}
      left={chatAvatar(x)}
      title={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={{ color: c.text, fontSize: 16, fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>{x.name}</Text>
          {x.kind === 'group' ? <Text style={[styles.tag, { color: c.muted, backgroundColor: c.surface }]}>{t('Group')} · {x.members}</Text> : null}
        </View>
      }
      sub={lastLine(x) || (x.kind === 'group' ? t('No messages yet.') : `@${x.user.username}`)}
      right={
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <Text style={{ color: c.muted, fontSize: 12 }}>{x.last ? chatTime(x.last.at) : ''}</Text>
          {x.unread ? (
            <View style={[styles.unread, { backgroundColor: c.danger }]}>
              <Text style={{ color: c.scheme === 'dark' ? '#000' : '#fff', fontSize: 12, fontWeight: '700' }}>{x.unread > 99 ? '99+' : x.unread}</Text>
            </View>
          ) : null}
        </View>
      }
    />
  );

  return (
    <ScrollView
      style={{ backgroundColor: c.background }}
      contentContainerStyle={styles.page}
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
      <View style={[styles.search, { backgroundColor: c.surface }]}>
        <Ionicons name="search" size={18} color={c.muted} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder={t('Search friends or groups')}
          placeholderTextColor={c.muted}
          autoCapitalize="none"
          autoCorrect={false}
          style={{ flex: 1, color: c.text, fontSize: 16, paddingVertical: 8 }}
        />
      </View>
      <View style={styles.chips}>{[chip('all', 'All'), chip('friend', 'Private'), chip('group', 'Groups')]}</View>

      {chatsError ? <Text style={{ color: c.danger }}>{t(chats ? "Couldn't refresh. Showing your saved chats." : "Couldn't load chats. Check your connection.")}</Text> : null}
      {!chats && !chatsError ? <Text style={{ color: c.muted }}>{t('Loading…')}</Text> : null}
      {chats?.incoming.map(request)}
      {rows.map(chatRow)}
      {chats && !chats.chats.length && !chats.incoming.length ? (
        <Text style={[styles.empty, { color: c.muted }]}>{t('No chats yet. Tap + to add a friend or start a group chat.')}</Text>
      ) : chats && !rows.length && query ? (
        <Text style={{ color: c.muted }}>{t('Nothing found.')}</Text>
      ) : null}
      {chats?.outgoing.length ? (
        <>
          <Text style={[styles.section, { color: c.muted }]}>{t('Sent requests')}</Text>
          {chats.outgoing.map((u) => (
            <Row
              key={`out-${u.id}`}
              left={<Avatar name={displayName(u)} />}
              title={displayName(u)}
              sub={`@${u.username}`}
              right={<Button label={t('Cancel')} variant="plain" onPress={() => act('DELETE', `/api/friends/${u.id}`)} />}
            />
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 12, gap: 4, paddingBottom: 40, maxWidth: 760, width: '100%', alignSelf: 'center' },
  round: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 20, paddingHorizontal: 12, marginBottom: 6 },
  chips: { flexDirection: 'row', gap: 8, marginBottom: 6 },
  chip: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 6 },
  tag: { fontSize: 11, fontWeight: '600', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, overflow: 'hidden' },
  unread: { minWidth: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  section: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase', marginTop: 16, marginBottom: 4 },
  empty: { textAlign: 'center', marginTop: 40, fontSize: 15 },
});
