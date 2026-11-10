// A shelf note as the web app's note cards show it (app.js noteCard: .card, .note-top, .card-head, .note-under, .quote,
// .note-body), its time (noteTime), the Mine / Friends' switch (.segmented) and a note's ⋯ (Edit note, Share to chat,
// Delete).
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { getLang } from '../../lib/i18n';
import { useColors } from '../../theme';
import { t } from './strings';
import type { BookNote } from './store';
import { font, MoreBtn, type MenuEntry } from './ui';

const edited = (n: BookNote) => !!(n.updatedAt && n.createdAt && n.updatedAt - n.createdAt > 60000);
const stamp = (n: BookNote) => (edited(n) ? n.updatedAt : n.createdAt) || n.updatedAt || 0;
export const newestFirst = (x: BookNote, y: BookNote) => (y.createdAt || y.updatedAt || 0) - (x.createdAt || x.updatedAt || 0);
/** "Today, 2:41 PM", "Nov 6, 2:41 PM" this year, "Nov 6, 2025" before; "Edited …" once changed after it was made. */
export function noteTime(n: BookNote) {
  const ed = edited(n);
  const d = new Date(stamp(n) || Date.now()), now = new Date();
  const today = d.toDateString() === now.toDateString();
  const opts: Intl.DateTimeFormatOptions = today ? { hour: 'numeric', minute: '2-digit' }
    : d.getFullYear() === now.getFullYear() ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
    : { year: 'numeric', month: 'short', day: 'numeric' };
  const locale = getLang() === 'zh' ? 'zh-CN' : undefined;
  return t(`${ed ? 'Edited ' : ''}${today ? (ed ? 'today, ' : 'Today, ') : ''}${d.toLocaleString(locale, opts)}`);
}
/** A notes page's subtitle: "16 in <book>" (or "Shelf · 16"); just the name when there are none. */
export const notesCount = (k: number, where: string, inBook: boolean) =>
  (!k ? where : inBook && getLang() !== 'zh' ? `${k} in ${where}` : `${where} · ${k}${getLang() === 'zh' ? ' 条' : ''}`);

export function BookNoteCard({ n, title, over, under, friend, onPress, menu }: {
  n: BookNote; title: string; over?: string | null; under?: string | null; friend?: boolean; onPress?: (() => void) | null; menu?: MenuEntry[];
}) {
  const c = useColors();
  return (
    <Pressable disabled={!onPress} onPress={onPress || undefined} style={[styles.card, { backgroundColor: c.surface }]}>
      <View style={styles.top}>
        <Text style={[font(13), { color: c.muted, flex: 1 }]}>{over || ''}</Text>
        <Text style={[font(13), { color: c.muted, textAlign: 'right' }]}>{noteTime(n)}</Text>
      </View>
      <View style={styles.head}>
        <Text style={[font(17, '500'), { color: c.text, flexShrink: 1 }]}>{title}</Text>
        {friend ? <Text style={[font(15, '500'), { color: c.primary }]}>{n.author?.displayName || t('Someone')}</Text> : null}
        {menu ? <View style={{ marginLeft: 'auto', marginVertical: -10, marginRight: -10, alignSelf: 'center' }}><MoreBtn lang={false} items={() => menu} /></View> : null}
      </View>
      {under ? <Text style={[font(14), { color: c.muted, marginTop: -4, marginBottom: 10 }]}>{under}</Text> : null}
      <View style={[styles.quote, { backgroundColor: c.highlight[n.color] }]}><Text style={[font(17), { color: c.text }]}>{n.quote}</Text></View>
      {n.body ? <Text style={[font(17), { color: c.text, opacity: 0.85, marginTop: 12 }]}>{n.body}</Text> : null}
    </Pressable>
  );
}

/** Two choices side by side in a rounded outline, the chosen one filled (.segmented). */
export function Segmented<T extends string>({ value, options, onChange, style }: { value: T; options: [T, string][]; onChange: (v: T) => void; style?: object }) {
  const c = useColors();
  return (
    <View style={[styles.seg, { borderColor: c.muted }, style]}>
      {options.map(([v, label]) => (
        <Pressable key={v} accessibilityRole="button" accessibilityState={{ selected: v === value }} onPress={() => onChange(v)}
          style={[styles.segBtn, { backgroundColor: v === value ? c.pill : 'transparent' }]}>
          <Text style={[font(16, '500'), { color: c.text, textAlign: 'center' }]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** For a sheet's swatches: the swatch (.swatch, 34px; a ring in the text colour round the one chosen). */
export function SwatchDot({ color, on, onPress, size = 34, label }: { color: string; on?: boolean; onPress: () => void; size?: number; label?: string }) {
  const c = useColors();
  const [down, setDown] = useState(false);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!on }} onPress={onPress} onPressIn={() => setDown(true)} onPressOut={() => setDown(false)}
      style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: on ? c.text : 'transparent', backgroundColor: color, opacity: down ? 0.9 : 1 }} />
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 24, paddingVertical: 18, paddingHorizontal: 18 },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 16, marginTop: -4, marginBottom: 6 },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 10 },
  quote: { borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12 },
  seg: { flexDirection: 'row', borderWidth: 1, borderRadius: 22, overflow: 'hidden' },
  segBtn: { flex: 1, padding: 10 },
});
