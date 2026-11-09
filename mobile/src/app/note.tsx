// The note editor (as the web app's noteEditor): the words, a colour, the note's text, and the commentary quotes in
// it listed as links below. Saved on the device at once, and sent to the server now or once back online.
import { router, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { NoteBody } from '../components/notes';
import { confirmSheet, toast } from '../components/overlay';
import { Button, Swatch } from '../components/ui';
import { COLORS, type Color } from '../lib/bible';
import { noteTitle, quoteRefs } from '../lib/format';
import { t, useLang } from '../lib/i18n';
import { useApp } from '../state/AppState';
import { useColors } from '../theme';

export default function NoteEditor() {
  const c = useColors();
  useLang();
  const nav = useNavigation();
  const { draft, setDraft, saveNote, deleteNote, myNotes, versionInfo } = useApp();
  const [color, setColor] = useState<Color>(draft?.color || 'yellow');
  const [body, setBody] = useState(draft?.body || '');
  useEffect(() => nav.setOptions({ title: t('Edit note') }), [nav]);

  if (!draft) {
    return (
      <View style={[styles.page, { backgroundColor: c.background }]}>
        <Text style={{ color: c.muted }}>{t('No note is open.')}</Text>
      </View>
    );
  }
  const exists = myNotes.some((n) => n.id === draft.id);
  const quotes = quoteRefs(body);

  const save = async () => {
    await saveNote({ ...draft, color, body: body.trim() });
    setDraft(null);
    router.back();
  };
  const remove = async () => {
    if (!(await confirmSheet({ title: 'Delete this note?', message: draft.quote }))) return;
    await deleteNote(draft.id);
    setDraft(null);
    router.back();
    toast('Note deleted');
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <Text style={[styles.ref, { color: c.text }]}>{noteTitle(draft, versionInfo)}</Text>
        <View style={[styles.quote, { borderLeftColor: c.highlight[color], backgroundColor: c.card }]}>
          <Text style={{ color: c.text, fontSize: 16, lineHeight: 23 }}>{draft.quote}</Text>
          {draft.alt ? <Text style={{ color: c.muted, fontSize: 16, lineHeight: 23 }}>{draft.alt.quote}</Text> : null}
        </View>
        <View style={styles.swatches} accessibilityLabel={t('Highlight color')}>
          {COLORS.map((col) => (
            <Swatch key={col} color={col} selected={col === color} onPress={() => setColor(col)} size={34} />
          ))}
        </View>
        <Text style={[styles.label, { color: c.muted }]}>{t('Note')}</Text>
        <TextInput
          value={body}
          onChangeText={setBody}
          placeholder={t('Write a note (optional)')}
          placeholderTextColor={c.muted}
          multiline
          maxLength={10000}
          autoFocus
          style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.card }]}
        />
        {quotes.length ? (
          <View style={{ gap: 6 }}>
            <Text style={[styles.label, { color: c.muted }]}>{t('Quoted from commentary')}</Text>
            {quotes.map((q, i) => (
              <NoteBody key={i} body={body.slice(q.index, q.index + q.length)} />
            ))}
          </View>
        ) : null}
        <View style={styles.actions}>
          {exists ? <Button label="Delete" variant="danger" onPress={remove} style={{ borderWidth: 0, paddingHorizontal: 8 }} /> : null}
          <View style={{ flex: 1 }} />
          <Button label="Cancel" variant="plain" onPress={() => router.back()} />
          <Button label="Save" onPress={save} style={{ minWidth: 100 }} />
        </View>
        <Text style={[styles.hint, { color: c.muted }]}>{t('Friends you share with see this note in their reader and Notes list.')}</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 20, gap: 14, flexGrow: 1, maxWidth: 720, width: '100%', alignSelf: 'center' },
  ref: { fontSize: 20, fontWeight: '600' },
  quote: { borderLeftWidth: 4, borderRadius: 8, padding: 12, gap: 6 },
  swatches: { flexDirection: 'row', gap: 14 },
  label: { fontSize: 13, fontWeight: '600' },
  input: { borderWidth: 1, borderRadius: 12, padding: 12, fontSize: 16, minHeight: 160, textAlignVertical: 'top' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  hint: { fontSize: 13 },
});
