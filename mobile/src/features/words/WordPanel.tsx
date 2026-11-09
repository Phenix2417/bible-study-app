// The dictionary panel (the web app's dictionary bubble, public/app.js toggleDictionary): one word's entry — its
// pronunciations, Chinese meanings and English definitions, base form, origin, and buttons for the Bible dictionaries,
// Easton, the ISBE, Wikipedia, Theology/Doctrine and the Greek/Hebrew behind it, in the person's order, those switched
// on opening by themselves. Several words: the selection translated, a button per word, and Grammar.
// Reusable: give it the words (as the text has them) and, optionally, the book being read and what a reference does.
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, Animated, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View,
  type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance, type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { toast } from '../../components/overlay';
import { Button } from '../../components/ui';
import { BOOKS, OT_COUNT } from '../../lib/bible';
import { getLang, t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import {
  bibleTextFor, bibleTopicsFor, chineseGroups, dictKey, encyclopediaFor, englishFor, hasBibleEntry, isCjk, joinTokens, lookUp, originFor,
  originalWordsFor, theologyFor, tokenText, translate, wiktFor, wikiFor,
  type DictEntry, type EncyclopediaEntry, type EnglishDefs, type Origin, type StrongsWord, type TheologyEntry, type TopicEntry, type TopicsInfo, type WikiEntry, type WordCtx,
} from './data';
import { analyzeGrammar, type GrammarSentence } from './grammar';
import { DICT_AUTO_MAX, dictSourceLabel, getDictPrefs, setDictPrefs, useDictPrefs, type SourceKey } from './prefs';
import type { Ref } from './refs';
import {
  Chip, DoctrineSection, EncyclopediaSection, Panel, PronRow, RichText, StrongsSection, TheologySection, TopicSection, WikiSection, useMark, usePanel, type MarkKey, type PanelCtx,
} from './sections';

export type WordPanelProps = {
  /** The selected words as the text has them ("Abraham’s," …); one word opens its entry straight away. */
  words: string[];
  /** The Bible book being read (Hebrew first in the Old Testament, Greek otherwise). */
  book?: string | null;
  /** What tapping a reference does; by default it opens that passage in the Bible reader. */
  onOpenRef?: (r: Ref) => void;
  style?: ViewStyle;
};

const CREDIT_ONE = 'Chinese: ECDICT, Wiktionary (CC BY-SA) · English: ECDICT, Free Dictionary (Wiktionary), WordNet · Phonetics & audio: Youdao, Free Dictionary API · 主题查经 / Topical Bible (Nave’s, Torrey’s): 信望爱 · Easton (1897), ISBE (1915): public domain, via CrossWire · 维基百科 / Wikipedia (CC BY-SA) · Greek & Hebrew: Strong’s (1890, 1894), Open Scriptures (CC BY-SA) · Recordings: Wikimedia Commons · Theology & doctrine: this app';
const CREDIT_MULTI = `Translation: Youdao · ${CREDIT_ONE}`;

export function WordPanel({ words, book, onOpenRef, style }: WordPanelProps) {
  const app = useApp();
  const c = useColors();
  useLang();
  const ctx = useMemo<WordCtx>(() => ({ server: app.server, api: app.api }), [app.server, app.api]);
  const all = useMemo(() => words.map((w) => String(w)).filter((w) => w.trim()), [words]);
  const multi = all.length > 1;
  const joined = useMemo(() => joinTokens(all), [all]);
  const chinese = /[㐀-鿿]/.test(joined);
  const bookIndex = book ? BOOKS.findIndex((b) => b.id === book) : -1;
  const oldTestament = bookIndex >= 0 ? bookIndex < OT_COUNT : null;

  const [current, setCurrent] = useState<{ word: string; src?: string; n: number } | null>(multi ? null : { word: dictKey(all[0] || ''), n: 0 });
  const [grammar, setGrammar] = useState(false);
  const [editing, setEditing] = useState(false);
  const [atTop, setAtTop] = useState(true);
  const scroll = useRef<ScrollViewInstance>(null);
  const entryY = useRef(0);

  // The sources' credits stay out of sight until the panel is scrolled on down past its end (or pulled up when it
  // doesn't scroll), as the web app's; looking up another word puts them away again.
  const [credit, setCredit] = useState(false);
  const geo = useRef({ y: 0, h: 0, content: 0, dragFromEnd: null as number | null, touchY: null as number | null });
  const atEnd = () => geo.current.y + geo.current.h >= geo.current.content - 2;
  const showCredit = () => {
    if (credit) return;
    setCredit(true);
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 60);
  };
  const creditRef = useRef(showCredit);
  creditRef.current = showCredit;
  useEffect(() => setCredit(false), [current?.word, current?.n, grammar]);
  // (Web: the mouse wheel past the end.)
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = (scroll.current as unknown as { getScrollableNode?: () => HTMLElement })?.getScrollableNode?.();
    if (!node?.addEventListener) return;
    const wheel = (e: WheelEvent) => {
      if (e.deltaY > 0 && atEnd()) creditRef.current();
    };
    node.addEventListener('wheel', wheel, { passive: true });
    return () => node.removeEventListener('wheel', wheel);
  }, []);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
    geo.current.y = contentOffset.y;
    geo.current.h = layoutMeasurement.height;
    geo.current.content = contentSize.height;
    setAtTop(contentOffset.y < 40);
    // (iOS: pulled on past the end, it bounces.)
    if (contentOffset.y - Math.max(0, contentSize.height - layoutMeasurement.height) > 24) creditRef.current();
  };

  const panel: PanelCtx = {
    ctx,
    openRef:
      onOpenRef ||
      ((r) => {
        app.setPosition({ book: r.book, chapter: r.chapter, verse: r.v1 ?? undefined });
        router.navigate('/');
      }),
    lookUp: (word, src) => {
      const key = dictKey(word);
      if (!key) return;
      setGrammar(false);
      setCurrent((x) => ({ word: key, src, n: (x?.n || 0) + 1 }));
      scroll.current?.scrollTo({ y: 0, animated: true });
    },
    notify: (msg) => toast(msg),
  };

  const lookable = all.some((x) => dictKey(x));
  const token = current ? all.find((x) => dictKey(x) === current.word) || current.word : '';

  return (
    <Panel.Provider value={panel}>
      <View style={[{ flex: 1 }, style]}>
        <ScrollView
          ref={scroll}
          contentContainerStyle={styles.page}
          scrollEventThrottle={50}
          onScroll={onScroll}
          onLayout={(e) => (geo.current.h = e.nativeEvent.layout.height)}
          onContentSizeChange={(_w, h) => (geo.current.content = h)}
          // A drag begun at the end that doesn't go back up (Android doesn't bounce; iOS does, see onScroll).
          onScrollBeginDrag={(e) => (geo.current.dragFromEnd = atEnd() ? e.nativeEvent.contentOffset.y : null)}
          onScrollEndDrag={(e) => {
            const from = geo.current.dragFromEnd;
            geo.current.dragFromEnd = null;
            if (from != null && e.nativeEvent.contentOffset.y >= from - 1) showCredit();
          }}
          // A swipe up begun at the end (web, and a panel too short to scroll).
          onTouchStart={(e) => (geo.current.touchY = atEnd() ? e.nativeEvent.pageY : null)}
          onTouchMove={(e) => {
            const y0 = geo.current.touchY;
            if (y0 != null && y0 - e.nativeEvent.pageY > 24) {
              geo.current.touchY = null;
              showCredit();
            }
          }}
          keyboardShouldPersistTaps="handled">
          {multi ? (
            <Translation
              all={all}
              joined={joined}
              chinese={chinese}
              current={grammar ? null : current?.word || null}
              grammar={grammar}
              onWord={(w) => panel.lookUp(w)}
              onGrammar={() => {
                setGrammar(true);
                setCurrent(null);
              }}
            />
          ) : null}
          <View onLayout={(e) => (entryY.current = e.nativeEvent.layout.y)}>
            {grammar ? (
              <GrammarView text={joined} />
            ) : current ? (
              <WordEntry
                key={`${current.word}/${current.n}`}
                w={current.word}
                token={token}
                openSrc={current.src}
                flash={current.n > 0}
                oldTestament={oldTestament}
                onEdit={() => setEditing(true)}
                scrollTo={(y) => scroll.current?.scrollTo({ y: Math.max(0, entryY.current + y - 6), animated: true })}
              />
            ) : multi ? (
              chinese ? (
                lookable ? <Muted>Tap any word above for its definition.</Muted> : null
              ) : (
                <Muted>Tap any word above for its definition, or Grammar to analyse the passage.</Muted>
              )
            ) : (
              <Muted>Not in the English dictionary.</Muted>
            )}
          </View>
          {credit ? <Text style={[styles.credit, { color: c.muted }]}>{t(multi ? CREDIT_MULTI : CREDIT_ONE)}</Text> : null}
        </ScrollView>
        {!atTop ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Back to top')}
            onPress={() => scroll.current?.scrollTo({ y: 0, animated: true })}
            style={[styles.toTop, { backgroundColor: c.card, borderColor: c.border }]}>
            <Text style={{ color: c.primary, fontSize: 18, fontWeight: '700' }}>↑</Text>
          </Pressable>
        ) : null}
        <SourcesEditor visible={editing} onClose={() => setEditing(false)} />
      </View>
    </Panel.Provider>
  );
}

