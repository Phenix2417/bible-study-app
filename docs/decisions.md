# Project notes: decisions, setup and what's open

What earlier Claude sessions decided with the owner, and why, so a new session can carry on without the old
conversations. Keep it current: when something here changes, change it here too.

## The two apps

- **The app** is the Expo / React Native app in `mobile/`; what's used of it is the **web build** — in browsers, and on
  phones inside the Android shell (`shell/`, since v416; see "Phone" below). The web build (`mobile/dist`, `cd mobile && npm run export:web`) is served at **`/`**.
- **The old web app** (plain JS, `public/`) is kept at **`/web/`**. It's the visual reference: the owner wants the new
  app to look and behave **exactly** like it, pixel for pixel (title bars, bubbles, buttons, icons, spacing, reading
  experience, gestures, animations). Delete it only when the owner says so.
- `/app` (where the new app lived while it was built) is gone on purpose: the server answers 404.
- Both apps use the same server (`server/`), accounts and data. The data in `public/` (`bible/`, `dict/`, `wikt/`,
  `wordnet/`, `vendor/`, `theology.json`, `origins.json`) is served at `/` for both.
- No test accounts are made any more (v415, the owner: "no more test accounts"; `SEED_TEST_USERS=1` on a computer
  does). **phenix** (the owner's) and **james** still exist on Railway, friends with each other. For local testing:
  `SEED_TEST_USERS=1 TEST_PASSWORD=… node server/index.js`.
- The sign-in page has no Server box (v415: "hide the server url"): phones always use `DEFAULT_SERVER`.

## Branch, deploys and updates

- **One branch only: `ccr-dcfde4de-5rfig7`** (GitHub's default). Push all work there. Railway deploys it; the
  owner asked to keep a single branch.
- **Web**: Railway (`https://bible-study-app-production.up.railway.app`) builds it on every push (`railway.json`
  buildCommand: `cd mobile && npm ci && npx expo export … && node scripts/web-offline.mjs dist`). The service worker
  (`mobile/dist/sw.js`, from `mobile/scripts/sw.template.js`) makes it installable and offline, checks for a new
  version every minute and reloads when nothing would be lost.
- **Phone: a web-app shell (since v416)**, as the owner asked: "No more on expo, just release on GitHub", then
  "Interface rebuild with web interface, so the app will update the interface from GitHub automatically like my android
  hmi app" (`Phenix2417/android-hmi`: webui in a WebView, published to a `ui` release of a public releases repo).
  - **`shell/`** is a small Kotlin Android app (no React Native, no Expo): `MainActivity.kt` shows the **web app's build**
    (`mobile/dist`) in a WebView. The page's files are given to the WebView from the phone *as if from the server's
    address* (`shouldInterceptRequest` for `https://<server>/…` except `/api/`; paths without a dot → index.html), so the
    page, its API calls and its stored data (localStorage, Cache Storage) all belong to the server's origin; data the
    build doesn't have (`/bible/`, `/dict/`…) and the API go over the network. The page knows it's in the shell by
    `BibleStudyShell/<build>` in the user agent (`mobile/src/lib/shell.ts`): no service worker there
    (`lib/pwa.web.ts`), and `window.__bsUiReady()` reloads it for new screens when that loses nothing.
  - Native jobs in the shell: file chooser (+ camera photo/video), microphone/camera for the page (getUserMedia),
    downloads (DownloadManager), full-screen video, outside links in the browser, bar colours (`setBars`, from
    `components/shell.tsx`), Android's back (v420, `BackGesture.kt`), and its own updates.
  - **Screens update from GitHub** (`UiUpdater.kt`): `.github/workflows/ui.yml` builds the web app on every push to
    `mobile/` and uploads `ui.zip` + `ui.json` (version = `APP_VERSION`, sha256) to release **`ui`** (a pre-release) of
    **this repo**, public since 2026-12-31, so its releases download without a sign-in and the workflows publish with
    their own `GITHUB_TOKEN` (the separate releases repo planned first isn't needed). (In v416 our server offered the same from Railway's build (`/api/app/ui.json`, `/api/app/ui.zip`,
    `zipFolder`) — **no more**: the owner, "Only release on GitHub", so the app checks GitHub only, every minute and on
    opening; it checks the SHA-256 and unpacks into `files/ui/<version>`. The APK carries a copy (assets/ui, built by apk.yml), used until a newer one is downloaded.
  - **The APK** (`.github/workflows/apk.yml`, when `shell/` or the workflow change, or by hand): Gradle 8.7, signed with
    the key in the **repository secrets `APP_KEYSTORE`** (base64) and **`APP_KEYSTORE_PASSWORD`** — never in the repo
    (the owner: "No exposed password"; the first key, committed for builds 3–4, was dropped). Published as release
    `build-N` of this repo. Anyone downloads `https://github.com/Phenix2417/bible-study-app/releases/latest/download/bible-study.apk`.
    versionCode = run number. **`Updater.kt`** looks there for a higher build and offers "Install" (PackageInstaller;
    same key needed). The server keeps no APK: `/api/app/latest` (the newest release's build) and `/api/app/apk` (a
    redirect to GitHub) are only for the Expo-built apps' v414 dialog (`server/appRelease.js`).
  - Before: v413 and earlier came from Expo (EAS builds + updates). v414 was their last Expo update: it offers the new
    APK (`lib/newApk.ts`), which can't install over Expo's signature — uninstall first (data is on the server). v415 had
    a React Native APK built on GitHub with updates from our server (`/api/updates/manifest`, removed since). The React Native screens (`mobile/src/**/*.tsx` without `.web`) are no longer what phones run.
- **Version number**: `APP_VERSION` in `mobile/src/version.ts` (+1 on every push that changes the app). Shown as a
  small floating label in the top-right corner of every screen, in every ⋯ menu ("App version v383 · tap to reload"),
  and in the "App updated · Now on v…" notice.
- **Notify** the owner once when everything they asked for is done (see `CLAUDE.md`).

## Environment (this repo's cloud environment)

- Allowed hosts include the Bible/dictionary sources. (Expo is no longer used since v415; the Expo token saved here
  stopped working on 2026-12-31.) GitHub Actions' runs and logs can be read with `gh run list` / `gh run view`; secrets
  can't be set from sessions.
- Railway's own hosts (`*.up.railway.app`): `curl` reaches them from here now (WebFetch doesn't). A JSON answer
  `{"code":404,"message":"Application not found"}` with header `x-railway-fallback: true` means Railway has no running
  service behind the address (seen on 2026-12-31: the phone showed "WEB: Couldn't load genesis (404)") — the app's code
  isn't at fault; the owner has to check Railway (the service, its plan/credit, the domain).
  On 2026-12-31 the owner moved Railway to the **Hobby plan**; the service came back serving an old build (old web app at
  `/`, no v413 routes) until a new push made Railway build the latest commit.
- Expo's cloud builds don't read `mobile/.env`; the phone app's default server is written in code
  (`DEFAULT_SERVER`, `mobile/src/lib/api.ts`).

## How the look is matched

- Icons: `mobile/src/components/Icon.tsx` + `icons.ts` — the old app's exact Lucide set (generated from
  `public/app.js` ICONS). Don't use Ionicons.
- Bottom nav: `mobile/src/components/BottomNav.tsx` — five tabs since v386 (Bible, Plan, Shelf, Moments, Chat). Notes and Account are pages
  reached from menus, not tabs. This tab navigator gives its bar `emitter` / `navigateToTab`, not `navigation`.
- Colours: `mobile/src/theme.ts` (the old CSS variables). On phones the status bar is the dark theme colour
  `#0f1514` (`components/StatusStrip.tsx`) so title bars show at the old app's 63px.
- Method that works: screenshot old (`/web/`) and new (`/`) in the same state with Playwright (`devices['iPhone 13']`),
  pixel-diff with PIL, and compare `getBoundingClientRect` numbers until equal. The selection bubble and the dictionary
  bubble inside it were matched this way (within half a pixel). **Not yet checked that closely:** the other screens
  (shelf, chat, commentary, account, notes, sheets…) — they carry the restyle agents' work but no pixel comparison.

## Chat: WeChat-style functions (v384)

The owner asked for WeChat's common chat functions. Added (server: `server/app.js`, tables `chat_prefs`,
`hidden_messages`, columns `chat_group_messages.mentions`, `chat_groups.notice/notice_at`; tests: `test/wechat.test.js`):

