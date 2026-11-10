// Writing a note on words in a book (or changing its colour), in a sheet: kept with the book, private like it (the web
// app's noteEditor: where it is, the words in their colour, the colours, the note, Delete / Cancel / Save).
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Text, View } from 'react-native';

import { COLORS, type Color } from '../../lib/bible';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { SwatchDot } from './noteCards';
import { bookById, deleteBookNote, getShelf, openedBook, saveBookNote, type BookNote } from './store';
import { t } from './strings';
import { confirmSheet, Field, FilledBtn, font, Sheet, SheetActions, Spacer, TextBtn, toast } from './ui';

export function BookNoteEditor({ note, where, onClose }: { note: BookNote | null; where?: string; onClose: () => void }) {
  const c = useColors();
  const app = useApp();
  const ctx = { api: app.api, server: app.server };
  const [color, setColor] = useState<Color>('yellow');
  const [body, setBody] = useState('');
  useEffect(() => { setColor(note?.color || 'yellow'); setBody(note?.body || ''); }, [note?.id]);
  if (!note) return null;
  const exists = (getShelf().notes[note.lib] || []).some((n) => n.id === note.id);
  const b = bookById(note.lib);
  const title = b?.title || 'Book';
  const ch = where ?? (b?.format === 'pdf' ? t(`Page ${note.page || note.chapter + 1}`) : openedBook(note.lib)?.chapterTitle(note.chapter));
  const heading = ch && ch !== title ? `${title} · ${ch}` : title;
  const save = () => {
    onClose();
    saveBookNote(ctx, { ...note, color, body: body.trim() }).catch((e: any) => toast(t(`Couldn't save the note: ${e?.message || e}`)));
  };
  const remove = async () => {
    if (!(await confirmSheet({ title: 'Delete this note?', message: note.quote }))) return;
    onClose();
    deleteBookNote(ctx, note).then(() => toast('Note deleted')).catch(() => toast("Couldn't delete the note. Try again when you're connected."));
  };
  return (
    <Sheet visible onClose={onClose} title={heading} label="Edit note">
      <View style={{ borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12, backgroundColor: c.highlight[color] }}>
        <Text style={[font(17), { color: c.text }]}>{note.quote}</Text>
      </View>
      <View style={{ height: 14 }} />
      <View accessibilityRole="radiogroup" accessibilityLabel={t('Highlight color')} style={{ flexDirection: 'row', gap: 12, marginTop: 4, marginBottom: 16 }}>
        {COLORS.map((col) => <SwatchDot key={col} label={t(col)} color={c.highlight[col]} on={col === color} onPress={() => setColor(col)} />)}
      </View>
      <Field label={t('Note')} value={body} onChangeText={setBody} placeholder={t('Write a note (optional)')} multiline autoFocus maxLength={10000}
        style={{ minHeight: 120, textAlignVertical: 'top' }} />
      <SheetActions>
        {exists ? <TextBtn label={t('Delete')} danger onPress={remove} /> : null}
        <Spacer />
        <TextBtn label={t('Cancel')} onPress={onClose} />
        <FilledBtn label={t('Save')} onPress={save} />
      </SheetActions>
    </Sheet>
  );
}

/* ----- The editor over any screen (a note's ⋯ → Edit note closes the page the note was on, as the web app's) ----- */
let editingNow: { note: BookNote; where?: string } | null = null;
const editListeners = new Set<() => void>();
const setEditing = (x: typeof editingNow) => { editingNow = x; editListeners.forEach((f) => f()); };
export const openBookNoteEditor = (note: BookNote, where?: string) => setEditing({ note, where });
export function BookNoteEditorHost() {
  const x = useSyncExternalStore((f) => (editListeners.add(f), () => editListeners.delete(f)), () => editingNow, () => editingNow);
  return <BookNoteEditor note={x?.note || null} where={x?.where} onClose={() => setEditing(null)} />;
}
