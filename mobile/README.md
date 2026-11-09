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

Notes are stored exactly as the web app stores them (verse + word positions, counted the same way), so a highlight made
on the phone shows in the same place on the web, and the other way round.

Not in the app yet (still in the web app): chat, the dictionary and pronunciation, commentaries, the book shelf
(EPUB/MOBI/PDF), importing Bibles, side-by-side versions and bookmarks.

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

## Build for the app stores

```bash
npx eas-cli@latest build --platform android
```

```bash
npx eas-cli@latest build --platform ios
```

## Code layout

- `src/app/` — screens (Expo Router): `sign-in`, the tabs (`(tabs)/index` is the reader, `notes`, `friends`,
  `account`), and the `picker`, `versions` and `note` sheets.
- `src/state/AppState.tsx` — sign-in, reading position, chapter loading and caching, notes and friends' notes.
- `src/lib/bible.ts` — books, versions, colours and word counting (kept identical to `public/app.js`).
- `src/lib/selection.ts` — the selected text and verse parts saved with a note.
- `src/lib/api.ts` — the server API client.

## Checks

```bash
npx tsc --noEmit
```
