// What the dictionary panel shows (the web app's dictionary bubble, public/app.js toggleDictionary; styles.css .dict-*):
// one word's entry — its pronunciations, Chinese meanings and English definitions, base form, origin, and buttons for
// the Bible dictionaries, Easton, the ISBE, Wikipedia, Theology/Doctrine and the Greek/Hebrew behind it, in the
// person's order, those switched on opening by themselves. Several words: the selection translated, every word a
// button, and Grammar. It's the content of the bubble's scrolling panel (./bubble.tsx DictBox), which gives `reveal`.
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Platform, Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '../../components/Icon';
import { openSheet, toast } from '../../components/overlay';
import { BOOKS, OT_COUNT } from '../../lib/bible';
import { getLang, t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { B, Flow, Pill, Switch, TextBtn } from './bits';
import {
  bibleTextFor, bibleTopicsFor, chineseGroups, dictKey, encyclopediaFor, englishFor, hasBibleEntry, isCjk, joinTokens, lookUp, originFor,
  originalWordsFor, theologyFor, tokenText, translate, wiktFor, wikiFor,
  type DictEntry, type EncyclopediaEntry, type EnglishDefs, type Origin, type StrongsWord, type TheologyEntry, type TopicEntry, type TopicsInfo, type WikiEntry, type WordCtx,
} from './data';
import { analyzeGrammar, type GrammarSentence } from './grammar';
import { BUTTON_WEB, SERIF_DICT, alpha, font, shadow, useMark, type MarkKey } from './look';
import { DICT_AUTO_MAX, dictSourceLabel, getDictPrefs, setDictPrefs, useDictPrefs, type SourceKey } from './prefs';
import type { Ref } from './refs';
import {
  DoctrineSection, EncyclopediaSection, Panel, PronRow, StrongsSection, TheologySection, TopicSection, WikiSection, usePanel, xrefStyle, type PanelCtx,
} from './sections';

export type WordPanelProps = {
  /** The selected words as the text has them ("Abraham’s," …); one word opens its entry straight away. */
  words: string[];
  /** The Bible book being read (Hebrew first in the Old Testament, Greek otherwise). */
  book?: string | null;
  /** What tapping a reference does; by default it opens that passage in the Bible reader. */
  onOpenRef?: (r: Ref) => void;
  /** Scroll the panel so this view (an entry just opened) is at its top, 6px down; the panel gives it. */
  reveal?: (node: any) => void;
  /** Scroll the panel back to its top at once (another word looked up from a link). */
  toTop?: () => void;
  /** Another word (or Grammar) shown. */
  onWordChange?: () => void;
  style?: StyleProp<ViewStyle>;
};

export function WordPanel({ words, book, onOpenRef, reveal, toTop, onWordChange, style }: WordPanelProps) {
  const app = useApp();
  useLang();
  const ctx = useMemo<WordCtx>(() => ({ server: app.server, api: app.api }), [app.server, app.api]);
  const all = useMemo(() => words.map((w) => String(w)).filter((w) => w.trim()), [words]);
  const multi = all.length > 1;
  const joined = useMemo(() => joinTokens(all), [all]);
  const chinese = /[㐀-鿿]/.test(joined);
  const bookIndex = book ? BOOKS.findIndex((b) => b.id === book) : -1;
  const oldTestament = bookIndex >= 0 ? bookIndex < OT_COUNT : null;

  const [current, setCurrent] = useState<{ word: string; src?: string; n: number; byLink?: boolean } | null>(multi ? null : { word: dictKey(all[0] || ''), n: 0 });
  const [grammar, setGrammar] = useState(false);
  useEffect(() => onWordChange?.(), [current?.word, current?.n, grammar]);

  const panel: PanelCtx = {
    ctx,
    openRef:
      onOpenRef ||
      ((r) => {
        app.setPosition({ book: r.book, chapter: r.chapter, verse: r.v1 ?? undefined });
        router.navigate('/');
      }),
    // (A link in an entry: the panel back at the top, the new entry lit up.)
    lookUp: (word, src) => {
      const key = dictKey(word);
      if (!key) return;
      setGrammar(false);
      setCurrent((x) => ({ word: key, src, n: (x?.n || 0) + 1, byLink: true }));
      toTop?.();
    },
    notify: (msg) => toast(msg),
  };

  const lookable = all.some((x) => dictKey(x));
  const token = current ? all.find((x) => dictKey(x) === current.word) || current.word : '';

  return (
    <Panel.Provider value={panel}>
      <Flow style={style}>
        {multi ? (
          <B mb={10}>
            <Translation
              all={all}
              joined={joined}
              chinese={chinese}
              current={grammar ? null : current?.word || null}
              grammar={grammar}
              onWord={(w) => {
                setGrammar(false);
                setCurrent((x) => ({ word: w, n: (x?.n || 0) + 1 }));
              }}
              onGrammar={() => {
                setGrammar(true);
                setCurrent(null);
              }}
            />
          </B>
        ) : null}
        {grammar ? (
          <GrammarView key="g" text={joined} />
        ) : current ? (
          <View key={`${current.word}/${current.n}`}>
            <WordEntry
              w={current.word}
              token={token}
              all={all}
              openSrc={current.src}
              flash={!!current.byLink || !!current.src}
              oldTestament={oldTestament}
              reveal={(node) => reveal?.(node)}
            />
          </View>
        ) : multi && (!chinese || lookable) ? (
          <B mt={4} mb={4}>
            <Muted>{chinese ? 'Tap any word above for its definition.' : 'Tap any word above for its definition, or Grammar to analyse the passage.'}</Muted>
          </B>
        ) : null}
      </Flow>
    </Panel.Provider>
  );
}

/** .dict-muted: muted, 14px (4px above and below, from its <B>). */
function Muted({ children }: { children: string }) {
  const c = useColors();
  return <Text style={[font(14), { color: c.muted }]}>{t(children)}</Text>;
}

/** Lit up for a moment (the web app's flash: the app's colour at 25%, fading out over 1.6s). */
function Flash({ on, radius, children, style }: { on: number; radius: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!on) return;
    a.setValue(1);
    Animated.timing(a, { toValue: 0, duration: 1600, useNativeDriver: false }).start();
  }, [on]);
  const bg = a.interpolate({ inputRange: [0, 1], outputRange: [alpha(c.primary, 0), alpha(c.primary, 25)] });
  return <Animated.View style={[style, { backgroundColor: bg, borderRadius: radius }]}>{children}</Animated.View>;
}