- **Chat list** (`mobile/src/app/(tabs)/chat.tsx`): long press (right click on a computer) a chat for Pin to top /
  Mark as (un)read / Mute notifications / Delete chat (clears it for me; it comes back with the next message). Pinned
  chats on top, shaded. Muted: crossed-out bell, a dot instead of a count, not counted on the tab badge. "[@ you]" when
  mentioned in a group. The search box also finds messages (`GET /api/chat-search`).
- **Conversation** (`mobile/src/app/chat/[id].tsx`): 😊 emoji panel (`features/chat/emoji.tsx`); mic button turns the
  box into **Hold to talk** (`features/chat/holdToTalk.tsx`: let go to send, slide up to cancel, 1 s–60 s); Camera in
  the + panel; **Recall** (the old Delete, now shown as "… recalled a message", own words can be re-edited) and
  **Delete** = for me only; "Sent"/"Read" under my latest private message; older messages load on scrolling up (200 a
  page, `?before=id`); @ in a group opens a member picker (the owner can @everyone), holding someone's picture @s
  them, @names show bold; group notice bar at the top. ⋯ adds Search chat history, Pin, Mute, Clear chat history,
  Group notice; Members shows the owner (群主 = who made the group; anyone if they left), who can remove members.
- **New-message notices** (`features/chat/notify.ts`, polled every 15 s by `features/chat/badge.ts`): an in-app banner
  on any screen (tap opens the chat); in a browser tab in the background, the system notification once allowed (chat
  list asks once; ⋯ → New message notifications toggles it). Muted chats are skipped unless I'm @mentioned.
- Icons added to `components/icons.ts` (Lucide, same style): smile, keyboard, camera, pin, bell, bellOff, undo,
  megaphone, atSign, backspace, eraser, mailDot.

## The keyboard (v385)

