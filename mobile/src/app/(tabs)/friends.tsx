import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { Button, Card, ErrorText, Field } from '../../components/ui';
import { useApp, type FriendsPayload, type User } from '../../state/AppState';
import { useColors } from '../../theme';

export default function Friends() {
  const c = useColors();
  const { api, refreshNotes } = useApp();
  const [data, setData] = useState<FriendsPayload | null>(null);
  const [username, setUsername] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(() => api<FriendsPayload>('GET', '/api/friends').then(setData), [api]);
  useFocusEffect(
    useCallback(() => {
      load().catch((e) => setError(e?.message));
    }, [load]),
  );

  // Every change returns the new friends list.
  const act = async (method: string, path: string, body?: unknown) => {
    setError('');
    try {
      setData(await api<FriendsPayload>(method, path, body));
      refreshNotes().catch(() => {});
    } catch (e: any) {
      setError(e?.message || 'Something went wrong.');
    }
  };

  const add = async () => {
    setBusy(true);
    await act('POST', '/api/friends/requests', { username: username.trim() });
    setUsername('');
    setBusy(false);
  };

  const name = (u: User) => (
    <View style={{ flex: 1 }}>
      <Text style={[styles.name, { color: c.text }]}>{u.displayName}</Text>
      <Text style={{ color: c.muted }}>@{u.username}</Text>
    </View>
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
            await load().catch(() => {});
            setRefreshing(false);
          }}
        />
      }>
      <Card>
        <Field label="Add a friend by username" value={username} onChangeText={setUsername} placeholder="username" onSubmitEditing={add} />
        <Button label="Send request" onPress={add} busy={busy} disabled={!username.trim()} />
        <ErrorText>{error}</ErrorText>
      </Card>

      {data?.incoming.length ? (
        <Section title="Requests">
          {data.incoming.map((u) => (
            <Card key={u.id} style={styles.row}>
              {name(u)}
              <Button label="Accept" onPress={() => act('POST', `/api/friends/${u.id}/accept`)} />
              <Button label="Decline" variant="plain" onPress={() => act('DELETE', `/api/friends/${u.id}`)} />
            </Card>
          ))}
        </Section>
      ) : null}

      <Section title={`Friends${data ? ` (${data.friends.length})` : ''}`}>
        {data && !data.friends.length ? <Text style={{ color: c.muted }}>No friends yet. Add someone by their username above.</Text> : null}
        {data?.friends.map((f) => (
          <Card key={f.id} style={{ gap: 12 }}>
            <View style={styles.row}>
              {name(f)}
              <Button label="Remove" variant="plain" onPress={() => act('DELETE', `/api/friends/${f.id}`)} />
            </View>
            <View style={styles.row}>
              <Text style={{ color: c.text, flex: 1 }}>Share my notes with {f.displayName}</Text>
              <Switch value={f.sharing} onValueChange={(on) => act('PUT', `/api/friends/${f.id}/sharing`, { enabled: on })} trackColor={{ true: c.primary }} />
            </View>
            <Text style={{ color: c.muted, fontSize: 13 }}>
              {f.sharesWithMe ? `${f.displayName} shares their notes with you.` : `${f.displayName} doesn't share their notes with you.`}
            </Text>
          </Card>
        ))}
      </Section>

      {data?.outgoing.length ? (
        <Section title="Waiting for them to accept">
          {data.outgoing.map((u) => (
            <Card key={u.id} style={styles.row}>
              {name(u)}
              <Button label="Cancel" variant="plain" onPress={() => act('DELETE', `/api/friends/${u.id}`)} />
            </Card>
          ))}
        </Section>
      ) : null}
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const c = useColors();
  return (
    <View style={{ gap: 10 }}>
      <Text style={[styles.section, { color: c.muted }]}>{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 20, paddingBottom: 40 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { fontSize: 16, fontWeight: '600' },
  section: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase' },
});
