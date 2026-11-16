// The note editor, as the web app's sheet (public/app.js noteEditor): the place, the words on their colour, the
// colours, the note's text, the commentary quotes in it listed as links below, and Delete / Cancel / Save. Saved on
// the device at once, and sent to the server now or once back online.
import { router } from 'expo-router';
import { useState } from 'react';
import { KEYBOARD_BEHAVIOR } from '../lib/keyboard';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';

import { QuoteLink } from '../components/notes';
import { confirmSheet, FilledButton, RouteSheet, SheetActions, SheetTitle, TextButton, toast } from '../components/overlay';
import { NO_RING, Swatch } from '../components/ui';
import { COLORS, type Color } from '../lib/bible';
import { noteTitle, quoteRefs } from '../lib/format';
import { t, useLang } from '../lib/i18n';
import { useApp } from '../state/AppState';
import { useColors } from '../theme';

export default function NoteEditor() {
  const c = useColors();
  useLang();
  const { draft, setDraft, saveNote, deleteNote, myNotes, versionInfo } = useApp();
  const [color, setColor] = useState<Color>(draft?.color || 'yellow');
  const [body, setBody] = useState(draft?.body || '');
  const [focused, setFocused] = useState(false);
  const close = () => (router.canGoBack() ? router.back() : router.navigate('/'));

  if (!draft) {
    return (
      <RouteSheet label="Edit note">
        <Text style={{ color: c.muted, fontSize: 16 }}>{t('No note is open.')}</Text>
      </RouteSheet>
    );
  }
  const exists = myNotes.some((n) => n.id === draft.id);
  const quotes = quoteRefs(body);

  const save = async () => {
    await saveNote({ ...draft, color, body: body.trim() });
    setDraft(null);
    close();
  };
  const remove = async () => {
    if (!(await confirmSheet({ title: 'Delete this note?', message: draft.quote }))) return;
    await deleteNote(draft.id);
    setDraft(null);
    close();
    toast('Note deleted');
  };

  return (
    <KeyboardAvoidingView style={StyleSheet.absoluteFill} behavior={KEYBOARD_BEHAVIOR}>
      <RouteSheet label="Edit note">
        <SheetTitle>{noteTitle(draft, versionInfo)}</SheetTitle>
        {/* .quote, on the colour chosen */}
        <View style={[styles.quote, { backgroundColor: c.highlight[color] }]}>
          <Text style={[styles.quoteText, { color: c.text }]}>{draft.quote}</Text>
        </View>
        <View style={{ height: 14 }} />
        {/* .swatches { gap 12px; margin: 4px 0 16px } */}
        <View style={styles.swatches} accessibilityRole="radiogroup" accessibilityLabel={t('Highlight color')}>
          {COLORS.map((col) => (
            <Swatch key={col} color={col} selected={col === color} onPress={() => setColor(col)} />
          ))}
        </View>
        {/* .field: Note, and its box (at least 120 high) */}
        {/* (14px under it, and the 5.4px a text box leaves below itself on its line, as an inline-block) */}
        <View style={{ marginBottom: 19.4 }}>
          <Text style={[styles.label, { color: c.muted }]}>{t('Note')}</Text>
          <TextInput
            value={body}
            onChangeText={setBody}
            placeholder={t('Write a note (optional)')}
            placeholderTextColor={c.muted}
            multiline
            maxLength={10000}
            autoFocus
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            style={[styles.input, NO_RING, { color: c.text, borderColor: focused ? c.primary : c.border, backgroundColor: c.surface }]}
          />
        </View>
        {quotes.length ? (
          <View style={{ marginTop: -4, marginBottom: 14 }}>
            <Text style={[styles.section, { color: c.muted }]}>{t('Quoted from commentary')}</Text>
            {quotes.map((q, i) => (
              <Text key={i} style={{ color: c.muted, fontSize: 15, marginVertical: 6 }}>
                <QuoteLink q={q} />
                {` — ${q.name}`}
              </Text>
            ))}
          </View>
        ) : null}
        <SheetActions>
          {exists ? <TextButton label="Delete" danger onPress={remove} /> : null}
          <View style={{ flex: 1 }} />
          <TextButton label="Cancel" onPress={close} />
          <FilledButton label="Save" onPress={save} />
        </SheetActions>
      </RouteSheet>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  quote: { borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12 },
  quoteText: { fontSize: 17, lineHeight: 24.65 },
  swatches: { flexDirection: 'row', gap: 12, marginTop: 4, marginBottom: 16 },
  label: { fontSize: 14, lineHeight: 20.3, marginBottom: 6 },
  section: { fontSize: 16, fontWeight: '500', marginTop: 18, marginBottom: 12 },
  input: { borderWidth: 1, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, fontSize: 17, lineHeight: 24.65, minHeight: 120, textAlignVertical: 'top' },
});
