// One conversation (public/app.js renderChatPage): its title bar (name, @username or members, ⋯), the messages with
// date lines and, in groups, who wrote each; a long press on a message for Copy, Quote, Forward, Edit, Save, Delete;
// the box to write in, with a verse, quote or edit waiting above it and the + panel (verse, note, photos and videos,
// recording, voice, file) under it. New messages are fetched every few seconds while it's open.
// WeChat's common functions too: the 😊 emoji panel; the voice button that turns the box into "Hold to talk"; Camera
// in the + panel; Recall (everyone sees "… recalled a message"; your own words can be re-edited) and Delete (for you
// only); "Read" under your latest private message once it's been read; @ in a group to mention someone (or hold their
// picture); the group notice at the top; older messages on scrolling up; and in ⋯: Pin, Mute, Search chat history,
// Clear chat history, Group notice, and members (the owner can remove them).
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import * as Haptics from 'expo-haptics';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  AppState as RNAppState,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type ScrollViewInstance,
  type TextInputInstance,
  type TextInputKeyPressEvent,
  type ViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useScreenBack } from '../../lib/back';
import { noteRef } from '../../lib/bible';
import { KEYBOARD_BEHAVIOR, useKeyboard } from '../../lib/keyboard';
import { getLang, t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { Avatar, Row, chooseChat, groupMembersSheet, menuSheet } from '../../features/chat/components';
import { EmojiPanel, backspace } from '../../features/chat/emoji';
import { choosePhoto } from '../../features/chat/photo';
import { HoldToTalk, TalkOverlay, type TalkState } from '../../features/chat/holdToTalk';
import { ExpiryLine, FileView, LinkEmbeds, VerseCard, fileActions } from '../../features/chat/content';
import { avatarColor, convKey, dayLine, displayName, fileLabel, linkParts, noteVerse, splitQuote, verseRef } from '../../features/chat/format';
import { ConfirmText, Muted, SheetActions, SheetTitle, closeMenus, confirmSheet, openMessageMenu, openMoreMenu, openSheet } from '../../features/chat/overlay';
import { MiniPlayer } from '../../features/chat/mini';
import { goToChatList, goToReader } from '../../features/chat/nav';
import { pickedFromAsset, recordVideo, recordVoice } from '../../features/chat/record';
import {
  chatState,
  clearChat,
  onSent,
  refreshChats,
  setChatPref,
  refreshFriends,
  sendToChat,
  setAttach,
  keepMessages,
  keptMessages,
  resetChatFor,
  setPrefill,
  setShareTarget,
  toast,
  useChatStore,
} from '../../features/chat/store';
import { chatKeyOf, isBookRef, messagesPath, parseChatKey, type ChatTarget, type Group, type Message, type MessagesPage, type SearchHit, type VerseRef } from '../../features/chat/types';
import { uploadToChat, useUploads, type PickedFile } from '../../features/chat/upload';
import { FONT, Field, FilledBtn, Icon, LH, RoundBtn, T, TextBtn, TitleBar, type IconName, PLACEHOLDER } from '../../features/chat/ui';

const sigOf = (m: Message) => `${m.id}:${m.editedAt || ''}:${m.deleted ? 1 : 0}:${m.read ? 1 : 0}`;
/** Words of mine I recalled, by message id, so they can be put back in the box ("Re-edit"), while the app is open. */
const recalledWords = new Map<number, string>();
const RECALL_REEDIT_MS = 5 * 60000;
/** "@everyone" in a group, as the app's language writes it. */
const everyone = () => (getLang() === 'zh' ? '所有人' : 'everyone');
const sigList = (l: Message[]) => l.map(sigOf).join(',');

export default function Conversation() {
  useLang();
  const c = useColors();
  const app = useApp();
  const { api, server, user } = app;
  const params = useLocalSearchParams<{ id: string; name?: string; at?: string }>();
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
  const [menuOn, setMenuOn] = useState(false); // (the ⋯ menu is open)
  const [menuFor, setMenuFor] = useState<number | null>(null); // (the message whose menu is open)
  const [inputH, setInputH] = useState(0);
  const [panelW, setPanelW] = useState(0);
  const [focused, setFocused] = useState(false);
  const [emojiOn, setEmojiOn] = useState(false);
  const [voiceMode, setVoiceMode] = useState(false);
  const [talk, setTalk] = useState<TalkState>(null);
  const [more, setMore] = useState(false); // (older messages to load)
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [mentions, setMentions] = useState<{ id: number | 'all'; name: string }[]>([]);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const older = useRef<Message[]>([]); // (pages loaded by scrolling up; kept while new ones are fetched)
  const keepFrom = useRef<number | null>(null); // (content height before older messages were put on top)
  const selection = useRef({ start: 0, end: 0 });
  const insets0 = useSafeAreaInsets();
  // (The box stays just above the keyboard; while it's up, the navigation bar's room under the box isn't needed.)
  const kb = useKeyboard();
  const insets = kb.shown ? { ...insets0, bottom: 0 } : insets0;
  const moreBtn = useRef<ViewInstance>(null);
  const listTop = useRef<number | null>(null);
  const contentH = useRef(0);
  // The + turns into × (45°) while its panel is open.
  const turn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(turn, { toValue: plus ? 1 : 0, duration: 150, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [plus, turn]);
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
      const { messages: fresh, more: hasMore } = await api<MessagesPage>('GET', messagesPath(chat));
      const firstId = fresh[0]?.id ?? Infinity;
      const list = [...older.current.filter((m) => m.id < firstId), ...fresh];
      if (!older.current.length) setMore(!!hasMore);
      if (sigList(list) !== sigList(shown.current) || !shown.current.length) show(list);
      keepMessages(user?.id, key, fresh);
      setError('');
    } catch (e: any) {
      if (!shown.current.length) setError(e?.status === 0 ? "You're offline. Try again when connected." : e?.message || 'Something went wrong.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key]);
  // (Opened directly: the chat list kept on the device gives its name and picture.)
  useEffect(() => { if (user?.id) resetChatFor(user.id); }, [user?.id]);
  // (The messages kept on the device, shown at once — and when there's no connection.)
  useEffect(() => {
    if (!key) return;
    let live = true;
    keptMessages(user?.id, key).then((kept) => { if (live && kept.length && !shown.current.length) { show(kept); setError(''); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, user?.id]);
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
  // Older messages, a page at a time (scrolling up, or looking for one found by search). Resolves to whether any came.
  const loadOlder = async () => {
    if (!chat || loadingOlder || !shown.current.length) return false;
    setLoadingOlder(true);
    try {
      const r = await api<MessagesPage>('GET', `${messagesPath(chat)}?before=${shown.current[0].id}`);
      setMore(!!r.more);
      if (!r.messages.length) return false;
      older.current = [...r.messages, ...older.current];
      keepFrom.current = contentH.current;
      atBottom.current = false;
      show([...r.messages, ...shown.current]);
      return true;
    } catch (e: any) {
      toast(e?.message || 'Something went wrong.');
      return false;
    } finally {
      setLoadingOlder(false);
    }
  };
  const goToRef = useRef<(id: number) => void>(() => {});
  const loadOlderRef = useRef(loadOlder);
  loadOlderRef.current = loadOlder;
  // Show a message found by searching (opened with ?at=id, or picked in this chat's search): older pages are loaded
  // until it's there.
  const findMessage = async (id: number) => {
    for (let i = 0; i < 25 && !shown.current.some((m) => m.id === id); i++) {
      if (!(await loadOlderRef.current())) break;
    }
    setTimeout(() => goToRef.current(id), 350);
  };
  const atParam = Number(params.at) || 0;
  const foundAt = useRef(0);
  useEffect(() => {
    if (atParam && messages?.length && foundAt.current !== atParam) {
      foundAt.current = atParam;
      first.current = false;
      findMessage(atParam);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atParam, !!messages?.length]);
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
    // @ typed in a group: choose who to mention.
    if (chat?.kind === 'group' && !editing && v.length === text.length + 1 && v.endsWith('@') && selection.current.end >= text.length) {
      setTimeout(() => pickMention(v), 0);
    }
    setMentions((list) => list.filter((x) => v.includes(`@${x.name}`)));
    setText(v);
    if (editing) return;
    if (v.trim()) AsyncStorage.setItem(draftKey, v).catch(() => {});
    else AsyncStorage.removeItem(draftKey).catch(() => {});
  };

  if (!chat) {
    return (
      <View style={{ flex: 1, backgroundColor: c.background, padding: 20 }}>
        <T style={{ color: c.danger }}>{t('Not found')}</T>
      </View>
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
    scroll.current?.scrollTo({ y: Math.max(0, lineY.current.get(target)! - (view.current.h - (lineH.current.get(target) || 0)) / 2), animated: true });
    setFlash(target);
    setTimeout(() => setFlash((f) => (f === target ? null : f)), 900);
  };
  goToRef.current = (id) => goToMessage(id);

  /* ----- @mentions (groups) ----- */
  const iOwn = chat.kind === 'group' && !!group && (group.ownerId === user?.id || !group.members.some((u) => u.id === group.ownerId));
  // Put "@name " in the box (after an @ just typed, it takes that @'s place).
  const addMention = (id: number | 'all', who: string, typedAt = false) => {
    setText((v) => {
      const base = typedAt && v.endsWith('@') ? v.slice(0, -1) : v;
      const next = `${base}${base && !/\s$/.test(base) ? ' ' : ''}@${who} `;
      AsyncStorage.setItem(draftKey, next).catch(() => {});
      return next;
    });
    setMentions((list) => (list.some((x) => x.id === id) ? list : [...list, { id, name: who }]));
    setTimeout(() => input.current?.focus(), 50);
  };
  function pickMention(typed: string) {
    const others = (group?.members || []).filter((u) => u.id !== user?.id);
    if (!others.length) return;
    openSheet((close) => (
      <>
        <SheetTitle>{t('Choose who to mention')}</SheetTitle>
        {iOwn ? (
          <Row
            testID="mention-all"
            onPress={() => { close(); addMention('all', everyone(), typed.endsWith('@')); }}
            left={<View style={[styles.atIcon, { backgroundColor: c.pill }]}><Icon name="atSign" size={24} color={c.primary} /></View>}
            title={`@${everyone()}`}
            sub={t('Everyone in the group gets a notice')}
          />
        ) : null}
        {others.map((u) => (
          <Row key={u.id} testID="mention-row" onPress={() => { close(); addMention(u.id, displayName(u), typed.endsWith('@')); }} left={<Avatar name={displayName(u)} photo={u.avatar} />} title={displayName(u)} sub={`@${u.username}`} />
        ))}
      </>
    ), { label: 'Choose who to mention' });
  }
  const mentionNames = [...(group?.members || []).map((u) => displayName(u)), everyone(), '所有人', 'everyone'];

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
    const tagged = chat.kind === 'group' ? mentions.filter((x) => body0.includes(`@${x.name}`)).map((x) => x.id) : [];
    const m = await sendToChat(api, chat, { ...(body ? { body } : {}), ...(attached ? { ref: attached } : {}), ...(tagged.length ? { mentions: tagged } : {}) });
    if (m) {
      setText('');
      setMentions([]);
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
      label: 'Forward to',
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
  // Recall a message of mine (撤回): everyone sees "… recalled a message"; its words can be put back in the box.
  const recallMessage = async (m: Message) => {
    if (!(await confirmSheet({ title: 'Recall this message?', message: 'Everyone in the chat will see that you recalled a message.', action: 'Recall' }))) return;
    try {
      await api('DELETE', `/api/${chat.kind === 'group' ? 'group' : 'dm'}-messages/${m.id}`);
      const words = splitQuote(m.body).rest.trim();
      if (words) recalledWords.set(m.id, words);
      show(shown.current.map((x) => (x.id === m.id ? { ...x, deleted: true, body: '', ref: null, file: undefined } : x)));
    } catch (e: any) {
      toast(e?.message || 'Something went wrong.');
    }
  };
  const reEdit = (id: number) => {
    const words = recalledWords.get(id);
    if (!words) return;
    if (editing) stopEditing();
    setText((v) => (v ? `${v} ${words}` : words));
    setTimeout(() => input.current?.focus(), 50);
  };
  // Delete a message for me only (anyone's).
  const deleteForMe = async (m: Message) => {
    if (!(await confirmSheet({ title: 'Delete this message?', message: 'It’s deleted for you only. Others in the chat still see it.' }))) return;
    try {
      await api('POST', `/api/${chat.kind === 'group' ? 'group' : 'dm'}-messages/${m.id}/hide`);
      older.current = older.current.filter((x) => x.id !== m.id);
      show(shown.current.filter((x) => x.id !== m.id));
    } catch (e: any) {
      toast(e?.message || 'Something went wrong.');
    }
  };
  // The menu for a message: a dark bar of buttons just over the point touched, as in WeChat (in the usual order: copy,
  // quote, forward, edit; what can be done with a file; delete last).
  const messageMenu = (m: Message, at: { x: number; y: number }, rect: { x: number; y: number; width: number; height: number }) => {
    const rest = splitQuote(m.body).rest.trim();
    const items = [
      m.file && !m.ref && !rest ? null : { label: 'Copy', icon: 'copy' as IconName, run: () => Clipboard.setStringAsync(plainText(m)).then(() => toast('Copied')) },
      { label: 'Quote', icon: 'quote' as IconName, run: () => startQuote(m) },
      m.file?.expired && !m.ref && !rest ? null : { label: 'Forward', icon: 'forward' as IconName, run: () => forward(m) },
      m.mine && rest ? { label: 'Edit', icon: 'pencil' as IconName, run: () => startEdit(m) } : null,
      ...(m.file ? fileActions(api, server, m.file, { save: m.file.kind !== 'audio' }) : []),
      m.mine ? { label: 'Recall', icon: 'undo' as IconName, run: () => recallMessage(m) } : null,
      { label: 'Delete', icon: 'trash' as IconName, run: () => deleteForMe(m) },
    ].filter(Boolean) as { label: string; icon: IconName; run: () => void }[];
    const show = (top: number) => {
      setMenuFor(m.id);
      openMessageMenu(at, rect, items, { areaTop: top, onClose: () => setMenuFor((x) => (x === m.id ? null : x)) });
    };
    if (listTop.current != null) return show(listTop.current);
    const sv: any = scroll.current;
    if (!sv?.measureInWindow) return show(8);
    sv.measureInWindow((_x: number, y: number) => {
      listTop.current = y;
      show(y);
    });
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
  // A photo (or a video) taken with the camera now: on phones the system camera, in a browser the device's camera
  // where it has one (else the file chooser).
  const takePhoto = async () => {
    try {
      if (Platform.OS !== 'web') {
        const cam = await ImagePicker.requestCameraPermissionsAsync();
        if (!cam.granted) return toast('Allow the camera for this app to take photos.');
      }
      const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 });
      if (!r.canceled) r.assets.forEach((a, i) => sendFile(pickedFromAsset(a, `photo-${Date.now()}-${i}.jpg`)));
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
          <View style={{ gap: 8 }}>{notes.map((n) => (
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
              style={[styles.notePick, { backgroundColor: c.surface }]}>
              <T style={{ color: c.muted, fontSize: 13, fontWeight: '600' }}>{noteRef(n, getLang() === 'zh')}</T>
              <T style={{ color: c.text, fontSize: 15, lineHeight: 15 * LH, fontFamily: SERIF_WEB, borderRadius: 8 }} numberOfLines={2}>{n.quote.slice(0, 120)}</T>
              {n.body ? <T style={{ color: c.muted, fontSize: 14, opacity: 0.85 }} numberOfLines={2}>{n.body.slice(0, 120)}</T> : null}
            </Pressable>
          ))}</View>
        ) : (
          <Muted>{t('No notes yet. In the Bible tab, hold a word to start a highlight.')}</Muted>
        )}
      </>
    ), { label: 'Share a note' });
  };
  const shareVerseHere = () =>
    openSheet((close) => (
      <>
        <SheetTitle>{t('Share a verse')}</SheetTitle>
        <ConfirmText>{t('In the Bible tab, select the verses, then tap Share to chat in the bubble: they come back to this chat.')}</ConfirmText>
        <SheetActions>
          <TextBtn label={t('Cancel')} onPress={close} />
          <FilledBtn
            label={t('Go to Bible')}
            onPress={() => {
              close();
              setShareTarget(chat);
              goToReader();
              toast('Select the verses to share');
            }}
          />
        </SheetActions>
      </>
    ), { label: 'Share a verse' });
  const plusItems: [string, IconName, () => void][] = [
    ['Verse', 'read', shareVerseHere],
    ['Note', 'notes', pickNote],
    ['Photos & videos', 'image', pickMedia],
    ['Camera', 'camera', takePhoto],
    ['Record video', 'video', () => recordVideo(sendFile)],
    ['Voice', 'mic', () => recordVoice(sendFile)],
    ['File', 'file', pickFiles],
  ];

  /* ----- the ⋯ menu ----- */
  const openMenu = () =>
    moreBtn.current?.measureInWindow((x, y, width, height) => {
      setMenuOn(true);
      openMoreMenu(
        { x, y, width, height },
        [
          ...(chat.kind === 'group'
            ? [
                { id: 'group-members', label: 'Members', icon: 'friends' as IconName, run: groupMembers },
                { id: 'group-notice', label: 'Group notice', icon: 'megaphone' as IconName, run: editNotice },
                ...(iOwn ? [{ id: 'group-photo', label: 'Group photo', icon: 'image' as IconName, run: groupPhoto }] : []),
                { id: 'group-rename', label: 'Rename group', icon: 'pencil' as IconName, run: renameGroup },
              ]
            : [{ id: 'friend-share', label: 'Can see my notes', icon: 'notes' as IconName, toggle: { get: () => !!friendUser?.sharing, set: setSharing } }]),
          { id: 'chat-search-history', label: 'Search chat history', icon: 'search', run: searchHistory },
          { id: 'chat-pin', label: 'Pin to top', icon: 'pin', toggle: { get: () => !!chatPrefs()?.pinned, set: (on: boolean) => setChatPref(api, chat!, { pinned: on }) } },
          { id: 'chat-mute', label: 'Mute notifications', icon: 'bellOff', toggle: { get: () => !!chatPrefs()?.muted, set: (on: boolean) => setChatPref(api, chat!, { muted: on }) } },
          { id: 'chat-clear', label: 'Clear chat history', icon: 'eraser', run: clearHistory },
          chat.kind === 'group'
            ? { id: 'group-leave', label: 'Leave group', icon: 'close', run: leaveGroup }
            : { id: 'friend-remove', label: 'Remove friend', icon: 'close', run: removeFriend },
        ],
        { onClose: () => setMenuOn(false) },
      );
    });
  // (This chat's pin / mute, as the chat list has them.)
  function chatPrefs() {
    return chatState().chats?.chats.find((x) => x.kind === chat!.kind && x.id === chat!.id) || summary;
  }
  async function clearHistory() {
    const ok = await confirmSheet({ title: 'Clear chat history?', message: 'The messages are cleared for you only.', action: 'Clear' });
    if (!ok || !(await clearChat(api, chat!))) return;
    older.current = [];
    setMore(false);
    show([]);
    toast('Chat history cleared');
  }
  function searchHistory() {
    openSheet((close) => (
      <SearchHistory
        api={api}
        chatKey={key}
        onPick={(id) => {
          close();
          findMessage(id);
        }}
      />
    ), { label: 'Search chat history' });
  }
  function editNotice() {
    if (!group) return;
    openSheet((close) => (
      <NoticeSheet
        group={group}
        canEdit={iOwn}
        onCancel={close}
        onSave={async (notice) => {
          try {
            const r = await api<{ group: Group }>('PUT', `/api/groups/${chat!.id}/notice`, { notice });
            setGroup(r.group);
            close();
            if (notice) {
              // (Everyone is told, as WeChat posts it in the group with @所有人.)
              const m = await sendToChat(api, chat!, { body: `📢 ${t('Group notice')}\n${notice}`, mentions: ['all'] });
              if (m) show([...shown.current, m]);
            }
          } catch (e: any) {
            toast(e?.message || 'Something went wrong.');
          }
        }}
      />
    ), { label: 'Group notice' });
  }
  // The group's photo (its owner): a new one, or back to its members' pictures.
  async function setGroupPhoto(file: string | null) {
    try {
      const r = await api<{ group: Group }>('PUT', `/api/groups/${chat!.id}/avatar`, { file: file ? { id: file } : null });
      setGroup(r.group);
      refreshChats(api);
      toast(file ? 'Group photo saved' : 'Group photo removed');
    } catch (e: any) {
      toast(e?.message || 'Something went wrong.');
    }
  }
  function groupPhoto() {
    const choose = async () => { const id = await choosePhoto(server, api); if (id) setGroupPhoto(id); };
    if (!group?.avatar) return choose();
    menuSheet(t('Group photo'), [
      { label: 'Choose a new photo', icon: 'image', run: choose },
      { label: "Use members' pictures", icon: 'friends', run: () => setGroupPhoto(null) },
    ]);
  }
  async function removeMember(u: { id: number; displayName?: string; username?: string }) {
    const ok = await confirmSheet({ title: `${t('Remove')} ${displayName(u)}?`, message: t('They will leave this group.'), action: 'Remove' });
    if (!ok) return;
    try {
      const r = await api<{ group: Group }>('DELETE', `/api/groups/${chat!.id}/members/${u.id}`);
      setGroup(r.group);
      refreshChats(api);
    } catch (e: any) {
      toast(e?.message || 'Something went wrong.');
    }
  }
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
          <Row
            key={u.id}
            left={<Avatar name={displayName(u)} photo={u.avatar} />}
            title={displayName(u)}
            sub={`@${u.username}${u.id === group?.ownerId ? ` · ${t('Owner')}` : ''}`}
            right={iOwn && u.id !== user?.id ? <TextBtn label={t('Remove')} danger onPress={() => { close(); removeMember(u); }} /> : null}
          />
        ))}
        <SheetActions>
          <TextBtn label={t('Done')} onPress={close} />
          <FilledBtn
            label={t('Add members')}
            onPress={() => {
              close();
              addMembers();
            }}
          />
        </SheetActions>
      </>
    ), { label: 'Members' });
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
    }} />, { label: 'Rename group' });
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
    if (Platform.OS === 'web' && ne.key === 'Enter' && !ne.shiftKey && !ne.isComposing && (globalThis as any).matchMedia?.('(pointer: fine)').matches) {
      (e as any).preventDefault?.();
      send();
    }
  };
  const togglePlus = () => {
    const open = !plus;
    if (open) {
      input.current?.blur();
      setEmojiOn(false);
      setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 0);
    }
    setPlus(open);
  };
  const toggleEmoji = () => {
    const open = !emojiOn;
    if (open) {
      input.current?.blur();
      setPlus(false);
      setVoiceMode(false);
      setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 0);
    } else setTimeout(() => input.current?.focus(), 50);
    setEmojiOn(open);
  };
  const toggleVoice = () => {
    const on = !voiceMode;
    setVoiceMode(on);
    setPlus(false);
    setEmojiOn(false);
    if (on) input.current?.blur();
    else setTimeout(() => input.current?.focus(), 50);
  };
  useScreenBack(() => { setPlus(false); setEmojiOn(false); }, plus || emojiOn); // (Android's back: the panel first)
  // An emoji goes where the cursor is.
  const putEmoji = (e: string) => {
    const { start, end } = selection.current;
    const at = Math.min(start, text.length), to = Math.min(Math.max(end, at), text.length);
    const next = text.slice(0, at) + e + text.slice(to);
    selection.current = { start: at + e.length, end: at + e.length };
    changeText(next);
  };
  const lastMineDm = chat.kind === 'friend' ? [...(messages || [])].reverse().find((m) => m.mine && !m.deleted)?.id : undefined;

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <KeyboardAvoidingView style={styles.screen} behavior={KEYBOARD_BEHAVIOR}>
        <View style={styles.head}>
          <TitleBar
            title={name}
            sub={<T testID="chat-sub" style={{ fontSize: 12, color: c.muted }} numberOfLines={1}>{sub}</T>}
            onBack={goToChatList}
            backLabel="Back to Chat"
            menu={<RoundBtn ref={moreBtn} testID="conv-more" icon="more" label="More options" size={48} iconSize={26} on={menuOn} onPress={openMenu} />}
          />
        </View>

        {chat.kind === 'group' && group?.notice ? (
          <Pressable testID="group-notice" accessibilityRole="button" onPress={() => setNoticeOpen((o) => !o)} onLongPress={editNotice} style={[styles.notice, { backgroundColor: c.surface }]}>
            <Icon name="megaphone" size={18} color={c.primary} />
            <T style={{ flex: 1, color: c.text, fontSize: 14, lineHeight: 20 }} numberOfLines={noticeOpen ? undefined : 1}>{group.notice}</T>
            <Icon name={noticeOpen ? 'chevronDown' : 'chevronRight'} size={18} color={c.muted} />
          </Pressable>
        ) : null}
        <View style={{ flex: 1, minHeight: 0 }}>
          <ScrollView
            ref={scroll}
            testID="chat-msgs"
            // (No scroll anchoring: the list getting shorter leaves it where it was, as the web app's does.)
            style={Platform.OS === 'web' ? ({ overflowAnchor: 'none' } as any) : undefined}
            onLayout={(e) => {
              // (Shorter now — the keyboard or a panel came up: the latest messages stay in view, as in WeChat.)
              const h = e.nativeEvent.layout.height;
              if (h < view.current.h - 1 && atBottom.current) setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 0);
              view.current = { ...view.current, h };
              listTop.current = null;
              miniCheck.current();
            }}
            // (Room below the last message for the mini player, while it shows.)
            contentContainerStyle={[styles.list, miniH ? { paddingBottom: 12 + miniH } : null]}
            keyboardShouldPersistTaps="handled"
            scrollEventThrottle={100}
            onScroll={(e) => {
              const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
              const fromEnd = contentSize.height - contentOffset.y - layoutMeasurement.height;
              atBottom.current = fromEnd < 40;
              fromEndNow.current = fromEnd;
              view.current = { y: contentOffset.y, h: layoutMeasurement.height };
              miniCheck.current();
              closeMenus(); // (a menu belongs to where it was opened)
              setFarFromEnd(fromEnd >= Math.max(300, layoutMeasurement.height * 0.8));
              // (Near the top: the page before, as WeChat loads older messages scrolling up.)
              if (contentOffset.y < 60 && more && !loadingOlder && !first.current) loadOlder();
            }}
            onContentSizeChange={(_w, h) => {
              // (Only when what's in it grows or shrinks: the list itself getting shorter — a quote or the + panel
              // opening under it — leaves it where it is, as in the web app.)
              if (h === contentH.current) return;
              // (Older messages were put on top: what was in view stays in view.)
              if (keepFrom.current != null) {
                const grew = h - keepFrom.current;
                keepFrom.current = null;
                contentH.current = h;
                if (grew > 0) scroll.current?.scrollTo({ y: view.current.y + grew, animated: false });
                return;
              }
              contentH.current = h;
              if (atBottom.current || first.current) {
                scroll.current?.scrollToEnd({ animated: false });
                if (messages?.length) first.current = false;
              }
            }}>
            {error ? <T style={{ color: c.danger, marginBottom: 16 }}>{t(error)}</T> : null}
            {!messages && !error ? <T style={{ color: c.muted, fontSize: 14, marginTop: 4 }}>{t('Loading…')}</T> : null}
            {messages && !messages.length ? <T style={{ color: c.muted, fontSize: 14, marginTop: 4 }}>{t('No messages yet.')}</T> : null}
            {more && messages?.length ? (
              <Pressable testID="load-older" accessibilityRole="button" onPress={() => loadOlder()} style={styles.olderBtn}>
                <T style={{ color: c.primary, fontSize: 13 }}>{t(loadingOlder ? 'Loading…' : 'Earlier messages')}</T>
              </Pressable>
            ) : null}
            {messages?.map((m, i) => {
              const prev = messages[i - 1];
              const newDay = !prev || m.createdAt - prev.createdAt > 30 * 60000 || new Date(m.createdAt).toDateString() !== new Date(prev.createdAt).toDateString();
              const from = m.mine ? user : m.from || friendUser || null;
              return [
                newDay ? (
                  <T key={`d${m.id}`} style={[styles.day, { color: c.muted, backgroundColor: c.surface }]}>{dayLine(m.createdAt)}</T>
                ) : null,
                // A recalled message: a line in the middle, as WeChat shows it (your own words can be re-edited).
                m.deleted ? (
                  <View
                    key={m.id}
                    testID="recalled"
                    onLayout={(e) => {
                      lineY.current.set(m.id, e.nativeEvent.layout.y);
                      lineH.current.set(m.id, e.nativeEvent.layout.height);
                    }}
                    style={styles.system}>
                    <T style={{ color: c.muted, fontSize: 12, textAlign: 'center' }}>
                      {m.mine ? t('You recalled a message') : getLang() === 'zh' ? `“${displayName(from) || '?'}”撤回了一条消息` : `${displayName(from) || 'Someone'} recalled a message`}
                      {m.mine && recalledWords.has(m.id) && Date.now() - m.createdAt < RECALL_REEDIT_MS + 3600000 ? (
                        <T testID="re-edit" style={{ color: c.primary, fontSize: 12 }} onPress={() => reEdit(m.id)}>{`  ${t('Re-edit')}`}</T>
                      ) : null}
                    </T>
                  </View>
                ) : (
                <MessageLine
                  key={m.id}
                  m={m}
                  from={from}
                  group={chat.kind === 'group'}
                  here={convKey(chat, user?.id || 0)}
                  flash={flash === m.id}
                  menuOn={menuFor === m.id}
                  onLayout={(y, h) => {
                    lineY.current.set(m.id, y);
                    lineH.current.set(m.id, h);
                  }}
                  onMenu={(at, rect) => !m.deleted && messageMenu(m, at, rect)}
                  onGoTo={goToMessage}
                  readMark={m.id === lastMineDm ? (m.read ? 'Read' : 'Sent') : null}
                  atNames={chat.kind === 'group' && m.mentions?.length ? mentionNames : null}
                  onAvatarHold={chat.kind === 'group' && !m.mine && m.from ? () => addMention(m.from!.id, displayName(m.from)) : undefined}
                />
                ),
              ];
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
              scroll.current?.scrollTo({ y: Math.max(0, h < room ? y - (room - h) : y - 8), animated: true });
            }}
            onVisible={(on, height) => setMiniH(on ? height : 0)}
          />
          {farFromEnd ? (
            <Pressable
              testID="chat-down"
              accessibilityLabel={t('Down to the latest')}
              onPress={() => scroll.current?.scrollToEnd({ animated: true })}
              style={[styles.down, { backgroundColor: c.primary, bottom: 12 }]}>
              {({ pressed }) => (
                <>
                  <Icon name="arrowDown" size={24} color={c.onPrimary} />
                  {pressed ? <Dim radius={24} /> : null}
                </>
              )}
            </Pressable>
          ) : null}
        </View>

        {attached ? (
          <Waiting
            head={`${t(isBookRef(attached) ? 'Shared passage' : 'Shared verse')} · ${verseRef(attached)}${!isBookRef(attached) && attached.label ? ` · ${[attached.label, attached.alt?.label].filter(Boolean).join(' + ')}` : ''}`}
            text={attached.text}
            onClose={() => setAttach(key, null)}
            label="Remove"
            bar={c.highlight.yellow}
          />
        ) : null}
        {quoting ? <Waiting text={quoting.text} onClose={() => setQuoting(null)} bar={c.muted} /> : null}
        {editing ? <Waiting head={t('Edit message')} text={splitQuote(editing.body).rest} onClose={stopEditing} bar={c.primary} /> : null}
        {uploads.map((u) => (
          <View key={u.id} style={[styles.upload, { backgroundColor: c.surface }]}>
            <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
              <T style={{ color: c.text, fontSize: 13 }} numberOfLines={1}>{u.name}</T>
              <View style={[styles.track, { backgroundColor: c.border }]}>
                <View style={{ width: `${Math.round(u.progress * 100)}%`, height: '100%', backgroundColor: c.primary }} />
              </View>
            </View>
            <RoundBtn icon="close" label="Cancel" onPress={u.cancel} bare style={{ backgroundColor: c.surface }} />
          </View>
        ))}

        <View style={[styles.bar, { borderTopColor: c.border, paddingBottom: plus ? 8 : 10 + insets.bottom }]}>
          <Pressable testID="chat-plus" accessibilityLabel={t('Send more')} accessibilityState={{ expanded: plus }} onPress={togglePlus} style={[styles.round, { backgroundColor: c.surface }]}>
            <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '45deg'] }) }] }}>
              <Icon name="plus" size={20} color={c.primary} />
            </Animated.View>
          </Pressable>
          <Pressable testID="chat-voice" accessibilityLabel={t(voiceMode ? 'Keyboard' : 'Voice')} onPress={toggleVoice} style={styles.side}>
            <Icon name={voiceMode ? 'keyboard' : 'mic'} size={24} color={c.text} />
          </Pressable>
          {voiceMode ? (
            <HoldToTalk height={INPUT_MIN} onState={setTalk} onSend={sendFile} />
          ) : (
          <View style={{ flex: 1, minWidth: 0 }}>
          <TextInput
            ref={input}
            testID="chat-input"
            value={text}
            onChangeText={changeText}
            onSelectionChange={(e) => (selection.current = e.nativeEvent.selection)}
            onFocus={() => {
              setPlus(false);
              setEmojiOn(false);
              setFocused(true);
            }}
            onBlur={() => setFocused(false)}
            onKeyPress={onKeyPress}
            multiline
            maxLength={2000}
            placeholder={editing ? '' : t(attached ? 'Add a comment (optional)' : 'Say something…')}
            placeholderTextColor={PLACEHOLDER}
            onContentSizeChange={(e) => setInputH(e.nativeEvent.contentSize.height)}
            style={[
              styles.input,
              { color: c.text, backgroundColor: c.card, borderColor: c.border, height: text ? Math.min(140, Math.ceil(inputH) || INPUT_MIN) : INPUT_MIN, paddingRight: 42 },
              // (the browser's own ring round the box while it's being typed in, as on the web app)
              Platform.OS === 'web' && ({ outlineStyle: focused ? 'solid' : 'none', outlineWidth: 2, outlineColor: c.scheme === 'dark' ? '#ffffff' : '#101010', resize: 'none' } as any),
            ]}
          />
          <Pressable testID="chat-emoji" accessibilityLabel={t(emojiOn ? 'Keyboard' : 'Emoji')} onPress={toggleEmoji} style={styles.emojiBtn}>
            <Icon name={emojiOn ? 'keyboard' : 'smile'} size={24} color={emojiOn ? c.primary : c.muted} />
          </Pressable>
          </View>
          )}
          <Pressable testID="chat-send" accessibilityLabel={t('Send')} disabled={sending} onPress={send} style={[styles.round, { backgroundColor: c.primary }]}>
            <Icon name="send" size={20} color={c.onPrimary} />
          </Pressable>
        </View>
        {emojiOn ? <EmojiPanel bottom={8 + insets.bottom} onPick={putEmoji} onBackspace={() => changeText(backspace(text))} /> : null}
        {plus ? (
          <View testID="plus-panel" onLayout={(e) => setPanelW(e.nativeEvent.layout.width)} style={[styles.plusPanel, { borderTopColor: c.border, paddingBottom: 14 + insets.bottom }]}>
            {plusItems.map(([label, icon, run], i) => (
              <Pressable
                key={label}
                testID={`plus-item-${i}`}
                accessibilityRole="button"
                onPress={() => {
                  setPlus(false);
                  run();
                }}
                // (four to a row: grid-template-columns: repeat(4, 1fr), 8 between)
                style={[styles.plusItem, { width: panelW ? (panelW - 8 - 24) / 4 : '22%' }]}>
                {({ pressed }) => (
                  <>
                    <View style={[styles.plusIcon, { backgroundColor: c.surface }]}>
                      <Icon name={icon} size={26} color={c.text} />
                      {pressed ? <Dim radius={16} amount={0.08} /> : null}
                    </View>
                    <T style={{ color: c.text, fontSize: 12, textAlign: 'center' }}>{t(label)}</T>
                  </>
                )}
              </Pressable>
            ))}
          </View>
        ) : null}
      </KeyboardAvoidingView>
      <TalkOverlay state={talk} />
    </View>
  );
}

