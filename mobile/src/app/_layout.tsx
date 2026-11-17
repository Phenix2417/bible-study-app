import { noteTouch } from '../components/shell';
import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import Stack from 'expo-router/stack';
import { ActivityIndicator, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import '../features/words/commentaryLink'; // commentary text -> the dictionary panel
import { ChatOverlay } from '../features/chat/overlay';
import { DictionaryOverlay } from '../features/words/bubble';
import { Integrations } from '../features/integrations';
import { ShelfOverlays } from '../features/shelf/ui';
import { OverlayHost } from '../components/overlay';
import { StatusStrip } from '../components/StatusStrip';
import { VersionTag } from '../components/VersionTag';
import { RouteMemory, WebApp } from '../components/shell';
import { loadLang, t, useLang } from '../lib/i18n';
import { AppProvider, useApp } from '../state/AppState';
import { useColors } from '../theme';

const SHEET = { presentation: 'transparentModal', animation: 'none', headerShown: false, contentStyle: { backgroundColor: 'transparent' } } as const;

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
        {/* The old app's sheets that are screens here: shown as a sheet over the screen they were opened from. */}
        <Stack.Screen name="picker" options={SHEET} />
        <Stack.Screen name="versions" options={SHEET} />
        <Stack.Screen name="note" options={SHEET} />
        <Stack.Screen name="account" options={SHEET} />
        <Stack.Screen name="bookmarks" options={{ headerShown: false }} />
        {/* Commentary (src/features/commentary): opened from the reader's selection toolbar or a quote in a note. */}
        <Stack.Screen name="commentary" options={{ headerShown: false }} />
        {/* Word tools (src/features/words): the dictionary for selected words, and one Strong's number. */}
        <Stack.Screen name="dictionary" options={{ title: t('Dictionary'), presentation: 'modal' }} />
        <Stack.Screen name="strongs" options={{ title: "Strong's", presentation: 'modal' }} />
        <Stack.Screen name="chat/[id]" options={{ headerShown: false }} />
        {/* A reading plan's days, and making one's own plan (the Plan tab). */}
        <Stack.Screen name="plan/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="plan/edit" options={{ headerShown: false }} />
        {/* Writing a Moments post (a page, as WeChat's — a panel with a box didn't show on Android with the keyboard up). */}
        <Stack.Screen name="moments/compose" options={{ headerShown: false }} />
        {/* A Moments video full screen: the app's own player, so holding it opens its options. */}
        <Stack.Screen name="moments/video" options={{ headerShown: false, animation: 'fade' }} />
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

import { KeyboardSafe } from '../lib/keyboard';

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
    // (Every touch is seen here first, to tell Android's back from a finger held at the screen's edge: shell.tsx.)
    <GestureHandlerRootView style={{ flex: 1 }} onTouchStart={noteTouch}>
    <Themed>
      <AppProvider>
        {/* (Every screen's boxes to type in stay above the keyboard.) */}
        <KeyboardSafe>
          <Navigator />
        </KeyboardSafe>
        {/* Reopening on the screen last shown; on the web, the service worker (offline, updates, background uploads). */}
        <RouteMemory />
        <WebApp />
        {/* Chat, the dictionary and commentaries plugged into the reader (src/features/integrations.tsx). */}
        <Integrations />
        <ChatOverlay />
        {/* The dictionary bubble over the text (openDictionary, src/features/words). */}
        <DictionaryOverlay />
        {/* Notices, sheets, menus and questions over every screen. */}
        <OverlayHost />
        {/* The version, always on screen (top centre). */}
        <VersionTag />
        {/* Phones: the status bar on the dark theme colour, as the old app (screens' bars start below it). */}
        <StatusStrip />
        <ShelfOverlays />
      </AppProvider>
    </Themed>
    </GestureHandlerRootView>
  );
}