The owner wants every box to type in to stay just above the keyboard, as in WeChat. `mobile/src/lib/keyboard.tsx`:
`KeyboardSafe` wraps the whole app (`app/_layout.tsx`) and the inside of every layer drawn on top (sheets in
`components/overlay.tsx` SheetFrame, `features/chat/overlay.tsx`, `features/shelf/ui.tsx`), so new screens and sheets
get it for free; a new Modal of its own needs `<KeyboardSafe>` inside it. Phones: KeyboardAvoidingView with `padding`
on Android too (the app is edge to edge, so Android doesn't shrink the window). Browsers: `interactive-widget=
resizes-content` in `public/index.html` (Chrome shrinks the page), else `visualViewport` padding (Safari). The bottom tab
bar hides while the keyboard is up; the chat keeps its newest messages in view when the keyboard opens.

## Book reader swipe and tab bar height (v386)

- **Swiping in books** (`features/shelf/BookReader.tsx`): on phones the chapter swipe is now a gesture-handler pan
  gesture on a gesture-handler ScrollView, exactly as the Bible reader's (`app/(tabs)/index.tsx`): it takes over once
  the finger has gone 14 points sideways before 12 up or down, so it doesn't lose to the scrolling; it turns when let
  go 75+ sideways and clearly more sideways than up or down (×1.5). v386 also had "a quick flick (> 700 pt/s, > 30 pt)
  turns" — it turned chapters while scrolling (the owner: swiping in books doesn't work right), removed in v392. The
  web keeps the touch handling (responder) path.
- **Tab bar height** (`components/BottomNav.tsx`): the owner asked for the height of a tab bar in a screenshot from
  their phone (84 dp with the gesture strip): now 60 points above the system's bottom inset (5 + 32 pill + 2 + 14 label
  line at 11 sp + 5 = 58, plus the item spacing), icons centred ~22 below the top, a hairline border on top. This departs from the old web
  app's bar (12/14/14 sp, ~108 with the strip) on purpose.
- **Selected tab (v393)**: coloured (icon and label in the primary colour, label 600, icon line a little heavier), no
  pill/bubble behind it — the owner asked ("colored not bubble"). Also a departure from the old web app.

## Plan and Moments tabs (v386)

The owner asked for two more tabs: **Plan** and **动态** (labelled "Moments" in English, "动态" in Chinese). Tabs now:
Bible, Plan, Shelf, Moments, Chat (`app/(tabs)/_layout.tsx`, icons in `components/BottomNav.tsx` NAV_ICONS).

- **Plan** = ready-made reading plans **and** your own (the owner chose both). `features/plans/plans.ts`: templates
  (Bible in a Year, NT in 90 days, OT in a Year, Gospels in 30, Psalms in 30, Psalms & Proverbs in a month) are worked
  out in the app from chapter counts — the server stores only template id, start day, total and the days ticked off
  (`reading_plans`). Own plans: one line a day (`app/plan/edit.tsx`); a line naming a book + chapters ("Romans 1-2",
  "rom 3", "罗马书 4") opens the Bible (`parseReading`). Tab: a card per plan with the next day's readings, "Done for
  today", progress, days behind; `app/plan/[id].tsx` has every day (tick, tap a reading → Bible; ⋯ rename, change
  readings, start again, delete). No reminders yet (would need phone notifications → new APK).
- **Moments** = friends' posts **and** their activity in one feed (the owner chose both). Server: `posts`,
  `post_likes`, `post_comments`, `activity`, `users.activity_on`; routes `/api/moments…`; tests `test/moments.test.js`.
  Posts: words + up to 9 photos/videos (uploaded as chat files; kept, and still served, as long as the post exists —
  `oldChatFiles`/`unusedChatFiles` and the chat-file route skip them). Only friends see posts; likes and comments show
  only from people the viewer is friends with (WeChat's rule). Tap a comment: reply (or delete your own); hold: the
  post's owner deletes any. Activity: friends' notes/highlights **only if they share notes with you**, plan days read
  (one line per plan per day) and plans finished; ⋯ → "Show my activity to friends" turns yours off. The Moments tab
  shows a number (likes/comments for you) or a dot (friends posted) since it was last opened (checked every minute).
- **Posting is instant (v387)**, as the owner asked ("post it first then upload in the background"): the post is sent
  with `pending: n` (pictures to come), the sheet closes, and `features/moments/uploads.ts` uploads the pictures one by
  one, adding each (`PUT /api/moments/:id/files`). Until they're all in only the author sees it (own photos shown from
  the phone with a spinner); on failure: Retry / Post without photos; after an app restart: "didn't finish". When the
  last arrives the post is dated then, so friends see it as new.
- Phone uploads (`features/chat/platform/bgUpload.ts`): the native upload task is stopped after 25 s without progress
  while the app is in front and the file is sent in pieces instead (the owner's photo stuck at "Uploading 1 of 1").
- **Every item can be liked and commented on (v390)**: notes/highlights and plan lines too (`item_likes`,
  `item_comments`, keyed 'n'+note id / 'a'+activity id; `/api/moment-items/:item/like|comments`,
  `/api/moment-item-comments/:id`), same visibility rules as posts (a note only by those it's shared with), counted in
  the tab's number. `ReactionsBlock` in `features/moments/PostCard.tsx` is the one like/comment UI for all of them.
- **Videos (v391)**, as the owner asked: the first post with a video that's at least half on screen plays its first
  video by itself, muted and looping (`moments.tsx` tracks rows with videos and the scroll; `PostCard` `active`);
  tapping a video opens it full screen from the start with sound; back from full screen it's muted again.
  `features/moments/MomentVideo.tsx` (expo-video, `enterFullscreen`) / `.web.tsx` (`<video>`, `requestFullscreen`).
- Not done yet: sharing a verse from the reader to Moments (posts already carry `ref`), a person's own Moments page.

## Book reader speed (v394)

The owner asked whether books are kept locally ("looks slow when sliding"). Now:
- **The file is kept on the device** after the first download (`features/shelf/bookCache.ts`: the app's cache folder;
  `.web.ts`: Cache Storage `shelf-books-v1`), keyed by book id + sha256 (else size), the 30 most recent kept. Before,
  only in memory while the app was open (`openShelfBook`), so every launch downloaded it again.
- **The chapters around the one on screen are prepared** (`BookReader` `pages`/`pending`: ±1 rendered 400 ms after a
  chapter is up, ±2 kept), so a turn shows the next chapter at once — no blank, no spinner; the slide-in starts once
  the new chapter is drawn (`slideNext`).
- **Bug fixed** (old, also in v385): `PageView`'s `Part` memo compared only the parts' look signatures, so a chapter
  shaped like the one before (same block ranges — common, e.g. a Bible's chapters) kept showing the old text while the
  footer said the new chapter. It now also compares the page (`page={root}`).
- **Turning slides (v395)**, as the owner asked ("all books should have sliding animation", like the PDF reader's
  side-by-side pages): the chapter follows the finger 1:1 (held back ×0.3 at the book's first/last), and a turn —
  swipe, side tap, ‹ Previous / Next › — slides it out to that side (170 ms) and the next in from the other (260 ms,
  `slideTurn` / `slideIn`, a screen width each way). Before: half the finger's distance, back to the middle, then the
  next faded in from 40 px.

## Bible turning slides, reader efficiency, Moments buttons (v396)

- **Bible reader** (`app/(tabs)/index.tsx`), as the owner asked ("Bible should be animation too"): turns slide like the
  books' — the chapter follows the finger 1:1 (×0.3 at Genesis 1 / Revelation 22); a turn is a swipe or a tap in the
  side 12% of the text. (Since v397 the next chapter lies beside it — see "Turning like a book's pages".)
- **Efficiency** ("make all readers' code as efficient as possible"): the Bible reads the chapters either side ahead
  400 ms after one shows (`neighbourOf`, both versions when two are shown), so a turn needs no download; the progress
  percentage state (Bible and books) is rounded to what's shown, so scrolling doesn't re-render the reader every frame.
- **Moments**: the Post (new post) and Send (comment/reply) buttons are now beside the sheet's title, like WeChat's
  发表, so the keyboard never covers them (the owner: "the reply not working", "Post button check"); the keyboard's
  Send key / Enter sends a comment (Shift+Enter: new line on computers); sending twice at once is ignored.

## Turning like a book's pages (v397)

The owner: "when turn to next page, there is a blank. Make it turn like a real book, no blank or glitch" (a screenshot
of a shelf book showing an empty page after a turn). Both readers now lay the chapters before and after beside the one
being read, on one strip moved by the finger — the next page comes in alongside as you drag, and a turn slides it fully
in and only then makes it the chapter:
- `features/shelf/BookReader.tsx`: `offset` (an Animated value, −chapter × screen width at rest) moves a strip of three
  panes (the strip's `left` is (chapter − 1) × width, so all panes stay inside it — on Android touches outside a view's
  bounds don't reach it). Neighbours are `PagePeek` (the prepared page, drawn without notes/selection). After the slide
  the strip is already where the new chapter sits, so committing the chapter changes no position: no jump, no blank.
  `page` is derived (the read one, else the prepared one), so the first render after a turn already has the text.
  `indexOnce` shares a page's index between the peek and the reader. The old slide-out/slide-in (v395) is gone.
- `app/(tabs)/index.tsx` (Bible): the same, with `gi` = the chapter's place in the whole Bible (`globalIndex`); the
  neighbours are read ahead 400 ms after a chapter shows (both versions) into `peeks` and drawn by `ChapterPeek`
  (same words and layout, no notes). `verses`/`alt` are derived from `loaded` or `peeks`.
- Peeks don't show highlights or notes; those appear when the page lands. (Dictionary counts: since v407 they do.)

**Moments without pop-up panels (v398)**: on the owner's Android phone the New post and Comment panels never showed
(sheets whose box brings up the keyboard; sheets without one, e.g. Group notice, work). v397's delayed focus
(`Field`, `features/chat/ui.tsx`, 350 ms) and `useSheetDrag`'s 600 ms "open anyway" didn't fix it. So, as WeChat does:
- **New post** is a page of its own: `app/moments/compose.tsx` → `ComposePage` (`features/moments/Compose.tsx`), Post
  in the title bar.
- **Comment / reply** is a box at the bottom of the Moments tab, just above the keyboard (`CommentBar` in
  `features/moments/PostCard.tsx`, opened by `setReplying({ target, to })` from the speech bubble or a comment; closes
  when sent, or when it loses focus empty). It's in the screen itself, so the app-wide `KeyboardSafe` lifts it.
- Not yet understood: why a sheet (a Modal) with a text box doesn't show on Android once the keyboard is up. Other
  sheets with boxes may have the same problem — prefer a page or an in-screen bar for typing.

**Moments like WeChat, more (v399)**, as the owner asked:
- **Autoplay only when wholly on screen**: each post's first video registers its box (`videoRef` → `videos` in
  `moments.tsx`); `pick()` measures each against the list's box (`measureInWindow`) and plays the topmost fully
  visible one. (Before: the first post at least half on screen.)
- **The reply box lines up with what's answered**: replying to a post scrolls its comments' end (the
  `ReactionsBlock` wrapper) to sit right on top of the box; replying to a comment, that comment. `CommentBox` measures
  both each time it's laid out (so after the keyboard lifts it) and scrolls by the difference (`scrollBy`); the list
  gets 600 more at the bottom while replying so the last posts can line up too.
- **Long press a video** (in the feed) → `features/moments/videoMenu.tsx`: Forward to (the first 12 chats, one tap
  sends the video's file), Send to Chat (choose any), Save Video (`saveFile`: the share sheet on phones, a download on
  the web), Cancel. Not on the native full-screen player (expo-video's own screen). Forwarding a post video older
  than 30 days fails ("That file has expired": chat messages' files expire, post files don't).

## Bible reader speed and edge taps (v400)

The owner: "Bible reader is still slow, make it as fast as possible. It should have same size of the tapping area at the
edges" (as the books'). In `app/(tabs)/index.tsx`:
- **Edge taps**: the press handling (`responder`) was on the chapter's text only, so the 18-point margins and the space
  under the last verse took no taps (the side zones are 12% of the width, at least 42, from the screen's edges — taps
  in the outer part did nothing). It's now on a view filling the whole page (the paddings moved onto it), as the
  books' `gestures` view is.
- **Fewer native views**: a word with nothing drawn on it (no highlight, selection, note line or dictionary count) is
  now one `Text` (word + space) with one layout event; before, a View cell + a Text + a space Text and two layout
  events — thousands per chapter with two versions. Its letters' width (`id:t`, for the selection's end handle) is the
  box less .26em per space. Decorated words keep the full structure.
- **The chapter's words are made once per change of what they show** (`chapterBody` useMemo: text, looks, marks,
  counts, font, the lit verse) — not on every render (bars, progress, selection handles moving). `onMark` goes through
  a ref; `flashBg` is memoised.

**Books too (v401)**, "do the same to the text book reader … as fast as possible": its edge taps already reached the
screen's edges (its `gestures` view is the whole reader). Speed: `PageView` laid out every part of the chapter
(`drawPart`) on every render of the reader, only for `Part`'s memo to throw it away unless the part's look changed;
it now keeps each part's layout (per page, by the same `sig`, which also carries `zh`) and lays out only changed parts.

**No stall after a turn (v402)**, "after new page loaded, it's always stuck for a while in text book reader": a landed
chapter was built whole in one go (thousands of word elements), and the two beside it were then prepared and drawn
whole too. Now (`features/shelf/PageView.tsx`): `firstChars` — a chapter landed at its top (a turn: BookReader
`fromTop`) draws the parts holding its first ~3500 characters, then ~6000 more each frame until done; `onlyChars` —
the chapters beside it (`PagePeek`) draw only their first ~3500 (only the top can show). Plain spaces are plain text,
not a `<Text>` each (their `g-…` ids weren't used). The neighbours are prepared 1 s after a chapter shows (was 400 ms),
after its own drawing. (A test chapter: 11 177 elements on the web → 5 895.)

**Moments delete on phones (v403)**: "can't delete post" — on the owner's Android phone tapping Delete under a post
showed nothing (the confirm panel, a sheet in a Modal, didn't appear; it works in browsers). Deleting a post or a
comment in Moments now asks with the system's own dialog on phones (`confirmDelete` in `PostCard.tsx`, `Alert.alert`);
browsers keep the app's confirm panel. Why sheets sometimes don't show on that phone is still not understood.

**Side taps at once, the first one counts (v405)**, "should be turning page on the first tap on a new page, not second
tap, no delay": (1) a side tap waited to see whether a second came (books 260 ms, the Bible ~280 ms for the dictionary's
double tap) — it now turns at once (in the Bible not on a verse number, whose double tap selects the verse); (2) just
after a turn the app is busy drawing the new page and runs a tap's start and end handlers late, so by `Date.now()` a
quick tap looked long (> 350 / 600 ms) and was dropped — both readers now time a tap by the touch events' own
`timestamp` (`touchTime`).

**Book reader as fast as the Bible (v406)**, "Bible reader is way faster than text reader": on phones every word of a
book was a `<Text onPressIn>` (to know which word a press was on) — a pressable Text runs its own pressability hooks,
thousands per chapter; the Bible's words have none. Now a press's own target tells the word: Fabric's touch lands on
the nested word Text, whose element's `id` is its nativeID `w-blk-word` (ReactNativeElement `id` = `props.id ??
nativeID`). `wordPress.byTarget` (`PageView.tsx`) starts false (words keep onPressIn); the first press whose
`e.target.id` is `w-…` sets it, and from then on words are drawn without handlers (it's in the parts' `sig`, so pages
redraw). If a long press finds no word while it's on, it turns itself off again and the page is redrawn with handlers.
Not checked on a device: if selecting by holding a word in a book stops working on the phone, look here first.

**Dictionary numbers ready before a turn (v407)**, "the numbers on the top of words should be rendered before the page
loaded so it won't lower the tapping on the page for turning": the counts (`features/words/marks.ts`) were worked out
only after a chapter landed, and their arrival redrew the chapter just when the next tap came. Now `chapterMarks`
keeps each chapter's numbers (a WeakMap keyed by its verse list — the cached object, the same for the peek and the
reader); the Bible's read-ahead works them out before adding a chapter to `peeks`; `ChapterPeek` draws them; and
`useWordMarks(tokens, on, source)` returns ones already worked out from the first render. A chapter opened directly
(not by a turn) still gets them a moment after it shows.

**Holding a Moments video, in the feed and full screen (v408)**, "long press should work on video preview and full
screen, didn't work so far":
- Feed (`features/moments/MomentVideo.tsx`): the hold is a gesture-handler `LongPress` (450 ms, light haptic) around the
  Pressable, as chat's video bubbles — the Pressable's own onLongPress never fired on Android over the video's native
  view.
- Full screen is now the app's own page, `app/moments/video.tsx` (params `file` = the ChatFile as JSON): expo-video with
  native controls, from the start with sound, ✕ to close, and the same LongPress for the options. Before, a tap used
  expo-video's `enterFullscreen` (the phone's own player), which can't take a hold. The web keeps `<video>`
  `requestFullscreen` (`MomentVideo.web.tsx`).
- The options (`features/moments/videoMenu.tsx`) are drawn inside the screen by `VideoMenuLayer` (in the Moments tab
  and the video page; `videoMenu(api, server, f)` opens it), not in a sheet/Modal — those didn't show on that phone.
  "Send to Chat" still opens the chat chooser, a sheet.

**No Android back in the app (v411; changed in v420: swipes work again, see "Android's back")**: the owner asked that holding a finger at the left/right edge do nothing (it
brought up Android's back arrow and went back, or out to the launcher). v409 (swallow back on tabs/books, remove the
web app's edge swipes) and v410 (swallow a back that came ≥ 450 ms after a touch at an edge) didn't do it — Android
doesn't tell an app a hold from a swipe, and the app may never see a touch the system takes at the edge. Asked, the
owner chose "no Android back at all": `useNoSystemBack` (`components/shell.tsx`, in WebApp) adds a `BackHandler`
listener that returns true — re-added on every screen change (300 ms after), so it's the last added and asked before
the navigation's own. So Android's edge gesture (hold or swipe) and back button do nothing; the app's own back arrows
and ✕ buttons are the way back; Modals still close with back (Android gives a Modal the press first). The web app's
own edge swipes are unchanged (kept, as the owner asked). The other choice offered: a new APK with native gesture
exclusion (`setSystemGestureExclusionRects`), which Android caps at ~200 dp of each edge's height.

**Video frames take the video's shape (v412)**, "in chats and moment, all video frame should be tailored to the ratio of
the video" (a tall video showed in a wide black box): `features/chat/videoAspect.ts` keeps each video's width ÷ height by
its address (on the device, `video.aspects`, the last 400) and `fitBox(ratio, long, fallback)` makes the frame — the
longer side `long`, the other from the shape. Learned the first time it's shown: on phones from the first frame
(`probeAspect`: expo-video `generateThumbnailsAsync`, which is turned upright — the video track's own size isn't, for
a phone's upright video), in browsers from `loadedmetadata`. Chat bubbles (`ChatVideo` `fit`, longer side up to 260)
and a Moments post's single video (`MomentVideo` `single`, longer side = the single-picture size) use it; Moments grids
stay square, as WeChat's. Until the shape is known the old box shows (a chat 4:3 box; a Moments square).

## Draggable sheets (v388)

The owner asked for every pop-up panel to be draggable. `components/sheetDrag.tsx` (`useSheetDrag` + `DragBar`) is
used by all three sheet kinds (`components/overlay.tsx` SheetFrame, `features/chat/overlay.tsx` SheetView,
`features/shelf/ui.tsx` Sheet): the grab bar is now outside the scrolling content (inside, Android's scroll took the
drag) and is a gesture-handler pan with its own `GestureHandlerRootView` (sheets are in Modals). Down: follows the
finger, closes when let go far (> 30% / 140) or fast, else springs back. Up: grows; past 50 (or a flick) it opens to
the full screen height; from there down 60+ shrinks it back, and past its size + 100 closes it. The content still pulls
down from its top (PanResponder). Spacing unchanged (31 from the top edge to the content). A new sheet kind should use
the hook too.
- **Smooth (v390)**, after "not smooth": a sheet is now laid out once at the full height of the screen and only slid
  (translateY) — its size never changes while it moves — and the bar's pan drives the slide on the UI thread
  (`usePanGesture` with `useAnimated` + `Animated.event` on `handlerData.translationY`, native driver); JS only picks
  where it settles on release. Resting at its own size it's slid down by `C` = full − its height (measured from the
  scroll content), and the content gets `C` more room at the bottom so it all scrolls into view; a pinned footer
  follows the visible bottom (`bottomOf`). (No Reanimated: it isn't a direct dependency, so not in the APK.)

## Profile and group photos (v389)

The owner asked for chat to have its own avatars, groups too. `users.avatar` / `chat_groups.avatar` (a chat file id,
uploaded like a Moments photo and kept — never purged or swept, still served — while in use). Every `userOut` carries
`avatar` (looked up in `avatarOf`, set by createServer), so a person's photo shows wherever they do. Set: Account →
Profile photo (`PUT /api/me/avatar`); a group's: ⋯ → Group photo, owner only (`PUT /api/groups/:id/avatar`). A group
without its own photo shows WeChat's grid of its first nine members' pictures (`faces` in `/api/chats`).
`Avatar` (`features/chat/ui.tsx`) takes `photo` and `faces`. Tests in `test/wechat.test.js` (with a chat file store).
Also fixed then: since v384 a chat with no messages yet (a new group, a friend never written to) was missing from
the chat list (`shown` in `/api/chats` took "no last message" for "cleared").

## Link embeds on phones (v404)

"Some embedded link preview doesn't look right": in chat on the phone an X post showed tiny in the top-left corner
of a tall black box. Android's WebView (`features/chat/platform/Frame.tsx`) lays a page without a viewport tag out
~980 wide and shrinks it to fit (react-native-webview's `scalesPageToFit`, default on: `useWideViewPort` +
`loadWithOverviewMode`), so the post was a third of its size and the measured height was in the wrong units. Posts
that fit themselves (X, Instagram, TikTok: `fit`) now get `scalesPageToFit={false}`, and `FIT_SCRIPT` adds a
`width=device-width` viewport tag when the page has none. Players (YouTube, …) are unchanged. Not checked on a device.

## Working with no connection (v413)

The owner: "make app work without host in China or Hong Kong" → "Bibles and books in library should work offline",
"All moments and chat should keep records offline", "plans too". (Railway's address is blocked or unreliable in China,
so the app must keep working when the server can't be reached.) What's kept on the device while the server can be
reached, and shown when it can't:
- **Whole Bibles** (`features/offline/keepBibles.ts`, `bibleStore.ts` / `.web.ts`): every book of the WEB, the version
  being read, the parallel one, any version opened before (`bibles.used`) and the person's own versions, downloaded one
  book at a time in the background (on start, back in front, back online), into the documents folder (phones) or
  Cache Storage `bibles-offline-v1` (web). Server: `GET /api/bible/<version>/<book>` returns a whole book
  (`versions.book`, six chapters at a time from helloao, each cached on disk as before). `loadChapter` reads the kept
  book first. ~4–5 MB per version. Own Bibles are kept as they're uploaded (`add-bible.tsx`); deleting one drops it.
- **Shelf books** (`features/shelf/bookCache.ts` / `.web.ts`): every book in the account (and its cover) is downloaded
  after the shelf list loads (`keepShelfOffline` in `store.ts`) into the documents folder (was the cache folder, 30
  books); books taken off the shelf are removed. PDFs read the kept file by range (phones: `PdfView` / `pdfTools`
  `{ length }` source; web: `openShelfPdf` with the bytes). PDF.js on phones still comes from the server, but the
  WebViews use `cacheMode="LOAD_CACHE_ELSE_NETWORK"`, so once loaded it works offline. A book's notes are kept too.
- **Plans** (`features/plans/store.ts`): the list per account (`plans.<uid>`); days ticked off offline are kept and
  sent when back (`ticks`). Other plan changes still need a connection.
- **Chat**: the chat list and friends (`chat.kept.<uid>`, shown with "Couldn't refresh. Showing your saved chats."),
  and each conversation's latest 200 messages (`chat.msgs.<uid>.<chat>`). Sending needs a connection.
- **Moments**: the feed's first page (`moments.kept.<uid>`).
- `features/offline/useKeepOffline.ts` (in the tabs layout) refreshes shelf, plans, Moments, chats and the latest
  messages of the 40 most recent chats 6 s after start and on coming to the front (at most every 5 min), so they're
  there even if never opened. It reads messages with `?peek=1` (new): the server doesn't mark them read.
- Every ⋯ menu shows "Offline: n of m Bibles · n of m books" (`components/settings.tsx`).
- Not kept: photos/videos in chat and Moments, dictionary data beyond what was used, the commentaries. Checked on the
  web with Playwright (server stopped after a first visit: Bible + 和合本, plan, chats, a conversation, Moments, shelf and
  a book all show). Not checked on a phone.

## Chinese Bible EPUBs (v417)

"Why couldn't I add this book as Bible" — the owner's 思高 Bible (`SBOFM_Bible`, traditional characters, Catholic canon)
said "这个 EPUB 里没有找到经文": `features/shelf/bibleEpub.ts` knew only English book names. Now it also knows the
Chinese names (`features/shelf/zhBookNames.ts`: 和合本 and 思高, simplified and traditional, made with OpenCC), books
starting at a TOC anchor inside a page, "27:40" verse markers (also "24:29,30", "4:6a", "17:l1"), "第28章" chapter lines
(the navigation after them skipped), short CJK section titles on a line of their own (also naming their verses:
"第一幕 互相傾慕（1:2-2:7）"), and a book's title line.

## Catholic Bibles: 73 books (v418)

"Catholic Bible 66 chapters?" — v417 left out the seven books only Catholic Bibles have, and adding 思高本 would in fact
have failed: the server refused Daniel (14 chapters there, 12 in `BOOKS`) and Joel (4, not 3). Now each Bible has **its
own books and chapter counts**:
- `lib/bible.ts`: `BOOKS` stays the usual 66 (plans, references, commentaries, OSIS go by its order); `CATHOLIC_BOOKS`
  (tobit, judith, 1maccabees, 2maccabees, wisdom, sirach, baruch), `ALL_BOOKS` (73, in Catholic order) and
  **`canonOf(version)`** — use this for anything about what a version holds (picker, page turning, progress %, offline
  copies, Bible info). It goes by `chapters` ({ book: count }) that `/api/versions` gives for a person's own Bibles
  (`library.versionChapters`, counted once and remembered); built-in versions have none, so 66.
- Server (`server/books.js`): `ALL_BOOKS`, `BOOK_IDS` (73), `maxChapters(book)` = usual + 6 for own Bibles and notes. A
  note's word index may be up to 3000 (Esther 4:17 is 1860 characters with its addition). `missing` is still of the 66; the
  Catholic books are uploaded first, so an import stopped partway shows some of the 66 missing and can be repaired.
- Opened in a version without the book (Sirach in WEB): "WEB doesn't have Sirach 51…" with Choose a book; turning goes on
  to the nearest book it has.
- **Esther's Greek additions** (思高 numbers them 甲:1 … 己:10 among the verses) stand where the book has them, inside the
  verse before, each marked 〔甲1〕; 甲, before 1:1, is at the start of 1:1, whose own words follow 〔1:1〕.
- The owner's file: 73 books, 1,328 chapters, 35,642 verses; 98% of the 66's chapters match the usual numbering. Jeremiah
  46:19 isn't in the file. Checked in a browser (Playwright, local server): import, picker, turning across every new book.

## English Catholic Bible: NABRE (v422)

The owner's NABRE ebook said 66 books, with notes and cross-references in the verses. `bibleEpub.ts` now has a **strict**
mode for ebooks whose chapters are marked by ids (`id="ch_12"` round the number, 100+ of them): each chapter and verse goes
where its number says, whatever the order; bold is a heading (also inside a verse's paragraph) and left out; books of one
chapter need no chapter number; "Psalm 12" as a paragraph; Esther's additions (chapters A–F) marked 〔A1〕 as in 思高;
"7:53" under chapter 8; verses left out ("[21]") blank; numbers the ebook forgot to mark. For **any** ebook: a block that
begins with the link back to its place in the text is a note (`noteLinks`: pairs of links, the earlier one a letter or a
sign) and is left out. Result: 73 books, 1,328 chapters, 35,405 verses; 1,265 chapters end at the same verse as 思高 (Sirach
is numbered otherwise). The server takes verses up to 12,000 characters (Esther 4:17 has 5,600 with two additions).

## Chinese Bibles: characters, own book names, paired book list (v419)

The owner: "When import, give options for simplified or traditional, use its own book names, when choose two books side
by side. Put similar books together" (read as: with two Bibles side by side, the book list pairs the matching books).
- **Characters** (`app/library/add-bible.tsx`, a Simplified / Traditional choice, the ebook's own marked "as in the book"):
  the text and book names are converted before saving (`lib/zhConvert.ts`, tables `public/zh/convert.json` fetched when
  first needed, made by `scripts/make-zh-convert.py`). One character for one, so note places match in both. If a version
  with that short name is already there, the new one gets (简) / (繁). A repair converts to the version's own characters.
  A Bible already added can't be switched: add it again in the other characters, then delete the first.
- **Own book names**: the importer reads what the ebook calls its books (`parsed.names`) → `user_versions.names` →
  `names` in `/api/versions`. **`bookNameIn(version, id)`** (`lib/bible.ts`) wherever a version is being read (reader,
  picker, commentary): its own names, else 思高's for a Chinese Catholic Bible (covers ones added in v418), else the usual
  (和合本(繁) now in traditional characters). Lists in the interface's language (notes, plans, chat, Moments) still use `bookName`.
- **Book list with two Bibles** (`app/picker.tsx`): each book once, the second Bible's name under the first's; books only
  one of them has come last ("Only in 思高本"). Choosing one only the second has puts that Bible first (with a toast).
- Not done: verses are paired by number, so in the few chapters numbered otherwise (Joel 3–4, Malachi 3, some Psalms) the
  two texts side by side aren't the same verses.

## Android's back (v420)

The owner: "Back gesture does not work" — v411's "no Android back at all" was a way round Android counting a hold at the
edge as a back; with our own shell the two can be told apart. Now a **swipe** from either edge (or the back button) goes
back, and a **hold** still does nothing:
- Shell (`BackGesture.kt`, needs the APK of this push or later): Android 14+ gives the finger's travel; a back that took
  over 600 ms and moved under 40 dp is a hold and is left alone. Android still draws its arrow (an app can't stop that).
  Else `MainActivity.back()`: full-screen video closes, or `window.__bsBack()` decides; `false` = leave the app (kept in
  the background).
- Page (`mobile/src/lib/back.ts`): the panel or menu on top closes → what's open in the screen (selection, dictionary
  bubble, emoji panel, reply box, text size…) → the screen's back arrow → a tab goes to the Bible → in the Bible, back to
  where it was opened from → else "Go back again to leave the app" and a second one within 2.5 s leaves.
- **New screens**: a `TitleBar` registers its `onBack` by itself; anything else that opens in a screen uses
  `useScreenBack(close, isOpen)` (`useBack` for what's drawn over all screens). Opening the Bible at a place from another
  screen: `openBible()`, not `router.navigate('/')`, so back returns there.
- Compiling the APK in a session works: Android command-line tools from dl.google.com, and, when Maven Central answers
  429, `https://maven-central.storage-download.googleapis.com/maven2` in a temporary copy of `shell/settings.gradle.kts`.

## Readers in the Android shell: fast again (v421)

"Some interfaces aren't responsive … book readers". Since v416 phones run the **web** build, so the React Native speed work
(v386–v406) no longer applied. Measured with Playwright at 4× CPU slowdown on the owner's 思高 EPUB (45 chapters, each **one**
paragraph of up to 130,000 characters broken by `<br>`): 126,000 elements, 10 s frozen after a turn, taps ignored. Now a turn
takes ~0.5 s and a middle tap ~0.1 s; the Bible's (Psalm 119 in two versions) 7 s → 0.7 s.
- **Books draw plain text** on the web, a span only round words with a highlight or the selection (`PageView` `webText`);
  words are found from the point under the finger and measured by DOM ranges (`features/shelf/pageWords.ts`, `data-t` =
  block.piece). Word and block numbers (where notes are) are unchanged.