/* ----- Several words: the translation, every word a button, Grammar ----- */
function Translation({ all, joined, chinese, current, grammar, onWord, onGrammar }: { all: string[]; joined: string; chinese: boolean; current: string | null; grammar: boolean; onWord: (w: string) => void; onGrammar: () => void }) {
  const c = useColors();
  const p = usePanel();
  const [zh, setZh] = useState<{ text: string; error?: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    translate(p.ctx, joined)
      .then((text) => live && setZh({ text }))
      .catch((e: any) => live && setZh({ text: t(e?.status === 0 || !e?.message ? 'Translation needs a connection.' : e.message), error: true }));
    return () => {
      live = false;
    };
  }, [joined]);
  const cjk = (x: string) => isCjk(x[0] || '') || isCjk(x.slice(-1));
  const tw = (on: boolean) => ({
    color: c.text,
    borderRadius: 5,
    ...(on
      ? { backgroundColor: alpha(c.primary, 22), textDecorationLine: 'none' as const }
      : { textDecorationLine: 'underline' as const, textDecorationStyle: 'dotted' as const, ...(Platform.OS === 'web' ? ({ textDecorationColor: alpha(c.muted, 60), textDecorationThickness: 1, textUnderlineOffset: 4 } as object) : { textDecorationColor: c.muted }) }),
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer', paddingInline: 2, marginInline: -2, paddingBlock: 1 } as object) : {}),
  });
  // (.trans: 10px below it, a line, 10px more)
  return (
    <View style={{ paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: c.border }}>
      <Text style={[font(15, 1.9, undefined, SERIF_DICT), { color: c.text, marginBottom: 8 }]} accessibilityLabel={t('Tap a word for its definition')}>
        {all.map((token, i) => {
          const key = dictKey(token);
          const sp = i && !(cjk(all[i - 1]) || cjk(token)) ? ' ' : '';
          return (
            <Text key={i}>
              {sp}
              {key ? (
                <Text accessibilityRole="button" accessibilityState={{ selected: key === current }} onPress={() => onWord(key)} style={tw(key === current)}>
                  {token}
                </Text>
              ) : (
                token
              )}
            </Text>
          );
        })}
        {!chinese ? (
          <>
            {' '}
            <View style={{ marginLeft: 4, transform: [{ translateY: -2 }] }}>
              <Pill label="Grammar" filled={grammar} onPress={onGrammar} />
            </View>
          </>
        ) : null}
      </Text>
      <Text selectable style={[font(18, 1.55), { color: zh?.error || !zh ? (zh ? c.muted : c.text) : c.text }]}>
        {zh ? zh.text : t('Translating…')}
      </Text>
    </View>
  );
}

