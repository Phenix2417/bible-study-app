// Notes as the web app shows them (public/app.js 583–760, 4374–4418, 6494): a card with its time, title, the
// highlighted words and the note's text (commentary quotes as links), and a ⋯ menu — Edit, Share to chat, Delete.
// An existing note opens to read; Edit opens the editor. A friend's note in a Bible this person doesn't have offers
// to read the place in their own translation, or to ask the friend about it.
import { router } from 'expo-router';
import { useRef } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewInstance } from 'react-native';

import { type Note } from '../lib/bible';
import { bodyPieces, dn, interleave, noteTitle, noteTime, noteVerse, ref } from '../lib/format';
import { hooks, type QuoteRef } from '../lib/hooks';
import { getLang, t } from '../lib/i18n';
import { useApp } from '../state/AppState';
import { useColors } from '../theme';
import { closeAll, confirmSheet, openMenu, openSheet, toast, type MenuItem } from './overlay';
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
    { id: `nm-edit-${note.id}`, label: 'Edit note', icon: 'pencil-outline', action: () => { close?.(); openNoteEditor(app, note); } },
    { id: `nm-share-${note.id}`, label: 'Share to chat', icon: 'chatbubble-outline', action: () => { close?.(); shareNote(app, note); } },
    {
      id: `nm-delete-${note.id}`, label: 'Delete', icon: 'close', danger: true,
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
  router.navigate('/');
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
    <View style={{ gap: 14 }}>
      <Text style={[styles.h2, { color: c.text }]}>{t(`${who}'s note is in ${label}`)}</Text>
      <Text style={{ color: c.muted, fontSize: 15, lineHeight: 21 }}>
        {t(`You don't have ${label}. Read ${where} in ${current.short}, or ask ${who} about ${label} — for example where to get the same ebook.`)}
      </Text>
      <Pressable
        accessibilityRole="button"
        style={[styles.filled, { backgroundColor: c.primary }]}
        onPress={() => {
          close();
          app.goTo({ book: n.book, chapter: n.chapter, verse: n.start.verse, until: n.end.verse });
          router.navigate('/');
        }}>
        <Text style={{ color: c.onPrimary, fontWeight: '600', fontSize: 15 }}>{t(`Read ${where} in ${current.short}`)}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        style={[styles.filled, { backgroundColor: c.pill }]}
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
        <Text style={{ color: c.text, fontWeight: '600', fontSize: 15 }}>{t(`Ask ${who} about ${label}`)}</Text>
      </Pressable>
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
    <View style={{ gap: 10 }}>
      <Text style={[styles.time, { color: c.muted }]}>{noteTime(note)}</Text>
      <View style={styles.head}>
        <Text style={[styles.h2, { color: c.text, flex: 1 }]}>{noteTitle(note, app.versionInfo)}</Text>
        <MoreButton items={noteActions(app, note, { close })} />
      </View>
      <NoteQuote note={note} />
      {note.body ? <NoteBody body={note.body} /> : null}
    </View>
  );
}

/** A note's highlighted words; a note on two versions read side by side shows the second's under the first's. */
export function NoteQuote({ note: n, lines }: { note: Note; lines?: number }) {
  const c = useColors();
  const box = [styles.quote, { borderLeftColor: c.highlight[n.color], backgroundColor: c.card }];
  if (n.parts?.main?.length) {
    return (
      <View style={box}>
        {interleave(n.parts).map(({ verse, main, alt }) => (
          <View key={verse} style={{ gap: 2 }}>
            {main ? (
              <Text style={[styles.quoteText, { color: c.text }]} numberOfLines={lines}>
                <Text style={[styles.qv, { color: c.muted }]}>{verse} </Text>
                {main}
              </Text>
            ) : null}
            {alt ? (
              <Text style={[styles.quoteText, { color: c.muted }]} numberOfLines={lines}>
                {main ? '' : <Text style={styles.qv}>{verse} </Text>}
                {alt}
              </Text>
            ) : null}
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
      {n.alt ? (
        <Text style={[styles.quoteText, { color: c.muted }]} numberOfLines={lines}>
          {n.alt.quote}
        </Text>
      ) : null}
    </View>
  );
}

const openQuote = (q: QuoteRef) => {
  // Set by the commentary part of the app.
  if (hooks.openQuotedCommentary) {
    closeAll();
    hooks.openQuotedCommentary(q);
  } else toast(t(`Open in ${q.name}`));
};

/** A note's text, with each commentary quote as a link to where it was quoted. */
export function NoteBody({ body, lines }: { body: string; lines?: number }) {
  const c = useColors();
  return (
    <Text style={{ color: c.text, fontSize: 16, lineHeight: 23 }} numberOfLines={lines}>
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

/** A note card: when, what, whose (a friend's), and a ⋯ menu of its actions. A long press opens the menu too. */
export function NoteCard({ note: n, friend, onPress, menu, compact }: { note: Note; friend?: boolean; onPress?: () => void; menu?: MenuItem[]; compact?: boolean }) {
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
      style={({ pressed }) => [styles.card, { backgroundColor: c.card, borderColor: c.border }, pressed && onPress ? { opacity: 0.85 } : null]}>
      <View style={styles.top}>
        <View style={{ flex: 1 }} />
        <Text style={[styles.time, { color: c.muted }]}>{noteTime(n)}</Text>
      </View>
      <View style={styles.head}>
        <Text style={[styles.title, { color: c.text }]}>{noteTitle(n, app.versionInfo)}</Text>
        {friend && n.author ? (
          <Text style={[styles.who, { color: c.primary }]} accessibilityHint={`@${n.author.username}`}>
            {dn(n.author)}
          </Text>
        ) : null}
        {menu ? <MoreButton items={menu} /> : null}
      </View>
      <NoteQuote note={n} lines={compact ? 4 : undefined} />
      {n.body ? <NoteBody body={n.body} lines={compact ? 8 : undefined} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  h2: { fontSize: 20, fontWeight: '600' },
  card: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 14, paddingTop: 10, gap: 8 },
  top: { flexDirection: 'row', alignItems: 'center' },
  time: { fontSize: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: 16, fontWeight: '600' },
  who: { fontSize: 14, fontWeight: '600' },
  quote: { borderLeftWidth: 4, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, gap: 4 },
  quoteText: { fontSize: 16, lineHeight: 23 },
  qv: { fontSize: 12, fontWeight: '700' },
  filled: { borderRadius: 22, paddingVertical: 13, paddingHorizontal: 18, alignItems: 'center' },
});
