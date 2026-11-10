// The pieces of the dictionary panel, drawn as the web app draws them (public/app.js, styles.css .bd, .pron, .th-*):
// text with tappable references, the pronunciation pills, and each source's entry (Easton, the ISBE, the topical Bible,
// Wikipedia, Theology, Doctrine, Strong's).
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, Platform, Pressable, Text, View, type TextStyle } from 'react-native';

import { Icon } from '../../components/Icon';
import { showTip } from '../../components/overlay';
import { getLang, t, useLang } from '../../lib/i18n';
import { useColors } from '../../theme';
import { playUrl } from './audio';
import { B, Flow, Pill, TextBtn } from './bits';
import {
  AU_SOURCES, LANG_NAMES, PH_SOURCES, inLang, phoneticsFor, pronounceSource, pronounceUrl, recordingFor, translateLong,
  type EncyclopediaEntry, type StrongsWord, type TheologyEntry, type TopicEntry, type WikiEntry, type WordCtx,
} from './data';
import { BADGE_BG, BUTTON_WEB, GREEK, HEBREW, IPA, NAMES, SERIF_DICT, alpha, font, useMark } from './look';
import { osisSegments, plainOsis, refLabel, shorten, shortenOsis, topicSegments, withPlainRefs, type Ref, type Seg } from './refs';

export { useMark, type MarkKey } from './look';

/** What the panel's parts need: the server, and what to do when a reference, another word or a message comes up. */
export type PanelCtx = {
  ctx: WordCtx;
  openRef: (r: Ref) => void;
  lookUp: (word: string, openSrc?: string) => void;
  notify: (msg: string) => void;
};
export const Panel = createContext<PanelCtx | null>(null);
export const usePanel = () => useContext(Panel)!;

const web = Platform.OS === 'web';
/** .vref: underlined, 1px, 3px under; .xref: dotted, 1.5px */
// (On the web they're buttons there, so they never break across lines: inline-block.)
const vref = (color: string): TextStyle => ({ color, textDecorationLine: 'underline', ...(web ? ({ textDecorationThickness: 1, textUnderlineOffset: 3, cursor: 'pointer', display: 'inline-block' } as object) : {}) });
const xref = (color: string): TextStyle => ({ color, textDecorationLine: 'underline', textDecorationStyle: 'dotted', ...(web ? ({ textDecorationThickness: 1.5, textUnderlineOffset: 3, cursor: 'pointer', display: 'inline-block' } as object) : {}) });

/** Text in pieces: references open the Bible, cross-references look up another entry. */
export function RichText({ segs, style }: { segs: Seg[]; style?: TextStyle | TextStyle[] }) {
  const c = useColors();
  const p = usePanel();
  return (
    <Text style={[{ color: c.text }, style as any]} selectable>
      {segs.map((s, i) =>
        s.ref ? (
          <Text key={i} accessibilityRole="link" accessibilityLabel={refLabel(s.ref)} onPress={() => p.openRef(s.ref!)} style={vref(c.primary)}>
            {s.text}
          </Text>
        ) : s.xref ? (
          <Text key={i} accessibilityRole="link" accessibilityLabel={`Look up ${s.xref}`} onPress={() => p.lookUp(s.xref!)} style={xref(c.primary)}>
            {s.text}
          </Text>
        ) : (
          <Text key={i}>{s.text}</Text>
        ),
      )}
    </Text>
  );
}
export { vref as vrefStyle, xref as xrefStyle };

/** One source's entry (.bd): a dashed line above, its name in its colour and where it's from. */
export function SectionBox({ title, source, color, children, raw }: { title: string; source?: string; color: string; children: ReactNode; raw?: boolean }) {
  const c = useColors();
  return (
    <View style={{ paddingTop: 8, borderTopWidth: 1, borderStyle: 'dashed', borderTopColor: c.border, ...(web ? {} : { borderLeftWidth: 0, borderRightWidth: 0, borderBottomWidth: 0 }) }}>
      <Text style={[font(12, 1.45, '600'), { color, letterSpacing: 0.24, marginBottom: 4 }]}>
        {raw ? title : t(title)}
        {source ? <Text style={{ fontWeight: '400', color: c.muted }}>{` · ${source}`}</Text> : null}
      </Text>
      {children}
    </View>
  );
}

