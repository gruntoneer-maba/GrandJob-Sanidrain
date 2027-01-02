// Licensing-GrandJobSanidrain: screens and start-up.
import { CONFIG } from './config.js';
import { t, setLang, getLang, TEXT } from './i18n.js';
import { store } from './store.js';
import { createVault, isBackup, MIN_PASSWORD } from './vault.js';
import { makeCode, parseInstallId, readPrivateKey, localDate, publicKeyText, grandJobKnows } from './codes.js';
import { shareText, copyText, saveFile, canShare } from './native.js';

const LOCK_MS = 5 * 60 * 1000;
const vault = createVault(store);
const app = document.getElementById('app');
const $ = (sel) => app.querySelector(sel);
const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---------------------------------------------------------------- small pieces

const ERRORS = {
  'bad-id': 'e_id', 'no-name': 'e_name', 'bad-expiry': 'e_expiry', 'not-a-key': 'e_notkey', 'wrong-key': 'e_wrongkey',
  'wrong-password': 'e_password', 'short-password': 'e_short', mismatch: 'e_match', 'bad-file': 'e_file', 'not-html': 'e_html',
};
const message = (e) => t(ERRORS[e?.message] || 'e_other', { n: MIN_PASSWORD });

let toastTimer;
function toast(text) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
}

const field = (id, label, input, hint = '') => `<div class="field"><label for="${id}">${h(label)}</label>${input}${hint ? `<p class="hint">${h(hint)}</p>` : ''}</div>`;
const password = (id, label, { fresh = false, hint = '' } = {}) => field(id, label, `<input id="${id}" type="password" autocomplete="${fresh ? 'new-password' : 'current-password'}">`, hint);
const error = '<p class="error" role="alert" hidden></p>';

/** Runs a form's work once at a time, showing any error inside the form. */
function onSubmit(form, work) {
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    const err = form.querySelector('.error');
    if (btn.disabled) return;
    btn.disabled = true;
    err.hidden = true;
    try { await work(); } catch (ex) { err.textContent = message(ex); err.hidden = false; }
    btn.disabled = false;
  };
}

function pickFile() {
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file'; // no `accept`: Android greys out file types it doesn't know
    i.onchange = async () => resolve(i.files[0] ? await i.files[0].text() : null);
    i.click();
  });
}

const newPassword = () => {
  const p = $('#pw').value;
  if (p.length < MIN_PASSWORD) throw new Error('short-password');
  if (p !== $('#pw2').value) throw new Error('mismatch');
  return p;
};

// ---------------------------------------------------------------- first use

let stopImporter = () => {};
function plain(body, { back } = {}) {
  stopImporter();
  app.innerHTML = `<main class="plain">${back ? `<button class="link" id="back">← ${h(t('back'))}</button>` : ''}${body}</main>`;
  if (back) $('#back').onclick = back;
}
const hero = (title) => `<img class="logo" src="img/icon.png" alt="" width="88" height="88"><p class="appname">${h(CONFIG.APP_NAME)}</p><h1>${h(title)}</h1>`;

function viewSetup() {
  const option = (id, title, hint, main) => `<button class="option${main ? ' main' : ''}" id="${id}"><b>${h(t(title))}</b><span>${h(t(hint))}</span></button>`;
  plain(`${hero(t('setupTitle'))}<p>${h(t('setupIntro'))}</p>
    ${option('fresh', 'newKey', 'newKeyHint', true)}${option('maker', 'fromMaker', 'fromMakerHint')}${option('backup', 'fromBackup', 'fromBackupHint')}${option('paste', 'fromKey', 'fromKeyHint')}
    ${error}<p class="langs">${languageButtons()}</p>`);
  bindLanguage(viewSetup);
  const fail = (e) => { const el = $('.error'); el.textContent = message(e); el.hidden = false; };
  $('#fresh').onclick = () => viewNewPassword(null);
  $('#maker').onclick = async () => {
    const text = await pickFile();
    if (text === null) return;
    if (isBackup(text)) viewRestore(text);
    else if (/<script/i.test(text)) viewMaker(text);
    else fail(new Error('not-html'));
  };
  $('#backup').onclick = async () => {
    const text = await pickFile();
    if (text === null) return;
    if (isBackup(text)) viewRestore(text); else fail(new Error('bad-file'));
  };
  $('#paste').onclick = viewPaste;
}

