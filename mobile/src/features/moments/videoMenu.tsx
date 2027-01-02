// Holding a video in Moments (in the feed or full screen): WeChat's options — Forward To (recent chats, one tap sends
// it), Send to Chat (choose any chat), Save Video, Cancel. Drawn inside the screen (`VideoMenuLayer`, put in the
// Moments tab and the full-screen video page), not in a pop-up window: those didn't show on the owner's Android phone.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { chooseChat } from '../chat/components';
import { chatFileUrl } from '../chat/content';
import { displayName } from '../chat/format';
import { saveFile } from '../chat/platform/save';
import { refreshChats, sendToChat, toast } from '../chat/store';
import type { ChatFile, ChatSummary } from '../chat/types';
import { Avatar, Icon, T } from '../chat/ui';
import type { IconName } from '../../components/icons';
import { useScreenBack } from '../../lib/back';
import { getLang, t, useLang } from '../../lib/i18n';
import type { Api } from '../../lib/api';
import { useColors } from '../../theme';

const zh = () => getLang() === 'zh';

// The video whose options are open (one at a time), for whichever VideoMenuLayer is on screen.
let open: { api: Api; server: string; f: ChatFile } | null = null;
const subs = new Set<() => void>();
const setOpen = (v: typeof open) => { open = v; subs.forEach((f) => f()); };
export function videoMenu(api: Api, server: string, f: ChatFile) { setOpen({ api, server, f }); }

/** Where the options show: over the screen it's put in, sliding up from the bottom over a dimmed backdrop. */
export function VideoMenuLayer() {
  const cur = useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => open, () => open);
  useEffect(() => () => setOpen(null), []);
  return cur ? <Layer key={cur.f.id} {...cur} /> : null;
}

function Layer({ api, server, f }: { api: Api; server: string; f: ChatFile }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const show = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(show, { toValue: 1, duration: 200, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }, [show]);
  const close = () => Animated.timing(show, { toValue: 0, duration: 160, useNativeDriver: true }).start(() => setOpen(null));
  useScreenBack(close);
  return (
    <View style={StyleSheet.absoluteFill} testID="video-menu-layer">
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.45)', opacity: show }]}>
        <Pressable style={{ flex: 1 }} onPress={close} accessibilityLabel="Close" />
      </Animated.View>
      <Animated.View style={[styles.panel, { backgroundColor: c.card, paddingBottom: 8 + insets.bottom, transform: [{ translateY: show.interpolate({ inputRange: [0, 1], outputRange: [400, 0] }) }] }]}>
        <VideoMenu api={api} server={server} f={f} close={close} />
      </Animated.View>
    </View>
  );
}

function VideoMenu({ api, server, f, close }: { api: Api; server: string; f: ChatFile; close: () => void }) {
  useLang();
  const c = useColors();
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  useEffect(() => { refreshChats(api).then((r) => setChats(r?.chats || [])).catch(() => setChats([])); }, [api]);
  const send = async (x: ChatSummary) => {
    const sent = await sendToChat(api, x, { body: '', file: { id: f.id } });
    if (sent) toast(zh() ? `已发送给 ${x.name}` : `Sent to ${x.name}`);
  };
  const recent = (chats || []).slice(0, 12); // (as the chat list orders them: pinned, then latest)
  const action = (icon: IconName, label: string, run: () => void, testID: string) => (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={t(label)} onPress={run} style={styles.cell}>
      <View style={[styles.tile, { backgroundColor: c.surface }]}><Icon name={icon} size={28} color={c.primary} /></View>
      <T style={[styles.label, { color: c.text }]} numberOfLines={2}>{t(label)}</T>
    </Pressable>
  );
  return (
    <View testID="video-menu">
      <T style={[styles.h, { color: c.text }]}>{t('Forward to')}</T>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 4, paddingRight: 8 }} style={{ marginHorizontal: -4 }}>
        {recent.map((x) => (
          <Pressable key={`${x.kind}${x.id}`} testID="video-forward-chat" accessibilityRole="button" accessibilityLabel={x.name}
            onPress={() => { close(); send(x); }} style={styles.cell}>
            {x.kind === 'group' ? <Avatar name={x.name} group size={60} photo={x.avatar} faces={x.faces} /> : <Avatar name={displayName(x.user)} size={60} photo={x.user.avatar} />}
            <T style={[styles.label, { color: c.text }]} numberOfLines={2}>{x.name}</T>
          </Pressable>
        ))}
        {chats && !recent.length ? <T style={{ color: c.muted, fontSize: 14, paddingVertical: 20, paddingHorizontal: 4 }}>{t('No chats yet')}</T> : null}
      </ScrollView>
      <View style={[styles.line, { backgroundColor: c.border }]} />
      <View style={styles.row}>
        {action('forward', 'Send to Chat', () => {
          close();
          chooseChat({ title: t('Forward to'), chats: chats || [], onPick: (x) => send(x) });
        }, 'video-send-to-chat')}
        {action('download', 'Save Video', () => { close(); saveFile(chatFileUrl(server, f), f.name || 'video.mp4'); }, 'video-save')}
      </View>
      <Pressable testID="video-menu-cancel" accessibilityRole="button" onPress={close} style={[styles.cancel, { borderTopColor: c.border }]}>
        <T style={{ color: c.primary, fontSize: 17 }}>{t('Cancel')}</T>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 14, borderTopRightRadius: 14, paddingTop: 18, paddingHorizontal: 16 },
  h: { fontSize: 17, fontWeight: '600', marginBottom: 12 },
  cell: { width: 76, alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  tile: { width: 60, height: 60, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 12, textAlign: 'center' },
  line: { height: StyleSheet.hairlineWidth, marginVertical: 14 },
  row: { flexDirection: 'row', gap: 4, marginHorizontal: -4 },
  cancel: { alignItems: 'center', paddingVertical: 14, marginTop: 16, borderTopWidth: StyleSheet.hairlineWidth },
});
