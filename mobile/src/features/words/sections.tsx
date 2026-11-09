// The pieces of the dictionary panel: text with tappable references, pronunciation buttons, and each source's entry
// (Easton, ISBE, the topical Bible, Wikipedia, Theology, Doctrine, Strong's). Ported from public/app.js.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, Text, View, type TextStyle } from 'react-native';

import { getLang, t, useLang } from '../../lib/i18n';
import { useColors } from '../../theme';
import { playUrl } from './audio';
import {
  AU_SOURCES, LANG_NAMES, PH_SOURCES, inLang, phoneticsFor, pronounceSource, pronounceUrl, recordingFor, translateLong,
  type EncyclopediaEntry, type StrongsWord, type TheologyEntry, type TopicEntry, type WikiEntry, type WordCtx,
} from './data';
import { osisSegments, plainOsis, refLabel, shorten, shortenOsis, topicSegments, withPlainRefs, type Ref, type Seg } from './refs';

/** What the panel's parts need: the server, and what to do when a reference, another word or a message comes up. */
export type PanelCtx = {
  ctx: WordCtx;
  openRef: (r: Ref) => void;
  lookUp: (word: string, openSrc?: string) => void;
  notify: (msg: string) => void;
};
export const Panel = createContext<PanelCtx | null>(null);
export const usePanel = () => useContext(Panel)!;

// Each source's colour (the web app's --mark-* colours), for its button and its entry's heading.
const MARK = {
  dark: { english: '#8fdcc4', bd: '#8fdcc4', easton: '#f2b45a', isbe: '#9cc3ff', strongs: '#f19bbf', theology: '#e5c07b', doctrine: '#8fd0e8', wiki: '#c9b4ff' },
  light: { english: '#006b58', bd: '#006b58', easton: '#9a5600', isbe: '#1d5fbf', strongs: '#a8325e', theology: '#7a5c00', doctrine: '#0b6a86', wiki: '#6a3fc1' },
};
export type MarkKey = keyof typeof MARK.dark;
export function useMark() {
  const c = useColors();
  return MARK[c.scheme];
}

/** Text in pieces: references open the Bible, cross-references look up another entry. */
export function RichText({ segs, style }: { segs: Seg[]; style?: TextStyle | TextStyle[] }) {
  const c = useColors();
  const p = usePanel();
  return (
    <Text style={[styles.text, { color: c.text }, style as any]} selectable>
      {segs.map((s, i) =>
        s.ref ? (
          <Text key={i} accessibilityRole="link" accessibilityLabel={refLabel(s.ref)} onPress={() => p.openRef(s.ref!)} style={[styles.ref, { color: c.primary }]}>
            {s.text}
          </Text>
        ) : s.xref ? (
          <Text key={i} accessibilityRole="link" accessibilityLabel={`Look up ${s.xref}`} onPress={() => p.lookUp(s.xref!)} style={[styles.xref, { color: c.primary }]}>
            {s.text}
          </Text>
        ) : (
          <Text key={i}>{s.text}</Text>
        ),
      )}
    </Text>
  );
}

/** A small rounded button (the source buttons, Translate, More). */
export function Chip({ label, onPress, color, busy, active, accessibilityLabel, strong }: { label: string; onPress: () => void; color?: string; busy?: boolean; active?: boolean; accessibilityLabel?: string; strong?: boolean }) {
  const c = useColors();
  const col = color || c.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ? t(accessibilityLabel) : undefined}
      onPress={onPress}
      disabled={busy}
      hitSlop={4}
      style={({ pressed }) => [
        styles.chip,
        { borderColor: col, borderWidth: strong ? 2 : 1, backgroundColor: active ? col : 'transparent' },
        (pressed || busy) && { opacity: 0.55 },
      ]}>
      <Text style={[styles.chipText, { color: active ? c.background : col }]}>{busy ? '…' : t(label)}</Text>
    </Pressable>
  );
}

export function SectionBox({ title, source, color, children, right }: { title: string; source?: string; color: string; children: ReactNode; right?: ReactNode }) {
  const c = useColors();
  return (
    <View style={[styles.section, { borderTopColor: c.border }]}>
      <View style={styles.sectionHead}>
        <Text style={[styles.sectionTitle, { color }]}>
          {t(title)}
          {source ? <Text style={[styles.sectionSrc, { color: c.muted }]}> · {source}</Text> : null}
        </Text>
        {right}
      </View>
      {children}
    </View>
  );
}

