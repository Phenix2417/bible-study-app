// The shelf's small pieces of interface: a sheet from the bottom, its option rows, a name or number typed in a sheet,
// a question to confirm, a short message (toast), a book's cover.
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from 'react';
import { Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../../components/ui';
import { t } from '../../lib/i18n';
import { useColors } from '../../theme';
import type { ShelfBook } from './store';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function Sheet({ visible, onClose, title, children, scroll = true }: { visible: boolean; onClose: () => void; title?: string; children: ReactNode; scroll?: boolean }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('Close')}>
          <Pressable style={[styles.sheet, { backgroundColor: c.background, paddingBottom: 20 + insets.bottom }]} onPress={() => {}}>
            {title ? <Text style={[styles.sheetTitle, { color: c.text }]}>{title}</Text> : null}
            {scroll ? <ScrollView contentContainerStyle={{ gap: 10 }} keyboardShouldPersistTaps="handled">{children}</ScrollView> : <View style={{ gap: 10, flexShrink: 1 }}>{children}</View>}
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function OptionRow({ icon, label, onPress, detail, on, danger }: { icon: IconName; label: string; onPress: () => void; detail?: string | null; on?: boolean; danger?: boolean }) {
  const c = useColors();
  const color = danger ? c.danger : on ? c.primary : c.text;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.row, { backgroundColor: pressed ? c.surface : on ? c.card : 'transparent' }]}>
      <Ionicons name={icon} size={21} color={color} />
      <Text style={[styles.rowLabel, { color }]} numberOfLines={2}>{label}</Text>
      {detail ? <Text style={{ color: c.muted, fontSize: 13 }} numberOfLines={1}>{detail}</Text> : null}
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, color, size = 24, style }: { icon: IconName; label: string; onPress: () => void; color?: string; size?: number; style?: ViewStyle }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8} style={({ pressed }) => [{ padding: 8, opacity: pressed ? 0.5 : 1 }, style]}>
      <Ionicons name={icon} size={size} color={color || c.text} />
    </Pressable>
  );
}

/* ----- Questions in a sheet ----- */
type Ask =
  | { kind: 'confirm'; title: string; message: string; action: string; danger: boolean; resolve: (ok: boolean) => void }
  | { kind: 'text'; title: string; value: string; action: string; label?: string; numeric?: boolean; resolve: (v: string | null) => void };
let asking: Ask | null = null;
const askListeners = new Set<() => void>();
const setAsk = (a: Ask | null) => { asking = a; askListeners.forEach((f) => f()); };
export const confirmSheet = (o: { title: string; message: string; action?: string; danger?: boolean }) =>
  new Promise<boolean>((resolve) => setAsk({ kind: 'confirm', action: o.action || 'Delete', danger: o.danger ?? true, title: o.title, message: o.message, resolve }));
export const askText = (title: string, value: string, action: string, o: { label?: string; numeric?: boolean } = {}) =>
  new Promise<string | null>((resolve) => setAsk({ kind: 'text', title, value, action, ...o, resolve }));

/** Put once on each screen that asks (it shows the question being asked). */
export function AskHost() {
  const c = useColors();
  const a = useSyncExternalStore((f) => (askListeners.add(f), () => askListeners.delete(f)), () => asking, () => asking);
  const [value, setValue] = useState('');
  useEffect(() => { if (a?.kind === 'text') setValue(a.value); }, [a]);
  if (!a) return null;
  const close = (v: any) => { setAsk(null); (a.resolve as (x: any) => void)(v); };
  return (
    <Sheet visible onClose={() => close(a.kind === 'confirm' ? false : null)} title={t(a.title)}>
      {a.kind === 'confirm' ? <Text style={{ color: c.text, fontSize: 15, lineHeight: 22 }}>{a.message}</Text> : (
        <TextInput
          value={value}
          onChangeText={setValue}
          autoFocus
          selectTextOnFocus
          keyboardType={a.numeric ? 'number-pad' : 'default'}
          onSubmitEditing={() => value.trim() && close(value.trim())}
          placeholder={a.label}
          placeholderTextColor={c.muted}
          style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.card }]}
        />
      )}
      <View style={styles.actions}>
        <Button label={t('Cancel')} variant="plain" onPress={() => close(a.kind === 'confirm' ? false : null)} />
        <Button label={t(a.action)} variant={a.kind === 'confirm' && a.danger ? 'danger' : 'primary'} onPress={() => (a.kind === 'confirm' ? close(true) : value.trim() && close(value.trim()))} />
      </View>
    </Sheet>
  );
}

