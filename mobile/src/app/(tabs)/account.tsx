// The account and the settings kept with it (as the web app's Account sheet and the Read ⋯ menu): display name and
// @username, text size, friends' notes in the reader, the interface language, the server, the app's version.
import { useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { appVersion, reloadApp, TextSize } from '../../components/settings';
import { Button, Card, ErrorText, Field, Segmented } from '../../components/ui';
import { setLang, t, useLang } from '../../lib/i18n';
import { useApp, type User } from '../../state/AppState';
import { useColors, SERIF } from '../../theme';

export default function Account() {
  const c = useColors();
  const nav = useNavigation();
  const app = useApp();
  const { user, server, api, updateUser, signOut, prefs } = app;
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');
  const lang = useLang();
  useEffect(() => nav.setOptions({ title: t('Account') }), [nav, lang]);
  useEffect(() => setDisplayName(user?.displayName || ''), [user?.displayName]);

  const saveName = async () => {
    setError('');
    setSaved('');
    try {
      const r = await api<{ user: User }>('PUT', '/api/me', { displayName: displayName.trim() });
      updateUser({ id: r.user.id, username: r.user.username, displayName: r.user.displayName });
      setSaved(t('Saved.'));
    } catch (e: any) {
      setError(t(e?.message || "Couldn't save."));
    }
  };

  return (
    <ScrollView style={{ backgroundColor: c.background }} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <Card>
        {/* Display names can be in any language; @username is the handle friends add you by. */}
        <Text style={[styles.heading, { color: c.text }]}>{user?.displayName || user?.username}</Text>
        <Text style={{ color: c.muted }}>@{user?.username}</Text>
        <Field label="Display name" value={displayName} onChangeText={setDisplayName} autoCapitalize="words" maxLength={40} />
        <Button label="Save name" variant="outline" onPress={saveName} disabled={!displayName.trim() || displayName === user?.displayName} />
        {saved ? <Text style={{ color: c.muted }}>{saved}</Text> : null}
        <ErrorText>{error}</ErrorText>
      </Card>

      <Card>
        <Text style={[styles.heading, { color: c.text }]}>{t('Text size')}</Text>
        <View style={styles.row}>
          <TextSize />
        </View>
        <Text style={{ color: c.text, fontSize: prefs.fontSize, lineHeight: Math.round(prefs.fontSize * 1.9), fontFamily: SERIF }}>In the beginning was the Word.</Text>
      </Card>

      <Card>
        <View style={styles.row}>
          <Text style={[styles.label, { color: c.text }]}>{t("Friends' notes")}</Text>
          <Switch value={app.showFriends} onValueChange={(on) => app.setSetting('showFriends', on)} trackColor={{ true: c.primary }} />
        </View>
      </Card>

      <Card>
        <Text style={[styles.heading, { color: c.text }]}>{t('Language')}</Text>
        <Segmented value={lang} onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'zh', label: '简体中文' }]} />
        <Text style={{ color: c.muted, fontSize: 13 }}>{t('Your settings are kept with your account, on every device you sign in on.')}</Text>
      </Card>

      <Card>
        <Text style={[styles.heading, { color: c.text }]}>{t('Server')}</Text>
        <Text style={{ color: c.muted }} selectable>
          {server}
        </Text>
        {app.offline ? <Text style={{ color: c.danger }}>{t("You're offline.")}</Text> : null}
        <Button label="Sign out" variant="danger" onPress={signOut} />
      </Card>

      <Button
        variant="plain"
        label={lang === 'zh' ? `应用版本 ${appVersion()} · 点按重新载入` : `App version ${appVersion()} · tap to reload`}
        onPress={reloadApp}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 16, paddingBottom: 40, maxWidth: 720, width: '100%', alignSelf: 'center' },
  heading: { fontSize: 18, fontWeight: '700' },
  label: { fontSize: 16, flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
