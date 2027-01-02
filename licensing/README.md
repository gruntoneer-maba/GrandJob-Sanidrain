# Licensing-GrandJobSanidrain

Makes activation codes for GrandJob Sanidrain, on Android 10+ and Windows 11. For the licence owner only. Works offline.

It replaces the `Sanidrain-Activation-Code-Maker.html` page. The private licensing key is **not** in this repository or in the app: the owner creates it in the app, or adds it from that HTML file, from a backup, or by pasting the key. A pasted key or HTML file must match `www/js/licence-key.js`.

The original HTML file was lost in December 2026, so a new key is made with **Create a new key**. The app shows its public half (`GJKEY1.<x>.<y>`), which has to be added to GrandJob before it accepts the codes.

- **New code:** Install ID (or the engineer's whole message), name, HQ device, optional expiry. Every code is checked with GrandJob's public key before it's shown.
- **Codes:** the codes made on this device, with search.
- **Settings:** language (English, Romanian), theme, encrypted backup, password, delete everything.

## How the key is kept

- Encrypted with AES-256-GCM under a password (PBKDF2-SHA256, 600,000 rounds). The list of codes is encrypted too. A backup is the same encrypted data in a file.
- While unlocked, the key is held in a form the page can't read back. The app locks after 5 minutes without use.
- The HTML code maker runs in a sealed frame (`www/importer.html`): no network and no access to the app's data. It reads the key when the page loads it through WebCrypto (`importKey` or `unwrapKey`).

## Releases

`.github/workflows/licensing.yml` publishes `licensing-v1.0.N` on each push to `main` that changes this app. It uses the same private signing key as GrandJob, and never becomes the repository's "latest" release.

## Tests

```bash
node --test licensing/tests/*.test.mjs   # codes are checked with GrandJob's own licence.js
npm run dev                              # then, in another terminal (needs Playwright):
node licensing/tests/e2e.cjs             # whole flow, ending with GrandJob being activated
```

If the licensing key ever changes, change `www/js/licence-key.js` in both apps (a test compares them).