/** Opens the owner's Code Maker page in a sealed frame and waits for its key. */
function viewMaker(page) {
  plain(`<h1>${h(t('unlockMaker'))}</h1><p>${h(t('unlockMakerHint'))}</p>${error}
    <iframe id="frame" title="Code Maker" sandbox="allow-scripts allow-forms allow-modals"></iframe>`, { back: viewSetup });
  const frame = $('#frame');
  let sent = false;
  const listen = async (e) => {
    if (e.source !== frame.contentWindow || !e.data) return;
    if (e.data.licensingReady && !sent) { sent = true; frame.contentWindow.postMessage({ licensingPage: page }, '*'); }
    if (!e.data.licensingKey) return;
    try {
      const key = await readPrivateKey(e.data.licensingKey);
      if (frame.isConnected) viewNewPassword(key);
    } catch (ex) {
      const el = $('.error');
      if (frame.isConnected && el) { el.textContent = message(ex); el.hidden = false; }
    }
  };
  window.addEventListener('message', listen);
  stopImporter = () => { window.removeEventListener('message', listen); stopImporter = () => {}; };
  frame.src = 'importer.html';
}

function viewPaste() {
  plain(`<h1>${h(t('fromKey'))}</h1><form>${field('key', t('keyText'), '<textarea id="key" rows="7" class="mono" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea>', t('fromKeyHint'))}
    ${error}<button class="btn main" type="submit">${h(t('next'))}</button></form>`, { back: viewSetup });
  onSubmit($('form'), async () => viewNewPassword(await readPrivateKey($('#key').value)));
}

/** `key` is an imported key, or null to make a new one. */
function viewNewPassword(key) {
  plain(`<h1>${h(t('choosePassword'))}</h1>${key ? `<p class="good">${h(t('keyFound'))}</p>` : `<p>${h(t('newKeyPassword'))}</p>`}<form>
    ${password('pw', t('password'), { fresh: true, hint: t('passwordHint', { n: MIN_PASSWORD }) })}${password('pw2', t('repeat'), { fresh: true })}
    ${error}<button class="btn main" type="submit">${h(t(key ? 'saveKey' : 'createKey'))}</button></form>`, { back: viewSetup });
  onSubmit($('form'), async () => { await vault.create(key, newPassword()); if (key) opened(); else viewKeyMade(); });
  $('#pw').focus();
}

const publicKeyBlock = () => `<p class="code mono" id="pub">${h(publicKeyText(vault.publicKey()))}</p>${actions()}`;
const saveBackup = async () => {
  try { await saveFile(await vault.backup(), `Licensing-GrandJobSanidrain-${localDate()}.gjlicensing`); } catch (e) { toast(message(e)); }
};

/** Right after making a new key: back it up, and send its public half. */
function viewKeyMade() {
  used = Date.now();
  plain(`<h1>${h(t('keyMade'))}</h1>
    <section><h2>1. ${h(t('makeBackup'))}</h2><p>${h(t('keyMadeBackup'))}</p><button class="btn main" id="save">${h(t('makeBackup'))}</button></section>
    <section><h2>2. ${h(t('sendPublic'))}</h2><p>${h(t('sendPublicHint'))}</p>${publicKeyBlock()}</section>
    <button class="btn" id="done">${h(t('done'))}</button>`);
  $('#save').onclick = saveBackup;
  bindActions(app, publicKeyText(vault.publicKey()));
  $('#done').onclick = opened;
  window.scrollTo(0, 0);
}

function viewRestore(text) {
  plain(`<h1>${h(t('fromBackup'))}</h1><form>${password('pw', t('backupPassword'))}${error}<button class="btn main" type="submit">${h(t('restore'))}</button></form>`, { back: viewSetup });
  onSubmit($('form'), async () => { await vault.restore(text, $('#pw').value); opened(); });
  $('#pw').focus();
}

function viewUnlock() {
  plain(`${hero(t('unlockTitle'))}<form>${password('pw', t('password'))}${error}<button class="btn main" type="submit">${h(t('unlock'))}</button></form>`);
  onSubmit($('form'), async () => { await vault.unlock($('#pw').value); opened(); });
  $('#pw').focus();
}

function opened() {
  used = Date.now();
  navigator.storage?.persist?.().catch(() => {}); // ask the device not to clear the key
  if (location.hash === '#new' || !location.hash) route(); else location.hash = '#new';
}

// ---------------------------------------------------------------- main screens

const PAGES = { new: ['newCode', viewNew], codes: ['codes', viewCodes], settings: ['settings', viewSettings], help: ['help', viewHelp] };

function shell(page, body) {
  app.innerHTML = `<header><h1>${h(t(PAGES[page][0]))}</h1><button id="lock">${h(t('lock'))}</button></header>
    <main>${body}</main>
    <nav>${Object.entries(PAGES).map(([id, [label]]) => `<a href="#${id}"${id === page ? ' aria-current="page"' : ''}>${h(t(label))}</a>`).join('')}</nav>`;
  $('#lock').onclick = lock;
}

