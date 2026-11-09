// Chat's building blocks: round avatars, rows, and the sheets for choosing chats and friends (new group, add members,
// add a friend, forward / share to).
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { Button, ErrorText, Field } from '../../components/ui';
import type { Api } from '../../lib/api';
import { t, useLang } from '../../lib/i18n';
import type { FriendsPayload } from '../../state/AppState';
import { useColors } from '../../theme';
import { avatarColor, displayName } from './format';
import { Muted, SheetTitle, openSheet } from './overlay';
import { setFriends, toast } from './store';
import type { ChatSummary, Group } from './types';

/** A round avatar: the person's first letter on a soft colour (always the same for the same name), or a group icon. */
export function Avatar({ name, group, size = 44 }: { name: string; group?: boolean; size?: number }) {
  const c = useColors();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: avatarColor(name || '?', c.scheme), alignItems: 'center', justifyContent: 'center' }}>
      {group ? (
        <Ionicons name="people" size={size * 0.5} color={c.text} />
      ) : (
        <Text style={{ color: c.text, fontSize: size * 0.42, fontWeight: '700' }}>{([...(name || '?')][0] || '?').toUpperCase()}</Text>
      )}
    </View>
  );
}
export const chatAvatar = (x: ChatSummary, size?: number) => (x.kind === 'group' ? <Avatar name={x.name} group size={size} /> : <Avatar name={displayName(x.user)} size={size} />);

export function Row({ left, title, sub, right, onPress }: { left?: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode; onPress?: () => void }) {
  const c = useColors();
  const body = (
    <>
      {left}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        {typeof title === 'string' ? <Text style={[styles.rowTitle, { color: c.text }]} numberOfLines={1}>{title}</Text> : title}
        {sub ? typeof sub === 'string' ? <Text style={{ color: c.muted, fontSize: 14 }} numberOfLines={1}>{sub}</Text> : sub : null}
      </View>
      {right}
    </>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: c.surface }]}>
      {body}
    </Pressable>
  ) : (
    <View style={styles.row}>{body}</View>
  );
}

/** Choose a chat (to share a verse, or forward a message): note is a text field above the list (forwarding). */
export function chooseChat({ title, chats, withNote, onPick }: { title: string; chats: ChatSummary[]; withNote?: boolean; onPick: (x: ChatSummary, note: string) => void }) {
  openSheet((close) => <ChooseChat title={title} chats={chats} withNote={withNote} onPick={(x, n) => { close(); onPick(x, n); }} />);
}
function ChooseChat({ title, chats, withNote, onPick }: { title: string; chats: ChatSummary[]; withNote?: boolean; onPick: (x: ChatSummary, note: string) => void }) {
  useLang();
  const c = useColors();
  const [note, setNote] = useState('');
  return (
    <>
      <SheetTitle>{title}</SheetTitle>
      {withNote ? (
        <TextInput
          value={note}
          onChangeText={setNote}
          multiline
          maxLength={4000}
          placeholder={t('Add a message (optional)')}
          placeholderTextColor={c.muted}
          style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.card }]}
        />
      ) : null}
      {chats.length ? (
        chats.map((x) => <Row key={`${x.kind}-${x.id}`} left={chatAvatar(x, 38)} title={x.name} onPress={() => onPick(x, note.trim())} />)
      ) : (
        <Muted>{t('No chats yet. Add a friend in Chat first.')}</Muted>
      )}
    </>
  );
}

/** Choosing friends: for a new group (with its name), or to add to a group. */
export function groupMembersSheet({ api, friends, group, onDone }: { api: Api; friends: FriendsPayload | null; group?: Group | null; onDone: (g: Group) => void }) {
  openSheet((close) => <GroupMembers api={api} friends={friends} group={group} onDone={(g) => { close(); onDone(g); }} onCancel={close} />);
}
function GroupMembers({ api, friends, group, onDone, onCancel }: { api: Api; friends: FriendsPayload | null; group?: Group | null; onDone: (g: Group) => void; onCancel: () => void }) {
  useLang();
  const c = useColors();
  const [name, setName] = useState('');
  const [picks, setPicks] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const list = (friends?.friends || []).filter((u) => !group?.members.some((m) => m.id === u.id));
  const create = async () => {
    setBusy(true);
    setError('');
    try {
      const r = group
        ? await api<{ group: Group }>('POST', `/api/groups/${group.id}/members`, { members: [...picks] })
        : await api<{ group: Group }>('POST', '/api/groups', { name, members: [...picks] });
      onDone(r.group);
    } catch (e: any) {
      setError(t(e?.message || 'Something went wrong.'));
    }
    setBusy(false);
  };
  return (
    <>
      <SheetTitle>{t(group ? 'Add members' : 'New group chat')}</SheetTitle>
      {group ? null : <Field label={t('Group name')} value={name} onChangeText={setName} maxLength={40} placeholder={t('e.g. 周三查经小组')} autoCapitalize="sentences" />}
      <Text style={[styles.section, { color: c.muted }]}>{t('Friends')}</Text>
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
          return (
            <Row
              key={u.id}
              left={<Avatar name={displayName(u)} size={38} />}
              title={displayName(u)}
              sub={`@${u.username}`}
              onPress={toggle}
              right={<Ionicons name={on ? 'checkbox' : 'square-outline'} size={24} color={on ? c.primary : c.muted} />}
            />
          );
        })
      ) : (
        <Muted>{t(group ? 'All your friends are already in this group.' : 'Add friends first, then start a group with them.')}</Muted>
      )}
      <ErrorText>{error}</ErrorText>
      <View style={styles.actions}>
        <View style={{ flex: 1 }} />
        <Button label={t('Cancel')} variant="plain" onPress={onCancel} />
        <Button label={t(group ? 'Add' : 'Create')} onPress={create} busy={busy} disabled={group ? !picks.size : !name.trim()} />
      </View>
    </>
  );
}

