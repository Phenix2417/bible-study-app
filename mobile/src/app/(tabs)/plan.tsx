// The Plan tab: reading plans. Each plan under way shows what to read today (tap a reading: the Bible opens there) and
// a button to tick the day off; how far along it is; whether it's behind. + starts one: a ready-made plan (Bible in a
// Year, New Testament in 90 days…) or one's own (app/plan/edit.tsx). A plan's page (app/plan/[id].tsx) has every day.
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useLayoutEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Row } from '../../features/chat/components';
import { SheetTitle, openSheet } from '../../features/chat/overlay';
import { FilledBtn, Icon, T, TonalBtn } from '../../features/chat/ui';
import { TEMPLATES, dayLabel, localDay, planStatus, readingLabel, templateAbout, templateTitle, type Plan, type Template } from '../../features/plans/plans';
import { createPlan, loadPlans, openReading, plansFailed, toggleDay, usePlans } from '../../features/plans/store';
import { getLang, t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';

export default function PlanTab() {
  useLang();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { api, user } = useApp();
  const plans = usePlans();
  const navigation = useNavigation();
  const [refreshing, setRefreshing] = useState(false);
  useLayoutEffect(() => navigation.setOptions({ headerShown: false }), [navigation]);
  useFocusEffect(useCallback(() => { loadPlans(api, user?.id); }, [api, user?.id]));
  const active = (plans || []).filter((p) => !p.finishedAt);
  const finished = (plans || []).filter((p) => p.finishedAt);
  return (
    <ScrollView
      testID="plan-page"
      style={{ backgroundColor: c.background }}
      contentContainerStyle={[styles.page, { paddingTop: 24 + insets.top }]}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={c.primary} onRefresh={async () => { setRefreshing(true); await loadPlans(api, user?.id); setRefreshing(false); }} />}>
      <View style={styles.titleRow}>
        <T style={[styles.h1, { color: c.text }]} accessibilityRole="header">{t('Plan')}</T>
        <Pressable testID="plan-add" accessibilityRole="button" accessibilityLabel={t('New plan')} onPress={() => newPlanSheet(api)} style={[styles.roundAdd, { backgroundColor: c.surface }]}>
          <Icon name="plus" size={22} color={c.primary} />
        </Pressable>
      </View>
      {!plans && plansFailed() ? <T style={{ color: c.danger, fontSize: 14 }}>{t("Couldn't load your plans.")}</T> : null}
      {plans && !plans.length ? (
        <>
          <T style={{ color: c.muted, fontSize: 15, lineHeight: 22, marginBottom: 8 }}>{t('Pick a reading plan to start, or make your own.')}</T>
          <TemplateList onPick={(x) => startTemplate(api, x)} />
          <TonalBtn testID="plan-own" label={t('Make my own plan')} icon="pencil" onPress={() => router.push('/plan/edit')} style={{ alignSelf: 'flex-start', marginTop: 12 }} />
        </>
      ) : null}
      {active.map((p) => <PlanCard key={p.id} p={p} />)}
      {finished.length ? (
        <>
          <T style={[styles.section, { color: c.muted }]}>{t('Finished')}</T>
          {finished.map((p) => (
            <Row key={p.id} testID="plan-finished" onPress={() => router.push({ pathname: '/plan/[id]', params: { id: String(p.id) } })}
              left={<View style={[styles.doneIcon, { backgroundColor: c.pill }]}><Icon name="check" size={22} color={c.primary} /></View>}
              title={p.title} sub={`${t('Finished')} · ${new Date(p.finishedAt!).toLocaleDateString(getLang() === 'zh' ? 'zh-CN' : undefined)}`} />
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}

/** A plan under way: today's reading, tick it off, how far along. */
function PlanCard({ p }: { p: Plan }) {
  const c = useColors();
  const { api, goTo } = useApp();
  const s = planStatus(p);
  const pct = Math.round((s.count / Math.max(1, s.days.length)) * 100);
  const zh = getLang() === 'zh';
  const next = s.next;
  const open = () => router.push({ pathname: '/plan/[id]', params: { id: String(p.id) } });
  return (
    <View testID="plan-card" style={[styles.card, { backgroundColor: c.surface }]}>
      <Pressable onPress={open} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <T style={{ flex: 1, color: c.text, fontSize: 18, fontWeight: '600' }} numberOfLines={1}>{p.title}</T>
        <T style={{ color: c.muted, fontSize: 13 }}>{`${pct}%`}</T>
        <Icon name="chevronRight" size={20} color={c.muted} />
      </Pressable>
      <View style={[styles.bar, { backgroundColor: c.border }]}><View style={{ width: `${pct}%`, height: '100%', borderRadius: 3, backgroundColor: c.primary }} /></View>
      {!s.started ? (
        <T style={{ color: c.muted, fontSize: 14 }}>{zh ? `${p.startDay} 开始` : `Starts ${p.startDay}`}</T>
      ) : next ? (
        <>
          <T style={{ color: c.muted, fontSize: 13 }}>
            {zh ? `第 ${next.index + 1} 天，共 ${s.days.length} 天` : `Day ${next.index + 1} of ${s.days.length}`}
            {s.behind ? (zh ? ` · 落后 ${s.behind} 天` : ` · ${s.behind} day${s.behind > 1 ? 's' : ''} behind`) : next.date === localDay() ? (zh ? ' · 今天' : ' · Today') : ''}
          </T>
          <View style={styles.readings}>
            {next.readings.length ? next.readings.map((r, i) => (
              <Pressable key={i} testID="plan-reading" accessibilityRole="link" onPress={() => openReading(goTo, r)} style={[styles.chip, { backgroundColor: c.card, borderColor: c.border }]}>
                <Icon name="read" size={16} color={c.primary} />
                <T style={{ color: c.text, fontSize: 15 }}>{readingLabel(r)}</T>
              </Pressable>
            )) : <T style={{ color: c.text, fontSize: 15 }}>{dayLabel(next)}</T>}
          </View>
          <FilledBtn testID="plan-done" small icon="check" label={t('Done for today')} onPress={() => toggleDay(api, p, next.id)} style={{ alignSelf: 'flex-start' }} />
        </>
      ) : null}
    </View>
  );
}

export function TemplateList({ onPick }: { onPick: (x: Template) => void }) {
  const c = useColors();
  const zh = getLang() === 'zh';
  return (
    <View>
      {TEMPLATES.map((x) => (
        <Row key={x.id} testID="plan-template" onPress={() => onPick(x)}
          left={<View style={[styles.doneIcon, { backgroundColor: c.pill }]}><Icon name="read" size={22} color={c.primary} /></View>}
          title={templateTitle(x)} sub={`${templateAbout(x)} ${zh ? `共${x.days}天` : `${x.days} days`}`} />
      ))}
    </View>
  );
}
async function startTemplate(api: ReturnType<typeof useApp>['api'], x: Template) {
  const p = await createPlan(api, { template: x.id, title: templateTitle(x), startDay: localDay(), total: x.days });
  return p;
}
/** + : a ready-made plan (starting today) or one's own. */
export function newPlanSheet(api: ReturnType<typeof useApp>['api']) {
  openSheet((close) => (
    <>
      <SheetTitle>{t('New plan')}</SheetTitle>
      <TemplateList onPick={async (x) => { close(); await startTemplate(api, x); }} />
      <Row testID="plan-own" onPress={() => { close(); router.push('/plan/edit'); }}
        left={<View style={[styles.doneIcon, { backgroundColor: 'transparent' }]}><Icon name="pencil" size={22} /></View>}
        title={t('Make my own plan')} sub={t('What to read, one thing a day')} />
    </>
  ), { label: 'New plan' });
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingBottom: 28, maxWidth: 680, width: '100%', alignSelf: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  h1: { flex: 1, fontSize: 28, fontWeight: '500', marginTop: 18, marginBottom: 24 },
  roundAdd: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', boxShadow: '0 1px 4px rgba(0,0,0,0.12)' },
  card: { borderRadius: 18, padding: 16, gap: 10, marginBottom: 12 },
  bar: { height: 6, borderRadius: 3, overflow: 'hidden' },
  readings: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 7 },
  section: { fontWeight: '500', marginTop: 18, marginBottom: 4 },
  doneIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
