// Choose one version, or two to read side by side: 1 is shown first (highlights and notes go there), 2 under each
// verse (as the web app's openVersionPicker).
import { router, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { confirmSheet, toast } from '../components/overlay';
import { Button, IconButton } from '../components/ui';
import { isChineseLang, versionYear, type Version } from '../lib/bible';
import { t, useLang } from '../lib/i18n';
import { useApp } from '../state/AppState';
import { useColors } from '../theme';

export default function Versions() {
  const c = useColors();
  useLang();
  const nav = useNavigation();
  const { versions, position, parallel, setPosition, setSetting, versionInfo, deleteMyVersion } = useApp();
  const [picks, setPicks] = useState<string[]>(() => {
    const p = [position.version, parallel].filter((id, i, a): id is string => !!id && a.indexOf(id) === i && versions.some((v) => v.id === id));
    return p.length ? p : ['web'];
  });
  useEffect(() => nav.setOptions({ title: t('Bible versions') }), [nav]);

  // One of the person's own Bibles: deleted (with the notes made in it) after asking.
  const remove = async (v: Version) => {
    if (!(await confirmSheet({ title: `Delete ${v.short}?`, message: t(`${v.name}, and the highlights and notes you made in it, will be removed from your account.`) }))) return;
    try {
      await deleteMyVersion(v.id);
      setPicks((p) => p.filter((x) => x !== v.id));
      if (parallel === v.id) setSetting('parallel', null);
      if (position.version === v.id) setPosition({ version: 'web' });
      toast(t(`${v.short} deleted`));
    } catch (e: any) {
      toast(e?.message || "Couldn't delete.");
    }
  };
  const toggle = (id: string) =>
    setPicks((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < 2 ? [...p, id] : [p[0], id]));
  const done = () => {
    const [main, second = null] = picks;
    const changed = main !== position.version;
    setSetting('parallel', second);
    if (changed) setPosition({ version: main });
    router.back();
    if (changed) toast(versionInfo(main).name);
  };

  const builtIn = versions.filter((v) => !v.mine);
  const groups: [string, Version[]][] = [
    ['English', builtIn.filter((v) => !isChineseLang(v.lang))],
    ['中文', builtIn.filter((v) => isChineseLang(v.lang))],
    ['Your Bibles', versions.filter((v) => v.mine)],
  ];
  const hint =
    picks.length === 2
      ? t(`${versionInfo(picks[0]).short} with ${versionInfo(picks[1]).short} under each verse. Highlights and notes go on ${versionInfo(picks[0]).short}.`)
      : t('Tap a second version to read two side by side.');

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <Text style={[styles.hint, { color: c.muted }]}>{hint}</Text>
        {groups
          .filter(([, list]) => list.length)
          .map(([title, list]) => (
            <View key={title}>
              <Text style={[styles.section, { color: c.muted }]}>{title === '中文' ? title : t(title)}</Text>
              {list.map((v) => {
                const n = picks.indexOf(v.id) + 1;
                const year = versionYear(v);
                return (
                  <Pressable
                    key={v.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: n > 0 }}
                    onPress={() => toggle(v.id)}
                    style={[styles.row, { borderBottomColor: c.border }]}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[styles.short, { color: n ? c.primary : c.text }]}>{v.short}</Text>
                      <Text style={{ color: c.muted }}>
                        {v.name}
                        {year ? (isChineseLang(v.lang) ? `（${year}）` : ` (${year})`) : ''}
                      </Text>
                      {/* (Shelf: one of your own Bibles that didn't finish saving — repaired from its EPUB, app/library/add-bible.) */}
                      {v.mine && (v as Version & { missing?: string[] }).missing?.length ? (
                        <Text style={{ color: c.danger, fontSize: 13 }}>
                          {t(`${v.short} is missing ${(v as Version & { missing?: string[] }).missing!.length} of 66 books.`)}{' '}
                          <Text style={{ color: c.primary, fontWeight: '600' }} accessibilityRole="button"
                            onPress={() => router.push({ pathname: '/library/add-bible', params: { repair: v.id } })}>{t('Repair')}</Text>
                        </Text>
                      ) : null}
                    </View>
                    {v.mine ? <IconButton icon="trash-outline" label={t(`Delete ${v.short}`)} color={c.muted} onPress={() => remove(v)} /> : null}
                    <View style={[styles.pick, { borderColor: n ? c.primary : c.border, backgroundColor: n ? c.primary : 'transparent' }]}>
                      <Text style={{ color: c.onPrimary, fontWeight: '700' }}>{n || ''}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        <Text style={[styles.foot, { color: c.muted }]}>
          {t("Highlights and notes stay with the version they were made in. A Bible you add is kept privately in your account; friends can't read it.")}
        </Text>
        <Text style={[styles.foot, { color: c.muted, paddingTop: 0 }]}>{t('Bibles you imported from an EPUB on the web app appear under Your Bibles.')}</Text>
      </ScrollView>
      <View style={[styles.actions, { borderTopColor: c.border, backgroundColor: c.background }]}>
        <Button label="Done" onPress={done} disabled={!picks.length} style={{ alignSelf: 'flex-end', minWidth: 120 }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hint: { fontSize: 14, paddingHorizontal: 16, paddingTop: 14 },
  section: { fontSize: 13, fontWeight: '700', paddingHorizontal: 16, paddingTop: 18, paddingBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  short: { fontSize: 17, fontWeight: '600' },
  pick: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  foot: { fontSize: 13, padding: 16 },
  actions: { borderTopWidth: StyleSheet.hairlineWidth, padding: 12 },
});
