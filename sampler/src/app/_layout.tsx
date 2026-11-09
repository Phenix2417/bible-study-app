import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import Stack from 'expo-router/stack';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';

import { samples } from '../samples';

export default function RootLayout() {
  const scheme = useColorScheme();
  return (
    <ThemeProvider value={scheme === 'dark' ? DarkTheme : DefaultTheme}>
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        {samples.map((s) => (
          <Stack.Screen key={s.route} name={`samples/${s.route}`} options={{ title: s.title }} />
        ))}
      </Stack>
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}
