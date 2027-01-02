// Notes as the web app shows them (public/app.js 583–760, 4374–4418, 6494; public/styles.css .card, .note-top,
// .card-head, .quote, .note-body): a card with its time, title, the highlighted words on their colour and the note's
// text (commentary quotes as links), and a ⋯ menu — Edit, Share to chat, Delete. An existing note opens to read; Edit
// opens the editor. A friend's note in a Bible this person doesn't have offers to read the place in their own
// translation, or to ask the friend about it.
import { router } from 'expo-router';
import { useRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewInstance, type ViewStyle } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { openBible } from '../lib/back';
import { type Note } from '../lib/bible';
import { bodyPieces, dn, interleave, noteTitle, noteTime, noteVerse, ref } from '../lib/format';
import { hooks, type QuoteRef } from '../lib/hooks';
import { getLang, t } from '../lib/i18n';
import { useApp } from '../state/AppState';
import { useColors } from '../theme';
import { Icon } from './Icon';
import { closeAll, confirmSheet, FilledButton, openMenu, openSheet, SheetTitle, toast, TonalButton, type MenuItem } from './overlay';
import { MoreButton } from './ui';

type App = ReturnType<typeof useApp>;

export function openNoteEditor(app: App, note: Note) {
  app.setDraft(note);
  closeAll();
  router.push('/note');
}

/** Delete a note after asking. */
export async function confirmDeleteNote(app: App, n: Note) {
  if (!(await confirmSheet({ title: n.body ? 'Delete this note?' : 'Delete this highlight?', message: n.quote }))) return false;
  await app.deleteNote(n.id);
  toast(n.body ? 'Note deleted' : 'Highlight deleted');
  return true;
}

export function shareNote(app: App, n: Note) {
  // Set by the chat part of the app; until then, say so.
  if (hooks.shareToChat) hooks.shareToChat(noteVerse(n, app.versionInfo, app.parallel), n.body);
  else toast("Chat isn't in this app yet.");
}

/** A note's actions — the same in every note's ⋯: edit it, share it to a chat, delete it (last). */
export function noteActions(app: App, note: Note, { close, afterDelete }: { close?: () => void; afterDelete?: () => void } = {}): MenuItem[] {
  return [
    { id: `nm-edit-${note.id}`, label: 'Edit note', icon: 'pencil', action: () => { close?.(); openNoteEditor(app, note); } },
    { id: `nm-share-${note.id}`, label: 'Share to chat', icon: 'message', action: () => { close?.(); shareNote(app, note); } },
    {
      id: `nm-delete-${note.id}`, label: 'Delete', icon: 'close',
      action: async () => {
        if (await confirmDeleteNote(app, note)) (afterDelete || close)?.();
      },
    },
  ];
}

/** Open a note in the reader with the note's own translations (one, or two side by side), at its verses, lit up. */
export function openNoteInReader(app: App, n: Note) {
  const has = (id: string) => app.versions.some((v) => v.id === id);
  const main = n.version || 'web';
  const second = n.alt?.version && has(n.alt.version) ? n.alt.version : null;
  app.goTo({
    book: n.book, chapter: n.chapter, verse: n.start.verse, until: n.end.verse,
    ...(has(main) ? { version: main } : {}),
    parallel: second && second !== main ? second : null,
  });
  closeAll();
  openBible();
}

/** A friend's note: in the reader — or, made in a Bible this person doesn't have, the choice of what to do. */
export function openFriendNote(app: App, n: Note) {
  if (n.versionLabel || n.alt?.label) openSheet((close) => <FriendNoteChoice note={n} close={close} />, { label: 'Friend note' });
  else openNoteInReader(app, n);
}

