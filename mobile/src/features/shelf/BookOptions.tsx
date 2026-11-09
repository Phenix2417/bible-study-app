// A book's options (a long press on the shelf): its title, Open as Bible, Move to folder, its notes and bookmarks,
// Change cover, Book info, Delete — as app.js bookOptions.
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '../../components/ui';
import { getLang } from '../../lib/i18n';
import { t } from './strings';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { makeCover, uploadCover } from './addBooks';
import { bibleOnShelf, bibleVersionsOf, openBibleVersions } from './bibleShelf';
import { dataUri, fromBase64 } from './bytes';
import { firstImage, pageText, type BookInfo, type Ebook } from './epub';
import { setBookFolder, newFolder } from './folders';
import { libraryApi } from './local';
import { shelfPdfInfo, shelfPdfPages, shelfPdfPictures, wordsCover, PDF_IN_APP } from './pdfTools';
import { byFolderName, dropBook, folderOf, forgetCover, isEbook, loadCover, openShelfBook, patchBook, shelfOpenError, useShelf, type Ctx, type ShelfBook } from './store';
import { confirmSheet, fileSize, OptionRow, Sheet, toast } from './ui';

type Panel = 'main' | 'move' | 'cover' | 'info';

export function BookOptions({ book: b, onClose }: { book: ShelfBook | null; onClose: () => void }) {
  const c = useColors();
  const app = useApp();
  const api = libraryApi(app.api); // (a book kept on this device is answered here)
  const ctx: Ctx = { api, server: app.server };
  const shelf = useShelf();
  const [panel, setPanel] = useState<Panel>('main');
  const [title, setTitle] = useState('');
  const [ebook, setEbook] = useState<Ebook | null>(null);
  useEffect(() => {
    setPanel('main');
    setTitle(b?.title || '');
    setEbook(null);
    if (b && b.format !== 'pdf') openShelfBook(app.server, b).then(setEbook).catch(() => {});
  }, [b?.id]);
  if (!b) return null;
  const close = () => { setPanel('main'); onClose(); };
  const folder = folderOf(b);

  const save = async () => {
    try {
      const r = await api<{ book: ShelfBook }>('PUT', `/api/library/${b.id}`, { title });
      patchBook(b.id, { title: r.book.title });
      close();
    } catch (e: any) { toast(e.message); }
  };
  const remove = async () => {
    if (!(await confirmSheet({ title: t('Delete this book?'), message: t(`“${b.title}” and its highlights and notes will be removed from your shelf.`) }))) return;
    try {
      await api('DELETE', `/api/library/${b.id}`);
      dropBook(b.id);
      forgetCover(b.id);
      close();
      toast('Book deleted');
    } catch (e: any) { toast(e.message); }
  };
  const openAsBible = async () => {
    close();
    const found = await bibleVersionsOf(ctx, b, app.refreshVersions);
    if (found.length) { openBibleVersions(app.setPosition, found); toast(found.map((v) => v.short).join(' + ')); return; }
    if (!(await confirmSheet({ title: t('Open as Bible'), action: t('Add as Bible'), danger: false,
      message: t(`“${b.title}” isn't in the Bible reader yet. Add it as a Bible? The app reads its books, chapters and verses and shows you what it found first.`) }))) return;
    router.push({ pathname: '/library/add-bible', params: { lib: b.id, open: '1' } });
  };

  return (
    <Sheet visible onClose={close} title={t(panel === 'move' ? 'Move to folder' : panel === 'cover' ? 'Change cover' : panel === 'info' ? 'Book info' : 'Book options')}>
      {panel === 'main' ? (
        <>
          <Text style={[styles.label, { color: c.muted }]}>{t('Title')}</Text>
          <TextInput value={title} onChangeText={setTitle} maxLength={200} style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.card }]} />
          <Text style={{ color: c.muted, fontSize: 13 }}>{`${b.format.toUpperCase()} · ${fileSize(b.size)}${b.local ? ` · ${t('On this device only (over 100 MB)')}` : ''}`}</Text>
          {bibleOnShelf(b, ebook) ? <OptionRow icon="book-outline" label={t('Open as Bible')} onPress={openAsBible} /> : null}
          <OptionRow icon="folder-outline" label={t('Move to folder…')} detail={folder ? shelf.folders.find((f) => f.id === folder)?.name : null} onPress={() => setPanel('move')} />
          <OptionRow icon="create-outline" label={t('Notes')} onPress={() => { close(); router.push({ pathname: '/library/notes', params: { lib: b.id } }); }} />
          <OptionRow icon="bookmarks-outline" label={t('Bookmarks')} onPress={() => { close(); router.push({ pathname: '/library/bookmarks', params: { lib: b.id } }); }} />
          <OptionRow icon="image-outline" label={t('Change cover')} onPress={() => setPanel('cover')} />
          <OptionRow icon="information-circle-outline" label={t('Book info')} onPress={() => setPanel('info')} />
          <View style={styles.actions}>
            <Button label={t('Delete')} variant="danger" onPress={remove} />
            <View style={{ flex: 1 }} />
            <Button label={t('Cancel')} variant="plain" onPress={close} />
            <Button label={t('Save')} onPress={save} disabled={!title.trim()} />
          </View>
        </>
      ) : null}
      {panel === 'move' ? (
        <>
          <OptionRow icon={!folder ? 'checkmark' : 'library-outline'} on={!folder} label={t('On the shelf (no folder)')} onPress={async () => { close(); await setBookFolder(ctx, b, null); }} />
          {[...shelf.folders].sort(byFolderName).map((f) => (
            <OptionRow key={f.id} icon={folder === f.id ? 'checkmark' : 'folder-outline'} on={folder === f.id} label={f.name} onPress={async () => { close(); await setBookFolder(ctx, b, f.id); }} />
          ))}
          <OptionRow icon="add" label={t('New folder…')} onPress={async () => { close(); const f = await newFolder(ctx); if (f) await setBookFolder(ctx, b, f.id); }} />
        </>
      ) : null}
      {panel === 'cover' ? <CoverPicker b={b} ebook={ebook} ctx={ctx} done={close} /> : null}
      {panel === 'info' ? <InfoRows b={b} ebook={ebook} /> : null}
    </Sheet>
  );
}