/** Darker by `amount` (brightness(1 - amount) on the web: the same as black at that opacity over it). */
function Dim({ radius, mine, amount = 0.1 }: { radius?: number; mine?: boolean; amount?: number }) {
  const r = radius != null ? { borderRadius: radius } : mine ? styles.bubbleMine : styles.bubbleTheirs;
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, r, { backgroundColor: `rgba(0,0,0,${amount})` }]} />;
}

// (a textarea of one row: its line, 10 above and below, its border)
const INPUT_MIN = 16 * LH + 22;

/** What waits above the box (.chat-attach): a verse to send, a message being quoted or edited. */
function Waiting({ head, text, onClose, label = 'Cancel', bar }: { head?: string; text: string; onClose: () => void; label?: string; bar: string }) {
  const c = useColors();
  return (
    <View testID="chat-attach" style={[styles.waiting, { backgroundColor: c.surface }]}>
      <View style={{ flex: 1, minWidth: 0, borderLeftWidth: 3, borderLeftColor: bar, paddingLeft: 10 }}>
        {head ? <T style={{ color: c.muted, fontSize: 13, fontWeight: '600' }}>{head}</T> : null}
        <T style={{ color: c.text, fontSize: 15, lineHeight: 22.5, fontFamily: SERIF_WEB }} numberOfLines={2}>{text}</T>
      </View>
      <RoundBtn icon="close" label={label} onPress={onClose} bare style={{ backgroundColor: c.surface }} />
    </View>
  );
}
const SERIF_WEB = Platform.select({ ios: 'Georgia', android: 'serif', default: '"Noto Serif", Georgia, serif' });