/* ----- Pronunciation ----- */
const ACCENT_NAME = { uk: 'British', us: 'American' } as const;

/** The pill (.pron): border 1px, radius 16, padding 4 8 4 10, 14px; a part each 6px apart. */
function PronPill({ children, onPress, onLongPress, playing, label, disabled, refEl }: { children: ReactNode; onPress?: () => void; onLongPress?: () => void; playing?: boolean; label: string; disabled?: boolean; refEl?: { current: any } }) {
  const c = useColors();
  return (
    <Pressable
      ref={refEl}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={450}
      disabled={disabled}
      style={[
        { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: playing ? c.primary : c.border, borderRadius: 16, paddingTop: 4, paddingBottom: 4, paddingLeft: 10, paddingRight: 8 },
        playing && { backgroundColor: alpha(c.primary, 16) },
        disabled ? null : BUTTON_WEB,
      ]}>
      {children}
    </Pressable>
  );
}
function Accent({ children }: { children: string }) {
  const c = useColors();
  return <Text style={[font(11, 1.45, '700'), { color: c.primary, letterSpacing: 0.44 }]}>{t(children)}</Text>;
}
function Badge({ letter, src, round }: { letter: string; src: string; round?: boolean }) {
  const c = useColors();
  return (
    <View style={{ width: 15, height: 15, borderRadius: round ? 7.5 : 4, backgroundColor: BADGE_BG[src] || c.muted, alignItems: 'center', justifyContent: 'center', ...(round ? { marginLeft: -2 } : null) }}>
      <Text style={[font(10, 1, '700'), { color: '#fff' }]}>{letter}</Text>
    </View>
  );
}

/** "UK /ɡreɪs/ 🔊": the dictionary's phonetic until the accent's own arrives; tap to hear it, press and hold to see sources. */
export function PronButton({ word, accent, fallback }: { word: string; accent: 'uk' | 'us'; fallback?: string }) {
  const c = useColors();
  const p = usePanel();
  useLang();
  const ref = useRef<any>(null);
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
        } else if (!fallback) {
          setIpa('');
          setPhSrc('');
        }
      })
      .catch(() => live && !fallback && setIpa(''))
      .finally(() => live && setPending(false));
    return () => {
      live = false;
    };
  }, [word, accent]);

  const name = ACCENT_NAME[accent];
  const play = async () => {
    setPlaying(true);
    let src = '';
    try {
      src = await pronounceSource(p.ctx, accent, word);
    } catch (e: any) {
      setPlaying(false);
      p.notify(e?.status === 0 ? t('Pronunciation needs a connection.') : t(`No ${t(name)} recording for “${word}”.`));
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
  // A long press: where its phonetic and recording come from, in a bubble by it.
  const info = () => {
    const phName = PH_SOURCES[phSrc]?.[1];
    const say = (rec: string) =>
      ref.current?.measureInWindow((x: number, y: number, width: number, height: number) => showTip(t(`${name} phonetic: ${phName || 'none found'} · Recording: ${rec}`), { x, y, width, height }));
    if (AU_SOURCES[auSrc]) return say(AU_SOURCES[auSrc][1]);
    say('checking…');
    pronounceSource(p.ctx, accent, word)
      .then((src) => {
        if (src) setAuSrc(src);
        say(AU_SOURCES[src]?.[1] || 'none found');
      })
      .catch(() => say("couldn't check right now"));
  };
  // Youdao is the default source: no badge. The recording's badge only when it came from a different source.
  const phBadge = phSrc && phSrc !== 'youdao' ? PH_SOURCES[phSrc]?.[0] : '';
  const auBadge = auSrc && auSrc !== 'youdao' && auSrc !== phSrc ? AU_SOURCES[auSrc]?.[0] : '';
  return (
    <PronPill refEl={ref} label={t(`Play ${t(name)} pronunciation of ${word}`) + (ipa ? `, /${ipa}/` : '')} onPress={play} onLongPress={info} playing={playing}>
      <Accent>{accent.toUpperCase()}</Accent>
      {phBadge ? <Badge letter={phBadge} src={phSrc} /> : null}
      <Text style={[font(14, 1.45, undefined, IPA), { color: pending && !ipa ? c.muted : c.text }]}>{ipa ? `/${ipa}/` : pending ? '…' : ''}</Text>
      <Icon name="speaker" size={16} color={c.primary} strokeWidth={1.75} />
      {auBadge ? <Badge letter={auBadge} src={auSrc} round /> : null}
    </PronPill>
  );
}

/** .dict-prons: British and American (flex, wrap, 6px apart). `names`: only once a phonetic is known. */
export function PronRow({ word, fallback, names }: { word: string; fallback?: string; names?: boolean }) {
  const p = usePanel();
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
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      <PronButton word={word} accent="uk" fallback={fallback} />
      <PronButton word={word} accent="us" fallback={fallback} />
    </View>
  );
}

