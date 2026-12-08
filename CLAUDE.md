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

## Keys and secrets (values are NOT in this repo)

- Android release signing: secrets `RELEASE_KEYSTORE_BASE64`,
  `RELEASE_KEYSTORE_PASSWORD`, `RELEASE_KEY_PASSWORD`, `RELEASE_KEY_ALIAS`, variable
  `USE_RELEASE_KEY=true`. Working: build log says "Signing with the private release
  key", certificate SHA-1 ends `…79:F3:79:F0`. Changing the key forces every phone
  to uninstall and reinstall.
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
python3 e2e_tablet.py; python3 e2e_desktop.py; python3 e2e_stock_sync.py; python3 e2e_help.py
```

Tests use `/usr/bin/google-chrome`. Brackets are escaped in PDF text, so search PDFs
for text without `(` `)`.

## Working with the user

- The user (Mihai-Andrei / "Andrei B. A.") works mostly from a phone: short, plain
  replies, and step-by-step GitHub web instructions when they must act.
- Commit and push to `main` when asked (each push builds a release). Use the
  Co-Authored-By line the session provides.
- They're weighing an independent code and security review before customer use.
- If Actions stops with a billing/budget error, they fix it under Settings →
  Billing (GitHub Pro since 2026-12-07).
