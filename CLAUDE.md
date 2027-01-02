# CLAUDE.md — GrandJob Sanidrain

Notes for Claude (and any developer) working on this repository. Read this first.

## What this is

GrandJob Sanidrain is the GrandJob job sign-off app locked to **Sanidrain**
(sanidrain.ie, Sanidrain Environmental ATOZ LTD): drain cleaning and pest control in
the Republic of Ireland. Up to about 10 engineers plus HQ devices.

- Licence: © Andrei B. A., all rights reserved. About screen: "Made by Andrei B. A.
  for Sanidrain Environmental ATOZ LTD". **No CyberCorvus copyright in this app.**
- Offline-first: data on the device (IndexedDB), no server. Data leaves only by
  email, encrypted backups, or the shared stock sync folder.
- Android (Capacitor 7) and Windows 11 (Electron, `desktop/`). Tablet layouts.

### Family of apps (same code base, separate repos)

| Repo | What |
|---|---|
| `gruntoneer-maba/grandjob` | General GrandJob for tradespeople (CyberCorvus) |
| `gruntoneer-maba/GrandJob-Sanidrain` | **This repo**: has the newest feature set |
| `gruntoneer-maba/GrandJob-InfiniteTechnology` | IT/MSP edition, built from this repo on 2026-12-02, owned by Infinite Technology Ltd |

Fixes to shared code (start-up, Android build, security workflow) usually apply to
both Sanidrain and Infinite Technology. Ask whether to port them across.

## Features and decisions (don't undo without asking)

- **Client companies.** Sanidrain works as a contractor for **Owl Pest Control,
  Rentokil and Clear Pest Control**, so each report follows that client's layout and
  logo (built from their sample reports). Sanidrain's own customers use Sanidrain's
  layout. Code: `clients.js`, `clients-ui.js`, `admin-clients.js`, logos in
  `www/img/clients/`.
- **Every job starts with a site survey** (`views-survey.js`, `inspection.js`,
  `inspection-report.js`): customer, site drawing on a Google Maps screenshot (drain
  lines, **red squares for manholes, yellow stars for damaged pipes**, labels like
  FMH1), defect summary, works on the day, findings, recommendations, photos, and an
  estimate. Definition pictures in `www/img/defs/`.
- **Invoicing was removed completely** (Dec 2026). Don't add it back.
- **Locked to Sanidrain**: per-device activation codes (`SD1.` prefix, ECDSA P-256).
  Public key in `www/js/licence-key.js`; the private key and code maker are kept by
  the user, never in the repo. HQ devices: codes made with "HQ device" ticked, tied
  to a person's name.
- **HQ review**: engineers' surveys and job reports go to HQ ("For review") before
  the customer or client company. HQ can edit; edited reports say "Reviewed by HQ".
  HQ dashboard on phone and PC.
- Signed (tamper-evident) shared records for stock, tools, customers and visits
  (`stock-sync.js`); engineers mustn't be able to tamper with the sync folder.
  Tool register, archiving old jobs, customers and sites, repeat visits with
  reminders. Microsoft/Dropbox sign-ins kept out of sight.
- **Android launch mode must stay `singleTask`** (`scripts/patch-android.mjs`).
  A 2026-12-03 security commit switched it to `singleTop`, which made the app open
  on a **white screen**. Fixed 2026-12-07 (v1.0.39). `taskAffinity=""` is the real
  task-hijacking protection. Scanners still flag singleTask: accepted on purpose.
- **Start-up safety net**: `app.js` `start()` has time limits and a "GrandJob
  couldn't open / Try again" screen; `www/js/boot-guard.js` covers code that can't
  load at all. Keep both.
- **Minimum Android 10** (minSdk 29) since 2026-12-08. Target API 35 (Capacitor 7).
  Google Play would need API 36 / Capacitor 8; the app is installed from GitHub
  Releases, so that's only needed if it goes on Play.

## How the shared sync works (read before touching sync, HQ or review code)