/** A Greek or Hebrew word said in English letters (HO-pohs), in the same pill; it plays when there's a recording. */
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
    <View style={{ flexDirection: 'row' }}>
      <PronPill
        label={rec ? `${t('Hear it')}: /${w.say}/` : `/${w.say}/`}
        disabled={!rec}
        playing={playing}
        onPress={async () => {
          if (!rec) return;
          setPlaying(true);
          await playUrl(rec.url);
          setPlaying(false);
        }}>
        <Accent>{greek ? 'GRK' : 'HEB'}</Accent>
        <Text style={[font(14, 1.45, undefined, IPA), { color: c.text }]}>/{w.say}/</Text>
        {rec ? <Icon name="speaker" size={16} color={c.primary} strokeWidth={1.75} /> : null}
      </PronPill>
    </View>
  );
}

/* ----- An entry's text: cut when long (More / Less), and Translate / Original when it isn't in the interface language ----- */
type Long = { full: string; limit: number; osis?: boolean; topical?: boolean; english?: boolean; lh?: number };
function useLong({ full, limit, osis }: Long) {
  const p = usePanel();
  const plain = osis ? plainOsis(full) : full;
  const long = plain.length > limit;
  const [open, setOpen] = useState(false);
  const [translated, setTranslated] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toggleTr = async () => {
    if (translated != null) {
      setTranslated(null);
      setOpen(false);
      return;
    }
    setBusy(true);
    try {
      setTranslated(await translateLong(p.ctx, plain));
    } catch (e: any) {
      p.notify(e?.status === 0 ? t('Translation needs a connection.') : t(e?.message || 'Translation needs a connection.'));
    }
    setBusy(false);
  };
  return { long, open, setOpen, translated, busy, toggleTr };
}
function BdText({ l, s, serif }: { l: Long; s: ReturnType<typeof useLong>; serif: boolean }) {
  const shown = s.open || !s.long ? l.full : l.osis ? shortenOsis(l.full, l.limit) : shorten(l.full, l.limit);
  const segs = s.translated != null ? withPlainRefs([{ text: s.translated }]) : l.osis ? withPlainRefs(osisSegments(shown)) : l.topical ? withPlainRefs(topicSegments(shown)) : withPlainRefs([{ text: shown }]);
  return <RichText segs={segs} style={serif ? font(14, 1.6, undefined, SERIF_DICT) : font(14, 1.7)} />;
}
const TrPill = ({ s }: { s: ReturnType<typeof useLong> }) => <Pill label={s.translated != null ? 'Original' : 'Translate'} busy={s.busy} onPress={s.toggleTr} />;
const More = ({ s }: { s: ReturnType<typeof useLong> }) =>
  s.long && s.translated == null ? <TextBtn label={s.open ? 'Less' : 'More'} size={15} pad={[8, 8]} onPress={() => s.setOpen(!s.open)} /> : null; // (.sel-toolbar .text-btn: 15px, 8px around)

/** .bd-term: 600 16px, 6px above (lower case and capitalised for English terms). */
function Term({ children, en, capitalize, style }: { children: ReactNode; en?: string; capitalize?: boolean; style?: TextStyle }) {
  const c = useColors();
  return (
    <Text style={[font(16, 1.45, '600'), { color: c.text, marginTop: 6 }, capitalize && { textTransform: 'capitalize' }, style]}>
      {children}
      {en ? <Text style={[font(12, 1.45, '400'), { color: c.muted, textTransform: 'capitalize' }]}>{` ${en}`}</Text> : null}
    </Text>
  );
}
/** .bd-term-row: the term and its Translate button, on one baseline, 10px apart. */
const TermRow = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 10 }}>{children}</View>;