function FriendNoteChoice({ note: n, close }: { note: Note; close: () => void }) {
  const c = useColors();
  const app = useApp();
  const where = ref(n);
  const label = n.versionLabel || n.alt?.label || t('Bible');
  const current = app.versionInfo(app.position.version);
  const who = dn(n.author);
  return (
    <View>
      <SheetTitle>{t(`${who}'s note is in ${label}`)}</SheetTitle>
      <Text numberOfLines={4} style={[styles.confirmText, { color: c.muted }]}>
        {t(`You don't have ${label}. Read ${where} in ${current.short}, or ask ${who} about ${label} — for example where to get the same ebook.`)}
      </Text>
      {/* .add-bible-choices: one under the other, 10px apart, each an icon and words, centred */}
      <View style={{ gap: 10, marginTop: 6, marginBottom: 4 }}>
        <FilledButton
          raw
          label={t(`Read ${where} in ${current.short}`)}
          onPress={() => {
            close();
            app.goTo({ book: n.book, chapter: n.chapter, verse: n.start.verse, until: n.end.verse });
            openBible();
          }}>
          <Icon name="read" size={22} color={c.onPrimary} />
        </FilledButton>
        <TonalButton
          raw
          label={t(`Ask ${who} about ${label}`)}
          onPress={() => {
            close();
            const prefill =
              getLang() === 'zh'
                ? `你好！我看到你在${where}的笔记用的是 ${label}。你是从哪里得到这本 ${label} 的电子书（EPUB）的？我也想要一份。`
                : `Hi! I saw your note on ${where} in ${label}. Where did you get the ${label} ebook (EPUB)? I'd like a copy too.`;
            // Set by the chat part of the app.
            if (hooks.askFriend && n.author) hooks.askFriend(n.author, prefill);
            else toast("Chat isn't in this app yet.");
          }}>
          <Icon name="message" size={22} color={c.text} />
        </TonalButton>
      </View>
    </View>
  );
}

/** An existing note, opened to read (quotes are links); its ⋯ edits, shares or deletes it. */
export function openNoteViewer(note: Note) {
  openSheet((close) => <NoteViewer id={note.id} fallback={note} close={close} />, { label: 'Note' });
}
function NoteViewer({ id, fallback, close }: { id: string; fallback: Note; close: () => void }) {
  const app = useApp();
  const c = useColors();
  const note = app.myNotes.find((n) => n.id === id) || fallback;
  return (
    <View>
      {/* .note-top: (nothing over it) and its time at the right */}
      <View style={styles.top}>
        <View style={{ flex: 1 }} />
        <Text style={[styles.time, { color: c.muted }]}>{noteTime(note)}</Text>
      </View>
      {/* .title-row.note-view-head: the reference (h2: margin 4px 0 12px) and its ⋯ */}
      <View style={styles.viewHead}>
        <Text style={[styles.viewTitle, { color: c.text }]}>{noteTitle(note, app.versionInfo)}</Text>
        <MoreButton items={noteActions(app, note, { close })} style={{ marginRight: -8 }} />
      </View>
      <NoteQuote note={note} />
      {note.body ? <NoteBody body={note.body} /> : null}
    </View>
  );
}

