# Bible Study — mobile app

A native iOS and Android app for Bible Study, built with Expo (SDK 58), React Native and Expo Router. It talks to the
same server as the web app (`server/`), so accounts, notes, highlights and friends are shared between the two.

## What it does (phase 1)

- **Sign in / create an account** on your server. The sign-in token is kept in the phone's secure storage.
- **Read** every book and chapter. Switch versions (WEB, BSB, KJV, NET, ASV, 和合本, 当代译本 and Bibles you imported on
  the web app). Chinese versions show Chinese book names.
- **Highlight and take notes.** Tap a word to select it, tap another to extend the selection, or tap a verse number for
  the whole verse. Long-press also starts a selection. Pick a colour to highlight, tap **Note** to write a note, or tap
  **Copy**. Tap a highlighted word to read, edit or remove its notes.
- **Friends' notes** are underlined in their colour. Tap one to read it.
- **Notes**: your notes and the ones friends share with you, newest first, with search. Tap one to open it in the
  reader.
- **Friends**: add by username, accept or decline requests, and turn sharing your notes on or off for each friend.
- **Me**: display name, text size, sign out.
- **Shelf**: your own books (EPUB, MOBI/AZW3, PDF, text), kept in your account like on the web. Add them with **+**
  (files on the phone, iCloud, Google Drive, Dropbox…); the title, author, year and cover are read from the book, and
  the same file already on your shelf isn't uploaded again. Folders, sorting, and a long press on a book for its
  options: rename, move to a folder, change cover (a picture in the book, a PDF's page in a browser, or a photo),
  book info, delete, and **Open as Bible** for a Bible ebook.
- **Reading books**: one chapter at a time, contents, links inside the book, pictures, text size; your place is kept
  (on the server, so the web app opens there too). Select words to highlight or write a note, as in the Bible;
  friends' notes in their copy of the same book are underlined. Bookmarks, and the shelf's notes and bookmarks pages.
  PDFs: PDF.js draws the pages (in a browser directly; on phones inside a WebView, loading PDF.js from your server).
- **Add a Bible from an EPUB you own** (Shelf ⋯ → Add a Bible, or Open as Bible on a Bible on the shelf): the app reads
  its books, chapters and verses, shows what it found (with sample verses) and adds it to your Bible versions; an
  ebook with two translations side by side gives two versions.

Notes are stored exactly as the web app stores them (verse + word positions, counted the same way), so a highlight made
on the phone shows in the same place on the web, and the other way round.

Book notes are kept the web app's way too (chapter, paragraph and word, counted the same way), so they line up in both.

Not on the shelf yet (still in the web app): books over 100 MB kept on the phone only, PDF highlights and notes, a
PDF's printed page numbers and zoomed reading in parts, covers made from a page's words, repairing an imported Bible
that's missing books, and gestures (swipes, edge taps) for turning chapters.

## Run it

You need the server running somewhere the phone can reach: your Railway domain, or your computer's address on the
same Wi-Fi (for example `192.168.1.20:3000` after `npm start` in the repo root).

```bash
cd mobile
npm install
npx expo start
```

Scan the QR code with **Expo Go** on your phone, then enter the server address on the sign-in screen. To fill it in
for everyone, set it when starting:

```bash
EXPO_PUBLIC_API_URL=https://your-app.up.railway.app npx expo start
```

The test accounts **phenix** and **james** (password `xqq888999`) work when the server seeds them.

## Share a test version (EAS)

`eas.json` has two profiles: **preview** (test builds you share by link: an installable APK on Android, internal
distribution on iOS) and **production** (store builds). App ids are `com.phenix2417.biblestudy` on both platforms.
You need a free account at expo.dev. Run these in `mobile/`.

One-time setup: sign in and link the project. `init` writes the project id into `app.json`, and `update:configure`
adds the update address; commit both changes.

```bash
npx eas-cli@latest login
```

```bash
npx eas-cli@latest init
```

```bash
npx eas-cli@latest update:configure
```

Point the app at your Railway server so testers don't have to type it. Put this in `mobile/.env` (Expo reads it for
`expo start`, `eas update` and builds started from your computer):

```bash
EXPO_PUBLIC_API_URL=https://your-app.up.railway.app
```

Then pick one:

- **Android APK (no store, no computer needed by testers).** `npm run build:android`. When the build finishes, EAS
  shows a link and QR code; testers open it on their phone and install the app.
- **iOS.** `npm run build:ios`. Needs an Apple Developer account ($99/year); EAS asks for it and registers testers'
  devices (`npx eas-cli@latest device:create` gives them a link to register). For wider testing use TestFlight:
  `npx eas-cli@latest build --profile production --platform ios --auto-submit`.
- **Update without rebuilding.** `npm run share` publishes the current JavaScript to the preview channel; installed
  preview builds pick it up the next time they open. It also gives a link that opens in Expo Go.

## Build for the app stores

```bash
npx eas-cli@latest build --profile production --platform android
```

```bash
npx eas-cli@latest build --profile production --platform ios
```

## Code layout

- `src/app/` — screens (Expo Router): `sign-in`, the tabs (`(tabs)/index` is the reader, `notes`, `friends`,
  `account`), and the `picker`, `versions` and `note` sheets.
- `src/state/AppState.tsx` — sign-in, reading position, chapter loading and caching, notes and friends' notes.
- `src/lib/bible.ts` — books, versions, colours and word counting (kept identical to `public/app.js`).
- `src/lib/selection.ts` — the selected text and verse parts saved with a note.
- `src/lib/api.ts` — the server API client.
- `src/features/shelf/` — the shelf: `store.ts` (books, folders, covers, book notes), `epub.ts` / `mobi.ts` /
  `bibleEpub.ts` (ported from `public/epub.js` and `public/mobi.js`), `BookReader.tsx` and `PageView.tsx` (reading and
  selecting), `PdfView.tsx` / `PdfView.web.tsx`, `addBooks.ts`. Routes under `src/app/library/`. `hooks.ts` is where
  the dictionary, chat and the Bible reader plug in (looking up words selected in a book, sharing a passage or note to
  chat, the side-by-side version for Open as Bible).

## Checks

```bash
npx tsc --noEmit
```
