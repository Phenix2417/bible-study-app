import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import Stack from 'expo-router/stack';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View, useColorScheme } from 'react-native';

import { ShelfOverlays } from '../features/shelf/ui';
import { loadLang } from '../lib/i18n';
import { AppProvider, useApp } from '../state/AppState';
import { useColors } from '../theme';

function Navigator() {
  const { ready, user } = useApp();
  const c = useColors();
  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.background }}>
        <ActivityIndicator color={c.primary} />
      </View>
    );
  }
  return (
    <Stack screenOptions={{ contentStyle: { backgroundColor: c.background } }}>
      <Stack.Protected guard={!user}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!!user}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="picker" options={{ title: 'Choose a chapter', presentation: 'modal' }} />
        <Stack.Screen name="versions" options={{ title: 'Bible version', presentation: 'modal' }} />
        <Stack.Screen name="note" options={{ title: 'Note', presentation: 'modal' }} />
        {/* The shelf's books, folders, notes and bookmarks (features/shelf). */}
        <Stack.Screen name="library/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="library/folder/[id]" options={{ title: '' }} />
        <Stack.Screen name="library/notes" options={{ title: 'Notes' }} />
        <Stack.Screen name="library/bookmarks" options={{ title: 'Bookmarks' }} />
        <Stack.Screen name="library/add-bible" options={{ title: 'Add a Bible' }} />
      </Stack.Protected>
    </Stack>
  );
}

loadLang(); // the saved interface language, as soon as the app starts

export default function RootLayout() {
  const scheme = useColorScheme();
  return (
    <ThemeProvider value={scheme === 'dark' ? DarkTheme : DefaultTheme}>
      <AppProvider>
        <Navigator />
        <ShelfOverlays />
      </AppProvider>
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}
