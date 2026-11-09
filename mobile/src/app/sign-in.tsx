import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, ErrorText, Field } from '../components/ui';
import { FIXED_SERVER } from '../lib/api';
import { useApp } from '../state/AppState';
import { useColors } from '../theme';

export default function SignIn() {
  const c = useColors();
  const { signIn, server: savedServer } = useApp();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [server, setServer] = useState(savedServer);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError('');
    setBusy(true);
    try {
      await signIn(server, username.trim(), password, mode === 'register' ? { displayName: displayName.trim() } : undefined);
    } catch (e: any) {
      setError(e?.message || 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <Text style={[styles.title, { color: c.text }]}>Bible Study</Text>
            <Text style={[styles.subtitle, { color: c.muted }]}>Read, highlight, take notes, and see the notes your friends share.</Text>
          </View>

          {!FIXED_SERVER && <Field
            label="Server"
            value={server}
            onChangeText={setServer}
            placeholder="your-app.up.railway.app"
            keyboardType="url"
            textContentType="URL"
          />}
          <Field label="Username" value={username} onChangeText={setUsername} textContentType="username" autoComplete="username" />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            textContentType={mode === 'register' ? 'newPassword' : 'password'}
            onSubmitEditing={submit}
          />
          {mode === 'register' ? (
            <Field label="Display name (optional)" value={displayName} onChangeText={setDisplayName} autoCapitalize="words" />
          ) : null}

          <ErrorText>{error}</ErrorText>
          <Button label={mode === 'login' ? 'Sign in' : 'Create account'} onPress={submit} busy={busy} disabled={!username || !password || !server} />

          <Pressable onPress={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }} style={{ alignSelf: 'center', padding: 8 }}>
            <Text style={{ color: c.primary, fontWeight: '600' }}>
              {mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'}
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, gap: 16, flexGrow: 1, justifyContent: 'center', maxWidth: 480, width: '100%', alignSelf: 'center' },
  header: { gap: 8, marginBottom: 8 },
  title: { fontSize: 32, fontWeight: '700' },
  subtitle: { fontSize: 15, lineHeight: 21 },
});
