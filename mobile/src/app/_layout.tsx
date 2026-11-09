import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import Stack from 'expo-router/stack';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';

import { OverlayHost } from '../components/overlay';
import { loadLang, t, useLang } from '../lib/i18n';
import { AppProvider, useApp } from '../state/AppState';
import { useColors } from '../theme';

function Navigator() {
  const { ready, user } = useApp();
  const c = useColors();
  useLang(); // the titles in the interface language
  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.background }}>
        <ActivityIndicator color={c.primary} />
      </View>
    );
  }
  return (
    <Stack screenOptions={{ contentStyle: { backgroundColor: c.background }, headerStyle: { backgroundColor: c.background }, headerTintColor: c.text }}>
      <Stack.Protected guard={!user}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!!user}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="picker" options={{ title: t('Choose a book'), presentation: 'modal' }} />
        <Stack.Screen name="versions" options={{ title: t('Bible versions'), presentation: 'modal' }} />
        <Stack.Screen name="note" options={{ title: t('Edit note'), presentation: 'modal' }} />
        <Stack.Screen name="bookmarks" options={{ title: t('Bookmarks') }} />
      </Stack.Protected>
    </Stack>
  );
}

loadLang(); // the saved interface language, as soon as the app starts

function Themed({ children }: { children: React.ReactNode }) {
  const c = useColors();
  const base = c.scheme === 'dark' ? DarkTheme : DefaultTheme;
  // The navigation's colours from the web app's palette.
  const theme = { ...base, colors: { ...base.colors, background: c.background, card: c.background, text: c.text, border: c.border, primary: c.primary } };
  return <ThemeProvider value={theme}>{children}</ThemeProvider>;
}

export default function RootLayout() {
  return (
    <Themed>
      <AppProvider>
        <Navigator />
        {/* Notices, sheets, menus and questions over every screen. */}
        <OverlayHost />
      </AppProvider>
      <StatusBar style="auto" />
    </Themed>
  );
}
