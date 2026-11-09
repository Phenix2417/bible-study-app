import { router } from 'expo-router';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { samples } from '../../samples';
import { useColors } from '../../theme';

export default function SamplesScreen() {
  const c = useColors();
  return (
    <FlatList
      style={{ backgroundColor: c.background }}
      contentContainerStyle={styles.list}
      data={samples}
      keyExtractor={(s) => s.route}
      ListHeaderComponent={
        <Text style={[styles.intro, { color: c.muted }]}>
          Tap a sample to try a mobile feature. Most run in Expo Go; sensors, haptics and the camera need a real
          device.
        </Text>
      }
      renderItem={({ item }) => (
        <Pressable
          onPress={() => router.push(`/samples/${item.route}`)}
          style={({ pressed }) => [
            styles.row,
            { backgroundColor: c.card, borderColor: c.border },
            pressed && { opacity: 0.7 },
          ]}>
          <Text style={styles.icon}>{item.icon}</Text>
          <View style={styles.text}>
            <Text style={[styles.title, { color: c.text }]}>{item.title}</Text>
            <Text style={[styles.description, { color: c.muted }]}>{item.description}</Text>
          </View>
          <Text style={[styles.chevron, { color: c.muted }]}>›</Text>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, gap: 10 },
  intro: { fontSize: 14, lineHeight: 20, marginBottom: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  icon: { fontSize: 28 },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 16, fontWeight: '600' },
  description: { fontSize: 13 },
  chevron: { fontSize: 26 },
});