/* ----- Pronunciation ----- */
const ACCENT_NAME = { uk: 'British', us: 'American' } as const;

/** "UK /ɡreɪs/ 🔊": the dictionary's phonetic until the accent's own arrives; tap to hear it, press and hold to see sources. */
export function PronButton({ word, accent, fallback, onInfo }: { word: string; accent: 'uk' | 'us'; fallback?: string; onInfo: (text: string) => void }) {
  const c = useColors();
  const p = usePanel();
  useLang();
  const [ipa, setIpa] = useState<string | null>(fallback || null);
  const [phSrc, setPhSrc] = useState<string>(fallback ? 'ecdict' : '');
  const [auSrc, setAuSrc] = useState('');
  const [playing, setPlaying] = useState(false);
  const [pending, setPending] = useState(true);
  useEffect(() => {
    let live = true;
    phoneticsFor(p.ctx, word)
      .then((ph) => {
        if (!live) return;
        const v = ph?.[accent];
        if (ph?.audio?.[accent]) setAuSrc(ph.audio[accent]!);
        if (v) {
          setIpa(v);
          setPhSrc(ph.src?.[accent] || 'youdao');
        } else if (!fallback) setIpa('');
      })
      .catch(() => live && !fallback && setIpa(''))
      .finally(() => live && setPending(false));
    return () => {
      live = false;
    };
  }, [word, accent]);

  const name = ACCENT_NAME[accent];
  const play = async () => {
    if (playing) return;
    setPlaying(true);
    // Which source has it (the server finds and keeps it), then stream it.
    let src = '';
    try {
      src = await pronounceSource(p.ctx, accent, word);
    } catch (e: any) {
      setPlaying(false);
      p.notify(e?.status === 0 ? t('Pronunciation needs a connection.') : e?.message || t('Pronunciation needs a connection.'));
      return;
    }
    if (!src) {
      setPlaying(false);
      p.notify(t(`No ${t(name)} recording for “${word}”.`));
      return;
    }
    setAuSrc(src);
    const r = await playUrl(pronounceUrl(p.ctx, accent, word));
    setPlaying(false);
    if (r === 'failed') p.notify(t(`No ${t(name)} recording for “${word}”.`));
  };
  const info = () => {
    const phName = PH_SOURCES[phSrc]?.[1];
    const say = (rec: string) => onInfo(`${t(name)} · ${phName ? t(`Phonetic from ${phName}`) : `/${t('none found')}/`} · ${t(`Recording from ${rec}`)}`);
    if (AU_SOURCES[auSrc]) return say(AU_SOURCES[auSrc][1]);
    say(t('checking…'));
    pronounceSource(p.ctx, accent, word)
      .then((src) => {
        if (src) setAuSrc(src);
        say(AU_SOURCES[src]?.[1] || t('none found'));
      })
      .catch(() => say(t("couldn't check right now")));
  };
  const phBadge = phSrc && phSrc !== 'youdao' ? PH_SOURCES[phSrc]?.[0] : '';
  // The recording's badge only when it came from a different source than the phonetic (and not Youdao, the default).
  const auBadge = auSrc && auSrc !== 'youdao' && auSrc !== phSrc ? AU_SOURCES[auSrc]?.[0] : '';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(`Play ${t(name)} pronunciation of ${word}`) + (ipa ? `, /${ipa}/` : '')}
      onPress={play}
      onLongPress={info}
      delayLongPress={450}
      style={({ pressed }) => [styles.pron, { backgroundColor: c.surface }, (pressed || playing) && { backgroundColor: c.border }]}>
      <Text style={[styles.accent, { color: c.primary }]}>{accent.toUpperCase()}</Text>
      {phBadge ? <Text style={[styles.badge, { color: c.muted, borderColor: c.muted }]}>{phBadge}</Text> : null}
      <Text style={[styles.ipa, { color: pending && !ipa ? c.muted : c.text }]}>{ipa ? `/${ipa}/` : pending ? '…' : ''}</Text>
      <Text style={{ color: playing ? c.primary : c.muted, fontSize: 15 }}>{playing ? '♪' : '🔊'}</Text>
      {auBadge ? <Text style={[styles.badge, styles.badgeRound, { color: c.muted, borderColor: c.muted }]}>{auBadge}</Text> : null}
    </Pressable>
  );
}

