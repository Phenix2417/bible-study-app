import { Stack, router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, Card } from '../../components/ui';
import { shortCommentaryName } from '../../features/commentary/text';
import { useCommentaries } from '../../features/commentary/store';
import { addOneBook, pickBooks, readPicked, type Picked } from '../../features/shelf/addBooks';
import { bibleOnShelf } from '../../features/shelf/bibleShelf';
import { cleanBookTitle } from '../../features/shelf/booknames';
import { fingerprint } from '../../features/shelf/bytes';
import { parseCommentaryBook, shelfBookBytes, type ParsedCommentary } from '../../features/shelf/commentaryBook';
import { libraryApi } from '../../features/shelf/local';
import { getShelf, loadLibrary, startShelf, type ShelfBook } from '../../features/shelf/store';
import { OptionRow, toast } from '../../features/shelf/ui';
import { bookName } from '../../lib/bible';
import { getLang, useLang } from '../../lib/i18n';
import { t } from '../../features/shelf/strings';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';

// Add a commentary from a book the person has (as app.js addCommentarySheet): one on the shelf that says it's about
// the Bible, or a file (put on the shelf when it's added). The book is read into Bible books, chapters and comments by
// their verses (shelf/commentaryBook.ts), what was found is shown first, then it's kept as one of their commentaries —
// only where each comment is in the book goes to the server; the commentary page reads the comments from the book.
export default function AddCommentary() {
  const c = useColors();
  useLang();
  const app = useApp();
  const ctx = { api: libraryApi(app.api), server: app.server };
  const cms = useCommentaries();
  const [books, setBooks] = useState<ShelfBook[] | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [found, setFound] = useState<{ parsed: ParsedCommentary; full: string; zh: boolean; bytes: Uint8Array; shelf: ShelfBook | null; file: Picked | null } | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState('');
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);

  useEffect(() => {
    if (!app.user?.id) return;
    // (Only books that say they're about the Bible: an EPUB or MOBI with 圣经 / Bible in their details.)
    startShelf(app.user.id).then(() => loadLibrary(ctx).catch(() => getShelf().books || [])).then((all) => setBooks((all || []).filter((b) => bibleOnShelf(b))));
  }, [app.user?.id]);

  const readIt = async (get: () => Promise<Uint8Array>, title: string, shelf: ShelfBook | null, file: Picked | null) => {
    setError('');
    setFound(null);
    setStatus(t('Reading the commentary…'));
    let parsed: ParsedCommentary, bytes: Uint8Array;
    try {
      bytes = await get();
      parsed = await parseCommentaryBook(bytes);
    } catch (e: any) {
      setStatus('');
      setError(`${t("This book couldn't be read")} (${e?.message || e})`);
      return;
    }
    if (!live.current) return;
    setStatus('');
    if (!parsed.report.comments) {
      setError(t('No comments were found in this book. The app looks for Bible books as headings (马太福音 / Matthew), their chapters (第5章 / Chapter 5) and comments starting with their verses (5:3, 3-12节, 一1 for chapter 1 verse 1).'));
      return;
    }
    const all = Object.values(parsed.data).flatMap((chs) => Object.values(chs).flat());
    const zh = /^zh/.test(parsed.lang || '') || /[一-鿿]/.test(all.slice(0, 20).map(([, x]) => x).join(''));
    const full = (shelf && cleanBookTitle(shelf.title || '')) || cleanBookTitle(parsed.title || '') || title || '';
    setName(shortCommentaryName(full));
    setFound({ parsed, full, zh, bytes, shelf, file });
  };

  const save = async () => {
    if (!found || !name.trim()) return;
    let made: { id: string } | null = null;
    try {
      let shelf = found.shelf;
      // It's read from the book on the shelf: a file chosen here goes on the shelf first.
      if (!shelf && found.file) {
        setSaving(t('Adding to your shelf…'));
        const r = await addOneBook(ctx, found.file);
        if (!r.book) throw new Error(r.message || t("It couldn't be added to your shelf."));
        shelf = r.book;
      }
      if (!shelf) return;
      made = (await app.api<{ commentary: { id: string } }>('POST', '/api/my-commentaries', { name: name.trim(), lang: found.zh ? 'zh-Hans' : 'en', source: await fingerprint(found.bytes), lib: shelf.id })).commentary;
      // Only where each comment is in the book is saved: { chapter: [[verse, [[ebook chapter, first paragraph, last], …]], …] }.
      const ids = Object.keys(found.parsed.index);
      for (const [k, bid] of ids.entries()) {
        setSaving(getLang() === 'zh' ? `保存中 ${k + 1} / ${ids.length}…` : `Saving ${k + 1} / ${ids.length}…`);
        await app.api('PUT', `/api/my-commentaries/${made.id}/${bid}`, found.parsed.index[bid]);
      }
    } catch (e: any) {
      if (made) app.api('DELETE', `/api/my-commentaries/${made.id}`).catch(() => {});
      setSaving('');
      toast(e?.message || String(e));
      return;
    }
    // In the list, and shown now.
    await cms.refresh().catch(() => {});
    cms.saveIds([...cms.ids.filter((x) => x !== made!.id), made.id]);
    cms.setCurrent(made.id);
    setSaving('');
    toast(getLang() === 'zh' ? `已添加「${name.trim()}」` : `Added “${name.trim()}”`);
    router.back();
  };

  const samples: [string, string, number, string][] = [];
  if (found) {
    outer: for (const [bid, chs] of Object.entries(found.parsed.data)) {
      for (const [ch, list] of Object.entries(chs)) {
        const e = list.find(([v]) => v > 0);
        if (e) samples.push([bid, ch, e[0], e[1]]);
        if (samples.length >= 3) break outer;
      }
    }
  }
  const r = found?.parsed.report;
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <Stack.Screen options={{ title: t('Add a commentary') }} />
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        {!found ? (
          <>
            <Text style={{ color: c.text, fontSize: 15, lineHeight: 22 }}>{t('Choose a commentary from your shelf (EPUB or MOBI). The app reads its Bible books, chapters and verses and shows you what it found first.')}</Text>
            {books === null ? <ActivityIndicator color={c.primary} /> : null}
            {books && !books.length ? <Text style={{ color: c.muted }}>{t('No books on your shelf mention 圣经 or Bible in their details.')}</Text> : null}
            {(books || []).map((b) => (
              <OptionRow key={b.id} icon="library-outline" label={b.title} detail={b.format.toUpperCase()} onPress={() => readIt(() => shelfBookBytes(ctx, b), b.title, b, null)} />
            ))}
            <OptionRow icon="add" label={t('Choose a file…')} onPress={async () => {
              const [f] = await pickBooks().catch(() => []);
              if (f) readIt(() => readPicked(f), f.name.replace(/\.[^.]+$/, ''), null, f);
            }} />
          </>
        ) : null}
        {status ? <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><ActivityIndicator color={c.primary} /><Text style={{ color: c.text }}>{status}</Text></View> : null}
        {error ? <Text style={{ color: c.danger, lineHeight: 21 }}>{error}</Text> : null}
        {found && r ? (
          <Card>
            <Text style={{ color: c.text, fontWeight: '600' }}>
              {getLang() === 'zh' ? `找到 ${r.books} 卷书、${r.chapters} 章、${r.comments} 条注释。`
                : `Found ${[plural(r.books, 'book'), plural(r.chapters, 'chapter'), plural(r.comments, 'comment')].join(', ').replace(/, ([^,]*)$/, ' and $1')}.`}
            </Text>
            {samples.map(([bid, ch, v, text]) => (
              <View key={`${bid}${ch}${v}`} style={{ gap: 2 }}>
                <Text style={{ color: c.muted, fontSize: 13 }}>{`${bookName(bid, getLang() === 'zh')} ${ch}:${v}`}</Text>
                <Text style={{ color: c.text, lineHeight: 21 }}>{text.length > 160 ? `${text.slice(0, 160)}…` : text}</Text>
              </View>
            ))}
            <Text style={[styles.label, { color: c.muted }]}>{t('Name')}</Text>
            <TextInput value={name} onChangeText={setName} maxLength={80} style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.background }]} />
            {name !== found.full ? <Text style={{ color: c.muted, fontSize: 13 }}>{`${t('Full title')}${getLang() === 'zh' ? '：' : ': '}${found.full}`}</Text> : null}
            <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'flex-end', alignItems: 'center' }}>
              {saving ? <Text style={{ color: c.muted, flex: 1 }}>{saving}</Text> : null}
              <Button label={t('Cancel')} variant="plain" onPress={() => router.back()} />
              <Button label={t('Add')} busy={!!saving} disabled={!name.trim()} onPress={save} />
            </View>
          </Card>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, paddingBottom: 48, gap: 14, maxWidth: 720, width: '100%', alignSelf: 'center' },
  label: { fontSize: 13, fontWeight: '600' },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
});
