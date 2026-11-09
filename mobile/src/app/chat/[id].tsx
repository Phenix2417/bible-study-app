// One conversation (public/app.js renderChatPage): its title bar (name, @username or members, ⋯), the messages with
// date lines and, in groups, who wrote each; a long press on a message for Copy, Quote, Forward, Edit, Save, Delete;
// the box to write in, with a verse, quote or edit waiting above it and the + panel (verse, note, photos and videos,
// recording, voice, file) under it. New messages are fetched every few seconds while it's open.
import Ionicons from '@expo/vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState as RNAppState,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
  type TextInputInstance,
  type TextInputKeyPressEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../../components/ui';
import { noteRef } from '../../lib/bible';
import { getLang, t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { Avatar, Row, chooseChat, groupMembersSheet, menuSheet, type MenuItem } from '../../features/chat/components';
import { ExpiryLine, FileView, LinkEmbeds, VerseCard, fileActions } from '../../features/chat/content';
import { avatarColor, convKey, dayLine, displayName, fileLabel, linkParts, noteVerse, splitQuote, verseRef } from '../../features/chat/format';
import { Muted, SheetTitle, confirmSheet, openSheet } from '../../features/chat/overlay';
import { MiniPlayer } from '../../features/chat/mini';
import { goToChatList, goToReader } from '../../features/chat/nav';
import { pickedFromAsset, recordVideo, recordVoice } from '../../features/chat/record';
import {
  onSent,
  refreshChats,
  refreshFriends,
  sendToChat,
  setAttach,
  setPrefill,
  setShareTarget,
  toast,
  useChatStore,
} from '../../features/chat/store';
import { chatKeyOf, isBookRef, messagesPath, parseChatKey, type ChatTarget, type Group, type Message, type VerseRef } from '../../features/chat/types';
import { uploadToChat, useUploads, type PickedFile } from '../../features/chat/upload';

const sigOf = (m: Message) => `${m.id}:${m.editedAt || ''}:${m.deleted ? 1 : 0}`;
const sigList = (l: Message[]) => l.map(sigOf).join(',');

export default function Conversation() {
  useLang();
  const c = useColors();
  const app = useApp();
  const { api, server, user } = app;
  const params = useLocalSearchParams<{ id: string; name?: string }>();
  const parsed = parseChatKey(String(params.id || ''));
  const store = useChatStore();
  const summary = store.chats?.chats.find((x) => parsed && x.kind === parsed.kind && x.id === parsed.id);
  const [group, setGroup] = useState<Group | null>(null);
  const name = group?.name || summary?.name || String(params.name || '');
  const chat: ChatTarget | null = parsed ? { ...parsed, name } : null;
  const key = chat ? chatKeyOf(chat) : '';
  const friendUser = summary?.kind === 'friend' ? summary.user : store.friends?.friends.find((u) => parsed?.kind === 'friend' && u.id === parsed.id);

  const [messages, setMessages] = useState<Message[] | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [plus, setPlus] = useState(false);
  const [editing, setEditing] = useState<Message | null>(null);
  const [quoting, setQuoting] = useState<{ id: number; text: string } | null>(null);
  const [flash, setFlash] = useState<number | null>(null);
  const [farFromEnd, setFarFromEnd] = useState(false);
  const attached = store.attach[key] || null;
  const uploads = useUploads(key);

  const scroll = useRef<ScrollViewInstance>(null);
  const lineY = useRef(new Map<number, number>());
  const lineH = useRef(new Map<number, number>());
  const view = useRef({ y: 0, h: 0 });
  const miniCheck = useRef<() => void>(() => {});
  const [miniH, setMiniH] = useState(0);
  const fromEndNow = useRef(0);
  // The mini player came while the latest messages were in view: room is made under them (see the list's padding)
  // and they stay in view.
  useEffect(() => {
    if (!miniH) return;
    // (Checked again a moment later, in case it came during a scroll that was still going.)
    const timers = [350, 1000].map((ms) =>
      setTimeout(() => {
        if (fromEndNow.current > 2 && fromEndNow.current < miniH + 60) scroll.current?.scrollToEnd({ animated: true });
      }, ms),
    );
    return () => timers.forEach(clearTimeout);
  }, [miniH]);
  const atBottom = useRef(true);
  const first = useRef(true);
  const shown = useRef<Message[]>([]);
  const input = useRef<TextInputInstance>(null);
  const draftKey = `draft.${user?.id}.${key}`;

  const show = useCallback((list: Message[]) => {
    shown.current = list;
    setMessages(list);
  }, []);

  // Messages: now, then every few seconds while this is on screen and the app is in front.
  const load = useCallback(async () => {
    if (!chat) return;
    try {
      const { messages: list } = await api<{ messages: Message[] }>('GET', messagesPath(chat));
      if (sigList(list) !== sigList(shown.current) || !shown.current.length) show(list);
      setError('');
    } catch (e: any) {
      if (!shown.current.length) setError(e?.status === 0 ? "You're offline. Try again when connected." : e?.message || 'Something went wrong.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key]);
  useFocusEffect(
    useCallback(() => {
      load().then(() => refreshChats(api)); // (reading them clears the unread count)
      const timer = setInterval(() => {
        if (RNAppState.currentState === 'active') load();
      }, 5000);
      return () => {
        clearInterval(timer);
        refreshChats(api);
      };
    }, [load, api]),
  );
  // A file sent from here (uploads carry on after leaving), or a message forwarded here, shows at once.
  useEffect(() => {
    if (!chat) return;
    return onSent(chat, (m) => {
      if (shown.current.some((x) => x.id === m.id)) return;
      atBottom.current = true;
      show([...shown.current, m]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // A group's members and name; friends (for "Can see my notes").
  useEffect(() => {
    if (!chat) return;
    if (chat.kind === 'group') api<{ group: Group }>('GET', `/api/groups/${chat.id}`).then((r) => setGroup(r.group)).catch(() => {});
    else if (!store.friends) refreshFriends(api);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // What's typed and not sent yet is kept (per chat); a draft handed over (prefill) comes first.
  useEffect(() => {
    const pre = store.prefill[key];
    if (pre) {
      setText(pre);
      setPrefill(key, null);
      return;
    }
    AsyncStorage.getItem(draftKey).then((d) => d && setText((x) => x || d)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const changeText = (v: string) => {
    setText(v);
    if (editing) return;
    if (v.trim()) AsyncStorage.setItem(draftKey, v).catch(() => {});
    else AsyncStorage.removeItem(draftKey).catch(() => {});
  };

  if (!chat) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: c.background, padding: 20 }}>
        <Text style={{ color: c.danger }}>{t('Not found')}</Text>
      </SafeAreaView>
    );
  }

  const whoWrote = (m: Message) => displayName(m.mine ? user : m.from || friendUser);
  const plainText = (m: Message) =>
    [
      m.ref ? `${verseRef(m.ref)} ${m.ref.text || ''}${!isBookRef(m.ref) && m.ref.alt?.text ? `\n${m.ref.alt.text}` : ''}` : '',
      splitQuote(m.body).rest,
      m.file ? fileLabel(m.file) : '',
    ]
      .filter((x) => x.trim())
      .join('\n');

  const stopEditing = () => {
    setEditing(null);
    setText('');
  };
  const startEdit = (m: Message) => {
    setQuoting(null);
    setEditing(m);
    setText(splitQuote(m.body).rest.trim());
    setTimeout(() => input.current?.focus(), 50);
  };
  const startQuote = (m: Message) => {
    if (editing) stopEditing();
    const words = plainText(m).replace(/\s+/g, ' ').trim();
    setQuoting({ id: m.id, text: `${whoWrote(m)}: ${words.length > 80 ? `${words.slice(0, 80)}…` : words}` });
    setTimeout(() => input.current?.focus(), 50);
  };

  // Go to a message in this chat (from a quote of it, or a forward of it): scrolled into view and flashed. By its id;
  // for an older quote (without one), by its words.
  const goToMessage = (id: number | null, words = '') => {
    let target = id != null && lineY.current.has(id) ? id : null;
    if (target == null && words) {
      const want = words.replace(/…$/, '').replace(/\s+/g, ' ').trim();
      target = shown.current.find((x) => !x.deleted && want && plainText(x).replace(/\s+/g, ' ').trim().startsWith(want))?.id ?? null;
    }
    if (target == null || !lineY.current.has(target)) return toast('The original message isn’t in this chat any more.');
    scroll.current?.scrollTo({ y: Math.max(0, lineY.current.get(target)! - 120), animated: true });
    setFlash(target);
    setTimeout(() => setFlash((f) => (f === target ? null : f)), 1300);
  };

  const send = async () => {
    const body0 = text.trim();
    if (editing) {
      if (!body0 && !editing.ref && !editing.file) return;
      setSending(true);
      try {
        const { head } = splitQuote(editing.body);
        const { message } = await api<{ message: Message }>('PUT', `/api/${chat.kind === 'group' ? 'group' : 'dm'}-messages/${editing.id}`, {
          body: (head && !head.endsWith('\n') ? `${head}\n` : head) + body0,
        });
        show(shown.current.map((x) => (x.id === editing.id ? { ...x, ...message } : x)));
        stopEditing();
      } catch (e: any) {
        toast(e?.message || 'Something went wrong.');
      }
      setSending(false);
      return;
    }
    if (!body0 && !attached) return;
    setSending(true);
    const body = body0 && quoting ? `> [#${quoting.id}] ${quoting.text.replace(/\n/g, ' ')}\n${body0}` : body0;
    const m = await sendToChat(api, chat, { ...(body ? { body } : {}), ...(attached ? { ref: attached } : {}) });
    if (m) {
      setText('');
      AsyncStorage.removeItem(draftKey).catch(() => {});
      setAttach(key, null);
      setQuoting(null);
      atBottom.current = true;
      show([...shown.current, m]);
    }
    setSending(false);
  };

  // Forward a message to a chat, with words of your own after it if you like. It says where it came from (the first
  // place it was sent, when it was already forwarded) and who wrote it.
  const forward = async (m: Message) => {
    const chats = (await refreshChats(api))?.chats || [];
    const { fwd, rest } = splitQuote(m.body);
    const source = fwd?.conv ? fwd : { conv: convKey(chat, user?.id || 0), id: m.id, from: whoWrote(m) };
    const body = `↪ [${source.conv}#${source.id}] ${String(source.from).replace(/\n/g, ' ').slice(0, 100)}\n${rest.trim()}`;
    chooseChat({
      title: t('Forward to'),
      chats,
      withNote: true,
      onPick: async (x, note) => {
        const sent = await sendToChat(api, x, { body, ...(m.ref ? { ref: m.ref } : {}), ...(m.file && !m.file.expired ? { file: { id: m.file.id } } : {}) });
        if (!sent) return;
        const extra = note ? await sendToChat(api, x, { body: note }) : null;
        toast(`Sent to ${x.name}`);
        if (x.kind === chat.kind && x.id === chat.id) show([...shown.current, sent, ...(extra ? [extra] : [])]);
      },
    });
  };
  const removeMessage = async (m: Message) => {
    if (!(await confirmSheet({ title: 'Delete this message?', message: 'Everyone in the chat will see “This message was deleted”.' }))) return;
    try {
      await api('DELETE', `/api/${chat.kind === 'group' ? 'group' : 'dm'}-messages/${m.id}`);
      show(shown.current.map((x) => (x.id === m.id ? { ...x, deleted: true, body: '', ref: null, file: undefined } : x)));
    } catch (e: any) {
      toast(e?.message || 'Something went wrong.');
    }
  };
  // The menu for a message (in the usual order: copy, quote, forward, edit; what can be done with a file; delete last).
  const messageMenu = (m: Message) => {
    const rest = splitQuote(m.body).rest.trim();
    const items: (MenuItem | null)[] = [
      m.file && !m.ref && !rest ? null : { label: 'Copy', icon: 'copy-outline', run: () => Clipboard.setStringAsync(plainText(m)).then(() => toast('Copied')) },
      { label: 'Quote', icon: 'chatbox-ellipses-outline', run: () => startQuote(m) },
      m.file?.expired && !m.ref && !rest ? null : { label: 'Forward', icon: 'arrow-redo-outline', run: () => forward(m) },
      m.mine && rest ? { label: 'Edit', icon: 'pencil-outline', run: () => startEdit(m) } : null,
      ...(m.file ? fileActions(api, server, m.file, { save: m.file.kind !== 'audio' }) : []),
      m.mine ? { label: 'Delete', icon: 'trash-outline', danger: true, run: () => removeMessage(m) } : null,
    ];
    menuSheet(null, items.filter(Boolean) as MenuItem[]);
  };

  /* ----- sending files, verses and notes ----- */
  const sendFile = (f: PickedFile) => uploadToChat(server, api, chat, f);
  const pickMedia = async () => {
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, quality: 1 });
      if (!r.canceled) r.assets.forEach((a, i) => sendFile(pickedFromAsset(a, `${a.type === 'video' ? 'video' : 'photo'}-${Date.now()}-${i}.${a.type === 'video' ? 'mp4' : 'jpg'}`)));
    } catch (e: any) {
      toast(e?.message || 'Something went wrong.');
    }
  };
  const pickFiles = async () => {
    try {
      const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
      if (r.canceled) return;
      for (const a of r.assets) sendFile({ uri: a.uri, file: (a as any).file || null, name: a.name, type: a.mimeType || '', size: a.size || (a as any).file?.size || 1 });
    } catch (e: any) {
      toast(e?.message || 'Something went wrong.');
    }
  };
  // Choose one of my notes to share here (sent as it is, with its words).
  const pickNote = () => {
    const notes = app.myNotes.filter((n) => n.quote).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    openSheet((close) => (
      <>
        <SheetTitle>{t('Share a note')}</SheetTitle>
        {notes.length ? (
          notes.map((n) => (
            <Pressable
              key={n.id}
              onPress={async () => {
                close();
                const m = await sendToChat(api, chat, { ref: noteVerse(n, app.versionInfo, app.isChinese), ...(n.body ? { body: n.body } : {}) });
                if (m) {
                  atBottom.current = true;
                  show([...shown.current, m]);
                }
              }}
              style={({ pressed }) => [styles.notePick, { borderColor: c.border, backgroundColor: pressed ? c.surface : c.card }]}>
              <Text style={{ color: c.muted, fontSize: 13, fontWeight: '600' }}>{noteRef(n, getLang() === 'zh')}</Text>
              <Text style={{ color: c.text, fontStyle: 'italic' }} numberOfLines={2}>{n.quote.slice(0, 120)}</Text>
              {n.body ? <Text style={{ color: c.text }} numberOfLines={2}>{n.body.slice(0, 120)}</Text> : null}
            </Pressable>
          ))
        ) : (
          <Muted>{t('No notes yet. In the Bible tab, hold a word to start a highlight.')}</Muted>
        )}
      </>
    ));
  };
  const shareVerseHere = () =>
    openSheet((close) => (
      <>
        <SheetTitle>{t('Share a verse')}</SheetTitle>
        <Muted>{t('In the Bible tab, select the verses, then tap Share to chat in the bubble: they come back to this chat.')}</Muted>
        <View style={styles.sheetActions}>
          <View style={{ flex: 1 }} />
          <Button label={t('Cancel')} variant="plain" onPress={close} />
          <Button
            label={t('Go to Bible')}
            onPress={() => {
              close();
              setShareTarget(chat);
              goToReader();
              toast('Select the verses to share');
            }}
          />
        </View>
      </>
    ));
  const plusItems: [string, React.ComponentProps<typeof Ionicons>['name'], () => void][] = [
    ['Verse', 'book-outline', shareVerseHere],
    ['Note', 'create-outline', pickNote],
    ['Photos & videos', 'image-outline', pickMedia],
    ['Record video', 'videocam-outline', () => recordVideo(sendFile)],
    ['Voice', 'mic-outline', () => recordVoice(sendFile)],
    ['File', 'document-outline', pickFiles],
  ];

  /* ----- the ⋯ menu ----- */
  const openMenu = () => {
    if (chat.kind === 'group') {
      return menuSheet(null, [
        { label: 'Members', icon: 'people-outline', run: groupMembers },
        { label: 'Add members', icon: 'person-add-outline', run: addMembers },
        { label: 'Rename group', icon: 'pencil-outline', run: renameGroup },
        { label: 'Leave group', icon: 'exit-outline', danger: true, run: leaveGroup },
      ]);
    }
    menuSheet(null, [
      { label: 'Can see my notes', icon: 'document-text-outline', toggle: { value: !!friendUser?.sharing, set: setSharing } },
      { label: 'Remove friend', icon: 'person-remove-outline', danger: true, run: removeFriend },
    ]);
  };
  async function setSharing(on: boolean) {
    try {
      await api('PUT', `/api/friends/${chat!.id}/sharing`, { enabled: on });
      await Promise.all([refreshFriends(api), refreshChats(api)]);
      app.refreshNotes().catch(() => {});
      toast(on ? `${name} can read all your notes` : `Your notes are hidden from ${name}`);
    } catch (e: any) {
      toast(e?.message || 'Something went wrong.');
    }
  }
  async function removeFriend() {
    const ok = await confirmSheet({
      title: `Remove ${name} as a friend?`,
      message: `@${friendUser?.username || ''} · You'll stop seeing each other's notes.`,
      action: 'Remove',
    });
    if (!ok) return;
    try {
      await api('DELETE', `/api/friends/${chat!.id}`);
      await Promise.all([refreshFriends(api), refreshChats(api)]);
      app.refreshNotes().catch(() => {});
      goToChatList();
    } catch (e: any) {
      toast(e?.message || 'Something went wrong.');
    }
  }
  function addMembers() {
    groupMembersSheet({ api, friends: store.friends, group, onDone: (g) => setGroup(g) });
    if (!store.friends) refreshFriends(api);
  }
  function groupMembers() {
    openSheet((close) => (
      <>
        <SheetTitle>{name}</SheetTitle>
        {(group?.members || []).map((u) => (
          <Row key={u.id} left={<Avatar name={displayName(u)} size={38} />} title={displayName(u)} sub={`@${u.username}`} />
        ))}
        <View style={styles.sheetActions}>
          <View style={{ flex: 1 }} />
          <Button label={t('Done')} variant="plain" onPress={close} />
          <Button
            label={t('Add members')}
            onPress={() => {
              close();
              addMembers();
            }}
          />
        </View>
      </>
    ));
  }
  function renameGroup() {
    openSheet((close) => <RenameGroup current={name} onCancel={close} onSave={async (n) => {
      try {
        const r = await api<{ group: Group }>('PUT', `/api/groups/${chat!.id}`, { name: n });
        setGroup(r.group);
        refreshChats(api);
        close();
      } catch (e: any) {
        toast(e?.message || 'Something went wrong.');
      }
    }} />);
  }
  async function leaveGroup() {
    const ok = await confirmSheet({ title: `Leave ${name}?`, message: "You won't see this group's messages any more.", action: 'Leave' });
    if (!ok) return;
    try {
      await api('DELETE', `/api/groups/${chat!.id}/members/me`);
      await refreshChats(api);
      goToChatList();
    } catch (e: any) {
      toast(e?.message || 'Something went wrong.');
    }
  }

  const sub = chat.kind === 'group' ? `${group?.members.length ?? (summary?.kind === 'group' ? summary.members : '')} ${t('members')}` : friendUser ? `@${friendUser.username}` : '';

  // Enter sends on a computer keyboard (Shift+Enter: a new line).
  const onKeyPress = (e: TextInputKeyPressEvent) => {
    const ne: any = e.nativeEvent;
    if (Platform.OS === 'web' && ne.key === 'Enter' && !ne.shiftKey && !ne.isComposing) {
      (e as any).preventDefault?.();
      send();
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: c.background }}>
      <View style={[styles.head, { borderBottomColor: c.border }]}>
        <Pressable accessibilityLabel={t('Back to Chat')} hitSlop={10} onPress={goToChatList} style={styles.headBtn}>
          <Ionicons name="chevron-back" size={26} color={c.text} />
        </Pressable>
        <View style={{ flex: 1, alignItems: 'center', minWidth: 0 }}>
          <Text style={{ color: c.text, fontSize: 17, fontWeight: '700' }} numberOfLines={1}>{name}</Text>
          {sub ? <Text style={{ color: c.muted, fontSize: 12 }} numberOfLines={1}>{sub}</Text> : null}
        </View>
        <Pressable accessibilityLabel={t('More options')} hitSlop={10} onPress={openMenu} style={styles.headBtn}>
          <Ionicons name="ellipsis-horizontal" size={24} color={c.text} />
        </Pressable>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ flex: 1 }}>
          <ScrollView
            ref={scroll}
            onLayout={(e) => {
              view.current = { ...view.current, h: e.nativeEvent.layout.height };
              miniCheck.current();
            }}
            // (Room below the last message for the mini player, while it shows.)
            contentContainerStyle={[styles.list, miniH ? { paddingBottom: 12 + miniH + 8 } : null]}
            keyboardShouldPersistTaps="handled"
            scrollEventThrottle={100}
            onScroll={(e) => {
              const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
              const fromEnd = contentSize.height - contentOffset.y - layoutMeasurement.height;
              atBottom.current = fromEnd < 40;
              fromEndNow.current = fromEnd;
              view.current = { y: contentOffset.y, h: layoutMeasurement.height };
              miniCheck.current();
              setFarFromEnd(fromEnd > Math.max(300, layoutMeasurement.height * 0.8));
            }}
            onContentSizeChange={() => {
              if (atBottom.current || first.current) {
                scroll.current?.scrollToEnd({ animated: false });
                if (messages?.length) first.current = false;
              }
            }}>
            {error ? <Text style={{ color: c.danger, textAlign: 'center' }}>{t(error)}</Text> : null}
            {!messages && !error ? <ActivityIndicator color={c.primary} style={{ marginTop: 30 }} /> : null}
            {messages && !messages.length ? <Text style={{ color: c.muted, textAlign: 'center', marginTop: 30 }}>{t('No messages yet.')}</Text> : null}
            {messages?.map((m, i) => {
              const prev = messages[i - 1];
              const newDay = !prev || m.createdAt - prev.createdAt > 30 * 60000 || new Date(m.createdAt).toDateString() !== new Date(prev.createdAt).toDateString();
              const from = m.mine ? user : m.from || friendUser || null;
              return (
                <View
                  key={m.id}
                  onLayout={(e) => {
                    lineY.current.set(m.id, e.nativeEvent.layout.y);
                    lineH.current.set(m.id, e.nativeEvent.layout.height);
                  }}>
                  {newDay ? <Text style={[styles.day, { color: c.muted }]}>{dayLine(m.createdAt)}</Text> : null}
                  <MessageLine
                    m={m}
                    from={from}
                    group={chat.kind === 'group'}
                    here={convKey(chat, user?.id || 0)}
                    flash={flash === m.id}
                    onMenu={() => !m.deleted && messageMenu(m)}
                    onGoTo={goToMessage}
                  />
                </View>
              );
            })}
          </ScrollView>
          <MiniPlayer
            check={miniCheck}
            isOut={(id, own) => {
              const y = lineY.current.get(id),
                h = lineH.current.get(id);
              if (y == null || h == null || !view.current.h) return null;
              return y < view.current.y || y + h > view.current.y + view.current.h - own;
            }}
            onShow={(id) => {
              const y = lineY.current.get(id),
                h = lineH.current.get(id) || 0;
              if (y == null) return;
              const room = view.current.h - miniH;
              scroll.current?.scrollTo({ y: Math.max(0, h < room ? y - (room - h) / 2 : y - 8), animated: true });
            }}
            onVisible={(on, height) => setMiniH(on ? height : 0)}
          />
          {farFromEnd ? (
            <Pressable
              accessibilityLabel={t('Down to the latest')}
              onPress={() => scroll.current?.scrollToEnd({ animated: true })}
              style={[styles.down, { backgroundColor: c.card, borderColor: c.border, bottom: 12 + (miniH ? miniH + 8 : 0) }]}>
              <Ionicons name="arrow-down" size={22} color={c.text} />
            </Pressable>
          ) : null}
        </View>

        {attached ? (
          <Waiting
            head={`${t(isBookRef(attached) ? 'Shared passage' : 'Shared verse')} · ${verseRef(attached)}${!isBookRef(attached) && attached.label ? ` · ${[attached.label, attached.alt?.label].filter(Boolean).join(' + ')}` : ''}`}
            text={attached.text}
            onClose={() => setAttach(key, null)}
            label="Remove"
          />
        ) : null}
        {quoting ? <Waiting text={quoting.text} onClose={() => setQuoting(null)} /> : null}
        {editing ? <Waiting head={t('Edit message')} text={splitQuote(editing.body).rest} onClose={stopEditing} /> : null}
        {uploads.map((u) => (
          <View key={u.id} style={[styles.upload, { borderTopColor: c.border }]}>
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={{ color: c.text, fontSize: 14 }} numberOfLines={1}>{u.name}</Text>
              <View style={[styles.track, { backgroundColor: c.surface }]}>
                <View style={{ width: `${Math.round(u.progress * 100)}%`, height: '100%', backgroundColor: c.primary, borderRadius: 3 }} />
              </View>
            </View>
            <Pressable accessibilityLabel={t('Cancel')} hitSlop={8} onPress={u.cancel}>
              <Ionicons name="close" size={22} color={c.muted} />
            </Pressable>
          </View>
        ))}

        <View style={[styles.bar, { borderTopColor: c.border }]}>
          <Pressable
            accessibilityLabel={t('Send more')}
            accessibilityState={{ expanded: plus }}
            hitSlop={6}
            onPress={() => {
              input.current?.blur();
              setPlus((p) => !p);
            }}
            style={[styles.barBtn, { borderColor: c.text, transform: [{ rotate: plus ? '45deg' : '0deg' }] }]}>
            <Ionicons name="add" size={22} color={c.text} />
          </Pressable>
          <TextInput
            ref={input}
            value={text}
            onChangeText={changeText}
            onFocus={() => setPlus(false)}
            onKeyPress={onKeyPress}
            multiline
            maxLength={2000}
            placeholder={editing ? '' : t(attached ? 'Add a comment (optional)' : 'Say something…')}
            placeholderTextColor={c.muted}
            style={[styles.input, { color: c.text, backgroundColor: c.card, borderColor: c.border }]}
          />
          <Pressable
            accessibilityLabel={t('Send')}
            disabled={sending || (!text.trim() && !attached && !editing)}
            onPress={send}
            style={[styles.send, { backgroundColor: c.primary, opacity: sending || (!text.trim() && !attached) ? 0.5 : 1 }]}>
            {sending ? <ActivityIndicator color={c.onPrimary} size="small" /> : <Ionicons name="send" size={18} color={c.onPrimary} />}
          </Pressable>
        </View>
        {plus ? (
          <View style={[styles.plusPanel, { borderTopColor: c.border }]}>
            {plusItems.map(([label, icon, run]) => (
              <Pressable
                key={label}
                accessibilityRole="button"
                onPress={() => {
                  setPlus(false);
                  run();
                }}
                style={styles.plusItem}>
                <View style={[styles.plusIcon, { backgroundColor: c.card }]}>
                  <Ionicons name={icon} size={26} color={c.text} />
                </View>
                <Text style={{ color: c.muted, fontSize: 12, textAlign: 'center' }}>{t(label)}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** What waits above the box: a verse to send, a message being quoted or edited. */
function Waiting({ head, text, onClose, label = 'Cancel' }: { head?: string; text: string; onClose: () => void; label?: string }) {
  const c = useColors();
  return (
    <View style={[styles.waiting, { backgroundColor: c.card, borderTopColor: c.border }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        {head ? <Text style={{ color: c.primary, fontSize: 13, fontWeight: '600' }} numberOfLines={1}>{head}</Text> : null}
        <Text style={{ color: c.muted, fontSize: 13 }} numberOfLines={2}>{text}</Text>
      </View>
      <Pressable accessibilityLabel={t(label)} hitSlop={8} onPress={onClose}>
        <Ionicons name="close" size={22} color={c.muted} />
      </Pressable>
    </View>
  );
}

function RenameGroup({ current, onSave, onCancel }: { current: string; onSave: (n: string) => void; onCancel: () => void }) {
  useLang();
  const c = useColors();
  const [n, setN] = useState(current);
  return (
    <>
      <SheetTitle>{t('Rename group')}</SheetTitle>
      <Text style={{ color: c.muted, fontSize: 13, fontWeight: '600' }}>{t('Group name')}</Text>
      <TextInput value={n} onChangeText={setN} maxLength={40} autoFocus style={[styles.input, { color: c.text, backgroundColor: c.card, borderColor: c.border, maxHeight: 50 }]} />
      <View style={styles.sheetActions}>
        <View style={{ flex: 1 }} />
        <Button label={t('Cancel')} variant="plain" onPress={onCancel} />
        <Button label={t('Save')} onPress={() => onSave(n)} disabled={!n.trim()} />
      </View>
    </>
  );
}

/** One message: an avatar and (in groups) the writer's name for others' messages, then its bubble. */
function MessageLine({
  m,
  from,
  group,
  here,
  flash,
  onMenu,
  onGoTo,
}: {
  m: Message;
  from: { displayName?: string; username?: string } | null;
  group: boolean;
  here: string;
  flash: boolean;
  onMenu: () => void;
  onGoTo: (id: number | null, words?: string) => void;
}) {
  const c = useColors();
  const split = useMemo(() => splitQuote(m.body), [m.body]);
  const rest = split.rest.trim();
  const tint = avatarColor(displayName(from), c.scheme);
  // A picture or video on its own fills the bubble.
  const media = !!m.file && !m.file.expired && !m.deleted && !m.ref && !rest && ['image', 'video'].includes(m.file.kind);
  const bubble = (
    <Pressable
      onLongPress={onMenu}
      delayLongPress={400}
      // (A right click on a computer opens the menu too.)
      {...(Platform.OS === 'web' ? ({ onContextMenu: (e: any) => (e.preventDefault(), onMenu()) } as any) : {})}
      style={({ pressed }) => [
        styles.bubble,
        m.mine ? styles.bubbleMine : styles.bubbleTheirs,
        media ? { padding: 0, backgroundColor: 'transparent', minWidth: 170, overflow: 'visible', alignItems: m.mine ? 'flex-end' : 'flex-start' } : { backgroundColor: tint },
        (pressed || flash) && { opacity: 0.75 },
        flash && { borderWidth: 2, borderColor: c.primary },
      ]}>
      {m.deleted ? (
        <Text style={{ color: c.text, fontStyle: 'italic', opacity: 0.7 }}>{t('This message was deleted')}</Text>
      ) : (
        <>
          {split.fwd ? (
            <Pressable
              disabled={!(split.fwd.conv === here && split.fwd.id != null)}
              onPress={() => onGoTo(split.fwd!.id)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 5, opacity: 0.8 }}>
              <Ionicons name="arrow-redo" size={13} color={c.text} />
              <Text style={{ color: c.text, fontSize: 12 }}>{getLang() === 'zh' ? `转发自 ${split.fwd.from}` : `Forwarded from ${split.fwd.from}`}</Text>
            </Pressable>
          ) : null}
          {split.quote ? (
            <Pressable onPress={() => onGoTo(split.qid, split.quote.replace(/^[^:]{1,60}:\s*/, ''))} style={[styles.quote, { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
              <Text style={{ color: c.text, fontSize: 13, lineHeight: 18, opacity: 0.85 }} numberOfLines={3}>{split.quote}</Text>
            </Pressable>
          ) : null}
          {m.ref ? <VerseCard v={m.ref as VerseRef} /> : null}
          {rest ? (
            <Text style={{ color: c.text, fontSize: 16, lineHeight: 22 }} selectable={Platform.OS === 'web'}>
              {linkParts(split.rest.trim()).map((p, i) =>
                p.href ? (
                  <Text key={i} style={{ color: c.primary, textDecorationLine: 'underline' }} onPress={() => Linking.openURL(p.href!).catch(() => {})}>
                    {p.text}
                  </Text>
                ) : (
                  p.text
                ),
              )}
            </Text>
          ) : null}
          {m.file ? <FileView f={m.file} mine={m.mine} anchor={m.id} /> : null}
          {m.file && !m.file.expired && m.file.expiresAt ? <ExpiryLine f={m.file} align={m.mine ? 'right' : 'left'} /> : null}
          <LinkEmbeds text={m.body} />
          {m.editedAt ? <Text style={{ color: c.text, fontSize: 11, opacity: 0.6, alignSelf: 'flex-end' }}>{t('Edited')}</Text> : null}
        </>
      )}
    </Pressable>
  );
  if (m.mine) return <View style={[styles.line, { justifyContent: 'flex-end' }]}>{bubble}</View>;
  return (
    <View style={styles.line}>
      <Avatar name={displayName(from) || '?'} size={36} />
      <View style={{ flexShrink: 1, gap: 3, alignItems: 'flex-start' }}>
        {group ? <Text style={{ color: c.muted, fontSize: 12 }}>{from ? displayName(from) : '—'}</Text> : null}
        {bubble}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, gap: 4 },
  headBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  list: { padding: 12, gap: 10, maxWidth: 820, width: '100%', alignSelf: 'center' },
  day: { textAlign: 'center', fontSize: 12, marginVertical: 6 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  bubble: { paddingVertical: 9, paddingHorizontal: 13, gap: 8, maxWidth: 560, flexShrink: 1, overflow: 'hidden' },
  bubbleMine: { borderTopLeftRadius: 16, borderTopRightRadius: 4, borderBottomLeftRadius: 16, borderBottomRightRadius: 16, marginLeft: 48 },
  bubbleTheirs: { borderTopLeftRadius: 4, borderTopRightRadius: 16, borderBottomLeftRadius: 16, borderBottomRightRadius: 16, marginRight: 40 },
  quote: { paddingVertical: 4, paddingHorizontal: 8, borderRadius: 6 },
  down: { position: 'absolute', right: 14, bottom: 12, width: 42, height: 42, borderRadius: 21, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth },
  upload: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  bar: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 10, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth },
  barBtn: { width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  input: { flex: 1, borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingTop: 9, paddingBottom: 9, fontSize: 16, maxHeight: 140, minHeight: 40 },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  plusPanel: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 10, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, rowGap: 14 },
  plusItem: { width: '25%', alignItems: 'center', gap: 6 },
  plusIcon: { width: 58, height: 58, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  notePick: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 12, gap: 4 },
  sheetActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
