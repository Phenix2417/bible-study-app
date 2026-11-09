import Tabs from 'expo-router/js-tabs';
import { Text } from 'react-native';

function TabIcon({ glyph, focused }: { glyph: string; focused: boolean }) {
  return <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.5 }}>{glyph}</Text>;
}

export default function TabsLayout() {
  return (
    <Tabs>
      <Tabs.Screen
        name="index"
        options={{ title: 'Samples', tabBarIcon: ({ focused }) => <TabIcon glyph="🧪" focused={focused} /> }}
      />
      <Tabs.Screen
        name="about"
        options={{ title: 'About', tabBarIcon: ({ focused }) => <TabIcon glyph="ℹ️" focused={focused} /> }}
      />
    </Tabs>
  );
}