/** The second version's marker (a grey dotted arrow, down then right), before its words (.quote-alt::before). */
export function AltArrow({ size, color, opacity = 1 }: { size: number; color: string; opacity?: number }) {
  return (
    <View style={{ width: size, height: size, opacity }}>
      <SvgXml
        width={size}
        height={size}
        xml={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 1.5v8.5h9" stroke-dasharray="0.1 2.6"/><path d="M9.5 7l3 3-3 3"/></svg>`}
      />
    </View>
  );
}

/** A note's highlighted words (.quote: on its highlight colour); a note on two versions read side by side shows the second's under the first's. */
export function NoteQuote({ note: n, lines }: { note: Note; lines?: number }) {
  const c = useColors();
  const box = [styles.quote, { backgroundColor: c.highlight[n.color] }];
  const alt = (text: string, num: ReactNode) => (
    <View style={styles.alt}>
      <View style={styles.altArrow}>
        <AltArrow size={12.75} color={c.text} opacity={0.55} />
      </View>
      <Text style={[styles.quoteText, { color: c.text }]} numberOfLines={lines}>
        {num}
        {text}
      </Text>
    </View>
  );
  if (n.parts?.main?.length) {
    return (
      <View style={box}>
        {interleave(n.parts).map(({ verse, main, alt: second }, i) => (
          <View key={verse} style={i ? { marginTop: 6 } : null}>
            {main ? (
              <Text style={[styles.quoteText, { color: c.text }]} numberOfLines={lines}>
                <Qv n={verse} />
                {main}
              </Text>
            ) : null}
            {second ? alt(second, main ? null : <Qv n={verse} />) : null}
          </View>
        ))}
      </View>
    );
  }
  return (
    <View style={box}>
      <Text style={[styles.quoteText, { color: c.text }]} numberOfLines={lines}>
        {n.quote}
      </Text>
      {n.alt ? alt(n.alt.quote, null) : null}
    </View>
  );
}
/** A verse number in a quote (.qv: .65em, muted, 600, a little space after it). */
function Qv({ n }: { n: number }) {
  const c = useColors();
  return <Text style={[styles.qv, { color: c.muted }]}>{`${n} `}</Text>;
}

const openQuote = (q: QuoteRef) => {
  // Set by the commentary part of the app.
  if (hooks.openQuotedCommentary) {
    closeAll();
    hooks.openQuotedCommentary(q);
  } else toast(t(`Open in ${q.name}`));
};

/** A commentary quote as a link to where it was quoted (.vref.qref). */
export function QuoteLink({ q }: { q: QuoteRef }) {
  const c = useColors();
  return (
    <Text accessibilityRole="link" onPress={() => openQuote(q)} style={{ color: c.primary, textDecorationLine: 'underline' }}>
      “{q.text}”
    </Text>
  );
}

/** A note's text (.note-body: 17px, a little faded), with each commentary quote as a link to where it was quoted. */
export function NoteBody({ body, lines }: { body: string; lines?: number }) {
  const c = useColors();
  return (
    <Text style={[styles.body, { color: c.text }]} numberOfLines={lines}>
      {bodyPieces(body).map((p, i) =>
        typeof p === 'string' ? (
          p
        ) : (
          <Text key={i} accessibilityRole="link" onPress={() => openQuote(p)} style={{ color: c.primary, textDecorationLine: 'underline' }}>
            “{p.text}”
          </Text>
        ),
      )}
    </Text>
  );
}

/** A note card (.card): when (and `over` it, e.g. a book's name), what, whose (a friend's), a ⋯ menu of its actions. A long press opens the menu too. */
export function NoteCard({ note: n, friend, onPress, menu, compact, over, under, style }: { note: Note; friend?: boolean; onPress?: () => void; menu?: MenuItem[]; compact?: boolean; over?: string; under?: string; style?: ViewStyle }) {
  const c = useColors();
  const app = useApp();
  const cardRef = useRef<ViewInstance>(null);
  return (
    <Pressable
      ref={cardRef}
      disabled={!onPress && !menu}
      onPress={onPress}
      onLongPress={
        menu
          ? (e) => {
              const { pageX, pageY } = e.nativeEvent;
              openMenu(menu, { x: pageX, y: pageY, width: 0, height: 0 });
            }
          : undefined
      }
      style={[styles.card, { backgroundColor: c.surface }, style]}>
      <View style={styles.top}>
        <Text style={[styles.over, { color: c.muted }]}>{over || ''}</Text>
        <Text style={[styles.time, { color: c.muted }]}>{noteTime(n)}</Text>
      </View>
      <View style={styles.head}>
        <Text style={[styles.title, { color: c.text }]}>{noteTitle(n, app.versionInfo)}</Text>
        {friend && n.author ? (
          <Text style={[styles.who, { color: c.primary }]} accessibilityHint={`@${n.author.username}`}>
            {dn(n.author)}
          </Text>
        ) : null}
        {menu ? <MoreButton items={menu} style={{ margin: -10, marginLeft: 'auto', alignSelf: 'center' }} /> : null}
      </View>
      {under ? <Text style={[styles.under, { color: c.muted }]}>{under}</Text> : null}
      <NoteQuote note={n} lines={compact ? 4 : undefined} />
      {n.body ? <NoteBody body={n.body} lines={compact ? 8 : undefined} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  confirmText: { fontSize: 16, lineHeight: 24, marginTop: -6, marginBottom: 18 },
  // .card { surface; radius 24; padding 18px }
  card: { borderRadius: 24, padding: 18 },
  // .note-top { gap 16; margin: -4px 0 6px } .note-over, .note-time { muted; 13px }
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 16, marginTop: -4, marginBottom: 6 },
  over: { flex: 1, minWidth: 0, fontSize: 13, lineHeight: 18.85 },
  time: { fontSize: 13, lineHeight: 18.85, textAlign: 'right' },
  // .card-head { space-between; baseline; gap 8; 500 17px; margin-bottom 10px } .who { primary; 15px }
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 10 },
  title: { flexShrink: 1, fontSize: 17, fontWeight: '500', lineHeight: 24.65 },
  who: { fontSize: 15, fontWeight: '500', lineHeight: 21.75 },
  under: { fontSize: 14, lineHeight: 20.3, marginTop: -4, marginBottom: 10 },
  viewHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  viewTitle: { flex: 1, fontSize: 22, fontWeight: '500', lineHeight: 31.9, marginTop: 4, marginBottom: 12 },
  // .quote { radius 8; padding 8px 12px; 17px } on the highlight's colour
  quote: { borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  quoteText: { fontSize: 17, lineHeight: 24.65 },
  alt: { marginTop: 6, paddingLeft: 20.4 },
  altArrow: { position: 'absolute', left: 0, top: 6.8 },
  qv: { fontSize: 11, fontWeight: '600' },
  // .note-body { margin-top 12px; opacity .85; 17px }
  body: { marginTop: 12, opacity: 0.85, fontSize: 17, lineHeight: 24.65 },
});
