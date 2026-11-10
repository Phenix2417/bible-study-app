// A Strong's number (G3704, H430) on its own, as the web app shows one tapped in commentary text: a sheet with the word
// big, its transliteration and number, how to say it (with a recording when Wikimedia has one), its meaning and the KJV's
// renderings (public/app.js strongsSheet).
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';

import { openSheet, toast } from '../../components/overlay';
import { t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { strongsEntries, type StrongsWord, type WordCtx } from './data';
import { font } from './look';
import { Panel, StrongsSheetBody, type PanelCtx } from './sections';

export const cleanStrongsId = (id: string) => String(id || '').toUpperCase().replace(/^([GH])0*(?=\d)/, '$1');

/** Open a Strong's number's sheet (`w`: its entry, when already known). */
export function openStrongs(id: string, w?: StrongsWord | null) {
  const clean = cleanStrongsId(id);
  openSheet(() => <StrongsView id={clean} known={w || undefined} />, { label: `Strong's ${clean}` });
}

export function StrongsView({ id, known }: { id: string; known?: StrongsWord }) {
  const app = useApp();
  const c = useColors();
  useLang();
  const ctx = useMemo<WordCtx>(() => ({ server: app.server, api: app.api }), [app.server, app.api]);
  const [w, setW] = useState<StrongsWord | null | undefined | 'error'>(known);
  useEffect(() => {
    if (known) return;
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
    notify: (msg) => toast(msg),
  };
  return (
    <Panel.Provider value={panel}>
      <View>
        {w === undefined ? <Text style={[font(16), { color: c.muted }]}>…</Text> : null}
        {w === 'error' ? <Text style={[font(16), { color: c.muted }]}>{t("Couldn't load the dictionary. Check your connection.")}</Text> : null}
        {w === null ? <Text style={[font(16), { color: c.muted }]}>{`Strong's ${id}: —`}</Text> : null}
        {w && w !== 'error' ? <StrongsSheetBody id={id} w={w} /> : null}
      </View>
    </Panel.Provider>
  );
}