function viewNew() {
  shell('new', `${grandJobKnows(vault.publicKey()) ? '' : `<p class="note">${h(t('keyPending'))}</p>`}<form>
    ${field('id', t('installId'), '<textarea id="id" rows="2" class="mono" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="AB1CD-EFG2H"></textarea>', t('installIdHint'))}
    ${field('name', t('name'), '<input id="name" maxlength="80" autocomplete="off">', t('nameHint'))}
    <div class="field check"><label><input type="checkbox" id="hq"> ${h(t('hq'))}</label><p class="hint">${h(t('hqHint'))}</p></div>
    ${field('expires', t('expires'), `<input id="expires" type="date" min="${localDate()}">`, t('expiresHint'))}
    ${error}<button class="btn main" type="submit">${h(t('make'))}</button></form>`);
  // Tidy a pasted message down to the ID it holds.
  $('#id').onchange = (e) => { const id = parseInstallId(e.target.value); if (id) e.target.value = id; };
  onSubmit($('form'), async () => {
    const entry = await makeCode(vault.signingKey(), { id: $('#id').value, name: $('#name').value, hq: $('#hq').checked, expires: $('#expires').value }, { publicJwk: vault.publicKey() });
    await vault.add(entry);
    if (vault.unlocked()) viewCode(entry);
  });
}

const actions = () => `<div class="row">${canShare() ? `<button class="btn main" data-do="share">${h(t('share'))}</button>` : ''}<button class="btn${canShare() ? '' : ' main'}" data-do="copy">${h(t('copy'))}</button></div>`;
/** Only the bare code is sent: GrandJob doesn't accept extra words around it. */
function bindActions(root, code) {
  const share = root.querySelector('[data-do=share]');
  if (share) share.onclick = () => shareText(code).catch((e) => toast(message(e)));
  root.querySelector('[data-do=copy]').onclick = () => copyText(code).then(() => toast(t('copied')), (e) => toast(message(e)));
}

function viewCode(entry) {
  shell('new', `<h2>${h(t('codeFor', { name: entry.name }))}${badge(entry)}</h2><p>${h(t('codeReady', { id: entry.id }))}</p>
    <p class="code mono" id="code">${h(entry.code)}</p>${actions()}<button class="btn" id="again">${h(t('another'))}</button>`);
  bindActions(app, entry.code);
  $('#again').onclick = viewNew;
  window.scrollTo(0, 0);
}

const badge = (e) => (e.hq ? ' <span class="badge">HQ</span>' : '');
const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(getLang() === 'ro' ? 'ro-RO' : 'en-IE', { day: 'numeric', month: 'short', year: 'numeric' });

function viewCodes() {
  shell('codes', `${vault.history().length ? field('q', t('search'), '<input id="q" type="search" autocomplete="off">') : ''}<div id="list"></div>`);
  const draw = () => {
    const all = vault.history();
    const q = ($('#q')?.value || '').trim().toLowerCase();
    const found = all.filter((e) => e.name.toLowerCase().includes(q) || e.id.toLowerCase().includes(q));
    const list = $('#list');
    list.innerHTML = found.map((e) => `<details><summary><b>${h(e.name)}${badge(e)}</b><span class="mono">${h(e.id)}</span>
      <span>${h(t('issued', { date: day(e.issued) }))}, ${h(e.expires ? t('until', { date: day(e.expires) }) : t('noExpiry'))}</span></summary>
      <p class="code mono">${h(e.code)}</p>${actions()}
      <button class="btn" data-do="ask">${h(t('remove'))}</button>
      <div data-confirm hidden><p>${h(t('removeAsk'))}</p><div class="row"><button class="btn danger" data-do="remove">${h(t('confirmRemove'))}</button><button class="btn" data-do="keep">${h(t('cancel'))}</button></div></div></details>`).join('')
      || `<p class="empty">${h(t(all.length ? 'noMatch' : 'noCodes'))}</p>`;
    list.querySelectorAll('details').forEach((el, i) => {
      const at = (n) => el.querySelector(`[data-do=${n}]`);
      const asking = (on) => { el.querySelector('[data-confirm]').hidden = !on; at('ask').hidden = on; };
      bindActions(el, found[i].code);
      at('ask').onclick = () => asking(true);
      at('keep').onclick = () => asking(false);
      at('remove').onclick = () => vault.remove(found[i].code).then(() => { if (list.isConnected) draw(); }, (e) => toast(message(e)));
    });
  };
  if ($('#q')) $('#q').oninput = draw;
  draw();
}

