// First launch: welcome, company setup wizard, or restore from a backup.
import { db, isDemo } from './db.js';
import { startDemo } from './demo.js';
import { settings, DEFAULT_TERMS } from './settings.js';
import { processLogo } from './images.js';
import { chooseNewPin, savePin } from './admin-lock.js';
import { h, $, $$, render, go, toast, uuid, ask, sheet, askText, pickFile, friendlyError, formatBytes, ICON } from './ui.js';
import { readBackupFile, restoreBackup } from './services.js';
import { describeBackup } from './backup.js';
import { formatDateTime } from './report.js';
import { TRADES, LOCKED_TRADES } from './trades.js';
import { bundledLogo, APP_TITLE, SANIDRAIN } from './brand.js';
import { saveClient, clientLogoId, clientFromPreset, CLIENT_PRESETS } from './clients.js';

const draft = { company: null, logoBlob: null, logoTried: false, clients: null, engineers: [], terms: DEFAULT_TERMS };

/** The companies from the sample reports, with their logos from the app. */
async function presetDrafts() {
  const out = [];
  for (const [key, p] of Object.entries(CLIENT_PRESETS)) {
    let logoBlob = null;
    try { const r = await fetch(p.logoFile); if (r.ok) logoBlob = await r.blob(); } catch { /* no logo */ }
    out.push({ id: uuid(), preset: key, name: p.name, logoBlob });
  }
  return out;
}

export function viewWelcome() {
  render(`<div class="welcome">
    <div class="welcome-hero">
      <div class="welcome-logo"><img src="img/brand/sanidrain-logo.jpg" alt="Sanidrain Environmental A to Z Ltd"></div>
      <h1>GrandJob Sanidrain</h1>
      <p>Site surveys, job reports and sign-off for drain cleaning and pest control, in each client company’s own layout. Everything stays on your device.</p>
    </div>
    <div class="welcome-body">
      <button class="btn go block" id="start">Set up Sanidrain on this device</button>
      <button class="btn block" id="restore">Restore from a backup</button>
      <p class="hint" style="margin-top:14px">Setting up a second phone for another engineer? Restore the company backup and choose “Company setup only”.</p>
      <p class="hint"><a href="#/help">Read how ${APP_TITLE} works</a></p>
    </div>
  </div>`);
  $('#start').onclick = () => go('/setup/company');
  $('#restore').onclick = () => restoreFromFile({ fromWelcome: true });
}

function steps(active) {
  const names = ['Company', 'Clients', 'Engineers', 'Admin PIN', 'Terms'];
  return `<ol class="steps">${names.map((n, i) => `<li class="${i < active ? 'done' : i === active ? 'now' : ''}">${n}</li>`).join('')}</ol>`;
}

export async function viewSetup(step) {
  if (!draft.company) draft.company = await settings.company();
  if (!draft.logoTried) {
    draft.logoTried = true;
    draft.logoBlob = draft.logoBlob || (await bundledLogo());
  }
  if (step === 'clients') {
    if (!draft.clients) draft.clients = await presetDrafts();
    return setupClients();
  }
  if (step === 'engineers') return setupEngineers();
  if (step === 'pin') return setupPin();
  if (step === 'terms') return setupTerms();
  return setupCompany();
}

