import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, TextInput, View } from 'react-native';

import { useColors } from '../../theme';

const fruits = ['Apple', 'Banana', 'Cherry', 'Date', 'Elderberry', 'Fig', 'Grape', 'Kiwi', 'Lemon', 'Mango'];

function makeItems(seed: number) {
  return Array.from({ length: 1000 }, (_, i) => ({
    id: `${seed}-${i}`,
    title: `${fruits[(i + seed) % fruits.length]} #${i + 1}`,
    price: (((i * 37 + seed * 11) % 900) + 100) / 100,
  }));
}

export default function ListSample() {
  const c = useColors();
  const [seed, setSeed] = useState(0);
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const items = useMemo(() => makeItems(seed), [seed]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? items.filter((it) => it.title.toLowerCase().includes(q)) : items;
  }, [items, query]);

  const refresh = () => {
    setRefreshing(true);
    setTimeout(() => {
      setSeed((s) => s + 1);
      setRefreshing(false);
    }, 800);
  };

  return (
    <View style={[styles.container, { backgroundColor: c.background }]}>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search 1,000 items"
        placeholderTextColor={c.muted}
        clearButtonMode="while-editing"
        style={[styles.search, { color: c.text, backgroundColor: c.card, borderColor: c.border }]}
      />
      <FlatList
        data={shown}
        keyExtractor={(it) => it.id}
        refreshing={refreshing}
        onRefresh={refresh}
        initialNumToRender={20}
        ItemSeparatorComponent={() => <View style={[styles.separator, { backgroundColor: c.border }]} />}
        ListEmptyComponent={<Text style={[styles.empty, { color: c.muted }]}>No matches.</Text>}
        renderItem={({ item }) => (
          <View style={[styles.row, { backgroundColor: c.card }]}>
            <Text style={{ color: c.text }}>{item.title}</Text>
            <Text style={{ color: c.muted, fontVariant: ['tabular-nums'] }}>${item.price.toFixed(2)}</Text>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  search: { margin: 12, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14 },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: 16 },
  empty: { textAlign: 'center', padding: 24 },
});
