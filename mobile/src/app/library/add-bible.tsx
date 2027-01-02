import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Icon } from '../../components/Icon';
import { addOneBook, pickBooks, readPicked, type Picked } from '../../features/shelf/addBooks';
import { parseBibleEpub, type BibleData, type BibleVerse } from '../../features/shelf/bibleEpub';
import { KNOWN_CHINESE, KNOWN_VERSIONS, VERSION_YEARS, openBibleVersions, type MyVersion } from '../../features/shelf/bibleShelf';
import { encodeUtf8, fingerprint } from '../../features/shelf/bytes';
import { fetchBytes, getShelf, isEbook, loadLibrary, sendBytes, startShelf, useShelf, type ShelfBook } from '../../features/shelf/store';
import { BookTile } from '../../features/shelf/ShelfScreen';
import { Field, FilledBtn, font, SERIF, Sheet, SheetActions, Spacer, TextBtn, TonalBtn, toast } from '../../features/shelf/ui';
import { BOOKS, bookNameIn, isCatholicBook } from '../../lib/bible';
import { zhConverter, type Script } from '../../lib/zhConvert';
import { keepBibleBook } from '../../features/offline/keepBibles';
import { useLang } from '../../lib/i18n';
import { t } from '../../features/shelf/strings';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';

type Names = Record<string, string>;
// (made: the text in each script it's been looked at in — the ebook's own, and the other once chosen)
type Part = { book: string; names?: Names; made: Partial<Record<string, { data: BibleData; names?: Names }>>; lang: string; data: BibleData; verses: number; missing: string[]; extra: number; chapters: number; pct: number; short: string; name: string; year: string; pick: boolean };

const SCRIPT_MARK: Record<Script, string> = { 'zh-Hans': '(简)', 'zh-Hant': '(繁)' };

