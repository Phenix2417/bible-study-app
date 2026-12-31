import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import dns from 'node:dns';
import net from 'node:net';
import { BOOKS, BOOK_IDS } from './books.js';
import { commentaryList, CommentaryError, COMMENTARY_IDS } from './commentary.js';
import { PronounceError } from './pronounce.js';
import { TranslateError } from './translate.js';
import { BibleDictError, MARK_SKIP } from './bibledict.js';
import { WikiError } from './wiki.js';
import { CARD_SITES, siteOf } from '../public/video.js';
import { VERSIONS, VERSION_IDS, VersionError } from './versions.js';
import { ReleaseError } from './appRelease.js';
import { ChatFileError, MAX_CHAT_FILE_BYTES, MAX_CHAT_BYTES_PER_USER, CHAT_FILE_DAYS, sniffChatFile } from './chatfiles.js';
import { LibraryError, BOOK_TYPES, MAX_BOOK_BYTES, MAX_LIBRARY_BYTES, MAX_COVER_BYTES, sniffFormat, sniffImage } from './library.js';

const COLORS = new Set(['yellow', 'green', 'blue', 'pink', 'purple']);
const USERNAME_RE = /^[a-z0-9_]{3,20}$/i;
const MAX_DISPLAY_NAME = 40;
const MAX_BODY = 64 * 1024;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.woff': 'font/woff', '.woff2': 'font/woff2', // (the Expo web build)
  '.mjs': 'text/javascript; charset=utf-8', // (PDF.js, for previewing PDFs sent in chat)
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hashPassword = (password, salt) => crypto.scryptSync(password, salt, 64).toString('hex');

// Display names may use any language. Strip control and invisible formatting characters, collapse spaces,
// and limit the length in characters (not bytes) so CJK and emoji names get the same room.
function cleanDisplayName(v) {
  if (v == null) return '';
  if (typeof v !== 'string') throw new HttpError(400, 'Invalid display name');
  const s = v.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/gu, ' ').trim();
  if ([...s].length > MAX_DISPLAY_NAME) throw new HttpError(400, `Display name can be at most ${MAX_DISPLAY_NAME} characters`);
  return s;
}
// (avatar: their profile photo, a chat file's id — looked up by the server that's running, see createServer.)
let avatarOf = (_id) => null;
const userOut = (id, username, displayName) => {
  const avatar = avatarOf(id);
  return { id, username, displayName: displayName || username, ...(avatar ? { avatar } : {}) };
};
// The commentaries a person keeps in their list, in their order. null = never customised (the app picks defaults).
// (Built-in commentaries by name; a person's own as "u-" and 12 hex digits.)
const OWN_COMMENTARY = /^u-[0-9a-f]{12}$/;
const isCommentaryId = (id) => typeof id === 'string' && (COMMENTARY_IDS.has(id) || OWN_COMMENTARY.test(id));
function parsePrefs(raw) {
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v.filter(isCommentaryId) : null; } catch { return null; }
}
function cleanCommentaryList(v) {
  if (!Array.isArray(v) || v.length > 50 || !v.every(isCommentaryId)) {
    throw new HttpError(400, 'Invalid commentary list');
  }
  return [...new Set(v)];
}
// The person's settings (the app's: Bible version, text size, dictionary buttons…), kept with their account so every
// device starts from them. null = none saved yet. The app knows the names; here they're only checked for shape and size.
const SETTING_NAME = /^[a-zA-Z]{1,40}$/;
function parseSettings(raw) {
  try { const v = JSON.parse(raw); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
}
function cleanSettings(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length > 40 || !Object.keys(v).every((k) => SETTING_NAME.test(k))) {
    throw new HttpError(400, 'Invalid settings');
  }
  const json = JSON.stringify(v);
  if (json.length > 16000) throw new HttpError(400, 'Settings too large');
  return json;
}
const meOut = (u) => ({ ...userOut(u.id, u.username, u.display_name), commentaries: parsePrefs(u.commentary_prefs), settings: parseSettings(u.settings) });

// Create test accounts if they don't exist yet, and make them friends who share notes with each other.
// Existing accounts are left alone (their passwords and settings are not reset).
export function seedTestUsers(db, users) {
  const created = [];
  const ids = users.map(({ username, password, displayName = '' }) => {
    const row = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (row) return row.id;
    const salt = crypto.randomBytes(16).toString('hex');
    const { lastInsertRowid } = db.prepare('INSERT INTO users (username, display_name, pass_hash, salt, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(username, displayName, hashPassword(password, salt), salt, Date.now());
    created.push(username);
    return Number(lastInsertRowid);
  });
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const [a, b] = ids[i] < ids[j] ? [ids[i], ids[j]] : [ids[j], ids[i]];
      db.prepare("INSERT OR IGNORE INTO friendships (user_a, user_b, requested_by, status, created_at) VALUES (?, ?, ?, 'accepted', ?)").run(a, b, a, Date.now());
      if (created.length) { // only set up sharing for newly created test accounts
        db.prepare('INSERT OR IGNORE INTO shares (owner_id, viewer_id) VALUES (?, ?)').run(ids[i], ids[j]);
        db.prepare('INSERT OR IGNORE INTO shares (owner_id, viewer_id) VALUES (?, ?)').run(ids[j], ids[i]);
      }
    }
  }
  return created;
}