/** Add a friend by their username. */
export function addFriendSheet({ api, onDone }: { api: Api; onDone: () => void }) {
  openSheet((close) => <AddFriend api={api} onCancel={close} onDone={() => { close(); onDone(); }} />);
}
function AddFriend({ api, onDone, onCancel }: { api: Api; onDone: () => void; onCancel: () => void }) {
  useLang();
  const [username, setUsername] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!username.trim()) return;
    setBusy(true);
    setError('');
    try {
      const f = await api<FriendsPayload>('POST', '/api/friends/requests', { username });
      setFriends(f);
      const name = username.trim().replace(/^@/, '').toLowerCase();
      toast(f.friends.some((u) => u.username.toLowerCase() === name) ? 'You are now friends' : 'Request sent');
      onDone();
    } catch (e: any) {
      setError(t(e?.status === 0 ? "You're offline." : e?.message || 'Something went wrong.'));
    }
    setBusy(false);
  };
  return (
    <>
      <SheetTitle>{t('Add a friend')}</SheetTitle>
      <Field label={t('Their username')} value={username} onChangeText={setUsername} placeholder="username" autoFocus onSubmitEditing={send} />
      <ErrorText>{error}</ErrorText>
      <View style={styles.actions}>
        <View style={{ flex: 1 }} />
        <Button label={t('Cancel')} variant="plain" onPress={onCancel} />
        <Button label={t('Send request')} onPress={send} busy={busy} disabled={!username.trim()} />
      </View>
    </>
  );
}

/** A menu of actions (the web app's ⋯ menus): a list in a sheet. A toggle shows a switch. */
export type MenuItem = { label: string; icon?: React.ComponentProps<typeof Ionicons>['name']; danger?: boolean; run?: () => void; toggle?: { value: boolean; set: (v: boolean) => void } };
export function menuSheet(title: string | null, items: MenuItem[]) {
  openSheet((close) => <Menu title={title} items={items} close={close} />);
}
function Menu({ title, items, close }: { title: string | null; items: MenuItem[]; close: () => void }) {
  useLang();
  const c = useColors();
  const [toggles, setToggles] = useState(items.map((it) => it.toggle?.value ?? false));
  return (
    <>
      {title ? <SheetTitle>{title}</SheetTitle> : null}
      {items.map((it, i) => (
        <Pressable
          key={i}
          accessibilityRole={it.toggle ? 'switch' : 'button'}
          onPress={() => {
            if (it.toggle) {
              const v = !toggles[i];
              setToggles((s) => s.map((x, j) => (j === i ? v : x)));
              it.toggle.set(v);
            } else {
              close();
              it.run?.();
            }
          }}
          style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: c.surface }]}>
          {it.icon ? <Ionicons name={it.icon} size={22} color={it.danger ? c.danger : c.text} /> : null}
          <Text style={{ flex: 1, color: it.danger ? c.danger : c.text, fontSize: 16 }}>{t(it.label)}</Text>
          {it.toggle ? (
            // (The row is what's pressed: the switch only shows the state.)
            <View pointerEvents="none">
              <Switch value={toggles[i]} trackColor={{ true: c.primary }} />
            </View>
          ) : null}
        </Pressable>
      ))}
    </>
  );
}

export const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 4, borderRadius: 12 },
  rowTitle: { fontSize: 16, fontWeight: '600' },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, minHeight: 60, textAlignVertical: 'top' },
  section: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase', marginTop: 4 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13, paddingHorizontal: 6, borderRadius: 10 },
});