/* ----- Toast ----- */
let toastText = '';
let toastTimer: ReturnType<typeof setTimeout> | null = null;
const toastListeners = new Set<() => void>();
export function toast(text: string) {
  toastText = t(text);
  toastListeners.forEach((f) => f());
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastText = ''; toastListeners.forEach((f) => f()); }, 3200);
}
export function ToastHost({ bottom = 24 }: { bottom?: number }) {
  const c = useColors();
  const text = useSyncExternalStore((f) => (toastListeners.add(f), () => toastListeners.delete(f)), () => toastText, () => toastText);
  if (!text) return null;
  return (
    <View pointerEvents="none" style={[styles.toastWrap, { bottom }]}>
      <View accessibilityLiveRegion="polite" style={[styles.toast, { backgroundColor: c.text }]}>
        <Text style={{ color: c.background, fontSize: 14 }}>{text}</Text>
      </View>
    </View>
  );
}

/* ----- A book's cover: its picture, or one made from its title on a colour chosen from it ----- */
const TILE_COLORS = ['#3d5a80', '#7b4b94', '#2f6f62', '#9c4a3c', '#5b6b2f', '#8a5a2b', '#38577a', '#6d3f5b'];
export function Cover({ book, uri, width }: { book: Pick<ShelfBook, 'title' | 'author' | 'format' | 'local'>; uri?: string | null; width: number }) {
  let h = 0;
  for (const ch of book.title) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return (
    <View style={[styles.cover, { width, height: Math.round(width * 1.5), backgroundColor: TILE_COLORS[h % TILE_COLORS.length] }]}>
      {uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
      ) : (
        <View style={{ padding: 10, gap: 6 }}>
          <Text style={styles.tileTitle} numberOfLines={5}>{book.title}</Text>
          {book.author ? <Text style={styles.tileAuthor} numberOfLines={2}>{book.author}</Text> : null}
        </View>
      )}
      <View style={styles.fmt}><Text style={styles.fmtText}>{book.format.toUpperCase()}</Text></View>
      {book.local ? (
        <View style={styles.local} accessibilityLabel={t('On this device only')}><Ionicons name="phone-portrait-outline" size={12} color="#fff" /></View>
      ) : null}
    </View>
  );
}

export const fileSize = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { maxHeight: '85%', padding: 16, borderTopLeftRadius: 20, borderTopRightRadius: 20, width: '100%', maxWidth: 720, alignSelf: 'center' },
  sheetTitle: { fontSize: 20, fontWeight: '700', marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingHorizontal: 10, borderRadius: 12 },
  rowLabel: { fontSize: 16, flex: 1 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
  toastWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: 20 },
  toast: { borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10, maxWidth: 520, opacity: 0.94 },
  cover: { borderRadius: 6, overflow: 'hidden', justifyContent: 'flex-start' },
  tileTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  tileAuthor: { color: 'rgba(255,255,255,0.85)', fontSize: 12 },
  fmt: { position: 'absolute', right: 4, bottom: 4, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 },
  local: { position: 'absolute', left: 4, bottom: 4, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 4, padding: 2 },
  fmtText: { color: '#fff', fontSize: 9, fontWeight: '700', letterSpacing: 0.5 },
});

/** The shelf's questions and messages, over every screen (put once, in the root layout). */
export function ShelfOverlays() {
  return (
    <>
      <AskHost />
      <ToastHost bottom={80} />
    </>
  );
}
