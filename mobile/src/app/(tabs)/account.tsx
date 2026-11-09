import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, Card, ErrorText, Field, Segmented } from '../../components/ui';
import { setLang, t, useLang } from '../../lib/i18n';
import { useApp, type User } from '../../state/AppState';
import { useColors } from '../../theme';

export default function Account() {
  const c = useColors();
  const { user, server, api, updateUser, signOut, prefs, setPrefs } = useApp();
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');

  const saveName = async () => {
    setError('');
    setSaved('');
    try {
      const r = await api<{ user: User }>('PUT', '/api/me', { displayName: displayName.trim() });
      updateUser({ id: r.user.id, username: r.user.username, displayName: r.user.displayName });
      setSaved('Saved.');
    } catch (e: any) {
      setError(e?.message || "Couldn't save.");
    }
  };

  const size = prefs.fontSize;
  const lang = useLang();
  return (
    <ScrollView style={{ backgroundColor: c.background }} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <Card>
        <Text style={[styles.heading, { color: c.text }]}>{user?.displayName}</Text>
        <Text style={{ color: c.muted }}>@{user?.username}</Text>
        <Field label="Display name" value={displayName} onChangeText={setDisplayName} autoCapitalize="words" />
        <Button label="Save name" variant="outline" onPress={saveName} disabled={!displayName.trim() || displayName === user?.displayName} />
        {saved ? <Text style={{ color: c.muted }}>{saved}</Text> : null}
        <ErrorText>{error}</ErrorText>
      </Card>

      <Card>
        <Text style={[styles.heading, { color: c.text }]}>{t('Text size')}</Text>
        <View style={styles.row}>
          <Button label="A−" variant="outline" onPress={() => setPrefs({ fontSize: Math.max(13, size - 1) })} disabled={size <= 13} />
          <Text style={{ color: c.text, fontSize: size, flex: 1, textAlign: 'center' }}>In the beginning</Text>
          <Button label="A+" variant="outline" onPress={() => setPrefs({ fontSize: Math.min(30, size + 1) })} disabled={size >= 30} />
        </View>
      </Card>

      <Card>
        <Text style={[styles.heading, { color: c.text }]}>{t('Language')}</Text>
        <Segmented value={lang} onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'zh', label: '简体中文' }]} />
      </Card>

      <Card>
        <Text style={[styles.heading, { color: c.text }]}>Server</Text>
        <Text style={{ color: c.muted }} selectable>
          {server}
        </Text>
        <Button label={t('Sign out')} variant="danger" onPress={signOut} />
      </Card>

      <Text style={[styles.foot, { color: c.muted }]}>
        Chat, the dictionary, commentaries and the book shelf are still in the web app for now.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 16, paddingBottom: 40 },
  heading: { fontSize: 18, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  foot: { fontSize: 13, textAlign: 'center' },
});
