// Choose a book and chapter. Book names are in the interface language (the reader names them in the translation's).
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';

import { BOOKS, OT_COUNT } from '../lib/bible';
import { uiBookName } from '../lib/format';
import { t, useLang } from '../lib/i18n';
import { useApp } from '../state/AppState';
import { useColors } from '../theme';

export default function Picker() {
  const c = useColors();
  const lang = useLang();
  const nav = useNavigation();
  const { chapters } = useLocalSearchParams<{ chapters?: string }>();
  const { position, setPosition } = useApp();
  const [open, setOpen] = useState(position.book);
  useEffect(() => nav.setOptions({ title: t(chapters ? 'Choose a chapter' : 'Choose a book') }), [nav, lang, chapters]);

  // (Opened from the chapter number: only this book's chapters.)
  const books = chapters ? BOOKS.filter((b) => b.id === position.book) : null;
  const sections = books
    ? [{ title: uiBookName(position.book), data: books }]
    : [
        { title: t('Old Testament'), data: BOOKS.slice(0, OT_COUNT) },
        { title: t('New Testament'), data: BOOKS.slice(OT_COUNT) },
      ];
  const go = (book: string, chapter: number) => {
    setPosition({ book, chapter });
    router.back();
  };

  return (
    <SectionList
      style={{ backgroundColor: c.background }}
      sections={sections}
      keyExtractor={(b) => b.id}
      stickySectionHeadersEnabled
      initialNumToRender={70}
      renderSectionHeader={({ section }) => <Text style={[styles.section, { color: c.muted, backgroundColor: c.background }]}>{section.title}</Text>}
      renderItem={({ item }) => {
        const expanded = !!books || open === item.id;
        return (
          <View style={{ borderBottomColor: c.border, borderBottomWidth: StyleSheet.hairlineWidth }}>
            {!books ? (
              <Pressable
                onPress={() => {
                  if (item.chapters > 1) return setOpen(expanded ? '' : item.id);
                  go(item.id, 1);
                }}
                style={styles.book}>
                <Text style={[styles.bookName, { color: item.id === position.book ? c.primary : c.text }]}>{uiBookName(item.id)}</Text>
                <Text style={{ color: c.muted }}>{item.chapters === 1 ? '1' : expanded ? '▴' : `${item.chapters} ▾`}</Text>
              </Pressable>
            ) : null}
            {expanded ? (
              <View style={[styles.grid, books ? { paddingTop: 14 } : null]}>
                {Array.from({ length: item.chapters }, (_, i) => i + 1).map((ch) => {
                  const current = item.id === position.book && ch === position.chapter;
                  return (
                    <Pressable
                      key={ch}
                      accessibilityLabel={t(`Chapter ${ch}`)}
                      onPress={() => go(item.id, ch)}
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
