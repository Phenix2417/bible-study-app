// Edit your list: the person's commentaries in their order (press and hold one, then drag it to a new place), with
// Remove; below, the others to add, Chinese ones first. Ported from the web app's drawManage / enableHoldToDrag.
import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import { Alert, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '../../components/ui';
import { t } from '../../lib/i18n';
import { useColors } from '../../theme';
import { LANG_LABEL, LANG_ORDER } from './store';
import type { CommentaryMeta } from './text';

export function confirmAction(title: string, message: string, ok: string) {
  if (Platform.OS === 'web') return Promise.resolve(typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`));
  return new Promise<boolean>((resolve) =>
    Alert.alert(title, message, [
      { text: t('Cancel'), style: 'cancel', onPress: () => resolve(false) },
      { text: ok, style: 'destructive', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) }),
  );
}

type Drag = { id: string; from: number; dy: number };

export function EditList({
  list, ids, onChange, onDone, rename, remove,
}: {
  list: CommentaryMeta[];
  ids: string[];
  onChange: (ids: string[]) => void;
  onDone: () => void;
  rename: (id: string, name: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
}) {
  const c = useColors();
  const [drag, setDrag] = useState<Drag | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState('');
  const dragRef = useRef<Drag | null>(null);
  const heights = useRef<Record<string, number>>({});
  const idsRef = useRef(ids);
  idsRef.current = ids;
  const meta = (id: string) => list.find((x) => x.id === id)!;

  const rowH = () => {
    const hs = Object.values(heights.current);
    return (hs.length ? hs.reduce((a, b) => a + b, 0) / hs.length : 64) + 8; // (and the gap under it)
  };
  const target = (d: Drag) => Math.max(0, Math.min(idsRef.current.length - 1, d.from + Math.round(d.dy / rowH())));
  const granted = useRef(false); // (the finger has started dragging the held row)
  const update = (d: Drag | null) => {
    if (!d) granted.current = false;
    dragRef.current = d;
    setDrag(d);
  };
  const drop = () => {
    const d = dragRef.current;
    update(null);
    if (!d) return;
    const to = target(d);
    if (to === d.from) return;
    const next = idsRef.current.filter((x) => x !== d.id);
    next.splice(to, 0, d.id);
    onChange(next);
  };
  // Once a row is held, the finger's movement drags it (the list doesn't scroll meanwhile).
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponderCapture: () => !!dragRef.current,
      onMoveShouldSetPanResponderCapture: () => !!dragRef.current,
      onMoveShouldSetPanResponder: () => !!dragRef.current,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        granted.current = true;
      },
      onPanResponderMove: (_e, g) => {
        const d = dragRef.current;
        if (d) update({ ...d, dy: g.dy });
      },
      onPanResponderRelease: drop,
      onPanResponderTerminate: drop,
    }),
  ).current;

  const move = (i: number, d: number) => {
    if (!ids[i + d]) return;
    const next = [...ids];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };

  const ownActions = (x: CommentaryMeta) =>
    x.own ? (
      <>
        <Pressable accessibilityRole="button" accessibilityLabel={`${t('Rename')} ${x.name}`} hitSlop={6} onPress={() => setRenaming({ id: x.id, name: x.name })}>
          <Text style={[styles.icon, { color: c.primary }]}>✎</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(`Delete ${x.name}`)}
          hitSlop={6}
          onPress={async () => {
            if (!(await confirmAction(t('Delete this commentary?'), t('It goes from your list; the book it came from stays on your shelf.'), t('Delete')))) return;
            remove(x.id).catch((e) => setError(e?.message || String(e)));
          }}>
          <Text style={[styles.icon, { color: c.danger }]}>🗑</Text>
        </Pressable>
      </>
    ) : null;

  const info = (x: CommentaryMeta) => (
    <View style={{ flex: 1 }}>
      <Text style={[styles.name, { color: c.text }]}>{x.name}</Text>
      <Text style={[styles.about, { color: c.muted }]}>{`${LANG_LABEL[x.lang] || x.lang} · ${t(x.about)}`}</Text>
    </View>
  );

  const others = list.filter((x) => !ids.includes(x.id));
  const groups = LANG_ORDER.map((lang) => others.filter((x) => x.lang === lang))
    .concat([others.filter((x) => !LANG_ORDER.includes(x.lang))])
    .filter((g) => g.length);
  const at = drag ? target(drag) : -1;
  const h = rowH();

  return (
    <ScrollView scrollEnabled={!drag} contentContainerStyle={styles.page}>
      <View style={styles.head}>
        <Text style={[styles.title, { color: c.text }]}>{t('Edit your list')}</Text>
        <Button label={t('Done')} onPress={onDone} />
      </View>
      <Text style={[styles.hint, { color: c.muted }]}>{t('The first one opens by default. Press and hold a commentary, then drag it to change the order.')}</Text>
      {error ? <Text style={{ color: c.danger }}>{error}</Text> : null}
      {ids.length ? (
        <View accessibilityLabel={t('Your commentaries, in order')} {...pan.panHandlers}>
          {ids.map((id, i) => {
            const x = meta(id);
            const dragging = drag?.id === id;
            // (While one is dragged, the rows it passes move out of its way.)
            const shift = drag && !dragging ? (i > drag.from && i <= at ? -h : i < drag.from && i >= at ? h : 0) : 0;
            if (renaming?.id === id) {
              return (
                <View key={id} style={[styles.row, { borderColor: c.border, backgroundColor: c.card }]}>
                  <TextInput
                    value={renaming.name}
                    onChangeText={(name) => setRenaming({ id, name })}
                    autoFocus
                    maxLength={80}
                    style={[styles.input, { color: c.text, borderColor: c.border }]}
                  />
                  <Button label={t('Cancel')} variant="plain" onPress={() => setRenaming(null)} />
                  <Button
                    label={t('Save')}
                    onPress={() => {
                      const name = renaming.name.trim();
                      setRenaming(null);
                      if (name && name !== x.name) rename(id, name).catch((e) => setError(e?.message || String(e)));
                    }}
                  />
                </View>
              );
            }
            return (
              <Pressable
                key={id}
                accessibilityRole="adjustable"
                accessibilityLabel={t(`${x.name}, position ${i + 1} of ${ids.length}. Press and hold to drag, or use the arrow keys.`)}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                onAccessibilityAction={(e) => move(i, e.nativeEvent.actionName === 'increment' ? 1 : -1)}
                delayLongPress={300}
                onLongPress={() => {
                  if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
                  update({ id, from: i, dy: 0 });
                }}
                onPressOut={() => {
                  // (Let go without moving: nothing changes.)
                  setTimeout(() => dragRef.current && !granted.current && update(null), 50);
                }}
                onLayout={(e) => (heights.current[id] = e.nativeEvent.layout.height)}
                // @ts-expect-error (web only: arrow keys move the focused row, as in the web app)
                onKeyDown={(e: { key: string; preventDefault: () => void }) => {
                  const d = ({ ArrowUp: -1, ArrowDown: 1 } as Record<string, number>)[e.key];
                  if (d) { e.preventDefault(); move(i, d); }
                }}
                style={[
                  styles.row,
                  { borderColor: c.border, backgroundColor: c.card, transform: [{ translateY: dragging ? drag!.dy : shift }] },
                  Platform.OS === 'web' ? ({ userSelect: 'none', cursor: 'grab' } as object) : null,
                  dragging && { zIndex: 2, elevation: 4, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, borderColor: c.primary },
                ]}>
                <Text style={[styles.grip, { color: c.muted }]}>≡</Text>
                {info(x)}
                {ownActions(x)}
                <Pressable accessibilityRole="button" accessibilityLabel={t(`Remove ${x.name}`)} hitSlop={8} onPress={() => onChange(ids.filter((y) => y !== id))}>
                  <Text style={[styles.icon, { color: c.muted }]}>✕</Text>
                </Pressable>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <Text style={{ color: c.muted }}>{t('Your list is empty. Add commentaries below.')}</Text>
      )}
      {others.length ? <Text style={[styles.section, { color: c.muted }]}>{t('Add more')}</Text> : null}
      {groups.flat().map((x) => (
        <View key={x.id} style={[styles.row, { borderColor: c.border, backgroundColor: c.background }]}>
          {info(x)}
          {ownActions(x)}
          <Button label={t('Add')} variant="outline" onPress={() => onChange([...ids, x.id])} style={{ paddingVertical: 6 }} />
        </View>
      ))}
      {/* TODO(shelf): "Add a commentary" from a book on the shelf or a file (web app: addCommentarySheet). The server
          (POST /api/my-commentaries) only takes a commentary read from a shelf book — an EPUB/MOBI parsed on the phone
          (public/epub.js parseCommentaryBook) into an index of where each comment is in that book — so it needs the
          shelf's book reader first. shortCommentaryName() in ./text is ported for it. */}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 10, paddingBottom: 48, maxWidth: 720, width: '100%', alignSelf: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 20, fontWeight: '700' },
  hint: { fontSize: 13, lineHeight: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 12, marginBottom: 8 },
  grip: { fontSize: 22, width: 18, textAlign: 'center' },
  name: { fontSize: 16, fontWeight: '600' },
  about: { fontSize: 13, marginTop: 2 },
  icon: { fontSize: 18, paddingHorizontal: 4 },
  section: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase', marginTop: 12 },
  input: { flex: 1, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 16 },
});
