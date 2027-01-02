// Choose a book and chapter, as the web app's sheet (public/app.js openPicker; styles.css .books, .chapters): the
// books in two columns under each testament (the one being read on the pill colour), then a book's chapters as
// squares (the one being read in the app's colour). The names are in the translation's language, as the reader's.
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions, type ScrollViewInstance } from 'react-native';

import { RouteSheet, SheetTitle, TextButton } from '../components/overlay';
import { ALL_BOOKS, bookName, canonOf, type Book } from '../lib/bible';
import { t, useLang } from '../lib/i18n';
import { useApp } from '../state/AppState';
import { useColors } from '../theme';

export default function Picker() {
  const c = useColors();
  useLang();
  const { chapters } = useLocalSearchParams<{ chapters?: string }>();
  const { position, setPosition, isChinese, versionInfo } = useApp();
  // (The version's own books: a Catholic Bible's has the seven more, in their places.)
  const canon = canonOf(versionInfo(position.version)), nt1 = canon.findIndex((b) => b.id === 'matthew');
  const chinese = isChinese(position.version);
  const [book, setBook] = useState<string | null>(chapters ? position.book : null);
  const { width } = useWindowDimensions();
  const inner = Math.min(width, 680) - 40; // the sheet's width inside its padding
  const scroll = useRef<ScrollViewInstance>(null);
  const currentY = useRef<number | null>(null);
  const go = (b: string, chapter: number) => {
    setPosition({ book: b, chapter });
    router.back();
  };

  const testament = (n: number) => (chinese ? ['旧约', '新约'][n] : ['Old Testament', 'New Testament'][n]);
  // .books { columns: 2; column-gap: 8px }: down the first column, then the second.
  const column = (list: Book[], offsetY: { y: number }) => {
    const half = Math.ceil(list.length / 2);
    const colW = (inner - 8) / 2;
    return (
      <View style={{ flexDirection: 'row', gap: 8 }} onLayout={(e) => (offsetY.y = e.nativeEvent.layout.y)}>
        {[list.slice(0, half), list.slice(half)].map((col, i) => (
          <View key={i} style={{ width: colW }}>
            {col.map((b, k) => {
              const on = b.id === position.book;
              return (
                <Pressable
                  key={b.id}
                  accessibilityRole="button"
                  onLayout={on ? (e) => (currentY.current = offsetY.y + e.nativeEvent.layout.y + 120) : undefined}
                  onPress={() => setBook(b.id)}
                  style={[styles.bookBtn, on && { backgroundColor: c.pill }]}>
                  <Text style={[styles.bookText, { color: c.text }]}>{bookName(b.id, chinese)}</Text>
                </Pressable>
              );
              void k;
            })}
          </View>
        ))}
      </View>
    );
  };
  const ot = { y: 0 };
  const nt = { y: 0 };
  const cols = Math.max(1, Math.floor((inner + 8) / (52 + 8)));
  const cell = (inner - (cols - 1) * 8) / cols;
  const meta = book ? canon.find((b) => b.id === book) || ALL_BOOKS.find((b) => b.id === book) : null;
  return (
    <RouteSheet label="Choose book and chapter" scrollRef={scroll}>
      {meta ? (
        <View>
          {/* .title-row: the book's name, and Books (back to the list) */}
          <View style={styles.titleRow}>
            <SheetTitle style={{ flex: 1 }}>{bookName(meta.id, chinese)}</SheetTitle>
            <TextButton label="Books" onPress={() => setBook(null)} style={{ marginTop: -12 }} />
          </View>
          <View style={styles.chapters}>
            {Array.from({ length: meta.chapters }, (_, i) => i + 1).map((ch) => {
              const on = meta.id === position.book && ch === position.chapter;
              return (
                <Pressable key={ch} accessibilityRole="button" onPress={() => go(meta.id, ch)} style={[styles.chapter, { width: cell, height: cell, backgroundColor: on ? c.primary : c.surface }]}>
                  <Text style={[styles.chapterText, { color: on ? c.onPrimary : c.text }]}>{ch}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : (
        <View>
          <SheetTitle>{t('Choose a book')}</SheetTitle>
          {/* (18px under the title: its 16px margin and the label's 18px collapse) */}
          <Text style={[styles.section, { color: c.muted, marginTop: 2 }]}>{testament(0)}</Text>
          {column(canon.slice(0, nt1), ot)}
          <Text style={[styles.section, { color: c.muted }]}>{testament(1)}</Text>
          {column(canon.slice(nt1), nt)}
        </View>
      )}
    </RouteSheet>
  );
}

const styles = StyleSheet.create({
  // .section-label { muted; 500; margin: 18px 0 12px }
  section: { fontSize: 16, fontWeight: '500', lineHeight: 23.2, marginTop: 18, marginBottom: 12 },
  // .books button { padding: 10px 8px; radius 10; 16px }
  bookBtn: { paddingVertical: 10, paddingHorizontal: 8, borderRadius: 10 },
  bookText: { fontSize: 16, lineHeight: 23.2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // .chapters { grid: auto-fill minmax(52px, 1fr); gap 8px } button { square; radius 12; surface; 500 }
  chapters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chapter: { borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  chapterText: { fontSize: 16, fontWeight: '500' },
});
