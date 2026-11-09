// Writing a note on words in a book (or changing its colour), in a sheet: kept with the book, private like it.
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, ErrorText, Swatch } from '../../components/ui';
import { COLORS, type Color } from '../../lib/bible';
import { t } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { deleteBookNote, getShelf, saveBookNote, type BookNote } from './store';
import { Sheet, toast } from './ui';

export function BookNoteEditor({ note, where, onClose }: { note: BookNote | null; where?: string; onClose: () => void }) {
  const c = useColors();
  const app = useApp();
  const ctx = { api: app.api, server: app.server };
  const [color, setColor] = useState<Color>('yellow');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setColor(note?.color || 'yellow'); setBody(note?.body || ''); setError(''); }, [note?.id]);
  if (!note) return null;
  const exists = (getShelf().notes[note.lib] || []).some((n) => n.id === note.id);
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError('');
    try { await fn(); toast(done); onClose(); }
    catch (e: any) { setError(t(`Couldn't save the note: ${e?.message || e}`)); }
    finally { setBusy(false); }
  };
  return (
    <Sheet visible onClose={onClose} title={t(exists ? 'Edit note' : 'Note')}>
      {where ? <Text style={{ color: c.muted, fontSize: 13, fontWeight: '600' }}>{where}</Text> : null}
      <View style={[styles.quote, { borderLeftColor: c.highlight[color], backgroundColor: c.card }]}>
        <Text style={{ color: c.text, fontSize: 15, lineHeight: 22, fontStyle: 'italic' }} numberOfLines={8}>{note.quote}</Text>
      </View>
      <View style={styles.swatches}>
        {COLORS.map((col) => <Swatch key={col} color={col} selected={col === color} onPress={() => setColor(col)} size={32} />)}
      </View>
      <TextInput value={body} onChangeText={setBody} placeholder={t('Write a note (optional)')} placeholderTextColor={c.muted} multiline autoFocus={!exists}
        style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.card }]} />
      <ErrorText>{error}</ErrorText>
      <View style={styles.actions}>
        {exists ? <Button label={t('Delete')} variant="danger" disabled={busy} onPress={() => run(() => deleteBookNote(ctx, note), note.body ? 'Note deleted' : 'Highlight deleted')} /> : null}
        <View style={{ flex: 1 }} />
        <Button label={t('Cancel')} variant="plain" onPress={onClose} />
        <Button label={t('Save')} busy={busy} onPress={() => run(() => saveBookNote(ctx, { ...note, color, body }), body ? 'Saved' : 'Highlighted')} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  quote: { borderLeftWidth: 4, borderRadius: 8, padding: 12 },
  swatches: { flexDirection: 'row', gap: 14 },
  input: { borderWidth: 1, borderRadius: 12, padding: 12, fontSize: 16, minHeight: 120, textAlignVertical: 'top' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
