// Choose one version, or two to read side by side: 1 is shown first (highlights and notes go there), 2 under each
// verse — as the web app's sheet (public/app.js openVersionPicker; styles.css .version-item, .pick-n, .version-note).
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '../components/Icon';
import { confirmSheet, FilledButton, RouteSheet, SheetTitle, toast } from '../components/overlay';
import { isChineseLang, versionYear, type Version } from '../lib/bible';
import { t, useLang } from '../lib/i18n';
import { useApp } from '../state/AppState';
import { useColors } from '../theme';

export default function Versions() {
  const c = useColors();
  useLang();
  const { versions, position, parallel, setPosition, setSetting, versionInfo, deleteMyVersion } = useApp();
  const [picks, setPicks] = useState<string[]>(() => {
    const p = [position.version, parallel].filter((id, i, a): id is string => !!id && a.indexOf(id) === i && versions.some((v) => v.id === id));
    return p.length ? p : ['web'];
  });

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
  const toggle = (id: string) => setPicks((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < 2 ? [...p, id] : [p[0], id]));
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
    <RouteSheet
      label="Bible version"
      footer={
        // .sheet-actions.sticky-actions: Done at the right, always in view
        <View style={styles.actions}>
          <FilledButton label="Done" onPress={done} disabled={!picks.length} />
        </View>
      }>
      <SheetTitle>{t('Bible versions')}</SheetTitle>
      <Text style={[styles.note, { color: c.muted, marginTop: 0 }]}>{hint}</Text>
      {groups
        .filter(([, list]) => list.length)
        .map(([title, list], gi) => (
          <View key={title}>
            <Text style={[styles.section, { color: c.muted, marginTop: gi ? 10 : 14 }]}>{title === '中文' ? title : t(title)}</Text>
            <View style={styles.list}>
              {list.map((v) => {
                const n = picks.indexOf(v.id) + 1;
                const year = versionYear(v);
                const missing = (v as Version & { missing?: string[] }).missing;
                return (
                  <View key={v.id}>
                    <View style={styles.versionRow}>
                      <Pressable
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: n > 0 }}
                        onPress={() => toggle(v.id)}
                        style={[styles.item, n ? { backgroundColor: c.pill } : null]}>
                        <Text style={[styles.short, { color: c.text }]}>{v.short}</Text>
                        <Text style={[styles.name, { color: c.muted }]}>
                          {/* (.version-year: never on a line of its own — kept with the name's last word) */}
                          {year ? v.name.replace(/ (\S+)$/, '\u00a0$1') : v.name}
                          {year ? <Text style={{ fontSize: 13.5 }}>{isChineseLang(v.lang) ? `（${year}）` : `\u00a0(${year})`}</Text> : null}
                        </Text>
                        <View style={[styles.pickN, n ? { backgroundColor: c.primary } : null]}>
                          <Text style={[styles.pickText, { color: n ? c.onPrimary : c.text }]}>{n || ''}</Text>
                        </View>
                      </Pressable>
                      {v.mine ? (
                        <Pressable accessibilityRole="button" accessibilityLabel={t(`Delete ${v.short}`)} onPress={() => remove(v)} style={[styles.del, { backgroundColor: c.card }]}>
                          <Icon name="close" size={22} color={c.danger} />
                        </Pressable>
                      ) : null}
                    </View>
                    {/* (One of your own Bibles that didn't finish saving: repaired from its EPUB, app/library/add-bible.) */}
                    {v.mine && missing?.length ? (
                      <View style={styles.incomplete}>
                        <Text style={{ color: c.danger, fontSize: 14 }}>{t(`${v.short} is missing ${missing.length} of 66 books.`)}</Text>
                        <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/library/add-bible', params: { repair: v.id } })} style={{ paddingVertical: 10, paddingHorizontal: 12 }}>
                          <Text style={{ color: c.primary, fontSize: 17, fontWeight: '500' }}>{t('Repair')}</Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          </View>
        ))}
      {/* .text-btn.add-version: an icon and the words, at the left */}
      <Pressable accessibilityRole="button" onPress={() => router.push('/library/add-bible')} style={styles.add}>
        <Icon name="addBook" size={22} color={c.primary} />
        <Text style={{ color: c.primary, fontSize: 17, fontWeight: '500', lineHeight: 24.65 }}>{t('Add a Bible from an EPUB you own')}</Text>
      </Pressable>
      <Text style={[styles.note, { color: c.muted }]}>
        {t("Highlights and notes stay with the version they were made in. A Bible you add is kept privately in your account; friends can't read it.")}
      </Text>
    </RouteSheet>
  );
}

const styles = StyleSheet.create({
  // .version-note { muted; 13px; margin: 8px 0 4px }
  note: { fontSize: 13, lineHeight: 18.85, marginTop: 8, marginBottom: 4 },
  section: { fontSize: 16, fontWeight: '500', lineHeight: 23.2, marginTop: 18, marginBottom: 12 },
  list: { gap: 2, marginBottom: 8 },
  versionRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // .version-item { gap 12; padding 12px 10px; radius 12 } (checked: the pill colour)
  item: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 10, borderRadius: 12 },
  // .version-short { 600; min-width 4.5em } .version-name { flex 1; muted; 15px }
  short: { fontSize: 16, fontWeight: '600', minWidth: 72, lineHeight: 23.2 },
  name: { flex: 1, fontSize: 15, lineHeight: 21.75 },
  // .pick-n { 24 round; 600 13px } (checked: the app's colour)
  pickN: { minWidth: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  pickText: { fontSize: 13, fontWeight: '600' },
  del: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  incomplete: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2, marginBottom: 8, marginLeft: 12 },
  add: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6, marginBottom: 2, paddingVertical: 10, paddingLeft: 10, paddingRight: 12, borderRadius: 20, alignSelf: 'flex-start' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 },
});