- **Shared folder** (Google Drive, OneDrive, Dropbox or a local/synced folder,
  `cloud-places.js`, adapters in `stock-sync.js`): each device writes only its own
  file, `<deviceId>.gjsync.json`, holding all its records ("events").
- **Provider `folder`** works on Windows (a path) and Android (a `content:` address from the
  system folder picker); `folderBridge()` in `native.js` gives both the same calls. Setup
  backups made on a PC carry `provider: 'folder'` to phones, so that choice must work there.
  Dropbox's Android app offers its folders there (the user checked on a phone, 2027-01-02).
  Cloud apps can answer with an old list or file: `children()` in the plugin waits for the real
  list, and a file whose size doesn't match the list is read again next round (`stale`).
- **History files** (`sync-parts.js`): when a device's file passes 4 MB, its oldest
  events move, unchanged and still signed, into `<deviceId>.a0001.gjsync.json`, `.a0002`…
  Other devices read each one once. **Never replace old events with a total**: devices
  that already hold them, or run an older version, would count stock twice. Splitting
  waits for devices on older versions (they'd show false "missing records" warnings) until
  15 MB. The owner rewrites a history file only when it's lost or altered, or to take out
  a deleted customer. Other devices refuse any file over 25 MB.
- **Signed records**: every event is signed with the device's own ECDSA key
  (IndexedDB kv `syncKey`). The first key seen for a device is pinned (kv
  `syncTrust`); a different key later is refused and shown under Security. Edited or
  made-up records are refused, so engineers can't tamper with the folder.
- **HQ-only changes** (`needsHq` in `stock-sync.js`): material and endorse records;
  stock moves except an engineer's own "used on a job"; requests except
  requested/cancelled; assigned jobs; tool changes beyond check/return; `review` records other than
  `waiting`. Changes from non-HQ devices are ignored with an alert. Customers,
  contracts and job summaries can come from any device.
- **HQ status** comes from the HQ activation code each device puts in its sync file.
  HQ devices sign an `endorse` record for older records so every device keeps the
  same history. Sync reads in two passes (learn keys and HQ codes, then check and
  import), and re-reads all files when a new endorsement arrives.
- **Shared records** (`db.putShared`, `SHARED` map in `db.js`): tool, customer,
  contract, jobsum, review. The newest wins. A delete leaves an empty marker.
- **HQ review** (`review.js`, review part of `stock-service.js`, `views-review.js`):
  engineers' finished surveys and signed jobs become a signed package,
  encrypted in `review-<jobId>-<survey|job>.gjsealed.json`, with the record and all its photos,
  drawings and signatures. HQ imports it (it can't replace a job made on HQ, or
  another job's photos), edits it, approves or emails it, then overwrites the file
  with a small `done` marker. Review status is a signed shared `review` record.
  Review is on only when sync is set up and the folder has an HQ device.

- **Reports for review are encrypted** (`review-crypto.js`, `review-box.js`): each HQ device has an
  ECDH reading key (kv `reviewKey`, never leaves it). Its public half is in its sync file as
  `reviewKey`, signed with the device's key. A report gets its own AES-256-GCM key, locked for each
  real HQ device (`reviewReaders` in `stock-service.js` re-checks the HQ code and signature each time;
  blocked and deactivated devices are left out). Never fall back to sending unencrypted: with no
  HQ device able to read, reports wait in `reviewOutbox` and the screen says so.
  - Files: `review-<jobId>-<kind>.gjsealed.json`. The new suffix is on purpose: older versions mark
    `.gjreview.json` files they don't understand as read. HQ encrypts and blanks any
    `.gjreview.json` it finds.
  - HQ devices added later: whoever can open a waiting report keeps its key (kv `reviewKeys`) and
    passes it on in its own `<deviceId>.gjreviewkeys.json`. Don't rewrite someone else's report
    to add a reader: that could overwrite a newer one.
  - Still readable in the folder: the sync files (customers, job summaries, stock, tools).

- **Assigned jobs** (`assign.js`, `views-assign.js`): one-off jobs from HQ are `contract`
  records with `oneOff: true`, so older versions take them in and show them as a repeat visit
  (`every: 120 months`). Don't give them their own event type: older versions would report
  "damaged changes". Engineers never write to the record. Progress comes from `jobsums` by
  `contractId`, and an HQ device marks it done when the signed summary arrives.
  `instructions` is separate from `notes` because `notes` is printed on the customer's report.
  Anything listing repeat visits must filter with `repeatVisits()`.

- **Deactivating a device** (`device-lock.js`, `views-lock.js`, lock part of
  `stock-service.js`): an HQ device signs an off/on record, kept in kv `deviceLocks` and
  in each sync file's `deviceLocks` list (not in `events`, so older versions don't report
  damaged changes). Every device passes them on. Only HQ-signed records count, the newest
  wins, and a device can't switch itself on. A deactivated device still sends its last
  work, imports nothing, shows only the "Device deactivated" screen, and puts a signed
  `lockAck` in its file so HQ sees "Locked". Data is never erased.

## Activation (more detail)

- Code `SD1.<payload>.<sig>`, payload `{i, n, t, x?, r?:'hq'}`. The Install ID for
  new installs comes from the device's signing key (`keyInstallId`), so a reinstall
  needs a new code. Older devices keep their random Install ID and become HQ via
  Settings → About → **Make this an HQ device** (shows the "HQ ID").
- One person on several devices: one code per device, same name, HQ ticked.
- The code maker (`Sanidrain-Activation-Code-Maker.html`, private key encrypted
  inside) and its password are kept only by the user. Tests swap `licence-key.js`
  for a test key.

### Licensing-GrandJobSanidrain (`licensing/`)

- Separate Android and Windows app for the licence owner that makes the codes. It has
  its own app id, workflow (`licensing.yml`) and releases (`licensing-v1.0.N`, never "latest").
- The private key is never in the repo or the build. The owner imports it on the device
  (from the code maker HTML, a backup or pasted text) and it's kept encrypted there.
- **The code maker file and its private key were lost** (user confirmed 2027-01-02).
  The owner makes a new key in the app (**Create a new key**) and sends only the public
  half (`GJKEY1.<x>.<y>`) to be added to GrandJob. Done 2027-01-02: `LICENCE_PUBLIC_KEYS`
  in both `licence-key.js` files holds the lost key and the new one. Keep accepting the old public key:
  devices check their code at every start, so removing it would lock them out.
- If the code format or public key changes in `www/js/licence.js` / `licence-key.js`,
  change `licensing/www/js/` too. Its tests check codes with GrandJob's own `checkCode`.

## Database and backups

- IndexedDB, `DB_VERSION = 8` in `db.js` (7 dropped invoicing, 8 added `reviews`).
  A new store needs a version bump, an upgrade step, an entry in `STORES`, and an
  entry in `backup.js` (data stores, plus `DEVICE_KV` for per-device settings that
  must not move to another device). Backups are encrypted.

- **Decided 2026-12-08 (by the user): "Company setup only" backups keep the SMTP
  password, the backup password and the admin PIN hash**, so a new engineer's device
  works straight away. Don't strip them out. The backup file is encrypted
  (AES-256-GCM, PBKDF2-SHA256 200k) and the risk (offline guessing of the 6-digit
  PIN by someone with a backup and its password) is accepted.

- **Demo** (`demo.js`, file made by `scripts/make-demo.mjs`, password `demo-2027`): restoring
  it opens made-up data in its own database (`grandjob-sanidrain-demo`, flag `gj.demo` in
  localStorage). Keep it apart from real data: no sign-ins, a pretend shared folder inside the
  demo database, no backups or reminders. Demo files have version byte 2, so apps from
  before demo mode refuse them.

## Data rules

- Never use, store or commit customer details from the client sample PDFs
  (hashed-out areas are real customer data). Only layouts and logos were taken.
- No private keys, passwords or keystores in the repo.

## Code rules learnt the hard way

- One screen loads at a time (`route()` lock in `app.js`, stale check in
  `ui.render`). After an `await` (sync, save), only redraw or navigate if the user
  is still on the same screen: capture `location.hash` first and compare.
- Tapping Sync while a sync runs waits for it, then runs a fresh round.
- A screen that goes stale while loading isn't drawn, so wiring its buttons can throw.
  `route()` ignores that error and loads the newest screen. Keep that `catch`.
- All text into HTML goes through `h()`.

## Keys and secrets (values are NOT in this repo)

- Android release signing: secrets `RELEASE_KEYSTORE_BASE64`,
  `RELEASE_KEYSTORE_PASSWORD`, `RELEASE_KEY_PASSWORD`, `RELEASE_KEY_ALIAS`, variable
  `USE_RELEASE_KEY=true`. Working: build log says "Signing with the private release
  key", certificate SHA-1 ends `…79:F3:79:F0`. Changing the key forces every phone
  to uninstall and reinstall.
- **No signing key is committed.** Releases refuse to build without the private key;
  pull-request and scan builds make a throwaway key for that run. (The old shared
  `ci/debug.keystore` was removed on 2026-12-08; it's still in git history, so treat
  it as public and never use it.)
- Optional sign-ins: `MS_CLIENT_ID`, `DROPBOX_APP_KEY`.
- Claude can't write GitHub secrets from its sandbox; give the user values to
  paste. Claude can trigger workflows and read logs with `gh`, but can't download
  Actions artifacts (read the log instead).

## Layout

- `www/` — the app (plain HTML/CSS/ES modules, no build step). Key files: `brand.js`
  (Sanidrain details, colours, logo), `trades.js` (drainage and pest control items),
  `forms.js` (job and survey sections), `report.js` + `report-kit.js` (job report
  PDF), `pdf.js` (PDF writer), `draw.js` (drawing tool), `app.js` (routes, start-up),
  `help-content.js` (help and manual).
- `desktop/` Electron · `plugins/grandjob-native/` Android plugin (SMTP, files) ·
  `scripts/patch-android.mjs` patches the generated Android project in CI.
- `.github/workflows/android.yml` builds the APK and Windows installer and publishes
  a release on every push to `main` (`.md` changes don't trigger it).
  `security.yml` and `gitleaks.yml` are **manual only**
  (`gh workflow run security.yml -R gruntoneer-maba/GrandJob-Sanidrain`).

## Commands

```bash
npm test                         # unit tests
npm run dev                      # http://localhost:8787/www/
cd tests && python3 e2e_app.py   # full browser flow first (writes the backup the others use)
python3 e2e_tablet.py; python3 e2e_desktop.py; python3 e2e_stock_sync.py; python3 e2e_android_sync.py; python3 e2e_help.py; python3 e2e_review_encryption.py
node ../scripts/make-demo.mjs out/demo.gjbackup && python3 e2e_demo.py
```

Tests use `/usr/bin/google-chrome`; the server is `tests/serve.mjs` (start it first).
In the e2e tests, `sync_now` clears the toast before clicking: otherwise an old
"Synced" message passes the check before the sync has run (this caused flaky stock
totals). On wide screens there are two `main` panes, so use `body` or ids in checks.
`e2e_stock_sync.py` covers two devices, HQ rules and the whole review flow. Brackets are escaped in PDF text, so search PDFs
for text without `(` `)`.

## Working with the user

- The user (Mihai-Andrei / "Andrei B. A.") works mostly from a phone: short, plain
  replies, and step-by-step GitHub web instructions when they must act.
- Commit and push to `main` when asked (each push builds a release). Use the
  Co-Authored-By line the session provides.
- They're weighing an independent code and security review before customer use.
- If Actions stops with a billing/budget error, they fix it under Settings →
  Billing (GitHub Pro since 2026-12-07).
