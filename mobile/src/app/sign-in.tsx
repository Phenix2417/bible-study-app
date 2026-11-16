// Signing in (or creating an account), as the web app's (public/app.js renderAuth; styles.css .auth): the app's
// icon, "Bible Study", a line about it, the fields, Sign in across the width, the other way in, and the language.
import { useState } from 'react';
import { KEYBOARD_BEHAVIOR } from '../lib/keyboard';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SvgXml } from 'react-native-svg';

import { Field } from '../components/ui';
import { FIXED_SERVER } from '../lib/api';
import { getLang, setLang, t, useLang } from '../lib/i18n';
import { useApp } from '../state/AppState';
import { useColors } from '../theme';

// public/icon.svg
const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#1d3b37"/><path d="M256 150c-40-28-96-36-150-28v236c54-8 110 0 150 28 40-28 96-36 150-28V122c-54-8-110 0-150 28z" fill="none" stroke="#9fe0cc" stroke-width="22" stroke-linejoin="round"/><path d="M256 150v236" stroke="#9fe0cc" stroke-width="22"/><rect x="300" y="180" width="70" height="22" rx="11" fill="#d9b44a"/></svg>`;

export default function SignIn() {
  const c = useColors();
  useLang();
  const { height } = useWindowDimensions();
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
      setError(t(e?.message || 'Something went wrong.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={KEYBOARD_BEHAVIOR}>
        {/* .auth { max-width 420px; padding: 12vh 20px 40px } */}
        <ScrollView contentContainerStyle={[styles.auth, { paddingTop: height * 0.12 }]} keyboardShouldPersistTaps="handled">
          <View style={styles.logo}>
            <SvgXml xml={LOGO} width={72} height={72} />
          </View>
          <Text style={[styles.h1, { color: c.text }]}>{t('Bible Study')}</Text>
          <Text style={[styles.hint, { color: c.muted }]}>{t('Highlight, take notes, and read alongside your friends.')}</Text>

          <View style={styles.form}>
            {!FIXED_SERVER ? (
              <View style={styles.field}>
                <Field label="Server" value={server} onChangeText={setServer} placeholder="your-app.up.railway.app" keyboardType="url" textContentType="URL" />
              </View>
            ) : null}
            {mode === 'register' ? (
              <View style={styles.field}>
                <Field label="Display name (any language, optional)" value={displayName} onChangeText={setDisplayName} maxLength={40} placeholder="e.g. 小明, José, Anna" />
              </View>
            ) : null}
            <View style={styles.field}>
              <Field
                label={mode === 'register' ? 'Username (letters, numbers, _ — friends add you with this)' : 'Username'}
                value={username}
                onChangeText={setUsername}
                maxLength={20}
                textContentType="username"
                autoComplete="username"
                autoFocus
              />
            </View>
            <View style={styles.field}>
              <Field
                label={mode === 'login' ? 'Password' : 'Password (8+ characters)'}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                textContentType={mode === 'register' ? 'newPassword' : 'password'}
                onSubmitEditing={submit}
              />
            </View>
            {error ? <Text style={[styles.error, { color: c.danger }]}>{error}</Text> : null}
            {/* .auth .filled-btn { width 100%; padding 14px; 17px; margin-top 6px } */}
            <Pressable accessibilityRole="button" onPress={submit} disabled={busy} style={[styles.submit, { backgroundColor: c.primary }, busy && { opacity: 0.5 }]}>
              <Text style={[styles.submitText, { color: c.onPrimary }]}>{t(mode === 'login' ? 'Sign in' : 'Create account')}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setMode(mode === 'login' ? 'register' : 'login');
                setError('');
              }}
              style={styles.switchMode}>
              <Text style={[styles.textBtn, { color: c.primary }]}>{t(mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in')}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => setLang(getLang() === 'zh' ? 'en' : 'zh')} style={styles.switchMode}>
              <Text style={[styles.textBtn, { color: c.primary }]}>{getLang() === 'zh' ? 'English' : '中文'}</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  auth: { paddingHorizontal: 20, paddingBottom: 40, maxWidth: 420, width: '100%', alignSelf: 'center' },
  // (.auth .logo { margin-bottom 18px }, and the 6.2px an image leaves under itself on its line of text)
  logo: { width: 72, height: 72, borderRadius: 18, overflow: 'hidden', marginBottom: 24.2 },
  // .auth h1 { 28px; 500; margin: 0 0 6px }
  h1: { fontSize: 28, fontWeight: '500', lineHeight: 40.6, marginBottom: 6 },
  // (.hint's 6px top margin falls inside the h1's 6px, as CSS margins collapse)
  hint: { fontSize: 16, lineHeight: 23.2, marginBottom: 18 },
  form: { marginTop: 28 - 18 },
  field: { marginBottom: 14 },
  error: { fontSize: 16, lineHeight: 23.2, marginBottom: 16 },
  // (16px under the last field — its 14px and the empty error line's 16px collapse — then the button's 6px, on its line)
  submit: { width: '100%', padding: 14, borderRadius: 22, alignItems: 'center', marginTop: 8 },
  submitText: { fontSize: 17, fontWeight: '500', lineHeight: 24.65 },
  switchMode: { alignSelf: 'center', marginTop: 16, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 20 },
  textBtn: { fontSize: 17, fontWeight: '500', lineHeight: 24.65 },
});
