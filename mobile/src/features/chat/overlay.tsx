// Sheets (bottom panels), confirmations and short notices for Chat, opened from anywhere as the web app's openSheet():
// openSheet((close) => <…/>). <ChatOverlay/> (in the root layout) draws them. (React Native's Alert has no buttons on
// the web, so confirmations are sheets too.)
import { useSyncExternalStore, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../../components/ui';
import { t, useLang } from '../../lib/i18n';
import { useColors } from '../../theme';
import { useChatStore } from './store';

type Sheet = { id: number; render: (close: () => void) => ReactNode; onClose?: () => void; scroll: boolean };
let sheets: Sheet[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

/** Open a sheet; resolves nothing. Returns its close(). */
export function openSheet(render: (close: () => void) => ReactNode, opts: { onClose?: () => void; scroll?: boolean } = {}) {
  const id = nextId++;
  const close = () => {
    const s = sheets.find((x) => x.id === id);
    if (!s) return;
    sheets = sheets.filter((x) => x.id !== id);
    emit();
    s.onClose?.();
  };
  sheets = [...sheets, { id, render, onClose: opts.onClose, scroll: opts.scroll !== false }];
  emit();
  return close;
}

/** Ask before doing something that can't be undone. */
export function confirmSheet({ title, message, action = 'Delete' }: { title: string; message?: string; action?: string }) {
  return new Promise<boolean>((resolve) => {
    let answered = false;
    const answer = (v: boolean, close: () => void) => {
      answered = true;
      close();
      resolve(v);
    };
    openSheet(
      (close) => (
        <View style={{ gap: 14 }}>
          <SheetTitle>{t(title)}</SheetTitle>
          {message ? <Muted>{t(message)}</Muted> : null}
          <View style={styles.actions}>
            <View style={{ flex: 1 }} />
            <Button label={t('Cancel')} variant="plain" onPress={() => answer(false, close)} />
            <Button label={t(action)} variant="danger" onPress={() => answer(true, close)} />
          </View>
        </View>
      ),
      { onClose: () => !answered && resolve(false) },
    );
  });
}

export function SheetTitle({ children }: { children: ReactNode }) {
  const c = useColors();
  return <Text style={{ color: c.text, fontSize: 19, fontWeight: '700' }}>{children}</Text>;
}
export function Muted({ children, style }: { children: ReactNode; style?: any }) {
  const c = useColors();
  return <Text style={[{ color: c.muted, fontSize: 14, lineHeight: 20 }, style]}>{children}</Text>;
}

function SheetView({ sheet }: { sheet: Sheet }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const close = () => {
    sheets = sheets.filter((x) => x.id !== sheet.id);
    emit();
    sheet.onClose?.();
  };
  const body = sheet.render(close);
  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Pressable style={styles.backdrop} onPress={close} accessibilityLabel={t('Close')}>
          <Pressable style={[styles.sheet, { backgroundColor: c.background, paddingBottom: 20 + insets.bottom }]} onPress={() => {}}>
            {sheet.scroll ? (
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
                {body}
              </ScrollView>
            ) : (
              body
            )}
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function ChatOverlay() {
  useLang();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const list = useSyncExternalStore(
    (f) => (listeners.add(f), () => listeners.delete(f)),
    () => sheets,
    () => sheets,
  );
  const { toast } = useChatStore();
  return (
    <>
      {list.map((s) => (
        <SheetView key={s.id} sheet={s} />
      ))}
      {toast ? (
        <View pointerEvents="none" style={[styles.toastWrap, { bottom: 90 + insets.bottom }]}>
          <View style={[styles.toast, { backgroundColor: c.text }]}>
            <Text style={{ color: c.background, fontSize: 14 }}>{t(toast.text)}</Text>
          </View>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { maxHeight: '85%', padding: 18, borderTopLeftRadius: 20, borderTopRightRadius: 20, width: '100%', maxWidth: 640, alignSelf: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  toastWrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  toast: { borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10, maxWidth: 520 },
});
