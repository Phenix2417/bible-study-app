import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, ErrorText, Swatch } from '../components/ui';
import { COLORS, noteRef, type Color } from '../lib/bible';
import { QuoteLinks } from '../features/commentary/QuoteText';
import { useApp } from '../state/AppState';
import { useColors } from '../theme';

export default function NoteEditor() {
  const c = useColors();
  const { draft, saveNote, deleteNote, myNotes, isChinese, versionInfo } = useApp();
  const [color, setColor] = useState<Color>(draft?.color || 'yellow');
  const [body, setBody] = useState(draft?.body || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!draft) {
    return (
      <View style={[styles.page, { backgroundColor: c.background }]}>
        <Text style={{ color: c.muted }}>No note is open.</Text>
      </View>
    );
  }
  const exists = myNotes.some((n) => n.id === draft.id);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      router.back();
    } catch (e: any) {
      setError(e?.message || 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <Text style={[styles.ref, { color: c.muted }]}>
          {noteRef(draft, isChinese(draft.version))} · {versionInfo(draft.version).short}
        </Text>
        <View style={[styles.quote, { borderLeftColor: c.highlight[color], backgroundColor: c.card }]}>
          <Text style={{ color: c.text, fontSize: 16, lineHeight: 23, fontStyle: 'italic' }}>{draft.quote}</Text>
        </View>
        <View style={styles.swatches}>
          {COLORS.map((col) => (
            <Swatch key={col} color={col} selected={col === color} onPress={() => setColor(col)} size={34} />
          ))}
        </View>
        <TextInput
          value={body}
          onChangeText={setBody}
          placeholder="Write your note…"
          placeholderTextColor={c.muted}
          multiline
          autoFocus={!exists}
          style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.card }]}
        />
        {/* Commentary quotes in the note, as links to where they were quoted (src/features/commentary/QuoteText). */}
        <QuoteLinks body={body} />
        <ErrorText>{error}</ErrorText>
        <Button label="Save" busy={busy} onPress={() => run(() => saveNote({ ...draft, color, body }))} />
        {exists ? <Button label="Delete note" variant="danger" disabled={busy} onPress={() => run(() => deleteNote(draft.id))} /> : null}
        <Text style={[styles.hint, { color: c.muted }]}>Friends you share with see this note in their reader and Notes list.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 20, gap: 16, flexGrow: 1 },
  ref: { fontSize: 14, fontWeight: '600' },
  quote: { borderLeftWidth: 4, borderRadius: 8, padding: 12 },
  swatches: { flexDirection: 'row', gap: 14 },
  input: { borderWidth: 1, borderRadius: 12, padding: 12, fontSize: 16, minHeight: 160, textAlignVertical: 'top' },
  hint: { fontSize: 13 },
});
