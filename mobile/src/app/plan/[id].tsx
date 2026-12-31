// A reading plan's page: every day (its date, what to read — tap: the Bible opens there — and a tick), today's marked
// and scrolled to. ⋯: rename, start again from today, change your own plan's readings, delete.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, type ViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SheetTitle, confirmSheet, openMoreMenu, openSheet } from '../../features/chat/overlay';
import { Field, FilledBtn, Icon, RoundBtn, T, TextBtn, TitleBar } from '../../features/chat/ui';
import { localDay, planStatus, readingLabel } from '../../features/plans/plans';
import { deletePlan, loadPlans, openReading, toggleDay, updatePlan, usePlans } from '../../features/plans/store';
import { getLang, t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';

export default function PlanPage() {
  useLang();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { api, goTo, user } = useApp();
  const { id } = useLocalSearchParams<{ id: string }>();
  const plans = usePlans();
  const p = plans?.find((x) => String(x.id) === id);
  useEffect(() => { if (!plans) loadPlans(api, user?.id); }, [api, user?.id]); // (opened directly: the plans kept on the device, then the server's)
  const scroll = useRef<any>(null);
  const scrolled = useRef(false);
  const more = useRef<ViewInstance>(null);
  const [menuOn, setMenuOn] = useState(false);
  const back = () => (router.canGoBack() ? router.back() : router.navigate('/plan'));
  if (!p) return <View style={{ flex: 1, backgroundColor: c.background }}><TitleBar title={t('Plan')} onBack={back} /></View>;
  const s = planStatus(p);
  const zh = getLang() === 'zh';
  const today = localDay();
  const rename = () => openSheet((close) => <Rename title={p.title} onCancel={close} onSave={(title) => { close(); updatePlan(api, p.id, { title }); }} />, { label: 'Rename plan' });
  const menu = () =>
    more.current?.measureInWindow((x, y, width, height) => {
      setMenuOn(true);
      openMoreMenu({ x, y, width, height }, [
        { id: 'plan-rename', label: 'Rename', icon: 'pencil', run: rename },
        !p.template ? { id: 'plan-edit', label: 'Change readings', icon: 'notes', run: () => router.push({ pathname: '/plan/edit', params: { id: String(p.id) } }) } : null,
        { id: 'plan-restart', label: 'Start again from today', icon: 'refresh', run: async () => {
          if (await confirmSheet({ title: t('Start again from today?'), message: t('Days ticked off are cleared.'), action: 'Start again' })) updatePlan(api, p.id, { startDay: today, done: [] });
        } },
        { id: 'plan-delete', label: 'Delete plan', icon: 'trash', run: async () => {
          if (await confirmSheet({ title: t('Delete this plan?') })) { if (await deletePlan(api, p.id)) back(); }
        } },
      ], { onClose: () => setMenuOn(false) });
    });
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <TitleBar title={p.title} sub={zh ? `已完成 ${s.count}/${s.days.length} 天` : `${s.count} of ${s.days.length} days done`} onBack={back}
        menu={<RoundBtn ref={more} testID="plan-more" icon="more" label="More options" on={menuOn} onPress={menu} />} />
      <ScrollView ref={scroll} contentContainerStyle={[styles.list, { paddingBottom: 24 + insets.bottom }]}>
        {s.days.map((d) => {
          const done = s.done.has(d.id), isToday = d.date === today;
          return (
            <View key={d.id} testID="plan-day"
              onLayout={(e) => { if (!scrolled.current && (isToday || (s.next && d.id === s.next.id && !s.started))) { scrolled.current = true; scroll.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - 80), animated: false }); } }}
              style={[styles.day, { borderBottomColor: c.border }, isToday && { backgroundColor: c.surface }]}>
              <Pressable testID="plan-tick" accessibilityRole="checkbox" accessibilityState={{ checked: done }} onPress={() => toggleDay(api, p, d.id)}
                style={[styles.tick, { borderColor: done ? c.primary : c.border, backgroundColor: done ? c.primary : 'transparent' }]}>
                {done ? <Icon name="check" size={18} color={c.onPrimary || '#fff'} /> : null}
              </Pressable>
              <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                <T style={{ color: isToday ? c.primary : c.muted, fontSize: 13, fontWeight: isToday ? '600' : '400' }}>
                  {`${zh ? `第${d.index + 1}天` : `Day ${d.index + 1}`} · ${new Date(`${d.date}T12:00:00`).toLocaleDateString(zh ? 'zh-CN' : undefined, { month: 'short', day: 'numeric', weekday: 'short' })}${isToday ? (zh ? ' · 今天' : ' · Today') : ''}`}
                </T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {d.readings.length ? d.readings.map((r, i) => (
                    <Pressable key={i} accessibilityRole="link" onPress={() => openReading(goTo, r)}>
                      <T style={{ color: done ? c.muted : c.text, fontSize: 16, textDecorationLine: done ? 'line-through' : 'none' }}>{`${readingLabel(r)}${i < d.readings.length - 1 ? (zh ? '；' : ';') : ''}`}</T>
                    </Pressable>
                  )) : <T style={{ color: done ? c.muted : c.text, fontSize: 16 }}>{d.text}</T>}
                </View>
              </View>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

function Rename({ title, onSave, onCancel }: { title: string; onSave: (t: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(title);
  return (
    <>
      <SheetTitle>{t('Rename plan')}</SheetTitle>
      <Field value={v} onChangeText={setV} maxLength={80} autoFocus />
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
        <TextBtn label={t('Cancel')} onPress={onCancel} />
        <FilledBtn label={t('Save')} disabled={!v.trim()} onPress={() => onSave(v.trim())} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  list: { maxWidth: 680, width: '100%', alignSelf: 'center', paddingHorizontal: 8, paddingTop: 4 },
  day: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 12, paddingHorizontal: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderRadius: 10 },
  tick: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
});
