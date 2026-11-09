import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { Button, Card } from '../../components/ui';
import { addOneBook, pickBooks, readPicked, type Picked } from '../../features/shelf/addBooks';
import { parseBibleEpub, type BibleData } from '../../features/shelf/bibleEpub';
import { KNOWN_CHINESE, KNOWN_VERSIONS, VERSION_YEARS, openBibleVersions, type MyVersion } from '../../features/shelf/bibleShelf';
import { encodeUtf8, fingerprint } from '../../features/shelf/bytes';
import { fetchBytes, getShelf, isEbook, loadLibrary, sendBytes, startShelf, useShelf, type ShelfBook } from '../../features/shelf/store';
import { BookTile, useTileWidth } from '../../features/shelf/ShelfScreen';
import { toast } from '../../features/shelf/ui';
import { BOOKS, bookName } from '../../lib/bible';
import { useLang } from '../../lib/i18n';
import { t } from '../../features/shelf/strings';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';

type Part = { lang: string; data: BibleData; verses: number; missing: string[]; chapters: number; pct: number; short: string; name: string; year: string; pick: boolean };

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
  const width = useTileWidth();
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
      const raw = [{ lang: parsed.lang, data: parsed.data, verses: parsed.report.verses }];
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
        const zh = /^zh/.test(p.lang);
        const known = (zh ? KNOWN_CHINESE : KNOWN_VERSIONS).find(([re]) => re.test(title));
        const short = known?.[1] || (zh ? '中文圣经' : title.replace(/[^A-Za-z ]/g, '').split(/\s+/).filter((w) => w.length > 2).map((w) => w[0]).join('').toUpperCase().slice(0, 6) || 'MINE');
        return { ...p, missing, chapters, pct: chapters ? Math.round((matched / chapters) * 100) : 0, short, name: known?.[2] || title.slice(0, 80),
          year: String(VERSION_YEARS[short] || ''), pick: p.verses > 0 };
      });
      // Repairing: only the translation in the version's language is saved.
      if (repair) out.forEach((p) => { p.pick = p.verses > 0 && /^zh/.test(p.lang) === /^zh/.test(repair.lang || ''); });
      if (live) { setParts(out); setStatus(''); }
    })();
    return () => { live = false; };
  }, [source]);

  const update = (i: number, patch: Partial<Part>) => setParts((ps) => ps && ps.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  const both = (parts?.length || 0) > 1;
  const add = async () => {
    if (!parts) return;
    const chosen = parts.filter((p) => p.verses > 0 && (!both || p.pick)).slice(0, repair ? 1 : 2);
    if (!chosen.length) { toast('Choose at least one translation to add.'); return; }
    const added: MyVersion[] = [];
    setSaving(t('Saving…'));
    try {
      for (const part of chosen) {
        const version = repair || (await app.api<{ version: MyVersion }>('POST', '/api/my-versions', { short: part.short, name: part.name, lang: part.lang, source: sha.current, year: parseInt(part.year, 10) || null })).version;
        if (repair && !repair.source && sha.current) app.api('PUT', `/api/my-versions/${repair.id}`, { source: sha.current }).catch(() => {});
        if (!repair) added.push(version);
        // (A repair saves only the books the version is missing.)
        const ids = Object.keys(part.data).filter((id) => !repair?.missing || repair.missing.includes(id));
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
    return text ? <Text key={`${book}${ch}${v}`} style={{ color: c.text, lineHeight: 21 }}><Text style={{ fontWeight: '700' }}>{`${bookName(book, /^zh/.test(p.lang))} ${ch}:${v} `}</Text>{text}</Text> : null;
  };
  const epubs = (shelf.books || []).filter(isEbook);

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <Stack.Screen options={{ title: repair ? t(`Repair ${repair.short}`) : t('Add a Bible') }} />
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        {!source ? (
          <>
            <Text style={{ color: c.text, fontSize: 15, lineHeight: 22 }}>{repair
              ? t(`Choose the EPUB ${repair.short} came from. Its books are saved again into ${repair.short}; your highlights and notes in it stay.`)
              : t('Add a Bible from an EPUB you own. The app reads its books, chapters and verses and shows you what it found first.')}</Text>
            {repair?.missing?.length ? <Text style={{ color: c.muted }}>{t(`${repair.short} is missing ${repair.missing.length} of 66 books.`)}</Text> : null}
            <Button label={t('From your phone or cloud')} onPress={async () => { const [f] = await pickBooks().catch(() => []); if (f) setSource({ file: f }); }} />
            <Text style={[styles.label, { color: c.muted }]}>{t('From your shelf')}</Text>
            {!epubs.length ? <Text style={{ color: c.muted }}>{t('There are no EPUB books on your shelf yet. Add the Bible from your phone or cloud instead; it will also be put on your shelf.')}</Text> : null}
            <View style={styles.grid}>{epubs.map((b) => <BookTile key={b.id} b={b} width={width} onPress={() => setSource({ lib: b })} onLongPress={() => {}} />)}</View>
          </>
        ) : null}
        {status ? <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>{!/couldn't/.test(status) ? <ActivityIndicator color={c.primary} /> : null}<Text style={{ color: c.text }}>{status}</Text></View> : null}
        {both ? <Text style={{ color: c.text }}>{t('This Bible has two translations side by side. Each can be added as its own version.')}</Text> : null}
        {parts?.map((p, i) => {
          const good = p.verses > 0;
          return (
            <Card key={i}>
              {both && !repair ? (
                <Pressable onPress={() => update(i, { pick: !p.pick })} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Switch value={p.pick} onValueChange={(v) => update(i, { pick: v })} disabled={!good} />
                  <Text style={{ color: c.text, fontWeight: '600' }}>{t(/^zh/.test(p.lang) ? 'Add the Chinese translation' : 'Add the English translation')}</Text>
                </Pressable>
              ) : null}
              <Text style={{ color: c.text, lineHeight: 21 }}>
                {good ? t(`Found ${66 - p.missing.length} of 66 books, ${p.chapters.toLocaleString()} chapters and ${p.verses.toLocaleString()} verses. ${p.pct}% of chapters match the usual verse numbering.`)
                  : t('No Bible verses were found in this EPUB.')}
              </Text>
              {p.missing.length > 0 && p.missing.length < 66 ? <Text style={{ color: c.muted, fontSize: 13 }}>{t(`Missing: ${p.missing.slice(0, 12).join(', ')}${p.missing.length > 12 ? '…' : ''}`)}</Text> : null}
              {good && p.pct < 90 ? <Text style={{ color: c.danger }}>{t("This ebook's layout wasn't fully understood, so some verses may be in the wrong place. Check the samples below.")}</Text> : null}
              {good ? [sample(p, 'genesis', 1, 1), sample(p, 'psalms', 23, 1), sample(p, 'john', 3, 16)] : null}
              {good && !repair ? (
                <View style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 3, gap: 4 }}>
                      <Text style={[styles.label, { color: c.muted }]}>{t('Name')}</Text>
                      <TextInput value={p.name} maxLength={80} onChangeText={(v) => update(i, { name: v })} style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.background }]} />
                    </View>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={[styles.label, { color: c.muted }]}>{t('Year published')}</Text>
                      <TextInput value={p.year} maxLength={4} keyboardType="number-pad" placeholder="2001" placeholderTextColor={c.muted} onChangeText={(v) => update(i, { year: v })} style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.background }]} />
                    </View>
                  </View>
                  <Text style={[styles.label, { color: c.muted }]}>{t('Short name')}</Text>
                  <TextInput value={p.short} maxLength={12} onChangeText={(v) => update(i, { short: v })} style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.background }]} />
                </View>
              ) : null}
            </Card>
          );
        })}
        {parts ? (
          <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'flex-end', alignItems: 'center' }}>
            {saving ? <Text style={{ color: c.muted, flex: 1 }}>{saving}</Text> : null}
            <Button label={t('Cancel')} variant="plain" onPress={() => router.back()} />
            {parts.some((p) => p.verses > 0) ? <Button label={repair ? t(`Repair ${repair.short}`) : t(both ? 'Add' : 'Add version')} busy={!!saving} onPress={add} /> : null}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, paddingBottom: 48, gap: 14, maxWidth: 720, width: '100%', alignSelf: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, rowGap: 18 },
  label: { fontSize: 13, fontWeight: '600' },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
});