/* ----- Grammar ----- */
const KIND_COLOR = { verb: 'pink', noun: 'blue', adj: 'green', prep: 'yellow' } as const;
function GrammarView({ text }: { text: string }) {
  const c = useColors();
  const [result, setResult] = useState<GrammarSentence[] | null | 'error'>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    analyzeGrammar(text)
      .then((r) => live && setResult(r))
      .catch(() => live && setResult('error'));
    return () => {
      live = false;
    };
  }, [text]);
  if (!result || result === 'error')
    return (
      <B mt={4} mb={4}>
        <Muted>{!result ? 'Analysing…' : "Couldn't load the grammar tool. Check your connection and try again."}</Muted>
      </B>
    );
  const toggle = (k: string) => setOpen((x) => (x === k ? null : k));
  const explain = (text: string) => <Text style={[font(14, 1.6), { color: c.text, marginTop: 2, marginHorizontal: 4, marginBottom: 8, paddingVertical: 8, paddingHorizontal: 10, borderLeftWidth: 3, borderLeftColor: c.primary, backgroundColor: c.card, borderTopRightRadius: 8, borderBottomRightRadius: 8 }]}>{text}</Text>;
  return (
    <Flow>
      {result.map((s, si) => {
        const wordOpen = s.words.findIndex((_, wi) => open === `${si}/w${wi}`);
        return (
          <B key={si} mt={si ? 12 : 0} style={si ? { paddingTop: 10, borderTopWidth: 1, borderStyle: 'dashed', borderTopColor: c.border } : null}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 6, columnGap: 4, marginBottom: 10 }}>
              {s.words.map((w, wi) => {
                const on = wordOpen === wi;
                const tint = w.kind !== 'other' ? alpha(c.highlight[KIND_COLOR[w.kind]], 60) : c.card;
                return (
                  <Pressable
                    key={wi}
                    accessibilityRole="button"
                    accessibilityLabel={`${w.text}: ${w.en}`}
                    accessibilityState={{ expanded: on }}
                    onPress={() => toggle(`${si}/w${wi}`)}
                    style={[{ alignItems: 'center', paddingVertical: 3, paddingHorizontal: 6, borderRadius: 8, borderWidth: 2, backgroundColor: tint, borderColor: on ? c.primary : 'transparent' }, BUTTON_WEB]}>
                    <Text style={[font(15, 'normal', undefined, SERIF_DICT), { color: c.text }]}>{w.text}</Text>
                    <Text style={[font(11), { color: c.muted }]}>{w.zh}</Text>
                  </Pressable>
                );
              })}
            </View>
            {wordOpen >= 0 ? explain(s.words[wordOpen].explain) : null}
            {s.rows.map((r, ri) => {
              const k = `${si}/r${ri}`;
              return (
                <View key={ri}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: open === k }}
                    onPress={() => toggle(k)}
                    style={[{ flexDirection: 'row', gap: 8, paddingVertical: 5, paddingHorizontal: 4, borderRadius: 8 }, open === k && { backgroundColor: alpha(c.primary, 12) }, BUTTON_WEB]}>
                    <Text style={[font(12, 1.45, '500'), { color: c.primary, paddingTop: 2, width: 86.8 }]}>{r.key}</Text>
                    <Text style={[font(14), { color: c.text, flex: 1 }]}>
                      {r.value}
                      {r.count > 1 ? <Text style={[font(12), { color: c.muted }]}>{` ×${r.count}`}</Text> : null}
                    </Text>
                  </Pressable>
                  {open === k ? explain(r.explain + (r.count > 1 ? `（这句话里出现了 ${r.count} 次。）` : '')) : null}
                </View>
              );
            })}
          </B>
        );
      })}
      <B mt={8}>
        <Text style={[font(11), { color: c.muted }]}>{t('Tap a part to see what it does. Automatic analysis (compromise) · may be wrong for unusual word order')}</Text>
      </B>
    </Flow>
  );
}

/* ----- One word's entry ----- */
// The panel's parts below the word, each with a button (by source, in the person's order; Doctrine after Theology).
type SectionKey = 'english' | 'theology' | 'doctrine' | 'easton' | 'isbe' | 'topical' | 'wiki' | 'greek' | 'hebrew';
const SOURCE_OF: Record<SectionKey, SourceKey> = {
  english: 'english', theology: 'theology', doctrine: 'theology', easton: 'easton', isbe: 'isbe', topical: 'topical', wiki: 'wiki', greek: 'greek', hebrew: 'hebrew',
};
const COLOR_OF: Record<SectionKey, MarkKey> = {
  english: 'english', theology: 'theology', doctrine: 'doctrine', easton: 'easton', isbe: 'isbe', topical: 'bd', wiki: 'wiki', greek: 'strongs', hebrew: 'strongs',
};
// (The four the small numbers in the text count — Theology, Doctrine, Easton, ISBE: a thicker outline.)
const STRONG = new Set<SectionKey>(['theology', 'doctrine', 'easton', 'isbe']);

type Loaded = { easton?: EncyclopediaEntry; isbe?: EncyclopediaEntry; topical?: TopicEntry };