/** Words split where they @mention someone in the group (to show those in bold). */
function atParts(text: string, names: string[]) {
  const list = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!list.length) return [{ text, at: false }];
  const re = new RegExp(`@(?:${list.join('|')})`, 'g');
  const out: { text: string; at: boolean }[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push({ text: text.slice(last, m.index), at: false });
    out.push({ text: m[0], at: true });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), at: false });
  return out;
}

/** The group notice: read it; the owner writes or changes it (an empty one takes it away). */
function NoticeSheet({ group, canEdit, onSave, onCancel }: { group: Group; canEdit: boolean; onSave: (n: string) => void; onCancel: () => void }) {
  useLang();
  const c = useColors();
  const [n, setN] = useState(group.notice || '');
  return (
    <>
      <SheetTitle>{t('Group notice')}</SheetTitle>
      {canEdit ? (
        <Field label={t('Notice')} value={n} onChangeText={setN} maxLength={1000} multiline placeholder={t('e.g. We meet Wednesdays at 7pm')} style={{ minHeight: 120, textAlignVertical: 'top' }} />
      ) : group.notice ? (
        <T style={{ color: c.text, fontSize: 16, lineHeight: 24 }}>{group.notice}</T>
      ) : (
        <Muted>{t('No group notice yet. Only the group owner can set one.')}</Muted>
      )}
      {group.noticeAt && group.notice ? <Muted style={{ marginTop: 8 }}>{dayLine(group.noticeAt)}</Muted> : null}
      <SheetActions>
        <TextBtn label={t(canEdit ? 'Cancel' : 'Done')} onPress={onCancel} />
        {canEdit ? <FilledBtn label={t(n.trim() || !group.notice ? 'Post' : 'Remove notice')} onPress={() => onSave(n.trim())} /> : null}
      </SheetActions>
    </>
  );
}

