// The account, as the web app's Account sheet (public/app.js openAccount): the display name (any language) with its
// Save, the @username friends add you by, the reading text size, the Bible's credit, Sign out and Done.
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { FilledButton, RouteSheet, SheetActions, SheetTitle, TextButton, toast, TonalButton } from '../components/overlay';
import { Card, NO_RING } from '../components/ui';
import { t, useLang } from '../lib/i18n';
import { useApp, type User } from '../state/AppState';
import { Avatar } from '../features/chat/ui';
import { choosePhoto } from '../features/chat/photo';
import { useColors } from '../theme';

const SIZE_MIN = 16;
const SIZE_MAX = 32;

export default function Account() {
  const c = useColors();
  useLang();
  const app = useApp();
  const { user, api, updateUser, signOut, prefs } = app;
  const [name, setName] = useState(user?.displayName && user.displayName !== user.username ? user.displayName : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  const close = () => (router.canGoBack() ? router.back() : router.navigate('/'));

  const saveName = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ user: User }>('PUT', '/api/me', { displayName: name });
      updateUser({ id: r.user.id, username: r.user.username, displayName: r.user.displayName });
      toast('Display name saved');
    } catch (e: any) {
      setError(t(app.offline ? "You're offline. Try again when connected." : e?.message || "Couldn't save."));
    }
    setBusy(false);
  };
  // The profile photo (shown to friends in chat, Moments and members' lists).
  const [photoBusy, setPhotoBusy] = useState(false);
  const setPhoto = async (file: string | null) => {
    try {
      const r = await api<{ user: User }>('PUT', '/api/me/avatar', { file: file ? { id: file } : null });
      updateUser({ id: r.user.id, username: r.user.username, displayName: r.user.displayName, avatar: r.user.avatar });
      toast(file ? 'Profile photo saved' : 'Profile photo removed');
    } catch (e: any) {
      toast(app.offline ? "You're offline. Try again when connected." : e?.message || "Couldn't save.");
    }
  };
  const changePhoto = async () => {
    const id = await choosePhoto(app.server, api, setPhotoBusy);
    if (id) await setPhoto(id);
  };
  const size = prefs.fontSize;
  const setSize = (d: number) => app.setPrefs({ fontSize: Math.max(SIZE_MIN, Math.min(SIZE_MAX, size + d)) });

  return (
    <RouteSheet label="Account">
      <SheetTitle>{t('Account')}</SheetTitle>
      <Card style={styles.card}>
        <View testID="profile-photo" style={styles.photoRow}>
          <Avatar name={user?.displayName || user?.username || '?'} photo={user?.avatar} size={64} />
          <View style={{ flex: 1, gap: 6, alignItems: 'flex-start' }}>
            <Text style={[styles.rowLabel, { color: c.text }]}>{t('Profile photo')}</Text>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <TonalButton testID="photo-change" label={photoBusy ? 'Uploading…' : user?.avatar ? 'Change photo' : 'Choose a photo'} onPress={changePhoto} disabled={photoBusy} />
              {user?.avatar ? <TextButton label="Remove" onPress={() => setPhoto(null)} /> : null}
            </View>
          </View>
        </View>
      </Card>
      <Card style={styles.card}>
        {/* .field (margin 0): its name, then .inline-field — the box and Save */}
        <Text style={[styles.label, { color: c.muted }]}>{t('Display name (any language)')}</Text>
        <View style={styles.inline}>
          <TextInput
            value={name}
            onChangeText={setName}
            maxLength={40}
            placeholder={user?.username}
            placeholderTextColor={c.muted}
            autoCorrect={false}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            style={[styles.input, NO_RING, { color: c.text, backgroundColor: c.surface, borderColor: focused ? c.primary : c.border }]}
          />
          <TonalButton label="Save" onPress={saveName} disabled={busy} />
        </View>
        {error ? <Text style={{ color: c.danger, fontSize: 16, marginTop: 6 }}>{error}</Text> : null}
        <Text style={[styles.hint, { color: c.muted }]}>{t(`Your username is @${user?.username}. Friends use it to add you; it can't be changed.`)}</Text>
      </Card>
      <Card style={styles.card}>
        {/* .share-row: Reading text size, and A− 22px A+ */}
        <View style={styles.shareRow}>
          <Text style={[styles.rowLabel, { color: c.text }]}>{t('Reading text size')}</Text>
          <View style={styles.fontRow}>
            <TonalButton raw label="A−" onPress={() => setSize(-2)} />
            <Text style={{ color: c.text, fontSize: 16 }}>{`${size}px`}</Text>
            <TonalButton raw label="A+" onPress={() => setSize(2)} />
          </View>
        </View>
      </Card>
      <Text style={[styles.hintP, { color: c.muted }]}>{t('Scripture: World English Bible (public domain).')}</Text>
      <SheetActions>
        <TextButton
          label="Sign out"
          danger
          onPress={() => {
            close();
            signOut();
          }}
        />
        <View style={{ flex: 1 }} />
        <FilledButton label="Done" onPress={close} />
      </SheetActions>
    </RouteSheet>
  );
}

const styles = StyleSheet.create({
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  // .card { surface; 24 round; 18px; margin-bottom 14px } (in a sheet)
  card: { gap: 0, marginBottom: 14 },
  label: { fontSize: 14, lineHeight: 20.3, marginBottom: 6 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, fontSize: 17, lineHeight: 24.65 },
  // .hint { muted; margin: 12px 0 0 }
  hint: { fontSize: 16, lineHeight: 23.2, marginTop: 12 },
  // (.hint's 6px top margin falls inside the card's 14px, as CSS margins collapse)
  hintP: { fontSize: 16, lineHeight: 23.2, marginBottom: 18 },
  shareRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  rowLabel: { fontSize: 17, fontWeight: '500', lineHeight: 24.65 },
  fontRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
