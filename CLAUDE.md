# Working on this repo

Read `docs/decisions.md` first: what's been decided with the owner, how deploys and updates work, gotchas, and
what's still open. Keep it up to date when any of that changes.

@docs/decisions.md

- **Notify the owner once, when everything they asked for is done.** Send a push notification (the PushNotification
  tool) only when all the work of their request is complete — every background agent finished, merged, tested and
  pushed — with a one-line summary of what's ready. No notifications for individual agents or intermediate steps.
  Do this in every session, even while they're in the session and seem to be watching.
- **Version number.** Every push to the main branch (`ccr-dcfde4de-5rfig7`) that changes the app adds one to
  `APP_VERSION` in `mobile/src/version.ts` (shown as "App version v374" in every ⋯ menu, on the web and on phones).
- **Where work goes.** The main branch `ccr-dcfde4de-5rfig7` is the only branch: Railway deploys it (the web app at `/`,
  the old one at `/web/`) and a GitHub Action publishes the phone app's update from it on every push.
