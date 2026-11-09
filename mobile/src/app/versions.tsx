import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { isChineseLang, type Version } from '../lib/bible';
import { useApp } from '../state/AppState';
import { useColors } from '../theme';

export default function Versions() {
  const c = useColors();
  const { versions, position, setPosition } = useApp();
  const groups: [string, Version[]][] = [
    ['English', versions.filter((v) => !v.mine && !isChineseLang(v.lang))],
    ['中文', versions.filter((v) => !v.mine && isChineseLang(v.lang))],
    ['My Bibles', versions.filter((v) => v.mine)],
  ];

  return (
    <ScrollView style={{ backgroundColor: c.background }} contentContainerStyle={{ paddingBottom: 32 }}>
      {groups
        .filter(([, list]) => list.length)
        .map(([title, list]) => (
          <View key={title}>
            <Text style={[styles.section, { color: c.muted }]}>{title}</Text>
            {list.map((v) => {
              const on = v.id === position.version;
              return (
                <Pressable
                  key={v.id}
                  onPress={() => {
                    setPosition({ version: v.id });
                    router.back();
                  }}
                  style={[styles.row, { borderBottomColor: c.border }]}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.short, { color: on ? c.primary : c.text }]}>{v.short}</Text>
                    <Text style={{ color: c.muted }}>
                      {v.name}
                      {v.year ? ` · ${v.year}` : ''}
                    </Text>
                  </View>
                  {on ? <Text style={{ color: c.primary, fontSize: 18 }}>✓</Text> : null}
                </Pressable>
              );
            })}
          </View>
        ))}
      <Text style={[styles.foot, { color: c.muted }]}>Bibles you imported from an EPUB on the web app appear under My Bibles.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  section: { fontSize: 13, fontWeight: '700', paddingHorizontal: 16, paddingTop: 18, paddingBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  short: { fontSize: 17, fontWeight: '600' },
  foot: { fontSize: 13, padding: 16 },
});