function Muted({ children }: { children: string }) {
  const c = useColors();
  return <Text style={[styles.muted, { color: c.muted }]}>{t(children)}</Text>;
}

/* ----- Several words: the translation, a button per word, Grammar ----- */
function Translation({ all, joined, chinese, current, grammar, onWord, onGrammar }: { all: string[]; joined: string; chinese: boolean; current: string | null; grammar: boolean; onWord: (w: string) => void; onGrammar: () => void }) {
  const c = useColors();
  const p = usePanel();
  const [zh, setZh] = useState<{ text: string; error?: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    translate(p.ctx, joined)
      .then((text) => live && setZh({ text }))
      .catch((e: any) => live && setZh({ text: e?.status === 0 ? t('Translation needs a connection.') : t(e?.message || 'Translation needs a connection.'), error: true }));
    return () => {
      live = false;
    };
  }, [joined]);
  const cjk = (x: string) => isCjk(x[0] || '') || isCjk(x.slice(-1));
  return (
    <View style={[styles.trans, { borderBottomColor: c.border }]}>
      <Text style={[styles.transEn, { color: c.text }]} accessibilityLabel={t('Tap a word for its definition')}>
        {all.map((token, i) => {
          const key = dictKey(token);
          const sp = i && !(cjk(all[i - 1]) || cjk(token)) ? ' ' : '';
          if (!key) return <Text key={i}>{sp + token}</Text>;
          const on = key === current;
          return (
            <Text key={i}>
              {sp}
              <Text
                accessibilityRole="button"
                onPress={() => onWord(key)}
                style={[styles.tw, { color: on ? c.onPrimary : c.primary, backgroundColor: on ? c.primary : 'transparent' }]}>
                {token}
              </Text>
            </Text>
          );
        })}
      </Text>
      {!chinese ? (
        <View style={{ flexDirection: 'row' }}>
          <Chip label="Grammar" active={grammar} onPress={onGrammar} />
        </View>
      ) : null}
      {zh ? (
        <Text selectable style={[styles.transZh, { color: zh.error ? c.muted : c.text }]}>
          {zh.text}
        </Text>
      ) : (
        <Text style={[styles.muted, { color: c.muted }]}>{t('Translating…')}</Text>
      )}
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
  if (!result) return <Muted>Analysing…</Muted>;
  if (result === 'error') return <Muted>{"Couldn't load the grammar tool. Check your connection and try again."}</Muted>;
  const toggle = (k: string) => setOpen((x) => (x === k ? null : k));
  return (
    <View style={{ gap: 14 }}>
      {result.map((s, si) => {
        const wordOpen = s.words.findIndex((_, wi) => open === `${si}/w${wi}`);
        return (
          <View key={si} style={{ gap: 8 }}>
            <View style={styles.gWords}>
              {s.words.map((w, wi) => {
                const on = wordOpen === wi;
                const tint = w.kind !== 'other' ? c.highlight[KIND_COLOR[w.kind]] : c.surface;
                return (
                  <Pressable
                    key={wi}
                    accessibilityRole="button"
                    accessibilityLabel={`${w.text}: ${w.en}`}
                    onPress={() => toggle(`${si}/w${wi}`)}
                    style={[styles.gWord, { backgroundColor: tint, borderColor: on ? c.text : 'transparent' }]}>
                    <Text style={{ color: c.text, fontSize: 15 }}>{w.text}</Text>
                    <Text style={{ color: c.muted, fontSize: 11 }}>{w.zh}</Text>
                  </Pressable>
                );
              })}
            </View>
            {wordOpen >= 0 ? <Text style={[styles.gExplain, { color: c.text, backgroundColor: c.card }]}>{s.words[wordOpen].explain}</Text> : null}
            {s.rows.map((r, ri) => {
              const k = `${si}/r${ri}`;
              return (
                <View key={ri} style={{ gap: 4 }}>
                  <Pressable accessibilityRole="button" onPress={() => toggle(k)} style={[styles.gRow, { borderColor: open === k ? c.primary : c.border }]}>
                    <Text style={[styles.gKey, { color: c.muted }]}>{r.key}</Text>
                    <Text style={{ color: c.text, fontSize: 15, flex: 1 }}>
                      {r.value}
                      {r.count > 1 ? <Text style={{ color: c.muted }}> ×{r.count}</Text> : null}
                    </Text>
                  </Pressable>
                  {open === k ? <Text style={[styles.gExplain, { color: c.text, backgroundColor: c.card }]}>{r.explain}</Text> : null}
                </View>
              );
            })}
          </View>
        );
      })}
      <Text style={[styles.small, { color: c.muted }]}>{t('Tap a part to see what it does. Automatic analysis (compromise) · may be wrong for unusual word order')}</Text>
    </View>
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

type Loaded = { easton?: EncyclopediaEntry; isbe?: EncyclopediaEntry; topical?: TopicEntry };

function WordEntry({ w, token, openSrc, flash, oldTestament, onEdit, scrollTo }: { w: string; token: string; openSrc?: string; flash: boolean; oldTestament: boolean | null; onEdit: () => void; scrollTo: (y: number) => void }) {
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
  const ys = useRef<Partial<Record<SectionKey, number>>>({});
  const pendingScroll = useRef<SectionKey | null>(null);
  const autoDone = useRef(false);
  const live = useRef(true);
  // Opened from a link (or another word's button): the word lights up for a moment.
  const [lit, setLit] = useState(flash);
  const [litSection, setLitSection] = useState<SectionKey | null>(null);
  const litTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(litTimer.current), []);
  useEffect(() => {
    if (!flash) return;
    const tm = setTimeout(() => setLit(false), 900);
    return () => clearTimeout(tm);
  }, []);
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
          r[x.word] = x.t ? null : await wiktFor(p.ctx, x.word);
          if (x.base) r[x.base.word] = x.base.t ? null : await wiktFor(p.ctx, x.base.word);
        }
        if (!live.current) return;
        setRows(r);
        setE(x);
        // English shown for the word (or, for an inflected word, its base form); from elsewhere when ECDICT has none.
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
      const isName = /^[A-Z]/.test(token.replace(/^[^A-Za-z]+/, ''));
      if (hasBibleEntry(i) || isName) {
        wikiFor(p.ctx, hasBibleEntry(i) ? word : w)
          .then((x) => live.current && setWiki(x))
          .catch(() => live.current && setWiki(null));
      } else setWiki(null);
    })();
  }, [e]);

  // The definitions: Chinese (ECDICT or Wiktionary) and English, for the word and its base form.
  const blocks = entry ? [{ x: entry, main: !entry.base }, ...(entry.base ? [{ x: entry.base, main: true }] : [])] : [];
  const blockHas = (x: DictEntry, main: boolean) => !!(x.t || rows[x.word]?.length || (main && (x.d || (!x.d && en))));
  const noEnglish = !entry || (!entry.t && !entry.d && !entry.base && !rows[entry.word]?.length);

  // Which sources have the word: true / false, or undefined while still asking.
  const avail: Record<SectionKey, boolean | undefined> = {
    english:
      e === undefined ? undefined
        : noEnglish ? false
          : blocks.some((b) => blockHas(b.x, b.main)) ? true
            : en === undefined && blocks.some((b) => b.main && !b.x.d) ? undefined : false,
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
    const key = k === 'topical' ? 'topical' : k;
    if ((key === 'easton' || key === 'isbe' || key === 'topical') && !loaded[key]) {
      if (busy === key || !info) return;
      setBusy(key);
      try {
        const data =
          key === 'topical'
            ? await bibleTextFor(p.ctx, info.word, getLang() === 'zh' ? 'zh' : 'en')
            : await encyclopediaFor(p.ctx, key, info.word);
        if (!live.current) return;
        setLoaded((x) => ({ ...x, [key]: data }));
      } catch (err: any) {
        if (live.current) setBusy(null);
        p.notify(err?.status === 0 ? t('The topical Bible needs a connection.') : t(err?.message || 'The topical Bible needs a connection.'));
        return;
      }
      setBusy(null);
    }
    setOpen((o) => (o.includes(k) ? o : [...o, k]));
    // (Lit up for a moment, as every place a link goes to is.)
    setLitSection(k);
    clearTimeout(litTimer.current);
    litTimer.current = setTimeout(() => live.current && setLitSection(null), 900);
    if (!quiet) {
      if (ys.current[k] != null && open.includes(k)) scrollTo(ys.current[k]!);
      else pendingScroll.current = k; // once it's laid out
    }
  };

  // Those switched on open by themselves: the first in the order the word has (all its buttons: Theology and Doctrine).
  // A "See ABRAHAM" link opens that source's entry. If none switched on has the word, the first in the order that has it.
  useEffect(() => {
    if (autoDone.current || e === undefined) return;
    const keysOf = (s: SourceKey) => (Object.keys(SOURCE_OF) as SectionKey[]).filter((k) => SOURCE_OF[k] === s);
    const has = (s: SourceKey) => {
      const ks = keysOf(s);
      if (ks.some((k) => avail[k])) return true;
      return ks.every((k) => avail[k] === false) ? false : undefined;
    };
    const openAll = (s: SourceKey) => {
      autoDone.current = true;
      for (const k of keysOf(s)) if (avail[k]) show(k, !openSrc);
    };
    if (openSrc) {
      const s = (SOURCE_OF as Record<string, SourceKey>)[openSrc];
      if (!s) return void (autoDone.current = true);
      const h = has(s);
      if (h === undefined) return;
      if (h) openAll(s);
      autoDone.current = true;
      return;
    }
    for (const s of prefs.order) {
      if (!prefs.auto.includes(s)) continue;
      const h = has(s);
      if (h === undefined) return; // wait for it
      if (h) return openAll(s);
    }
    for (const s of prefs.order) {
      const h = has(s);
      if (h === undefined) return;
      if (h) return openAll(s);
    }
    autoDone.current = true;
  });

  if (e === undefined) return <ActivityIndicator color={c.primary} style={{ marginVertical: 20 }} />;
  if (e === 'error') return <Muted>{"Couldn't load the dictionary. Check your connection."}</Muted>;

  const rank = (k: SectionKey) => prefs.order.indexOf(SOURCE_OF[k]) + (k === 'doctrine' ? 0.5 : 0);
  const buttonFor = (k: SectionKey): { label: string; aria: string } | null => {
    if (!avail[k]) return null;
    switch (k) {
      case 'english': return open.includes('english') ? null : { label: 'English', aria: 'Show the English definition' };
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
      case 'topical': return loaded.topical ? <TopicSection found={loaded.topical} english={!/[㐀-鿿]/.test(loaded.topical.entries[0]?.term || '')} /> : null;
      case 'wiki': return wiki && wikiLang ? <WikiSection found={wiki} lang={wikiLang} /> : null;
      case 'greek':
      case 'hebrew': {
        const words = orig?.find((x) => x.which === (k === 'greek' ? 'G' : 'H'))?.words;
        return words?.length ? <StrongsSection words={words} label={dictSourceLabel(k)} /> : null;
      }
      default: return null;
    }
  };

  const head = (word: string, withButtons: boolean) => (
    <View style={styles.head}>
      <Text style={[styles.word, { color: c.text }, lit && withButtons && { color: c.primary }]}>{word}</Text>
      {withButtons
        ? keys.map((k) => {
            const b = buttonFor(k);
            return b ? (
              <Chip key={k} label={b.label} accessibilityLabel={b.aria} color={mark[COLOR_OF[k]]} strong={k !== 'english' && k !== 'wiki' && k !== 'topical' && k !== 'greek' && k !== 'hebrew'} busy={busy === k} onPress={() => show(k)} />
            ) : null;
          })
        : null}
      {withButtons ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('Edit the dictionary buttons')} onPress={onEdit} hitSlop={8} style={styles.edit}>
          <Text style={{ color: c.muted, fontSize: 16 }}>✎</Text>
        </Pressable>
      ) : null}
    </View>
  );

  const defsBlock = (x: DictEntry, main: boolean) => {
    if (!defsOpen || !blockHas(x, main)) return null;
    const zhRows = rows[x.word];
    return (
      <View style={styles.defs}>
        {x.t ? (
          <Text style={[styles.zh, { color: c.text }]}>{wordLinks(x.t, x.word, p.lookUp, c.primary)}</Text>
        ) : zhRows?.length ? (
          chineseGroups(zhRows).map((g, i) => (
            <Text key={i} style={[styles.zh, { color: c.text }]}>
              {g.pos ? <Text style={[styles.pos, { color: c.muted }]}>{g.pos} </Text> : null}
              {g.items.map(([zh, sense], j) => (
                <Text key={j}>
                  {j ? '；' : ''}
                  {zh}
                  {sense ? <Text style={{ color: c.muted, fontSize: 13 }}> {sense}</Text> : null}
                </Text>
              ))}
            </Text>
          ))
        ) : null}
        {main && x.d ? (
          <Text style={[styles.en, { color: c.text }]}>{x.d}</Text>
        ) : main && en ? (
          <View style={{ gap: 3 }}>
            {en.via ? <Text style={[styles.small, { color: c.muted }]}>{t(`From “${en.via}”`)}</Text> : null}
            {en.groups.slice(0, 3).flatMap((g, gi) =>
              g.defs.slice(0, 3).map((d, i) => (
                <Text key={`${gi}/${i}`} style={[styles.en, { color: c.text }]}>
                  {i ? null : <Text style={[styles.pos, { color: c.muted }]}>{g.p} </Text>}
                  {d.d}
                  {d.ex ? <Text style={{ color: c.muted, fontStyle: 'italic' }}> “{d.ex}”</Text> : null}
                </Text>
              )),
            )}
          </View>
        ) : null}
      </View>
    );
  };

  const originLine = origin ? (
    <Text style={[styles.small, { color: c.muted }]}>
      {lang === 'zh' ? `源自${origin.zh}` : `From ${origin.en}`}
      {origin.word ? <Text style={{ color: c.text, fontSize: 14 }}> · {origin.word}</Text> : null}
      {origin.tr ? <Text style={{ fontStyle: 'italic' }}> ({origin.tr})</Text> : null}
    </Text>
  ) : null;

  return (
    <View style={{ gap: 10 }}>
      {noEnglish ? (
        <>
          {head(w, true)}
          <PronRow word={w} names />
          {originLine}
          <Muted>Not in the English dictionary.</Muted>
        </>
      ) : (
        <>
          {head(entry!.word, true)}
          <PronRow word={entry!.word} fallback={entry!.p} />
          {originLine}
          {defsBlock(entry!, !entry!.base)}
          {entry!.base ? (
            <>
              <Text style={[styles.base, { color: c.muted }]}>{t(`Base form: ${entry!.base.word}`)}</Text>
              {head(entry!.base.word, false)}
              <PronRow word={entry!.base.word} fallback={entry!.base.p} />
              {defsBlock(entry!.base, true)}
            </>
          ) : null}
        </>
      )}
      {keys
        .filter((k) => open.includes(k) && k !== 'english')
        .map((k) => (
          <View
            key={k}
            onLayout={(ev) => {
              ys.current[k] = ev.nativeEvent.layout.y;
              if (pendingScroll.current === k) {
                pendingScroll.current = null;
                scrollTo(ev.nativeEvent.layout.y);
              }
            }}
            style={[styles.sectionWrap, litSection === k && { backgroundColor: c.highlight.yellow }]}>
            {sectionFor(k)}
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
      <Text key={i++} accessibilityRole="link" onPress={() => lookUpWord(key)} style={{ color, textDecorationLine: 'underline' }}>
        {m[0]}
      </Text>,
    );
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

/* ----- The ✎: the sources' order, and which may open by themselves ----- */
// Press and hold a row, then drag it up or down (as the web app's enableHoldToDrag); its switch says whether it may open
// by itself. A quick swipe still scrolls the list. Screen readers: each row's actions move it up or down.
const ROW_GAP = 6;
function SourcesEditor({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const c = useColors();
  useLang();
  const prefs = useDictPrefs();
  const [order, setOrder] = useState<SourceKey[]>(prefs.order);
  const [dragging, setDragging] = useState<SourceKey | null>(null);
  const orderRef = useRef(order);
  orderRef.current = order;
  const heights = useRef<Partial<Record<SourceKey, number>>>({});
  const dy = useRef(new Animated.Value(0)).current;
  const drag = useRef<{ key: SourceKey; grabY: number; moved: boolean; captured: boolean } | null>(null);
  // (The saved order, unless a row is being dragged.)
  useEffect(() => {
    if (!drag.current) setOrder(prefs.order);
  }, [prefs.order]);

  const save = (next: SourceKey[]) => setDictPrefs({ ...getDictPrefs(), order: next });
  const moveBy = (k: SourceKey, d: number) => {
    const next = [...orderRef.current];
    const i = next.indexOf(k);
    const j = i + d;
    if (i < 0 || j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next);
    save(next);
  };
  const begin = (k: SourceKey, pageY: number) => {
    drag.current = { key: k, grabY: pageY, moved: false, captured: false };
    dy.setValue(0);
    setDragging(k);
    if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  };
  const follow = (pageY: number) => {
    const d = drag.current;
    if (!d) return;
    const list = [...orderRef.current];
    const i = list.indexOf(d.key);
    const next = list[i + 1];
    const prev = list[i - 1];
    const off = pageY - d.grabY;
    const room = (k: SourceKey) => (heights.current[k] || 44) + ROW_GAP;
    // Swap with a neighbour once the row has passed most of the way over it.
    if (next && off > room(next) * 0.6) {
      [list[i], list[i + 1]] = [list[i + 1], list[i]];
      d.grabY += room(next);
      d.moved = true;
    } else if (prev && off < -room(prev) * 0.6) {
      [list[i], list[i - 1]] = [list[i - 1], list[i]];
      d.grabY -= room(prev);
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
  // (Once a row is held, the list takes the finger's moves from the row's own press.)
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: () => !!drag.current,
      onPanResponderGrant: () => {
        if (drag.current) drag.current.captured = true;
      },
      onPanResponderMove: (_e, g) => follow(g.moveY),
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: () => end(),
      onPanResponderTerminate: () => end(),
    }),
  ).current;

  const toggle = (k: SourceKey, on: boolean) => {
    const auto = prefs.auto.filter((x) => x !== k);
    if (on) auto.push(k);
    setDictPrefs({ ...getDictPrefs(), auto });
  };
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={[styles.sheet, { backgroundColor: c.background }]} onPress={() => {}}>
          <SafeAreaView edges={['bottom']} style={{ gap: 12 }}>
            <View style={styles.sheetHead}>
              <Text style={[styles.sheetTitle, { color: c.text }]}>{t('Dictionary buttons')}</Text>
              <Button label={t('Done')} onPress={onClose} />
            </View>
            <Text style={[styles.small, { color: c.muted }]}>
              {t('Press and hold one, then drag it to change the order. Switch on up to 4: the first of them the word has opens by itself.')}
            </Text>
            <ScrollView style={{ maxHeight: 440 }} scrollEnabled={!dragging} keyboardShouldPersistTaps="handled">
              <View {...pan.panHandlers} accessibilityRole="list" accessibilityLabel={t('Dictionary sources, in order')} style={{ gap: ROW_GAP }}>
                {order.map((k, i) => {
                  const on = prefs.auto.includes(k);
                  const name = t(dictSourceLabel(k));
                  const held = dragging === k;
                  return (
                    <Animated.View
                      key={k}
                      onLayout={(e) => (heights.current[k] = e.nativeEvent.layout.height)}
                      style={[
                        styles.manageRow,
                        { backgroundColor: c.card, borderColor: held ? c.primary : c.border },
                        held && { transform: [{ translateY: dy }, { scale: 1.02 }], zIndex: 2, elevation: 4, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
                      ]}>
                      <Pressable
                        accessibilityRole={Platform.OS === 'web' ? undefined : 'adjustable'}
                        accessibilityLabel={t(`${name}, position ${i + 1} of ${order.length}. Press and hold to drag, or use the arrow keys.`)}
                        accessibilityActions={[{ name: 'increment', label: t('Move up') }, { name: 'decrement', label: t('Move down') }]}
                        onAccessibilityAction={(e) => moveBy(k, e.nativeEvent.actionName === 'increment' ? -1 : 1)}
                        delayLongPress={300}
                        onLongPress={(e) => begin(k, e.nativeEvent.pageY)}
                        onPressOut={() => {
                          // (Let go without moving: the list never took the finger.)
                          setTimeout(() => {
                            if (drag.current?.key === k && !drag.current.captured) end();
                          }, 0);
                        }}
                        style={[styles.grabArea, Platform.OS === 'web' ? ({ cursor: held ? 'grabbing' : 'grab', userSelect: 'none' } as object) : null]}>
                        <Ionicons name="reorder-three-outline" size={22} color={held ? c.primary : c.muted} />
                        <Text style={{ color: c.text, fontSize: 16, flex: 1 }}>{name}</Text>
                      </Pressable>
                      <Switch
                        accessibilityLabel={`${t('Opens by itself')}: ${name}`}
                        value={on}
                        disabled={!on && prefs.auto.length >= DICT_AUTO_MAX}
                        onValueChange={(v) => toggle(k, v)}
                        trackColor={{ true: c.primary, false: c.border }}
                      />
                    </Animated.View>
                  );
                })}
              </View>
            </ScrollView>
            <Button label={t('Reset')} variant="plain" onPress={() => setDictPrefs(null)} />
          </SafeAreaView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, paddingBottom: 40, gap: 12, maxWidth: 720, width: '100%', alignSelf: 'center' },
  muted: { fontSize: 14, lineHeight: 20 },
  small: { fontSize: 12, lineHeight: 17 },
  credit: { fontSize: 11, lineHeight: 15, marginTop: 18 },
  trans: { gap: 8, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  transEn: { fontSize: 17, lineHeight: 28 },
  tw: { fontWeight: '600', textDecorationLine: 'underline', borderRadius: 4 },
  transZh: { fontSize: 16, lineHeight: 24 },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  word: { fontSize: 24, fontWeight: '700', marginRight: 4 },
  edit: { paddingHorizontal: 4 },
  defs: { gap: 6 },
  sectionWrap: { borderRadius: 8, marginHorizontal: -6, paddingHorizontal: 6 },
  zh: { fontSize: 16, lineHeight: 24 },
  en: { fontSize: 15, lineHeight: 22 },
  pos: { fontSize: 13, fontStyle: 'italic' },
  base: { fontSize: 13, fontWeight: '600', marginTop: 6 },
  gWords: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  gWord: { borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3, alignItems: 'center', borderWidth: 1.5 },
  gExplain: { fontSize: 14, lineHeight: 21, padding: 10, borderRadius: 10 },
  gRow: { flexDirection: 'row', gap: 10, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7, alignItems: 'center' },
  gKey: { fontSize: 12, fontWeight: '700', width: 92 },
  toTop: { position: 'absolute', right: 16, bottom: 20, width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { padding: 16, paddingBottom: 24, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxWidth: 720, width: '100%', alignSelf: 'center' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontSize: 20, fontWeight: '700' },
  manageRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 8 },
  grabArea: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 32 },
});
