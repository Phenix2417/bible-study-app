import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';

import { BOOKS, OT_COUNT, bookName } from '../lib/bible';
import { useApp } from '../state/AppState';
import { useColors } from '../theme';

export default function Picker() {
  const c = useColors();
  const { position, setPosition, isChinese } = useApp();
  const chinese = isChinese(position.version);
  const [open, setOpen] = useState(position.book);

  const sections = [
    { title: chinese ? '旧约' : 'Old Testament', data: BOOKS.slice(0, OT_COUNT) },
    { title: chinese ? '新约' : 'New Testament', data: BOOKS.slice(OT_COUNT) },
  ];

  return (
    <SectionList
      style={{ backgroundColor: c.background }}
      sections={sections}
      keyExtractor={(b) => b.id}
      stickySectionHeadersEnabled
      renderSectionHeader={({ section }) => (
        <Text style={[styles.section, { color: c.muted, backgroundColor: c.background }]}>{section.title}</Text>
      )}
      renderItem={({ item }) => {
        const expanded = open === item.id;
        return (
          <View style={{ borderBottomColor: c.border, borderBottomWidth: StyleSheet.hairlineWidth }}>
            <Pressable
              onPress={() => {
                if (item.chapters > 1) return setOpen(expanded ? '' : item.id);
                setPosition({ book: item.id, chapter: 1 });
                router.back();
              }}
              style={styles.book}>
              <Text style={[styles.bookName, { color: item.id === position.book ? c.primary : c.text }]}>{bookName(item.id, chinese)}</Text>
              <Text style={{ color: c.muted }}>{item.chapters === 1 ? '1' : expanded ? '▴' : `${item.chapters} ▾`}</Text>
            </Pressable>
            {expanded ? (
              <View style={styles.grid}>
                {Array.from({ length: item.chapters }, (_, i) => i + 1).map((ch) => {
                  const current = item.id === position.book && ch === position.chapter;
                  return (
                    <Pressable
                      key={ch}
                      onPress={() => {
                        setPosition({ book: item.id, chapter: ch });
                        router.back();
                      }}
                      style={[styles.cell, { backgroundColor: current ? c.primary : c.surface }]}>
                      <Text style={{ color: current ? c.onPrimary : c.text, fontWeight: '600' }}>{ch}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  section: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase', paddingHorizontal: 16, paddingTop: 16, paddingBottom: 6 },
  book: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14 },
  bookName: { fontSize: 17, fontWeight: '500' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingBottom: 14 },
  cell: { width: 48, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