/** Search this chat's history: matching messages, newest first; a tap shows it in the chat. */
function SearchHistory({ api, chatKey, onPick }: { api: <T>(method: string, path: string, body?: any) => Promise<T>; chatKey: string; onPick: (id: number) => void }) {
  useLang();
  const c = useColors();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  useEffect(() => {
    const words = q.trim();
    if (!words) return setHits(null);
    let gone = false;
    const timer = setTimeout(() => {
      api<{ results: SearchHit[] }>('GET', `/api/chat-search?chat=${chatKey}&q=${encodeURIComponent(words)}`)
        .then((r) => !gone && setHits(r.results))
        .catch(() => !gone && setHits([]));
    }, 250);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [q, api, chatKey]);
  const zh = getLang() === 'zh';
  return (
    <>
      <SheetTitle>{t('Search chat history')}</SheetTitle>
      <Field testID="history-search" value={q} onChangeText={setQ} autoFocus placeholder={t('Search')} autoCapitalize="none" autoCorrect={false} />
      {hits && !hits.length ? <Muted style={{ marginTop: 10 }}>{t('Nothing found.')}</Muted> : null}
      <View style={{ marginTop: 6 }}>
        {(hits || []).map((h) => {
          const words = splitQuote(h.message.body).rest.trim() || h.message.file?.name || h.message.ref?.text || '';
          return (
            <Row
              key={h.message.id}
              testID="history-hit"
              onPress={() => onPick(h.message.id)}
              left={<Avatar name={h.message.mine ? (zh ? '我' : 'Me') : displayName(h.message.from) || h.chat.name} size={40} />}
              title={
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <T style={{ flex: 1, color: c.muted, fontSize: 13 }} numberOfLines={1}>{h.message.mine ? (zh ? '我' : 'You') : displayName(h.message.from) || h.chat.name}</T>
                  <T style={{ color: c.muted, fontSize: 12 }}>{dayLine(h.message.createdAt)}</T>
                </View>
              }
              sub={<T style={{ color: c.text, fontSize: 15, marginTop: 2 }} numberOfLines={2}>{words}</T>}
            />
          );
        })}
      </View>
    </>
  );
}

function RenameGroup({ current, onSave, onCancel }: { current: string; onSave: (n: string) => void; onCancel: () => void }) {
  useLang();
  const [n, setN] = useState(current);
  return (
    <>
      <SheetTitle>{t('Rename group')}</SheetTitle>
      <Field label={t('Group name')} value={n} onChangeText={setN} maxLength={40} />
      <SheetActions>
        <TextBtn label={t('Cancel')} onPress={onCancel} />
        <FilledBtn label={t('Save')} onPress={() => onSave(n)} />
      </SheetActions>
    </>
  );
}

/** One message (.chat-line): an avatar and (in groups) the writer's name for others' messages, then its bubble. */
function MessageLine({
  m,
  from,
  group,
  here,
  flash,
  menuOn,
  onLayout,
  onMenu,
  onGoTo,
  readMark,
  atNames,
  onAvatarHold,
}: {
  readMark?: 'Read' | 'Sent' | null;
  atNames?: string[] | null;
  onAvatarHold?: () => void;
  m: Message;
  from: { displayName?: string; username?: string; avatar?: string } | null;
  group: boolean;
  here: string;
  flash: boolean;
  menuOn: boolean;
  onLayout: (y: number, h: number) => void;
  onMenu: (at: { x: number; y: number }, rect: { x: number; y: number; width: number; height: number }) => void;
  onGoTo: (id: number | null, words?: string) => void;
}) {
  const c = useColors();
  const split = useMemo(() => splitQuote(m.body), [m.body]);
  const rest = split.rest.trim();
  const tint = avatarColor(displayName(from), c.scheme);
  const ref = useRef<ViewInstance>(null);
  const [held, setHeld] = useState(false);
  // A picture or video on its own fills the bubble.
  const media = !!m.file && !m.file.expired && !m.deleted && !m.ref && !rest && ['image', 'video'].includes(m.file.kind);
  const menu = (x: number, y: number) =>
    ref.current?.measureInWindow((bx, by, width, height) => onMenu({ x, y }, { x: bx, y: by, width, height }));
  // A video on a phone: its player's own buttons (play, seek, full screen) must get their taps, so the bubble doesn't
  // take touches; its menu opens with a native long-press gesture instead (which lets taps through to the player).
  const nativeVideo = Platform.OS !== 'web' && media && m.file?.kind === 'video';
  const videoHold = useMemo(
    () =>
      Gesture.LongPress()
        .minDuration(500)
        .runOnJS(true)
        .onStart((e) => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          ref.current?.measureInWindow((bx, by, width, height) => onMenu({ x: bx + e.x, y: by + e.y }, { x: bx, y: by, width, height }));
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onMenu],
  );
  const pressable = (
    <Pressable
      ref={ref}
      testID="bubble"
      disabled={nativeVideo}
      onLongPress={(e) => {
        setHeld(true);
        if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); // (navigator.vibrate(10))
        menu(e.nativeEvent.pageX, e.nativeEvent.pageY);
      }}
      onPressOut={() => setHeld(false)}
      delayLongPress={500}
      // (A right click on a computer opens the menu too, where it's clicked.)
      {...(Platform.OS === 'web' ? ({ onContextMenu: (e: any) => (e.preventDefault(), menu(e.nativeEvent.clientX, e.nativeEvent.clientY)) } as any) : {})}
      style={[
        styles.bubble,
        m.mine ? styles.bubbleMine : styles.bubbleTheirs,
        media ? styles.media : { backgroundColor: tint },
        flash && { boxShadow: `0 0 0 3px ${c.primary}` },
        Platform.OS === 'web' && ({ userSelect: 'none', cursor: 'default', transitionProperty: 'box-shadow', transitionDuration: flash ? '0.15s' : '0.7s' } as any),
      ]}>
      {m.deleted ? (
        <T style={[styles.text, { color: c.text, fontStyle: 'italic', opacity: 0.7 }]}>{t('This message was deleted')}</T>
      ) : (
        <>
          {split.fwd ? (
            <Pressable disabled={!(split.fwd.conv === here && split.fwd.id != null)} onPress={() => onGoTo(split.fwd!.id)} style={styles.fwd}>
              <Icon name="forward" size={14} color={c.text} />
              <T style={{ color: c.text, fontSize: 12 }}>{getLang() === 'zh' ? `转发自 ${split.fwd.from}` : `Forwarded from ${split.fwd.from}`}</T>
            </Pressable>
          ) : null}
          {split.quote ? (
            <Pressable onPress={() => onGoTo(split.qid, split.quote.replace(/^[^:]{1,60}:\s*/, ''))} style={styles.quote}>
              <T style={{ color: c.text, fontSize: 13, lineHeight: 18.2 }} numberOfLines={2}>{split.quote}</T>
            </Pressable>
          ) : null}
          {m.ref ? <VerseCard v={m.ref as VerseRef} /> : null}
          {rest ? (
            <T style={[styles.text, { color: c.text }]}>
              {linkParts(split.rest).map((p, i) =>
                p.href ? (
                  <T key={i} style={[styles.text, { color: c.text, textDecorationLine: 'underline' }]} onPress={() => Linking.openURL(p.href!).catch(() => {})}>
                    {p.text}
                  </T>
                ) : atNames ? (
                  atParts(p.text, atNames).map((x, j) => (x.at ? <T key={`${i}-${j}`} style={[styles.text, { color: c.text, fontWeight: '700' }]}>{x.text}</T> : x.text))
                ) : (
                  p.text
                ),
              )}
            </T>
          ) : null}
          {m.file ? <FileView f={m.file} mine={m.mine} anchor={m.id} /> : null}
          {m.file && !m.file.expired && m.file.expiresAt ? <ExpiryLine f={m.file} media={media} align={m.mine ? 'right' : 'left'} /> : null}
          <LinkEmbeds text={m.body} />
          {m.editedAt ? <T style={{ color: c.text, fontSize: 11, opacity: 0.7, alignSelf: 'flex-end', marginTop: -4 }}>{t('Edited')}</T> : null}
        </>
      )}
      {/* (held, or its menu open: a little darker — filter: brightness(.9)) */}
      {held || menuOn ? <Dim radius={media ? 12 : undefined} mine={m.mine} /> : null}
    </Pressable>
  );
  const bubble = nativeVideo ? <GestureDetector gesture={videoHold}>{pressable}</GestureDetector> : pressable;
  return (
    <View
      testID="chat-line"
      {...(m.mine ? ({ dataSet: { mine: '1' } } as any) : {})}
      onLayout={(e) => onLayout(e.nativeEvent.layout.y, e.nativeEvent.layout.height)}
      style={[styles.line, m.mine && styles.lineMine]}>
      {m.mine ? (
        readMark ? (
          <View style={{ alignItems: 'flex-end', gap: 2, flexShrink: 1, minWidth: 0 }}>
            {bubble}
            <T testID="read-mark" style={[styles.readMark, { color: readMark === 'Read' ? c.primary : c.muted, marginTop: 0 }]}>{getLang() === 'zh' ? (readMark === 'Read' ? '已读' : '已发送') : readMark}</T>
          </View>
        ) : (
          bubble
        )
      ) : (
        <>
          {onAvatarHold ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`@${displayName(from)}`} onLongPress={onAvatarHold} delayLongPress={450}>
              <Avatar name={displayName(from) || '?'} size={36} photo={from?.avatar} />
            </Pressable>
          ) : (
            <Avatar name={displayName(from) || '?'} size={36} photo={from?.avatar} />
          )}
          <View style={styles.col}>
            {group ? <T style={{ color: c.muted, fontSize: 12 }}>{from ? displayName(from) : '—'}</T> : null}
            {bubble}
          </View>
        </>
      )}
    </View>
  );
}

