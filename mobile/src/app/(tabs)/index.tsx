import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
  type TextStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, Swatch } from '../../components/ui';
import { BOOKS, COLORS, bookName, cmpPlace, inRange, newId, noteRef, verseTokens, type Color, type Note, type Place, type Verse } from '../../lib/bible';
import { extend, partsOf, quoteOf, type Selection } from '../../lib/selection';
import { useApp } from '../../state/AppState';
import { HIGHLIGHT } from '../../lib/bible';
import { useColors } from '../../theme';
import { doubleTap, openDictionary, selectionWords } from '../../features/words'; // word tools: Dictionary (see below)
import { shareVerseToChat } from '../../features/chat/nav'; // Chat: "Share to chat" in the selection bar

const isDoubleTap = doubleTap(); // word tools: double-tap a word for its dictionary entry
const covers = (n: Note, p: Place) => inRange(p, n.start, n.end);
const tick = () => {
  if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
};

export default function Reader() {
  const c = useColors();
  const app = useApp();
  const { position, setPosition, loadChapter, isChinese, versionInfo, prefs } = app;
  const { book, chapter, version, verse: focusVerse } = position;
  const chinese = isChinese(version);

  const [verses, setVerses] = useState<Verse[] | null>(null);
  const [error, setError] = useState('');
  const [sel, setSel] = useState<Selection | null>(null);
  const [notesAt, setNotesAt] = useState<Place | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const scroll = useRef<ScrollViewInstance>(null);
  const paraY = useRef<number[]>([]);

  useEffect(() => {
    let live = true;
    setVerses(null);
    setError('');
    setSel(null);
    paraY.current = [];
    loadChapter(version, book, chapter)
      .then((v) => live && setVerses(v))
      .catch((e) => live && setError(e?.message || "Couldn't load this chapter."));
    return () => {
      live = false;
    };
  }, [version, book, chapter, loadChapter, attempt]);

  const tokens = useMemo(() => (verses || []).map(([t]) => verseTokens(t, chinese)), [verses, chinese]);
  const here = (n: Note) => n.book === book && n.chapter === chapter && n.version === version;
  const mine = useMemo(() => app.myNotes.filter(here).sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0)), [app.myNotes, book, chapter, version]);
  const friends = useMemo(() => app.friendNotes.filter(here), [app.friendNotes, book, chapter, version]);

  // Each word's highlight colour (the newest of my notes wins) and whether a friend's note covers it.
  const marks = useMemo(() => {
    const color = new Map<string, Color>();
    const friend = new Map<string, Color>();
    tokens.forEach((verse, vi) =>
      verse.forEach((_, w) => {
        const p = { verse: vi + 1, word: w };
        const k = `${p.verse}:${w}`;
        for (const n of mine) if (covers(n, p)) color.set(k, n.color);
        for (const n of friends) if (covers(n, p)) friend.set(k, n.color);
      }),
    );
    return { color, friend };
  }, [tokens, mine, friends]);

  // Paragraphs of verse indexes (a verse with the paragraph mark starts a new one).
  const paragraphs = useMemo(() => {
    const out: number[][] = [];
    (verses || []).forEach(([, para], vi) => {
      if (!out.length || (para && vi)) out.push([]);
      out[out.length - 1].push(vi);
    });
    return out;
  }, [verses]);

  const lastWord = (v: number) => Math.max(0, (tokens[v - 1]?.length || 1) - 1);

  // word tools: the selected words' dictionary entry (the dictionary is English–Chinese: not on Chinese text).
  const dictionary = (s: Selection) =>
    openDictionary({ words: selectionWords(tokens, s.start, s.end), book, chapter, verse: s.start.verse, lang: versionInfo(version).lang });
  const tapWord = (p: Place) => {
    if (!chinese && isDoubleTap(`${book}/${chapter}/${p.verse}:${p.word}`)) { // word tools: double tap
      setSel({ anchor: p, start: p, end: p });
      dictionary({ anchor: p, start: p, end: p });
      return;
    }
    if (sel) {
      if (!cmpPlace(sel.start, sel.end) && !cmpPlace(sel.start, p)) setSel(null);
      else setSel(extend(sel.anchor, p));
      tick();
      return;
    }
    if (mine.some((n) => covers(n, p)) || friends.some((n) => covers(n, p))) {
      setNotesAt(p);
      return;
    }
    setSel({ anchor: p, start: p, end: p });
    tick();
  };
  const pressWord = (p: Place) => {
    setSel(sel ? extend(sel.anchor, p) : { anchor: p, start: p, end: p });
    tick();
  };
  const tapVerse = (v: number) => {
    const s = { verse: v, word: 0 };
    const e = { verse: v, word: lastWord(v) };
    if (!sel) setSel({ anchor: s, start: s, end: e });
    else setSel({ anchor: sel.anchor, start: cmpPlace(s, sel.start) < 0 ? s : sel.start, end: cmpPlace(e, sel.end) > 0 ? e : sel.end });
    tick();
  };

  const draft = (color: Color): Note => {
    const { start, end } = sel!;
    return {
      id: newId(), book, chapter, version, start: { ...start }, end: { ...end }, color,
      quote: quoteOf(tokens, start, end), body: '', parts: { main: partsOf(tokens, start, end), alt: [] }, createdAt: Date.now(),
    };
  };
  const sameRange = (n: Note) => sel && !cmpPlace(n.start, sel.start) && !cmpPlace(n.end, sel.end);

  const highlight = async (color: Color) => {
    const existing = mine.find(sameRange);
    const note = existing ? { ...existing, color } : draft(color);
    setSel(null);
    try {
      await app.saveNote(note);
    } catch (e: any) {
      setError(e?.message || "Couldn't save the highlight.");
    }
  };
  const openEditor = (note: Note) => {
    app.setDraft(note);
    setNotesAt(null);
    setSel(null);
    router.push('/note');
  };
  const copy = async () => {
    if (!sel) return;
    await Clipboard.setStringAsync(`${quoteOf(tokens, sel.start, sel.end)} — ${noteRef({ book, chapter, ...sel }, chinese)} (${versionInfo(version).short})`);
    setSel(null);
  };

  const go = (delta: number) => {
    const i = BOOKS.findIndex((b) => b.id === book);
    let b = i, ch = chapter + delta;
    if (ch < 1) { if (b === 0) return; b -= 1; ch = BOOKS[b].chapters; }
    else if (ch > BOOKS[b].chapters) { if (b === BOOKS.length - 1) return; b += 1; ch = 1; }
    setPosition({ book: BOOKS[b].id, chapter: ch });
  };

  const fontSize = prefs.fontSize;
  const selBg = c.scheme === 'dark' ? 'rgba(143,220,196,0.35)' : 'rgba(0,107,88,0.22)';
  const wordStyle = (p: Place): TextStyle | undefined => {
    const k = `${p.verse}:${p.word}`;
    if (sel && inRange(p, sel.start, sel.end)) return { backgroundColor: selBg };
    const mc = marks.color.get(k);
    const fc = marks.friend.get(k);
    if (!mc && !fc) return undefined;
    return {
      ...(mc ? { backgroundColor: c.highlight[mc] } : null),
      ...(fc ? { textDecorationLine: 'underline', textDecorationColor: HIGHLIGHT[c.scheme === 'dark' ? 'light' : 'dark'][fc], textDecorationStyle: 'solid' } : null),
    };
  };
  // A space between two words takes their colour when both have it.
  const gapStyle = (p: Place): TextStyle | undefined => {
    const next = { verse: p.verse, word: p.word + 1 };
    if (sel && inRange(p, sel.start, sel.end) && inRange(next, sel.start, sel.end)) return { backgroundColor: selBg };
    const a = marks.color.get(`${p.verse}:${p.word}`);
    return a && a === marks.color.get(`${p.verse}:${p.word + 1}`) ? { backgroundColor: c.highlight[a] } : undefined;
  };

  const title = `${bookName(book, chinese)} ${chapter}`;
  const atNotes = notesAt ? { mine: mine.filter((n) => covers(n, notesAt)), friends: friends.filter((n) => covers(n, notesAt)) } : null;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: c.background }}>
      <View style={[styles.bar, { borderBottomColor: c.border }]}>
        <Pressable accessibilityLabel="Previous chapter" onPress={() => go(-1)} hitSlop={8} style={styles.arrow}>
          <Text style={[styles.arrowText, { color: c.text }]}>‹</Text>
        </Pressable>
        <Pressable onPress={() => router.push('/picker')} style={[styles.pill, { backgroundColor: c.surface }]}>
          <Text style={[styles.pillText, { color: c.text }]} numberOfLines={1}>{title} ▾</Text>
        </Pressable>
        <Pressable onPress={() => router.push('/versions')} style={[styles.pill, { backgroundColor: c.surface }]}>
          <Text style={[styles.pillText, { color: c.text }]} numberOfLines={1}>{versionInfo(version).short} ▾</Text>
        </Pressable>
        <View style={{ flex: 1 }} />
        <Pressable accessibilityLabel="Next chapter" onPress={() => go(1)} hitSlop={8} style={styles.arrow}>
          <Text style={[styles.arrowText, { color: c.text }]}>›</Text>
        </Pressable>
      </View>

      <ScrollView
        key={`${version}/${book}/${chapter}`}
        ref={scroll}
        contentContainerStyle={styles.page}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={c.primary}
            onRefresh={async () => {
              setRefreshing(true);
              await app.refreshNotes().catch(() => {});
              setRefreshing(false);
            }}
          />
        }>
        <Text style={[styles.title, { color: c.text }]}>{title}</Text>
        {error ? (
          <View style={{ gap: 12, alignItems: 'flex-start' }}>
            <Text style={{ color: c.danger, fontSize: 15 }}>{error}</Text>
            {!verses ? <Button label="Try again" variant="outline" onPress={() => setAttempt((n) => n + 1)} /> : null}
          </View>
        ) : null}
        {!verses && !error ? <ActivityIndicator color={c.primary} style={{ marginTop: 40 }} /> : null}

        {paragraphs.map((para, pi) => (
          <Text
            key={pi}
            onLayout={(e) => {
              paraY.current[pi] = e.nativeEvent.layout.y;
              if (focusVerse && para.includes(focusVerse - 1)) scroll.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - 12), animated: false });
            }}
            style={[styles.para, { color: c.text, fontSize, lineHeight: Math.round(fontSize * 1.65) }]}>
            {para.map((vi, i) => {
              const v = vi + 1;
              return (
                <Fragment key={v}>
                  <Text onPress={() => tapVerse(v)} style={[styles.vnum, { color: c.primary, fontSize: Math.round(fontSize * 0.62) }]}>
                    {v}
                    {chinese ? '' : ' '}
                  </Text>
                  {tokens[vi].map((tok, w) => (
                    <Fragment key={w}>
                      <Text onPress={() => tapWord({ verse: v, word: w })} onLongPress={() => pressWord({ verse: v, word: w })} style={wordStyle({ verse: v, word: w })}>
                        {tok.t}
                      </Text>
                      {tok.gap ? <Text style={gapStyle({ verse: v, word: w })}>{tok.gap}</Text> : null}
                    </Fragment>
                  ))}
                  {i < para.length - 1 && !chinese ? ' ' : ''}
                </Fragment>
              );
            })}
          </Text>
        ))}

        {verses ? <Text style={[styles.credit, { color: c.muted }]}>{versionInfo(version).credit || versionInfo(version).name}</Text> : null}
        {verses ? (
          <View style={styles.footerNav}>
            <Button label="‹ Previous" variant="outline" onPress={() => go(-1)} style={{ flex: 1 }} />
            <Button label="Next ›" variant="outline" onPress={() => go(1)} style={{ flex: 1 }} />
          </View>
        ) : null}
        <Text style={[styles.hint, { color: c.muted }]}>
          Tap a word to select it, tap another to extend. Tap a verse number for the whole verse. Underlined words have friends' notes.
        </Text>
      </ScrollView>

      {sel ? (
        <View style={[styles.actions, { backgroundColor: c.card, borderTopColor: c.border }]}>
          <View style={styles.swatches}>
            {COLORS.map((col) => (
              <Swatch key={col} color={col} onPress={() => highlight(col)} selected={mine.find(sameRange)?.color === col} />
            ))}
          </View>
          <View style={styles.actionRow}>
            <Button label="Note" onPress={() => openEditor(mine.find(sameRange) || draft('yellow'))} style={{ flex: 1 }} />
            <Button label="Copy" variant="outline" onPress={copy} style={{ flex: 1 }} />
            {/* Commentary (src/features/commentary): opens at the selected verses; the selection stays for coming back. */}
            <Button
              label="Commentary"
              variant="outline"
              style={{ flex: 1 }}
              onPress={() => router.push({ pathname: '/commentary', params: { book, chapter: String(chapter), verse: String(sel.start.verse), sv: String(sel.start.verse), sw: String(sel.start.word), ev: String(sel.end.verse), ew: String(sel.end.word) } })}
            />
            {!chinese ? <Button label="Dictionary" variant="outline" onPress={() => dictionary(sel)} style={{ flex: 1 }} /> : null /* word tools */}
            {/* Chat: send the selected verses to a chat (features/chat/nav.ts) */}
            <Button label="Share" variant="outline" style={{ flex: 1 }} onPress={() => {
              shareVerseToChat(app.api, { book, chapter, version, label: versionInfo(version).short, start: sel.start.verse, end: sel.end.verse, text: quoteOf(tokens, sel.start, sel.end).slice(0, 2000), parts: { main: partsOf(tokens, sel.start, sel.end) } });
              setSel(null);
            }} />
            <Button label="✕" variant="plain" onPress={() => setSel(null)} />
          </View>
        </View>
      ) : null}

      <Modal visible={!!atNotes} transparent animationType="slide" onRequestClose={() => setNotesAt(null)}>
        <Pressable style={styles.backdrop} onPress={() => setNotesAt(null)}>
          <Pressable style={[styles.sheet, { backgroundColor: c.background }]} onPress={() => {}}>
            <ScrollView contentContainerStyle={{ gap: 12 }}>
              {atNotes?.mine.map((n) => (
                <Card key={n.id} accent={c.highlight[n.color]}>
                  <Text style={[styles.sheetRef, { color: c.muted }]}>{noteRef(n, chinese)} · Mine</Text>
                  <Text style={{ color: c.text, fontStyle: 'italic' }}>“{n.quote}”</Text>
                  {n.body ? <Text style={{ color: c.text, fontSize: 15 }}>{n.body}</Text> : null}
                  <View style={styles.actionRow}>
                    <Button label="Edit" variant="outline" onPress={() => openEditor(n)} style={{ flex: 1 }} />
                    <Button
                      label="Remove"
                      variant="danger"
                      style={{ flex: 1 }}
                      onPress={async () => {
                        await app.deleteNote(n.id).catch((e) => setError(e?.message));
                        setNotesAt(null);
                      }}
                    />
                  </View>
                </Card>
              ))}
              {atNotes?.friends.map((n) => (
                <Card key={n.id} accent={c.highlight[n.color]}>
                  <Text style={[styles.sheetRef, { color: c.muted }]}>
                    {noteRef(n, chinese)} · {n.author?.displayName || 'Friend'}
                  </Text>
                  <Text style={{ color: c.text, fontStyle: 'italic' }}>“{n.quote}”</Text>
                  {n.body ? <Text style={{ color: c.text, fontSize: 15 }}>{n.body}</Text> : null}
                </Card>
              ))}
              <View style={styles.actionRow}>
                <Button
                  label="Select from here"
                  variant="outline"
                  style={{ flex: 1 }}
                  onPress={() => {
                    if (notesAt) setSel({ anchor: notesAt, start: notesAt, end: notesAt });
                    setNotesAt(null);
                  }}
                />
                <Button label="Close" style={{ flex: 1 }} onPress={() => setNotesAt(null)} />
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  arrow: { width: 36, alignItems: 'center' },
  arrowText: { fontSize: 30, lineHeight: 34 },
  pill: { flexShrink: 1, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18 },
  pillText: { fontSize: 15, fontWeight: '600' },
  page: { padding: 20, paddingBottom: 48, gap: 14, maxWidth: 720, width: '100%', alignSelf: 'center' },
  title: { fontSize: 26, fontWeight: '700', marginBottom: 4 },
  para: {},
  vnum: { fontWeight: '700' },
  credit: { fontSize: 12, marginTop: 12 },
  footerNav: { flexDirection: 'row', gap: 12, marginTop: 8 },
  hint: { fontSize: 12, lineHeight: 17, marginTop: 4 },
  actions: { borderTopWidth: StyleSheet.hairlineWidth, padding: 12, gap: 10 },
  swatches: { flexDirection: 'row', justifyContent: 'space-around' },
  actionRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { maxHeight: '75%', padding: 16, paddingBottom: 32, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  sheetRef: { fontSize: 13, fontWeight: '600' },
});