- **Parts** (`partsOf`): a chapter inside wrapper divs, or in one giant paragraph, is cut into parts drawn and redrawn one
  by one; the first screenful first, the rest frame by frame.
- **The chapter turned to keeps what's drawn of it**: each chapter on the strip is a pane of its own (key = chapter);
  before, it was thrown away and built again on landing. `lib/pageStrip.ts` moves the strip directly (the element's
  transform, the browser's own animation), for the Bible too.
- **Bible**: no `onLayout` on the web for words, rows or verses (each was a ResizeObserver + a timer); the page is asked when
  needed (`inChapter`, `verseBoxes`; `data-v`/`data-r`/`data-w`). Verses are cached one by one and drawn progressively.
- **Middle taps act at once** (bars), in books, Bible and PDF; a second tap within 0.32 s then opens the dictionary / zooms.
  Only a tap on a note waits. PDF: side taps turn at once and quick ones add up (`goal`).
- **Selecting on the web fixed**: books — the page scrolled away under a handle or a held finger, and a dragged handle
  jumped to the chapter's start; Bible — sliding on after a hold did nothing (the touched word's element was replaced by
  the selected one, and a finger whose element goes away is lost: verses now have `pointer-events: none`).
- To measure again: serve locally, emulate a Pixel 7, `Emulation.setCPUThrottlingRate` 4, count `longtask`s. **Any new
  reader work must be checked in the web build**, never only in the React Native path.

