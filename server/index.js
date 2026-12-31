import { createAppRelease } from './appRelease.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createServer, seedTestUsers } from './app.js';
import { createCommentaryService } from './commentary.js';
import { createPronounceService, createPhoneticsService, createFreeDictionary } from './pronounce.js';
import { createTranslateService } from './translate.js';
import { createBibleDictionary } from './bibledict.js';
import { createWikiService } from './wiki.js';
import { createEncyclopedias } from './encyclopedia.js';
import { createLibraryStore } from './library.js';
import { createChatFileStore } from './chatfiles.js';
import { createBlobStore } from './blobs.js';
import { createVersionService } from './versions.js';
import { createStrongsAudio } from './strongsaudio.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// On Railway, a volume attached to the service is mounted at RAILWAY_VOLUME_MOUNT_PATH; keep the database there.
const dataDir = process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(root, 'data');
if (process.env.RAILWAY_PROJECT_ID && !process.env.RAILWAY_VOLUME_MOUNT_PATH) {
  console.warn('WARNING: no Railway volume is attached. Accounts, notes, chats, books and files are kept on this deployment\'s own disk '
    + 'and will be lost with the next deploy. Attach a volume to this service (any mount path) to keep them.');
}
const db = openDb(process.env.DB_FILE || path.join(dataDir, 'bible-study.db'));
// Behind a hosting proxy every request arrives from the proxy, so read the client address it adds.
const trustProxy = process.env.TRUST_PROXY === '1' || !!process.env.RAILWAY_PROJECT_ID;
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '0.0.0.0';

// Test accounts, created on startup when missing — only when asked for (SEED_TEST_USERS=1, e.g. on a computer for
// trying things out). The owner: "no more test accounts" (v415); accounts already made are kept.
if (process.env.SEED_TEST_USERS === '1') {
  const created = seedTestUsers(db, [
    { username: 'phenix', password: process.env.TEST_PASSWORD || 'test-password', displayName: 'Phenix' },
    { username: 'james', password: process.env.TEST_PASSWORD || 'test-password', displayName: 'James' },
  ]);
  if (created.length) console.log(`Created test accounts: ${created.join(', ')}`);
}

// Each file is stored once: shelf books, covers and chat files are links to a single copy of each content.
const blobs = createBlobStore({ dir: path.join(dataDir, 'blobs') });
const libraryDir = path.join(dataDir, 'library'), chatDir = path.join(dataDir, 'chat-files');

const commentary = createCommentaryService({ cacheDir: path.join(dataDir, 'commentary-cache') });

const freeDict = createFreeDictionary();
const pronounce = createPronounceService({ cacheDir: path.join(dataDir, 'audio-cache'), freeDict });
const phonetics = createPhoneticsService({ cacheDir: path.join(dataDir, 'phonetics-cache'), freeDict });
const translate = createTranslateService({ cacheDir: path.join(dataDir, 'translate-cache') });

const appRelease = createAppRelease({ updateDir: path.join(root, 'mobile', 'dist-android'), releaseDir: path.join(dataDir, 'app-release'),
  uiDir: path.join(root, 'mobile', 'dist'), versionFile: path.join(root, 'mobile', 'src', 'version.ts') });
const server = createServer(db, { appRelease, publicDir: path.join(root, 'public'), appDir: path.join(root, 'mobile', 'dist'), trustProxy, commentary, pronounce, phonetics, translate, bibleDict: createBibleDictionary({ cacheDir: path.join(dataDir, 'bibledict-cache') }),
  library: createLibraryStore({ dir: libraryDir, blobs }), freeDict,
  versions: createVersionService({ cacheDir: path.join(dataDir, 'bible-cache') }),
  wiki: createWikiService({ cacheDir: path.join(dataDir, 'wiki-cache') }), encyclopedias: createEncyclopedias(),
  chatFiles: createChatFileStore({ dir: chatDir, blobs }), uploadsDir: path.join(dataDir, 'uploads'),
  strongsAudio: createStrongsAudio({ cacheDir: path.join(dataDir, 'strongs-audio-cache') }),
  // (Whose settings new accounts and devices start from.)
  defaultSettingsFrom: process.env.DEFAULT_SETTINGS_FROM || 'phenix' }).listen(port, host, () => {
  console.log(`Bible Study running at http://localhost:${port}`);
});

// Clean-up, on start and every hour: chat files past 30 days, then every file nothing in the app uses any more,
// then stored copies nothing links to. (First, once: files kept before single copies are merged.)
async function tidyFiles() {
  try {
    await server.purgeChatFiles();
    const unused = await server.sweepOrphans();
    const freed = await blobs.sweep();
    // Uploads sent in pieces and never finished (e.g. from before a restart).
    const upDir = path.join(dataDir, 'uploads');
    for (const f of await fs.promises.readdir(upDir).catch(() => [])) {
      const p = path.join(upDir, f), st = await fs.promises.stat(p).catch(() => null);
      if (st && Date.now() - st.mtimeMs > 86400000) await fs.promises.rm(p, { force: true });
    }
    if (unused || freed) console.log(`Files tidied: ${unused} unused removed, ${freed} stored copies freed`);
  } catch (e) { console.warn('file clean-up:', e.message); }
}
blobs.adoptExisting([libraryDir, chatDir], { skip: (p, isDir) => (isDir ? path.basename(p) === 'versions' : /(^\.upload-|\.part$|\.lnk$)/.test(path.basename(p))) })
  .catch((e) => console.warn('file store:', e.message)).then(tidyFiles);
setInterval(tidyFiles, 3600000).unref();