/* ----- Change cover (as app.js coverPicker): pictures in the book, its pages (a page's first picture, a PDF's page as
printed, or the page's words set as a cover), or a photo from the phone ----- */
type Tile = { label: string; uri: string; bytes: Uint8Array };
function CoverPicker({ b, ebook, ctx, done }: { b: ShelfBook; ebook: Ebook | null; ctx: Ctx; done: () => void }) {
  const c = useColors();
  const [pics, setPics] = useState<Tile[] | null>(null);
  const [pages, setPages] = useState<Tile[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      if (b.format === 'pdf') {
        const found = await shelfPdfPictures(ctx.server, b).catch((e) => { if (live) setError(e?.message || String(e)); return []; });
        if (live) setPics(found.map((p) => ({ label: `${t('Page')} ${p.label}`, uri: dataUri(p.jpeg), bytes: p.jpeg })));
        const pp = await shelfPdfPages(ctx.server, b).catch(() => []);
        if (live) setPages(pp.map((p) => ({ label: `${t('Page')} ${p.label}`, uri: dataUri(p.jpeg), bytes: p.jpeg })));
        return;
      }
      if (!ebook) return;
      const out: Tile[] = [];
      for (const path of ebook.images.slice(0, 60)) {
        const pic = await ebook.picture(path).catch(() => null);
        if (!pic || pic.bytes.length < 8000 || /svg/.test(pic.type)) continue;
        out.push({ label: path.split('/').pop() || '', uri: dataUri(pic.bytes, pic.type), bytes: pic.bytes });
      }
      if (live) setPics(out);
      // Pages: the first dozen, each as the cover it would make (its picture, or its words set as a cover).
      const tiles: Tile[] = [];
      for (let i = 0; i < Math.min(ebook.chapters.length, 12) && live; i++) {
        const node = await ebook.render(i).catch(() => null);
        if (!node) continue;
        const img = firstImage(node), text = pageText(node).replace(/\s+/g, ' ').trim();
        if (!img && text.length < 2) continue;
        const label = ebook.chapterTitle(i) || t(`Chapter ${i + 1}`);
        const pic = img ? await ebook.picture(img).catch(() => null) : null;
        const usable = pic && !/svg/.test(pic.type) ? pic : null;
        const bytes = usable ? usable.bytes : await wordsCover(ebook.chapterTitle(i) || b.title, text);
        if (bytes) tiles.push({ label, uri: dataUri(bytes, usable ? usable.type : 'image/jpeg'), bytes });
        if (live) setPages([...tiles]);
      }
      if (live) setPages(tiles);
    })();
    return () => { live = false; };
  }, [b.id, ebook]);
  const setCover = async (bytes: Uint8Array | null) => {
    setBusy(true);
    try {
      const cover = await makeCover(bytes);
      if (!cover) { toast("That picture couldn't be used."); return; }
      await uploadCover(ctx, b.id, cover);
      forgetCover(b.id);
      patchBook(b.id, { hasCover: true });
      loadCover(ctx.server, { ...b, hasCover: true });
      toast('Cover changed');
      done();
    } catch (e: any) { toast(e.message); } finally { setBusy(false); }
  };
  const fromPhone = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.9 }).catch(() => null);
    const a = r && !r.canceled ? r.assets[0] : null;
    if (a?.base64) setCover(fromBase64(a.base64));
  };
  const waiting = (list: Tile[] | null) => list === null && !error && (b.format === 'pdf' ? PDF_IN_APP : true);
  const grid = (list: Tile[] | null, none: string) => (
    <>
      {waiting(list) ? <ActivityIndicator color={c.primary} /> : null}
      {list && !list.length ? <Text style={{ color: c.muted }}>{t(none)}</Text> : null}
      <View style={styles.coverGrid}>
        {(list || []).map((p, i) => (
          <Pressable key={i} accessibilityLabel={p.label} onPress={() => !busy && setCover(p.bytes)} style={{ width: 96, gap: 4 }}>
            <Image source={{ uri: p.uri }} style={{ width: 96, height: 140, borderRadius: 4, backgroundColor: c.surface }} resizeMode="cover" />
            <Text style={{ color: c.muted, fontSize: 11 }} numberOfLines={1}>{p.label}</Text>
          </Pressable>
        ))}
      </View>
    </>
  );
  return (
    <>
      {error ? <Text style={{ color: c.danger }}>{error}</Text> : null}
      <Text style={[styles.label, { color: c.muted }]}>{t('Pictures in the book')}</Text>
      {grid(pics, 'No pictures in this book.')}
      <Text style={[styles.label, { color: c.muted }]}>{t('Pages of the book')}</Text>
      {grid(pages, 'No pages to use.')}
      <OptionRow icon="images-outline" label={t('A photo from your phone')} onPress={fromPhone} />
      {busy ? <ActivityIndicator color={c.primary} /> : null}
    </>
  );
}