## Every screen checked (v423)

After the readers: with Playwright (the shell's user agent, touch), every button on 22 screens and every ⋯ menu item was tapped
once (226 targets): none did nothing. At 412×839, 360×620 and sideways nothing runs off the screen. Fixed: panels sat at the
left of a wide screen (`SheetFrame`, now centred), the empty Bookmarks pages had no margins. Not covered: what needs the phone
itself (camera, microphone, downloads, full-screen video).

## "Sometimes it stuck" (v424)

The owner, on a shelf folder of ten Bibles. Measured with Playwright at 4× CPU slowdown, opening and closing every book in turn:
- **A tap on a big book did nothing for 2–3 s**: its whole chapter was parsed, counted, drawn and laid out in one go while the
  folder was still on screen. Now the reader shows in ~0.2 s, its text in ~0.5–1 s, no freeze over ~0.5 s: `lib/slices.ts` (work in
  8 ms slices: `parseDocInSlices`, `indexInSlices`, `convSlowly`), and `PageView` draws the part opened at first (`near`), then
  the rest both ways in steps of ~40 ms, an estimated height (`estimate`) standing in for what isn't drawn. Parts are in
  **bunches** kept as the same element while unchanged. Chapters over `LONG` (60,000 characters) use `content-visibility: auto`
  on each bunch, so their height — and a share (`frac`) of it — is only about right.
- **Scrolling a long chapter jumped back** to where it opened each time more of it was drawn (`settle` in `BookReader`): the
  place asked for (`target`) is let go once the finger or the wheel moves the page.
- **Places are kept to the word**: a position and a bookmark have `blk` + `word` (the word at the top, `TOP_LINE`) beside
  `frac`; `frac` alone (older ones) still works. Changing the text size keeps the same line at the top.
- **A tap was lost** when the text under a finger was redrawn before it lifted (the end of a touch goes only to the element it
  began on; react-native-web went on waiting): `lib/touchGuard.ts` passes it on as a `touchcancel`.
- **A folder opened directly was blank for good** (the app reloads itself for new screens): it now loads the shelf.
- **PDF**: a slow sideways swipe over 75 px turns, as in the books (the browser alone goes back unless it's half the screen).
- Only the last 3 opened books stay in memory (all did: 190 MB after ten books).

## Gotchas learned

- Agent worktrees whose `mobile/node_modules` is a symlink to the main repo's bundle the **main** repo's source
  (Metro follows the real path): in a worktree, `rm node_modules && cp -al <main>/mobile/node_modules node_modules`.
- On Android a `Pressable` around a native view (e.g. a video player) takes its taps; chat video bubbles use a native
  long-press gesture instead (`mobile/src/app/chat/[id].tsx`).
- Media playback failures on phones are silent; voice messages now say "Couldn't play this voice message" after 6 s.
- Background agents stop when the session's machine restarts and can't be resumed — commit often.
- Pushing to delete GitHub branches is refused from sessions (403); the owner deletes branches on GitHub. Creating or
  deleting releases from a session is refused too (the workflows do it).
- **The repo is public (since 2026-12-31): commit no password, key or token.** Signing key and the like go in
  repository secrets, which the owner adds (sessions can't).

## Open items

- Pixel-exact check of every remaining screen against `/web/` (done so far: bottom nav, title bar on the web,
  selection bubble, dictionary bubble).
- Chat video and voice playback on phones: fixed in v382 but not yet confirmed by the owner on a device; if a voice
  message says it can't play, find where it was recorded (format) and make it play everywhere.
- Phone title bar height (v383, dark status bar): waiting for the owner's confirmation.
- Book swipe on phones and the new tab bar height (v386): waiting for the owner's confirmation on a device.
- iPhone app: needs an Apple Developer account.
- Optional: the old web app at `/web/` can be removed once the owner no longer needs it.
- Chat notifications when the **phone app is closed or in the background**: needs real push (expo-notifications +
  Firebase Cloud Messaging key, server sending pushes) — a native change, so a new APK. Not done yet; ask the owner.
- WeChat features not added (yet): video/voice calls, red packets/transfers, stickers, message reactions.