export function createApp(db, { publicDir, appDir = null, trustProxy = false, commentary = null, pronounce = null, phonetics = null, translate = null, bibleDict = null, library = null, freeDict = null, versions = null, wiki = null, encyclopedias = null, chatFiles = null, strongsAudio = null, appRelease = null, defaultSettingsFrom = '', lookup = dns.promises.lookup, uploadsDir = path.join(os.tmpdir(), 'bible-study-uploads') } = {}) {
  const q = (sql) => db.prepare(sql);
  const stmt = {
    userByName: q('SELECT * FROM users WHERE username = ?'),
    userById: q('SELECT id, username, display_name FROM users WHERE id = ?'),
    insertUser: q('INSERT INTO users (username, display_name, pass_hash, salt, created_at) VALUES (?, ?, ?, ?, ?)'),
    setDisplayName: q('UPDATE users SET display_name = ? WHERE id = ?'),
    setCommentaryPrefs: q('UPDATE users SET commentary_prefs = ? WHERE id = ?'),
    meRow: q('SELECT id, username, display_name, commentary_prefs, settings FROM users WHERE id = ?'),
    setSettings: q('UPDATE users SET settings = ? WHERE id = ?'),
    settingsOf: q('SELECT settings FROM users WHERE username = ?'),
    insertSession: q('INSERT INTO sessions (token_hash, user_id, created_at) VALUES (?, ?, ?)'),
    sessionUser: q('SELECT u.id, u.username, u.display_name, u.commentary_prefs, u.settings FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?'),
    deleteSession: q('DELETE FROM sessions WHERE token_hash = ?'),

    friendship: q('SELECT * FROM friendships WHERE user_a = ? AND user_b = ?'),
    insertFriendship: q("INSERT INTO friendships (user_a, user_b, requested_by, status, created_at) VALUES (?, ?, ?, 'pending', ?)"),
    acceptFriendship: q("UPDATE friendships SET status = 'accepted' WHERE user_a = ? AND user_b = ?"),
    deleteFriendship: q('DELETE FROM friendships WHERE user_a = ? AND user_b = ?'),
    friendRows: q(`
      SELECT f.*, u.id AS other_id, u.username AS other_name, u.display_name AS other_display,
        EXISTS (SELECT 1 FROM shares WHERE owner_id = :me AND viewer_id = u.id) AS i_share,
        EXISTS (SELECT 1 FROM shares WHERE owner_id = u.id AND viewer_id = :me) AS they_share,
        (SELECT COUNT(*) FROM messages WHERE from_id = u.id AND to_id = :me AND read_at IS NULL) AS unread
      FROM friendships f
      JOIN users u ON u.id = CASE WHEN f.user_a = :me THEN f.user_b ELSE f.user_a END
      WHERE f.user_a = :me OR f.user_b = :me
      ORDER BY u.username COLLATE NOCASE`),

    // (after: the chat was cleared up to that message; before: older pages, scrolling up.)
    conversation: q(`SELECT * FROM (SELECT * FROM messages WHERE ((from_id = :me AND to_id = :other) OR (from_id = :other AND to_id = :me))
      AND id > :after AND id < :before ORDER BY id DESC LIMIT :limit) ORDER BY id`),
    markRead: q('UPDATE messages SET read_at = ? WHERE from_id = ? AND to_id = ? AND read_at IS NULL'),
    messageById: q('SELECT * FROM messages WHERE id = ?'),
    groupMessageById: q('SELECT * FROM chat_group_messages WHERE id = ?'),
    editMessage: q('UPDATE messages SET body = ?, edited_at = ? WHERE id = ?'),
    editGroupMessage: q('UPDATE chat_group_messages SET body = ?, edited_at = ? WHERE id = ?'),
    deleteMessage: q("UPDATE messages SET deleted_at = ?, body = '', ref = NULL, file = NULL WHERE id = ?"),
    deleteGroupMessage: q("UPDATE chat_group_messages SET deleted_at = ?, body = '', ref = NULL, file = NULL WHERE id = ?"),
    addMessage: q('INSERT INTO messages (from_id, to_id, body, created_at, ref, file) VALUES (?, ?, ?, ?, ?, ?)'),
    addChatFile: q('INSERT INTO chat_files (id, user_id, name, type, kind, size, duration, created_at, sha256) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    chatFile: q('SELECT * FROM chat_files WHERE id = ?'),
    // A month after it's sent, a chat file goes, a book's cover too (the one copy of a book's bytes stays while a shelf has it).
    oldChatFiles: q(`SELECT id FROM chat_files cf WHERE created_at < ?
      AND NOT EXISTS (SELECT 1 FROM users u WHERE u.avatar = cf.id) AND NOT EXISTS (SELECT 1 FROM chat_groups g2 WHERE g2.avatar = cf.id)
      AND NOT EXISTS (SELECT 1 FROM posts p, json_each(p.files) j WHERE p.files IS NOT NULL AND p.deleted_at IS NULL AND json_extract(j.value, '$.id') = cf.id) LIMIT 500`),
    deleteChatFile: q('DELETE FROM chat_files WHERE id = ?'),
    setChatFileMeta: q('UPDATE chat_files SET meta = ? WHERE id = ?'),
    myChatFileBySha: q('SELECT * FROM chat_files WHERE user_id = ? AND sha256 = ? AND size = ? ORDER BY created_at DESC LIMIT 1'),
    myBookBySha: q('SELECT * FROM library_books WHERE user_id = ? AND sha256 = ? AND size = ? LIMIT 1'),
    // Chat files no message carries (never sent, or every message with it deleted) and that aren't a sent book's cover.
    unusedChatFiles: q(`SELECT id FROM chat_files cf WHERE created_at < ?
      AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.file IS NOT NULL AND json_extract(m.file, '$.id') = cf.id)
      AND NOT EXISTS (SELECT 1 FROM chat_group_messages g WHERE g.file IS NOT NULL AND json_extract(g.file, '$.id') = cf.id)
      AND NOT EXISTS (SELECT 1 FROM chat_files b WHERE b.meta IS NOT NULL AND json_extract(b.meta, '$.cover') = cf.id)
      AND NOT EXISTS (SELECT 1 FROM users u WHERE u.avatar = cf.id) AND NOT EXISTS (SELECT 1 FROM chat_groups g2 WHERE g2.avatar = cf.id)
      AND NOT EXISTS (SELECT 1 FROM posts p, json_each(p.files) j WHERE p.files IS NOT NULL AND p.deleted_at IS NULL AND json_extract(j.value, '$.id') = cf.id) LIMIT 500`),
    chatBytes: q('SELECT COALESCE(SUM(size), 0) AS total FROM chat_files WHERE user_id = ?'),
    lastMessage: q(`SELECT * FROM messages WHERE (from_id = :me AND to_id = :other) OR (from_id = :other AND to_id = :me) ORDER BY id DESC LIMIT 1`),
    // Group chats
    addGroup: q('INSERT INTO chat_groups (name, created_by, created_at) VALUES (?, ?, ?)'),
    renameGroup: q('UPDATE chat_groups SET name = ? WHERE id = ?'),
    group: q('SELECT * FROM chat_groups WHERE id = ?'),
    addMember: q('INSERT OR IGNORE INTO chat_group_members (group_id, user_id, joined_at, last_read) VALUES (?, ?, ?, (SELECT COALESCE(MAX(id), 0) FROM chat_group_messages WHERE group_id = ?))'),
    removeMember: q('DELETE FROM chat_group_members WHERE group_id = ? AND user_id = ?'),
    member: q('SELECT * FROM chat_group_members WHERE group_id = ? AND user_id = ?'),
    members: q(`SELECT u.id, u.username, u.display_name FROM chat_group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY m.joined_at`),
    memberCount: q('SELECT COUNT(*) AS n FROM chat_group_members WHERE group_id = ?'),
    myGroups: q(`SELECT g.*, m.last_read,
        (SELECT COUNT(*) FROM chat_group_messages WHERE group_id = g.id AND id > m.last_read AND (from_id IS NULL OR from_id != :me)) AS unread,
        (SELECT COUNT(*) FROM chat_group_members WHERE group_id = g.id) AS member_count
      FROM chat_group_members m JOIN chat_groups g ON g.id = m.group_id WHERE m.user_id = :me`),
    lastGroupMessage: q(`SELECT gm.*, u.username, u.display_name FROM chat_group_messages gm LEFT JOIN users u ON u.id = gm.from_id
      WHERE gm.group_id = ? ORDER BY gm.id DESC LIMIT 1`),
    groupMessages: q(`SELECT * FROM (SELECT gm.*, u.username, u.display_name FROM chat_group_messages gm LEFT JOIN users u ON u.id = gm.from_id
      WHERE gm.group_id = :group AND gm.id > :after AND gm.id < :before ORDER BY gm.id DESC LIMIT :limit) ORDER BY id`),
    addGroupMessage: q('INSERT INTO chat_group_messages (group_id, from_id, body, ref, created_at, file, mentions) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    markGroupRead: q('UPDATE chat_group_members SET last_read = MAX(last_read, ?) WHERE group_id = ? AND user_id = ?'),
    deleteGroupIfEmpty: q('DELETE FROM chat_groups WHERE id = ? AND NOT EXISTS (SELECT 1 FROM chat_group_members WHERE group_id = ?)'),
    share: q('INSERT OR IGNORE INTO shares (owner_id, viewer_id) VALUES (?, ?)'),
    unshare: q('DELETE FROM shares WHERE owner_id = ? AND viewer_id = ?'),
    // WeChat-style chat settings (pin, mute, mark unread, clear), deleting for oneself, @mentions, group notice.
    myPrefs: q('SELECT * FROM chat_prefs WHERE user_id = ?'),
    pref: q('SELECT * FROM chat_prefs WHERE user_id = ? AND kind = ? AND chat_id = ?'),
    ensurePref: q('INSERT OR IGNORE INTO chat_prefs (user_id, kind, chat_id) VALUES (?, ?, ?)'),
    setPinned: q('UPDATE chat_prefs SET pinned_at = ? WHERE user_id = ? AND kind = ? AND chat_id = ?'),
    setMuted: q('UPDATE chat_prefs SET muted = ? WHERE user_id = ? AND kind = ? AND chat_id = ?'),
    setMarkedUnread: q('UPDATE chat_prefs SET marked_unread = ? WHERE user_id = ? AND kind = ? AND chat_id = ?'),
    setHiddenBefore: q('UPDATE chat_prefs SET hidden_before = ?, marked_unread = 0, pinned_at = NULL WHERE user_id = ? AND kind = ? AND chat_id = ?'),
    lastDmId: q('SELECT COALESCE(MAX(id), 0) AS id FROM messages WHERE (from_id = :me AND to_id = :other) OR (from_id = :other AND to_id = :me)'),
    lastGroupId: q('SELECT COALESCE(MAX(id), 0) AS id FROM chat_group_messages WHERE group_id = ?'),
    hideMessage: q('INSERT OR IGNORE INTO hidden_messages (user_id, kind, message_id) VALUES (?, ?, ?)'),
    hiddenIds: q('SELECT message_id FROM hidden_messages WHERE user_id = ? AND kind = ?'),
    mentionedSince: q(`SELECT 1 FROM chat_group_messages gm WHERE gm.group_id = :group AND gm.id > :after AND gm.from_id != :me
      AND gm.deleted_at IS NULL AND gm.mentions IS NOT NULL AND EXISTS (SELECT 1 FROM json_each(gm.mentions) WHERE value = :me OR value = 'all') LIMIT 1`),
    setNotice: q('UPDATE chat_groups SET notice = ?, notice_at = ? WHERE id = ?'),
    searchDms: q(`SELECT * FROM messages WHERE (from_id = :me OR to_id = :me) AND deleted_at IS NULL
      AND (body LIKE :q ESCAPE '\\' OR json_extract(file, '$.name') LIKE :q ESCAPE '\\' OR json_extract(ref, '$.text') LIKE :q ESCAPE '\\') ORDER BY id DESC LIMIT 300`),
    searchGroups: q(`SELECT gm.*, u.username, u.display_name FROM chat_group_messages gm JOIN chat_group_members mm ON mm.group_id = gm.group_id AND mm.user_id = :me
      LEFT JOIN users u ON u.id = gm.from_id WHERE gm.deleted_at IS NULL
      AND (gm.body LIKE :q ESCAPE '\\' OR json_extract(gm.file, '$.name') LIKE :q ESCAPE '\\' OR json_extract(gm.ref, '$.text') LIKE :q ESCAPE '\\') ORDER BY gm.id DESC LIMIT 300`),
    canView: q(`SELECT 1 FROM shares s JOIN friendships f
      ON f.user_a = MIN(s.owner_id, s.viewer_id) AND f.user_b = MAX(s.owner_id, s.viewer_id) AND f.status = 'accepted'
      WHERE s.owner_id = ? AND s.viewer_id = ?`),

    myNotes: q('SELECT * FROM notes WHERE user_id = ? ORDER BY updated_at DESC'),
    myChapterNotes: q('SELECT * FROM notes WHERE user_id = ? AND book = ? AND chapter = ? ORDER BY created_at'),
    note: q('SELECT * FROM notes WHERE id = ?'),
    upsertNote: q(`INSERT INTO notes (id, user_id, book, chapter, version, verse_start, word_start, verse_end, word_end, color, quote, body, alt_version, alt_quote, alt_range, parts, created_at, updated_at)
      VALUES (:id, :user_id, :book, :chapter, :version, :verse_start, :word_start, :verse_end, :word_end, :color, :quote, :body, :alt_version, :alt_quote, :alt_range, :parts, :now, :now)
      ON CONFLICT (id) DO UPDATE SET book = :book, chapter = :chapter, version = :version, verse_start = :verse_start, word_start = :word_start,
        verse_end = :verse_end, word_end = :word_end, color = :color, quote = :quote, body = :body, alt_version = :alt_version, alt_quote = :alt_quote, alt_range = :alt_range, parts = :parts, updated_at = :now`),
    deleteNote: q('DELETE FROM notes WHERE id = ? AND user_id = ?'),
    // Notes from friends who have allowed `viewer` to see them.
    friendNotes: q(`SELECT n.*, u.username, u.display_name FROM notes n
      JOIN users u ON u.id = n.user_id
      JOIN shares s ON s.owner_id = n.user_id AND s.viewer_id = :viewer
      JOIN friendships f ON f.user_a = MIN(n.user_id, :viewer) AND f.user_b = MAX(n.user_id, :viewer) AND f.status = 'accepted'
      WHERE (:book IS NULL OR (n.book = :book AND n.chapter = :chapter))
      ORDER BY n.updated_at DESC LIMIT 500`),
    // Friends' notes in their shelf books, as for the Bible: those who share their notes with this person, on their
    // copies of the same book (the same file, so the same places) — one book's, or all of them.
    friendLibraryNotes: q(`SELECT n.*, u.username, u.display_name, b.sha256 AS sha, b.title AS book_title, b.author AS book_author, b.format AS book_format
      FROM library_notes n
      JOIN library_books b ON b.id = n.book_id AND b.user_id = n.user_id
      JOIN users u ON u.id = n.user_id
      JOIN shares s ON s.owner_id = n.user_id AND s.viewer_id = :viewer
      JOIN friendships f ON f.user_a = MIN(n.user_id, :viewer) AND f.user_b = MAX(n.user_id, :viewer) AND f.status = 'accepted'
      WHERE b.sha256 IS NOT NULL AND (:sha IS NULL OR b.sha256 = :sha)
      ORDER BY n.updated_at DESC LIMIT 500`),
    myBooksSha: q('SELECT id, sha256 FROM library_books WHERE user_id = ? AND sha256 IS NOT NULL'),
  };

  Object.assign(stmt, {
    myLibrary: q('SELECT * FROM library_books WHERE user_id = ? ORDER BY MAX(opened_at, created_at) DESC'),
    libraryBook: q('SELECT * FROM library_books WHERE id = ? AND user_id = ?'),
    libraryBytes: q('SELECT COALESCE(SUM(size), 0) AS total FROM library_books WHERE user_id = ?'),
    addLibraryBook: q(`INSERT INTO library_books (id, user_id, title, author, format, size, sha256, created_at, updated_at)
      VALUES (:id, :user_id, :title, :author, :format, :size, :sha256, :now, :now)`),
    // Books that may be the same file: same fingerprint, or no fingerprint yet and the same size.
    sameBookCandidates: q('SELECT * FROM library_books WHERE user_id = ? AND (sha256 = ? OR (sha256 IS NULL AND size = ?))'),
    setLibrarySha: q('UPDATE library_books SET sha256 = ? WHERE id = ?'),
    setLibraryTitle: q('UPDATE library_books SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?'),
    setLibraryPosition: q('UPDATE library_books SET position = ?, opened_at = ? WHERE id = ? AND user_id = ?'),
    setLibraryCover: q('UPDATE library_books SET has_cover = 1 WHERE id = ? AND user_id = ?'),
    setLibraryYear: q('UPDATE library_books SET year = ? WHERE id = ? AND user_id = ?'),
    setLibraryFolder: q('UPDATE library_books SET folder_id = ? WHERE id = ? AND user_id = ?'),
    myFolders: q('SELECT * FROM library_folders WHERE user_id = ? ORDER BY created_at'),
    myFolder: q('SELECT * FROM library_folders WHERE id = ? AND user_id = ?'),
    addFolder: q('INSERT INTO library_folders (id, user_id, name, created_at) VALUES (?, ?, ?, ?)'),
    renameFolder: q('UPDATE library_folders SET name = ? WHERE id = ? AND user_id = ?'),
    deleteFolder: q('DELETE FROM library_folders WHERE id = ? AND user_id = ?'),
    emptyFolder: q('UPDATE library_books SET folder_id = NULL WHERE folder_id = ? AND user_id = ?'),
    countLibraryOpen: q('UPDATE library_books SET open_count = open_count + 1, opened_at = ? WHERE id = ? AND user_id = ?'),
    deleteLibraryBook: q('DELETE FROM library_books WHERE id = ? AND user_id = ?'),
    libraryNotes: q('SELECT * FROM library_notes WHERE user_id = ? AND book_id = ? ORDER BY created_at'),
    libraryNote: q('SELECT * FROM library_notes WHERE id = ?'),
    upsertLibraryNote: q(`INSERT INTO library_notes (id, user_id, book_id, chapter, block_start, word_start, block_end, word_end, color, quote, body, page_label, created_at, updated_at)
      VALUES (:id, :user_id, :book_id, :chapter, :block_start, :word_start, :block_end, :word_end, :color, :quote, :body, :page_label, :created, :now)
      ON CONFLICT (id) DO UPDATE SET chapter = :chapter, block_start = :block_start, word_start = :word_start, block_end = :block_end,
        word_end = :word_end, color = :color, quote = :quote, body = :body, page_label = COALESCE(:page_label, page_label), updated_at = :now`),
    deleteLibraryNote: q('DELETE FROM library_notes WHERE id = ? AND user_id = ?'),
    myVersions: q('SELECT * FROM user_versions WHERE user_id = ? ORDER BY created_at'),
    bookmarks: q('SELECT data FROM bookmarks WHERE user_id = ?'),
    setBookmarks: q('INSERT INTO bookmarks (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at'),
    userVersion: q('SELECT * FROM user_versions WHERE id = ? AND user_id = ?'),
    versionById: q('SELECT * FROM user_versions WHERE id = ?'),
    addUserVersion: q('INSERT INTO user_versions (id, user_id, short, name, lang, created_at, source_sha, year) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    setVersionSource: q('UPDATE user_versions SET source_sha = ? WHERE id = ? AND user_id = ?'),
    deleteUserVersion: q('DELETE FROM user_versions WHERE id = ? AND user_id = ?'),
    myCommentaries: q('SELECT * FROM user_commentaries WHERE user_id = ? ORDER BY created_at'),
    myCommentary: q('SELECT * FROM user_commentaries WHERE id = ? AND user_id = ?'),
    addCommentary: q('INSERT INTO user_commentaries (id, user_id, name, lang, source, lib_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    commentariesFromBook: q('SELECT id FROM user_commentaries WHERE user_id = ? AND lib_id = ?'),
    commentaryBooks: q('SELECT book FROM user_commentary_books WHERE commentary_id = ?'),
    commentaryBook: q('SELECT data FROM user_commentary_books WHERE commentary_id = ? AND book = ?'),
    setCommentaryBook: q('INSERT INTO user_commentary_books (commentary_id, book, data) VALUES (?, ?, ?) ON CONFLICT (commentary_id, book) DO UPDATE SET data = excluded.data'),
    deleteCommentaryBooks: q('DELETE FROM user_commentary_books WHERE commentary_id = ?'),
    deleteCommentary: q('DELETE FROM user_commentaries WHERE id = ?'),
    renameCommentary: q('UPDATE user_commentaries SET name = ? WHERE id = ?'),
    deleteVersionNotes: q('DELETE FROM notes WHERE version = ? AND user_id = ?'),
    deleteLibraryBookNotes: q('DELETE FROM library_notes WHERE book_id = ? AND user_id = ?'),
  });
  const libraryNoteOut = (n) => ({ id: n.id, lib: n.book_id, chapter: n.chapter, start: { verse: n.block_start, word: n.word_start },
    end: { verse: n.block_end, word: n.word_end }, color: n.color, quote: n.quote, body: n.body, ...(n.page_label ? { page: n.page_label } : {}), createdAt: n.created_at, updatedAt: n.updated_at });
  const libraryOut = (b) => ({ id: b.id, title: b.title, author: b.author, format: b.format, size: b.size, hasCover: !!b.has_cover, sha256: b.sha256 || null,
    position: b.position ? JSON.parse(b.position) : null, createdAt: b.created_at, openedAt: b.opened_at, year: b.year ?? null, opens: b.open_count || 0, folderId: b.folder_id || null });
  // The shelf book an own commentary is read from (one kept on the person's phone only: just its id).
  const libOf = (c) => { const b = /^local-/.test(c.lib_id) ? null : stmt.libraryBook.get(c.lib_id, c.user_id); return { id: c.lib_id, title: b?.title || '', format: b?.format || 'epub' }; };
  const deleteOwnCommentary = (id) => { stmt.deleteCommentaryBooks.run(id); stmt.deleteCommentary.run(id); };
  const ownCommentaryOut = (c) => {
    const have = new Set(stmt.commentaryBooks.all(c.id).map((r) => r.book));
    return { id: c.id, name: c.name, about: 'Added from your own copy', lang: c.lang, own: true, source: c.source,
      license: 'Your own copy, private to you', licenseUrl: null, missingBooks: BOOKS.filter((b) => !have.has(b.id)).map((b) => b.id),
      lib: c.lib_id ? libOf(c) : null };
  };
  const folderOut = (f) => ({ id: f.id, name: f.name, createdAt: f.created_at });
  const cleanText = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  function myBook(me, id) {
    const b = stmt.libraryBook.get(id, me.id);
    if (!b) throw new HttpError(404, 'Book not found');
    return b;
  }
  // The person's book with exactly this content, if any (books from before fingerprints get theirs worked out here).
  async function findSameBook(userId, sha, size) {
    for (const b of stmt.sameBookCandidates.all(userId, sha, size)) {
      const bsha = b.sha256 || (library && await library.fingerprint(userId, b.id));
      if (bsha && !b.sha256) stmt.setLibrarySha.run(bsha, b.id);
      if (bsha === sha) return stmt.libraryBook.get(b.id, userId);
    }
    return null;
  }
  function needLibrary() { if (!library) throw new HttpError(503, 'Books are not set up on this server'); }
  // Short-lived links so a PDF can open in the phone's own viewer, which can't send the sign-in header.
  const fileLinks = new Map(); // token -> { userId, id, exp }
  const libraryErr = (e) => { if (e instanceof LibraryError) throw new HttpError(e.status, e.message); throw e; };

  const pair = (x, y) => (x < y ? [x, y] : [y, x]);
  const now = () => Date.now();

  function createSession(userId) {
    const token = crypto.randomBytes(32).toString('base64url');
    stmt.insertSession.run(sha256(token), userId, now());
    return token;
  }

  // Simple in-memory throttle for auth endpoints: 20 attempts / 10 min per IP.
  const attempts = new Map();
  function throttle(ip) {
    const t = now();
    const list = (attempts.get(ip) || []).filter((x) => t - x < 10 * 60 * 1000);
    if (list.length >= 20) throw new HttpError(429, 'Too many attempts. Try again in a few minutes.');
    list.push(t);
    attempts.set(ip, list);
  }

  const noteOut = (n) => ({
    id: n.id, book: n.book, chapter: n.chapter, version: n.version || 'web', // words are counted in this version's text
    start: { verse: n.verse_start, word: n.word_start }, end: { verse: n.verse_end, word: n.word_end },
    color: n.color, quote: n.quote, body: n.body, createdAt: n.created_at, updatedAt: n.updated_at,
    ...(n.parts ? { parts: JSON.parse(n.parts) } : {}),
    ...(n.alt_quote ? { alt: { version: n.alt_version, quote: n.alt_quote, ...(n.alt_label ? { label: n.alt_label } : {}), ...(n.alt_range ? JSON.parse(n.alt_range) : {}) } } : {}),
    ...(n.version_label ? { versionLabel: n.version_label } : {}),
    ...(n.username ? { author: userOut(n.user_id, n.username, n.display_name) } : {}),
  });

  const ownVersion = (me, id) => !!(me && /^u[\w-]{6,20}$/.test(String(id)) && stmt.userVersion.get(id, me.id));
  // Each version's words verse by verse: { main: [[verse, text]…], alt: [[verse, text]…] } (checked, size-limited), as JSON.
  function cleanParts(parts) {
    const list = (x) => (Array.isArray(x) ? x.slice(0, 200).filter((e) => Array.isArray(e) && Number.isInteger(e[0]) && e[0] >= 1 && e[0] <= 200 && typeof e[1] === 'string')
      .map(([v, t]) => [v, t.trim().slice(0, 2000)]).filter(([, t]) => t) : []);
    const main = list(parts?.main), alt = list(parts?.alt);
    const json = main.length ? JSON.stringify({ main, alt }) : null;
    return json && json.length <= 12000 ? json : null;
  }
  function validateNote(b, me) {
    const book = BOOKS.find((x) => x.id === b.book);
    if (!book) throw new HttpError(400, 'Unknown book');
    const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
    if (!int(b.chapter, 1, book.chapters)) throw new HttpError(400, 'Invalid chapter');
    for (const p of [b.start, b.end]) {
      if (!p || !int(p.verse, 1, 200) || !int(p.word, 0, 500)) throw new HttpError(400, 'Invalid selection');
    }
    if (b.end.verse < b.start.verse || (b.end.verse === b.start.verse && b.end.word < b.start.word)) {
      throw new HttpError(400, 'Selection end is before start');
    }
    if (!COLORS.has(b.color)) throw new HttpError(400, 'Invalid color');
    if (typeof b.quote !== 'string' || !b.quote.trim() || b.quote.length > 4000) throw new HttpError(400, 'Invalid quote');
    const body = b.body ?? '';
    if (typeof body !== 'string' || body.length > 10000) throw new HttpError(400, 'Note is too long');
    return { book: book.id, chapter: b.chapter, verse_start: b.start.verse, word_start: b.start.word,
      verse_end: b.end.verse, word_end: b.end.word, color: b.color, quote: b.quote.trim(), body,
      version: b.version == null ? 'web' : VERSION_IDS.has(b.version) || ownVersion(me, b.version) ? b.version : (() => { throw new HttpError(400, 'Unknown Bible version'); })(),
      // The second version's words, when the selection covered both versions read side by side.
      ...(() => {
        const a = b.alt, q = typeof a?.quote === 'string' ? a.quote.trim().slice(0, 4000) : '';
        if (!q || !(VERSION_IDS.has(a.version) || ownVersion(me, a.version))) {
          const parts = cleanParts(b.parts);
          return { alt_version: null, alt_quote: null, alt_range: null, parts: parts && JSON.stringify({ main: JSON.parse(parts).main, alt: [] }) };
        }
        // Where its words are in that version (for highlighting them), if given and sensible.
        const ok = (x) => x && int(x.verse, 1, 200) && int(x.word, 0, 500);
        const range = ok(a.start) && ok(a.end) ? JSON.stringify({ start: { verse: a.start.verse, word: a.start.word }, end: { verse: a.end.verse, word: a.end.word } }) : null;
        return { alt_version: a.version, alt_quote: q, alt_range: range, parts: cleanParts(b.parts) };
      })() };
  }

  function friendsPayload(me) {
    const out = { friends: [], incoming: [], outgoing: [] };
    for (const r of stmt.friendRows.all({ me })) {
      const user = userOut(r.other_id, r.other_name, r.other_display);
      if (r.status === 'accepted') out.friends.push({ ...user, sharing: !!r.i_share, sharesWithMe: !!r.they_share, unread: r.unread || 0 });
      else if (r.requested_by === me) out.outgoing.push(user);
      else out.incoming.push(user);
    }
    return out;
  }

  // A passage or note from a shelf book, checked: { kind: 'book' | 'booknote', title, author, where (its chapter or page,
  // as shown), chapter, start, end (places in the book), text, sha256 (which file: the one a friend can open it in) }.
  function cleanBookRef(ref) {
    const pos = (p) => (p && Number.isInteger(p.verse) && p.verse >= 0 && p.verse <= 1000000 && Number.isInteger(p.word) && p.word >= 0 && p.word <= 1000000 ? { verse: p.verse, word: p.word } : null);
    const start = pos(ref.start), end = pos(ref.end), text = String(ref.text ?? '').trim().slice(0, 2000), title = String(ref.title ?? '').trim().slice(0, 200);
    if (!start || !end || !text || !title || !Number.isInteger(ref.chapter) || ref.chapter < 0 || ref.chapter > 100000 || !/^[0-9a-f]{64}$/.test(ref.sha256 || '')) throw new HttpError(400, 'Invalid passage');
    const author = String(ref.author ?? '').trim().slice(0, 120), where = String(ref.where ?? '').trim().slice(0, 80);
    return { kind: ref.kind, title, ...(author ? { author } : {}), ...(where ? { where } : {}), chapter: ref.chapter, start, end, text, sha256: ref.sha256 };
  }
  // A shared verse, checked: { book, chapter, start, end, version, text }.
  function cleanRef(ref) {
    if (!ref) return null;
    if (ref.kind === 'book' || ref.kind === 'booknote') return cleanBookRef(ref);
    const n = (x, max) => (Number.isInteger(x) && x >= 1 && x <= max ? x : null);
    const book = BOOK_IDS.has(ref.book) ? ref.book : null, chapter = n(ref.chapter, 150), start = n(ref.start, 176);
    const end = n(ref.end, 176) || start, text = String(ref.text ?? '').trim().slice(0, 2000);
    if (!book || !chapter || !start || end < start || !text) throw new HttpError(400, 'Invalid verse');
    const version = (x) => (/^[\w-]{2,20}$/.test(x?.version || '') ? x.version : 'web');
    const label = (x) => String(x?.label ?? '').trim().slice(0, 20);
    // The second version's words, when two were read side by side.
    const altText = String(ref.alt?.text ?? '').trim().slice(0, 2000);
    // kind: 'note' for a shared note (else a shared verse).
    const parts = cleanParts(ref.parts);
    return { book, chapter, start, end, ...(parts ? { parts: JSON.parse(parts) } : {}), ...(ref.kind === 'note' ? { kind: 'note' } : {}), version: version(ref), ...(label(ref) ? { label: label(ref) } : {}), text,
      ...(altText ? { alt: { version: version(ref.alt), ...(label(ref.alt) ? { label: label(ref.alt) } : {}), text: altText } } : {}) };
  }
  const messageOut = (m, me) => ({ id: m.id, mine: m.from_id === me, body: m.deleted_at ? '' : m.body, createdAt: m.created_at,
    ...(m.deleted_at ? { deleted: true } : m.edited_at ? { editedAt: m.edited_at } : {}),
    ...(m.ref && !m.deleted_at ? { ref: JSON.parse(m.ref) } : {}),
    ...(m.file && !m.deleted_at ? { file: fileState(JSON.parse(m.file)) } : {}),
    ...(m.username !== undefined && m.from_id !== me ? { from: m.username ? userOut(m.from_id, m.username, m.display_name) : null } : {}),
    // (A private message of mine: whether my friend has read it. A group message: who it @mentions.)
    ...(m.read_at !== undefined && m.from_id === me ? { read: !!m.read_at } : {}),
    ...(m.mentions && !m.deleted_at ? { mentions: JSON.parse(m.mentions) } : {}) });
  // A file sent with a message: one uploaded to chat (by anyone: forwarding sends the same file on). Its id is its key.
  // (expiresAt: when it's deleted, CHAT_FILE_DAYS after it was sent.)
  const fileOut = (f) => ({ id: f.id, name: f.name, type: f.type, kind: f.kind, size: f.size, ...(f.duration ? { duration: f.duration } : {}),
    expiresAt: f.created_at + CHAT_FILE_DAYS * 86400000,
    ...(f.meta ? { book: JSON.parse(f.meta) } : {}) });
  // A book's details for its card: title, author, and its cover (a picture this person sent to chat).
  // bible: whether it holds a Bible (so the app offers to add it as a Bible version).
  function bookMeta(me, { title, author, cover, bible } = {}) {
    const c = /^[0-9a-f]{32}$/.test(cover || '') && stmt.chatFile.get(cover);
    const meta = { title: cleanText(title, 200), author: cleanText(author, 120), ...(c && c.kind === 'image' && c.user_id === me ? { cover: c.id } : {}), ...(bible !== undefined ? { bible: bible === true || bible === 'true' } : {}) };
    return meta.title || meta.cover ? JSON.stringify(meta) : null;
  }

  // Whose profile photo is which file (for userOut, everywhere a person is shown).
  const avatarRow = db.prepare('SELECT avatar FROM users WHERE id = ?');
  avatarOf = (id) => avatarRow.get(id)?.avatar || null;
  // A picture to use as a profile or group photo: one this person uploaded (null/absent: none).
  function avatarFile(file, me) {
    if (!file) return null;
    const f = /^[0-9a-f]{32}$/.test(file.id || '') && stmt.chatFile.get(file.id);
    if (!f || f.kind !== 'image' || f.user_id !== me || !chatFileAlive(f)) throw new HttpError(400, 'Choose a photo');
    return f.id;
  }
  /* Plans and Moments helpers. */
  const friendIds = (me) => new Set(friendsPayload(me).friends.map((u) => u.id));
  const planOf = (me, id) => {
    const p = db.prepare('SELECT * FROM reading_plans WHERE id = ? AND user_id = ?').get(Number(id), me);
    if (!p) throw new HttpError(404, 'Plan not found');
    return p;
  };
  const planOut = (p) => ({ id: p.id, template: p.template || null, title: p.title, startDay: p.start_day, total: p.total,
    ...(p.items ? { items: JSON.parse(p.items) } : {}), done: JSON.parse(p.done || '[]'), createdAt: p.created_at, finishedAt: p.finished_at || null });
  const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  function cleanPlan(b, old) {
    const title = cleanText(b.title, 80);
    if (!title) throw new HttpError(400, 'Give the plan a name');
    const startDay = DAY_RE.test(b.startDay || '') ? b.startDay : new Date().toISOString().slice(0, 10);
    const template = old ? old.template : (/^[\w-]{2,40}$/.test(b.template || '') ? b.template : null);
    if (template) {
      const total = Number.isInteger(b.total) && b.total >= 1 && b.total <= 2000 ? b.total : old?.total;
      if (!total) throw new HttpError(400, 'Invalid plan');
      return { template, title, startDay, total, items: null };
    }
    const raw = Array.isArray(b.items) ? b.items.slice(0, 1000) : [];
    const items = raw.map((x, i) => {
      const r = x?.ref && BOOK_IDS.has(x.ref.book) && Number.isInteger(x.ref.chapter) && x.ref.chapter >= 1 && x.ref.chapter <= 150
        ? { book: x.ref.book, chapter: x.ref.chapter, ...(Number.isInteger(x.ref.toChapter) && x.ref.toChapter > x.ref.chapter && x.ref.toChapter <= 150 ? { toChapter: x.ref.toChapter } : {}) } : null;
      return { id: /^[\w-]{1,40}$/.test(x?.id || '') ? x.id : `i${i}`, text: cleanText(x?.text, 200), ...(r ? { ref: r } : {}), ...(DAY_RE.test(x?.date || '') ? { date: x.date } : {}) };
    }).filter((x) => x.text || x.ref);
    if (!items.length) throw new HttpError(400, 'Add at least one thing to read');
    return { template: null, title, startDay, total: items.length, items };
  }
  const postRow = (id) => db.prepare('SELECT p.*, u.username, u.display_name FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = ?').get(Number(id));
  // A post I can see: mine or a friend's, not deleted.
  function seePost(me, id) {
    const p = postRow(id);
    if (!p || p.deleted_at || (p.user_id !== me && (p.pending || !friendIds(me).has(p.user_id)))) throw new HttpError(404, 'Post not found');
    return p;
  }
  // A post as I see it: likes and comments only from me, the author and my friends (as in WeChat Moments).
  // A note or activity line in Moments that I can see (to like or comment on): whose it is.
  function seeItem(me, item) {
    const m = /^([na])(.+)$/.exec(item || '');
    if (!m) throw new HttpError(404, 'Not found');
    const friends = friendIds(me);
    if (m[1] === 'n') {
      const n = stmt.note.get(m[2]);
      const ok = n && (n.user_id === me || (friends.has(n.user_id) && db.prepare('SELECT 1 FROM shares WHERE owner_id = ? AND viewer_id = ?').get(n.user_id, me)));
      if (!ok) throw new HttpError(404, 'Not found');
      return { item, owner: n.user_id };
    }
    const a = db.prepare('SELECT * FROM activity WHERE id = ?').get(Number(m[2]));
    if (!a || (a.user_id !== me && !friends.has(a.user_id))) throw new HttpError(404, 'Not found');
    return { item, owner: a.user_id };
  }
  // Its likes and comments as I see them (only from me, its owner and my friends, as for posts).
  function reactionsOut(item, owner, me, friends) {
    const seen = (u) => u === me || u === owner || friends.has(u);
    const likes = db.prepare('SELECT l.user_id, u.username, u.display_name FROM item_likes l JOIN users u ON u.id = l.user_id WHERE l.item = ? ORDER BY l.created_at').all(item)
      .filter((l) => seen(l.user_id)).map((l) => userOut(l.user_id, l.username, l.display_name));
    const comments = db.prepare(`SELECT c.*, u.username, u.display_name, r.username AS r_username, r.display_name AS r_display FROM item_comments c
      JOIN users u ON u.id = c.user_id LEFT JOIN users r ON r.id = c.reply_to WHERE c.item = ? ORDER BY c.created_at`).all(item)
      .filter((c) => seen(c.user_id) && (!c.reply_to || seen(c.reply_to)))
      .map((c) => ({ id: c.id, user: userOut(c.user_id, c.username, c.display_name), body: c.body, createdAt: c.created_at, mine: c.user_id === me,
        ...(c.reply_to && c.r_username ? { replyTo: userOut(c.reply_to, c.r_username, c.r_display) } : {}) }));
    return { likes, liked: likes.some((u) => u.id === me), comments };
  }
  function postOut(p, me, friends) {
    const seen = (u) => u === me || u === p.user_id || friends.has(u);
    const likes = db.prepare('SELECT l.user_id, u.username, u.display_name FROM post_likes l JOIN users u ON u.id = l.user_id WHERE l.post_id = ? ORDER BY l.created_at').all(p.id)
      .filter((l) => seen(l.user_id)).map((l) => userOut(l.user_id, l.username, l.display_name));
    const comments = db.prepare(`SELECT c.*, u.username, u.display_name, r.username AS r_username, r.display_name AS r_display FROM post_comments c
      JOIN users u ON u.id = c.user_id LEFT JOIN users r ON r.id = c.reply_to WHERE c.post_id = ? ORDER BY c.created_at`).all(p.id)
      .filter((c) => seen(c.user_id) && (!c.reply_to || seen(c.reply_to)))
      .map((c) => ({ id: c.id, user: userOut(c.user_id, c.username, c.display_name), body: c.body, createdAt: c.created_at, mine: c.user_id === me,
        ...(c.reply_to && c.r_username ? { replyTo: userOut(c.reply_to, c.r_username, c.r_display) } : {}) }));
    const files = p.files ? JSON.parse(p.files).map((f) => { const row = stmt.chatFile.get(f.id); return row ? { ...fileOut(row), expiresAt: undefined } : { ...f, expired: true }; }) : [];
    return { kind: 'post', id: p.id, user: userOut(p.user_id, p.username, p.display_name), body: p.body, createdAt: p.created_at, mine: p.user_id === me,
      ...(p.pending ? { pending: p.pending } : {}),
      ...(p.ref ? { ref: JSON.parse(p.ref) } : {}), files, likes, liked: likes.some((u) => u.id === me), comments };
  }
  // A message's file, marked expired once it's been deleted (a month after it was sent).
  const fingerprintFile = async (file) => { const h = crypto.createHash('sha256'); for await (const c of fs.createReadStream(file)) h.update(c); return h.digest('hex'); };
  const fileState = (f) => { const row = stmt.chatFile.get(f.id); return row ? fileOut(row) : { ...f, expired: true }; };
  // A chat file can be had for a month after it's sent.
  const chatFileAlive = (f) => f.created_at >= now() - CHAT_FILE_DAYS * 86400000;
  // Delete chat files more than CHAT_FILE_DAYS old: on start, then every hour.
  async function purgeChatFiles(at = now()) {
    let gone = 0;
    for (;;) {
      const old = stmt.oldChatFiles.all(at - CHAT_FILE_DAYS * 86400000);
      if (!old.length) return gone;
      for (const { id } of old) { if (chatFiles) await chatFiles.remove(id).catch(() => {}); stmt.deleteChatFile.run(id); gone++; }
    }
  }
  // Delete every file nothing in the app uses any more: chat files no message carries, and files on disk with no
  // record (a book or cover whose book was deleted, a removed Bible version, uploads left unfinished). A file gets an
  // hour's grace, so one being sent or added right now isn't taken.
  async function sweepOrphans(at = now()) {
    let n = 0;
    for (;;) {
      const unused = stmt.unusedChatFiles.all(at - 3600000);
      if (!unused.length) break;
      for (const { id } of unused) { if (chatFiles) await chatFiles.remove(id).catch(() => {}); stmt.deleteChatFile.run(id); n++; }
    }
    if (chatFiles?.sweepOrphans) n += await chatFiles.sweepOrphans((id) => !!stmt.chatFile.get(id), at - 3600000);
    if (library?.sweepOrphans) {
      n += await library.sweepOrphans({ hasBook: (u, id) => !!stmt.libraryBook.get(id, Number(u)), hasVersion: (u, v) => !!stmt.userVersion.get(v, Number(u)) }, at - 3600000);
    }
    return n;
  }
  // (Run on start and every hour by the server: expired chat files, then unused files, then unlinked stored copies.)
  function cleanFile(file) {
    if (!file) return null;
    const f = /^[0-9a-f]{32}$/.test(file.id || '') && stmt.chatFile.get(file.id);
    if (!f || !chatFileAlive(f)) throw new HttpError(400, 'That file has expired');
    return fileOut(f);
  }
  const messageText = (body) => String(body ?? '').replace(/\r\n?/g, '\n').trim().slice(0, 2000);
  // A message this person sent, still in a conversation they're in.
  function ownMessage(kind, id, me) {
    const m = (kind === 'dm' ? stmt.messageById : stmt.groupMessageById).get(Number(id));
    if (!m || m.from_id !== me) throw new HttpError(404, 'Message not found');
    if (kind === 'group' && !stmt.member.get(m.group_id, me)) throw new HttpError(404, 'Message not found');
    return m;
  }
  function groupFor(me, id) {
    const g = stmt.group.get(Number(id));
    if (!g || !stmt.member.get(g.id, me)) throw new HttpError(404, 'Group not found');
    return g;
  }
  const groupOut = (g) => ({ id: g.id, name: g.name, ownerId: g.created_by ?? null, notice: g.notice || '', noticeAt: g.notice_at || null, ...(g.avatar ? { avatar: g.avatar } : {}),
    members: stmt.members.all(g.id).map((u) => userOut(u.id, u.username, u.display_name)) });
  // The group's owner (群主): who made it; once they've left, anyone in it can do what the owner does.
  const ownsGroup = (g, me) => g.created_by === me || !g.created_by || !stmt.member.get(g.id, g.created_by);
  // A person's settings for one chat ({ pinned_at, muted, marked_unread, hidden_before }), or the defaults.
  const prefOf = (me, kind, id) => stmt.pref.get(me, kind, Number(id)) || { pinned_at: null, muted: 0, marked_unread: 0, hidden_before: 0 };
  const hiddenSet = (me, kind) => new Set(stmt.hiddenIds.all(me, kind).map((r) => r.message_id));
  // A page of messages: the newest (or those before ?before=id), PAGE at a time, and whether there are older ones.
  const PAGE = 200;
  const pageArgs = (query, pref) => ({ after: pref.hidden_before || 0, before: Number(query.get('before')) > 0 ? Number(query.get('before')) : Number.MAX_SAFE_INTEGER, limit: PAGE });
  const videoLinks = new Map(); // short link -> where it leads
  // Pages on the platforms that chat shows (videos, posts, cards); short links and cards only ever go to these.
  // Any other web page a message links to (for its card): only an ordinary public address — http(s) on the usual port,
  // a name (no IP address) that leads only to public internet addresses, never this server's own network.
  const privateIp = (ip) => {
    if (net.isIPv4(ip)) {
      const [a, b] = ip.split('.').map(Number);
      return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19));
    }
    const x = ip.toLowerCase();
    if (x.startsWith('::ffff:')) return privateIp(x.slice(7));
    return x === '::' || x === '::1' || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || x.startsWith('ff');
  };
  const publicUrl = async (url) => {
    let u; try { u = new URL(url); } catch { return false; }
    if (!/^https?:$/.test(u.protocol) || (u.port && !['80', '443'].includes(u.port)) || u.username || u.password) return false;
    const host = u.hostname.toLowerCase();
    if (net.isIP(host.replace(/^\[|\]$/g, '')) || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) || /\.(local|internal|localhost|lan|home|corp)$/.test(host)) return false;
    try { const all = await lookup(host, { all: true }); return all.length > 0 && all.every((a) => !privateIp(a.address)); } catch { return false; }
  };
  const PLATFORM_URL = new RegExp(`^https?:\\/\\/([\\w-]+\\.)*(${Object.keys(CARD_SITES).map((d) => d.replace(/\./g, '\\.')).join('|')})(:443)?\\/`);
  const linkCards = new Map(); // page address -> card
  const cardImages = new Map(); // key -> picture address (only pictures named by a card can be fetched)
  const weiboCards = new Map(); // 微博 post id -> card
  function acceptedFriend(me, id) {
    const other = stmt.userById.get(Number(id));
    const f = other && stmt.friendship.get(Math.min(me, other.id), Math.max(me, other.id));
    if (!f || f.status !== 'accepted') throw new HttpError(404, 'You are not friends with this person');
    return other;
  }
  function otherUser(id) {
    const u = stmt.userById.get(Number(id));
    if (!u) throw new HttpError(404, 'User not found');
    return u;
  }

  // Uploads sent in pieces, so one cut short (a phone pausing the app, a dropped connection) carries on from where it
  // stopped. The pieces are put together here; the finished file is then handed to the place it's for (a shelf, a
  // chat) with ?upload=<id> instead of a body. Unfinished ones are cleared after a day.
  const uploads = new Map(); // id -> { user, size, received, file, at }
  const MAX_UPLOAD = 100 * 1024 * 1024;
  async function takeUpload(me, query) {
    const id = query.get('upload');
    if (!id) return null;
    const u = uploads.get(id);
    if (!u || u.user !== me) throw new HttpError(404, 'That upload has expired. Try again.');
    if (u.received !== u.size) throw new HttpError(409, 'That upload is not finished.');
    uploads.delete(id);
    const stream = fs.createReadStream(u.file);
    stream.on('close', () => fs.promises.rm(u.file, { force: true }).catch(() => {}));
    return stream;
  }
  setInterval(() => {
    for (const [id, u] of uploads) if (Date.now() - u.at > 86400000) { uploads.delete(id); fs.promises.rm(u.file, { force: true }).catch(() => {}); }
  }, 3600000).unref();

  // A Reddit post: from Reddit's own oEmbed API (its title, author and community), its share link (/r/…/s/…) followed
  // to the post first.
  const reddit = async (url, ua) => {
    if (!/^https:\/\/([\w-]+\.)*(reddit\.com|redd\.it)\//.test(url)) return null;
    let at = url;
    for (let i = 0; i < 4 && !/\/comments\//.test(at); i++) {
      let res;
      try { res = await fetch(at, { redirect: 'manual', headers: { 'User-Agent': ua }, signal: AbortSignal.timeout(8000) }); } catch { return null; }
      const to = res.headers.get('location');
      if (!to) break;
      at = new URL(to, at).href;
      if (!/^https:\/\/([\w-]+\.)*reddit\.com\//.test(at)) return null;
    }
    if (!/\/comments\//.test(at)) return null;
    let d = null;
    try {
      const r = await fetch(`https://www.reddit.com/oembed?url=${encodeURIComponent(at.split('?')[0])}`, { headers: { 'User-Agent': ua, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
      if (r.ok) d = await r.json();
    } catch { /* unreachable */ }
    const sub = (at.match(/\/r\/([\w]+)\//) || [])[1];
    const title = String(d?.title || '').trim() || titleFromLink(at)?.title;
    if (!title) return null;
    return { title: title.slice(0, 200), text: [sub ? `r/${sub}` : '', d?.author_name ? `u/${d.author_name}` : ''].filter(Boolean).join(' · '), site: 'Reddit', image: null, url: at };
  };
  // A question's or post's title, from the words of its link ("What-is-the-…-Universe" → "What is the … Universe?"),
  // for the sites whose links carry them (Quora, Reddit) when the page itself can't be had.
  const titleFromLink = (url) => {
    let u; try { u = new URL(url); } catch { return null; }
    const host = u.hostname;
    let slug = null;
    if (/(^|\.)quora\.com$/.test(host)) slug = u.pathname.split('/').filter(Boolean)[0];
    else if (/(^|\.)reddit\.com$/.test(host)) slug = (u.pathname.match(/\/comments\/\w+\/([^/]+)/) || [])[1];
    if (!slug || !/[-_]/.test(slug) || /^(profile|answer|q|topic|spaces?)$/i.test(slug)) return null;
    let title = decodeURIComponent(slug).replace(/[-_]+/g, ' ').trim();
    if (!title) return null;
    title = title[0].toUpperCase() + title.slice(1);
    if (/(^|\.)quora\.com$/.test(host) && /^(what|how|why|who|whom|whose|when|where|which|is|are|was|were|can|could|do|does|did|should|would|will|has|have)\b/i.test(title) && !/\?$/.test(title)) title += '?';
    return { title: title.slice(0, 200), text: '', site: CARD_SITES[siteOf(host)] || host, image: null, url };
  };
  const routes = [
    // storage: 'volume' when the data (database, books, files) is on storage kept across new versions; 'temporary'
    // when it's on the server's own disk, which a hosting service may replace with each new version.
    // The phone app's own updates and APK (appRelease.js: no Expo).
    ...(() => {
      const rel = (fn) => async (ctx) => {
        if (!appRelease) throw new HttpError(404, 'Not found');
        try { return await fn(ctx); } catch (e) { if (e instanceof ReleaseError) throw new HttpError(e.status, e.message); throw e; }
      };
      const baseOf = (req) => {
        const proto = (trustProxy && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim()) || (req.socket.encrypted ? 'https' : 'http');
        return `${proto}://${req.headers.host}`;
      };
      return [
        ['GET', /^\/api\/updates\/manifest$/, rel(({ req }) => appRelease.manifest({ headers: req.headers, base: baseOf(req) }))],
        ['GET', /^\/api\/updates\/asset$/, rel(({ query }) => appRelease.updateAsset(String(query.get('path') || '')))],
        ['GET', /^\/api\/app\/latest$/, rel(() => {
          const l = appRelease.latest();
          return l ? { version: l.version, build: l.build, size: l.size, at: l.at, url: '/api/app/apk' } : { version: null };
        })],
        ['GET', /^\/api\/app\/apk$/, rel(() => appRelease.apkFile())],
        ['GET', /^\/api\/app\/ui\.json$/, rel(() => appRelease.uiInfo())],
        ['GET', /^\/api\/app\/ui\.zip$/, rel(() => appRelease.uiZip())],
        ['POST', /^\/api\/app\/apk$/, rel((ctx) => appRelease.receiveApk(ctx)), false, { raw: true }],
      ];
    })(),
    ['GET', /^\/api\/health$/, () => ({ ok: true, storage: process.env.RAILWAY_VOLUME_MOUNT_PATH || process.env.DATA_PERSISTENT === '1' || !process.env.RAILWAY_PROJECT_ID ? 'volume' : 'temporary' })],

    ['POST', /^\/api\/uploads$/, async ({ me, body }) => {
      const size = Number(body.size);
      if (!Number.isInteger(size) || size <= 0 || size > MAX_UPLOAD) throw new HttpError(413, 'That file is too large.');
      const id = crypto.randomBytes(16).toString('hex');
      await fs.promises.mkdir(uploadsDir, { recursive: true });
      const file = path.join(uploadsDir, `${id}.part`);
      await fs.promises.writeFile(file, '');
      uploads.set(id, { user: me.id, size, received: 0, file, at: Date.now() });
      return { status: 201, body: { id, received: 0 } };
    }, true],
    ['GET', /^\/api\/uploads\/([0-9a-f]{32})$/, ({ me, params: [id] }) => {
      const u = uploads.get(id);
      if (!u || u.user !== me.id) throw new HttpError(404, 'That upload has expired. Try again.');
      return { received: u.received, size: u.size };
    }, true],
    // A piece, from `offset` (which must be what has arrived so far). What arrives of a piece cut short is kept.
    ['PUT', /^\/api\/uploads\/([0-9a-f]{32})$/, async ({ me, params: [id], query, req }) => {
      const u = uploads.get(id);
      if (!u || u.user !== me.id) throw new HttpError(404, 'That upload has expired. Try again.');
      if (Number(query.get('offset')) !== u.received) return { status: 409, body: { error: 'Out of step', received: u.received } };
      let n = 0;
      try {
        await pipeline(req, async function* (src) { for await (const c of src) { n += c.length; if (u.received + n > u.size) throw new Error('too much'); yield c; } },
          fs.createWriteStream(u.file, { flags: 'a' }));
      } catch { /* cut short: keep what came */ }
      u.received = (await fs.promises.stat(u.file)).size; u.at = Date.now();
      if (u.received > u.size) { uploads.delete(id); await fs.promises.rm(u.file, { force: true }); throw new HttpError(400, 'Too much data'); }
      return { received: u.received };
    }, true, { raw: true }],
    ['DELETE', /^\/api\/uploads\/([0-9a-f]{32})$/, async ({ me, params: [id] }) => {
      const u = uploads.get(id);
      if (u && u.user === me.id) { uploads.delete(id); await fs.promises.rm(u.file, { force: true }); }
      return { ok: true };
    }, true],

    // English definitions from the Free Dictionary API (Wiktionary). The app falls back to its built-in WordNet.
    ['GET', /^\/api\/define\/([a-z-]{1,40})$/, async ({ params: [word] }) => {
      if (!freeDict) throw new HttpError(503, 'Definitions are not set up on this server');
      try { return { word, en: (await freeDict(word)).definitions || [] }; } catch { throw new HttpError(503, "Couldn't reach the dictionary service."); }
    }, true],

    /* ----- Library: the person's own books ----- */
    // Folders on the shelf: made, renamed, deleted (their books go back on the shelf, never deleted with them).
    ['GET', /^\/api\/library-folders$/, ({ me }) => ({ folders: stmt.myFolders.all(me.id).map(folderOut) }), true],
    ['POST', /^\/api\/library-folders$/, ({ me, body }) => {
      const name = cleanText(body.name, 60);
      if (!name) throw new HttpError(400, 'Please enter a name');
      if (stmt.myFolders.all(me.id).length >= 200) throw new HttpError(400, 'You have too many folders');
      const id = crypto.randomBytes(8).toString('hex');
      stmt.addFolder.run(id, me.id, name, now());
      return { status: 201, body: { folder: folderOut(stmt.myFolder.get(id, me.id)) } };
    }, true],
    ['PUT', /^\/api\/library-folders\/([0-9a-f]{16})$/, ({ me, params: [id], body }) => {
      if (!stmt.myFolder.get(id, me.id)) throw new HttpError(404, 'Folder not found');
      const name = cleanText(body.name, 60);
      if (!name) throw new HttpError(400, 'Please enter a name');
      stmt.renameFolder.run(name, id, me.id);
      return { folder: folderOut(stmt.myFolder.get(id, me.id)) };
    }, true],
    ['DELETE', /^\/api\/library-folders\/([0-9a-f]{16})$/, ({ me, params: [id] }) => {
      if (!stmt.myFolder.get(id, me.id)) throw new HttpError(404, 'Folder not found');
      stmt.emptyFolder.run(id, me.id);
      stmt.deleteFolder.run(id, me.id);
      return { ok: true };
    }, true],
    ['GET', /^\/api\/library$/, async ({ me }) => {
      // Books added before fingerprints were recorded get theirs now (once), so an imported Bible can be matched to them.
      const books = stmt.myLibrary.all(me.id);
      if (library) for (const b of books) if (!b.sha256) { b.sha256 = await library.fingerprint(me.id, b.id).catch(() => null); if (b.sha256) stmt.setLibrarySha.run(b.sha256, b.id); }
      return { books: books.map(libraryOut) };
    }, true],
    // Before uploading, the app asks whether the person already has this exact file (by fingerprint), so it isn't sent again.
    ['GET', /^\/api\/library\/find$/, async ({ me, query }) => {
      const sha = String(query.get('sha') || ''), size = Number(query.get('size'));
      if (!/^[0-9a-f]{64}$/.test(sha) || !Number.isInteger(size) || size < 1) throw new HttpError(400, 'Invalid fingerprint');
      const same = await findSameBook(me.id, sha, size);
      return { book: same ? libraryOut(same) : null };
    }, true],
    ['POST', /^\/api\/library$/, async ({ me, query, req }) => {
      needLibrary();
      const declared = query.get('format');
      const used = stmt.libraryBytes.get(me.id).total;
      const room = Math.min(MAX_BOOK_BYTES, MAX_LIBRARY_BYTES - used);
      if (room <= 0) throw new HttpError(413, 'Your library is full. Delete a book to make room.');
      const up = await library.receive(await takeUpload(me.id, query) || req, me.id, room).catch(libraryErr);
      const format = up.size ? sniffFormat(up.head, declared) : null;
      if (!format) { await library.discard(up.tmp); throw new HttpError(415, 'Only EPUB, MOBI, PDF and text files can be added.'); }
      // The same book (byte for byte, whatever its name) is kept only once.
      const same = await findSameBook(me.id, up.sha256, up.size);
      if (same) { await library.discard(up.tmp); return { status: 200, body: { book: libraryOut(same), duplicate: true } }; }
      const id = crypto.randomBytes(12).toString('base64url');
      const title = cleanText(query.get('title'), 200) || 'Untitled', author = cleanText(query.get('author'), 120);
      await library.keep(up.tmp, me.id, id, { sha: up.sha256 });
      stmt.addLibraryBook.run({ id, user_id: me.id, title, author, format, size: up.size, sha256: up.sha256, now: now() });
      return { status: 201, body: { book: libraryOut(stmt.libraryBook.get(id, me.id)) } };
    }, true, { raw: true }],
    // A book this person already sent in chat (the same file), put on their shelf without uploading it again. 404: upload it.
    ['POST', /^\/api\/library\/same$/, async ({ me, body }) => {
      needLibrary();
      const sha = String(body.sha256 || ''), size = Number(body.size), format = BOOK_TYPES[body.format] ? body.format : null;
      if (!/^[0-9a-f]{64}$/.test(sha) || !Number.isInteger(size) || !format) throw new HttpError(400, 'Invalid book');
      const same = await findSameBook(me.id, sha, size);
      if (same) return { status: 200, body: { book: libraryOut(same), duplicate: true } };
      const own = stmt.myChatFileBySha.get(me.id, sha, size), disk = own && chatFiles && await chatFiles.read(own.id);
      if (!disk) throw new HttpError(404, 'Not on the server yet');
      if (stmt.libraryBytes.get(me.id).total + size > MAX_LIBRARY_BYTES) throw new HttpError(413, 'Your library is full. Delete a book to make room.');
      const id = crypto.randomBytes(12).toString('base64url');
      await library.keepShared(disk.file, me.id, id);
      stmt.addLibraryBook.run({ id, user_id: me.id, title: cleanText(body.title, 200) || 'Untitled', author: cleanText(body.author, 120), format, size, sha256: sha, now: now() });
      return { status: 201, body: { book: libraryOut(stmt.libraryBook.get(id, me.id)), same: true } };
    }, true],
    // A book sent in chat, put on my shelf: the server links the same stored file (and its cover); nothing is uploaded again.
    ['POST', /^\/api\/library\/from-chat$/, async ({ me, body }) => {
      needLibrary();
      const f = /^[0-9a-f]{32}$/.test(body.file || '') && stmt.chatFile.get(body.file);
      const disk = f && chatFileAlive(f) && chatFiles && await chatFiles.read(f.id);
      if (!disk) throw new HttpError(404, 'This file has expired');
      const head = Buffer.alloc(4096), fd = await fs.promises.open(disk.file);
      const { bytesRead } = await fd.read(head, 0, 4096, 0); await fd.close();
      const format = sniffFormat(head.subarray(0, bytesRead), /\.epub$/i.test(f.name) ? 'epub' : null);
      if (!format) throw new HttpError(415, 'Only EPUB, MOBI, PDF and text files can be added.');
      if (disk.size > MAX_BOOK_BYTES) throw new HttpError(413, 'That file is too large.');
      if (stmt.libraryBytes.get(me.id).total + disk.size > MAX_LIBRARY_BYTES) throw new HttpError(413, 'Your library is full. Delete a book to make room.');
      const sha = f.sha256 || await fingerprintFile(disk.file);
      const same = await findSameBook(me.id, sha, disk.size);
      if (same) return { status: 200, body: { book: libraryOut(same), duplicate: true } };
      const meta = f.meta ? JSON.parse(f.meta) : {};
      const id = crypto.randomBytes(12).toString('base64url');
      const title = cleanText(body.title || meta.title, 200) || f.name.replace(/\.[^.]+$/, '') || 'Untitled', author = cleanText(meta.author || body.author, 120);
      await library.keepShared(disk.file, me.id, id);
      stmt.addLibraryBook.run({ id, user_id: me.id, title, author, format, size: disk.size, sha256: sha, now: now() });
      const cover = meta.cover && stmt.chatFile.get(meta.cover), coverDisk = cover && cover.size <= MAX_COVER_BYTES && await chatFiles.read(cover.id);
      if (coverDisk) { await library.keepShared(coverDisk.file, me.id, id, { cover: true }); stmt.setLibraryCover.run(id, me.id); }
      return { status: 201, body: { book: libraryOut(stmt.libraryBook.get(id, me.id)) } };
    }, true],
    ['PUT', /^\/api\/library\/([\w-]{16})\/cover$/, async ({ me, params: [id], req }) => {
      needLibrary(); myBook(me, id);
      const up = await library.receive(req, me.id, MAX_COVER_BYTES).catch(libraryErr);
      if (!sniffImage(up.head)) { await library.discard(up.tmp); throw new HttpError(415, 'The cover must be a JPEG or PNG image.'); }
      await library.keep(up.tmp, me.id, id, { cover: true, sha: up.sha256 });
      stmt.setLibraryCover.run(id, me.id);
      return { ok: true };
    }, true, { raw: true }],
    ['GET', /^\/api\/library\/([\w-]{16})\/cover$/, async ({ me, params: [id] }) => {
      needLibrary(); myBook(me, id);
      const f = await library.read(me.id, id, { cover: true });
      if (!f) throw new HttpError(404, 'No cover');
      const head = Buffer.alloc(8); const fd = await fs.promises.open(f.file); await fd.read(head, 0, 8, 0); await fd.close();
      return { file: f.file, size: f.size, headers: { 'Content-Type': sniffImage(head) || 'application/octet-stream', 'Cache-Control': 'private, max-age=86400' } };
    }, true],
    ['GET', /^\/api\/library\/([\w-]{16})\/file$/, async ({ me, params: [id] }) => {
      needLibrary();
      const b = myBook(me, id), f = await library.read(me.id, id);
      if (!f) throw new HttpError(404, 'The book file is missing');
      // (In parts when asked: a PDF's cover or one page can be read without downloading the whole book.)
      return { file: f.file, size: f.size, ranges: true, headers: { 'Content-Type': BOOK_TYPES[b.format], 'Cache-Control': 'private, no-store' } };
    }, true],
    ['POST', /^\/api\/library\/([\w-]{16})\/link$/, ({ me, params: [id] }) => {
      needLibrary(); myBook(me, id);
      for (const [t, l] of fileLinks) if (l.exp < now()) fileLinks.delete(t);
      const token = crypto.randomBytes(24).toString('base64url');
      fileLinks.set(token, { userId: me.id, id, exp: now() + 5 * 60 * 1000 });
      return { url: `/api/library-file/${token}` };
    }, true],
    ['GET', /^\/api\/library-file\/([\w-]{32})$/, async ({ params: [token] }) => {
      needLibrary();
      const l = fileLinks.get(token);
      if (!l || l.exp < now()) throw new HttpError(404, 'This link has expired. Open the book again from your library.');
      const b = stmt.libraryBook.get(l.id, l.userId), f = b && await library.read(l.userId, l.id);
      if (!f) throw new HttpError(404, 'Book not found');
      const name = `${b.title.replace(/[^\w .()-]+/g, '_').slice(0, 80) || 'book'}.${b.format}`;
      return { file: f.file, size: f.size, headers: { 'Content-Type': BOOK_TYPES[b.format], 'Cache-Control': 'private, no-store',
        'Content-Disposition': `inline; filename="${name}"` } };
    }],
    ['PUT', /^\/api\/library\/([\w-]{16})$/, ({ me, params: [id], body }) => {
      myBook(me, id);
      if ('title' in body) {
        const title = cleanText(body.title, 200);
        if (!title) throw new HttpError(400, 'Please enter a title');
        stmt.setLibraryTitle.run(title, now(), id, me.id);
      }
      if ('position' in body) {
        const p = body.position;
        if (!p || !Number.isInteger(p.chapter) || p.chapter < 0 || p.chapter > 100000 || typeof p.frac !== 'number' || !(p.frac >= 0 && p.frac <= 1)
          || (p.progress != null && !(p.progress >= 0 && p.progress <= 1))) throw new HttpError(400, 'Invalid position');
        stmt.setLibraryPosition.run(JSON.stringify({ chapter: p.chapter, frac: p.frac, progress: p.progress ?? null }), now(), id, me.id);
      }
      // (For sorting: the year the book gives, and one more time it's been opened.)
      if ('year' in body) {
        const y = body.year;
        if (y !== null && !(Number.isInteger(y) && y >= 1000 && y <= 2200)) throw new HttpError(400, 'Invalid year');
        stmt.setLibraryYear.run(y, id, me.id);
      }
      if (body.opened === true) stmt.countLibraryOpen.run(now(), id, me.id);
      // Into a folder of this person's, or out of any (null).
      if ('folder' in body) {
        if (body.folder !== null && !stmt.myFolder.get(String(body.folder), me.id)) throw new HttpError(404, 'Folder not found');
        stmt.setLibraryFolder.run(body.folder, id, me.id);
      }
      return { book: libraryOut(myBook(me, id)) };
    }, true],
    // Highlights and notes in a book (private, like the book).
    ['GET', /^\/api\/library\/([\w-]{16})\/notes$/, ({ me, params: [id] }) => {
      myBook(me, id);
      return { notes: stmt.libraryNotes.all(me.id, id).map(libraryNoteOut) };
    }, true],
    ['PUT', /^\/api\/library-notes\/([\w-]{8,64})$/, ({ me, params: [id], body: b }) => {
      myBook(me, String(b.lib || ''));
      const old = stmt.libraryNote.get(id);
      if (old && old.user_id !== me.id) throw new HttpError(404, 'Note not found');
      const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
      if (!int(b.chapter, 0, 100000)) throw new HttpError(400, 'Invalid chapter');
      for (const p of [b.start, b.end]) if (!p || !int(p.verse, 0, 1000000) || !int(p.word, 0, 1000000)) throw new HttpError(400, 'Invalid selection');
      if (b.end.verse < b.start.verse || (b.end.verse === b.start.verse && b.end.word < b.start.word)) throw new HttpError(400, 'Selection end is before start');
      if (!COLORS.has(b.color)) throw new HttpError(400, 'Invalid color');
      if (typeof b.quote !== 'string' || !b.quote.trim() || b.quote.length > 4000) throw new HttpError(400, 'Invalid quote');
      const body = b.body ?? '';
      if (typeof body !== 'string' || body.length > 10000) throw new HttpError(400, 'Note is too long');
      stmt.upsertLibraryNote.run({ id, user_id: me.id, book_id: b.lib, chapter: b.chapter, block_start: b.start.verse, word_start: b.start.word,
        block_end: b.end.verse, word_end: b.end.word, color: b.color, quote: b.quote.trim(), body,
        page_label: typeof b.page === 'string' && b.page.trim() ? b.page.trim().slice(0, 20) : null,
        created: Number.isInteger(b.createdAt) ? Math.min(b.createdAt, now()) : now(), now: now() });
      return { note: libraryNoteOut(stmt.libraryNote.get(id)) };
    }, true],
    ['DELETE', /^\/api\/library-notes\/([\w-]{8,64})$/, ({ me, params: [id] }) => {
      stmt.deleteLibraryNote.run(id, me.id);
      return { ok: true };
    }, true],
    ['DELETE', /^\/api\/library\/([\w-]{16})$/, async ({ me, params: [id] }) => {
      myBook(me, id);
      stmt.deleteLibraryBook.run(id, me.id);
      stmt.deleteLibraryBookNotes.run(id, me.id);
      for (const c of stmt.commentariesFromBook.all(me.id, id)) deleteOwnCommentary(c.id); // (commentaries read from it go with it)
      if (library) await library.remove(me.id, id);
      return { ok: true };
    }, true],

    ['GET', /^\/api\/books$/, () => ({ books: BOOKS })],
    // A recording of a Strong's word, if Wikimedia has one: { url, page (its Commons page), modern (Modern Greek) } or { url: null }.
    ['GET', /^\/api\/strongs\/([GH]\d{1,4})\/audio$/, async ({ params: [id] }) => {
      const entry = strongsData()[id];
      if (!entry) throw new HttpError(404, 'No such Strong’s number');
      if (!strongsAudio) return { url: null };
      try {
        const { url, page, modern } = await strongsAudio(id, entry[0]);
        return { status: 200, body: { url, page, modern: !!modern }, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': url ? 'public, max-age=604800' : 'public, max-age=86400' } };
      } catch { throw new HttpError(503, 'Recordings can’t be looked up just now'); }
    }],
    // The Greek (?in=G) or Hebrew (?in=H) words the KJV renders with an English word: ?word=corner&in=G
    ['GET', /^\/api\/strongs\/search$/, ({ query }) => {
      const which = /^[GH]$/.test(query.get('in') || '') ? query.get('in') : null;
      return { status: 200, body: { words: strongsWordsFor(query.get('word'), which) },
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=604800' } };
    }],
    // Strong's numbers (G3704, H430): the Greek or Hebrew word, its transliteration, Strong's definition, its KJV
    // renderings and how to say it in English letters (say: HO-pohs, el-o-HEEM — Greek the classroom way). Up to 100 at a time: ?ids=G3588,G1137
    ['GET', /^\/api\/strongs$/, ({ query }) => {
      const ids = [...new Set(String(query.get('ids') || '').split(',').map((x) => x.trim().toUpperCase().replace(/^([GH])0*(?=\d)/, '$1')))]
        .filter((x) => /^[GH]\d{1,4}$/.test(x)).slice(0, 100);
      const data = strongsData();
      const entries = Object.fromEntries(ids.filter((id) => data[id]).map((id) => {
        const [lemma, translit, def, kjv, say] = data[id];
        return [id, { lemma, translit, def, kjv, say }];
      }));
      return { status: 200, body: { entries, source: "Strong's Greek and Hebrew dictionaries (1890, 1894) · Open Scriptures", license: 'CC BY-SA' },
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=604800' } };
    }],
    // Bible versions; the World English Bible is built in, the others are fetched once per chapter and kept.
    // Bookmarks: the person's whole list, read and saved as one (each: where — the Bible, a book or a PDF of theirs — and
    // a label to show).
    ['GET', /^\/api\/bookmarks$/, ({ me }) => {
      const row = stmt.bookmarks.get(me.id);
      return { bookmarks: row ? JSON.parse(row.data) : [] };
    }, true],
    ['PUT', /^\/api\/bookmarks$/, ({ me, body }) => {
      const list = Array.isArray(body?.bookmarks) ? body.bookmarks : null;
      if (!list || list.length > 2000) throw new HttpError(400, 'Invalid bookmarks');
      const clean = list.map((b) => ({
        id: String(b.id || '').slice(0, 64), kind: ['bible', 'book', 'pdf'].includes(b.kind) ? b.kind : null,
        book: String(b.book ?? '').slice(0, 64), chapter: Number.isInteger(b.chapter) && b.chapter >= 0 && b.chapter <= 100000 ? b.chapter : null,
        verse: Number.isInteger(b.verse) && b.verse > 0 && b.verse <= 1000 ? b.verse : null,
        frac: typeof b.frac === 'number' && b.frac >= 0 && b.frac <= 1 ? b.frac : null,
        version: b.version ? String(b.version).slice(0, 64) : null,
        label: cleanText(b.label, 120), title: cleanText(b.title, 200), createdAt: Number.isInteger(b.createdAt) ? b.createdAt : now(),
      })).filter((b) => b.id && b.kind && b.book && b.chapter != null);
      stmt.setBookmarks.run(me.id, JSON.stringify(clean), now());
      return { bookmarks: clean };
    }, true],
    ['GET', /^\/api\/versions$/, async ({ me }) => ({ versions: [
      ...VERSIONS.map(({ id, short, name, year, lang, credit }) => ({ id, short, name, year, lang, credit })),
      // The person's own versions, from ebooks they own: private to them. `missing`: Bible books not saved (an import
      // that stopped partway), so the app can offer to complete it.
      ...(me ? await Promise.all(stmt.myVersions.all(me.id).map(async (v) => {
        const have = new Set(library ? await library.versionBooks(me.id, v.id) : []);
        return { id: v.id, short: v.short, name: v.name, lang: v.lang, mine: true, credit: `${v.name} (from your own copy)`, source: v.source_sha || null, year: v.year || null,
          missing: BOOKS.filter((b) => !have.has(b.id)).map((b) => b.id) };
      })) : []),
    ] })],
    ['POST', /^\/api\/my-versions$/, ({ me, body }) => {
      needLibrary();
      if (stmt.myVersions.all(me.id).length >= 5) throw new HttpError(400, 'You can add up to 5 Bibles of your own.');
      const short = cleanText(body.short, 12), name = cleanText(body.name, 80);
      if (!short || !name) throw new HttpError(400, 'Please give the version a name and a short name.');
      const lang = /^zh(-Hans|-Hant)?$/.test(body.lang) ? body.lang : 'en';
      const id = 'u' + crypto.randomBytes(9).toString('base64url');
      const source = /^[0-9a-f]{64}$/.test(body.source || '') ? body.source : null; // the ebook's fingerprint
      const year = Number.isInteger(body.year) && body.year >= 100 && body.year <= 2200 ? body.year : null; // when it was published
      stmt.addUserVersion.run(id, me.id, short, name, lang, now(), source, year);
      return { status: 201, body: { version: { id, short, name, lang, mine: true, source, year } } };
    }, true],
    // Link a version to the ebook it came from (for versions imported before that was recorded).
    ['PUT', /^\/api\/my-versions\/(u[\w-]{6,20})$/, ({ me, params: [id], body }) => {
      if (!stmt.userVersion.get(id, me.id)) throw new HttpError(404, 'Version not found');
      if (!/^[0-9a-f]{64}$/.test(body.source || '')) throw new HttpError(400, 'Invalid fingerprint');
      stmt.setVersionSource.run(body.source, id, me.id);
      return { ok: true };
    }, true],
    ['PUT', /^\/api\/my-versions\/(u[\w-]{6,20})\/([a-z0-9]{1,20})$/, async ({ me, params: [id, book], req }) => {
      needLibrary();
      if (!stmt.userVersion.get(id, me.id)) throw new HttpError(404, 'Version not found');
      const meta = BOOKS.find((b) => b.id === book);
      if (!meta) throw new HttpError(404, 'Unknown book');
      let size = 0; const chunks = [];
      for await (const c of req) { size += c.length; if (size > 4 * 1024 * 1024) throw new HttpError(413, 'That book is too large.'); chunks.push(c); }
      let data;
      try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'Invalid book data'); }
      // [[ [text, 1?], ... ] per chapter]
      const ok = Array.isArray(data) && data.length <= meta.chapters && data.every((ch) => Array.isArray(ch) && ch.length <= 200
        && ch.every((v) => Array.isArray(v) && typeof v[0] === 'string' && v[0].length <= 4000 && (v.length === 1 || v[1] === 1)));
      if (!ok) throw new HttpError(400, 'Invalid book data');
      await library.saveVersionBook(me.id, id, book, JSON.stringify(data));
      return { ok: true };
    }, true, { raw: true }],
    ['DELETE', /^\/api\/my-versions\/(u[\w-]{6,20})$/, async ({ me, params: [id] }) => {
      if (!stmt.userVersion.get(id, me.id)) throw new HttpError(404, 'Version not found');
      stmt.deleteUserVersion.run(id, me.id);
      stmt.deleteVersionNotes.run(id, me.id);
      if (library) await library.removeVersion(me.id, id);
      return { ok: true };
    }, true],
    // A whole book of a version, to keep on the phone (the app reads the Bible offline from it).
    ['GET', /^\/api\/bible\/([\w-]{2,20})\/([a-z0-9]{1,20})$/, async ({ me, params: [version, book] }) => {
      if (/^u[\w-]{6,20}$/.test(version)) {
        if (!ownVersion(me, version) || !library) throw new HttpError(404, 'Version not found');
        const chapters = await library.readVersionBook(me.id, version, book);
        if (!chapters?.length) throw new HttpError(404, 'This version has no text for this book.');
        return { status: 200, body: { version, book, chapters }, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' } };
      }
      if (!versions?.book) throw new HttpError(503, 'Bible versions are not set up on this server');
      try {
        return { status: 200, body: await versions.book(version, book), headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=86400' } };
      } catch (e) { if (e instanceof VersionError) throw new HttpError(e.status, e.message); throw e; }
    }],
['GET', /^\/api\/bible\/([\w-]{2,20})\/([a-z0-9]{1,20})\/(\d{1,3})$/, async ({ me, params: [version, book, chapter] }) => {
      if (/^u[\w-]{6,20}$/.test(version)) { // the person's own version: only they can read it
        if (!ownVersion(me, version) || !library) throw new HttpError(404, 'Version not found');
        const verses = (await library.readVersionBook(me.id, version, book))?.[Number(chapter) - 1];
        if (!verses?.length) throw new HttpError(404, 'This version has no text for this chapter.');
        return { status: 200, body: { version, book, chapter: Number(chapter), verses }, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' } };
      }
      if (!versions) throw new HttpError(503, 'Bible versions are not set up on this server');
      try {
        return { status: 200, body: await versions(version, book, Number(chapter)), headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=86400' } };
      } catch (e) { if (e instanceof VersionError) throw new HttpError(e.status, e.message); throw e; }
    }],
    // The commentaries: the built-in ones, and (signed in) the person's own, added from their books.
    ['GET', /^\/api\/commentaries$/, ({ me }) => ({ commentaries: [...commentaryList(), ...(me ? stmt.myCommentaries.all(me.id).map((c) => ownCommentaryOut(c)) : [])] })],
    ['POST', /^\/api\/my-commentaries$/, ({ me, body }) => {
      if (stmt.myCommentaries.all(me.id).length >= 10) throw new HttpError(400, 'You can add up to 10 commentaries of your own.');
      const name = cleanText(body.name, 80);
      if (!name) throw new HttpError(400, 'Please give the commentary a name.');
      const lang = /^zh(-Hans|-Hant)?$/.test(body.lang) ? body.lang : 'en';
      const source = /^[0-9a-f]{64}$/.test(body.source || '') ? body.source : null;
      // (Read from a book on the shelf, which has to be there: one in the account, or one kept on the phone only.)
      const lib = String(body.lib || '');
      if (!/^local-[\w-]{10}$/.test(lib) && !(/^[\w-]{16}$/.test(lib) && stmt.libraryBook.get(lib, me.id))) throw new HttpError(400, 'Add the commentary from a book on your shelf.');
      const id = 'u-' + crypto.randomBytes(6).toString('hex');
      stmt.addCommentary.run(id, me.id, name, lang, source, lib, now());
      return { status: 201, body: { commentary: ownCommentaryOut(stmt.myCommentary.get(id, me.id)) } };
    }, true],
    // One Bible book of its index: { "chapter": [[verse, [[ebook chapter, first paragraph, last], …]], …] } (verse 0: the
    // chapter's introduction).
    ['PUT', /^\/api\/my-commentaries\/(u-[0-9a-f]{12})\/([a-z0-9]{1,20})$/, async ({ me, params: [id, book], req }) => {
      if (!stmt.myCommentary.get(id, me.id)) throw new HttpError(404, 'Commentary not found');
      const meta = BOOKS.find((b) => b.id === book);
      if (!meta) throw new HttpError(404, 'Unknown book');
      let size = 0; const chunks = [];
      for await (const c of req) { size += c.length; if (size > 8 * 1024 * 1024) throw new HttpError(413, 'That book of the commentary is too large.'); chunks.push(c); }
      let data;
      try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'Invalid commentary data'); }
      const ok = data && typeof data === 'object' && !Array.isArray(data) && Object.entries(data).every(([ch, list]) =>
        /^\d{1,3}$/.test(ch) && +ch >= 1 && +ch <= meta.chapters && Array.isArray(list) && list.length <= 400
        && list.every((e) => Array.isArray(e) && e.length === 2 && Number.isInteger(e[0]) && e[0] >= 0 && e[0] <= 200 && Array.isArray(e[1]) && e[1].length >= 1 && e[1].length <= 500
          && e[1].every((r) => Array.isArray(r) && r.length === 3 && r.every((n) => Number.isInteger(n) && n >= 0 && n <= 1e6) && r[1] <= r[2])));
      if (!ok) throw new HttpError(400, 'Invalid commentary data');
      stmt.setCommentaryBook.run(id, book, JSON.stringify(data));
      return { ok: true };
    }, true, { raw: true }],
    ['PUT', /^\/api\/my-commentaries\/(u-[0-9a-f]{12})$/, ({ me, params: [id], body }) => { // rename it
      const c = stmt.myCommentary.get(id, me.id);
      if (!c) throw new HttpError(404, 'Commentary not found');
      const name = cleanText(body.name, 80);
      if (!name) throw new HttpError(400, 'Please give the commentary a name.');
      stmt.renameCommentary.run(name, id);
      return { commentary: ownCommentaryOut(stmt.myCommentary.get(id, me.id)) };
    }, true],
    // What each part of the shelf book is about: { ebook chapter: [[first paragraph, last, book, chapter, verse, last verse
    // (null: to the chapter's end)], …] } (from its index: for references with no book name, which are in the same book,
    // and for notes made on its text, which go to those verses; verse 0: the chapter's introduction).
    ['GET', /^\/api\/my-commentaries\/(u-[0-9a-f]{12})\/map$/, ({ me, params: [id] }) => {
      if (!stmt.myCommentary.get(id, me.id)) throw new HttpError(404, 'Commentary not found');
      const pages = {};
      for (const { book } of stmt.commentaryBooks.all(id)) {
        const data = JSON.parse(stmt.commentaryBook.get(id, book).data);
        for (const [ch, list] of Object.entries(data)) {
          const starts = [...new Set(list.map(([v]) => v).filter((v) => v > 0))].sort((x, y) => x - y);
          for (const [v, at] of list) {
            if (!Array.isArray(at)) continue;
            const next = starts.find((x) => x > v);
            for (const [i, a, z] of at) (pages[i] ||= []).push([a, z, book, Number(ch), v, v > 0 && next ? next - 1 : null]);
          }
        }
      }
      for (const list of Object.values(pages)) list.sort((x, y) => x[0] - y[0]);
      return { pages };
    }, true],
    ['DELETE', /^\/api\/my-commentaries\/(u-[0-9a-f]{12})$/, ({ me, params: [id] }) => {
      if (!stmt.myCommentary.get(id, me.id)) throw new HttpError(404, 'Commentary not found');
      deleteOwnCommentary(id);
      return { ok: true };
    }, true],
    ['GET', /^\/api\/phonetics\/([a-z-]{1,40})$/, async ({ params: [word] }) => {
      if (!phonetics) throw new HttpError(503, 'Phonetics are not set up on this server');
      // Also say where any recordings already saved on the server came from (no fetching).
      try { return { ...(await phonetics(word)), audio: pronounce?.savedSources ? await pronounce.savedSources(word) : { uk: '', us: '' } }; } catch (e) {
        if (e instanceof PronounceError) throw new HttpError(e.status, e.message);
        throw e;
      }
    }, true],
    // Which Bible dictionary topics a word has (from the built-in index, no outside request) — for the buttons.
    ['GET', /^\/api\/bible-dictionary\/([a-zA-Z0-9' %,-]{1,120})$/, ({ params: [word] }) => {
      if (!bibleDict) throw new HttpError(503, 'The Bible dictionary is not set up on this server');
      const w = decodeURIComponent(word);
      // Also: whether Easton's and the ISBE have an entry (answered from memory).
      return { topics: bibleDict.has(w), ...(encyclopedias ? encyclopedias.has(w) : {}) };
    }, true],
    // The full entry, in Chinese (zh) or English (en), fetched when a button is tapped.
    ['GET', /^\/api\/bible-dictionary\/([a-z' %-]{1,60})\/(zh|en)$/, async ({ params: [word, lang] }) => {
      if (!bibleDict) throw new HttpError(503, 'The Bible dictionary is not set up on this server');
      let found;
      try { found = await bibleDict.entry(decodeURIComponent(word), lang); } catch (e) {
        if (e instanceof BibleDictError) throw new HttpError(e.status, e.message);
        throw e;
      }
      if (!found) throw new HttpError(404, 'Not in the topical Bible');
      return found;
    }, true],
    // For colouring the Bible text: which words have Bible dictionary entries (no network).
    ['POST', /^\/api\/bible-dictionary\/marks$/, ({ body }) => {
      if (!bibleDict) throw new HttpError(503, 'The Bible dictionary is not set up on this server');
      const words = Array.isArray(body?.words) ? body.words.slice(0, 2000).map(String) : [];
      // { word: ['bd', 'easton', 'isbe'] }: which Bible dictionaries have each word (each is coloured its own way).
      const bd = new Set(bibleDict.marks(words));
      const enc = encyclopedias ? encyclopedias.marks(words, MARK_SKIP, bd) : {};
      const marks = {};
      for (const w of words) { const list = [...(bd.has(w) ? ['bd'] : []), ...(enc[w] || [])]; if (list.length) marks[w] = list; }
      return { marks };
    }, true],
    // …and which names have a Wikipedia article (one Wikipedia request per chapter at most, then kept).
    ['POST', /^\/api\/wiki\/names$/, async ({ body }) => {
      if (!wiki?.names) throw new HttpError(503, 'Wikipedia lookups are not set up on this server');
      const names = await wiki.names(Array.isArray(body?.names) ? body.names.slice(0, 200).map(String) : [], body?.lang === 'zh' ? 'zh' : 'en');
      return { names: [...names], unknown: names.unknown || [] };
    }, true],
    // An Easton's Bible Dictionary or ISBE entry (built in, public domain).
    ['GET', /^\/api\/encyclopedia\/(easton|isbe)\/([a-zA-Z0-9' %,-]{1,120})$/, ({ params: [source, word] }) => {
      if (!encyclopedias) throw new HttpError(503, 'Easton and the ISBE are not set up on this server');
      const found = encyclopedias.entry(source, decodeURIComponent(word));
      if (!found) throw new HttpError(404, source === 'easton' ? "Not in Easton's Bible Dictionary" : 'Not in the ISBE');
      return found;
    }, true],
    // Wikipedia: the article about a Bible word or name, English and Chinese.
    ['GET', /^\/api\/wiki\/([a-z' %-]{1,60})$/, async ({ params: [word] }) => {
      if (!wiki) throw new HttpError(503, 'Wikipedia lookups are not set up on this server');
      let found;
      try { found = await wiki(decodeURIComponent(word)); } catch (e) {
        if (e instanceof WikiError) throw new HttpError(e.status, e.message);
        throw e;
      }
      if (!found) throw new HttpError(404, 'No wiki article for this word');
      return found;
    }, true],
    ['POST', /^\/api\/translate$/, async ({ body }) => {
      if (!translate) throw new HttpError(503, 'Translation is not set up on this server');
      try { return await translate(body.text); } catch (e) {
        if (e instanceof TranslateError) throw new HttpError(e.status, e.message);
        throw e;
      }
    }, true],
    // Audio for <audio> elements, which can't send a sign-in header; limited to dictionary words.
    // Which source a word's recording comes from (the server fetches and keeps it if needed; no audio is sent).
    ['GET', /^\/api\/pronounce-source\/(uk|us)\/([a-z-]{1,40})$/, async ({ params: [accent, word] }) => {
      if (!pronounce) throw new HttpError(503, 'Pronunciation is not set up on this server');
      try { return { src: (await pronounce(accent, word)).src || '' }; } catch (e) {
        if (e instanceof PronounceError) { if (e.status === 404) return { src: '' }; throw new HttpError(e.status, e.message); }
        throw e;
      }
    }, true],
    ['GET', /^\/api\/pronounce\/(uk|us)\/([a-z-]{1,40})$/, async ({ params: [accent, word] }) => {
      if (!pronounce) throw new HttpError(503, 'Pronunciation is not set up on this server');
      try {
        const { buf, type, src } = await pronounce(accent, word);
        // no-store: phones stream the recording each time instead of keeping it (the server keeps the copy).
        return { status: 200, body: buf, headers: { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Audio-Source': src || '' } };
      } catch (e) {
        if (e instanceof PronounceError) throw new HttpError(e.status, e.message);
        throw e;
      }
    }],
    ['GET', /^\/api\/commentaries\/([a-z0-9-]{1,40})\/([a-z0-9]{1,20})\/(\d{1,3})$/, async ({ me, params: [id, book, chapter] }) => {
      if (OWN_COMMENTARY.test(id)) { // one of the person's own: from what they added
        const c = stmt.myCommentary.get(id, me.id);
        if (!c) throw new HttpError(404, 'Commentary not found');
        const row = stmt.commentaryBook.get(id, book);
        const list = row ? (JSON.parse(row.data)[chapter] || []) : [];
        const out = ownCommentaryOut(c);
        const head = { commentary: { id, name: out.name, lang: out.lang, license: out.license, licenseUrl: null }, book, chapter: Number(chapter) };
        if (list.some(([, x]) => Array.isArray(x))) { // an index into the shelf book: where each comment is, shown from the book
          const byVerse = new Map();
          for (const [v, at] of list) byVerse.set(v, [...(byVerse.get(v) || []), ...at]);
          return { ...head, lib: out.lib, introductionAt: byVerse.get(0) || null,
            entries: [...byVerse].filter(([v]) => v > 0).sort((a, b) => a[0] - b[0]).map(([verse, at]) => ({ verse, at })) };
        }
        const intro = list.filter(([v]) => v === 0).map(([, t]) => t).join('\n\n');
        const byVerse = new Map();
        for (const [v, t] of list) if (v > 0) byVerse.set(v, byVerse.has(v) ? `${byVerse.get(v)}\n\n${t}` : t);
        return { ...head, introduction: intro || null, entries: [...byVerse].sort((a, b) => a[0] - b[0]).map(([verse, text]) => ({ verse, text })) };
      }
      if (!commentary) throw new HttpError(503, 'Commentaries are not set up on this server');
      try { return await commentary(id, book, Number(chapter)); } catch (e) {
        if (e instanceof CommentaryError) throw new HttpError(e.status, e.message);
        throw e;
      }
    }, true],

    ['POST', /^\/api\/register$/, ({ body, ip }) => {
      throttle(ip);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      if (!USERNAME_RE.test(username)) throw new HttpError(400, 'Username must be 3–20 letters, numbers or _');
      if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
      const displayName = cleanDisplayName(body.displayName);
      if (stmt.userByName.get(username)) throw new HttpError(409, 'That username is taken');
      const salt = crypto.randomBytes(16).toString('hex');
      const { lastInsertRowid } = stmt.insertUser.run(username, displayName, hashPassword(password, salt), salt, now());
      const id = Number(lastInsertRowid);
      return { status: 201, body: { token: createSession(id), user: meOut(stmt.meRow.get(id)) } };
    }],

    ['POST', /^\/api\/login$/, ({ body, ip }) => {
      throttle(ip);
      const u = stmt.userByName.get(String(body.username || '').trim());
      const ok = u && crypto.timingSafeEqual(
        Buffer.from(hashPassword(String(body.password || ''), u.salt), 'hex'), Buffer.from(u.pass_hash, 'hex'));
      if (!ok) throw new HttpError(401, 'Wrong username or password');
      return { token: createSession(u.id), user: meOut(u) };
    }],

    ['POST', /^\/api\/logout$/, ({ token }) => { if (token) stmt.deleteSession.run(sha256(token)); return { ok: true }; }],
    ['GET', /^\/api\/me$/, ({ me }) => ({ user: meOut(me) }), true],
    // The settings every new account and device starts from: the ones the app's owner (defaultSettingsFrom) keeps —
    // less their own Bibles and commentaries, which no one else has.
    ['GET', /^\/api\/default-settings$/, () => {
      const s = defaultSettingsFrom ? parseSettings(stmt.settingsOf.get(defaultSettingsFrom)?.settings) : null;
      if (!s) return { settings: null };
      for (const k of ['version', 'parallel', 'commentary']) if (typeof s[k] === 'string' && /^u/.test(s[k])) delete s[k];
      return { settings: s };
    }],
    // Change any of: displayName, commentaries. Fields left out stay as they are.
    // My profile photo (a picture I uploaded to chat; null takes it away).
    ['PUT', /^\/api\/me\/avatar$/, ({ me, body }) => {
      db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(avatarFile(body.file, me.id), me.id);
      return { user: meOut(stmt.meRow.get(me.id)) };
    }, true],
    // A group's photo (its owner sets it; null: back to its members' pictures).
    ['PUT', /^\/api\/groups\/(\d+)\/avatar$/, ({ me, params: [id], body }) => {
      const g = groupFor(me.id, id);
      if (!ownsGroup(g, me.id)) throw new HttpError(403, 'Only the group owner can change the group photo');
      db.prepare('UPDATE chat_groups SET avatar = ? WHERE id = ?').run(avatarFile(body.file, me.id), g.id);
      return { group: groupOut(stmt.group.get(g.id)) };
    }, true],
    ['PUT', /^\/api\/me$/, ({ me, body }) => {
      if ('displayName' in body) stmt.setDisplayName.run(cleanDisplayName(body.displayName), me.id);
      if ('commentaries' in body) stmt.setCommentaryPrefs.run(JSON.stringify(cleanCommentaryList(body.commentaries)), me.id);
      if ('settings' in body) stmt.setSettings.run(cleanSettings(body.settings), me.id);
      return { user: meOut(stmt.meRow.get(me.id)) };
    }, true],

    ['GET', /^\/api\/notes$/, ({ me, query }) => {
      const book = query.get('book');
      const rows = book ? stmt.myChapterNotes.all(me.id, book, Number(query.get('chapter'))) : stmt.myNotes.all(me.id);
      return { notes: rows.map(noteOut) };
    }, true],

    ['PUT', /^\/api\/notes\/([\w-]{8,64})$/, ({ me, body, params: [id] }) => {
      const existing = stmt.note.get(id);
      if (existing && existing.user_id !== me.id) throw new HttpError(404, 'Note not found');
      const n = validateNote(body, me);
      const createdAt = Number.isInteger(body.createdAt) ? Math.min(body.createdAt, now()) : now();
      stmt.upsertNote.run({ id, user_id: me.id, ...n, now: now() });
      if (!existing) db.prepare('UPDATE notes SET created_at = ? WHERE id = ?').run(createdAt, id);
      return { note: noteOut(stmt.note.get(id)) };
    }, true],

    ['DELETE', /^\/api\/notes\/([\w-]{8,64})$/, ({ me, params: [id] }) => {
      stmt.deleteNote.run(id, me.id);
      return { ok: true };
    }, true],

    /* ---------- Plan tab: reading plans (ready-made and one's own) ---------- */
    ['GET', /^\/api\/plans$/, ({ me }) => ({ plans: db.prepare('SELECT * FROM reading_plans WHERE user_id = ? ORDER BY finished_at IS NOT NULL, created_at DESC').all(me.id).map(planOut) }), true],
    ['POST', /^\/api\/plans$/, ({ me, body }) => {
      const p = cleanPlan(body, null);
      const id = Number(db.prepare('INSERT INTO reading_plans (user_id, template, title, start_day, total, items, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(me.id, p.template, p.title, p.startDay, p.total, p.items ? JSON.stringify(p.items) : null, now()).lastInsertRowid);
      return { status: 201, body: { plan: planOut(planOf(me.id, id)) } };
    }, true],
    ['PUT', /^\/api\/plans\/(\d+)$/, ({ me, params: [id], body }) => {
      const old = planOf(me.id, id);
      const p = cleanPlan({ ...planOut(old), ...body, template: old.template }, old);
      const before = new Set(JSON.parse(old.done));
      const done = Array.isArray(body.done) ? [...new Set(body.done.map(String))].slice(0, 2000) : [...before];
      const finished = done.length >= p.total && p.total > 0;
      db.prepare('UPDATE reading_plans SET title = ?, start_day = ?, total = ?, items = ?, done = ?, finished_at = ? WHERE id = ?')
        .run(p.title, p.startDay, p.total, p.items ? JSON.stringify(p.items) : null, JSON.stringify(done), finished ? old.finished_at || now() : null, old.id);
      // Friends see a day ticked off (one line per plan per day), and a plan finished.
      const fresh = done.filter((d) => !before.has(d));
      if (fresh.length) {
        const today = new Date().toISOString().slice(0, 10);
        db.prepare("DELETE FROM activity WHERE user_id = ? AND kind = 'plan_day' AND json_extract(data, '$.plan') = ? AND json_extract(data, '$.day') = ?").run(me.id, old.id, today);
        db.prepare("INSERT INTO activity (user_id, kind, data, created_at) VALUES (?, 'plan_day', ?, ?)").run(me.id, JSON.stringify({ plan: old.id, title: p.title, done: done.length, total: p.total, day: today, template: old.template }), now());
      }
      if (finished && !old.finished_at) db.prepare("INSERT INTO activity (user_id, kind, data, created_at) VALUES (?, 'plan_done', ?, ?)").run(me.id, JSON.stringify({ plan: old.id, title: p.title, total: p.total, template: old.template }), now());
      return { plan: planOut(planOf(me.id, id)) };
    }, true],
    ['DELETE', /^\/api\/plans\/(\d+)$/, ({ me, params: [id] }) => {
      const p = planOf(me.id, id);
      db.prepare('DELETE FROM reading_plans WHERE id = ?').run(p.id);
      db.prepare("DELETE FROM activity WHERE user_id = ? AND kind IN ('plan_day', 'plan_done') AND json_extract(data, '$.plan') = ?").run(me.id, p.id);
      return { ok: true };
    }, true],

    /* ---------- Moments (动态): friends' posts and activity ---------- */
    ['GET', /^\/api\/moments$/, ({ me, query }) => {
      const before = Number(query.get('before')) > 0 ? Number(query.get('before')) : Number.MAX_SAFE_INTEGER;
      const only = Number(query.get('user')) || 0; // (one person's: their page)
      const friends = friendIds(me.id), people = only ? (only === me.id || friends.has(only) ? [only] : []) : [me.id, ...friends];
      if (!people.length) return { items: [], more: false };
      const list = people.join(',');
      const N = 30;
      const posts = db.prepare(`SELECT p.*, u.username, u.display_name FROM posts p JOIN users u ON u.id = p.user_id
        WHERE p.user_id IN (${list}) AND p.deleted_at IS NULL AND (p.pending = 0 OR p.user_id = ?) AND p.created_at < ? ORDER BY p.created_at DESC LIMIT ${N}`).all(me.id, before);
      // Notes and highlights from friends who share their notes with me (and haven't turned their activity off).
      const notes = db.prepare(`SELECT n.*, u.username, u.display_name FROM notes n JOIN users u ON u.id = n.user_id
        JOIN shares s ON s.owner_id = n.user_id AND s.viewer_id = ? WHERE n.user_id IN (${list}) AND n.user_id != ? AND u.activity_on = 1
        AND n.created_at < ? ORDER BY n.created_at DESC LIMIT ${N}`).all(me.id, me.id, before);
      const acts = db.prepare(`SELECT a.*, u.username, u.display_name FROM activity a JOIN users u ON u.id = a.user_id
        WHERE a.user_id IN (${list}) AND (u.activity_on = 1 OR a.user_id = ?) AND a.created_at < ? ORDER BY a.created_at DESC LIMIT ${N}`).all(me.id, before);
      const who = (r) => userOut(r.user_id, r.username, r.display_name);
      const items = [
        ...posts.map((p) => postOut(p, me.id, friends)),
        ...notes.map((n) => ({ kind: 'note', id: `n${n.id}`, user: who(n), createdAt: n.created_at, ...reactionsOut(`n${n.id}`, n.user_id, me.id, friends),
          note: { book: n.book, chapter: n.chapter, verseStart: n.verse_start, verseEnd: n.verse_end, quote: n.quote, body: n.body, color: n.color, version: n.version } })),
        ...acts.map((a) => ({ kind: a.kind, id: `a${a.id}`, user: who(a), createdAt: a.created_at, data: JSON.parse(a.data), mine: a.user_id === me.id, ...reactionsOut(`a${a.id}`, a.user_id, me.id, friends) })),
      ].sort((a, b) => b.createdAt - a.createdAt);
      const more = posts.length === N || notes.length === N || acts.length === N;
      // (Cut where the first of the full lists runs out, so a page never skips anything.)
      const cutAt = Math.max(...[posts, notes, acts].filter((l) => l.length === N).map((l) => l[l.length - 1].created_at), 0);
      return { items: items.filter((x) => x.createdAt >= cutAt).slice(0, 60), more };
    }, true],
    ['POST', /^\/api\/moments$/, ({ me, body }) => {
      const text = messageText(body.body).slice(0, 5000);
      const ref = cleanRef(body.ref);
      const files = (Array.isArray(body.files) ? body.files : []).slice(0, 9).map((f) => {
        const out = cleanFile(f);
        if (!['image', 'video'].includes(out.kind)) throw new HttpError(400, 'Only photos and videos can be posted');
        return out;
      });
      // pending: pictures still to come (posted first, uploaded after: PUT …/files); friends see it once they're in.
      const pending = Number.isInteger(body.pending) ? Math.max(0, Math.min(9 - files.length, body.pending)) : 0;
      if (!text.trim() && !ref && !files.length && !pending) throw new HttpError(400, 'Write something or add a photo first');
      const id = Number(db.prepare('INSERT INTO posts (user_id, body, ref, files, created_at, pending) VALUES (?, ?, ?, ?, ?, ?)')
        .run(me.id, text, ref ? JSON.stringify(ref) : null, files.length ? JSON.stringify(files) : null, now(), pending).lastInsertRowid);
      return { status: 201, body: { post: postOut(postRow(id), me.id, friendIds(me.id)) } };
    }, true],
    // The pictures of a post sent first: added as they arrive (pending: how many are still to come; 0 shows it to friends,
    // with whatever it has — "post without them" sends 0 and no files).
    ['PUT', /^\/api\/moments\/(\d+)\/files$/, ({ me, params: [id], body }) => {
      const p = postRow(id);
      if (!p || p.deleted_at || p.user_id !== me.id) throw new HttpError(404, 'Post not found');
      const have = p.files ? JSON.parse(p.files) : [];
      const add = (Array.isArray(body.files) ? body.files : []).slice(0, 9 - have.length).map((f) => {
        const out = cleanFile(f);
        if (!['image', 'video'].includes(out.kind)) throw new HttpError(400, 'Only photos and videos can be posted');
        return out;
      }).filter((f) => !have.some((h) => h.id === f.id));
      const files = [...have, ...add];
      const pending = Number.isInteger(body.pending) ? Math.max(0, Math.min(9 - files.length, body.pending)) : 0;
      if (!pending && !files.length && !p.body.trim() && !p.ref) { // (nothing came and nothing else in it: it's gone)
        db.prepare('UPDATE posts SET deleted_at = ? WHERE id = ?').run(now(), p.id);
        return { post: null };
      }
      // (Shown to friends now: as new, from when its pictures arrived.)
      db.prepare('UPDATE posts SET files = ?, pending = ?, created_at = CASE WHEN ? = 0 AND pending > 0 THEN ? ELSE created_at END WHERE id = ?')
        .run(files.length ? JSON.stringify(files) : null, pending, pending, now(), p.id);
      return { post: postOut(postRow(p.id), me.id, friendIds(me.id)) };
    }, true],
    ['DELETE', /^\/api\/moments\/(\d+)$/, ({ me, params: [id] }) => {
      const p = postRow(id);
      if (!p || p.user_id !== me.id) throw new HttpError(404, 'Post not found');
      db.prepare('UPDATE posts SET deleted_at = ? WHERE id = ?').run(now(), p.id);
      return { ok: true };
    }, true],
    ['PUT', /^\/api\/moments\/(\d+)\/like$/, ({ me, params: [id], body }) => {
      const p = seePost(me.id, id);
      if (body.on === false) db.prepare('DELETE FROM post_likes WHERE post_id = ? AND user_id = ?').run(p.id, me.id);
      else db.prepare('INSERT OR IGNORE INTO post_likes (post_id, user_id, created_at) VALUES (?, ?, ?)').run(p.id, me.id, now());
      return { post: postOut(postRow(p.id), me.id, friendIds(me.id)) };
    }, true],
    ['POST', /^\/api\/moments\/(\d+)\/comments$/, ({ me, params: [id], body }) => {
      const p = seePost(me.id, id);
      const text = messageText(body.body).slice(0, 1000);
      if (!text.trim()) throw new HttpError(400, 'Write a comment first');
      const to = Number(body.replyTo) || null;
      db.prepare('INSERT INTO post_comments (post_id, user_id, body, reply_to, created_at) VALUES (?, ?, ?, ?, ?)').run(p.id, me.id, text, to && to !== me.id ? to : null, now());
      return { status: 201, body: { post: postOut(postRow(p.id), me.id, friendIds(me.id)) } };
    }, true],
    // Like and comment on a note or activity line in Moments (item: 'n…' or 'a…', as the feed gives its id).
    ['PUT', /^\/api\/moment-items\/([na][\w-]{1,64})\/like$/, ({ me, params: [item], body }) => {
      const it = seeItem(me.id, item);
      if (body.on === false) db.prepare('DELETE FROM item_likes WHERE item = ? AND user_id = ?').run(item, me.id);
      else db.prepare('INSERT OR IGNORE INTO item_likes (item, user_id, created_at, owner_id) VALUES (?, ?, ?, ?)').run(item, me.id, now(), it.owner);
      return { item, ...reactionsOut(item, it.owner, me.id, friendIds(me.id)) };
    }, true],
    ['POST', /^\/api\/moment-items\/([na][\w-]{1,64})\/comments$/, ({ me, params: [item], body }) => {
      const it = seeItem(me.id, item);
      const text = messageText(body.body).slice(0, 1000);
      if (!text.trim()) throw new HttpError(400, 'Write a comment first');
      const to = Number(body.replyTo) || null;
      db.prepare('INSERT INTO item_comments (item, owner_id, user_id, body, reply_to, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(item, it.owner, me.id, text, to && to !== me.id ? to : null, now());
      return { status: 201, body: { item, ...reactionsOut(item, it.owner, me.id, friendIds(me.id)) } };
    }, true],
    ['DELETE', /^\/api\/moment-item-comments\/(\d+)$/, ({ me, params: [id] }) => {
      const cm = db.prepare('SELECT * FROM item_comments WHERE id = ?').get(Number(id));
      if (!cm || (cm.user_id !== me.id && cm.owner_id !== me.id)) throw new HttpError(404, 'Comment not found');
      db.prepare('DELETE FROM item_comments WHERE id = ?').run(cm.id);
      return { item: cm.item, ...reactionsOut(cm.item, cm.owner_id, me.id, friendIds(me.id)) };
    }, true],
    ['DELETE', /^\/api\/moment-comments\/(\d+)$/, ({ me, params: [id] }) => {
      const cm = db.prepare('SELECT * FROM post_comments WHERE id = ?').get(Number(id));
      const p = cm && postRow(cm.post_id);
      if (!cm || !p || (cm.user_id !== me.id && p.user_id !== me.id)) throw new HttpError(404, 'Comment not found');
      db.prepare('DELETE FROM post_comments WHERE id = ?').run(cm.id);
      return { post: postOut(postRow(p.id), me.id, friendIds(me.id)) };
    }, true],
    // What's new since a time: friends' posts, and likes and comments on mine (the dot on the tab).
    ['GET', /^\/api\/moments\/news$/, ({ me, query }) => {
      const since = Number(query.get('since')) || 0;
      const friends = [...friendIds(me.id)];
      const posts = friends.length ? db.prepare(`SELECT COUNT(*) AS n FROM posts WHERE user_id IN (${friends.join(',')}) AND deleted_at IS NULL AND pending = 0 AND created_at > ?`).get(since).n : 0;
      const replies = db.prepare(`SELECT (SELECT COUNT(*) FROM post_likes l JOIN posts p ON p.id = l.post_id WHERE p.user_id = :me AND l.user_id != :me AND l.created_at > :since AND p.deleted_at IS NULL)
        + (SELECT COUNT(*) FROM post_comments c JOIN posts p ON p.id = c.post_id WHERE (p.user_id = :me OR c.reply_to = :me) AND c.user_id != :me AND c.created_at > :since AND p.deleted_at IS NULL)
        + (SELECT COUNT(*) FROM item_likes WHERE owner_id = :me AND user_id != :me AND created_at > :since)
        + (SELECT COUNT(*) FROM item_comments WHERE (owner_id = :me OR reply_to = :me) AND user_id != :me AND created_at > :since) AS n`).get({ me: me.id, since }).n;
      return { posts, replies };
    }, true],
    ['GET', /^\/api\/moments\/settings$/, ({ me }) => ({ activity: !!db.prepare('SELECT activity_on FROM users WHERE id = ?').get(me.id).activity_on }), true],
    ['PUT', /^\/api\/moments\/settings$/, ({ me, body }) => {
      if (typeof body.activity === 'boolean') db.prepare('UPDATE users SET activity_on = ? WHERE id = ?').run(body.activity ? 1 : 0, me.id);
      return { activity: !!db.prepare('SELECT activity_on FROM users WHERE id = ?').get(me.id).activity_on };
    }, true],

    ['GET', /^\/api\/friends$/, ({ me }) => friendsPayload(me.id), true],

    // Messages between friends: the conversation (the friend's messages are then marked read), and sending one.
    ['GET', /^\/api\/messages\/(\d+)$/, ({ me, params: [id], query }) => {
      const other = acceptedFriend(me.id, id), pref = prefOf(me.id, 'friend', other.id), args = pageArgs(query, pref);
      const rows = stmt.conversation.all({ me: me.id, other: other.id, ...args });
      // (?peek=1: the app keeping a copy on the phone for reading offline — not read yet)
      if (!query.get('before') && !query.get('peek')) {
        stmt.markRead.run(now(), other.id, me.id);
        if (pref.marked_unread) stmt.setMarkedUnread.run(0, me.id, 'friend', other.id);
      }
      const hidden = hiddenSet(me.id, 'dm');
      return { messages: rows.filter((m) => !hidden.has(m.id)).map((m) => messageOut(m, me.id)), more: rows.length === args.limit };
    }, true],
    ['POST', /^\/api\/messages\/(\d+)$/, ({ me, params: [id], body }) => {
      const other = acceptedFriend(me.id, id);
      const ref = cleanRef(body.ref), file = cleanFile(body.file), text = messageText(body.body) || (ref || file ? ' ' : '');
      if (!text) throw new HttpError(400, 'Write a message first');
      const at = now(), r = stmt.addMessage.run(me.id, other.id, text, at, ref ? JSON.stringify(ref) : null, file ? JSON.stringify(file) : null);
      return { status: 201, body: { message: { id: Number(r.lastInsertRowid), mine: true, body: text, createdAt: at, ...(ref ? { ref } : {}), ...(file ? { file } : {}) } } };
    }, true],

    // An app's short link (b23.tv, vm./vt.tiktok.com, tiktok.com/t/, v.douyin.com, fb.watch, facebook.com/share/v|r) → where it leads. Only those hosts are
    // asked, only their redirects are followed (to the same sites), and only the address is returned.
    ['GET', /^\/api\/video-link$/, async ({ query }) => {
      const SHORT = /^https:\/\/(b23\.tv|vm\.tiktok\.com|vt\.tiktok\.com|www\.tiktok\.com\/t|v\.douyin\.com|fb\.watch|www\.facebook\.com\/share\/[vrp]|t\.cn|xhslink\.com(\/[am])?)\/[\w-]{4,30}\/?$/;
      const DEST = PLATFORM_URL;
      let url = String(query.get('url') || (query.get('b23') ? `https://b23.tv/${query.get('b23')}` : ''));
      if (!SHORT.test(url)) throw new HttpError(400, 'Invalid link');
      if (videoLinks.has(url)) return { url: videoLinks.get(url) };
      const start = url;
      for (let i = 0; i < 4; i++) {
        let res;
        try { res = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' }, signal: AbortSignal.timeout(8000) }); }
        catch { throw new HttpError(503, "Couldn't open that link."); }
        const to = res.headers.get('location');
        if (!to) break;
        const next = new URL(to, url).href;
        if (!DEST.test(next)) throw new HttpError(404, 'Not a video link');
        url = next;
        if (!SHORT.test(url)) break;
      }
      if (url === start) throw new HttpError(404, 'Not a video link');
      const clean = url.split('#')[0];
      videoLinks.set(start, clean); if (videoLinks.size > 2000) videoLinks.delete(videoLinks.keys().next().value);
      return { url: clean };
    }, true],
    // A link card for a page on those platforms (profiles, channels, 动态, 小红书 notes, photo posts…): its title,
    // description, site name and picture, from the page's Open Graph tags. Redirects are followed only within the platforms.
    ['GET', /^\/api\/link-card$/, async ({ query }) => {
      let url = String(query.get('url') || '');
      if (url.length > 1000 || !(PLATFORM_URL.test(url) || await publicUrl(url))) throw new HttpError(400, 'Invalid link');
      if (linkCards.has(url)) return linkCards.get(url);
      const asked = url;
      // Wikipedia: the article's summary (title, opening sentences, picture) from its own API, in the page's language.
      const wm = url.match(/^https:\/\/([a-z-]{2,12})\.wikipedia\.org\/(wiki|zh-[a-z]{2,4})\/([^#?]+)/);
      if (wm) {
        let d = null;
        try {
          const r = await fetch(`https://${wm[1]}.wikipedia.org/api/rest_v1/page/summary/${wm[3]}`, { headers: { 'User-Agent': 'BibleStudyApp/1.0 (+https://github.com/Phenix2417/my-app)', ...(wm[2] !== 'wiki' ? { 'Accept-Language': wm[2] } : wm[1] === 'zh' ? { 'Accept-Language': 'zh-cn' } : {}) }, signal: AbortSignal.timeout(8000) });
          if (r.ok) d = await r.json();
        } catch { /* unreachable */ }
        if (!d?.title) throw new HttpError(404, 'No preview for this link');
        let image = null;
        const pic = d.thumbnail?.source;
        if (/^https:\/\/upload\.wikimedia\.org\//.test(pic || '')) { const key = sha256(pic).slice(0, 24); cardImages.set(key, { url: pic, referer: url }); image = `/api/card-image/${key}`; }
        const card = { title: d.title, text: String(d.extract || d.description || '').slice(0, 400), site: wm[1] === 'zh' ? '维基百科' : 'Wikipedia', image, url };
        linkCards.set(asked, card);
        return card;
      }
      const page = async (ua) => {
        let at = asked;
        for (let i = 0; i < 4; i++) {
          let res;
          try { res = await fetch(at, { redirect: 'manual', headers: { 'User-Agent': ua, Accept: 'text/html', 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' }, signal: AbortSignal.timeout(8000) }); } catch { return null; }
          const to = res.headers.get('location');
          if (to) { const next = new URL(to, at).href; if (!PLATFORM_URL.test(next) && !await publicUrl(next)) return null; at = next; continue; }
          if (!res.ok || !/html/.test(res.headers.get('content-type') || '')) return null;
          const reader = res.body.getReader(); let got = 0; const parts = [];
          while (got < 1_500_000) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; }
          reader.cancel().catch(() => {});
          return { html: Buffer.concat(parts.map((x) => Buffer.from(x))).toString('utf8'), at };
        }
        return null;
      };
      const meta = (html, names) => {
        for (const n of names) {
          const re = new RegExp(`<meta[^>]+(?:property|name)=["']${n}["'][^>]*content=["']([^"']*)["']|<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${n}["']`, 'i');
          const m = html.match(re); if (m) return (m[1] ?? m[2]).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
        }
        return '';
      };
      // Asked honestly as this app's link-preview fetcher; a site that doesn't share previews with it gets what can be
      // said honestly instead (below), else just the plain card.
      const UA = 'BibleStudyApp-LinkPreview/1.0 (+https://github.com/Phenix2417/my-app)';
      const instead = async () => {
        const card = titleFromLink(asked);
        if (!card) throw new HttpError(404, 'No preview for this link');
        linkCards.set(asked, card);
        return card;
      };
      const r = await reddit(asked, UA); // (Reddit: always from its API)
      if (r) { linkCards.set(asked, r); return r; }
      const got = await page(UA);
      if (!got) return instead();
      const { html, at } = got;
      const title = (meta(html, ['og:title', 'twitter:title']) || (html.match(/<title[^>]*>([^<]{1,300})/i) || [])[1] || '').replace(/&amp;/g, '&').trim();
      // A login or "security check" page instead of the post isn't worth a card.
      if (!title || (/^(知乎|zhihu|安全验证|登录|log ?in|sign ?in|access denied|robot check|just a moment)/i.test(title) && title.length < 20)) return instead();
      // Only the site's own name ("Amazon.com", "淘宝网") isn't a preview of the page either.
      const bare = (x) => String(x).toLowerCase().replace(/^www\./, '').replace(/\.(com|cn|net|org|us)$/, '').replace(/[\s:：|\-–—_.网]+/g, '');
      const domain = new URL(at).hostname.replace(/^([\w-]+\.)*(?=[\w-]+\.[a-z]+$)/, '');
      if (bare(title) === bare(domain) || bare(title) === bare(CARD_SITES[domain] || '') || /^amazon\.com\s*[:：]\s*online shopping/i.test(title)
        || /^(quora|reddit)\s*[-–—|:]/i.test(title)) return instead(); // (or its name and slogan: "Quora - A place to share knowledge…")
      let picture = meta(html, ['og:image', 'og:image:url', 'twitter:image', 'twitter:image:src']);
      if (picture.startsWith('//')) picture = `https:${picture}`;
      let image = null;
      let picHost = ''; try { picHost = new URL(picture).hostname; } catch { /* not an address */ }
      // Only ordinary public addresses (no IP literals or local names).
      if (/^https?:\/\//.test(picture) && /\.[a-z]{2,}$/i.test(picHost) && !/^(localhost|[\d.]+|\[.*\])$/i.test(picHost)) { const key = sha256(picture).slice(0, 24); cardImages.set(key, { url: picture, referer: at }); image = `/api/card-image/${key}`; }
      const card = { title: title.slice(0, 200), text: meta(html, ['og:description', 'twitter:description', 'description']).slice(0, 400),
        site: meta(html, ['og:site_name']) || new URL(at).hostname.replace(/^www\./, ''), image, url: at };
      linkCards.set(asked, card); if (linkCards.size > 2000) linkCards.delete(linkCards.keys().next().value);
      if (cardImages.size > 5000) cardImages.delete(cardImages.keys().next().value);
      return card;
    }, true],
    // A card's picture, passed through (only pictures that a card named; loaded by <img>, so no sign-in).
    ['GET', /^\/api\/card-image\/([0-9a-f]{24})$/, async ({ params: [key] }) => {
      const pic = cardImages.get(key);
      if (!pic) throw new HttpError(404, 'No picture');
      // (Only from public addresses, each redirect too: a page could name any address as its picture.)
      let res, at = pic.url;
      for (let i = 0; ; i++) {
        if (i > 3 || !await publicUrl(at)) throw new HttpError(404, 'No picture');
        try { res = await fetch(at, { redirect: 'manual', headers: { Referer: pic.referer, 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(10000) }); } catch { throw new HttpError(503, "Couldn't load the picture."); }
        const to = res.status >= 300 && res.status < 400 && res.headers.get('location');
        if (!to) break;
        at = new URL(to, at).href;
      }
      const type = res.headers.get('content-type') || '';
      if (!res.ok || !/^image\/(jpeg|png|gif|webp|avif)/.test(type)) throw new HttpError(404, 'No picture');
      const body = Buffer.from(await res.arrayBuffer());
      if (body.length > 8 * 1024 * 1024) throw new HttpError(413, 'Picture too large');
      return { status: 200, body, headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=86400' } };
    }, false],
    // A 微博 post as a card: author, text, a picture or video cover (pictures come through /api/weibo-image). From
    // m.weibo.cn's public post data; Weibo can't be shown in a frame. Kept for a while.
    ['GET', /^\/api\/weibo\/(\w{6,20}|1034:\d{6,25})$/, async ({ params: [id] }) => {
      if (weiboCards.has(id)) return weiboCards.get(id);
      const headers = { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', Referer: 'https://m.weibo.cn/', 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' };
      const get = async (url) => { try { const r = await fetch(url, { headers, signal: AbortSignal.timeout(8000) }); return r.ok ? await r.json() : null; } catch { return null; } };
      const img = (u) => (/^https?:\/\/[\w.-]+\.sinaimg\.cn\//.test(u || '') ? `/api/weibo-image?url=${encodeURIComponent(u.replace(/^http:/, 'https:'))}` : null);
      let card = null;
      if (/^1034:/.test(id)) {
        const d = await get(`https://h5.video.weibo.com/api/component?page=${encodeURIComponent(`/show/${id}`)}`);
        const v = d?.data?.Component_Play_Playinfo;
        if (v) card = { author: v.author || '', text: String(v.title || v.text || '').replace(/<[^>]+>/g, '').trim().slice(0, 500), picture: img(v.cover_image && (v.cover_image.startsWith('//') ? `https:${v.cover_image}` : v.cover_image)), video: true, url: `https://weibo.com/tv/show/${id}` };
      } else {
        const d = await get(`https://m.weibo.cn/statuses/show?id=${id}`);
        const p = d?.ok === 1 ? d.data : null;
        if (p) {
          const text = String(p.text || '').replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
          const video = p.page_info?.type === 'video';
          card = { author: p.user?.screen_name || '', avatar: img(p.user?.profile_image_url), text: text.slice(0, 500),
            picture: img(video ? p.page_info?.page_pic?.url : p.pics?.[0]?.large?.url || p.pics?.[0]?.url), pictures: (p.pics || []).length, video,
            url: `https://m.weibo.cn/status/${p.bid || p.id || id}` };
        }
      }
      if (!card) throw new HttpError(404, 'Weibo post not available');
      weiboCards.set(id, card); if (weiboCards.size > 1000) weiboCards.delete(weiboCards.keys().next().value);
      return card;
    }, true],
    // A 微博 picture (sinaimg.cn only), passed through with the Referer Weibo's image servers need.
    ['GET', /^\/api\/weibo-image$/, async ({ query }) => {
      const url = String(query.get('url') || '');
      if (!/^https:\/\/[\w.-]+\.sinaimg\.cn\/[\w./%-]+$/.test(url)) throw new HttpError(400, 'Invalid picture');
      let res;
      try { res = await fetch(url, { headers: { Referer: 'https://weibo.com/' }, signal: AbortSignal.timeout(10000) }); } catch { throw new HttpError(503, "Couldn't load the picture."); }
      const type = res.headers.get('content-type') || '';
      if (!res.ok || !/^image\/(jpeg|png|gif|webp)/.test(type)) throw new HttpError(404, 'No picture');
      const body = Buffer.from(await res.arrayBuffer());
      if (body.length > 8 * 1024 * 1024) throw new HttpError(413, 'Picture too large');
      return { status: 200, body, headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=86400' } };
    }, false], // loaded by <img>, which sends no sign-in; only sinaimg.cn pictures are passed through
    // A file to send in chat: the body is the file itself; name, type (the phone's guess) and, for recordings, duration
    // (seconds) come in the address. What it is comes from its first bytes.
    ['POST', /^\/api\/chat-files$/, async ({ me, req, query }) => {
      if (!chatFiles) throw new HttpError(503, 'Sending files is not set up on this server');
      const room = Math.min(MAX_CHAT_FILE_BYTES, MAX_CHAT_BYTES_PER_USER - stmt.chatBytes.get(me.id).total);
      if (room <= 0) throw new HttpError(413, "You've sent too many files. Delete some messages with files to make room.");
      const up = await chatFiles.receive(await takeUpload(me.id, query) || req, room).catch((e) => { if (e instanceof ChatFileError) throw new HttpError(e.status, e.message); throw e; });
      const { kind, type } = sniffChatFile(up.head, String(query.get('type') || ''));
      const name = cleanText(query.get('name'), 120).replace(/[\\/\u0000-\u001f]/g, '_') || 'file';
      const d = Number(query.get('duration'));
      const duration = (kind === 'audio' || kind === 'video') && d > 0 && d < 86400 ? Math.round(d * 10) / 10 : null;
      stmt.addChatFile.run(up.id, me.id, name, type, kind, up.size, duration, now(), up.sha256);
      if (type === 'application/epub+zip' || type === 'application/x-mobipocket-ebook') stmt.setChatFileMeta.run(bookMeta(me.id, { title: query.get('title'), author: query.get('author'), cover: query.get('cover'), bible: query.get('bible') ?? undefined }), up.id);
      return { status: 201, body: { file: fileOut(stmt.chatFile.get(up.id)) } };
    }, true, { raw: true }],
    // Sending a file this person already has on the server (sent before, or on their shelf): the new chat file is the
    // same stored copy, so nothing is uploaded again. Only their own files are looked at (so this can't be used to
    // find out what anyone else has uploaded). 404: not found, upload it.
    ['POST', /^\/api\/chat-files\/same$/, async ({ me, body, query }) => {
      if (!chatFiles) throw new HttpError(503, 'Sending files is not set up on this server');
      const sha = String(body.sha256 || ''), size = Number(body.size);
      if (!/^[0-9a-f]{64}$/.test(sha) || !Number.isInteger(size)) throw new HttpError(400, 'Invalid file');
      const own = stmt.myChatFileBySha.get(me.id, sha, size);
      let from = own && (await chatFiles.read(own.id))?.file;
      if (!from && library) { const bk = stmt.myBookBySha.get(me.id, sha, size); from = bk && (await library.read(me.id, bk.id))?.file; }
      if (!from) throw new HttpError(404, 'Not on the server yet');
      const { id, head } = await chatFiles.linkFrom(from);
      const { kind, type } = sniffChatFile(head, String(query.get('type') || ''));
      const name = cleanText(query.get('name'), 120).replace(/[\\/\u0000-\u001f]/g, '_') || 'file';
      const d = Number(query.get('duration'));
      const duration = (kind === 'audio' || kind === 'video') && d > 0 && d < 86400 ? Math.round(d * 10) / 10 : null;
      stmt.addChatFile.run(id, me.id, name, type, kind, size, duration, now(), sha);
      if (type === 'application/epub+zip' || type === 'application/x-mobipocket-ebook') stmt.setChatFileMeta.run(bookMeta(me.id, { title: query.get('title'), author: query.get('author'), cover: query.get('cover'), bible: query.get('bible') ?? undefined }), id);
      return { status: 201, body: { file: fileOut(stmt.chatFile.get(id)), same: true } };
    }, true],
    // A book sent before its details were read (title, author, cover): the person who sent it fills them in.
    ['PUT', /^\/api\/chat-files\/([0-9a-f]{32})\/book$/, ({ me, params: [id], body }) => {
      const f = stmt.chatFile.get(id);
      if (!f || f.user_id !== me.id) throw new HttpError(404, 'File not found');
      stmt.setChatFileMeta.run(bookMeta(me.id, body), id);
      return { status: 200, body: { file: fileOut(stmt.chatFile.get(id)) } }; // (a bare { file } would be taken as a file to stream)
    }, true],
    // A chat file, by its id (shown by <img>/<video>/<audio>, which send no sign-in). Pictures, videos and sound play in
    // the page; anything else is only ever downloaded. Ranges are served, so videos can seek (and play at all on iPhones).
    ['GET', /^\/api\/chat-file\/([0-9a-f]{32})$/, async ({ params: [id] }) => {
      const f = stmt.chatFile.get(id), disk = f && chatFiles && await chatFiles.read(id);
      if (!disk) throw new HttpError(404, 'File not found');
      // (A picture or video in a Moments post is kept as long as the post is.)
      if (!chatFileAlive(f) && !db.prepare(`SELECT 1 FROM posts p, json_each(p.files) j WHERE p.files IS NOT NULL AND p.deleted_at IS NULL AND json_extract(j.value, '$.id') = ? LIMIT 1`).get(f.id)
        && !db.prepare('SELECT 1 FROM users WHERE avatar = ? UNION SELECT 1 FROM chat_groups WHERE avatar = ? LIMIT 1').get(f.id, f.id)) throw new HttpError(404, 'This file has expired');
      const show = f.kind !== 'file';
      return { file: disk.file, size: disk.size, ranges: true, headers: { 'Content-Type': f.type, 'Cache-Control': 'private, max-age=31536000, immutable',
        'Content-Disposition': `${show ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
        'Content-Security-Policy': "sandbox; default-src 'none'" } };
    }, false],
    // Edit or delete a message you sent (in a private chat: kind 'dm'; in a group: 'group'). A deleted message stays
    // in the conversation as "deleted"; an edited one is marked "edited".
    ['PUT', /^\/api\/(dm|group)-messages\/(\d+)$/, ({ me, params: [kind, id], body }) => {
      const m = ownMessage(kind, id, me.id);
      if (m.deleted_at) throw new HttpError(400, 'That message was deleted');
      const text = messageText(body.body);
      if (!text && !m.ref && !m.file) throw new HttpError(400, 'Write a message first');
      const at = now();
      (kind === 'dm' ? stmt.editMessage : stmt.editGroupMessage).run(text || ' ', at, m.id);
      return { message: messageOut({ ...m, body: text || ' ', edited_at: at }, me.id) };
    }, true],
    ['DELETE', /^\/api\/(dm|group)-messages\/(\d+)$/, ({ me, params: [kind, id] }) => {
      const m = ownMessage(kind, id, me.id);
      (kind === 'dm' ? stmt.deleteMessage : stmt.deleteGroupMessage).run(now(), m.id);
      return { ok: true };
    }, true],
    // All conversations, newest first: friends (private chats) and groups, with the last message and unread count.
    ['GET', /^\/api\/chats$/, ({ me }) => {
      const f = friendsPayload(me.id);
      const preview = (m) => (m ? { body: m.deleted_at ? '' : m.body, deleted: !!m.deleted_at, verse: m.ref && !m.deleted_at ? JSON.parse(m.ref) : null,
        file: m.file && !m.deleted_at ? (({ kind, name, duration }) => ({ kind, name, duration }))(JSON.parse(m.file)) : null, mine: m.from_id === me.id, at: m.created_at,
        from: m.username && m.from_id !== me.id ? userOut(m.from_id, m.username, m.display_name) : null } : null);
      const prefs = new Map(stmt.myPrefs.all(me.id).map((p) => [`${p.kind}-${p.chat_id}`, p]));
      // (A cleared chat leaves the list until a newer message comes.)
      // (undefined: hidden; null: shown with no messages yet — a new group, a friend not written to.)
      const shown = (p, m) => (!p?.hidden_before ? m || null : m && m.id > p.hidden_before ? m : undefined);
      const extra = (p) => ({ pinned: !!p?.pinned_at, pinnedAt: p?.pinned_at || 0, muted: !!p?.muted, markedUnread: !!p?.marked_unread });
      const chats = [
        ...f.friends.map((u) => {
          const p = prefs.get(`friend-${u.id}`), m = shown(p, stmt.lastMessage.get({ me: me.id, other: u.id }));
          return m === undefined ? null : { kind: 'friend', id: u.id, user: u, name: u.displayName, unread: u.unread, last: preview(m), ...extra(p) };
        }),
        ...stmt.myGroups.all({ me: me.id }).map((g) => {
          const p = prefs.get(`group-${g.id}`), m = shown(p, stmt.lastGroupMessage.get(g.id));
          // (Its photo, else WeChat's picture of its members: the first nine's photos or letters.)
          return m === undefined ? null : { kind: 'group', id: g.id, name: g.name, members: g.member_count, unread: g.unread,
            ...(g.avatar ? { avatar: g.avatar } : { faces: stmt.members.all(g.id).slice(0, 9).map((u) => ({ name: u.display_name || u.username, ...(avatarOf(u.id) ? { avatar: avatarOf(u.id) } : {}) })) }),
            last: preview(m), createdAt: g.created_at, ...extra(p),
            ...(g.unread && stmt.mentionedSince.get({ group: g.id, after: g.last_read, me: me.id }) ? { mentioned: true } : {}) };
        }),
      ].filter(Boolean).sort((a, b) => (b.pinnedAt - a.pinnedAt) || ((b.last?.at || b.createdAt || 0) - (a.last?.at || a.createdAt || 0)));
      return { chats, incoming: f.incoming, outgoing: f.outgoing };
    }, true],

    // Group chats: create (with friends), see, rename, add members, leave; read and send messages.
    ['POST', /^\/api\/groups$/, ({ me, body }) => {
      const name = cleanText(body.name, 40);
      if (!name) throw new HttpError(400, 'Please give the group a name');
      const ids = [...new Set((Array.isArray(body.members) ? body.members : []).map(Number))].filter((id) => id !== me.id).slice(0, 200);
      for (const id of ids) acceptedFriend(me.id, id);
      const at = now(), gid = Number(stmt.addGroup.run(name, me.id, at).lastInsertRowid);
      for (const id of [me.id, ...ids]) stmt.addMember.run(gid, id, at, gid);
      return { status: 201, body: { group: groupOut(stmt.group.get(gid)) } };
    }, true],
    ['GET', /^\/api\/groups\/(\d+)$/, ({ me, params: [id] }) => ({ group: groupOut(groupFor(me.id, id)) }), true],
    ['PUT', /^\/api\/groups\/(\d+)$/, ({ me, params: [id], body }) => {
      const g = groupFor(me.id, id), name = cleanText(body.name, 40);
      if (!name) throw new HttpError(400, 'Please give the group a name');
      stmt.renameGroup.run(name, g.id);
      return { group: groupOut(stmt.group.get(g.id)) };
    }, true],
    ['POST', /^\/api\/groups\/(\d+)\/members$/, ({ me, params: [id], body }) => {
      const g = groupFor(me.id, id);
      for (const uid of (Array.isArray(body.members) ? body.members : []).map(Number).slice(0, 200)) { acceptedFriend(me.id, uid); stmt.addMember.run(g.id, uid, now(), g.id); }
      return { group: groupOut(g) };
    }, true],
    ['DELETE', /^\/api\/groups\/(\d+)\/members\/me$/, ({ me, params: [id] }) => {
      const g = groupFor(me.id, id);
      stmt.removeMember.run(g.id, me.id);
      stmt.deleteGroupIfEmpty.run(g.id, g.id);
      return { ok: true };
    }, true],
    ['GET', /^\/api\/groups\/(\d+)\/messages$/, ({ me, params: [id], query }) => {
      const g = groupFor(me.id, id), pref = prefOf(me.id, 'group', g.id), args = pageArgs(query, pref);
      const rows = stmt.groupMessages.all({ group: g.id, ...args });
      if (!query.get('before') && !query.get('peek')) {
        if (rows.length) stmt.markGroupRead.run(rows[rows.length - 1].id, g.id, me.id);
        if (pref.marked_unread) stmt.setMarkedUnread.run(0, me.id, 'group', g.id);
      }
      const hidden = hiddenSet(me.id, 'group');
      return { messages: rows.filter((m) => !hidden.has(m.id)).map((m) => messageOut(m, me.id)), more: rows.length === args.limit };
    }, true],
    ['POST', /^\/api\/groups\/(\d+)\/messages$/, ({ me, params: [id], body }) => {
      const g = groupFor(me.id, id);
      const ref = cleanRef(body.ref), file = cleanFile(body.file), text = messageText(body.body) || (ref || file ? ' ' : '');
      if (!text) throw new HttpError(400, 'Write a message first');
      // @mentions: members of this group (not oneself), or "all" (@所有人 / @everyone).
      const ids = new Set(stmt.members.all(g.id).map((u) => u.id));
      const raw = Array.isArray(body.mentions) ? body.mentions.slice(0, 200) : [];
      const mentions = raw.includes('all') ? ['all'] : [...new Set(raw.map(Number))].filter((u) => ids.has(u) && u !== me.id);
      const at = now(), mid = Number(stmt.addGroupMessage.run(g.id, me.id, text, ref ? JSON.stringify(ref) : null, at, file ? JSON.stringify(file) : null, mentions.length ? JSON.stringify(mentions) : null).lastInsertRowid);
      stmt.markGroupRead.run(mid, g.id, me.id);
      return { status: 201, body: { message: { id: mid, mine: true, body: text, createdAt: at, ...(ref ? { ref } : {}), ...(file ? { file } : {}), ...(mentions.length ? { mentions } : {}) } } };
    }, true],
    // The group's owner removes someone from it.
    ['DELETE', /^\/api\/groups\/(\d+)\/members\/(\d+)$/, ({ me, params: [id, uid] }) => {
      const g = groupFor(me.id, id);
      if (!ownsGroup(g, me.id)) throw new HttpError(403, 'Only the group owner can remove members');
      if (Number(uid) === me.id) throw new HttpError(400, 'Use Leave group to leave');
      stmt.removeMember.run(g.id, Number(uid));
      return { group: groupOut(stmt.group.get(g.id)) };
    }, true],
    // The group notice (群公告): set by the owner; an empty one removes it.
    ['PUT', /^\/api\/groups\/(\d+)\/notice$/, ({ me, params: [id], body }) => {
      const g = groupFor(me.id, id);
      if (!ownsGroup(g, me.id)) throw new HttpError(403, 'Only the group owner can change the notice');
      const notice = messageText(body.notice).slice(0, 1000);
      stmt.setNotice.run(notice, notice ? now() : null, g.id);
      return { group: groupOut(stmt.group.get(g.id)) };
    }, true],

    // A person's own settings for a chat: pinned to the top, muted (no notifications, no count on the tab), marked
    // unread; and clearing it (its messages hidden for them; it leaves their list until a new message comes).
    ['PUT', /^\/api\/chat-prefs\/(friend|group)\/(\d+)$/, ({ me, params: [kind, id], body }) => {
      const cid = kind === 'group' ? groupFor(me.id, id).id : acceptedFriend(me.id, id).id;
      stmt.ensurePref.run(me.id, kind, cid);
      if (typeof body.pinned === 'boolean') stmt.setPinned.run(body.pinned ? now() : null, me.id, kind, cid);
      if (typeof body.muted === 'boolean') stmt.setMuted.run(body.muted ? 1 : 0, me.id, kind, cid);
      if (typeof body.unread === 'boolean') {
        stmt.setMarkedUnread.run(body.unread ? 1 : 0, me.id, kind, cid);
        if (!body.unread) { // (marked read: everything in it is read)
          if (kind === 'group') stmt.markGroupRead.run(stmt.lastGroupId.get(cid).id, cid, me.id);
          else stmt.markRead.run(now(), cid, me.id);
        }
      }
      const p = prefOf(me.id, kind, cid);
      return { pinned: !!p.pinned_at, muted: !!p.muted, markedUnread: !!p.marked_unread };
    }, true],
    ['POST', /^\/api\/chat-prefs\/(friend|group)\/(\d+)\/clear$/, ({ me, params: [kind, id] }) => {
      const cid = kind === 'group' ? groupFor(me.id, id).id : acceptedFriend(me.id, id).id;
      stmt.ensurePref.run(me.id, kind, cid);
      const last = kind === 'group' ? stmt.lastGroupId.get(cid).id : stmt.lastDmId.get({ me: me.id, other: cid }).id;
      stmt.setHiddenBefore.run(last, me.id, kind, cid);
      if (kind === 'group') stmt.markGroupRead.run(last, cid, me.id); else stmt.markRead.run(now(), cid, me.id);
      return { ok: true };
    }, true],
    // Delete a message for oneself only (anyone's message, in a chat one is in).
    ['POST', /^\/api\/(dm|group)-messages\/(\d+)\/hide$/, ({ me, params: [kind, id] }) => {
      const m = (kind === 'dm' ? stmt.messageById : stmt.groupMessageById).get(Number(id));
      const mine = m && (kind === 'dm' ? m.from_id === me.id || m.to_id === me.id : !!stmt.member.get(m.group_id, me.id));
      if (!mine) throw new HttpError(404, 'Message not found');
      stmt.hideMessage.run(me.id, kind, m.id);
      return { ok: true };
    }, true],
    // Search chat history (all chats, or one: ?chat=friend-3 / group-5), newest first.
    ['GET', /^\/api\/chat-search$/, ({ me, query }) => {
      const words = cleanText(query.get('q'), 100);
      if (!words) return { results: [] };
      const only = /^(friend|group)-(\d+)$/.exec(query.get('chat') || '');
      const like = `%${words.replace(/[\\%_]/g, (x) => `\\${x}`)}%`;
      const results = [];
      const friends = new Map(friendsPayload(me.id).friends.map((u) => [u.id, u]));
      if (!only || only[1] === 'friend') {
        const hidden = hiddenSet(me.id, 'dm');
        for (const m of stmt.searchDms.all({ me: me.id, q: like })) {
          const other = m.from_id === me.id ? m.to_id : m.from_id, u = friends.get(other);
          if (!u || (only && Number(only[2]) !== other) || hidden.has(m.id) || m.id <= prefOf(me.id, 'friend', other).hidden_before) continue;
          results.push({ chat: { kind: 'friend', id: other, name: u.displayName }, message: { ...messageOut(m, me.id), ...(m.from_id !== me.id ? { from: userOut(u.id, u.username, u.displayName) } : {}) } });
        }
      }
      if (!only || only[1] === 'group') {
        const hidden = hiddenSet(me.id, 'group'), names = new Map();
        for (const m of stmt.searchGroups.all({ me: me.id, q: like })) {
          if ((only && Number(only[2]) !== m.group_id) || hidden.has(m.id) || m.id <= prefOf(me.id, 'group', m.group_id).hidden_before) continue;
          if (!names.has(m.group_id)) names.set(m.group_id, stmt.group.get(m.group_id)?.name || '');
          results.push({ chat: { kind: 'group', id: m.group_id, name: names.get(m.group_id) }, message: messageOut(m, me.id) });
        }
      }
      results.sort((a, b) => b.message.createdAt - a.message.createdAt);
      return { results: results.slice(0, 100) };
    }, true],

    ['POST', /^\/api\/friends\/requests$/, ({ me, body }) => {
      const other = stmt.userByName.get(String(body.username || '').trim().replace(/^@/, ''));
      if (!other) throw new HttpError(404, 'No one has that username');
      if (other.id === me.id) throw new HttpError(400, "That's you!");
      const [a, b] = pair(me.id, other.id);
      const f = stmt.friendship.get(a, b);
      if (!f) stmt.insertFriendship.run(a, b, me.id, now());
      else if (f.status === 'pending' && f.requested_by !== me.id) stmt.acceptFriendship.run(a, b); // they asked first
      return friendsPayload(me.id);
    }, true],

    ['POST', /^\/api\/friends\/(\d+)\/accept$/, ({ me, params: [id] }) => {
      const other = otherUser(id);
      const [a, b] = pair(me.id, other.id);
      const f = stmt.friendship.get(a, b);
      if (!f || f.status !== 'pending' || f.requested_by === me.id) throw new HttpError(404, 'No request to accept');
      stmt.acceptFriendship.run(a, b);
      return friendsPayload(me.id);
    }, true],

    // Decline a request, cancel your own request, or remove a friend.
    ['DELETE', /^\/api\/friends\/(\d+)$/, ({ me, params: [id] }) => {
      const other = otherUser(id);
      const [a, b] = pair(me.id, other.id);
      stmt.deleteFriendship.run(a, b);
      stmt.unshare.run(me.id, other.id);
      stmt.unshare.run(other.id, me.id);
      return friendsPayload(me.id);
    }, true],

    ['PUT', /^\/api\/friends\/(\d+)\/sharing$/, ({ me, body, params: [id] }) => {
      const other = otherUser(id);
      const f = stmt.friendship.get(...pair(me.id, other.id));
      if (!f || f.status !== 'accepted') throw new HttpError(404, 'You are not friends with this person');
      if (body.enabled) stmt.share.run(me.id, other.id); else stmt.unshare.run(me.id, other.id);
      return friendsPayload(me.id);
    }, true],

    ['GET', /^\/api\/friends\/notes$/, ({ me, query }) => {
      const book = query.get('book');
      if (book && !BOOK_IDS.has(book)) throw new HttpError(400, 'Unknown book');
      const rows = stmt.friendNotes.all({ viewer: me.id, book: book || null, chapter: book ? Number(query.get('chapter')) : null });
      // A note made in a friend's own imported Bible: someone who has that Bible too (imported from the same ebook, or a
      // version with the same short name and language) sees it in their copy; anyone else sees it labelled with its name.
      const mine = stmt.myVersions.all(me.id), owners = new Map();
      const visible = [];
      // A version as the viewer knows it: built in; their copy of the friend's own Bible; or the friend's, named.
      const place = (id) => {
        if (!/^u/.test(id || '')) return { id };
        if (!owners.has(id)) owners.set(id, stmt.versionById.get(id));
        const theirs = owners.get(id);
        const match = theirs && mine.find((v) => v.lang === theirs.lang && ((theirs.source_sha && v.source_sha === theirs.source_sha) || v.short === theirs.short));
        return match ? { id: match.id } : { id, label: theirs?.short || 'Bible' };
      };
      for (const n of rows) {
        const main = place(n.version), alt = n.alt_version ? place(n.alt_version) : null;
        visible.push({ ...n, version: main.id, ...(main.label ? { version_label: main.label } : {}),
          ...(alt ? { alt_version: alt.id, ...(alt.label ? { alt_label: alt.label } : {}) } : {}) });
      }
      return { notes: visible.map(noteOut) };
    }, true],
    // Friends' notes in shelf books: ?lib= one of this person's books (on friends' copies of the same file), else all of
    // them — each with its book (title, author) and, when this person has that book too, their own copy's id (lib).
    ['GET', /^\/api\/friends\/library-notes$/, async ({ me, query }) => {
      let sha = null;
      if (query.get('lib')) {
        const b = myBook(me, query.get('lib'));
        sha = b.sha256 || (library && await library.fingerprint(me.id, b.id).catch(() => null));
        if (!sha) return { notes: [] };
        if (!b.sha256) stmt.setLibrarySha.run(sha, b.id);
      }
      const mine = new Map(stmt.myBooksSha.all(me.id).map((b) => [b.sha256, b.id]));
      return { notes: stmt.friendLibraryNotes.all({ viewer: me.id, sha }).map((n) => ({ ...libraryNoteOut(n), lib: mine.get(n.sha) || null,
        libBook: { title: n.book_title, author: n.book_author, format: n.book_format, sha256: n.sha }, author: userOut(n.user_id, n.username, n.display_name) })) };
    }, true],
  ];

  async function readJson(req) {
    if (req.method === 'GET' || req.method === 'HEAD') return {};
    let size = 0;
    const chunks = [];
    for await (const c of req) {
      size += c.length;
      if (size > MAX_BODY) throw new HttpError(413, 'Request too large');
      chunks.push(c);
    }
    if (!size) return {};
    try {
      const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      return v && typeof v === 'object' ? v : {};
    } catch { throw new HttpError(400, 'Invalid JSON'); }
  }

  // Text (JSON, scripts, styles, pages) goes compressed when the browser takes it: brotli, else gzip. (precompressed: the
  // static files' own, made once.)
  const TEXTY = /json|javascript|css|html|svg|text|xml|webmanifest/;
  function encodingFor(req) {
    const a = String(req?.headers?.['accept-encoding'] || '');
    return /\bbr\b/.test(a) ? 'br' : /\bgzip\b/.test(a) ? 'gzip' : null;
  }
  function send(res, status, body, headers = {}, precompressed = null) {
    let data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
    const all = {
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...(typeof body === 'object' && !Buffer.isBuffer(body) ? { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' } : {}),
      ...headers,
    };
    const enc = encodingFor(res.req);
    if (enc && status === 200 && TEXTY.test(all['Content-Type'] || '') && Buffer.byteLength(data) > 1024) {
      data = precompressed?.[enc] || (enc === 'br'
        ? zlib.brotliCompressSync(data, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } })
        : zlib.gzipSync(data, { level: 6 }));
      all['Content-Encoding'] = enc;
      all.Vary = 'Accept-Encoding';
    }
    res.writeHead(status, all);
    res.end(res.req?.method === 'HEAD' ? undefined : data);
  }

  // The app (the Expo app's web build, mobile/dist) is at /; the old web app (public/) is kept at /web/. The data both
  // use (public/bible, dict, wikt, wordnet, vendor, theology.json…) is served at / too, after the app's own files.
  // Without a build (mobile/dist/index.html missing, e.g. tests), public/ is served at / as before.
  const hasApp = () => !!appDir && fs.existsSync(path.join(appDir, 'index.html'));
  function serveStatic(req, res, pathname) {
    let rel;
    try { rel = decodeURIComponent(pathname); } catch { return send(res, 404, { error: 'Not found' }); }
    const page = (r) => r === '/' || !path.extname(r);
    if (rel === '/web') {
      res.writeHead(301, { Location: '/web/' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '') });
      return res.end();
    }
    // (The app used to be at /app while it was being built: that address is gone.)
    if (rel === '/app' || rel.startsWith('/app/')) return send(res, 404, { error: 'Not found' });
    let tries; // [dir, rel] in order: the first that exists is sent
    if (rel.startsWith('/web/')) { const r = rel.slice(4); tries = [[publicDir, page(r) ? '/index.html' : r]]; }
    else if (hasApp()) tries = page(rel) ? [[appDir, '/index.html']] : [[appDir, rel], [publicDir, rel]];
    else tries = [[publicDir, page(rel) ? '/index.html' : rel]];
    tries = tries.filter(([d]) => d);
    const next = () => {
      const t = tries.shift();
      if (!t) return send(res, 404, { error: 'Not found' });
      const [dir, r] = t;
      const file = path.resolve(dir, '.' + r);
      if (!file.startsWith(path.resolve(dir) + path.sep)) return send(res, 404, { error: 'Not found' });
      fs.stat(file, (err, st) => (err || !st.isFile() ? next() : sendStatic(req, res, dir, r, file, st)));
    };
    next();
  }
  function sendStatic(req, res, dir, rel, file, st) {
    {
      const ext = path.extname(file);
      const headers = {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': dir === appDir && rel.startsWith('/_expo/static/') ? 'public, max-age=31536000, immutable' : rel.startsWith('/bible/') ? 'public, max-age=604800' : 'no-cache',
        ...(ext === '.html' ? {
          'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-src https://www.youtube-nocookie.com https://player.vimeo.com https://player.bilibili.com https://platform.twitter.com https://www.instagram.com https://www.tiktok.com https://open.douyin.com https://www.facebook.com https://open.spotify.com https://w.soundcloud.com https://www.dailymotion.com https://www.mixcloud.com https://player.twitch.tv https://clips.twitch.tv https://embed.music.apple.com https://player.kick.com; base-uri 'none'; frame-ancestors 'none'",
        } : {}),
      };
      // Kept in memory with its ETag (and compressed copies of text, at their smallest), until the file changes:
      // a browser that has it already gets a short "not modified" instead of the whole file again.
      let hit = staticCache.get(file);
      const load = hit && hit.mtime === st.mtimeMs && hit.size === st.size ? Promise.resolve(hit) : fs.promises.readFile(file).then((data) => {
        hit = { mtime: st.mtimeMs, size: st.size, data, etag: `"${crypto.createHash('sha1').update(data).digest('base64url')}"` };
        if (TEXTY.test(headers['Content-Type']) && data.length > 1024) {
          hit.br = zlib.brotliCompressSync(data, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.length } });
          hit.gzip = zlib.gzipSync(data, { level: 9 });
        }
        if (data.length < 8 * 1024 * 1024) staticCache.set(file, hit);
        return hit;
      });
      load.then((f) => {
        headers.ETag = f.etag;
        if (String(req.headers['if-none-match'] || '').split(/\s*,\s*/).includes(f.etag)) {
          res.writeHead(304, { ETag: f.etag, 'Cache-Control': headers['Cache-Control'], Vary: 'Accept-Encoding' });
          return res.end();
        }
        send(res, 200, f.data, headers, f.br ? { br: f.br, gzip: f.gzip } : null);
      }, () => send(res, 404, { error: 'Not found' }));
    }
  }
  const staticCache = new Map();

  return Object.assign(async function handler(req, res) {
    const url = new URL(req.url, 'http://x');
    try {
      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed' });
        return serveStatic(req, res, url.pathname);
      }
      const route = routes.find(([m, re]) => m === req.method && re.test(url.pathname));
      if (!route) throw new HttpError(404, 'Not found');
      const [, re, fn, needsAuth, opts] = route;
      const auth = req.headers.authorization || '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
      const me = token ? stmt.sessionUser.get(sha256(token)) : null;
      if (needsAuth && !me) throw new HttpError(401, 'Please sign in again');
      const body = opts?.raw ? {} : await readJson(req); // raw routes stream the request themselves
      const result = await fn({
        me, token, body, req, query: url.searchParams, params: url.pathname.match(re).slice(1),
        // The proxy appends the real client address last; earlier entries can be forged by the client.
        ip: (trustProxy && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress,
      });
      if (result && result.status && result.body) return send(res, result.status, result.body, result.headers);
      if (result && result.file) { // a file from disk, streamed (a part of it, when asked for a range)
        const base = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...(result.ranges ? { 'Accept-Ranges': 'bytes' } : {}), ...result.headers };
        const r = result.ranges && /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
        if (r && (r[1] || r[2])) {
          const size = result.size;
          let start = r[1] ? Number(r[1]) : Math.max(0, size - Number(r[2])), end = r[1] && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
          if (start >= size || start > end) { res.writeHead(416, { ...base, 'Content-Range': `bytes */${size}` }); return res.end(); }
          res.writeHead(206, { ...base, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
          if (req.method === 'HEAD') return res.end();
          return fs.createReadStream(result.file, { start, end }).on('error', () => res.destroy()).pipe(res);
        }
        res.writeHead(200, { ...base, 'Content-Length': result.size });
        return fs.createReadStream(result.file).on('error', () => res.destroy()).pipe(res);
      }
      return send(res, 200, result);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      console.error(e);
      return send(res, 500, { error: 'Something went wrong' });
    }
  }, { purgeChatFiles, sweepOrphans });
}

// Strong's dictionaries (Open Scriptures' edition, CC BY-SA; server/data/LICENSE-strongs), read the first time asked for.
let strongsCache = null;
const strongsData = () => (strongsCache ||= JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL('./data/strongs.json.gz', import.meta.url))).toString('utf8')));
// Which Greek or Hebrew words the KJV renders with an English word: from each entry's list of KJV renderings
// ("because, how, (so) that, to, when"). A word that is a whole rendering by itself counts most.
let strongsIndex = null;
const STRONGS_SKIP = new Set('a an and are as at be been but by did do for from had has have he her him his i if in into is it its me my no not of on or our out shall she so such than that the their them then there these they this those thou thee thy to up upon us was we were what when which who will with ye you your'.split(' '));
function strongsWordsFor(word, which) {
  if (!strongsIndex) {
    strongsIndex = new Map();
    for (const [id, [, , , kjv]] of Object.entries(strongsData())) {
      for (const item of String(kjv).toLowerCase().replace(/\[[^\]]*\]/g, ' ').split(/[,;]/)) {
        const words = item.match(/[a-z]+/g) || [];
        for (const w of new Set(words)) {
          const whole = words.length === 1 || item.replace(/\([^)]*\)/g, '').trim() === w;
          const list = strongsIndex.get(w) || strongsIndex.set(w, []).get(w);
          const prev = list.find((x) => x.id === id);
          if (prev) prev.whole ||= whole; else list.push({ id, whole });
        }
      }
    }
  }
  const w = String(word || '').toLowerCase().replace(/[^a-z]/g, '');
  if (w.length < 3 || STRONGS_SKIP.has(w)) return [];
  // (The word, and its plain form: corners → corner, prayed → pray, praying → pray, cities → city.)
  const forms = new Set([w, w.replace(/ies$/, 'y'), w.replace(/es$/, ''), w.replace(/s$/, ''), w.replace(/ed$/, ''), w.replace(/ed$/, 'e'), w.replace(/ing$/, ''), w.replace(/ing$/, 'e')].filter((x) => x.length >= 3));
  const hits = new Map();
  for (const f of forms) for (const x of strongsIndex.get(f) || []) {
    if (which && x.id[0] !== which) continue;
    hits.set(x.id, Math.max(hits.get(x.id) || 0, x.whole ? 2 : 1));
  }
  const data = strongsData();
  return [...hits].sort((a, b) => b[1] - a[1] || data[a[0]][3].length - data[b[0]][3].length).slice(0, 10)
    .map(([id]) => { const [lemma, translit, def, kjv, say] = data[id]; return { id, lemma, translit, def, kjv, say }; });
}
export function createServer(db, opts) {
  const app = createApp(db, opts);
  return Object.assign(http.createServer(app), { purgeChatFiles: app.purgeChatFiles, sweepOrphans: app.sweepOrphans });
}
