// Chat (public/app.js renderFriends): private chats with friends and group chats, newest first, with search and
// All / Private / Groups; friend requests on top and the ones you sent at the bottom. + starts a chat; ⋯ has more
// (and Account). Drawn as the old web app's .chat-page, size for size.
// As in WeChat: pinned chats on top (shaded), a long press on a chat for Pin / Mark as unread / Mute / Delete chat,
// muted chats with a crossed-out bell (and a dot for unread), "[@ you]" when you're mentioned in a group, and the
// search box finds messages too.
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Platform, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View, type ViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { Avatar, Row, addFriendSheet, chatAvatar, groupMembersSheet, menuSheet } from '../../features/chat/components';
import { chatTime, dayLine, displayName, lastLine, splitQuote } from '../../features/chat/format';
import { openChat } from '../../features/chat/nav';
import { askBrowserPermission, browserPermission, notificationsOn, setNotificationsOn } from '../../features/chat/notify';
import { SheetTitle, confirmSheet, openMoreMenu, openSheet } from '../../features/chat/overlay';
import { clearChat, refreshChats, refreshFriends, setChatPref, toast, useChatStore } from '../../features/chat/store';
import { chatKeyOf, type ChatSummary, type SearchHit } from '../../features/chat/types';
import { getLang } from '../../lib/i18n';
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
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [notifyAsk, setNotifyAsk] = useState(() => browserPermission() === 'default' && notificationsOn());
  // Messages that match what's typed in the search box (after a moment's pause).
  useEffect(() => {
    const words = q.trim();
    if (!words) return setHits(null);
    let gone = false;
    const timer = setTimeout(() => {
      api<{ results: SearchHit[] }>('GET', `/api/chat-search?q=${encodeURIComponent(words)}`)
        .then((r) => !gone && setHits(r.results))
        .catch(() => !gone && setHits([]));
    }, 300);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [q, api]);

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
          {
            id: 'side-notify',
            label: 'New message notifications',
            icon: 'bell',
            toggle: {
              get: () => notificationsOn() && browserPermission() !== 'denied',
              set: async (on) => {
                setNotificationsOn(on);
                if (on && browserPermission() === 'default') await askBrowserPermission();
                if (on && browserPermission() === 'denied') toast('Notifications are blocked for this site. Allow them in the browser’s site settings.');
                setNotifyAsk(false);
              },
            },
          },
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
      left={<Avatar name={displayName(u)} photo={u.avatar} />}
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
  // A chat's menu (long press): pin, mark (un)read, mute, delete it from the list.
  const chatMenu = (x: ChatSummary) =>
    menuSheet(x.name, [
      { label: x.pinned ? 'Unpin' : 'Pin to top', icon: 'pin', run: () => setChatPref(api, x, { pinned: !x.pinned }) },
      x.unread || x.markedUnread
        ? { label: 'Mark as read', icon: 'check', run: () => setChatPref(api, x, { unread: false }) }
        : { label: 'Mark as unread', icon: 'mailDot', run: () => setChatPref(api, x, { unread: true }) },
      { label: x.muted ? 'Unmute' : 'Mute notifications', icon: x.muted ? 'bell' : 'bellOff', run: () => setChatPref(api, x, { muted: !x.muted }) },
      {
        label: 'Delete chat',
        icon: 'trash',
        danger: true,
        run: async () => {
          const ok = await confirmSheet({ title: t('Delete this chat?'), message: t('Its messages are cleared for you only. It comes back when a new message arrives.') });
          if (ok && (await clearChat(api, x))) toast('Chat deleted');
        },
      },
    ]);
  const zh = getLang() === 'zh';
  const chatRow = (x: ChatSummary) => (
    <Row
      key={chatKeyOf(x)}
      testID="chat-row"
      onPress={() => openChat(x)}
      onLongPress={() => chatMenu(x)}
      shaded={x.pinned}
      left={chatAvatar(x)}
      title={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {/* (.person-name: the web app's name style gives it 14 below, so the line under it sits lower) */}
          <T style={[styles.name, { color: c.text, marginBottom: 14 }]} numberOfLines={1}>{x.name}</T>
          {x.kind === 'group' ? <T style={[styles.tag, { color: c.primary, backgroundColor: c.pill }]}>{`${t('Group')} · ${x.members}`}</T> : null}
        </View>
      }
      sub={
        <T style={[styles.last, { color: c.muted }]} numberOfLines={1}>
          {x.mentioned ? <T style={{ color: c.danger }}>{zh ? '[有人@我] ' : '[@ you] '}</T> : null}
          {x.muted && x.unread > 1 ? `[${zh ? `${x.unread}条` : x.unread}] ` : ''}
          {lastLine(x) || (x.kind === 'group' ? t('No messages yet.') : `@${x.user.username}`)}
        </T>
      }
      right={
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <T style={{ color: c.muted, fontSize: 12 }}>{x.last ? chatTime(x.last.at) : ''}</T>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 20 }}>
            {x.muted ? <Icon name="bellOff" size={14} color={c.muted} /> : null}
            {x.muted && (x.unread || x.markedUnread) ? (
              <View testID="unread-dot" style={[styles.dot, { backgroundColor: c.danger }]} />
            ) : x.unread ? (
              <View style={[styles.unread, { backgroundColor: c.danger }]}>
                <T style={{ color: c.scheme === 'dark' ? '#690005' : '#ffffff', fontSize: 12, lineHeight: 20, textAlign: 'center' }}>{x.unread > 99 ? '99+' : String(x.unread)}</T>
              </View>
            ) : x.markedUnread ? (
              <View testID="unread-dot" style={[styles.dot, { backgroundColor: c.danger }]} />
            ) : null}
          </View>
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

      {notifyAsk ? (
        <View testID="notify-ask" style={[styles.notifyAsk, { backgroundColor: c.surface }]}>
          <Icon name="bell" size={22} color={c.primary} />
          <T style={{ flex: 1, color: c.text, fontSize: 14 }}>{t('Get a notification when a message arrives while this tab is in the background.')}</T>
          <TextBtn label={t('Not now')} onPress={() => { setNotificationsOn(false); setNotifyAsk(false); }} />
          <FilledBtn small label={t('Turn on')} onPress={async () => { await askBrowserPermission(); setNotifyAsk(false); }} />
        </View>
      ) : null}
      {chatsError ? <T style={{ color: c.danger, marginBottom: 16 }}>{t(chats ? "Couldn't refresh. Showing your saved chats." : "Couldn't load chats. Check your connection.")}</T> : null}
      {!chats ? <T style={{ color: c.muted, fontSize: 14, marginTop: 4 }}>{t('Loading…')}</T> : null}
      {chats?.incoming.map(request)}
      {rows.map(chatRow)}
      {chats && !chats.chats.length && !chats.incoming.length ? (
        <T style={[styles.empty, { color: c.muted }]}>{t('No chats yet. Tap + to add a friend or start a group chat.')}</T>
      ) : chats && !rows.length && query && !hits?.length ? (
        <T style={{ color: c.muted, fontSize: 14, marginTop: 4 }}>{t('Nothing found.')}</T>
      ) : null}
      {query && hits?.length ? (
        <>
          <T style={[styles.section, { color: c.muted }]}>{t('Messages')}</T>
          {hits.map((h) => (
            <Row
              key={`hit-${h.chat.kind}-${h.message.id}`}
              testID="search-hit"
              onPress={() => openChat(h.chat, undefined, h.message.id)}
              left={h.chat.kind === 'group' ? <Avatar name={h.chat.name} group /> : <Avatar name={h.chat.name} />}
              title={
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <T style={[styles.name, { color: c.text, flex: 1 }]} numberOfLines={1}>{h.chat.name}</T>
                  <T style={{ color: c.muted, fontSize: 12 }}>{dayLine(h.message.createdAt)}</T>
                </View>
              }
              sub={<Highlighted text={hitLine(h)} words={q.trim()} />}
            />
          ))}
        </>
      ) : null}
      {chats?.outgoing.length ? (
        <>
          <T style={[styles.section, { color: c.muted }]}>{t('Sent requests')}</T>
          {chats.outgoing.map((u) => (
            <Row
              key={`out-${u.id}`}
              left={<Avatar name={displayName(u)} photo={u.avatar} />}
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

/** A found message's line: who wrote it, then its words (or what it holds). */
function hitLine(h: SearchHit) {
  const m = h.message;
  const zh = getLang() === 'zh';
  const who = m.mine ? (zh ? '我' : 'You') : displayName(m.from) || h.chat.name;
  const words = splitQuote(m.body).rest.trim() || m.file?.name || m.ref?.text || '';
  return `${who}: ${words.replace(/\s+/g, ' ')}`;
}
/** The line with the searched-for words picked out (around the first of them, so they're in view). */
function Highlighted({ text, words }: { text: string; words: string }) {
  const c = useColors();
  const at = text.toLowerCase().indexOf(words.toLowerCase());
  const start = at > 30 ? at - 20 : 0;
  const line = (start ? '…' : '') + text.slice(start);
  const i = at < 0 ? -1 : at - start + (start ? 1 : 0);
  return (
    <T style={[styles.last, { color: c.muted }]} numberOfLines={1}>
      {i < 0 ? line : (
        <>
          {line.slice(0, i)}
          <T style={{ color: c.primary, fontWeight: '600' }}>{line.slice(i, i + words.length)}</T>
          {line.slice(i + words.length)}
        </>
      )}
    </T>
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
  dot: { width: 10, height: 10, borderRadius: 5 },
  last: { fontSize: 14, marginTop: 3 },
  notifyAsk: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, borderRadius: 14, paddingVertical: 8, paddingHorizontal: 12, marginBottom: 12 },
  section: { fontWeight: '500', marginTop: 18, marginBottom: 12 },
  empty: { textAlign: 'center', paddingVertical: 40, paddingHorizontal: 12 },
  choices: { gap: 10, marginBottom: 4 }, // (its 6 above is inside the title's 16)
});
