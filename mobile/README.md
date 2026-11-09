# Bible Study — mobile app

A native iOS and Android app for Bible Study, built with Expo (SDK 58), React Native and Expo Router. It talks to the
same server as the web app (`server/`), so accounts, notes, highlights and friends are shared between the two.

## What it does

- **Sign in / create an account** on your server. The sign-in token is kept in the phone's secure storage.
- **Read** every book and chapter, one verse per line as on the web, in any version (WEB, BSB, KJV, NET, ASV, 和合本,
  当代译本 and Bibles you imported on the web app), or **two side by side** (the second under each verse). Swipe
  sideways or tap near either edge to change chapter; the bars slide away while you read and come back with a tap in
  the middle. "Chapter 3 of 21" and how far through the Bible are shown below the text. Read ⋯ → **Gestures** lists
  them all. **Dictionary counts** (Read ⋯, on by default): a small number over names and words in the Bible
  dictionaries says how many have them, as on the web.
- **Highlight and take notes.** Hold a word to select it (keep sliding to extend), double-tap or hold a verse number
  for the whole verse, and drag the handles. Pick a colour, tap **Note**, or **Copy** (a whole sentence is copied with
  its reference). A selection can run across both versions read side by side. Tap a highlighted word to read its
  notes; each note's ⋯ edits, shares or deletes it (deleting asks first). Highlights are drawn as on the web: a
  marker stroke with a faint felt-tip streak and rough ends. Press and hold a colour (or any icon-only button) to see
  what it is.
- **Friends' notes** are underlined in their colour with a badge of the friend's initial (Read ⋯ → Friends' notes
  turns them off). A friend's note in a Bible you don't have offers to read the place in yours.
- **Notes**: yours and your friends', newest first, with search; a tap opens the note in the reader with its
  translations, lit up.
- **Bookmarks**: one per chapter (the bookmark at the top); Read ⋯ → Bookmarks lists them.
- **Settings kept with your account** (version, side-by-side version, text size, friends' notes, interface language),
  the same ones as the web app, so every device starts from them. A device and account with no language yet start from
  the server's default one (the owner's).
- **Opens where you left it**: the screen you were on (a chat, a book, the commentary…) comes back when the app opens.
- **Offline**: notes and highlights written offline are saved on the device and sent when you're back online;
  chapters you've read open again offline.
