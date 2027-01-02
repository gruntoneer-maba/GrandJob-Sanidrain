# GrandJob Sanidrain

GrandJob set up for **Sanidrain Environmental A to Z Ltd**: site surveys, job reports and customer sign-off for drain cleaning and pest control.

Sanidrain works for its own customers and as a contractor for other companies. Every survey and job is for one **client company**, and its PDFs come out in that company's layout, with its logo. Everything is stored **on the device**: no account, no server, no monthly bill, works with no signal.

It is a separate app from GrandJob (`com.cybercorvus.grandjob.sanidrain`), so both can be installed on the same phone. Its data and backups are its own.

## What it does

- **Locked to two trades:** drainage & drain cleaning, and pest control. The stock list and ready-made items (Ratstops, rat flaps, bungs, bait stations, Saniflo parts, jetting, CCTV…) fit those trades.
- **Client companies** (Settings → Client companies): Owl Pest Control, Rentokil and Clear Pest Control come ready-made with their logos and the layout of their sample reports, plus **Sanidrain (own customers)**. Each client has its own:
  - logo, details, colour, and report titles
  - survey layout: **classic** (Owl, Rentokil) or **modern** (Clear, Sanidrain), Ratstop or Rat flap, definitions pages, cover page labels, defect summary columns, estimate page and payment details
  - extra fields, job report sections, email addresses for reports, terms, and whether prices show
  - Client reports are white-label: they don't mention Sanidrain unless the client is set to.