function WordEntry({ w, token, all, openSrc, flash, oldTestament, reveal }: { w: string; token: string; all: string[]; openSrc?: string; flash: boolean; oldTestament: boolean | null; reveal: (node: any) => void }) {
  const c = useColors();
  const mark = useMark();
  const p = usePanel();
  const lang = useLang();
  const prefs = useDictPrefs();

  const [e, setE] = useState<DictEntry | null | undefined | 'error'>(undefined);
  const [rows, setRows] = useState<Record<string, [string, string, string][] | null>>({});
  const [en, setEn] = useState<EnglishDefs | null | undefined>(undefined);
  const [info, setInfo] = useState<{ info: TopicsInfo; word: string } | null>(null);
  const [wiki, setWiki] = useState<WikiEntry | null | undefined>(undefined);
  const [theo, setTheo] = useState<TheologyEntry | null | undefined>(undefined);
  const [orig, setOrig] = useState<{ which: 'G' | 'H'; words: StrongsWord[] }[] | null | undefined>(undefined);
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [open, setOpen] = useState<SectionKey[]>([]);
  const [loaded, setLoaded] = useState<Loaded>({});
  const [busy, setBusy] = useState<SectionKey | null>(null);
  // (English opened by itself: shown with no button; opened from its button, the button stays.)
  const [englishAuto, setEnglishAuto] = useState(false);
  const pendingScroll = useRef<SectionKey | null>(null);
  const autoDone = useRef(false);
  const live = useRef(true);
  const defsRef = useRef<any>(null);
  const secRefs = useRef<Partial<Record<SectionKey, any>>>({});
  const [lit, setLit] = useState<Partial<Record<SectionKey | 'head', number>>>(flash ? { head: 1 } : {});
  useEffect(() => () => {
    live.current = false;
  }, []);

  // The English dictionary (ECDICT), then Wiktionary's Chinese for words it lacks, and English definitions it lacks.
  useEffect(() => {
    lookUp(p.ctx, w)
      .then(async (x) => {
        if (!live.current) return;
        const r: Record<string, any> = {};
        if (x) {
          r[x.word] = await wiktFor(p.ctx, x.word);
          if (x.base) r[x.base.word] = await wiktFor(p.ctx, x.base.word);
        }
        if (!live.current) return;
        setRows(r);
        setE(x);
        const main = x?.base || x;
        if (main && !main.d) englishFor(p.ctx, main.word, main.t).then((d) => live.current && setEn(d));
        else setEn(null);
      })
      .catch(() => live.current && setE('error'));
    theologyFor(p.ctx, w)
      .then((x) => live.current && setTheo(x))
      .catch(() => live.current && setTheo(null));
    originalWordsFor(p.ctx, w, oldTestament)
      .then((x) => live.current && setOrig(x))
      .catch(() => live.current && setOrig(null));
    originFor(p.ctx, tokenText(token) || w, w).then((o) => live.current && setOrigin(o));
  }, [w]);

  // The Bible dictionaries (or its base form's), then Wikipedia: for words they have, and for names.
  const entry = e && e !== 'error' ? e : null;
  useEffect(() => {
    if (e === undefined) return;
    (async () => {
      let word = w;
      let i = await bibleTopicsFor(p.ctx, w);
      if (!hasBibleEntry(i) && entry?.base) {
        word = entry.base.word;
        i = await bibleTopicsFor(p.ctx, word);
      }
      if (!live.current) return;
      setInfo({ info: i, word });
      const tok = all.find((x) => dictKey(x) === w) || w;
      const isName = /^[A-Z]/.test(tok.replace(/^[^A-Za-z]+/, ''));
      if (hasBibleEntry(i) || isName) {
        wikiFor(p.ctx, hasBibleEntry(i) ? word : w)
          .then((x) => live.current && setWiki(x))
          .catch(() => live.current && setWiki(null));
      } else setWiki(null);
    })();
  }, [e]);

  // The definitions: Chinese (ECDICT, or Wiktionary when it has none) and English, for the word and its base form.
  const noEnglish = !entry || (!entry.t && !entry.d && !entry.base && !rows[entry.word]?.length);
  const blockHas = (x: DictEntry, main: boolean) => !!(x.t || rows[x.word]?.length || (main && (x.d || en)));
  const blocks = entry && !noEnglish ? [{ x: entry, main: !entry.base }, ...(entry.base ? [{ x: entry.base, main: true }] : [])] : [];

  // Which sources have the word: true / false, or undefined while still asking.
  const avail: Record<SectionKey, boolean | undefined> = {
    english:
      e === undefined ? undefined
        : noEnglish ? false
          : blocks.some((b) => b.x.t || rows[b.x.word]?.length || (b.main && b.x.d)) ? true
            : en === undefined && blocks.some((b) => b.main && !b.x.d) ? undefined : !!en,
    theology: theo === undefined ? undefined : !!theo,
    doctrine: theo === undefined ? undefined : !!theo?.doctrine,
    easton: info ? info.info.easton : undefined,
    isbe: info ? info.info.isbe : undefined,
    topical: info ? info.info.topics.length > 0 : undefined,
    wiki: wiki === undefined ? undefined : !!wiki && !!(wiki.zh || wiki.en),
    greek: orig === undefined ? undefined : !!orig?.some((x) => x.which === 'G'),
    hebrew: orig === undefined ? undefined : !!orig?.some((x) => x.which === 'H'),
  };
  if (e === 'error') avail.english = false;
  const wikiLang: 'zh' | 'en' | null = wiki ? (wiki.zh && (lang === 'zh' || !wiki.en) ? 'zh' : wiki.en ? 'en' : null) : null;

  const show = async (k: SectionKey, quiet = false) => {
    if ((k === 'easton' || k === 'isbe' || k === 'topical') && !loaded[k]) {
      if (busy === k || !info) return;
      setBusy(k);
      try {
        const data = k === 'topical' ? await bibleTextFor(p.ctx, info.word, getLang() === 'zh' ? 'zh' : 'en') : await encyclopediaFor(p.ctx, k, info.word);
        if (!live.current) return;
        setLoaded((x) => ({ ...x, [k]: data }));
      } catch (err: any) {
        if (live.current) setBusy(null);
        p.notify(err?.status === 0 ? t('The topical Bible needs a connection.') : t(err?.message || 'The topical Bible needs a connection.'));
        return;
      }
      setBusy(null);
    }
    setOpen((o) => (o.includes(k) ? o : [...o, k]));
    setLit((x) => ({ ...x, [k]: (x[k] || 0) + 1 }));
    if (!quiet) {
      if (secRefs.current[k] && open.includes(k)) reveal(secRefs.current[k]);
      else pendingScroll.current = k; // once it's laid out
    }
  };

  // Those switched on open by themselves: the first in the order the word has (all its buttons: Theology and Doctrine);
  // English shows its definitions with no button. A "See ABRAHAM" link opens that source's entry.
  useEffect(() => {
    if (autoDone.current || e === undefined) return;
    const keysOf = (s: SourceKey) => (Object.keys(SOURCE_OF) as SectionKey[]).filter((k) => SOURCE_OF[k] === s);
    const has = (s: SourceKey) => {
      const ks = keysOf(s);
      if (ks.some((k) => avail[k])) return true;
      return ks.every((k) => avail[k] === false) ? false : undefined;
    };
    const openAll = (s: SourceKey, quiet: boolean) => {
      autoDone.current = true;
      if (s === 'english') {
        setEnglishAuto(true);
        return setOpen((o) => [...o, 'english']);
      }
      for (const k of keysOf(s)) if (avail[k]) show(k, quiet);
    };
    if (openSrc) {
      const s = (SOURCE_OF as Record<string, SourceKey>)[openSrc];
      if (!s) return void (autoDone.current = true);
      const h = has(s);
      if (h === undefined) return;
      if (h) openAll(s, false);
      autoDone.current = true;
      return;
    }
    for (const s of prefs.order) {
      if (!prefs.auto.includes(s)) continue;
      const h = has(s);
      if (h === undefined) return; // wait for it
      if (h) return openAll(s, true);
    }
    autoDone.current = true;
  });

  if (e === undefined)
    return (
      <B mt={4} mb={4}>
        <Muted>Looking up…</Muted>
      </B>
    );
  if (e === 'error')
    return (
      <B mt={4} mb={4}>
        <Muted>{"Couldn't load the dictionary. Check your connection."}</Muted>
      </B>
    );

  const rank = (k: SectionKey) => prefs.order.indexOf(SOURCE_OF[k]) + (k === 'doctrine' ? 0.5 : 0);
  const buttonFor = (k: SectionKey): { label: string; aria: string } | null => {
    if (!avail[k]) return null;
    switch (k) {
      case 'english': return englishAuto ? null : { label: 'English', aria: 'Show the English definition' };
      case 'theology': return { label: 'Theology', aria: `Theology: ${theo!.title.en}` };
      case 'doctrine': return { label: 'Doctrine', aria: `Doctrine: ${theo!.title.en}` };
      case 'easton': return { label: 'Easton', aria: "Show the Easton's Bible Dictionary entry" };
      case 'isbe': return { label: 'ISBE', aria: 'Show the International Standard Bible Encyclopedia entry' };
      case 'topical': return { label: lang === 'zh' ? '主题查经' : 'Topical Bible', aria: lang === 'zh' ? 'Show the Chinese topical Bible entry' : 'Show the English topical Bible entry' };
      case 'wiki': return wikiLang ? { label: wikiLang === 'zh' ? '维基百科' : 'Wikipedia', aria: wikiLang === 'zh' ? 'Show the Chinese Wikipedia article' : 'Show the English Wikipedia article' } : null;
      case 'greek': return { label: dictSourceLabel('greek'), aria: `${dictSourceLabel('greek')}: Strong's` };
      case 'hebrew': return { label: dictSourceLabel('hebrew'), aria: `${dictSourceLabel('hebrew')}: Strong's` };
    }
  };
  const keys = (Object.keys(SOURCE_OF) as SectionKey[]).sort((a, b) => rank(a) - rank(b));
  const defsOpen = open.includes('english');

  const sectionFor = (k: SectionKey): ReactNode => {
    switch (k) {
      case 'theology': return theo ? <TheologySection entry={theo} /> : null;
      case 'doctrine': return theo?.doctrine ? <DoctrineSection entry={theo} /> : null;
      case 'easton': return loaded.easton ? <EncyclopediaSection found={loaded.easton} source="easton" /> : null;
      case 'isbe': return loaded.isbe ? <EncyclopediaSection found={loaded.isbe} source="isbe" /> : null;
      case 'topical': return loaded.topical ? <TopicSection found={loaded.topical} english={lang !== 'zh'} /> : null;
      case 'wiki': return wiki && wikiLang ? <WikiSection found={wiki} lang={wikiLang} /> : null;
      case 'greek':
      case 'hebrew': {
        const words = orig?.find((x) => x.which === (k === 'greek' ? 'G' : 'H'))?.words;
        return words?.length ? <StrongsSection words={words} label={dictSourceLabel(k)} /> : null;
      }
      default: return null;
    }
  };

  // .dict-head: the word (600 19px serif), its buttons in the person's order, then ✎ — wrapping, 10px apart.
  const head = (word: string, withButtons: boolean) => (
    <Flash on={withButtons ? lit.head || 0 : 0} radius={4} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
      <Text style={[font(19, 'normal', '600', SERIF_DICT), { color: c.text }]}>{word}</Text>
      {withButtons
        ? keys.map((k) => {
            const b = buttonFor(k);
            return b ? <Pill key={k} label={b.label} raw={k === 'topical' || k === 'wiki'} accessibilityLabel={b.aria} color={mark[COLOR_OF[k]]} strong={STRONG.has(k)} busy={busy === k} onPress={() => (k === 'english' ? showDefs() : show(k))} /> : null;
          })
        : null}
      {withButtons ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Edit the dictionary buttons')}
          onPress={editDictSources}
          style={[{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }, BUTTON_WEB]}>
          <Icon name="pencil" size={16} color={c.muted} strokeWidth={1.75} />
        </Pressable>
      ) : null}
    </Flash>
  );
  const defsAt = () => {
    if (pendingScroll.current === 'english') {
      pendingScroll.current = null;
      setTimeout(() => defsRef.current && reveal(defsRef.current), 30);
    }
  };
  const showDefs = () => {
    setOpen((o) => (o.includes('english') ? o : [...o, 'english']));
    setLit((x) => ({ ...x, english: (x.english || 0) + 1 }));
    if (open.includes('english') && defsRef.current) reveal(defsRef.current);
    else pendingScroll.current = 'english'; // (once they're laid out)
  };

  // .dict-def: the Chinese (.dict-zh 4/6px, 16px / 1.5) and English (.dict-en, muted 14px / 1.45, 6px below).
  const defBlocks = (x: DictEntry, main: boolean) => {
    if (!defsOpen || !blockHas(x, main)) return [];
    const zhRows = rows[x.word];
    const out: ReactNode[] = [];
    if (x.t)
      out.push(
        <B key="zh" mt={4} mb={6}>
          <Text style={[font(16, 1.5), { color: c.text }]}>{wordLinks(x.t, x.word, p.lookUp, c.primary)}</Text>
        </B>,
      );
    else if (zhRows?.length)
      out.push(
        <B key="zh" mt={4} mb={6}>
          {chineseGroups(zhRows).map((g, i, list) => (
            <Text key={i} style={[font(16, 1.5), { color: c.text, marginBottom: i < list.length - 1 ? 4 : 0 }]}>
              {g.pos ? <Text style={{ color: c.primary, fontWeight: '500', fontStyle: 'italic' }}>{g.pos + ' '}</Text> : null}
              {g.items.map(([zh, sense], j) => (
                <Text key={j}>
                  {j ? '；' : ''}
                  {zh}
                  {sense ? <Text style={[font(13, 1.5), { color: c.muted }]}>{` ${sense}`}</Text> : null}
                </Text>
              ))}
            </Text>
          ))}
        </B>,
      );
    if (main && x.d)
      out.push(
        <B key="en" mb={6}>
          <Text style={[font(14), { color: c.muted }]}>{x.d}</Text>
        </B>,
      );
    else if (main && en !== null)
      out.push(
        <B key="en" mb={6}>
          {en === undefined ? (
            <Text style={[font(14), { color: c.muted }]}>…</Text>
          ) : (
            <EnglishLines en={en} />
          )}
        </B>,
      );
    return out;
  };

  const originLine = origin ? (
    <B mt={2} mb={6}>
      <Text style={[font(13), { color: c.muted }]}>
        {lang === 'zh' ? `源自${origin.zh}` : `From ${origin.en}`}
        {origin.word ? <Text style={[font(15), { color: c.text }]}>{` · ${origin.word}`}</Text> : null}
        {origin.tr ? <Text>{` (${origin.tr})`}</Text> : null}
      </Text>
    </B>
  ) : null;

  const openSections = keys.filter((k) => open.includes(k) && k !== 'english' && sectionFor(k));
  const mainDefs = entry && !noEnglish ? defBlocks(entry, !entry.base) : [];
  return (
    <Flow>
      {noEnglish ? (
        <>
          {head(w, true)}
          <B mt={6} mb={4}>
            <PronRow word={w} names />
          </B>
          {originLine}
          <B mt={4} mb={4}>
            <Muted>Not in the English dictionary.</Muted>
          </B>
        </>
      ) : (
        <>
          {head(entry!.word, true)}
          <B mt={6} mb={4}>
            <PronRow word={entry!.word} fallback={entry!.p} />
          </B>
          {originLine}
          {mainDefs.length ? (
            <B mt={4} mb={6} onLayout={defsAt}>
              <View ref={defsRef} collapsable={false}>
                <Flash on={lit.english || 0} radius={8}>
                  <Flow edges={false}>{mainDefs}</Flow>
                </Flash>
              </View>
            </B>
          ) : null}
          {entry!.base ? (
            <>
              <B mt={8} mb={2}>
                <Text style={[font(13, 1.45, '500'), { color: c.primary }]}>{t(`Base form: ${entry!.base.word}`)}</Text>
              </B>
              {head(entry!.base.word, false)}
              <B mt={6} mb={4}>
                <PronRow word={entry!.base.word} fallback={entry!.base.p} />
              </B>
              {defBlocks(entry!.base, true).length ? (
                <B mt={4} mb={6} onLayout={() => !mainDefs.length && defsAt()}>
                  <View ref={mainDefs.length ? undefined : defsRef} collapsable={false}>
                    <Flash on={!mainDefs.length ? lit.english || 0 : 0} radius={8}>
                      <Flow edges={false}>{defBlocks(entry!.base, true)}</Flow>
                    </Flash>
                  </View>
                </B>
              ) : null}
            </>
          ) : null}
        </>
      )}
      {openSections.map((k, i) => (
        <B
          key={k}
          mt={i ? 14 : 10}
          onLayout={() => {
            if (pendingScroll.current === k) {
              pendingScroll.current = null;
              setTimeout(() => secRefs.current[k] && reveal(secRefs.current[k]), 30);
            }
          }}>
          <View ref={(r) => void (secRefs.current[k] = r)} collapsable={false}>
            <Flash on={lit[k] || 0} radius={8}>
              {sectionFor(k)}
            </Flash>
          </View>
        </B>
      ))}
    </Flow>
  );
}