// (styles.css .chat-screen, .chat-msgs, .chat-line, .chat-bubble, .chat-bar, .chat-plus-panel, .chat-attach, .note-pick)
const styles = StyleSheet.create({
  screen: { flex: 1, width: '100%', maxWidth: 680, alignSelf: 'center', paddingHorizontal: 16 },
  head: { marginHorizontal: -16, zIndex: 2 },
  list: { paddingVertical: 12, gap: 10 },
  day: { alignSelf: 'center', fontSize: 12, borderRadius: 12, paddingVertical: 3, paddingHorizontal: 12, marginVertical: 4, overflow: 'hidden' },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, maxWidth: '88%', alignSelf: 'flex-start' },
  lineMine: { alignSelf: 'flex-end', justifyContent: 'flex-end' },
  col: { flexShrink: 1, minWidth: 0, gap: 3 },
  bubble: { paddingVertical: 9, paddingHorizontal: 13, gap: 8, minWidth: 0, flexShrink: 1 },
  bubbleMine: { borderTopLeftRadius: 16, borderTopRightRadius: 4, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
  bubbleTheirs: { borderTopLeftRadius: 4, borderTopRightRadius: 16, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
  media: { paddingVertical: 0, paddingHorizontal: 0, backgroundColor: 'transparent', overflow: 'hidden', borderRadius: 12 },
  text: { fontSize: 16, lineHeight: 24 },
  fwd: { flexDirection: 'row', alignItems: 'center', gap: 6, opacity: 0.8, marginBottom: 4 },
  quote: { paddingVertical: 4, paddingHorizontal: 8, borderRadius: 6, backgroundColor: 'rgba(127,127,127,0.16)', opacity: 0.85 },
  down: { position: 'absolute', right: 4, width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 14px rgba(0,0,0,0.3)', zIndex: 2 },
  waiting: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, borderRadius: 14, paddingTop: 8, paddingBottom: 8, paddingLeft: 12, paddingRight: 6, marginTop: 6 },
  upload: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, paddingVertical: 6, paddingLeft: 12, paddingRight: 6, marginTop: 6 },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  bar: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingTop: 8, borderTopWidth: 1 },
  side: { width: 32, height: 44, alignItems: 'center', justifyContent: 'center', marginHorizontal: -2 },
  emojiBtn: { position: 'absolute', right: 4, bottom: 0, width: 38, height: INPUT_MIN, alignItems: 'center', justifyContent: 'center' },
  notice: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12, marginTop: 6 },
  olderBtn: { alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 12 },
  system: { alignSelf: 'center', maxWidth: '85%', paddingVertical: 2 },
  atIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  readMark: { fontSize: 11, alignSelf: 'flex-end', marginTop: -6 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, borderWidth: 1, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, fontSize: 16, lineHeight: 16 * LH, fontFamily: FONT },
  plusPanel: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14, columnGap: 8, paddingTop: 14, paddingHorizontal: 4, borderTopWidth: 1 },
  plusItem: { alignItems: 'center', gap: 6 },
  plusIcon: { width: 58, height: 58, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  notePick: { gap: 4, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12 },
});