- **Every job starts with a site survey**, which makes the **survey inspection report**, in the same structure as the samples:
  1. Cover page (customer, address, contact, date, job reference, client contact or lead drain tech)
  2. Table of contents
  3. Definitions (Ratstop / Rat flap, localised patch repair, double sealed manhole, confined space)
  4. Site drawing
  5. Codes description and line colours, defect summary, works carried out on the day
  6. Key findings and key recommendations, with "(Pictures 2-3)" added automatically
  7. Defect photos, numbered in the order the findings refer to them, and the operator's sign-off
  8. Estimate with VAT summary and payment details (Clear, and Sanidrain's own customers)
- **Site drawing on a Google Maps screenshot:** *Open in Google Maps* opens the Maps app at the customer's address; the engineer switches to satellite, takes a screenshot, taps *Add the screenshot*, crops it, and draws storm / foul / combined / unknown lines with flow arrows and FMH1 / SG1-style labels (numbered automatically). Drawings can be edited later. On Windows: Win+Shift+S, then *Paste the screenshot* or Ctrl+V.
- **Draw on defect photos:** red arrows, circles and labels.
- **Ready-made wording** for findings and recommendations (burrow holes, smoke test, open pipe, missing rubber adaptor, install Ratstop, mechanical bung, proofing, JetVac…).
- **Then the job:** started from the survey with the client, customer and recommendations carried over; drainage works, pest control (bait stations, RatStops fitted, products used), follow-up, materials, before and after photos, customer and engineer signatures, and a job report in the client's branding.
- Everything else from GrandJob: email by SMTP or the email app, encrypted backups to Google Drive, restore onto another device (**Company setup only** copies the client companies and their logos too), admin PIN, stock and vans with sync, expenses, help and manual, tablet and Windows layouts.

## Customers, repeat visits and tools

- **Customers and sites** are saved automatically from signed surveys and jobs, and fill in the next one.
- **Repeat visits** (e.g. a bait station check every 6 weeks) show what's due and give a notification on the day (`@capacitor/local-notifications`).
- **Tool register**: who has each jetter, camera and locator, with checks, faults and full history.
- **Archiving** removes photos of old signed jobs from the device once their PDFs are in the cloud.
- Tools, customers and repeat visits sync through the stock folder. Every shared record is **signed** (ECDSA P-256, one key per device), so records edited by hand, made up, or sent in another device's name are flagged and ignored.

## Activation (Sanidrain only)

The app only works on devices activated by Sanidrain. Each install shows an Install ID; an admin turns it into an activation code with the private code-maker tool (kept outside this repository) and the engineer pastes it in. The app holds only the public key (`www/js/licence-key.js`), so codes can't be made from the app or this repository. The company name, website and logo are locked to Sanidrain.

The owner makes codes with **Licensing-GrandJobSanidrain** (Android and Windows), see [licensing/README.md](licensing/README.md).

## Still needed

- **VAT number, company registration number and Eircode:** sanidrain.ie doesn't list them. Add them in the setup wizard or Settings → Company details.
- **Clear Pest Control's bank details** for the estimate page: Settings → Client companies → Clear Pest Control → Payment details. They aren't built in.
- **The terms** start from a template based on sanidrain.ie. Check them before use.

## Getting the app

Needs **Android 10 or newer** (or Windows 11).

Every push to `main` builds both apps and adds them to **Releases**:

- **Android:** `GrandJob-Sanidrain-1.0.N.apk`
- **Windows 11:** `GrandJob-Sanidrain-Setup-1.0.N.exe` (until it's code-signed, Windows shows "Windows protected your PC": **More info → Run anyway**)

### Signing key

Releases are signed only with a private release key: add a private release key in the repository secrets `RELEASE_KEYSTORE_BASE64`, `RELEASE_KEYSTORE_PASSWORD`, `RELEASE_KEY_ALIAS` and `RELEASE_KEY_PASSWORD`, then set `USE_RELEASE_KEY` to `true` (phones reinstall once). Keep an offline copy of the key: without it no update can install over the app.

### Sign-in for stock sync and Microsoft email

This app has its own app id, so the publisher registrations need its details added:

- **Microsoft (Entra ID):** redirect URI `com.cybercorvus.grandjob.sanidrain://oauth`; set the client id in the repository variable `MS_CLIENT_ID`.
- **Dropbox:** a *Scoped access*, *Full Dropbox* app with permissions `account_info.read`, `files.metadata.read`, `files.content.read`, `files.content.write`; redirect URI `com.cybercorvus.grandjob.sanidrain://oauth`; public clients (PKCE) allowed; **Enable additional users** pressed; repository variable `DROPBOX_APP_KEY`.
- **Google Drive:** an Android OAuth client for package `com.cybercorvus.grandjob.sanidrain` with the signing key's SHA-1.

Without them, those sign-in options show as not set up; everything else works.

## First run

1. **Set up Sanidrain on this device:** Sanidrain's details are filled in from sanidrain.ie; add the VAT number, VAT rate and logo → client companies (Owl, Rentokil and Clear are already there) → engineers → admin PIN → terms.
2. **Settings → Client companies:** check each client's email addresses, job reference label and layout.
3. **Settings → Backup and restore:** set a backup password and choose the Google Drive location.
4. **Settings → Email** (optional): direct sending through Gmail, Microsoft 365 or another mailbox.
5. **Settings → Materials and stock:** add ready-made items and prices.

A second engineer's device: **Restore from a backup → Company setup only**.

## Development

No build step: plain HTML, CSS and JavaScript in `www/`, wrapped by Capacitor for Android and Electron for Windows.

```bash
npm test                         # unit tests: reports (all four layouts), clients, forms, backup, stock sync, help
npm run dev                      # serve the app at http://localhost:8787/www/
python3 tests/e2e_app.py         # browser test of the whole flow (with npm run dev running)
python3 tests/e2e_tablet.py      # tablet layout (after e2e_app.py)
python3 tests/e2e_desktop.py     # Windows app with a simulated desktop bridge
python3 tests/e2e_stock_sync.py  # HQ and engineer devices sharing stock
python3 tests/e2e_help.py        # help screens and the manual PDF
```

`npm test` writes sample PDFs to `tests/out/` (`sample-owl.pdf`, `sample-rentokil.pdf`, `sample-clear.pdf`, `sample-sanidrain.pdf`) with made-up customer details.

Main files: `www/js/inspection.js` and `inspection-report.js` (the survey inspection report), `draw.js` (drawing on screenshots and photos), `views-survey.js` (the survey screens), `clients.js` (client companies and their ready-made layouts), `admin-clients.js`, `report.js` (job report).

Made by Andrei B. A. for Sanidrain Environmental ATOZ LTD. Credits and licences: Settings → About in the app.
