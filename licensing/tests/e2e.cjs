// Browser test of the whole flow, ending with the real GrandJob app being
// activated by a code made here. Needs `npm run dev` running in the main folder:
//   node licensing/tests/e2e.cjs [folder for screenshots]
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BASE = process.env.BASE || 'http://localhost:8787';
const APP = `${BASE}/licensing/www/index.html`;
const SHOTS = process.argv[2];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'licensing-'));
const PW = 'correct horse battery';
const errors = [];

/** A stand-in for the owner's Code Maker: key encrypted inside, opened with a password. */
async function makerPage(jwk, way) {
  const b64 = (b) => Buffer.from(b).toString('base64');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const base = await crypto.subtle.importKey('raw', Buffer.from('maker-pass'), 'PBKDF2', false, ['deriveKey']);
  const aes = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 1000 }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const alg = { name: 'ECDSA', namedCurve: 'P-256' };
  const key = await crypto.subtle.importKey('jwk', jwk, alg, true, ['sign']);
  const inner = way === 'jwk' ? Buffer.from(JSON.stringify(jwk)) : Buffer.from(await crypto.subtle.exportKey('pkcs8', key));
  const box = b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, inner));
  const use = {
    jwk: "crypto.subtle.importKey('jwk', JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(a, k, box))), alg, false, ['sign'])",
    pkcs8: "crypto.subtle.importKey('pkcs8', await crypto.subtle.decrypt(a, k, box), alg, false, ['sign'])",
    unwrap: "crypto.subtle.unwrapKey('pkcs8', box, k, a, alg, false, ['sign'])",
  }[way];
  return `<!doctype html><html><body><form id="f"><input id="p" type="password"><button>Unlock</button></form><script>
    localStorage.setItem('seen', '1');
    fetch('${BASE}/leak').catch(() => {});
    const un = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    const alg = { name: 'ECDSA', namedCurve: 'P-256' }, a = { name: 'AES-GCM', iv: un('${b64(iv)}') }, box = un('${box}');
    document.getElementById('f').onsubmit = async (e) => { e.preventDefault();
      const b = await crypto.subtle.importKey('raw', new TextEncoder().encode(document.getElementById('p').value), 'PBKDF2', false, ['deriveKey']);
      const k = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: un('${b64(salt)}'), iterations: 1000 }, b, { name: 'AES-GCM', length: 256 }, false, ['decrypt', 'unwrapKey']);
      window.key = await ${use}; };
  </script></body></html>`;
}
async function newKey() {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const { x, y, d } = await crypto.subtle.exportKey('jwk', k.privateKey);
  return { kty: 'EC', crv: 'P-256', x, y, d };
}