/** Easton's Bible Dictionary or the ISBE: references tappable, "See ABRAHAM" looks that up. */
export function EncyclopediaSection({ found, source }: { found: EncyclopediaEntry; source: 'easton' | 'isbe' }) {
  const mark = useMark();
  useLang();
  return (
    <SectionBox title={source === 'isbe' ? 'ISBE' : 'Easton'} raw source={found.source} color={mark[source]}>
      {found.entries.map((entry, i, list) => (
        <EncyclopediaEntryView key={i} term={entry.term} full={entry.text} limit={source === 'isbe' ? 420 : 360} after={i ? afterEntry(list[i - 1].text, source === 'isbe' ? 420 : 360, true) : 4} />
      ))}
    </SectionBox>
  );
}
// (What the entry before leaves below it: its text's 2px, or nothing after its More button; the section's heading: 4px.)
const afterEntry = (text: string, limit: number, osis = false) => ((osis ? plainOsis(text) : text).length > limit ? 0 : 2);
function EncyclopediaEntryView({ term, full, limit, after }: { term: string; full: string; limit: number; after: number }) {
  const l: Long = { full, limit, osis: true };
  const s = useLong(l);
  return (
    <Flow after={after}>
      <TermRow>
        <Term capitalize>{term.toLowerCase()}</Term>
        {getLang() === 'zh' ? <TrPill s={s} /> : null}
      </TermRow>
      <B mt={4} mb={2}>
        <BdText l={l} s={s} serif />
      </B>
      {s.long && s.translated == null ? <More s={s} /> : null}
    </Flow>
  );
}

/** Nave's / Torrey's topical Bible, in Chinese (主题查经) or English. */
export function TopicSection({ found, english }: { found: TopicEntry; english: boolean }) {
  const mark = useMark();
  return (
    <SectionBox title={english ? 'Topical Bible' : '主题查经'} raw source={found.source} color={mark.bd}>
      {found.entries.map((entry, i, list) => (
        <TopicEntryView key={i} entry={entry} english={english} after={i ? afterEntry(list[i - 1].text, english ? 360 : 260) : 4} />
      ))}
    </SectionBox>
  );
}
function TopicEntryView({ entry, english, after }: { entry: TopicEntry['entries'][number]; english: boolean; after: number }) {
  const l: Long = { full: entry.text, limit: english ? 360 : 260, topical: true };
  const s = useLong(l);
  return (
    <Flow after={after}>
      <B mt={6}>{english ? <Term capitalize style={{ marginTop: 0 }}>{String(entry.english).toLowerCase()}</Term> : <Term style={{ marginTop: 0 }} en={String(entry.english).toLowerCase()}>{entry.term}</Term>}</B>
      <B mt={4} mb={2}>
        <BdText l={l} s={s} serif={english} />
      </B>
      {s.long ? <More s={s} /> : null}
    </Flow>
  );
}

/** One language of the Wikipedia entry, with a link to the full article. */
export function WikiSection({ found, lang }: { found: WikiEntry; lang: 'zh' | 'en' }) {
  const c = useColors();
  const mark = useMark();
  useLang();
  const x = found[lang]!;
  const zh = lang === 'zh';
  const l: Long = { full: x.text, limit: zh ? 150 : 300 };
  const s = useLong(l);
  return (
    <SectionBox title={zh ? '维基百科' : 'Wikipedia'} raw source={found.license} color={mark.wiki}>
      <Flow after={4}>
        <TermRow>
          <Term>{x.title}</Term>
          {lang !== getLang() ? <TrPill s={s} /> : null}
        </TermRow>
        <B mt={4} mb={2}>
          <BdText l={l} s={s} serif={!zh} />
        </B>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <More s={s} />
          <Pressable accessibilityRole="link" onPress={() => Linking.openURL(x.url).catch(() => {})} style={[{ paddingVertical: 2 }, BUTTON_WEB]}>
            <Text style={[font(14), { color: c.primary }]}>{zh ? '在维基百科阅读' : t('Read on Wikipedia')} ↗</Text>
          </Pressable>
        </View>
      </Flow>
    </SectionBox>
  );
}

