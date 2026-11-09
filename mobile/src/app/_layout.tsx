import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import Stack from 'expo-router/stack';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View, useColorScheme } from 'react-native';

import '../features/words/commentaryLink'; // commentary text -> the dictionary panel
import { ChatOverlay } from '../features/chat/overlay';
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
        {/* Commentary (src/features/commentary): opened from the reader's selection toolbar or a quote in a note. */}
        <Stack.Screen name="commentary" options={{ headerShown: false }} />
        {/* Word tools (src/features/words): the dictionary for selected words, and one Strong's number. */}
        <Stack.Screen name="dictionary" options={{ title: 'Dictionary', presentation: 'modal' }} />
        <Stack.Screen name="strongs" options={{ title: "Strong's", presentation: 'modal' }} />
        <Stack.Screen name="chat/[id]" options={{ headerShown: false }} />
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
        <ChatOverlay />
      </AppProvider>
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}
