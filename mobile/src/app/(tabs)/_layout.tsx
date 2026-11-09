import Ionicons from '@expo/vector-icons/Ionicons';
import Tabs from 'expo-router/js-tabs';
import type { ComponentProps } from 'react';
import type { ColorValue } from 'react-native';

import { useChatBadge } from '../../features/chat/badge';
import { t, useLang } from '../../lib/i18n';
import { useColors } from '../../theme';

type IconName = ComponentProps<typeof Ionicons>['name'];
const icon = (name: IconName) =>
  function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Ionicons name={name} color={typeof color === 'string' ? color : undefined} size={size} />;
  };

export default function TabsLayout() {
  const c = useColors();
  useLang(); // redraw the labels when the language changes
  const chatBadge = useChatBadge(); // friend requests + unread messages
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: c.primary,
        tabBarInactiveTintColor: c.muted,
        tabBarStyle: { backgroundColor: c.background, borderTopColor: c.border },
        headerStyle: { backgroundColor: c.background },
        headerTintColor: c.text,
      }}>
      <Tabs.Screen name="index" options={{ title: t('Read'), headerShown: false, tabBarIcon: icon('book-outline') }} />
      <Tabs.Screen name="notes" options={{ title: t('Notes'), tabBarIcon: icon('create-outline') }} />
      <Tabs.Screen name="shelf" options={{ title: t('Shelf'), tabBarIcon: icon('library-outline') }} />
      <Tabs.Screen name="chat" options={{ title: t('Chat'), tabBarIcon: icon('chatbubbles-outline'), tabBarBadge: chatBadge ? (chatBadge > 99 ? '99+' : chatBadge) : undefined }} />
      <Tabs.Screen name="friends" options={{ href: null, title: t('Friends') }} />
      <Tabs.Screen name="account" options={{ title: t('Account'), tabBarIcon: icon('person-circle-outline') }} />
    </Tabs>
  );
}