(async () => {
  const jwk = await newKey();
  const publicJs = `export const LICENCE_PUBLIC_KEYS = ${JSON.stringify([{ kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }])};\n`;
  const browser = await chromium.launch();
  const context = async (opts = {}) => {
    const c = await browser.newContext({ viewport: { width: 400, height: 860 }, locale: 'en-IE', permissions: ['clipboard-read', 'clipboard-write'], ...opts });
    await c.route('**/js/licence-key.js', (r) => r.fulfill({ contentType: 'text/javascript', body: publicJs }));
    c.on('request', (r) => { if (r.url().endsWith('/leak')) errors.push('the sealed page reached the network'); });
    c.on('weberror', (e) => errors.push(String(e.error())));
    return c;
  };
  const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${n}.png`), fullPage: true }); };
  const choose = async (p, button, file) => { const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click(button)]); await fc.setFiles(file); };
  const file = (name, text) => { const f = path.join(tmp, name); fs.writeFileSync(f, text); return f; };
  const unlockMaker = async (p) => { const f = p.frameLocator('#frame'); await f.locator('#p').fill('maker-pass'); await f.locator('button').click(); };

  // Every way a Code Maker might load its key, and a key GrandJob doesn't trust.
  for (const way of ['pkcs8', 'unwrap']) {
    const p = await (await context()).newPage();
    await p.goto(APP);
    await choose(p, '#maker', file(`${way}.html`, await makerPage(jwk, way)));
    await unlockMaker(p);
    await p.waitForSelector('#pw2');
    await p.context().close();
  }
  // A new key made in the app: backup, public key, codes, restore.
  {
    const p = await (await context()).newPage();
    await p.goto(APP);
    await p.click('#fresh');
    await p.fill('#pw', PW);
    await p.fill('#pw2', PW);
    await p.click('button[type=submit]');
    await p.waitForSelector('#pub');
    await shot(p, '0-new-key');
    const pub = (await p.innerText('#pub')).trim();
    assert.match(pub, /^GJKEY1\.[\w-]{43}\.[\w-]{43}$/);
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#save')]);
    const saved = path.join(tmp, 'new-key.gjlicensing');
    await dl.saveAs(saved);
    await p.click('#done');
    await p.waitForSelector('.note');
    await p.fill('#id', 'AB1CD-EFG2H');
    await p.fill('#name', 'Van 3');
    await p.click('button[type=submit]');
    const code = (await p.innerText('#code')).trim();
    const check = (key) => p.evaluate(async ([c, k]) => (await (await import('/www/js/licence.js')).checkCode(c, 'AB1CD-EFG2H', { jwk: k })).ok, [code, key]);
    const [, x, y] = pub.split('.');
    assert.equal(await check({ kty: 'EC', crv: 'P-256', x, y }), true);
    assert.equal(await check(undefined), false);
    const q = await (await context()).newPage();
    await q.goto(APP);
    await choose(q, '#backup', saved);
    await q.fill('#pw', PW);
    await q.click('button[type=submit]');
    await q.click('nav a[href="#settings"]');
    assert.equal((await q.innerText('#pub')).trim(), pub);
    await p.context().close();
    await q.context().close();
  }
  const c = await context();
  const p = await c.newPage();
  await p.goto(APP);
  await shot(p, '1-setup');
  await choose(p, '#maker', file('wrong.html', await makerPage(await newKey(), 'jwk')));
  await unlockMaker(p);
  await p.waitForSelector('.error:has-text("doesn’t match")');
  await p.click('#back');
  await choose(p, '#maker', file('maker.html', await makerPage(jwk, 'jwk')));
  await unlockMaker(p);
  await p.fill('#pw', PW);
  await p.fill('#pw2', 'something else');
  await p.click('button[type=submit]');
  await p.waitForSelector('.error:has-text("different")');
  await p.fill('#pw2', PW);
  await p.click('button[type=submit]');
  await p.waitForSelector('#id');

  // The real GrandJob app, showing its own Install ID.
  const gj = await (await context()).newPage();
  await gj.goto(`${BASE}/www/index.html`);
  const id = (await gj.locator('#installId').innerText()).trim();

  await p.click('button[type=submit]');
  await p.waitForSelector('.error:has-text("Install ID")');
  await p.fill('#id', `GrandJob Sanidrain activation request\nInstall ID: ${id}`);
  await p.fill('#name', 'Mary <b>O’Neill</b>');
  assert.equal(await p.inputValue('#id'), id);
  await p.check('#hq');
  await shot(p, '2-new');
  await p.click('button[type=submit]');
  await p.click('[data-do=copy]');
  await p.waitForSelector('#toast:has-text("Copied")');
  await shot(p, '3-code');
  const code = await p.evaluate(() => navigator.clipboard.readText());

  await gj.fill('#code', code);
  await gj.click('#activate');
  await gj.locator('#installId').waitFor({ state: 'detached' });
  const lic = await gj.evaluate(async () => { const l = await (await import('/www/js/licence.js')).licence(); return [l.ok, l.hq, l.name]; });
  assert.deepEqual(lic, [true, true, 'Mary <b>O’Neill</b>'], 'GrandJob is activated as HQ');

  // List, search, backup, lock.
  await p.click('nav a[href="#codes"]');
  await p.fill('#q', 'nobody');
  await p.waitForSelector('.empty');
  await p.fill('#q', 'neill');
  await p.click('summary');
  await shot(p, '4-codes');
  await p.click('nav a[href="#settings"]');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#save')]);
  const backup = path.join(tmp, dl.suggestedFilename());
  await dl.saveAs(backup);
  await p.click('[data-lang=ro]');
  await p.click('[data-theme=dark]');
  await shot(p, '5-settings-ro-dark');
  await p.click('nav a[href="#help"]');
  await shot(p, '6-help-ro-dark');
  await p.reload();
  await p.fill('#pw', 'not the password');
  await p.click('button[type=submit]');
  await p.waitForSelector('.error:has-text("Parolă greșită")');
  await p.fill('#pw', PW);
  await p.click('button[type=submit]');
  await p.waitForSelector('nav');

  // Locks after 5 minutes without use.
  await p.clock.install();
  await p.reload();
  await p.fill('#pw', PW);
  await p.click('button[type=submit]');
  await p.waitForSelector('nav');
  await p.clock.runFor(4 * 60000);
  assert.equal(await p.locator('nav').count(), 1);
  await p.clock.runFor(90000);
  await p.waitForSelector('#pw');
  assert.equal(await p.locator('nav').count(), 0);

  // The backup opens on a second device, on a wide screen; then delete everything.
  const q = await (await context({ viewport: { width: 1280, height: 800 } })).newPage();
  await q.goto(APP);
  await choose(q, '#backup', backup);
  await q.fill('#pw', PW);
  await q.click('button[type=submit]');
  await q.click('nav a[href="#codes"]');
  await q.waitForSelector('summary');
  await shot(q, '7-restored-wide');
  await q.click('summary');
  await q.click('[data-do=ask]');
  await q.click('[data-do=remove]');
  await q.waitForSelector('.empty');
  await q.click('nav a[href="#settings"]');
  await q.fill('#erasePw', PW);
  await q.click('#erase button');
  await q.waitForSelector('#maker');

  await browser.close();
  assert.deepEqual(errors, []);
  console.log('licensing e2e: all passed');
})().catch((e) => { console.error(e, errors); process.exit(1); });
