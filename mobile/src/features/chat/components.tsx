// Chat's building blocks, as the old web app draws them: the rows of chats and people (.chat-row), and the sheets for
// choosing chats and friends (new group, add members, add a friend, forward / share to), and the actions sheet.
import { useState, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import type { Api } from '../../lib/api';
import { t, useLang } from '../../lib/i18n';
import type { FriendsPayload } from '../../state/AppState';
import { useColors } from '../../theme';
import { displayName } from './format';
import { Muted, SectionLabel, SheetActions, SheetTitle, openSheet } from './overlay';
import { setFriends, toast } from './store';
import type { ChatSummary, Group } from './types';
import { Avatar, FONT, Field, FilledBtn, LH, T, TextBtn, Icon, type IconName, PLACEHOLDER } from './ui';

export { Avatar } from './ui';
export const chatAvatar = (x: ChatSummary) => (x.kind === 'group' ? <Avatar name={x.name} group photo={x.avatar} faces={x.faces} /> : <Avatar name={displayName(x.user)} photo={x.user.avatar} />);

/** .chat-row: avatar, name (and what's under it), and what's at its right. */
export function Row({ left, title, sub, right, onPress, onLongPress, shaded, testID }: { left?: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode; onPress?: () => void; onLongPress?: () => void; shaded?: boolean; testID?: string }) {
  const c = useColors();
  const body = (
    <>
      {left}
      <View style={{ flex: 1, minWidth: 0 }}>
        {typeof title === 'string' ? <T style={[styles.name, { color: c.text }]} numberOfLines={1}>{title}</T> : title}
        {sub != null && sub !== '' ? typeof sub === 'string' ? <T style={[styles.last, { color: c.muted }]} numberOfLines={1}>{sub}</T> : sub : null}
      </View>
      {right}
    </>
  );
  // (shaded: a pinned chat, as WeChat shades them; long press or right click: its menu)
  const style = [styles.row, { borderBottomColor: c.border }, shaded && { backgroundColor: c.surface, marginHorizontal: -16, paddingHorizontal: 18 }];
  return onPress ? (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={450}
      {...(Platform.OS === 'web' && onLongPress ? ({ onContextMenu: (e: any) => (e.preventDefault(), onLongPress()) } as any) : {})}
      style={style}>
      {body}
    </Pressable>
  ) : (
    <View testID={testID} style={style}>{body}</View>
  );
}

/** Choose a chat (to share a verse, or forward a message): withNote, a box above the list for words to send with it. */
export function chooseChat({ title, label, chats, withNote, onPick }: { title: string; label?: string; chats: ChatSummary[]; withNote?: boolean; onPick: (x: ChatSummary, note: string) => void }) {
  openSheet((close) => <ChooseChat title={title} chats={chats} withNote={withNote} onPick={(x, n) => { close(); onPick(x, n); }} />, { label: label || title });
}
function ChooseChat({ title, chats, withNote, onPick }: { title: string; chats: ChatSummary[]; withNote?: boolean; onPick: (x: ChatSummary, note: string) => void }) {
  useLang();
  const c = useColors();
  const [note, setNote] = useState('');
  return (
    <>
      <SheetTitle>{title}</SheetTitle>
      {withNote ? (
        // (.field: 14 under it, and the line the box sits on — the box is inline on the web — adds 6)
        <View style={{ marginBottom: 20.2 }}>
          <TextInput
            value={note}
            onChangeText={setNote}
            multiline
            numberOfLines={2}
            maxLength={4000}
            placeholder={t('Add a message (optional)')}
            placeholderTextColor={PLACEHOLDER}
            style={[styles.note, { color: c.text, borderColor: c.border, backgroundColor: c.surface }, Platform.OS === 'web' && ({ outlineStyle: 'none', resize: 'vertical' } as any)]}
          />
        </View>
      ) : null}
      {chats.length ? (
        chats.map((x) => <Row key={`${x.kind}-${x.id}`} left={chatAvatar(x)} title={x.name} onPress={() => onPick(x, note.trim())} />)
      ) : (
        <Muted>{t('No chats yet. Add a friend in Chat first.')}</Muted>
      )}
    </>
  );
}

/** A tick box (the web app's checkbox, in the primary colour). */
export function Check({ on }: { on: boolean }) {
  const c = useColors();
  return (
    // (the browser's own checkbox, as the web app shows it: accent-color is the primary colour)
    <View style={[styles.check, on ? { backgroundColor: c.primary, borderColor: c.primary } : c.scheme === 'dark' ? { borderColor: '#858585', backgroundColor: '#3b3b3b' } : { borderColor: '#767676', backgroundColor: '#ffffff' }]}>
      {on ? <Icon name="check" size={18} strokeWidth={3} color={c.onPrimary} /> : null}
    </View>
  );
}

/** Choosing friends: for a new group (with its name), or to add to a group. */
export function groupMembersSheet({ api, friends, group, onDone }: { api: Api; friends: FriendsPayload | null; group?: Group | null; onDone: (g: Group) => void }) {
  const label = group ? 'Add members' : 'New group chat';
  openSheet((close) => <GroupMembers api={api} friends={friends} group={group} onDone={(g) => { close(); onDone(g); }} onCancel={close} />, { label });
}
function GroupMembers({ api, friends, group, onDone, onCancel }: { api: Api; friends: FriendsPayload | null; group?: Group | null; onDone: (g: Group) => void; onCancel: () => void }) {
  useLang();
  const [name, setName] = useState('');
  const [picks, setPicks] = useState<Set<number>>(new Set());
  const list = (friends?.friends || []).filter((u) => !group?.members.some((m) => m.id === u.id));
  const create = async () => {
    try {
      const r = group
        ? await api<{ group: Group }>('POST', `/api/groups/${group.id}/members`, { members: [...picks] })
        : await api<{ group: Group }>('POST', '/api/groups', { name, members: [...picks] });
      onDone(r.group);
    } catch (e: any) {
      toast(t(e?.message || 'Something went wrong.'));
    }
  };
  return (
    <>
      <SheetTitle>{t(group ? 'Add members' : 'New group chat')}</SheetTitle>
      {group ? null : <Field label={t('Group name')} value={name} onChangeText={setName} maxLength={40} placeholder="e.g. 周三查经小组" autoCapitalize="sentences" />}
      <SectionLabel first={!!group} afterField={!group}>{t('Friends')}</SectionLabel>
      {list.length ? (
        list.map((u) => {
          const on = picks.has(u.id);
          const toggle = () =>
            setPicks((s) => {
              const n = new Set(s);
              if (on) n.delete(u.id);
              else n.add(u.id);
              return n;
            });
          return <Row key={u.id} left={<Avatar name={displayName(u)} photo={u.avatar} />} title={displayName(u)} sub={`@${u.username}`} onPress={toggle} right={<Check on={on} />} />;
        })
      ) : (
        <Muted>{t(group ? 'All your friends are already in this group.' : 'Add friends first, then start a group with them.')}</Muted>
      )}
      <SheetActions>
        <TextBtn label={t('Cancel')} onPress={onCancel} />
        <FilledBtn label={t(group ? 'Add' : 'Create')} onPress={create} />
      </SheetActions>
    </>
  );
}

/** Add a friend by their username. */
export function addFriendSheet({ api, onDone }: { api: Api; onDone: () => void }) {
  openSheet((close) => <AddFriend api={api} onCancel={close} onDone={() => { close(); onDone(); }} />, { label: 'Add a friend' });
}
function AddFriend({ api, onDone, onCancel }: { api: Api; onDone: () => void; onCancel: () => void }) {
  useLang();
  const c = useColors();
  const [username, setUsername] = useState('');
  const [error, setError] = useState('');
  const send = async () => {
    try {
      const f = await api<FriendsPayload>('POST', '/api/friends/requests', { username });
      setFriends(f);
      const name = username.trim().replace(/^@/, '').toLowerCase();
      onDone();
      toast(f.friends.some((u) => u.username.toLowerCase() === name) ? 'You are now friends' : 'Request sent');
    } catch (e: any) {
      setError(t(e?.status === 0 ? "You're offline." : e?.message || 'Something went wrong.'));
    }
  };
  return (
    <>
      <SheetTitle>{t('Add a friend')}</SheetTitle>
      <Field label={t('Their username')} value={username} onChangeText={setUsername} placeholder="username" autoFocus autoCapitalize="none" autoCorrect={false} spellCheck={false} onSubmitEditing={send} />
      {/* (p.error: 16 under it; when empty, that 16 takes in the field's 14) */}
      {error ? <T style={{ color: c.danger, marginBottom: 16 }}>{error}</T> : <View style={{ height: 2 }} />}
      <SheetActions>
        <TextBtn label={t('Cancel')} onPress={onCancel} />
        <FilledBtn label={t('Send request')} onPress={send} />
      </SheetActions>
    </>
  );
}

/** A list of actions in a sheet (.option-row): a title, then a row for each. */
export type SheetItem = { label: string; icon: IconName; run: () => void; danger?: boolean };
export function menuSheet(title: string | null, items: SheetItem[]) {
  openSheet(
    (close) => (
      <>
        {title ? <SheetTitle>{title}</SheetTitle> : null}
        <OptionRows items={items} close={close} />
      </>
    ),
    { label: title || 'Options' },
  );
}
function OptionRows({ items, close }: { items: SheetItem[]; close: () => void }) {
  const c = useColors();
  useLang();
  return (
    <View style={{ marginBottom: 4 }}>
      {items.map((it, i) => (
        <Pressable
          key={i}
          accessibilityRole="button"
          onPress={() => {
            close();
            it.run();
          }}
          style={({ pressed }) => [styles.option, pressed && { backgroundColor: c.surface }]}>
          <Icon name={it.icon} size={22} color={it.danger ? c.danger : c.primary} />
          <T style={{ color: it.danger ? c.danger : c.text }}>{t(it.label)}</T>
        </Pressable>
      ))}
    </View>
  );
}

export const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 2, borderBottomWidth: 1 },
  name: { fontSize: 17, fontWeight: '600' },
  last: { fontSize: 14, marginTop: 3 },
  note: { borderWidth: 1, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, fontSize: 17, lineHeight: 17 * LH, fontFamily: FONT, minHeight: 120, textAlignVertical: 'top' }, // (.field textarea: at least 120 high)
  check: { width: 22, height: 22, borderRadius: 3, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingHorizontal: 4, borderRadius: 10 },
});