/** .th-label: 13px 600 muted, 10px above, 4px below. */
function Label({ children }: { children: string }) {
  const c = useColors();
  return <Text style={[font(13, 1.45, '600'), { color: c.muted }]}>{t(children)}</Text>;
}
/** .bd-text: 14px, line height 1.7. */
function Para({ children }: { children: string }) {
  const c = useColors();
  return <Text style={[font(14, 1.7), { color: c.text }]}>{children}</Text>;
}
/** .th-list: bullets, 1.2em in, 14px / 1.6. */
function Bullets({ items }: { items: string[] }) {
  const c = useColors();
  return (
    <View>
      {items.map((x, i) => (
        <View key={i} style={{ flexDirection: 'row' }}>
          <Text style={[font(14, 1.6), { color: c.text, width: 16.8, textAlign: 'center' }]}>•</Text>
          <Text style={[font(14, 1.6), { color: c.text, flex: 1 }]}>{x}</Text>
        </View>
      ))}
    </View>
  );
}
// (Called, not used as a component: its blocks take part in the section's <Flow>.)
function keyVerses(verses?: string[]) {
  if (!verses?.length) return null;
  return (
    <>
      <B mt={10} mb={4}>
        <Label>Key verses</Label>
      </B>
      <B mt={4} mb={2}>
        <RichText segs={withPlainRefs([{ text: verses.join('; ') }])} style={font(14, 1.7)} />
      </B>
    </>
  );
}

/** Theology: its names in the Bible's languages and others, related names, origin, definition, key verses. */
export function TheologySection({ entry: th }: { entry: TheologyEntry }) {
  const c = useColors();
  const mark = useMark();
  const zh = useLang() === 'zh';
  return (
    <SectionBox title="Theology" source={inLang(th.title)} color={mark.theology}>
      <Flow after={4}>
        <B mt={4} mb={2}>
          <Para>{inLang(th.definition)}</Para>
        </B>
        <B mt={10} mb={4}>
          <Label>Names</Label>
        </B>
        <View style={{ gap: 4 }}>
          {th.names.map((n, i) => (
            <View key={i} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', rowGap: 4, columnGap: 8 }}>
              <Text style={[font(12), { color: c.muted, minWidth: 43.2 }]}>{LANG_NAMES[n.lang]?.[zh ? 1 : 0] || n.lang}</Text>
              <Text style={[font(18, 1.45, undefined, NAMES), { color: c.text, writingDirection: n.lang === 'he' || n.lang === 'arc' ? 'rtl' : 'ltr' }]}>{n.text}</Text>
              {n.tr ? <Text style={[font(14), { color: c.muted, fontStyle: 'italic' }]}>{n.tr}</Text> : null}
              {n.note ? <Text style={[font(13), { color: c.muted }]}>{inLang(n.note)}</Text> : null}
            </View>
          ))}
        </View>
        {th.related?.length ? (
          <>
            <B mt={10} mb={4}>
              <Label>Related names</Label>
            </B>
            <B mt={2} mb={4}>
              <Bullets items={th.related.map(inLang)} />
            </B>
          </>
        ) : null}
        {th.origin ? (
          <>
            <B mt={10} mb={4}>
              <Label>Origin</Label>
            </B>
            <B mt={4} mb={2}>
              <Para>{inLang(th.origin)}</Para>
            </B>
          </>
        ) : null}
        {keyVerses(th.verses)}
      </Flow>
    </SectionBox>
  );
}