// Add a Bible version from an EPUB the person owns (as app.js checkBibleEpub): the app reads its books, chapters and
// verses and shows what it found (how many books, how well the chapters match the usual verse numbering, sample
// verses) before saving it. An ebook with two translations side by side gives two versions. ?lib=: a book on the
// shelf; otherwise one picked from the phone (then also put on the shelf). ?open=1: open the new Bibles afterwards.
// ?chat=<file id>&name=&author=: a book received in chat (put on the shelf too once it's added).
// ?repair=<version id>: one of the person's own Bibles that didn't finish saving (missing books) — the EPUB it came from
// is read again and only the books it's missing are saved into it (never over the others; notes in it stay).
export default function AddBible() {
  const { lib, open, repair: repairId, chat, name: chatName, author: chatAuthor } = useLocalSearchParams<{ lib?: string; open?: string; repair?: string; chat?: string; name?: string; author?: string }>();
  const c = useColors();
  useLang();
  const app = useApp();
  const ctx = { api: app.api, server: app.server };
  const shelf = useShelf();
  const { width: winW } = useWindowDimensions();
  // (.pick-grid: columns of at least 96px across the sheet)
  const inner = Math.min(winW, 680) - 40, cols = Math.max(1, Math.floor((inner + 14) / 110)), pickW = (inner - (cols - 1) * 14) / cols;
  const [source, setSource] = useState<null | { lib: ShelfBook } | { file: Picked } | { chat: { id: string; name: string; author: string } }>(null);
  const [status, setStatus] = useState('');
  const [parts, setParts] = useState<Part[] | null>(null);
  const [saving, setSaving] = useState('');
  const sha = useRef<string | null>(null);
  const stopped = useRef(false);
  const repair = repairId ? ((app.versions as MyVersion[]).find((v) => v.id === repairId && v.mine) || null) : null;

  useEffect(() => {
    if (!app.user?.id) return;
    startShelf(app.user.id).then(() => loadLibrary(ctx).catch(() => null)).then(() => {
      const b = lib && (getShelf().books || []).find((x) => x.id === lib);
      if (b) setSource({ lib: b });
      else if (chat) setSource({ chat: { id: chat, name: chatName || 'Bible', author: chatAuthor || '' } });
    });
    return () => { stopped.current = true; };
  }, [lib]);

  useEffect(() => {
    if (!source) return;
    let live = true;
    (async () => {
      setStatus(t('Reading your Bible…'));
      let parsed;
      let title = 'lib' in source ? source.lib.title : 'chat' in source ? source.chat.name : source.file.name;
      try {
        const bytes = 'lib' in source ? await fetchBytes(app.server, `/api/library/${source.lib.id}/file`)
          : 'chat' in source ? await fetchBytes(app.server, `/api/chat-file/${source.chat.id}`) : await readPicked(source.file);
        sha.current = await fingerprint(bytes);
        parsed = await parseBibleEpub(bytes, BOOKS);
      } catch (e: any) {
        if (live) setStatus(t(`This file couldn't be read as an EPUB (${e?.message || e}).`));
        return;
      }
      if (!live) return;
      setStatus(t('Checking chapters and verses…'));
      title = (parsed.title || title || 'My Bible').replace(/\.(epub|mobi|azw3?)$/i, '');
      // The usual verse numbering: the World English Bible's verses in each chapter.
      const web: Record<string, unknown[][] | null> = {};
      let next = 0;
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (next < BOOKS.length) {
          const b = BOOKS[next++];
          web[b.id] = await fetch(`${app.server}/bible/${b.id}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
        }
      }));
      const raw: { lang: string; data: BibleData; names?: Names; verses: number }[] = [{ lang: parsed.lang, data: parsed.data, names: parsed.names, verses: parsed.report.verses }];
      if (parsed.alt) raw.push({ lang: parsed.alt.lang, data: parsed.alt.data, verses: parsed.alt.report.verses });
      const out: Part[] = raw.map((p) => {
        let chapters = 0, matched = 0;
        const missing: string[] = [];
        for (const b of BOOKS) {
          const mine = p.data[b.id];
          if (!mine?.some((ch) => ch?.some((x) => x?.[0]))) { missing.push(b.name); continue; }
          mine.forEach((vs, i) => {
            if (!vs?.some((x) => x?.[0])) return;
            chapters++;
            const want = web[b.id]?.[i]?.length || 0;
            if (want && Math.abs(vs.length - want) <= 2) matched++;
          });
        }
        // (A Catholic Bible's seven more books: there's no usual numbering here to hold them against.)
        const more = Object.keys(p.data).filter((id) => isCatholicBook(id) && p.data[id].some((ch) => ch?.some((x) => x?.[0])));
        const allChapters = chapters + more.reduce((n, id) => n + p.data[id].filter((ch) => ch?.some((x) => x?.[0])).length, 0);
        const zh = /^zh/.test(p.lang);
        const known = (zh ? KNOWN_CHINESE : KNOWN_VERSIONS).find(([re]) => re.test(title));
        const plain = known?.[1] || (zh ? '中文圣经' : title.replace(/[^A-Za-z ]/g, '').split(/\s+/).filter((w) => w.length > 2).map((w) => w[0]).join('').toUpperCase().slice(0, 6) || 'MINE');
        // (Already have it, e.g. in the other characters: told apart by them.)
        const short = zh && app.versions.some((v) => v.short === plain) ? plain + SCRIPT_MARK[p.lang as Script] : plain;
        return { ...p, book: p.lang, made: { [p.lang]: { data: p.data, names: p.names } }, missing, extra: more.length, chapters: allChapters, pct: chapters ? Math.round((matched / chapters) * 100) : 0, short, name: known?.[2] || title.slice(0, 80),
          year: String(VERSION_YEARS[plain] || ''), pick: p.verses > 0 };
      });
      // Repairing: only the translation in the version's language is saved.
      if (repair) out.forEach((p) => { p.pick = p.verses > 0 && /^zh/.test(p.lang) === /^zh/.test(repair.lang || ''); });
      // (…and in the version's own characters, if it was added in the ones the ebook doesn't have.)
      if (repair && /^zh-/.test(repair.lang || '')) for (const p of out) if (p.pick && p.lang !== repair.lang) Object.assign(p, await inScript(p, repair.lang as Script));
      if (live) { setParts(out); setStatus(''); }
    })();
    return () => { live = false; };
  }, [source]);

  const update = (i: number, patch: Partial<Part>) => setParts((ps) => ps && ps.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  // A Chinese translation in the other characters: its text and its books' names.
  const inScript = async (p: Part, script: Script): Promise<Partial<Part>> => {
    let m = p.made[script];
    if (!m) {
      const conv = await zhConverter(app.server, script);
      const from = p.made[p.book]!;
      m = {
        data: Object.fromEntries(Object.entries(from.data).map(([id, chs]) => [id, chs.map((ch) => (ch || []).map((v) => (v?.[1] ? [conv(v[0]), 1] : [conv(v?.[0] || '')]) as BibleVerse))])),
        names: from.names && Object.fromEntries(Object.entries(from.names).map(([id, n]) => [id, conv(n)])),
      };
    }
    return { lang: script, data: m.data, names: m.names, made: { ...p.made, [script]: m } };
  };
  const [converting, setConverting] = useState(false);
  const chooseScript = async (i: number, script: Script) => {
    const p = parts?.[i];
    if (!p || p.lang === script || converting) return;
    setConverting(true);
    await new Promise((r) => setTimeout(r, 30)); // (so the choice shows before the work starts)
    try {
      const conv = await zhConverter(app.server, script);
      const made = await inScript(p, script);
      // (The name as typed, in these characters; a mark for the other ones swapped.)
      const other = SCRIPT_MARK[p.lang as Script];
      setParts((ps) => ps && ps.map((x, k) => (k === i ? { ...x, ...made, name: conv(x.name), short: x.short.endsWith(other) ? x.short.slice(0, -other.length) + SCRIPT_MARK[script] : conv(x.short) } : x)));
    } catch { toast(t("Couldn't get the character tables. Check your connection and try again.")); }
    setConverting(false);
  };
  const both = (parts?.length || 0) > 1;
  const add = async () => {
    if (!parts) return;
    const chosen = parts.filter((p) => p.verses > 0 && (!both || p.pick)).slice(0, repair ? 1 : 2);
    if (!chosen.length) { toast('Choose at least one translation to add.'); return; }
    const added: MyVersion[] = [];
    setSaving(t('Saving…'));
    try {
      for (const part of chosen) {
        const version = repair || (await app.api<{ version: MyVersion }>('POST', '/api/my-versions', { short: part.short, name: part.name, lang: part.lang, names: part.names, source: sha.current, year: parseInt(part.year, 10) || null })).version;
        if (repair && !repair.source && sha.current) app.api('PUT', `/api/my-versions/${repair.id}`, { source: sha.current }).catch(() => {});
        if (!repair) added.push(version);
        // (A repair saves only the books the version is missing.)
        // The Catholic books go first: if saving stops partway, some of the 66 are missing then, so a repair is offered.
        const ids = Object.keys(part.data).filter((id) => !repair?.missing || repair.missing.includes(id) || (isCatholicBook(id) && !repair.chapters?.[id]))
          .sort((a, b) => +isCatholicBook(b) - +isCatholicBook(a));
        if (repair && !ids.length) throw new Error(t(`This EPUB doesn't have the books ${repair.short} is missing.`));
        let next = 0, done = 0;
        await Promise.all(Array.from({ length: 6 }, async () => {
          while (next < ids.length) {
            if (stopped.current) throw Object.assign(new Error(t('Stopped')), { cancelled: true });
            const id = ids[next++];
            for (let tries = 0; ; tries++) {
              try { await sendBytes(app.server, 'PUT', `/api/my-versions/${version.id}/${id}`, encodeUtf8(JSON.stringify(part.data[id].map((ch) => ch || []))), 'application/json'); break; }
              catch (err: any) { if (tries >= 4 || (err.status && err.status < 500)) throw err; await new Promise((r) => setTimeout(r, 1000 * (tries + 1))); }
            }
            keepBibleBook(version.id, id, part.data[id].map((ch) => ch || []) as any).catch(() => {}); // (kept on the device too)
            setSaving(t(`Saving ${version.short} ${++done} / ${ids.length}…`));
          }
        }));
      }
      if (repair) {
        await app.refreshVersions().catch(() => {});
        setSaving('');
        toast(t(`${repair.short} repaired`));
        router.back();
        return;
      }
      if ('chat' in source!) {
        // (From chat: the same file goes on the shelf, nothing downloaded or sent again.)
        setSaving(t('Putting it on your shelf…'));
        await app.api('POST', '/api/library/from-chat', { file: source.chat.id, title: source.chat.name, author: source.chat.author }).catch(() => {});
      }
      if ('file' in source!) {
        setSaving(t('Putting it on your shelf…'));
        const r = await addOneBook(ctx, source.file);
        if (!r.book) toast(r.message);
      }
      await app.refreshVersions().catch(() => {});
      setSaving('');
      toast(`${added.map((v) => v.short).join(' + ')} · ${t('Added to your Bibles')}`);
      if (open === '1' || 'file' in source! || 'chat' in source!) openBibleVersions(app.setPosition, added);
      else router.back();
    } catch (err: any) {
      // Don't leave half-saved versions behind.
      for (const v of added) await app.api('DELETE', `/api/my-versions/${v.id}`).catch(() => {});
      setSaving('');
      toast(err.cancelled ? 'Stopped adding the Bible' : err.message);
    }
  };

  const sample = (p: Part, book: string, ch: number, v: number) => {
    const text = p.data[book]?.[ch - 1]?.[v - 1]?.[0];
    return text ? (
      <Text key={`${book}${ch}${v}`} style={[{ fontFamily: SERIF, fontSize: 16, lineHeight: 24.8, color: c.text, marginVertical: 6, paddingLeft: 10, borderLeftWidth: 3, borderLeftColor: c.border }]}>
        <Text style={[font(13, '600', 1), { color: c.primary }]}>{`${bookNameIn({ id: '', short: '', name: '', mine: true, lang: p.lang, names: p.names, chapters: p.data.tobit ? { tobit: 1 } : undefined }, book)} ${ch}:${v} `}</Text>{text}
      </Text>
    ) : null;
  };
  const epubs = (shelf.books || []).filter(isEbook);
  const [step, setStep] = useState<'choose' | 'shelf'>('choose');
  const close = () => (router.canGoBack() ? router.back() : router.replace('/shelf'));
  const field = (label: string, value: string, set: (v: string) => void, o: { max: number; numeric?: boolean; placeholder?: string }) => (
    <Field label={label} value={value} onChangeText={set} maxLength={o.max} numeric={o.numeric} placeholder={o.placeholder} />
  );
  const heading = repair ? t(`Repair ${repair.short}`) : t('Add a Bible');

  // (As the web app: sheets over the page it was opened from — choose where the EPUB is, then what was found in it.)
  return (
    <>
      <Stack.Screen options={{ headerShown: false, presentation: 'transparentModal', animation: 'none', contentStyle: { backgroundColor: 'transparent' } }} />
      <Sheet visible={!source && step === 'choose'} onClose={close} title={heading} label="Add a Bible">
        <Text style={[font(16, '400', 1.5), { color: c.muted, marginTop: -6, marginBottom: 18 }]}>{repair
          ? t(`Choose the EPUB ${repair.short} came from. Its books are saved again into ${repair.short}; your highlights and notes in it stay.`)
          : t('Choose the EPUB of a Bible you own. The app reads its books, chapters and verses and shows you what it found before adding it.')}</Text>
        <View style={{ gap: 10, marginTop: 6, marginBottom: 4 }}>
          <FilledBtn icon="addBook" label={t('From your phone or cloud')} onPress={async () => { const [f] = await pickBooks().catch(() => []); if (f) setSource({ file: f }); }} />
          <TonalBtn icon="books" label={t('From your shelf')} onPress={() => setStep('shelf')} style={{ paddingVertical: 11, paddingHorizontal: 22 }} />
        </View>
      </Sheet>
      <Sheet visible={!source && step === 'shelf'} onClose={close} title={t('Choose from your shelf')} label="Choose from shelf">
        {!shelf.books ? <Text style={[font(14), { color: c.muted, marginTop: 4 }]}>{t('Loading your shelf…')}</Text> : null}
        {shelf.books && !epubs.length ? <Text style={[font(14), { color: c.muted, marginTop: 4 }]}>{t('There are no EPUB books on your shelf yet. Add the Bible from your phone or cloud instead; it will also be put on your shelf.')}</Text> : null}
        <View style={styles.grid}>{epubs.map((b) => <BookTile key={b.id} b={b} width={pickW} label={t(`Use ${b.title}`)} meta={b.author} onPress={() => setSource({ lib: b })} onLongPress={() => {}} />)}</View>
      </Sheet>
      <Sheet visible={!!source} onClose={close} title={heading === t('Add a Bible') ? heading : heading} label="Check Bible">
        {status ? <Text style={[font(16, '400', 1.5), { color: c.muted, marginTop: -6, marginBottom: 18 }]}>{status}</Text> : null}
        {both ? <Text style={[font(16, '400', 1.5), { color: c.muted, marginTop: -6, marginBottom: 18 }]}>{t('This Bible has two translations side by side. Each can be added as its own version.')}</Text> : null}
        {parts?.map((p, i) => {
          const good = p.verses > 0;
          return (
            <View key={i} style={both ? [styles.boxed, { borderColor: c.border }] : null}>
              {both ? (
                <Pressable onPress={() => good && update(i, { pick: !p.pick })} style={styles.pick}>
                  <View style={[styles.check, { borderColor: p.pick ? c.primary : c.muted, backgroundColor: p.pick ? c.primary : 'transparent' }]}>
                    {p.pick ? <Icon name="check" size={16} color={c.onPrimary} strokeWidth={3} /> : null}
                  </View>
                  <Text style={[font(16, '600'), { color: c.text }]}>{t(/^zh/.test(p.lang) ? 'Add the Chinese translation' : 'Add the English translation')}</Text>
                </Pressable>
              ) : null}
              <Text style={[font(16, '400', 1.5), { color: c.text, marginBottom: 8 }]}>
                {good ? p.extra ? t(`Found ${66 - p.missing.length + p.extra} books: ${66 - p.missing.length} of the usual 66 and ${p.extra} that only Catholic Bibles have. ${p.chapters.toLocaleString()} chapters, ${p.verses.toLocaleString()} verses. ${p.pct}% of the usual books' chapters match the usual verse numbering.`)
                  : t(`Found ${66 - p.missing.length} of 66 books, ${p.chapters.toLocaleString()} chapters and ${p.verses.toLocaleString()} verses. ${p.pct}% of chapters match the usual verse numbering.`)
                  : t('No Bible verses were found in this EPUB.')}
              </Text>
              {p.missing.length > 0 && p.missing.length < 66 ? <Text style={[font(14), { color: c.muted, marginVertical: 14 }]}>{t(`Missing: ${p.missing.slice(0, 12).join(', ')}${p.missing.length > 12 ? '…' : ''}`)}</Text> : null}
              {good && p.pct < 90 ? <Text style={[font(16), { color: c.danger, marginBottom: 16 }]}>{t("This ebook's layout wasn't fully understood, so some verses may be in the wrong place. Check the samples below.")}</Text> : null}
              {good && !repair && /^zh-/.test(p.lang) ? (
                <View style={{ marginTop: 6, marginBottom: 8 }}>
                  <Text style={[font(14), { color: c.muted, marginBottom: 6 }]}>{t('Characters')}</Text>
                  <View accessibilityRole="radiogroup" style={[styles.scripts, { borderColor: c.border }]}>
                    {(['zh-Hans', 'zh-Hant'] as const).map((s) => {
                      const on = p.lang === s;
                      return (
                        <Pressable key={s} accessibilityRole="radio" aria-checked={on} disabled={converting || !!saving} onPress={() => chooseScript(i, s)}
                          style={[styles.script, { backgroundColor: on ? c.pill : 'transparent' }]}>
                          <Text style={[font(16, on ? '600' : '400'), { color: on ? c.primary : c.text }]}>{t(s === 'zh-Hans' ? 'Simplified' : 'Traditional')}</Text>
                          {p.book === s ? <Text style={[font(12), { color: c.muted }]}>{t('as in the book')}</Text> : null}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}
              {good ? [sample(p, 'genesis', 1, 1), sample(p, 'psalms', 23, 1), sample(p, 'john', 3, 16)] : null}
              {good && !repair ? (
                <>
                  <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end', marginTop: 16 }}>
                    <View style={{ flex: 1, minWidth: 0 }}>{field(t('Name'), p.name, (v) => update(i, { name: v }), { max: 80 })}</View>
                    <View style={{ width: 80 }}>{field(t('Year published'), p.year, (v) => update(i, { year: v }), { max: 4, numeric: true, placeholder: '2001' })}</View>
                  </View>
                  {field(t('Short name'), p.short, (v) => update(i, { short: v }), { max: 12 })}
                </>
              ) : null}
            </View>
          );
        })}
        {saving ? <Text style={[font(14), { color: c.muted, marginVertical: 14 }]}>{t('You can close this: saving carries on, and shows on your shelf.')}</Text> : null}
        {parts ? (
          <SheetActions>
            <Spacer />
            <TextBtn label={t('Cancel')} onPress={close} />
            {parts.some((p) => p.verses > 0) ? <FilledBtn label={saving || (repair ? t('Repair') : t(both ? 'Add' : 'Add version'))} disabled={!!saving || converting} onPress={add} /> : null}
          </SheetActions>
        ) : null}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 22, paddingBottom: 8 },
  scripts: { flexDirection: 'row', borderWidth: 1, borderRadius: 14, overflow: 'hidden' },
  script: { flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', paddingVertical: 6 },
  boxed: { borderWidth: 1, borderRadius: 16, paddingTop: 12, paddingHorizontal: 14, paddingBottom: 4, marginBottom: 12 },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  check: { width: 20, height: 20, borderRadius: 4, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