- **On the web** (the site's main address, `/`): installable (Add to Home Screen / Install app) and usable offline like the web app — a
  service worker keeps the whole app (every screen's code), the Bible text and the dictionaries, picks up a new
  version within a minute (reloading when nothing would be lost, then saying "App updated"), and sends large chat files
  in the background, so they carry on when the tab is hidden or closed. Slide in from the left edge to go back, from
  the right edge for the next tab.
- **Commentary**: select verses and tap **Commentary** to read Matthew Henry, JFB, Adam Clarke, John Gill, Calvin,
  Keil & Delitzsch, Tyndale Open Study Notes, 信望愛站註釋 (简/繁) or 串珠 cross references at those verses. Each comment
  shows the verses it explains (tap the label to read them); references in the text (Gen 1:1, 约 3:16, 诗十一：6,
  王上二十二1, a bare 3:4 in the book being read) are links, and Strong's numbers (G26, H430) show as the Greek or Hebrew
  word and open its entry. Swipe sideways for the next commentary (it slides in, as a new chapter does); the bars slide
  away as you read on down and come back when you scroll up or tap. Hold a word to select (tap another to select up to
  it), then highlight the Bible text or write a note with the quote, which links back to it; double-tap a word of an
  English commentary for the dictionary. **⋯ → Edit commentary list** adds and removes commentaries; press and hold one
  to drag it into a new place. The list is saved to your account, shared with the web app.
- **Chat** (as in the web app, where it replaced Friends): private chats with friends and group chats, newest first,
  with search, All / Private / Groups, unread counts, and friend requests on top. **+** adds a friend or starts a group.
  In a conversation: send words, a verse (select it in the reader and tap **Share**), one of your notes, photos and
  videos, a recorded video (the phone's camera, or in a browser the page's own recorder) or voice message, or any file
  (up to 100 MB). On a phone a file is sent as a background upload that carries on while the app is in the background
  (on iOS even when it's suspended); if that fails it goes in 1 MB pieces that carry on after a dropped connection,
  as soon as the app is back; the screen stays on while files are being sent. Hold a message (right-click on a
  computer) to copy, quote, forward, edit, save or delete it. YouTube, Vimeo, Bilibili, X, Spotify and other links
  play in the chat (X and Instagram posts, and TikTok videos on phones, take their own height); other links show as
  cards. A video or voice message that's playing keeps going in a small player at the bottom of the chat when it's
  scrolled out of sight (play/pause, a bar to drag, back to it, ×). A two-version verse card's **Open in Bible**
  opens both versions side by side when you have both. A friend's ⋯ turns
  "Can see my notes" on or off, or removes them; a group's ⋯ shows members, adds members, renames or leaves it. The
  Chat tab's badge counts friend requests and unread messages.
- **Me**: display name, text size, sign out.
- **Shelf**: your own books (EPUB, MOBI/AZW3, PDF, text), kept in your account like on the web. Add them with **+**
  (files on the phone, iCloud, Google Drive, Dropbox…); the title, author, year and cover are read from the book, and
  the same file already on your shelf isn't uploaded again. Folders, sorting, and a long press on a book for its
  options: rename, move to a folder, change cover (a picture in the book, a PDF's page in a browser, or a photo),
  book info, delete, and **Open as Bible** for a Bible ebook.
- **Reading books**: one chapter at a time, contents, links inside the book, pictures, text size; your place is kept
  (on the server, so the web app opens there too). Select words to highlight or write a note, as in the Bible;
  friends' notes in their copy of the same book are underlined. Bookmarks, and the shelf's notes and bookmarks pages.
  Swipe sideways, or tap near either side, to turn the chapter. Friends' notes that appear while a book is open show
  within 15 seconds.
- **PDFs**: their pages as printed, side by side — swipe or tap near a side to turn; double-tap or Enlarge to read a
  page enlarged a part at a time (reading order per page); trim the blank edges; printed page numbers (go to a page by
  the number printed on it). Hold a word to select (drag the handles), then highlight, note, copy, look it up or share
  it; friends' notes are underlined with their initial. PDF.js draws the pages and only the parts shown are
  downloaded (in a browser directly; on phones inside a WebView, loading PDF.js from your server).
- **Books over 100 MB** stay on this device (marked with a phone on the cover): in the app's documents folder on a
  phone, in the browser's storage on the web (the web app's own, so books it kept show too). Their notes stay there.
- **Covers**: a picture in the book, a PDF's page, a page's words set as a cover, or a photo. Chinese GB18030/GBK
  text books open on phones too.
- **Repair a Bible** you imported that's missing books (the version list says so), from the EPUB it came from.
- **Add a commentary** from a book on the shelf or a file (Commentary → Edit list → Add a commentary); its comments
  are read from the book. A Bible ebook received in chat can be added as a Bible from its menu.
- **Add a Bible from an EPUB you own** (Shelf ⋯ → Add a Bible, or Open as Bible on a Bible on the shelf): the app reads
  its books, chapters and verses, shows what it found (with sample verses) and adds it to your Bible versions; an
  ebook with two translations side by side gives two versions.

Notes are stored exactly as the web app stores them (verse + word positions, counted the same way), so a highlight made
on the phone shows in the same place on the web, and the other way round.

- **Dictionary** — select words and tap **Dictionary**, or double-tap a word (English text). One word: UK/US
  phonetics with recorded pronunciation (press and hold for the sources), Chinese meanings and English definitions,
  base form, word origin, and buttons for Theology/Doctrine, Easton, ISBE, the topical Bible (主题查经), Wikipedia and
  the Greek/Hebrew behind it (Strong's, with a recording when Wikimedia has one), in your order (✎: press and hold a
  source and drag it; those switched on open by themselves). A name or place not in the English dictionary still gets
  its UK/US phonetics when Youdao, the built-in list or Wiktionary has them. References in them (English and Chinese
  forms, as on the commentary page — one finder, `src/features/words/bibleRefs.ts`) open the Bible; the sources'
  credits wait below the end of the panel. Several words: the selection translated (Youdao), a button per word, and **Grammar**
  ([compromise](https://github.com/spencermountain/compromise), on the phone). The panel is `src/features/words`
  (`WordPanel`, or the `/dictionary` route via `openDictionary()`), so other readers can open it too; `/strongs?id=G5485`
  shows one Strong's number, and `useWordMarks()` gives the reader the web app's dictionary counts.



Book notes are kept the web app's way too (chapter, paragraph and word, counted the same way), so they line up in both.

Not on the shelf yet (still in the web app): an own commentary shown as the book's own pages (the app shows its
comments' text) with "Open in the book", and the web app's background upload of big books.

Other parts of the app plug into the reader through `src/lib/hooks.ts` (share to chat, the dictionary, commentaries)
and the selection bar's `SELECTION_ACTIONS` list in `src/app/(tabs)/index.tsx`.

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

## The web build

`railway.json` builds it with `npm run export:web` in `mobile/` — `expo export --platform web --output-dir dist`, then
`node scripts/web-offline.mjs dist`, which writes `dist/sw.js` (from `scripts/sw.template.js`) with the build's version
and the list of its files. The manifest and icons are in `public/` (`public/icons/*.png` were made from the web app's
`public/icon.svg`); `public/index.html` is Expo's HTML template for `web.output: "single"` and links them. The server
serves `dist` at `/` (the old web app, `public/`, is kept at `/web/`). A plain `expo export` still works; it just has no
service worker.

## Code layout

- `src/app/` — screens (Expo Router): `sign-in`, the tabs (`(tabs)/index` is the reader, `notes`, `shelf`, `chat`,
  `account`), and the `picker`, `versions` and `note` sheets.
- `src/state/AppState.tsx` — sign-in, reading position, chapter loading and caching, notes and friends' notes.
- `src/components/shell.tsx` — reopening on the last screen; on the web, the service worker and the edge slides.
- `src/lib/pwa.web.ts` (`pwa.ts` on phones: nothing) — the web build's service worker: registering it, new versions,
  and files sent from it (used by `src/features/chat/upload.ts`).
- `src/lib/bible.ts` — books, versions, colours and word counting (kept identical to `public/app.js`).
- `src/lib/selection.ts` — the selected text and verse parts saved with a note.
- `src/lib/api.ts` — the server API client.
- `src/features/chat/` — Chat: the shared chat state and badge (`store.ts`, `badge.ts`), message helpers
  (`format.ts`, `video.ts` — a copy of `public/video.js`), message contents (`content.tsx`), uploads (`upload.ts`),
  recording (`record.tsx`), the mini player (`mini.tsx`), self-sizing posts (`embedSize.ts`), sheets (`overlay.tsx`,
  `components.tsx`; notices are `components/overlay`'s, shown over an open sheet by `<NoticesHere/>`), and web/phone
  versions of players, saving, recording and background uploads (`platform/`). The list is `src/app/(tabs)/chat.tsx`; a conversation is `src/app/chat/[id].tsx`.
- `src/features/shelf/` — the shelf: `store.ts` (books, folders, covers, book notes), `epub.ts` / `mobi.ts` /
  `bibleEpub.ts` (ported from `public/epub.js` and `public/mobi.js`), `BookReader.tsx` and `PageView.tsx` (reading and
  selecting), `PdfReader.tsx` with `PdfView.tsx` / `PdfView.web.tsx` around `pdfEngine.js` — the PDF page view, plain
  JavaScript shared by the browser and the phones' WebView (`pdfEngineSource.ts` is made from it: run `npm run gen:pdf`
  after changing it; `npm run typecheck` checks), `pdfTools.ts` (phones: a hidden WebView reads PDFs and draws covers),
  `local.ts` (books kept on the device), `liveNotes.ts`, `gb18030.ts` (tables from `npm run gen:gb18030`),
  `commentaryBook.ts`, `chatBooks.ts`, `addBooks.ts`. Routes under `src/app/library/`. `hooks.ts` is where
  the dictionary, chat and the Bible reader plug in (looking up words selected in a book, sharing a passage or note to
  chat, the side-by-side version for Open as Bible).

## Checks

```bash
npx tsc --noEmit
```