/** Doctrine: what it teaches, how it was defined, the main views. */
export function DoctrineSection({ entry: th }: { entry: TheologyEntry }) {
  const mark = useMark();
  useLang();
  const d = th.doctrine!;
  return (
    <SectionBox title="Doctrine" source={inLang(th.title)} color={mark.doctrine}>
      <Flow after={4}>
        <B mt={4} mb={2}>
          <Para>{inLang(d.summary)}</Para>
        </B>
        {d.history ? (
          <>
            <B mt={10} mb={4}>
              <Label>How it was defined</Label>
            </B>
            <B mt={4} mb={2}>
              <Para>{inLang(d.history)}</Para>
            </B>
          </>
        ) : null}
        {d.views?.length ? (
          <>
            <B mt={10} mb={4}>
              <Label>Views</Label>
            </B>
            <B mt={2} mb={4}>
              <Bullets items={d.views.map(inLang)} />
            </B>
          </>
        ) : null}
        {keyVerses(th.verses)}
      </Flow>
    </SectionBox>
  );
}

/** One Strong's word in the dictionary panel: the word, transliteration and number, how to say it, meaning, KJV. */
export function StrongsEntry({ w }: { w: StrongsWord }) {
  const c = useColors();
  const greek = w.id[0] === 'G';
  return (
    <Flow>
      <TermRow>
        <Text style={[font(21, 1.45, undefined, greek ? GREEK : HEBREW), { color: c.text, writingDirection: greek ? 'ltr' : 'rtl' }]}>{w.lemma}</Text>
        <Text style={[font(12), { color: c.muted, textTransform: 'capitalize' }]}>{` ${w.translit} · ${w.id}`}</Text>
      </TermRow>
      {w.say ? (
        <B mt={6} mb={4}>
          <SayIt w={w} />
        </B>
      ) : null}
      {w.def ? (
        <B mt={4} mb={2}>
          <Text style={[font(14, 1.6, undefined, SERIF_DICT), { color: c.text }]}>{w.def}</Text>
        </B>
      ) : null}
      {w.kjv ? (
        <B mt={4} mb={2}>
          <Text style={[font(14, 1.6, undefined, SERIF_DICT), { color: c.text }]}>
            <Text style={[font(14, 1.6), { color: c.muted }]}>{t('KJV: ')}</Text>
            {w.kjv}
          </Text>
        </B>
      ) : null}
    </Flow>
  );
}
export function StrongsSection({ words, label }: { words: StrongsWord[]; label: string }) {
  const mark = useMark();
  return (
    <SectionBox title={label} raw source="Strong's (1890, 1894) · Open Scriptures, CC BY-SA" color={mark.strongs}>
      {words.map((w) => (
        <StrongsEntry key={w.id} w={w} />
      ))}
    </SectionBox>
  );
}

/** A Strong's number on its own, as the web app's sheet shows it (strongsSheet): the word big, then the rest. */
export function StrongsSheetBody({ id, w }: { id: string; w: StrongsWord }) {
  const c = useColors();
  const lang = useLang();
  const greek = id[0] === 'G';
  return (
    <Flow>
      <B mt={4} mb={16}>
        <Text accessibilityRole="header" style={[font(22, 'normal', '500', greek ? GREEK : HEBREW), { color: c.text, writingDirection: greek ? 'ltr' : 'rtl' }]}>
          {w.lemma}
        </Text>
      </B>
      <B mt={14} mb={14}>
        <Text style={[font(14), { color: c.muted }]}>{`${w.translit} · ${greek ? (lang === 'zh' ? '希腊文' : 'Greek') : lang === 'zh' ? '希伯来文' : 'Hebrew'} · Strong's ${id}`}</Text>
      </B>
      {w.say ? (
        <B mt={6} mb={4}>
          <SayIt w={{ ...w, id }} />
        </B>
      ) : null}
      {w.def ? (
        <B mt={12} mb={6}>
          <Text style={[font(16, 1.55), { color: c.text }]}>{w.def}</Text>
        </B>
      ) : null}
      {w.kjv ? (
        <B mt={0} mb={12}>
          <Text style={[font(15, 1.5), { color: c.text }]}>
            <Text style={[font(14), { color: c.muted }]}>{t('KJV: ')}</Text>
            {w.kjv}
          </Text>
        </B>
      ) : null}
      <B mt={16} mb={16}>
        <Text style={[font(16), { color: c.muted }]}>{"Strong's Greek and Hebrew dictionaries (1890, 1894) · Open Scriptures, CC BY-SA"}</Text>
      </B>
    </Flow>
  );
}
