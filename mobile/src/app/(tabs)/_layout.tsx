import Tabs from 'expo-router/js-tabs';

import { BottomNav } from '../../components/BottomNav';
import { useChatBadge } from '../../features/chat/badge';
import { t, useLang } from '../../lib/i18n';
import { useColors } from '../../theme';

// As the old web app: three tabs (Bible, Shelf, Chat) in its bottom nav (components/BottomNav.tsx). Notes (a page)
// and Account (a sheet, app/account.tsx) are reached from the menus (Read ⋯ → Notes; Chat ⋯ → Account), not tabs.
export default function TabsLayout() {
  const c = useColors();
  useLang(); // redraw the labels when the language changes
  const chatBadge = useChatBadge(); // friend requests + unread messages
  return (
    <Tabs
      tabBar={(props: any) => <BottomNav {...props} />}
      screenOptions={{
        headerStyle: { backgroundColor: c.background },
        headerTintColor: c.text,
        headerShadowVisible: false,
      }}>
      <Tabs.Screen name="index" options={{ title: t('Bible'), headerShown: false }} />
      <Tabs.Screen name="shelf" options={{ title: t('Shelf') }} />
      <Tabs.Screen name="chat" options={{ title: t('Chat'), tabBarBadge: chatBadge ? (chatBadge > 99 ? '99+' : chatBadge) : undefined }} />
      {/* Notes: a full page over the reader, with its own title bar (as the web app's). */}
      <Tabs.Screen name="notes" options={{ title: t('Notes'), headerShown: false, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="friends" options={{ title: t('Friends') }} />
    </Tabs>
  );
}
