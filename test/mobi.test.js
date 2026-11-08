import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { decodeMobi, isMobi } from '../public/mobi.js';
import { makeMobi } from './fixtures/mobi.mjs';
import { sniffFormat } from '../server/library.js';
import { sniffChatFile } from '../server/chatfiles.js';
import { openDb } from '../server/db.js';

test('a MOBI book is read into chapters, with its contents, links, cover and details', () => {
  const m = decodeMobi(makeMobi());
  assert.equal(m.title, 'Test Kindle Book');
  assert.deepEqual(m.authors, ['A. Writer']);
  assert.equal(m.publisher, 'Test Press');
  assert.equal(m.chapters.length, 3); // the contents page and the two chapters
  assert.match(m.chapters[1].html, /The first placeholder paragraph of the first chapter/);
  assert.match(m.chapters[2].html, /<h1>Chapter Two<\/h1>/);
  assert.deepEqual(m.toc.map((t) => [t.label, t.chapter]), [['Chapter One', 1], ['Chapter Two', 2]]);
  assert.match(m.chapters[0].html, /href="c1\.html#fp\d+"/); // a link to a place in the book, by chapter and anchor
  assert.match(m.chapters[1].html, /src="img\/1"/);
  assert.equal(m.cover, 1);
  assert.equal(m.imageAt(1).type, 'image/png');
  assert.doesNotMatch(m.chapters.map((c) => c.html).join(''), /mbp:pagebreak|filepos|recindex/);
});

test('a long MOBI book is read across its text records', () => {
  const paras = Array.from({ length: 300 }, (_, i) => `Placeholder sentence number ${i} — with “quotes”, accents é and 中文.`);
  const m = decodeMobi(makeMobi({ chapters: [{ heading: 'Long', paras }] }));
  const text = m.chapters.map((c) => c.html).join('');
  for (const i of [0, 150, 299]) assert.ok(text.includes(`Placeholder sentence number ${i} — with “quotes”, accents é and 中文.`));
});

test('a copy-protected MOBI says so', () => {
  const bytes = makeMobi();
  const rec0 = new DataView(bytes.buffer).getUint32(78);
  bytes[rec0 + 13] = 2; // encryption
  assert.throws(() => decodeMobi(bytes), /copy-protected/);
});

test('the server knows a MOBI book', () => {
  const head = Buffer.from(makeMobi().subarray(0, 4096));
  assert.ok(isMobi(new Uint8Array(head)));
  assert.equal(sniffFormat(head, null), 'mobi');
  assert.equal(sniffChatFile(head).type, 'application/x-mobipocket-ebook');
});

test('a shelf made before MOBI books keeps its books and takes MOBI ones', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mobi-db-')), 'old.db');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, pass_hash TEXT, salt TEXT, created_at INTEGER);
    CREATE TABLE library_books (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT '', format TEXT NOT NULL CHECK (format IN ('epub', 'pdf', 'txt')), size INTEGER NOT NULL,
      has_cover INTEGER NOT NULL DEFAULT 0, position TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      opened_at INTEGER NOT NULL DEFAULT 0);
    INSERT INTO users (username, pass_hash, salt, created_at) VALUES ('old', 'x', 'y', 1);
    INSERT INTO library_books (id, user_id, title, format, size, position, created_at, updated_at) VALUES ('b1', 1, 'Kept', 'epub', 10, '{"chapter":3}', 1, 2);`);
  old.close();
  const db = openDb(file);
  const kept = db.prepare('SELECT * FROM library_books WHERE id = ?').get('b1');
  assert.equal(kept.title, 'Kept');
  assert.equal(kept.position, '{"chapter":3}');
  db.prepare("INSERT INTO library_books (id, user_id, title, format, size, created_at, updated_at) VALUES ('b2', 1, 'Kindle', 'mobi', 5, 1, 1)").run();
  assert.equal(db.prepare('SELECT format FROM library_books WHERE id = ?').get('b2').format, 'mobi');
  assert.throws(() => db.prepare("INSERT INTO library_books (id, user_id, title, format, size, created_at, updated_at) VALUES ('b3', 1, 'X', 'doc', 5, 1, 1)").run());
  openDb(file); // (opened again: nothing to do)
});
