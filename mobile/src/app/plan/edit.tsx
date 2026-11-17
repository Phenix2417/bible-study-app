// One's own reading plan: a name, the day it starts, and what to read, one line a day ("Romans 1–3", "约翰福音 3",
// or anything: "Read the Sermon on the Mount"). A line that names a book and chapters opens the Bible there.
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Field, FilledBtn, T, TitleBar } from '../../features/chat/ui';
import { toast } from '../../features/chat/store';
import { localDay, parseReading, type Plan } from '../../features/plans/plans';
import { createPlan, updatePlan, usePlans } from '../../features/plans/store';
import { getLang, t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';

export default function EditPlan() {
  useLang();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { api } = useApp();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const old = usePlans()?.find((x) => String(x.id) === id) || null;
  const [title, setTitle] = useState(old?.title || '');
  const [start, setStart] = useState(old?.startDay || localDay());
  const [lines, setLines] = useState((old?.items || []).map((x) => x.text).join('\n'));
  const [busy, setBusy] = useState(false);
  const back = () => (router.canGoBack() ? router.back() : router.navigate('/plan'));
  const list = lines.split('\n').map((x) => x.trim()).filter(Boolean);
  const save = async () => {
    if (!title.trim()) return toast('Give the plan a name');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || isNaN(Date.parse(start))) return toast(getLang() === 'zh' ? '开始日期的格式：2026-11-20' : 'Start date as 2026-11-20');
    if (!list.length) return toast('Add at least one thing to read');
    // (A line kept as it was keeps its id, so a day ticked off stays ticked.)
    const used = new Set<string>();
    const items: NonNullable<Plan['items']> = list.map((text, i) => {
      const same = old?.items?.find((x) => x.text === text && !used.has(x.id));
      const itemId = same?.id || `i${Date.now().toString(36)}${i}`;
      used.add(itemId);
      const ref = parseReading(text);
      return { id: itemId, text, ...(ref ? { ref } : {}) };
    });
    setBusy(true);
    const p = old
      ? await updatePlan(api, old.id, { title: title.trim(), startDay: start, items, done: old.done.filter((d) => used.has(d)) })
      : await createPlan(api, { title: title.trim(), startDay: start, items });
    setBusy(false);
    if (p) {
      if (old) back();
      else router.replace({ pathname: '/plan/[id]', params: { id: String(p.id) } });
    }
  };
  const found = list.filter((x) => parseReading(x)).length;
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <TitleBar title={t(old ? 'Change readings' : 'My own plan')} onBack={back} />
      <ScrollView contentContainerStyle={[styles.page, { paddingBottom: 24 + insets.bottom }]} keyboardShouldPersistTaps="handled">
        <Field testID="plan-title" label={t('Name')} value={title} onChangeText={setTitle} maxLength={80} placeholder={t('e.g. Romans slowly')} />
        <Field testID="plan-start" label={t('Starts on')} value={start} onChangeText={setStart} placeholder="2026-11-20" autoCapitalize="none" autoCorrect={false} />
        <Field testID="plan-lines" label={t('What to read, one line a day')} value={lines} onChangeText={setLines} multiline
          placeholder={getLang() === 'zh' ? '罗马书 1-3\n罗马书 4-5\n约翰福音 3' : 'Romans 1–3\nRomans 4–5\nJohn 3'} style={{ minHeight: 200, textAlignVertical: 'top' }} />
        <T style={{ color: c.muted, fontSize: 13, marginTop: -6, marginBottom: 14 }}>
          {getLang() === 'zh' ? `共 ${list.length} 天，其中 ${found} 天可直接打开经文。` : `${list.length} day${list.length === 1 ? '' : 's'}; ${found} open straight in the Bible.`}
        </T>
        <FilledBtn testID="plan-save" label={t(old ? 'Save' : 'Create plan')} disabled={busy} onPress={save} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingTop: 16, maxWidth: 680, width: '100%', alignSelf: 'center' },
});