/** English definitions (Free Dictionary or WordNet): up to 3 parts of speech, 3 meanings each, with examples. */
function EnglishLines({ en }: { en: EnglishDefs }) {
  const c = useColors();
  // Leave out slang and informal meanings, and interjections when the word has others.
  const casual = /^\((?:[^)]*\b)?(slang|informal|vulgar|stereotypically|colloquial|internet|derogatory|offensive)\b/i;
  let groups = en.groups.map((g) => ({ ...g, defs: g.defs.filter((x) => !casual.test(x.d)) })).filter((g) => g.defs.length);
  if (groups.length > 1) groups = groups.filter((g) => g.p !== 'int.');
  const line = [font(14), { color: c.muted }];
  return (
    <View>
      {en.via ? <Text style={[font(12), { color: c.muted, marginBottom: 2 }]}>{t(`From “${en.via}”`)}</Text> : null}
      {groups.slice(0, 3).map((g, gi) => (
        <View key={gi} style={gi ? { marginTop: 4 } : null}>
          {g.defs.slice(0, 3).map((d, i, list) => (
            <Text key={i} style={[line, { marginBottom: gi === Math.min(groups.length, 3) - 1 && i === list.length - 1 ? 0 : 4 }]}>
              {i ? null : <Text style={{ color: c.primary, fontWeight: '500', fontStyle: 'italic' }}>{g.p + ' '}</Text>}
              {d.d}
              {d.ex ? <Text style={{ fontStyle: 'italic', opacity: 0.85 }}>{` “${d.ex}”`}</Text> : null}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

/** English words inside a Chinese definition ("等于Abraham") look that word up when tapped. */
function wordLinks(text: string, self: string, lookUpWord: (w: string) => void, color: string) {
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of String(text).matchAll(/[A-Za-z][A-Za-z'-]{2,}/g)) {
    const key = dictKey(m[0]);
    if (!key || key === self || /^(sth|sb)$/.test(key)) continue;
    out.push(text.slice(last, m.index));
    out.push(
      <Text key={i++} accessibilityRole="link" accessibilityLabel={t(`Look up ${m[0]}`)} onPress={() => lookUpWord(key)} style={xrefStyle(color)}>
        {m[0]}
      </Text>,
    );
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

/* ----- The ✎: the sources' order, and which may open by themselves (the web app's editDictSources sheet) ----- */
export function editDictSources() {
  openSheet((close) => <SourcesEditor close={close} />, { label: 'Dictionary buttons' });
}

// Press and hold a row, then drag it up or down (enableHoldToDrag); its switch says whether it may open by itself.
function SourcesEditor({ close }: { close: () => void }) {
  const c = useColors();
  useLang();
  const prefs = useDictPrefs();
  const [order, setOrder] = useState<SourceKey[]>(prefs.order);
  const [dragging, setDragging] = useState<SourceKey | null>(null);
  const orderRef = useRef(order);
  orderRef.current = order;
  const heights = useRef<Partial<Record<SourceKey, number>>>({});
  const dy = useRef(new Animated.Value(0)).current;
  const drag = useRef<{ key: SourceKey; grabY: number; moved: boolean } | null>(null);
  useEffect(() => {
    if (!drag.current) setOrder(prefs.order);
  }, [prefs.order]);

  const save = (next: SourceKey[]) => setDictPrefs({ ...getDictPrefs(), order: next });
  const moveBy = (k: SourceKey, d: number) => {
    const next = [...orderRef.current];
    const i = next.indexOf(k), j = i + d;
    if (i < 0 || j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next);
    save(next);
  };
  const begin = (k: SourceKey, pageY: number) => {
    drag.current = { key: k, grabY: pageY, moved: false };
    dy.setValue(0);
    setDragging(k);
    if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  };
  // Swap with a neighbour once the finger passes its middle.
  const follow = (pageY: number) => {
    const d = drag.current;
    if (!d) return;
    const list = [...orderRef.current];
    const i = list.indexOf(d.key);
    const next = list[i + 1], prev = list[i - 1];
    const off = pageY - d.grabY;
    const hOf = (k: SourceKey) => heights.current[k] || 52;
    if (next && off > hOf(next) / 2) {
      [list[i], list[i + 1]] = [list[i + 1], list[i]];
      d.grabY += hOf(next);
      d.moved = true;
    } else if (prev && off < -hOf(prev) / 2) {
      [list[i], list[i - 1]] = [list[i - 1], list[i]];
      d.grabY -= hOf(prev);
      d.moved = true;
    }
    if (list.join() !== orderRef.current.join()) {
      orderRef.current = list;
      setOrder(list);
    }
    dy.setValue(pageY - d.grabY);
  };
  const end = () => {
    const d = drag.current;
    drag.current = null;
    setDragging(null);
    dy.setValue(0);
    if (d?.moved) save(orderRef.current);
  };
  const toggle = (k: SourceKey, on: boolean) => {
    const auto = prefs.auto.filter((x) => x !== k);
    if (on) auto.push(k);
    setDictPrefs({ ...getDictPrefs(), auto });
  };
  return (
    <View
      onStartShouldSetResponderCapture={() => false}
      onMoveShouldSetResponderCapture={() => !!drag.current}
      onResponderMove={(e) => follow(e.nativeEvent.pageY)}
      onResponderRelease={end}
      onResponderTerminate={end}
      onResponderTerminationRequest={() => false}>
      {/* .manage-head: the title (19px 500) and Done */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingTop: 10 }}>
        <Text accessibilityRole="header" style={[font(19, 1.45, '500'), { color: c.text }]}>{t('Dictionary buttons')}</Text>
        <Pressable accessibilityRole="button" onPress={close} style={[{ backgroundColor: c.primary, borderRadius: 22, paddingVertical: 11, paddingHorizontal: 22 }, BUTTON_WEB]}>
          <Text style={[font(16, 1.45, '500'), { color: c.onPrimary }]}>{t('Done')}</Text>
        </Pressable>
      </View>
      <Text style={[font(16), { color: c.muted, marginTop: 6, marginBottom: 18 }]}>
        {t('Press and hold one, then drag it to change the order. Switch on up to 4: the first of them the word has opens by itself.')}
      </Text>
      <View accessibilityRole="list" accessibilityLabel={t('Dictionary sources, in order')}>
        {order.map((k, i) => {
          const on = prefs.auto.includes(k);
          const name = t(dictSourceLabel(k));
          const held = dragging === k;
          return (
            <Animated.View
              key={k}
              onLayout={(e) => (heights.current[k] = e.nativeEvent.layout.height)}
              style={[
                { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border, backgroundColor: held ? c.surface : c.card, borderRadius: 10 },
                held && [{ transform: [{ translateY: dy }], zIndex: 2 }, shadow(8, 22, 0.35)],
              ]}>
              <Pressable
                accessibilityRole={Platform.OS === 'web' ? undefined : 'adjustable'}
                accessibilityLabel={t(`${name}, position ${i + 1} of ${order.length}. Press and hold to drag, or use the arrow keys.`)}
                accessibilityActions={[{ name: 'increment', label: t('Move up') }, { name: 'decrement', label: t('Move down') }]}
                onAccessibilityAction={(e) => moveBy(k, e.nativeEvent.actionName === 'increment' ? -1 : 1)}
                delayLongPress={300}
                onLongPress={(e) => begin(k, e.nativeEvent.pageY)}
                onPressOut={() => setTimeout(() => drag.current?.key === k && !drag.current.moved && end(), 0)}
                style={[{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }, Platform.OS === 'web' ? ({ cursor: held ? 'grabbing' : 'grab', userSelect: 'none' } as object) : null]}>
                <View style={{ paddingLeft: 2, paddingRight: 4 }}>
                  <Icon name="grip" size={22} color={c.muted} strokeWidth={1.75} />
                </View>
                <Text style={[font(16, 1.45, '500'), { color: c.text, flex: 1 }]}>{name}</Text>
              </Pressable>
              <Switch accessibilityLabel={`${t('Opens by itself')}: ${name}`} value={on} disabled={!on && prefs.auto.length >= DICT_AUTO_MAX} onValueChange={(v) => toggle(k, v)} />
            </Animated.View>
          );
        })}
      </View>
      {/* .sheet-actions: Reset, at the right */}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
        <TextBtn label="Reset" size={17} pad={[10, 12]} onPress={() => setDictPrefs(null)} />
      </View>
    </View>
  );
}
