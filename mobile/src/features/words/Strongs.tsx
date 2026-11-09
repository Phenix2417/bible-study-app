// A Strong's number (G3704, H430) on its own: the word, transliteration, how to say it (with a recording when
// Wikimedia has one), Strong's meaning and the KJV's renderings. For Strong's numbers in commentary text.
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text } from 'react-native';

import { t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { strongsEntries, type StrongsWord, type WordCtx } from './data';
import { Panel, StrongsEntry, type PanelCtx } from './sections';

export function StrongsView({ id }: { id: string }) {
  const app = useApp();
  const c = useColors();
  const lang = useLang();
  const ctx = useMemo<WordCtx>(() => ({ server: app.server, api: app.api }), [app.server, app.api]);
  const [w, setW] = useState<StrongsWord | null | undefined | 'error'>(undefined);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let live = true;
    strongsEntries(ctx, [id])
      .then((m) => live && setW(m.get(id) || null))
      .catch(() => live && setW('error'));
    return () => {
      live = false;
    };
  }, [id, ctx]);
  const panel: PanelCtx = {
    ctx,
    openRef: (r) => {
      app.setPosition({ book: r.book, chapter: r.chapter, verse: r.v1 ?? undefined });
      router.navigate('/');
    },
    lookUp: () => {},
    notify: setNotice,
  };
  const greek = id[0] === 'G';
  return (
    <Panel.Provider value={panel}>
      <ScrollView contentContainerStyle={styles.page}>
        {w === undefined ? <ActivityIndicator color={c.primary} /> : null}
        {w === 'error' ? <Text style={{ color: c.muted }}>{t("Couldn't load the dictionary. Check your connection.")}</Text> : null}
        {w === null ? <Text style={{ color: c.muted }}>{`Strong's ${id}: —`}</Text> : null}
        {w && w !== 'error' ? (
          <>
            <Text style={{ color: c.muted, fontSize: 13 }}>
              {greek ? (lang === 'zh' ? '希腊文' : 'Greek') : lang === 'zh' ? '希伯来文' : 'Hebrew'} · Strong's {id}
            </Text>
            <StrongsEntry w={w} big />
            <Text style={{ color: c.muted, fontSize: 11 }}>Strong's Greek and Hebrew dictionaries (1890, 1894) · Open Scriptures, CC BY-SA</Text>
          </>
        ) : null}
        {notice ? <Text style={{ color: c.muted }}>{notice}</Text> : null}
      </ScrollView>
    </Panel.Provider>
  );
}

const styles = StyleSheet.create({
  page: { padding: 20, gap: 12, maxWidth: 720, width: '100%', alignSelf: 'center' },
});