/* ----- Book info: what the book says about itself, and the shelf's details ----- */
export function InfoRows({ b, ebook }: { b: ShelfBook; ebook: Ebook | null }) {
  const c = useColors();
  const app = useApp();
  const [pdf, setPdf] = useState<Awaited<ReturnType<typeof shelfPdfInfo>>>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (b.format === 'pdf') shelfPdfInfo(app.server, b).then(setPdf).catch((e) => setError(shelfOpenError(e)));
  }, [b.id]);
  const i: Partial<BookInfo> & { title?: string; language?: string; parts?: number; pages?: number; made?: string } =
    b.format === 'pdf' ? { ...(pdf || {}), title: pdf?.title } : { ...(ebook?.info || {}), title: ebook?.title, language: ebook?.lang, parts: ebook?.chapters.length };
  const list = (v?: string[] | string) => (Array.isArray(v) ? v.filter(Boolean).join(', ') : v);
  const lang = (code?: string) => { if (!code) return ''; try { return new (Intl as any).DisplayNames([getLang() === 'zh' ? 'zh-CN' : 'en'], { type: 'language' }).of(code) || code; } catch { return code; } };
  const rows: [string, string | number | undefined | null][] = [
    ['Title', i.title || b.title], ['Author', list(i.authors?.length ? i.authors : [b.author].filter(Boolean))], ['Contributors', list(i.contributors)],
    ['Publisher', i.publisher], ['Date', i.date], ['Language', lang(i.language)], ['ISBN', i.isbn], ['Subjects', list(i.subjects)],
    [i.pages ? 'Pages' : 'Chapters', i.pages || i.parts], ['Format', b.format.toUpperCase()], ['Size', fileSize(b.size)],
    ['Added on', b.createdAt ? new Date(b.createdAt).toLocaleDateString(getLang() === 'zh' ? 'zh-CN' : undefined) : null], ['Made with', i.made], ['Rights', i.rights],
  ];
  const loading = (isEbook(b) || b.format === 'txt') ? !ebook : b.format === 'pdf' && PDF_IN_APP && !pdf && !error;
  return (
    <>
      {loading ? <ActivityIndicator color={c.primary} /> : null}
      {error ? <Text style={{ color: c.danger }}>{error}</Text> : null}
      {rows.filter(([, v]) => v != null && String(v).trim()).map(([k, v]) => (
        <View key={k} style={[styles.infoRow, { borderBottomColor: c.border }]}>
          <Text style={[styles.infoLabel, { color: c.muted }]}>{t(k)}</Text>
          <Text style={[styles.infoValue, { color: c.text }]}>{String(v)}</Text>
        </View>
      ))}
      {i.description ? <Text style={{ color: c.text, fontSize: 14, lineHeight: 21 }}>{i.description}</Text> : null}
    </>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 13, fontWeight: '600' },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  coverGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  infoRow: { flexDirection: 'row', gap: 12, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  infoLabel: { width: 110, fontSize: 14 },
  infoValue: { flex: 1, fontSize: 14 },
});