export function companyForm(c, { logoUrl = '' } = {}) {
  const f = (name, label, opts = {}) => `<label class="field"><span>${h(label)}${opts.optional ? ' <em>(optional)</em>' : ''}</span>
    ${opts.area ? `<textarea class="input" name="${name}" rows="3" style="min-height:84px">${h(c[name])}</textarea>`
    : `<input class="input" name="${name}" value="${h(c[name])}" type="${opts.type || 'text'}" ${opts.attrs || ''}>`}</label>`;
  return `
    <div class="logo-pick">
      <div class="logo-box" id="logoBox">${logoUrl ? `<img src="${logoUrl}" alt="Sanidrain logo">` : '<span>Sanidrain</span>'}</div>
      <div><p class="hint" style="margin:0">This edition is for Sanidrain only: the company name, website and logo are fixed. They’re shown on Sanidrain’s own reports, and as “carried out by” on client reports.</p></div>
    </div>
    ${f('name', 'Company name', { attrs: 'readonly aria-readonly="true"' })}
    <div class="field"><span>Trades</span>
      <div class="trade-lock">${TRADES.map((t) => `<span>${h(t.name)}</span>`).join('')}</div>
      <p class="hint" style="margin-top:-8px">This edition is set up for drainage and pest control only. The stock list and ready-made items show what fits.</p>
    </div>
    ${f('address', 'Address', { area: true })}
    <div class="row2">${f('phone', 'Phone', { type: 'tel' })}${f('email', 'Email', { type: 'email' })}</div>
    ${f('website', 'Website', { attrs: 'readonly aria-readonly="true"' })}
    <div class="row2">${f('vatNumber', 'VAT number', { optional: true })}${f('regNumber', 'Company reg. no.', { optional: true })}</div>
    <div class="row2">
      <label class="field"><span>VAT rate on materials %</span><input class="input" name="vatRate" type="number" inputmode="decimal" step="0.1" min="0" value="${h(c.vatRate)}"></label>
      <label class="field"><span>Currency</span><select class="input" name="currency">
        ${['EUR', 'GBP', 'USD'].map((x) => `<option ${c.currency === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    </div>`;
}

export function readCompanyForm(form, base) {
  const fd = new FormData(form);
  const d = Object.fromEntries(fd);
  return { ...base, ...d, trades: LOCKED_TRADES, name: SANIDRAIN.name, website: SANIDRAIN.website, vatRate: Number(d.vatRate) || 0 };
}

export function wireLogo(onPick, onRemove) {
  if (!$('#logoBtn')) return; // the Sanidrain logo is fixed
  $('#logoBtn').onclick = async () => {
    const file = await pickFile('image/*');
    if (!file) return;
    try {
      const blob = await processLogo(file);
      onPick(blob, URL.createObjectURL(blob));
    } catch (e) { toast(friendlyError(e)); }
  };
  $('#logoDel')?.addEventListener('click', onRemove);
}

function setupCompany() {
  const url = draft.logoBlob ? URL.createObjectURL(draft.logoBlob) : '';
  render(`<header class="bar"><button class="icon-btn" data-go="/" aria-label="Back">${ICON.back}</button><h1>Sanidrain</h1></header>
    <main>${steps(0)}<form class="card" id="f">${companyForm(draft.company, { logoUrl: url })}</form></main>
    <div class="actions"><div class="fab-row"><button class="btn go" id="next">Next</button></div></div>`);
  wireLogo((blob) => { draft.company = readCompanyForm($('#f'), draft.company); draft.logoBlob = blob; setupCompany(); },
    () => { draft.company = readCompanyForm($('#f'), draft.company); draft.logoBlob = null; setupCompany(); });
  $('#next').onclick = () => {
    draft.company = readCompanyForm($('#f'), draft.company);
    if (!draft.company.name) { toast('Enter your company name.'); $('[name=name]').focus(); return; }
    go('/setup/clients');
  };
}

function setupClients() {
  const draw = () => {
    const urls = draft.clients.map((c) => (c.logoBlob ? URL.createObjectURL(c.logoBlob) : ''));
    render(`<header class="bar"><button class="icon-btn" data-go="/setup/company" aria-label="Back">${ICON.back}</button><h1>Client companies</h1></header>
      <main>${steps(1)}<div class="card">
        <h2>Who does Sanidrain work for?</h2>
        <p class="hint">The companies you work for as a contractor. Their survey reports come out in their own layout, with their logo. The ones from your sample reports are already here: remove any you don’t need. Sanidrain’s own customers are always there.</p>
        <div id="list">${draft.clients.map((c, i) => `<div class="eng-row">
          <span class="client-logo">${urls[i] ? `<img src="${urls[i]}" alt="">` : 'No logo'}</span>
          <input class="input" data-i="${i}" value="${h(c.name)}" placeholder="Company name" autocapitalize="words">
          <button class="btn small" data-logo="${i}">${urls[i] ? 'Change' : 'Logo'}</button>
          <button class="icon-btn dark" data-del="${i}" aria-label="Remove">×</button></div>`).join('')}</div>
        <button class="btn small" id="add">Add a client company</button>
        <p class="hint" style="margin-top:12px">You can add more later, and choose each client’s report layout, extra fields and email addresses, in Settings → Client companies.</p>
      </div></main>
      <div class="actions"><div class="fab-row"><button class="btn go" id="next">${draft.clients.length ? 'Next' : 'Skip for now'}</button></div></div>`);
    $$('[data-i]').forEach((inp) => inp.addEventListener('input', () => { draft.clients[inp.dataset.i].name = inp.value; }));
    $$('[data-del]').forEach((b) => b.addEventListener('click', () => { draft.clients.splice(Number(b.dataset.del), 1); draw(); }));
    $$('[data-logo]').forEach((b) => b.addEventListener('click', async () => {
      const file = await pickFile('image/*');
      if (!file) return;
      try { draft.clients[b.dataset.logo].logoBlob = await processLogo(file); draw(); } catch (e) { toast(friendlyError(e)); }
    }));
    $('#add').onclick = () => { draft.clients.push({ id: uuid(), name: '', logoBlob: null }); draw(); $$('[data-i]').at(-1).focus(); };
    $('#next').onclick = () => {
      draft.clients = draft.clients.map((c) => ({ ...c, name: c.name.trim() })).filter((c) => c.name);
      go('/setup/engineers');
    };
  };
  draw();
}


function setupEngineers() {
  if (!draft.engineers.length) draft.engineers = [{ id: uuid(), name: '' }];
  const draw = () => {
    render(`<header class="bar"><button class="icon-btn" data-go="/setup/clients" aria-label="Back">${ICON.back}</button><h1>Engineers</h1></header>
      <main>${steps(2)}<div class="card">
        <h2>Who uses the app?</h2>
        <p class="hint">Add yourself first. Engineers pick their name when they start a job, and it goes on the report.</p>
        <div id="list">${draft.engineers.map((e, i) => `<div class="eng-row">
          <input class="input" data-i="${i}" value="${h(e.name)}" placeholder="${i === 0 ? 'Your name' : 'Engineer name'}" autocapitalize="words">
          ${i > 0 ? `<button class="icon-btn dark" data-del="${i}" aria-label="Remove">×</button>` : ''}</div>`).join('')}</div>
        <button class="btn small" id="add">Add another engineer</button>
      </div></main>
      <div class="actions"><div class="fab-row"><button class="btn go" id="next">Next</button></div></div>`);
    $$('[data-i]').forEach((inp) => inp.addEventListener('input', () => { draft.engineers[inp.dataset.i].name = inp.value; }));
    $$('[data-del]').forEach((b) => b.addEventListener('click', () => { draft.engineers.splice(Number(b.dataset.del), 1); draw(); }));
    $('#add').onclick = () => { draft.engineers.push({ id: uuid(), name: '' }); draw(); $$('[data-i]').at(-1).focus(); };
    $('#next').onclick = () => {
      draft.engineers = draft.engineers.map((e) => ({ ...e, name: e.name.trim() })).filter((e) => e.name);
      if (!draft.engineers.length) { draft.engineers = [{ id: uuid(), name: '' }]; draw(); toast('Enter your name.'); return; }
      go('/setup/pin');
    };
  };
  draw();
}

function setupPin() {
  render(`<header class="bar"><button class="icon-btn" data-go="/setup/engineers" aria-label="Back">${ICON.back}</button><h1>Admin PIN</h1></header>
    <main>${steps(3)}<div class="card">
      <h2>Protect your settings</h2>
      <p>Choose a 6-digit admin PIN. It’s needed to change company details, client companies and their report layouts, terms, email settings, materials and stock, and to restore backups.</p>
      <p class="hint">Engineers can still do site surveys and jobs, add materials and get sign-offs without it.</p>
    </div></main>
    <div class="actions"><div class="fab-row"><button class="btn go" id="pin">Choose PIN</button></div></div>`);
  $('#pin').onclick = async () => {
    const pin = await chooseNewPin();
    if (!pin) return;
    draft.pin = pin;
    go('/setup/terms');
  };
}

function setupTerms() {
  if (!draft.pin) { go('/setup/pin', { replace: true }); return; }
  render(`<header class="bar"><button class="icon-btn" data-go="/setup/pin" aria-label="Back">${ICON.back}</button><h1>Terms and conditions</h1></header>
    <main>${steps(4)}<div class="card">
      <h2>Your terms and conditions</h2>
      <p class="hint">Printed on Sanidrain’s job reports (and on client reports set to use them). Customers tick that they accept them before signing. This template is based on the terms on sanidrain.ie: check it before use. You can change it any time in Settings.</p>
      <textarea class="input terms-edit" id="terms">${h(draft.terms)}</textarea>
    </div></main>
    <div class="actions"><div class="fab-row"><button class="btn go" id="finish">Finish setup</button></div></div>`);
  $('#finish').onclick = async () => {
    draft.terms = $('#terms').value;
    const btn = $('#finish');
    btn.disabled = true;
    try {
      const company = { ...draft.company };
      if (draft.logoBlob) {
        company.logoId = 'company-logo';
        await db.putBlob({ id: 'company-logo', jobId: null, kind: 'logo', blob: draft.logoBlob });
      }
      await settings.saveCompany(company);
      for (const c of draft.clients || []) {
        let logoId = null;
        if (c.logoBlob) {
          logoId = clientLogoId(c.id);
          await db.putBlob({ id: logoId, jobId: null, kind: 'logo', blob: c.logoBlob });
        }
        await saveClient(c.preset ? { ...clientFromPreset(c.preset, c.id), name: c.name, logoId } : { id: c.id, name: c.name, logoId });
      }
      await settings.saveEngineers(draft.engineers);
      await settings.setCurrentEngineer(draft.engineers[0].id);
      await savePin(draft.pin);
      await settings.saveTerms({ text: draft.terms, requireAcceptance: true });
      await db.set('setupDone', true);
      toast(`${company.name} is set up`);
      go('/', { replace: true });
    } catch (e) {
      toast(friendlyError(e));
      btn.disabled = false;
    }
  };
}

// ---------------------------------------------------------------- restore (shared with Settings)

export async function restoreFromFile({ fromWelcome = false, bytes = null, label = '' } = {}) {
  if (isDemo()) { toast('Leave the demo first, then restore your backup.', 5000); return; }
  let data = bytes;
  if (!data) {
    const file = await pickFile('*/*');
    if (!file) return;
    data = new Uint8Array(await file.arrayBuffer());
    label = file.name;
  }
  let decoded = null;
  while (!decoded) {
    const pw = await askText({ title: 'Backup password', text: label ? `${label} (${formatBytes(data.length)})` : '', label: 'Password', type: 'password', ok: 'Open backup' });
    if (pw === null) return;
    try {
      decoded = await readBackupFile(data, pw);
    } catch (e) {
      toast(friendlyError(e));
      if (!/password/i.test(e.message || '')) return;
    }
  }
  if (decoded.meta.demo) {
    if (!(await ask({ title: 'Open the demo?', text: 'It’s made-up data and opens separately. Your real data stays on this device, untouched, and doesn’t sync while the demo is open. Tap Leave demo at the top to go back.', ok: 'Open demo' }))) return;
    try {
      await startDemo(decoded.meta);
      location.hash = '#/';
      location.reload();
    } catch (e) { toast(friendlyError(e)); }
    return;
  }
  const info = describeBackup(decoded.meta);
  const mode = await sheet(`<h3>Restore this backup?</h3>
    <dl class="kv">
      <dt>Company</dt><dd>${h(info.company || '—')}</dd>
      <dt>Made</dt><dd>${h(formatDateTime(info.createdAt))}</dd>
      <dt>Surveys and jobs</dt><dd>${info.jobs} (${info.signedJobs} signed)</dd>
      <dt>Photos</dt><dd>${info.includesPhotos ? info.photos : 'Not included'}</dd>
      <dt>Materials</dt><dd>${info.materials}</dd>
    </dl>
    <div class="choice">
      <label><input type="radio" name="mode" value="all" checked><span><strong>Everything</strong><br>Jobs, photos, materials and settings. ${fromWelcome ? '' : 'Replaces everything on this device.'}</span></label>
      <label><input type="radio" name="mode" value="setup"><span><strong>Company setup only</strong><br>Company details, client companies and their logos, terms, email settings, engineers, PIN and materials. ${fromWelcome ? 'For another engineer’s phone or tablet.' : 'Keeps the jobs on this device.'}</span></label>
    </div>
    <div class="btns"><button class="btn" data-a="0">Cancel</button><button class="btn primary" data-a="1">Restore</button></div>`, (s, close) => {
    s.querySelector('[data-a="0"]').onclick = () => close(null);
    s.querySelector('[data-a="1"]').onclick = () => close(s.querySelector('input[name=mode]:checked').value);
  });
  if (!mode) return;
  try {
    await restoreBackup(decoded, mode);
    toast(mode === 'all' ? 'Backup restored' : 'Company setup restored');
    setTimeout(() => { location.hash = '#/'; location.reload(); }, 600);
  } catch (e) {
    toast(friendlyError(e));
  }
}