/** British and American buttons; `names`: shown only once a phonetic is known (for words not in the dictionary). */
export function PronRow({ word, fallback, names }: { word: string; fallback?: string; names?: boolean }) {
  const c = useColors();
  const p = usePanel();
  const [tip, setTip] = useState('');
  const [shown, setShown] = useState(!names);
  useEffect(() => {
    if (!names) return;
    let live = true;
    phoneticsFor(p.ctx, word)
      .then((ph) => live && setShown(!!(ph?.uk || ph?.us)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [word, names]);
  if (!shown) return null;
  return (
    <View style={{ gap: 4 }}>
      <View style={styles.prons}>
        <PronButton word={word} accent="uk" fallback={fallback} onInfo={setTip} />
        <PronButton word={word} accent="us" fallback={fallback} onInfo={setTip} />
      </View>
      {tip ? (
        <Pressable onPress={() => setTip('')}>
          <Text style={[styles.small, { color: c.muted }]}>{tip}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A Greek or Hebrew word said in English letters (HO-pohs); it plays when there's a recording (Wikimedia Commons). */
export function SayIt({ w }: { w: StrongsWord }) {
  const c = useColors();
  const p = usePanel();
  const [rec, setRec] = useState<{ url: string; modern?: boolean } | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    let live = true;
    if (w.id) recordingFor(p.ctx, w.id).then((r) => live && setRec(r));
    return () => {
      live = false;
    };
  }, [w.id]);
  if (!w.say) return null;
  const greek = w.id?.[0] !== 'H';
  return (
    <View style={styles.prons}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={rec ? `${t('Hear it')}: /${w.say}/` : `/${w.say}/`}
        disabled={!rec}
        onPress={async () => {
          if (!rec) return;
          setPlaying(true);
          const r = await playUrl(rec.url);
          setPlaying(false);
          if (r === 'failed') p.notify(t("Couldn't play the recording. Check your connection."));
        }}
        style={[styles.pron, { backgroundColor: c.surface }]}>
        <Text style={[styles.accent, { color: c.primary }]}>{greek ? 'GRK' : 'HEB'}</Text>
        <Text style={[styles.ipa, { color: c.text }]}>/{w.say}/</Text>
        {rec ? <Text style={{ color: playing ? c.primary : c.muted, fontSize: 15 }}>{playing ? '♪' : '🔊'}</Text> : null}
      </Pressable>
      {rec ? <Text style={[styles.small, { color: c.muted }]}>{t(rec.modern ? 'Recording (Modern Greek), Wikimedia Commons' : 'Recording, Wikimedia Commons')}</Text> : null}
    </View>
  );
}

/* ----- Translating an entry and cutting long ones ----- */
/** Long text cut, with More / Less, and (when it isn't in the interface language) Translate / Original. */
function LongText({ full, limit, osis, topical, translatable, header }: { full: string; limit: number; osis?: boolean; topical?: boolean; translatable: boolean; header?: (btn: ReactNode) => ReactNode }) {
  const c = useColors();
  const p = usePanel();
  useLang();
  const plain = osis ? plainOsis(full) : full;
  const long = plain.length > limit;
  const [open, setOpen] = useState(false);
  const [translated, setTranslated] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = open || !long ? full : osis ? shortenOsis(full, limit) : shorten(full, limit);
  const segs = translated != null ? withPlainRefs([{ text: translated }]) : osis ? withPlainRefs(osisSegments(shown)) : topical ? withPlainRefs(topicSegments(shown)) : withPlainRefs([{ text: shown }]);
  const trBtn = translatable ? (
    <Chip
      label={translated != null ? 'Original' : 'Translate'}
      busy={busy}
      onPress={async () => {
        if (translated != null) return setTranslated(null);
        setBusy(true);
        try {
          setTranslated(await translateLong(p.ctx, plain));
        } catch (e: any) {
          p.notify(e?.status === 0 ? t('Translation needs a connection.') : t(e?.message || 'Translation needs a connection.'));
        }
        setBusy(false);
      }}
    />
  ) : null;
  return (
    <View style={{ gap: 6 }}>
      {header ? header(trBtn) : trBtn ? <View style={styles.rowEnd}>{trBtn}</View> : null}
      <RichText segs={segs} />
      {long && translated == null ? (
        <Pressable onPress={() => setOpen(!open)} hitSlop={6} style={{ alignSelf: 'flex-start' }}>
          <Text style={{ color: c.primary, fontWeight: '600' }}>{t(open ? 'Less' : 'More')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Term({ children, en }: { children: ReactNode; en?: string }) {
  const c = useColors();
  return (
    <Text style={[styles.term, { color: c.text }]}>
      {children}
      {en ? <Text style={{ color: c.muted, fontWeight: '400' }}> {en}</Text> : null}
    </Text>
  );
}

/** Easton's Bible Dictionary or the ISBE: references tappable, "See ABRAHAM" looks that up. */
export function EncyclopediaSection({ found, source }: { found: EncyclopediaEntry; source: 'easton' | 'isbe' }) {
  const mark = useMark();
  useLang();
  return (
    <SectionBox title={source === 'isbe' ? 'ISBE' : 'Easton'} source={found.source} color={mark[source]}>
      {found.entries.map((entry, i) => (
        <LongText
          key={i}
          full={entry.text}
          limit={source === 'isbe' ? 420 : 360}
          osis
          translatable={getLang() === 'zh'}
          header={(btn) => (
            <View style={styles.termRow}>
              <Term>{entry.term.toLowerCase()}</Term>
              {btn}
            </View>
          )}
        />
      ))}
    </SectionBox>
  );
}

/** Nave's / Torrey's topical Bible, in Chinese (主题查经) or English. */
export function TopicSection({ found, english }: { found: TopicEntry; english: boolean }) {
  const mark = useMark();
  return (
    <SectionBox title={english ? 'Topical Bible' : '主题查经'} source={found.source} color={mark.bd}>
      {found.entries.map((entry, i) => (
        <View key={i} style={{ gap: 4 }}>
          {english ? <Term>{String(entry.english).toLowerCase()}</Term> : <Term en={String(entry.english).toLowerCase()}>{entry.term}</Term>}
          <LongText full={entry.text} limit={english ? 360 : 260} topical translatable={false} />
        </View>
      ))}
    </SectionBox>
  );
}

/** One language of the Wikipedia entry, with a link to the full article. */
export function WikiSection({ found, lang }: { found: WikiEntry; lang: 'zh' | 'en' }) {
  const c = useColors();
  const mark = useMark();
  useLang();
  const x = found[lang]!;
  const zh = lang === 'zh';
  return (
    <SectionBox title={zh ? '维基百科' : 'Wikipedia'} source={found.license} color={mark.wiki}>
      <LongText
        full={x.text}
        limit={zh ? 150 : 300}
        translatable={lang !== getLang()}
        header={(btn) => (
          <View style={styles.termRow}>
            <Term>{x.title}</Term>
            {btn}
          </View>
        )}
      />
      <Pressable accessibilityRole="link" onPress={() => Linking.openURL(x.url).catch(() => {})} style={{ alignSelf: 'flex-start' }}>
        <Text style={{ color: c.primary, fontWeight: '600' }}>{zh ? '在维基百科阅读' : 'Read on Wikipedia'} ↗</Text>
      </Pressable>
    </SectionBox>
  );
}

function Label({ children }: { children: string }) {
  const c = useColors();
  return <Text style={[styles.label, { color: c.muted }]}>{t(children)}</Text>;
}
function KeyVerses({ verses }: { verses?: string[] }) {
  if (!verses?.length) return null;
  return (
    <View style={{ gap: 2 }}>
      <Label>Key verses</Label>
      <RichText segs={withPlainRefs([{ text: verses.join('; ') }])} />
    </View>
  );
}
function Bullets({ items }: { items: string[] }) {
  const c = useColors();
  return (
    <View style={{ gap: 2 }}>
      {items.map((x, i) => (
        <Text key={i} style={[styles.text, { color: c.text }]}>
          • {x}
        </Text>
      ))}
    </View>
  );
}

/** Theology: its names in the Bible's languages and others, related names, origin, definition, key verses. */
export function TheologySection({ entry: th }: { entry: TheologyEntry }) {
  const c = useColors();
  const mark = useMark();
  const zh = useLang() === 'zh';
  return (
    <SectionBox title="Theology" source={inLang(th.title)} color={mark.theology}>
      <Text style={[styles.text, { color: c.text }]}>{inLang(th.definition)}</Text>
      <Label>Names</Label>
      <View style={{ gap: 4 }}>
        {th.names.map((n, i) => (
          <Text key={i} style={[styles.text, { color: c.text }]}>
            <Text style={{ color: c.muted, fontSize: 13 }}>{LANG_NAMES[n.lang]?.[zh ? 1 : 0] || n.lang}  </Text>
            <Text style={{ fontWeight: '600', writingDirection: n.lang === 'he' || n.lang === 'arc' ? 'rtl' : 'ltr' }}>{n.text}</Text>
            {n.tr ? <Text style={{ fontStyle: 'italic' }}>  {n.tr}</Text> : null}
            {n.note ? <Text style={{ color: c.muted }}>  {inLang(n.note)}</Text> : null}
          </Text>
        ))}
      </View>
      {th.related?.length ? (
        <>
          <Label>Related names</Label>
          <Bullets items={th.related.map(inLang)} />
        </>
      ) : null}
      {th.origin ? (
        <>
          <Label>Origin</Label>
          <Text style={[styles.text, { color: c.text }]}>{inLang(th.origin)}</Text>
        </>
      ) : null}
      <KeyVerses verses={th.verses} />
    </SectionBox>
  );
}

/** Doctrine: what it teaches, how it was defined, the main views. */
export function DoctrineSection({ entry: th }: { entry: TheologyEntry }) {
  const c = useColors();
  const mark = useMark();
  useLang();
  const d = th.doctrine!;
  return (
    <SectionBox title="Doctrine" source={inLang(th.title)} color={mark.doctrine}>
      <Text style={[styles.text, { color: c.text }]}>{inLang(d.summary)}</Text>
      {d.history ? (
        <>
          <Label>How it was defined</Label>
          <Text style={[styles.text, { color: c.text }]}>{inLang(d.history)}</Text>
        </>
      ) : null}
      {d.views?.length ? (
        <>
          <Label>Views</Label>
          <Bullets items={d.views.map(inLang)} />
        </>
      ) : null}
      <KeyVerses verses={th.verses} />
    </SectionBox>
  );
}

/** One Strong's word: the word, transliteration and number, how to say it, its meaning and KJV renderings. */
export function StrongsEntry({ w, big }: { w: StrongsWord; big?: boolean }) {
  const c = useColors();
  const greek = w.id[0] === 'G';
  return (
    <View style={{ gap: 4 }}>
      <Text style={[styles.text, { color: c.text }]}>
        <Text style={{ fontSize: big ? 30 : 20, writingDirection: greek ? 'ltr' : 'rtl' }}>{w.lemma}</Text>
        <Text style={{ color: c.muted }}>  {w.translit} · {w.id}</Text>
      </Text>
      <SayIt w={w} />
      {w.def ? <Text style={[styles.text, { color: c.text }]}>{w.def}</Text> : null}
      {w.kjv ? (
        <Text style={[styles.text, { color: c.text }]}>
          <Text style={{ color: c.muted }}>KJV: </Text>
          {w.kjv}
        </Text>
      ) : null}
    </View>
  );
}
export function StrongsSection({ words, label }: { words: StrongsWord[]; label: string }) {
  const mark = useMark();
  return (
    <SectionBox title={label} source="Strong's (1890, 1894) · Open Scriptures, CC BY-SA" color={mark.strongs}>
      {words.map((w) => (
        <StrongsEntry key={w.id} w={w} />
      ))}
    </SectionBox>
  );
}

const styles = StyleSheet.create({
  text: { fontSize: 15, lineHeight: 22 },
  small: { fontSize: 12, lineHeight: 16 },
  ref: { textDecorationLine: 'underline', fontWeight: '600' },
  xref: { textDecorationLine: 'underline', fontStyle: 'italic' },
  chip: { borderRadius: 14, paddingHorizontal: 10, paddingVertical: 3 },
  chipText: { fontSize: 13, fontWeight: '600' },
  section: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, gap: 8 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionTitle: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  sectionSrc: { fontSize: 12, fontWeight: '400' },
  termRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  term: { fontSize: 15, fontWeight: '700' },
  rowEnd: { flexDirection: 'row', justifyContent: 'flex-end' },
  label: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 2 },
  prons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  pron: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 5 },
  accent: { fontSize: 11, fontWeight: '800' },
  ipa: { fontSize: 15 },
  badge: { fontSize: 9, fontWeight: '700', borderWidth: 1, borderRadius: 3, paddingHorizontal: 2, overflow: 'hidden' },
  badgeRound: { borderRadius: 7 },
});
