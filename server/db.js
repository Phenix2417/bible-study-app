import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL DEFAULT '',
      commentary_prefs TEXT NOT NULL DEFAULT '',
      settings TEXT NOT NULL DEFAULT '',
      pass_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL
    );

    -- One row per pair of users; user_a < user_b.
    CREATE TABLE IF NOT EXISTS friendships (
      user_a INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_b INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      requested_by INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_a, user_b)
    );

    -- owner_id lets viewer_id read all of owner's notes.
    CREATE TABLE IF NOT EXISTS shares (
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      viewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (owner_id, viewer_id)
    );

    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      book TEXT NOT NULL,
      chapter INTEGER NOT NULL,
      verse_start INTEGER NOT NULL,
      word_start INTEGER NOT NULL,
      verse_end INTEGER NOT NULL,
      word_end INTEGER NOT NULL,
      color TEXT NOT NULL,
      quote TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS notes_by_chapter ON notes (book, chapter, user_id);
    CREATE INDEX IF NOT EXISTS notes_by_user ON notes (user_id, updated_at);

    -- The person's own digital books (EPUB, MOBI, PDF, text). Files live on disk in the library folder.
    CREATE TABLE IF NOT EXISTS library_books (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT '',
      format TEXT NOT NULL CHECK (format IN ('epub', 'mobi', 'pdf', 'txt')),
      size INTEGER NOT NULL,
      has_cover INTEGER NOT NULL DEFAULT 0,
      position TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      opened_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS library_by_user ON library_books (user_id);

    -- Highlights and notes in those books. A place is (chapter, block, word) in the app's reading of the book.
    CREATE TABLE IF NOT EXISTS library_notes (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      book_id TEXT NOT NULL,
      chapter INTEGER NOT NULL,
      block_start INTEGER NOT NULL,
      word_start INTEGER NOT NULL,
      block_end INTEGER NOT NULL,
      word_end INTEGER NOT NULL,
      color TEXT NOT NULL,
      quote TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS library_notes_by_book ON library_notes (user_id, book_id);

    -- Messages between friends.
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      read_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS messages_pair ON messages (from_id, to_id, id);

    -- Group chats: a name, members (each with the last message they've read), and the group's messages.
    CREATE TABLE IF NOT EXISTS chat_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chat_group_members (
      group_id INTEGER NOT NULL REFERENCES chat_groups(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      last_read INTEGER NOT NULL DEFAULT 0,
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (group_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS chat_group_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL REFERENCES chat_groups(id) ON DELETE CASCADE,
      from_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      body TEXT NOT NULL,
      ref TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS chat_group_messages_group ON chat_group_messages (group_id, id);

    -- A person's bookmarks (in the Bible, their books and PDFs), kept as one list.
    CREATE TABLE IF NOT EXISTS bookmarks (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      data TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- Bible versions a person added from an ebook they own (text kept privately in their library folder).
    CREATE TABLE IF NOT EXISTS user_versions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      short TEXT NOT NULL,
      name TEXT NOT NULL,
      lang TEXT NOT NULL DEFAULT 'en',
      created_at INTEGER NOT NULL
    );
  `);
  // Databases created before display names existed get the column added.
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!cols.includes('display_name')) db.exec("ALTER TABLE users ADD COLUMN display_name TEXT NOT NULL DEFAULT ''");
  if (!cols.includes('commentary_prefs')) db.exec("ALTER TABLE users ADD COLUMN commentary_prefs TEXT NOT NULL DEFAULT ''");
  if (!cols.includes('settings')) db.exec("ALTER TABLE users ADD COLUMN settings TEXT NOT NULL DEFAULT ''");
  // Books uploaded before fingerprints were recorded get theirs when it's first needed.
  if (!db.prepare('PRAGMA table_info(library_books)').all().some((c) => c.name === 'sha256')) db.exec('ALTER TABLE library_books ADD COLUMN sha256 TEXT');
  // Notes made before Bible versions existed are on the World English Bible.
  // Which ebook a Bible version was imported from (its SHA-256), so opening that ebook on the shelf opens the Bible reader.
  // A shared verse in a message: { book, chapter, start, end, version, text }.
  // Edited / deleted messages (the sender's own): when, so they show as "edited" or "deleted".
  for (const t of ['messages', 'chat_group_messages']) {
    const cols = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
    if (!cols.includes('edited_at')) db.exec(`ALTER TABLE ${t} ADD COLUMN edited_at INTEGER`);
    if (!cols.includes('deleted_at')) db.exec(`ALTER TABLE ${t} ADD COLUMN deleted_at INTEGER`);
  }
  if (!db.prepare('PRAGMA table_info(messages)').all().some((c) => c.name === 'ref')) db.exec('ALTER TABLE messages ADD COLUMN ref TEXT');
  // Files sent in chat, and the one a message carries ({ id, name, type, kind, size, duration }).
  db.exec(`CREATE TABLE IF NOT EXISTS chat_files (
    id TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, name TEXT NOT NULL, type TEXT NOT NULL,
    kind TEXT NOT NULL, size INTEGER NOT NULL, duration REAL, created_at INTEGER NOT NULL)`);
  // A book's title, author and cover (another chat file), shown on its card: { title, author, cover }.
  if (!db.prepare('PRAGMA table_info(chat_files)').all().some((c) => c.name === 'meta')) db.exec('ALTER TABLE chat_files ADD COLUMN meta TEXT');
  // Its content's SHA-256 (the same file is stored once, whoever sends it or puts it on a shelf).
  if (!db.prepare('PRAGMA table_info(chat_files)').all().some((c) => c.name === 'sha256')) db.exec('ALTER TABLE chat_files ADD COLUMN sha256 TEXT');
  for (const t of ['messages', 'chat_group_messages']) {
    if (!db.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === 'file')) db.exec(`ALTER TABLE ${t} ADD COLUMN file TEXT`);
  }
  // Which messages carry which file (to find files no message uses any more).
  db.exec("CREATE INDEX IF NOT EXISTS messages_file ON messages (json_extract(file, '$.id')) WHERE file IS NOT NULL");
  db.exec("CREATE INDEX IF NOT EXISTS chat_group_messages_file ON chat_group_messages (json_extract(file, '$.id')) WHERE file IS NOT NULL");
  if (!db.prepare('PRAGMA table_info(user_versions)').all().some((c) => c.name === 'year')) db.exec('ALTER TABLE user_versions ADD COLUMN year INTEGER');
  if (!db.prepare('PRAGMA table_info(user_versions)').all().some((c) => c.name === 'names')) db.exec('ALTER TABLE user_versions ADD COLUMN names TEXT'); // (its books' own names)
  if (!db.prepare('PRAGMA table_info(user_versions)').all().some((c) => c.name === 'source_sha')) db.exec('ALTER TABLE user_versions ADD COLUMN source_sha TEXT');
  // A note made while reading two versions side by side: the second version and its words, kept apart from the first's.
  if (!db.prepare('PRAGMA table_info(notes)').all().some((c) => c.name === 'alt_version')) db.exec('ALTER TABLE notes ADD COLUMN alt_version TEXT; ALTER TABLE notes ADD COLUMN alt_quote TEXT');
  // A note on two versions: each version's words verse by verse ({ main: [[verse, text]…], alt: […] }), to show them interleaved.
  if (!db.prepare('PRAGMA table_info(notes)').all().some((c) => c.name === 'parts')) db.exec('ALTER TABLE notes ADD COLUMN parts TEXT');
  if (!db.prepare('PRAGMA table_info(notes)').all().some((c) => c.name === 'alt_range')) db.exec('ALTER TABLE notes ADD COLUMN alt_range TEXT');
  if (!db.prepare('PRAGMA table_info(notes)').all().some((c) => c.name === 'version')) db.exec("ALTER TABLE notes ADD COLUMN version TEXT NOT NULL DEFAULT 'web'");
  // A note in a PDF keeps the page's number as printed in the book (its place in the file can differ).
  if (!db.prepare('PRAGMA table_info(library_notes)').all().some((c) => c.name === 'page_label')) db.exec('ALTER TABLE library_notes ADD COLUMN page_label TEXT');
  // For sorting the shelf: a book's year (as the book gives it) and how often it's been opened.
  { const cols = db.prepare('PRAGMA table_info(library_books)').all().map((c) => c.name);
    if (!cols.includes('year')) db.exec('ALTER TABLE library_books ADD COLUMN year INTEGER');
    if (!cols.includes('open_count')) db.exec('ALTER TABLE library_books ADD COLUMN open_count INTEGER NOT NULL DEFAULT 0');
    // Folders on the shelf: a book is in one folder, or none.
    if (!cols.includes('folder_id')) db.exec('ALTER TABLE library_books ADD COLUMN folder_id TEXT'); }
  // Commentaries a person adds from their own books (private to them): one row each (lib_id: the shelf book it's read
  // from), and its index book by book — { chapter: [[verse, [[ebook chapter, first paragraph, last], …]], …] }, verse 0
  // being the chapter's introduction. (Added before indexes: [[verse, text], …].)
  db.exec(`CREATE TABLE IF NOT EXISTS user_commentaries (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      lang TEXT NOT NULL DEFAULT 'en',
      source TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS user_commentaries_by_user ON user_commentaries (user_id);
    CREATE TABLE IF NOT EXISTS user_commentary_books (
      commentary_id TEXT NOT NULL REFERENCES user_commentaries(id) ON DELETE CASCADE,
      book TEXT NOT NULL,
      data TEXT NOT NULL,
      PRIMARY KEY (commentary_id, book)
    );`);
  if (!db.prepare('PRAGMA table_info(user_commentaries)').all().some((c) => c.name === 'lib_id')) db.exec('ALTER TABLE user_commentaries ADD COLUMN lib_id TEXT');
  db.exec(`CREATE TABLE IF NOT EXISTS library_folders (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS library_folders_by_user ON library_folders (user_id);`);
  // Kindle books (MOBI) on the shelf: the format's check is part of the table, so the table is rebuilt with it (once,
  // keeping every book and column as it is).
  const shelfSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'library_books'").get()?.sql || '';
  if (shelfSql && !shelfSql.includes("'mobi'")) {
    const cols = db.prepare('PRAGMA table_info(library_books)').all().map((c) => `"${c.name}"`).join(', ');
    db.exec('BEGIN');
    try {
      db.exec(shelfSql.replace(/CHECK\s*\(\s*format\s+IN\s*\([^)]*\)\s*\)/i, "CHECK (format IN ('epub', 'mobi', 'pdf', 'txt'))")
        .replace(/^CREATE TABLE\s+(IF NOT EXISTS\s+)?"?library_books"?/i, 'CREATE TABLE library_books_new'));
      db.exec(`INSERT INTO library_books_new (${cols}) SELECT ${cols} FROM library_books; DROP TABLE library_books;
        ALTER TABLE library_books_new RENAME TO library_books; CREATE INDEX IF NOT EXISTS library_by_user ON library_books (user_id);`);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  // WeChat-style chat features.
  // A person's own settings for one chat (kind 'friend' | 'group', id: the friend's or group's id): pinned (when, for
  // the order), muted, marked unread by hand, and cleared up to a message (hidden_before: that id and older are hidden
  // for them; the chat leaves their list until a newer message comes).
  db.exec(`CREATE TABLE IF NOT EXISTS chat_prefs (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('friend', 'group')),
      chat_id INTEGER NOT NULL,
      pinned_at INTEGER,
      muted INTEGER NOT NULL DEFAULT 0,
      marked_unread INTEGER NOT NULL DEFAULT 0,
      hidden_before INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, kind, chat_id)
    );
    -- Messages a person deleted for themselves only.
    CREATE TABLE IF NOT EXISTS hidden_messages (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('dm', 'group')),
      message_id INTEGER NOT NULL,
      PRIMARY KEY (user_id, kind, message_id)
    );`);
  // A group message's @mentions (JSON: [user ids] or ["all"]); a group's notice (公告) and who set it, when.
  if (!db.prepare('PRAGMA table_info(chat_group_messages)').all().some((c) => c.name === 'mentions')) db.exec('ALTER TABLE chat_group_messages ADD COLUMN mentions TEXT');
  { const cols = db.prepare('PRAGMA table_info(chat_groups)').all().map((c) => c.name);
    if (!cols.includes('notice')) db.exec("ALTER TABLE chat_groups ADD COLUMN notice TEXT NOT NULL DEFAULT ''");
    if (!cols.includes('notice_at')) db.exec('ALTER TABLE chat_groups ADD COLUMN notice_at INTEGER'); }
  // Reading plans (the Plan tab): a ready-made one (template: its id, the days worked out in the app from the start day)
  // or one of the person's own (items: [{ id, text, ref?, date? }]). done: the days (or item ids) ticked off.
  db.exec(`CREATE TABLE IF NOT EXISTS reading_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      template TEXT,
      title TEXT NOT NULL,
      start_day TEXT NOT NULL,
      total INTEGER NOT NULL,
      items TEXT,
      done TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      finished_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS reading_plans_by_user ON reading_plans (user_id);
    -- Moments (动态): posts friends see, with pictures (chat files kept while the post is), likes and comments.
    CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL DEFAULT '',
      ref TEXT,
      files TEXT,
      created_at INTEGER NOT NULL,
      deleted_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS posts_by_time ON posts (created_at);
    CREATE TABLE IF NOT EXISTS post_likes (
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (post_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS post_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      reply_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS post_comments_by_post ON post_comments (post_id);
    -- What people do that shows in friends' Moments (plan days and plans finished; notes come from the notes table).
    CREATE TABLE IF NOT EXISTS activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      data TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS activity_by_time ON activity (created_at);`);
  // Whether a person's activity (notes they share, plan progress) shows in their friends' Moments.
  // Likes and comments on the other things in Moments: a friend's note or highlight ('n' + note id) or what they did
  // ('a' + activity id). (Posts have their own: post_likes, post_comments.)
  db.exec(`CREATE TABLE IF NOT EXISTS item_likes (
      item TEXT NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (item, user_id)
    );
    CREATE TABLE IF NOT EXISTS item_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item TEXT NOT NULL,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      reply_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS item_comments_by_item ON item_comments (item);`);
  if (!db.prepare('PRAGMA table_info(item_likes)').all().some((c) => c.name === 'owner_id')) db.exec('ALTER TABLE item_likes ADD COLUMN owner_id INTEGER');
  // Profile photos: a person's (users.avatar) and a group's (chat_groups.avatar), each a chat file kept while in use.
  if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'avatar')) db.exec('ALTER TABLE users ADD COLUMN avatar TEXT');
  if (!db.prepare('PRAGMA table_info(chat_groups)').all().some((c) => c.name === 'avatar')) db.exec('ALTER TABLE chat_groups ADD COLUMN avatar TEXT');
  // A post whose pictures are still being uploaded (how many): only its author sees it until they're all there.
  if (!db.prepare('PRAGMA table_info(posts)').all().some((c) => c.name === 'pending')) db.exec('ALTER TABLE posts ADD COLUMN pending INTEGER NOT NULL DEFAULT 0');
  if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'activity_on')) db.exec('ALTER TABLE users ADD COLUMN activity_on INTEGER NOT NULL DEFAULT 1');
  return db;
}