const choice = (name, value, label, on) => `<button type="button" class="chip" data-${name}="${value}" aria-pressed="${on}">${h(label)}</button>`;
const languageButtons = () => choice('lang', 'en', 'English', getLang() === 'en') + choice('lang', 'ro', 'Română', getLang() === 'ro');
function bindLanguage(redraw) {
  app.querySelectorAll('[data-lang]').forEach((b) => { b.onclick = () => { localStorage.setItem('lang', b.dataset.lang); setLang(b.dataset.lang); document.documentElement.lang = getLang(); redraw(); }; });
}
const theme = () => localStorage.getItem('theme') || 'auto';
const applyTheme = () => { document.documentElement.dataset.theme = theme(); };

function viewSettings() {
  shell('settings', `
    <section><h2>${h(t('language'))}</h2>${languageButtons()}</section>
    <section><h2>${h(t('theme'))}</h2>${['auto', 'light', 'dark'].map((v) => choice('theme', v, t(v), theme() === v)).join('')}</section>
    <section><h2>${h(t('backup'))}</h2><p>${h(t('backupHint'))}</p><button class="btn main" id="save">${h(t('makeBackup'))}</button></section>
    <section id="public"><h2>${h(t('publicKey'))}</h2><p>${h(t('sendPublicHint'))}</p>${publicKeyBlock()}</section>
    <section><h2>${h(t('changePassword'))}</h2><form id="change">${password('old', t('currentPassword'))}${password('pw', t('newPassword'), { fresh: true, hint: t('passwordHint', { n: MIN_PASSWORD }) })}${password('pw2', t('repeat'), { fresh: true })}
      ${error}<button class="btn" type="submit">${h(t('change'))}</button></form></section>
    <section><h2>${h(t('erase'))}</h2><p>${h(t('eraseHint'))}</p><form id="erase">${password('erasePw', t('password'))}${error}<button class="btn danger" type="submit">${h(t('eraseBtn'))}</button></form></section>
    <section><h2>${h(t('about'))}</h2><p><b>${h(CONFIG.APP_NAME)}</b><br>${h(t('version', { v: CONFIG.VERSION.startsWith('__') ? 'dev' : CONFIG.VERSION }))}</p><p>${h(t('aboutLine'))}</p>
      <p>${h(t('credit', { author: CONFIG.AUTHOR, client: CONFIG.MADE_FOR }))}<br>${h(t('rights', { year: 2026, author: CONFIG.AUTHOR }))}<br>${h(t('oss'))}</p></section>`);
  bindLanguage(viewSettings);
  app.querySelectorAll('[data-theme]').forEach((b) => { b.onclick = () => { localStorage.setItem('theme', b.dataset.theme); applyTheme(); viewSettings(); }; });
  $('#save').onclick = saveBackup;
  bindActions($('#public'), publicKeyText(vault.publicKey()));
  onSubmit($('#change'), async () => {
    await vault.changePassword($('#old').value, newPassword());
    $('#change')?.reset();
    toast(t('changed'));
  });
  onSubmit($('#erase'), async () => {
    await vault.unlock($('#erasePw').value);
    await vault.erase();
    route();
  });
}

function viewHelp() {
  shell('help', t('helpText').map(([title, body]) => `<section><h2>${h(title)}</h2><p>${h(body)}</p></section>`).join(''));
}

// ---------------------------------------------------------------- locking and start-up

let used = Date.now();
function lock() { vault.lock(); viewUnlock(); }
function checkIdle() { if (vault.unlocked() && Date.now() - used >= LOCK_MS) lock(); }
// Look before counting a tap as use, so coming back after an hour locks first.
for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => { checkIdle(); used = Date.now(); }, true);
document.addEventListener('visibilitychange', checkIdle);
setInterval(checkIdle, 10000);

async function route() {
  if (!vault.unlocked()) return await vault.exists() ? viewUnlock() : viewSetup();
  (PAGES[location.hash.slice(1)] || PAGES.new)[1]();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => { if (vault.unlocked()) route(); });

const saved = localStorage.getItem('lang');
setLang(saved || (navigator.language || 'en').slice(0, 2));
document.documentElement.lang = TEXT[getLang()] ? getLang() : 'en';
applyTheme();
route().catch(() => { app.innerHTML = `<main class="plain">${hero(t('e_other'))}<button class="btn main" id="retry">↻</button></main>`; $('#retry').onclick = () => location.reload(); });
