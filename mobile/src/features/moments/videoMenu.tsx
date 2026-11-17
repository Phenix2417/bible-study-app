// Holding a video in Moments: WeChat's options — Forward To (recent chats, one tap sends it), Send to Chat (choose
// any chat), Save Video, Cancel. A panel with nothing to type in (those show fine on Android).
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { chooseChat } from '../chat/components';
import { chatFileUrl } from '../chat/content';
import { displayName } from '../chat/format';
import { openSheet } from '../chat/overlay';
import { saveFile } from '../chat/platform/save';
import { refreshChats, sendToChat, toast } from '../chat/store';
import type { ChatFile, ChatSummary } from '../chat/types';
import { Avatar, Icon, T } from '../chat/ui';
import type { IconName } from '../../components/icons';
import { getLang, t, useLang } from '../../lib/i18n';
import type { Api } from '../../lib/api';
import { useColors } from '../../theme';

const zh = () => getLang() === 'zh';

export function videoMenu(api: Api, server: string, f: ChatFile) {
  openSheet((close) => <VideoMenu api={api} server={server} f={f} close={close} />, { label: 'Video' });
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
  h: { fontSize: 17, fontWeight: '600', marginBottom: 12 },
  cell: { width: 76, alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  tile: { width: 60, height: 60, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 12, textAlign: 'center' },
  line: { height: StyleSheet.hairlineWidth, marginVertical: 14 },
  row: { flexDirection: 'row', gap: 4, marginHorizontal: -4 },
  cancel: { alignItems: 'center', paddingVertical: 14, marginTop: 16, borderTopWidth: StyleSheet.hairlineWidth },
});
