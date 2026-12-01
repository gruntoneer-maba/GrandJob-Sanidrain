// Settings and admin screens (admin ones need the 6-digit PIN).
import { helpButton } from './views-help.js';
import { MS_MAIL, currentMailAuth, microsoftMailReady, signInMail, signOutMail } from './mail-auth.js';
import { db } from './db.js';
import { settings, DEFAULT_TERMS, DEFAULT_EMAIL, DEFAULT_SURVEY_EMAIL, formatMoney } from './settings.js';
import { adminClients, adminClient } from './admin-clients.js';
import { adminCloud } from './admin-cloud.js';
import { viewHq } from './views-hq.js';
import { adminTools, adminTool } from './views-tools.js';
import { viewInvoices, viewInvoice, adminInvoicing } from './views-invoices.js';
import { toolWarnings } from './tools.js';
import { placeLabel } from './cloud-places.js';
import { allClients } from './clients.js';
import { APP_TITLE } from './brand.js';
import { CREDITS, MADE_BY, MADE_FOR } from './credits.js';
import { isLowStock, newFieldId } from './materials.js';
import { UNITS, libraryFor, tradeName, searchMatch } from './trades.js';
import { viewRequests, viewStockSync, locationTable, syncStrip, wireSyncStrip } from './views-stock.js';
import { stockSettings, stockLevels, syncSettings, syncConfigured, transferStock, syncSoon } from './stock-service.js';
import { locations, WAREHOUSE } from './stock.js';
import { formatDateTime } from './report.js';
import { requireAdmin, isAdminUnlocked, lockAdmin, chooseNewPin, savePin, verifyPinEntry } from './admin-lock.js';
import { companyForm, readCompanyForm, wireLogo, restoreFromFile } from './setup.js';
import {
  runBackup, backupMessage, createBackupBytes, listLocalBackups, readLocalBackup, sendTestEmail,
  archiveCandidates, archiveJobs, copyMissingPdfs, storageUse,
} from './services.js';
import { backupFileName } from './backup.js';
import * as native from './native.js';
import { CONFIG } from './config.js';
import { licence, installId, hqInstallId, activate } from './licence.js';
import { hqStatus, canDoHq } from './stock-service.js';
import {
  h, $, $$, render, go, bar, row, toast, ask, askText, sheet, pinPad, uuid, friendlyError, formatBytes, ICON, onLeave,
  combo, unitCombo,
} from './ui.js';

const saveBar = (label = 'Save') => `<div class="actions"><div class="fab-row"><button class="btn go" id="save">${h(label)}</button></div></div>`;

// ---------------------------------------------------------------------------
// Settings home
// ---------------------------------------------------------------------------

export async function viewSettings() {
  const [engineers, current, company, backup, clients] = await Promise.all([
    settings.engineers(), settings.currentEngineer(), settings.company(), settings.backup(), allClients(),
  ]);
  const others = clients.filter((c) => !c.self);
  const unlocked = isAdminUnlocked();
  const lic = await licence();
  const hq = await hqStatus();
  const hqOk = !hq.mode || hq.me;
  const version = CONFIG.VERSION.startsWith('__') ? 'development build' : CONFIG.VERSION;
  const lowCount = (await db.allMaterials()).filter((m) => m.active !== false && isLowStock(m)).length;
  const lock = unlocked ? '' : `<span class="row-lock">${ICON.lock}</span>`;
  render(`${bar({ title: 'Settings', back: '/' })}
    <main>
      <div class="card">
        <h2>This phone</h2>
        <label class="field"><span>Engineer using this device</span><select class="input" id="eng">
          ${engineers.map((e) => `<option value="${h(e.id)}" ${e.id === current?.id ? 'selected' : ''}>${h(e.name)}</option>`).join('')}
        </select></label>
        <p class="hint">New jobs start with this engineer.</p>
      </div>
      ${hqOk ? `<div class="card rows">${row('/admin/hq', 'HQ dashboard', hq.me ? `HQ device for ${hq.name}` : 'Jobs, visits, stock, tools and invoices at a glance')}</div>` : ''}
      <div class="card rows">
        ${(await stockSettings()).mode === 'locations' ? row('/van', 'My van stock', 'See what’s in your van and request stock from HQ') : ''}
        ${row('/customers', 'Customers and sites', 'Saved customers fill in new surveys and jobs')}
        ${row('/visits', 'Repeat visits', 'Contracts with regular visits, and what’s due')}
        ${row('/tools', 'My tools', 'Tools booked out to you: check them, report a problem')}
        ${row('/help', 'Help and manual', 'How everything works, set-up guides for your IT admin, and the manual as a PDF')}
      </div>
      <div class="card rows">
        <h2>Admin ${unlocked ? '<span class="pill">Unlocked</span>' : ''}</h2>
        ${row('/admin/company', 'Company details', company.name)}
        ${row('/admin/clients', 'Client companies', others.length ? `${others.length} client${others.length === 1 ? '' : 's'}: ${others.map((c) => c.name).join(', ')}` : 'Add the companies Sanidrain works for')}
        ${row('/admin/terms', 'Terms and conditions')}
        ${row('/admin/email', 'Email', settings.smtpReady(await settings.smtp()) ? 'Sending directly' : 'Not set up: uses the email app')}
        ${hqOk ? `${row('/admin/materials', 'Materials and stock', lowCount ? `${lowCount} low on stock` : '', lowCount ? '<span class="badge">!</span>' : '')}
        ${row('/admin/invoices', 'Invoices and quotes', await invoiceSummary())}
        ${row('/admin/tools', 'Tool register', await toolsSummary(), (await toolsWarn()) ? '<span class="badge">!</span>' : '')}` : ''}
        ${row('/admin/engineers', 'Engineers', `${engineers.length} engineer${engineers.length === 1 ? '' : 's'}`)}
        ${row('/admin/backup', 'Backup and restore', backup.lastBackupAt ? `Last backup ${formatDateTime(backup.lastBackupAt)}` : 'Not backed up yet')}
        ${row('/admin/cloud', 'Cloud storage', await cloudSummary(backup))}
        <button class="row" id="pin"><span class="row-main"><span class="row-title">Change admin PIN</span></span>${lock}</button>
        ${unlocked ? '<button class="row" id="lock"><span class="row-main"><span class="row-title">Lock admin settings now</span></span></button>' : ''}
      </div>
      <div class="card about">
        <h2>About</h2>
        <p><strong>${h(APP_TITLE)}</strong><br>Version ${h(version)}</p>
        <p class="hint" id="licenceInfo">${lic.ok ? `Activated${lic.name ? ` for ${h(lic.name)}` : ''}${lic.expires ? ` until ${h(lic.expires)}` : ''}` : 'Not activated'} · Install ID ${h(await installId())}${hq.me ? ' · <strong>HQ device</strong>' : ''}</p>
        ${hq.me ? '' : '<p><button class="link" id="becomeHq">Make this an HQ device</button></p>'}
        <p>Site surveys, job reports and sign-off for Sanidrain’s drain cleaning and pest control work, in each client company’s own layout. Your data stays on this device and in the backups and cloud folders you choose. No tracking or analytics.</p>
        <p><button class="link" data-go="/help/privacy">Privacy and data protection (GDPR)</button></p>
        <p>Made by <strong>${h(MADE_BY)}</strong> for <strong>${h(MADE_FOR)}</strong>.<br>© ${new Date().getFullYear()} ${h(CONFIG.COMPANY_LEGAL.replace(/\.$/, ""))}. All rights reserved.</p>
        <details class="credits"><summary>Credits and licences</summary><dl>${CREDITS.map(([k, v]) => `<dt>${h(k)}</dt><dd>${h(v)}</dd>`).join('')}</dl></details>
      </div>
    </main>`);
  $('#eng').onchange = async (e) => { await settings.setCurrentEngineer(e.target.value); toast('Saved'); };
  $('#becomeHq')?.addEventListener('click', async () => {
    const id = await hqInstallId();
    const code = await sheet(`<h3>Make this an HQ device</h3>
      <p>HQ devices approve van requests, manage warehouse stock, the materials list and the tool register, and make invoices. Other devices accept those changes only from HQ devices.</p>
      <div class="field"><span>1. Send this HQ ID to whoever makes activation codes</span><div class="install-id" style="font-size:24px">${h(id)}</div></div>
      <label class="field"><span>2. Paste the HQ activation code you get back</span><textarea class="input" id="hqc" rows="4" style="font-family:monospace;font-size:13px" spellcheck="false" autocapitalize="off"></textarea></label>
      <p class="error-text" id="hqe" hidden></p>
      <div class="btns"><button class="btn" data-a="copy">Copy HQ ID</button><button class="btn go" data-a="go">Activate as HQ</button></div>
      <button class="btn block" data-a="0" style="margin-top:8px">Cancel</button>`, (s2, close) => {
      s2.querySelector('[data-a="0"]').onclick = () => close(null);
      s2.querySelector('[data-a="copy"]').onclick = async () => { const { copyText } = await import('./native.js'); await copyText(id); toast('HQ ID copied'); };
      s2.querySelector('[data-a="go"]').onclick = async () => {
        const r = await activate(s2.querySelector('#hqc').value);
        const err = s2.querySelector('#hqe');
        if (!r.ok) { err.textContent = r.reason; err.hidden = false; return; }
        if (!r.hq) { err.textContent = 'That code works, but it isn’t an HQ code for this HQ ID. Ask for one with “HQ device” ticked.'; err.hidden = false; return; }
        close(r);
      };
    });
    if (code) { toast(`This is now an HQ device for ${code.name}`, 5000); viewSettings(); }
  });
  $('#pin').onclick = async () => {
    const ok = await pinPad({ title: 'Current admin PIN', text: 'Enter your current PIN first.', check: verifyPinEntry });
    if (!ok) return;
    const pin = await chooseNewPin('Choose a new admin PIN');
    if (!pin) return;
    await savePin(pin);
    toast('Admin PIN changed');
  };
  $('#lock')?.addEventListener('click', () => { lockAdmin(); viewSettings(); });
}

// ---------------------------------------------------------------------------
// Admin pages
// ---------------------------------------------------------------------------

/** Admin screens that, once there are HQ devices, only HQ devices may use. */
export const HQ_PAGES = new Set(['hq', 'materials', 'material', 'requests', 'tools', 'tool', 'invoices', 'invoice', 'invoicing']);


async function notHqScreen() {
  const s = await hqStatus();
  const names = [...new Set(s.hqDevices.map((d) => d.hq?.name).filter(Boolean))];
  render(`${bar({ title: 'HQ only', back: '/settings' })}
    <main><div class="card">
      <h2>Only HQ devices can do this</h2>
      <p>Approving van requests, warehouse stock, the materials list, the tool register and invoices can only be done on an HQ device${names.length ? `: ${h(names.join(', '))}` : ''}.</p>
      <p class="hint">Changes like these made on other devices are ignored by every device, even with the admin PIN. To make this device an HQ device, see <strong>Settings → About → Make this an HQ device</strong>.</p>
    </div></main>`);
}

export async function viewAdmin(page, sub) {
  if (!(await requireAdmin())) { go('/settings', { replace: true }); return; }
  if (HQ_PAGES.has(page) && !(await canDoHq())) { notHqScreen(); return; }
  switch (page) {
    case 'company': return adminCompany();
    case 'clients': return adminClients();
    case 'client': return adminClient(sub);
    case 'terms': return adminTerms();
    case 'email': return adminEmail();
    case 'materials': return adminMaterials();
    case 'material': return adminMaterial(sub);
    case 'fields': return adminFields();
    case 'engineers': return adminEngineers();
    case 'requests': return viewRequests();
    case 'sync': return viewStockSync();
    case 'backup': return adminBackup();
    case 'cloud': return adminCloud();
    case 'hq': return viewHq();
    case 'tools': return adminTools();
    case 'invoices': return viewInvoices();
    case 'invoice': return viewInvoice(sub);
    case 'invoicing': return adminInvoicing();
    case 'tool': return adminTool(sub);
    default: go('/settings', { replace: true });
  }
}

// ---- company ---------------------------------------------------------------

async function adminCompany() {
  let company = await settings.company();
  const logoRec = await db.getBlob(company.logoId);
  let logoBlob = logoRec?.blob || null;
  let logoUrl = logoBlob ? URL.createObjectURL(logoBlob) : '';
  onLeave(() => logoUrl && URL.revokeObjectURL(logoUrl));
  const draw = () => {
    render(`${bar({ title: 'Company details', back: '/settings' })}
      <main><form class="card" id="f">${companyForm(company, { logoUrl })}</form>
      <p class="hint">Changes apply to new reports. Signed jobs keep the details they were signed with.</p></main>${saveBar()}`);
    wireLogo((blob, url) => { company = readCompanyForm($('#f'), company); logoBlob = blob; logoUrl = url; draw(); },
      () => { company = readCompanyForm($('#f'), company); logoBlob = null; logoUrl = ''; draw(); });
    $('#save').onclick = async () => {
      company = readCompanyForm($('#f'), company);
      if (!company.name) { toast('Enter your company name.'); return; }
      if (logoBlob) {
        company.logoId = 'company-logo';
        await db.putBlob({ id: 'company-logo', jobId: null, kind: 'logo', blob: logoBlob });
      } else if (company.logoId) {
        await db.deleteBlob(company.logoId);
        company.logoId = null;
      }
      await settings.saveCompany(company);
      toast('Company details saved');
      go('/settings');
    };
  };
  draw();
}

// ---- terms -----------------------------------------------------------------

async function adminTerms() {
  const t = await settings.terms();
  render(`${bar({ title: 'Terms and conditions', back: '/settings' })}
    <main><div class="card">
      <p class="hint">Printed on every report and shown to the customer before they sign. ${t.updatedAt ? `Last changed ${h(formatDateTime(t.updatedAt))}.` : ''}</p>
      <p class="hint">Clause 10 is the data protection (GDPR) statement. <strong>{company}</strong> and <strong>{email}</strong> are filled in with the company the report is issued by: Sanidrain for its own customers, or the client company on its reports. Have the wording checked by whoever handles GDPR for Sanidrain.</p>
      <textarea class="input terms-edit" id="terms">${h(t.text)}</textarea>
      <label class="agree"><input type="checkbox" id="req" ${t.requireAcceptance !== false ? 'checked' : ''}><span>Customer must tick “I accept the terms” before signing</span></label>
      <button class="link" id="reset">Start again from the template</button>
    </div>
    <p class="hint">Signed jobs keep the terms they were signed under.</p></main>${saveBar()}`);
  $('#reset').onclick = async () => {
    if (await ask({ title: 'Replace with the template?', text: 'Your current text will be replaced. Nothing is saved until you tap Save.', ok: 'Replace' })) $('#terms').value = DEFAULT_TERMS;
  };
  $('#save').onclick = async () => {
    await settings.saveTerms({ text: $('#terms').value, requireAcceptance: $('#req').checked });
    toast('Terms saved');
    go('/settings');
  };
}

// ---- email -----------------------------------------------------------------

const PRESETS = {
  gmail: { host: 'smtp.gmail.com', port: 587, security: 'starttls', note: 'Use an app password: Google Account → Security → 2-Step Verification → App passwords.' },
  outlook: { host: 'smtp.office365.com', port: 587, security: 'starttls', note: 'Microsoft 365 / Outlook.com. Your admin may need to allow “Authenticated SMTP” for this mailbox, with either way of signing in.' },
  custom: { note: 'Your email provider lists these as “outgoing mail (SMTP)” settings.' },
};

async function adminEmail() {
  const [s, tpl, stpl] = await Promise.all([settings.smtp(), settings.email(), settings.surveyEmail()]);
  render(`${bar({ title: 'Email', back: '/settings', right: helpButton('email') })}
    <main>
      <form class="card" id="f">
        <h2>Send reports directly</h2>
        <p class="hint">Reports go straight from the app through your email account. If this isn’t set up, the app opens your email app instead.</p>
        <label class="field"><span>Email provider</span><select class="input" id="preset">
          <option value="custom">Other / my own domain</option><option value="gmail">Gmail / Google Workspace</option><option value="outlook">Outlook / Microsoft 365</option>
        </select></label>
        <p class="hint" id="presetNote"></p>
        <fieldset class="field" id="msChoice" hidden><legend>How the app signs in</legend>
          <label class="check"><input type="radio" name="auth" value="microsoft" ${s.auth === 'microsoft' ? 'checked' : ''}> <span><strong>Sign in with Microsoft</strong> (recommended). No password is stored in the app</span></label>
          <label class="check"><input type="radio" name="auth" value="password" ${s.auth !== 'microsoft' ? 'checked' : ''}> <span>Mailbox password (SMTP AUTH). Microsoft is switching this off</span></label>
        </fieldset>
        <div id="msBox" class="ms-box" hidden>
          <p id="msStatus" class="hint"></p>
          <div class="btn-row"><button type="button" class="btn small" id="msSignIn">Sign in with Microsoft</button>
          <button type="button" class="link" id="msSignOut" hidden>Sign out</button></div>
        </div>
        <div id="pwFields">
        <label class="field"><span>SMTP server</span><input class="input" name="host" value="${h(s.host)}" placeholder="smtp.example.ie" autocapitalize="off"></label>
        <div class="row2">
          <label class="field"><span>Port</span><input class="input" name="port" type="number" inputmode="numeric" value="${h(s.port)}"></label>
          <label class="field"><span>Security</span><select class="input" name="security">
            <option value="starttls" ${s.security === 'starttls' ? 'selected' : ''}>STARTTLS (587)</option>
            <option value="ssl" ${s.security === 'ssl' ? 'selected' : ''}>SSL/TLS (465)</option>
            <option value="none" ${s.security === 'none' ? 'selected' : ''}>None</option></select></label>
        </div>
        <label class="field"><span>Username</span><input class="input" name="username" value="${h(s.username)}" autocapitalize="off" autocomplete="off"></label>
        <label class="field"><span>Password</span><div class="pw"><input class="input" name="password" type="password" value="${h(s.password)}" autocomplete="new-password"><button type="button" class="link" id="showpw">Show</button></div></label>
        </div>
        <div class="row2">
          <label class="field"><span>From name</span><input class="input" name="fromName" value="${h(s.fromName)}"></label>
          <label class="field"><span>From email</span><input class="input" name="fromEmail" type="email" value="${h(s.fromEmail)}" autocapitalize="off"></label>
        </div>
        <label class="field"><span>Reply-to <em>(optional)</em></span><input class="input" name="replyTo" type="email" value="${h(s.replyTo)}" autocapitalize="off"></label>
        <label class="field"><span>Always copy (CC) <em>(optional, e.g. the office)</em></span><input class="input" name="defaultCc" value="${h(s.defaultCc)}" autocapitalize="off"></label>
        <button type="button" class="btn small" id="test">Send a test email</button>
        <p class="hint" style="margin-top:8px">The password is stored on this device and in your encrypted backups only.</p>
      </form>
      <form class="card" id="t">
        <h2>Job report email wording</h2>
        <label class="field"><span>Subject</span><input class="input" name="subject" value="${h(tpl.subject)}"></label>
        <label class="field"><span>Message</span><textarea class="input" name="body" rows="8">${h(tpl.body)}</textarea></label>
      </form>
      <form class="card" id="st">
        <h2>Site survey email wording</h2>
        <label class="field"><span>Subject</span><input class="input" name="subject" value="${h(stpl.subject)}"></label>
        <label class="field"><span>Message</span><textarea class="input" name="body" rows="7">${h(stpl.body)}</textarea></label>
        <p class="hint">Fill-ins: {customer} {address} {client} {clientRef} {ref} {company} {engineer} {date} {job}</p>
        <button type="button" class="link" id="resetTpl">Reset wording</button>
      </form>
    </main>${saveBar()}`);
  const f = $('#f');
  const authMode = () => ($('#preset').value === 'outlook' ? (f.querySelector('[name=auth]:checked')?.value || 'password') : 'password');
  const read = () => {
    const d = Object.fromEntries(new FormData(f));
    const out = { ...s, ...d, auth: authMode(), port: Number(d.port) || 587, host: d.host.trim(), fromEmail: d.fromEmail.trim() };
    if (out.auth === 'microsoft') Object.assign(out, { host: MS_MAIL.host, port: MS_MAIL.port, security: 'starttls', password: '' });
    return out;
  };
  const notePreset = () => { $('#presetNote').textContent = PRESETS[$('#preset').value].note; };
  const showAuth = async () => {
    const outlook = $('#preset').value === 'outlook';
    $('#msChoice').hidden = !outlook;
    const ms = authMode() === 'microsoft';
    $('#msBox').hidden = !ms;
    $('#pwFields').hidden = ms;
    if (!ms) return;
    const a = await currentMailAuth();
    $('#msStatus').textContent = !microsoftMailReady() ? 'Microsoft sign-in isn’t set up in this build yet. See Help → Sending reports by email.'
      : a?.account ? `Signed in as ${a.account}. Reports are sent from this mailbox.` : 'Not signed in yet on this device.';
    $('#msSignIn').textContent = a?.account ? 'Sign in with a different account' : 'Sign in with Microsoft';
    $('#msSignIn').disabled = !microsoftMailReady();
    $('#msSignOut').hidden = !a?.account;
  };
  $('#preset').value = s.auth === 'microsoft' || s.host === 'smtp.office365.com' ? 'outlook' : s.host === 'smtp.gmail.com' ? 'gmail' : 'custom';
  notePreset();
  showAuth();
  $('#preset').onchange = () => {
    const p = PRESETS[$('#preset').value];
    if (p.host) { f.host.value = p.host; f.port.value = p.port; f.security.value = p.security; }
    notePreset();
    showAuth();
  };
  f.querySelectorAll('[name=auth]').forEach((r) => r.addEventListener('change', showAuth));
  $('#msSignIn').onclick = async () => {
    try {
      toast('Finish signing in in the browser…', 60000);
      const a = await signInMail();
      if (!f.fromEmail.value) f.fromEmail.value = a.account;
      f.username.value = a.account;
      toast(`Signed in as ${a.account}`);
    } catch (e) {
      toast(friendlyError(e), 8000);
    }
    showAuth();
  };
  $('#msSignOut').onclick = async () => { await signOutMail(); toast('Signed out of Microsoft on this device'); showAuth(); };
  f.security.onchange = () => { f.port.value = f.security.value === 'ssl' ? 465 : 587; };
  $('#showpw').onclick = () => {
    const show = f.password.type === 'password';
    f.password.type = show ? 'text' : 'password';
    $('#showpw').textContent = show ? 'Hide' : 'Show';
  };
  f.username.addEventListener('change', () => { if (!f.fromEmail.value && f.username.value.includes('@')) f.fromEmail.value = f.username.value; });
  $('#resetTpl').onclick = () => {
    $('#t').subject.value = DEFAULT_EMAIL.subject; $('#t').body.value = DEFAULT_EMAIL.body;
    $('#st').subject.value = DEFAULT_SURVEY_EMAIL.subject; $('#st').body.value = DEFAULT_SURVEY_EMAIL.body;
  };
  $('#test').onclick = async () => {
    const cfg = read();
    if (!settings.smtpReady(cfg)) { toast(cfg.auth === 'microsoft' ? 'Fill in the from email first.' : 'Fill in the server, port and from email first.'); return; }
    if (cfg.auth === 'microsoft' && !(await currentMailAuth())?.account) { toast('Sign in with Microsoft first.'); return; }
    if (!native.canSendSmtp()) { toast(`Test emails work in the ${APP_TITLE} app on Android or Windows.`); return; }
    const to = await askText({ title: 'Send a test email', label: 'Send to', type: 'email', value: cfg.fromEmail, ok: 'Send test' });
    if (!to) return;
    toast('Sending…', 20000);
    try {
      await sendTestEmail(cfg, to.trim());
      toast(`Test email sent to ${to.trim()}`);
    } catch (e) {
      toast(friendlyError(e), 8000);
    }
  };
  $('#save').onclick = async () => {
    await settings.saveSmtp(read());
    const t = Object.fromEntries(new FormData($('#t')));
    await settings.saveEmail({ subject: t.subject, body: t.body });
    const st = Object.fromEntries(new FormData($('#st')));
    await settings.saveSurveyEmail({ subject: st.subject, body: st.body });
    toast('Email settings saved');
    go('/settings');
  };
}

// ---- materials -------------------------------------------------------------

async function adminMaterials() {
  const [items, company, ss, sync, levels, requests, engineers] = await Promise.all([
    db.allMaterials(), settings.company(), stockSettings(), syncSettings(), stockLevels(), db.allRequests(), settings.engineers(),
  ]);
  const waiting = requests.filter((r) => r.status === 'requested').length;
  const total = (m) => levels.get(m.id)?.total ?? m.stock ?? 0;
  const vansQty = (m) => Object.entries(levels.get(m.id)?.byLoc || {}).filter(([k]) => k !== WAREHOUSE).reduce((a, [, v]) => a + v, 0);
  render(`${bar({ title: 'Materials and stock', back: '/settings', right: helpButton('materials') })}
    <main>
      ${await syncStrip()}
      <div class="card rows" style="margin-bottom:14px">
        ${ss.mode === 'locations' ? row('/admin/requests', 'Van requests', waiting ? `${waiting} waiting for approval` : 'None waiting', waiting ? `<span class="badge">${waiting}</span>` : '') : ''}
        ${row('/admin/sync', 'Stock locations and sync', `${ss.mode === 'locations' ? 'Warehouse and vans' : 'One stock'} · ${syncConfigured(sync) ? `shared (${sync.provider === 'folder' ? 'synced folder' : sync.provider === 'microsoft' ? 'Microsoft 365' : sync.provider === 'google' ? 'Google Drive' : 'Dropbox'})` : 'this device only'}`)}
      </div>
      <input class="search" id="q" type="search" placeholder="Search name or part number">
      <div class="tabs"><button data-f="all" aria-selected="true">All (${items.filter((m) => m.active !== false).length})</button>
        <button data-f="low" aria-selected="false">Low stock (${items.filter((m) => m.active !== false && isLowStock(m)).length})</button>
        <button data-f="off" aria-selected="false">Hidden</button></div>
      <div id="list"></div>
      <div class="card rows" style="margin-top:14px">
        <button class="row" id="bulk"><span class="row-main"><span class="row-title">Add ready-made items</span>
          <span class="row-sub">Common items for ${h((company.trades || []).length ? company.trades.map(tradeName).join(', ') : 'all trades')}</span></span><span class="row-chev">${ICON.chevron}</span></button>
        ${row('/admin/fields', 'Custom fields for materials', 'Add your own fields, e.g. supplier or part number')}</div>
    </main>
    <div class="actions"><div class="fab-row"><button class="btn go" data-go="/admin/material/new">Add material</button></div></div>`);
  let filter = 'all';
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase();
    const list = items.filter((m) => (filter === 'off' ? m.active === false : m.active !== false))
      .filter((m) => filter !== 'low' || isLowStock(m))
      .filter((m) => !q || [m.name, m.sku].some((v) => (v || '').toLowerCase().includes(q)));
    $('#list').innerHTML = list.length ? `<div class="lines card" style="padding:4px 12px">${list.map((m) => `<button class="line" data-id="${h(m.id)}">
      <span class="line-main"><span class="line-name">${h(m.name)}</span>
      <span class="line-sub">${h([m.sku, formatMoney(m.price, company.currency) + (m.unit ? ` / ${m.unit}` : '')].filter(Boolean).join(' · '))}</span>
      ${ss.mode === 'locations' && m.trackStock !== false ? `<span class="line-sub">Warehouse ${h(levels.get(m.id)?.byLoc[WAREHOUSE] || 0)} · in vans ${h(vansQty(m))}</span>` : ''}</span>
      <span class="line-right ${isLowStock({ ...m, stock: total(m) }) || total(m) < 0 ? 'low' : ''}">${m.trackStock === false ? '<span class="tag">Not tracked</span>' : `${h(total(m))} ${h(m.unit || '')}`}</span></button>`).join('')}</div>`
      : `<div class="empty"><strong>${items.length ? 'Nothing here' : 'No materials yet'}</strong>${items.length ? '' : 'Add the parts and materials you use most, with prices and stock levels. “Add ready-made items” below gets you started quickly.'}</div>`;
    $$('[data-id]').forEach((b) => b.addEventListener('click', () => go(`/admin/material/${b.dataset.id}`)));
  };
  $('#q').addEventListener('input', draw);
  wireSyncStrip(adminMaterials);
  $('#bulk').onclick = () => bulkAdd(company, items);
  $$('[data-f]').forEach((b) => b.addEventListener('click', () => {
    filter = b.dataset.f;
    $$('[data-f]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    draw();
  }));
  draw();
}

const NOT_STOCKED_UNITS = ['hour', 'day', 'visit', 'load'];
const NOT_STOCKED = ['call-out charge', 'travel', 'labour', 'waste disposal', 'skip hire', 'key cutting', 'green waste removal'];

async function bulkAdd(company, existing) {
  const have = new Set(existing.map((m) => m.name.toLowerCase()));
  const lib = libraryFor(company.trades || []).filter((i) => !have.has(i.name.toLowerCase()));
  if (!lib.length) { toast('All the ready-made items for your trade are already in your stock list.'); return; }
  const chosen = await sheet(`<h3>Add ready-made items</h3>
    <p>Tick the items you use. You can set prices and stock afterwards.</p>
    <input class="search" id="bq" type="search" placeholder="Search items">
    <p class="hint" style="margin:0"><button type="button" class="link" id="ball">Tick all shown</button> · <button type="button" class="link" id="bnone">Clear</button></p>
    <div class="bulk-list" id="bl"></div>
    <div class="btns"><button type="button" class="btn" data-a="0">Cancel</button><button class="btn primary" id="badd" disabled>Add items</button></div>`, (sh, close) => {
    const picked = new Set();
    const shown = () => lib.filter((i) => searchMatch(`${i.name} ${tradeName(i.trade)}`, sh.querySelector('#bq').value));
    const count = () => {
      const b = sh.querySelector('#badd');
      b.disabled = !picked.size;
      b.textContent = picked.size ? `Add ${picked.size} item${picked.size === 1 ? '' : 's'}` : 'Add items';
    };
    const draw = () => {
      sh.querySelector('#bl').innerHTML = shown().map((i) => `<label><input type="checkbox" data-n="${h(i.name)}" ${picked.has(i.name) ? 'checked' : ''}>
        <span class="bl-name">${h(i.name)}<br><small>${h(i.unit)} · ${h(tradeName(i.trade === 'general' ? 'General' : i.trade))}</small></span></label>`).join('') || '<p class="hint">No matches.</p>';
      sh.querySelectorAll('[data-n]').forEach((c) => c.addEventListener('change', () => {
        if (c.checked) picked.add(c.dataset.n); else picked.delete(c.dataset.n);
        count();
      }));
    };
    sh.querySelector('#bq').addEventListener('input', draw);
    sh.querySelector('#ball').onclick = () => { shown().forEach((i) => picked.add(i.name)); draw(); count(); };
    sh.querySelector('#bnone').onclick = () => { picked.clear(); draw(); count(); };
    sh.querySelector('[data-a="0"]').onclick = () => close(null);
    sh.querySelector('#badd').onclick = () => close(lib.filter((i) => picked.has(i.name)));
    draw();
  });
  if (!chosen?.length) return;
  for (const i of chosen) {
    await db.putMaterial({
      id: uuid(), name: i.name, sku: '', unit: i.unit, price: 0, chargeableDefault: true,
      trackStock: !NOT_STOCKED_UNITS.includes(i.unit) && !NOT_STOCKED.includes(i.name.toLowerCase()),
      stock: 0, lowStock: '', custom: {}, active: true, trades: [i.trade],
    });
  }
  toast(`Added ${chosen.length} item${chosen.length === 1 ? '' : 's'}. Tap each one to set its price and stock.`, 5000);
  adminMaterials();
}

function customInputs(fields, values = {}) {
  return fields.map((f) => {
    const v = values[f.id] ?? '';
    if (f.type === 'yesno') return `<label class="agree"><input type="checkbox" data-cf="${h(f.id)}" ${v ? 'checked' : ''}><span>${h(f.label)}</span></label>`;
    if (f.type === 'choice') return `<label class="field"><span>${h(f.label)}</span><select class="input" data-cf="${h(f.id)}"><option value=""></option>
      ${(f.options || []).map((o) => `<option ${o === v ? 'selected' : ''}>${h(o)}</option>`).join('')}</select></label>`;
    return `<label class="field"><span>${h(f.label)}</span><input class="input" data-cf="${h(f.id)}" ${f.type === 'number' ? 'type="number" inputmode="decimal" step="any"' : ''} value="${h(v)}"></label>`;
  }).join('');
}

function readCustom(fields) {
  const out = {};
  for (const f of fields) {
    const el = $(`[data-cf="${f.id}"]`);
    if (!el) continue;
    out[f.id] = f.type === 'yesno' ? el.checked : f.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value;
  }
  return out;
}

async function adminMaterial(id) {
  const [fields, company, ss, levels, engineers, current] = await Promise.all([
    settings.materialFields(), settings.company(), stockSettings(), stockLevels(), settings.engineers(), settings.currentEngineer(),
  ]);
  const byWho = current?.name || 'HQ';
  const isNew = id === 'new';
  const m = isNew
    ? { id: uuid(), name: '', sku: '', unit: 'each', price: 0, chargeableDefault: true, trackStock: true, stock: 0, lowStock: '', custom: {}, active: true }
    : await db.getRec('materials', id);
  if (!m) { go('/admin/materials', { replace: true }); return; }
  const moves = isNew ? [] : (await db.movementsFor(id)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 15);
  const reasons = { job: 'Used on job', delivery: 'Delivery', count: 'Stock count', initial: 'Opening stock', transfer: 'Moved' };
  const locs = locations(engineers);
  const locSelect = (name, value = WAREHOUSE) => `<label class="field"><span>${name === 'from' ? 'From' : name === 'to' ? 'To' : 'Where'}</span>
    <select class="input" name="${name}">${locs.map((l) => `<option value="${h(l.id)}" ${l.id === value ? 'selected' : ''}>${h(l.name)}</option>`).join('')}</select></label>`;
  render(`${bar({ title: isNew ? 'New material' : m.name, back: '/admin/materials' })}
    <main>
      <form class="card" id="f">
        <label class="field"><span>Name</span><input class="input" name="name" value="${h(m.name)}" placeholder="Start typing to search common items"></label>
        <div class="row2">
          <label class="field"><span>Part / SKU <em>(optional)</em></span><input class="input" name="sku" value="${h(m.sku)}"></label>
          <label class="field"><span>Unit</span><input class="input" name="unit" value="${h(m.unit)}" autocapitalize="off"></label>
        </div>
        <label class="field"><span>Price per unit (${h(company.currency)}, before VAT)</span><input class="input" name="price" type="number" inputmode="decimal" step="0.01" min="0" value="${h(m.price)}"></label>
        <label class="agree"><input type="checkbox" name="chargeableDefault" ${m.chargeableDefault !== false ? 'checked' : ''}><span>Chargeable by default when added to a job</span></label>
        <label class="agree"><input type="checkbox" name="trackStock" ${m.trackStock !== false ? 'checked' : ''}><span>Track stock for this item</span></label>
        <div id="stockBits">
          ${isNew ? `<label class="field"><span>Opening stock</span><input class="input" name="stock" type="number" inputmode="decimal" step="any" value="${h(m.stock)}"></label>`
            : ss.mode === 'locations'
              ? `${locationTable(m, levels.get(m.id), engineers)}<div class="photo-add" style="margin:10px 0 14px"><button type="button" class="btn small" id="adjust">Delivery or count</button><button type="button" class="btn small" id="move">Move stock</button></div>`
              : `<p class="stock-now">In stock: <strong>${h(levels.get(m.id)?.total ?? m.stock ?? 0)} ${h(m.unit || '')}</strong> <button type="button" class="btn small" id="adjust">Adjust stock</button></p>`}
          <label class="field"><span>Warn when stock is at or below <em>(optional)</em></span><input class="input" name="lowStock" type="number" inputmode="decimal" step="any" value="${h(m.lowStock)}"></label>
        </div>
        ${fields.length ? `<h2 style="margin-top:8px">More details</h2>${customInputs(fields, m.custom)}` : ''}
        <p><button type="button" class="link" data-go="/admin/fields">${fields.length ? 'Edit custom fields' : 'Add custom fields (supplier, part no., colour…)'}</button></p>
        ${isNew ? '' : `<label class="agree"><input type="checkbox" name="active" ${m.active !== false ? 'checked' : ''}><span>Show in the stock list on jobs</span></label>`}
      </form>
      ${moves.length ? `<div class="card"><h2>Recent stock changes</h2><div class="moves">${moves.map((mv) => `<div class="move">
        <span>${h(reasons[mv.reason] || mv.reason)}${ss.mode === 'locations' ? ` · ${h(locs.find((l) => l.id === (mv.location || WAREHOUSE))?.name || 'Van')}` : ''}${mv.note ? ` · ${h(mv.note)}` : ''}<br><small>${h(formatDateTime(mv.at))}${mv.by ? ` · ${h(mv.by)}` : ''}</small></span>
        <span class="${mv.delta < 0 ? 'neg' : 'pos'}">${mv.delta > 0 ? '+' : ''}${h(mv.delta)}</span></div>`).join('')}</div></div>` : ''}
    </main>${saveBar(isNew ? 'Add material' : 'Save')}`);
  const f = $('#f');
  const lib = libraryFor(company.trades || []);
  let pickedTrade = null;
  combo(f.elements.namedItem('name'), {
    max: 12,
    options: (q) => (q ? lib.filter((i) => searchMatch(i.name, q)) : lib).map((i) => ({ label: i.name, sub: i.unit, item: i })),
    onPick: (it) => { f.elements.name.value = it.item.name; f.unit.value = it.item.unit; pickedTrade = it.item.trade; },
  });
  unitCombo(f.unit, UNITS);
  const toggle = () => { $('#stockBits').hidden = !f.trackStock.checked; };
  f.trackStock.addEventListener('change', toggle);
  toggle();
  $('#adjust')?.addEventListener('click', async () => {
    const r = await sheet(`<h3>Adjust stock</h3><form id="af">
      <div class="choice">
        <label><input type="radio" name="mode" value="delivery" checked><span><strong>Delivery received</strong><br>Add to the current stock</span></label>
        <label><input type="radio" name="mode" value="count"><span><strong>Stock count</strong><br>Set the exact amount you counted</span></label>
      </div>
      ${ss.mode === 'locations' ? locSelect('location') : ''}
      <label class="field"><span>Quantity (${h(m.unit || '')})</span><input class="input" name="qty" type="number" inputmode="decimal" step="any" required></label>
      <label class="field"><span>Note <em>(optional)</em></span><input class="input" name="note" placeholder="e.g. supplier invoice no."></label>
      <div class="btns"><button type="button" class="btn" data-a="0">Cancel</button><button class="btn primary">Update stock</button></div></form>`, (s, close) => {
      s.querySelector('[data-a="0"]').onclick = () => close(null);
      s.querySelector('#af').onsubmit = (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target));
        if (d.qty === '' || Number.isNaN(Number(d.qty))) return;
        close(d);
      };
    });
    if (!r) return;
    const qty = Number(r.qty);
    const where = r.location || WAREHOUSE;
    const lvl = levels.get(m.id);
    const now = ss.mode === 'locations' ? (lvl?.byLoc[where] || 0) : (lvl?.total ?? Number(m.stock) ?? 0);
    const delta = r.mode === 'count' ? qty - now : qty;
    await db.moveStock(m.id, delta, { reason: r.mode, note: r.note, location: where, by: byWho });
    syncSoon();
    toast('Stock updated');
    adminMaterial(m.id);
  });
  $('#move')?.addEventListener('click', async () => {
    const r = await sheet(`<h3>Move stock</h3><form id="mvf">
      <p class="hint">For example, an engineer brings items back to the warehouse, or HQ loads a van without a request.</p>
      ${locSelect('from')}${locSelect('to', locs[1]?.id)}
      <label class="field"><span>Quantity (${h(m.unit || '')})</span><input class="input" name="qty" type="number" inputmode="decimal" step="any" min="0" required></label>
      <label class="field"><span>Note <em>(optional)</em></span><input class="input" name="note"></label>
      <p class="error-text" id="mverr" hidden></p>
      <div class="btns"><button type="button" class="btn" data-a="0">Cancel</button><button class="btn primary">Move</button></div></form>`, (sh, close) => {
      sh.querySelector('[data-a="0"]').onclick = () => close(null);
      sh.querySelector('#mvf').onsubmit = (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target));
        const err = sh.querySelector('#mverr');
        if (d.from === d.to) { err.textContent = 'Choose two different places.'; err.hidden = false; return; }
        if (!(Number(d.qty) > 0)) { err.textContent = 'Enter how many to move.'; err.hidden = false; return; }
        close(d);
      };
    });
    if (!r) return;
    await transferStock({ materialId: m.id, qty: Number(r.qty), from: r.from, to: r.to, by: byWho, note: r.note });
    toast('Stock moved');
    adminMaterial(m.id);
  });
  $('#save').onclick = async () => {
    const d = Object.fromEntries(new FormData(f));
    const name = String(d.name || '').trim();
    if (!name) { toast('Enter a name.'); f.elements.name.focus(); return; }
    const next = {
      ...m, name, sku: d.sku.trim(), unit: d.unit.trim(), price: Number(d.price) || 0,
      chargeableDefault: !!f.chargeableDefault.checked, trackStock: !!f.trackStock.checked,
      lowStock: d.lowStock === '' || d.lowStock === undefined ? '' : Number(d.lowStock),
      custom: readCustom(fields), active: isNew ? true : !!f.active.checked,
    };
    const libMatch = lib.find((i) => i.name.toLowerCase() === name.toLowerCase());
    if (pickedTrade || libMatch) next.trades = [pickedTrade || libMatch.trade];
    else if (!next.trades) next.trades = [];
    if (isNew) {
      next.stock = 0;
      await db.putMaterial(next);
      const opening = Number(d.stock) || 0;
      if (opening) await db.moveStock(next.id, opening, { reason: 'initial', location: WAREHOUSE, by: byWho });
      syncSoon();
    } else {
      await db.putMaterial(next);
      syncSoon();
    }
    toast(isNew ? 'Material added' : 'Saved');
    go('/admin/materials');
  };
}

async function adminFields() {
  const fields = await settings.materialFields();
  const types = { text: 'Text', number: 'Number', yesno: 'Yes / No', choice: 'Choice list' };
  const draw = () => {
    render(`${bar({ title: 'Custom fields', back: '/admin/materials', right: helpButton('materials') })}
      <main>
        <p class="hint">Fields you add here appear on every material. Tick “Show on report” to print them under the item on job reports.</p>
        ${fields.length ? `<div class="card rows">${fields.map((fd, i) => `<button class="row" data-i="${i}"><span class="row-main"><span class="row-title">${h(fd.label)}</span>
          <span class="row-sub">${h(types[fd.type])}${fd.showOnReport ? ' · shown on report' : ''}</span></span><span class="row-chev">${ICON.chevron}</span></button>`).join('')}</div>`
          : '<div class="empty"><strong>No custom fields yet</strong>For example: Supplier, Part number, Colour, Warranty.</div>'}
      </main>
      <div class="actions"><div class="fab-row"><button class="btn go" id="add">Add a field</button></div></div>`);
    $$('[data-i]').forEach((b) => b.addEventListener('click', () => edit(Number(b.dataset.i))));
    $('#add').onclick = () => edit(-1);
  };
  const edit = async (i) => {
    const isNew = i < 0;
    const fd = isNew ? { label: '', type: 'text', options: [], showOnReport: false } : { ...fields[i] };
    const r = await sheet(`<h3>${isNew ? 'New field' : 'Edit field'}</h3><form id="ff">
      <label class="field"><span>Field name</span><input class="input" name="label" value="${h(fd.label)}" placeholder="e.g. Supplier"></label>
      <label class="field"><span>Type</span><select class="input" name="type">${Object.entries(types).map(([k, v]) => `<option value="${k}" ${fd.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="field" id="optsf"><span>Choices <em>(one per line)</em></span><textarea class="input" name="options" rows="4">${h((fd.options || []).join('\n'))}</textarea></label>
      <label class="agree"><input type="checkbox" name="showOnReport" ${fd.showOnReport ? 'checked' : ''}><span>Show on job reports</span></label>
      <div class="btns">${isNew ? '' : '<button type="button" class="btn danger" data-a="rm">Delete</button>'}<button type="button" class="btn" data-a="0">Cancel</button><button class="btn primary">Save</button></div></form>`, (s, close) => {
      const form = s.querySelector('#ff');
      const opts = () => { s.querySelector('#optsf').hidden = form.type.value !== 'choice'; };
      form.type.addEventListener('change', opts);
      opts();
      s.querySelector('[data-a="0"]').onclick = () => close(null);
      s.querySelector('[data-a="rm"]')?.addEventListener('click', () => close('remove'));
      form.onsubmit = (e) => {
        e.preventDefault();
        const label = form.label.value.trim();
        if (!label) { form.label.focus(); return; }
        close({
          ...fd, id: fd.id || newFieldId(label), label, type: form.type.value, showOnReport: form.showOnReport.checked,
          options: form.type.value === 'choice' ? form.options.value.split('\n').map((x) => x.trim()).filter(Boolean) : [],
        });
      };
    });
    if (!r) return;
    if (r === 'remove') {
      if (!(await ask({ title: `Delete “${fd.label}”?`, text: 'Values already entered stay on old jobs but won’t show here any more.', ok: 'Delete', danger: true }))) return;
      fields.splice(i, 1);
    } else if (isNew) fields.push(r);
    else fields[i] = r;
    await settings.saveMaterialFields(fields);
    draw();
  };
  draw();
}

// ---- engineers -------------------------------------------------------------

async function adminEngineers() {
  const list = await settings.engineers();
  const draw = () => {
    render(`${bar({ title: 'Engineers', back: '/settings', right: helpButton('pin') })}
      <main><div class="card">
        <p class="hint">Engineers choose their name on each job. It’s printed on the report next to their signature.</p>
        <div id="list">${list.map((e, i) => `<div class="eng-row"><input class="input" data-i="${i}" value="${h(e.name)}" autocapitalize="words">
          ${list.length > 1 ? `<button class="icon-btn dark" data-del="${i}" aria-label="Remove ${h(e.name)}">×</button>` : ''}</div>`).join('')}</div>
        <button class="btn small" id="add">Add engineer</button>
      </div></main>${saveBar()}`);
    $$('[data-i]').forEach((inp) => inp.addEventListener('input', () => { list[inp.dataset.i].name = inp.value; }));
    $$('[data-del]').forEach((b) => b.addEventListener('click', () => { list.splice(Number(b.dataset.del), 1); draw(); }));
    $('#add').onclick = () => { list.push({ id: uuid(), name: '' }); draw(); $$('[data-i]').at(-1).focus(); };
    $('#save').onclick = async () => {
      const clean = list.map((e) => ({ ...e, name: e.name.trim() })).filter((e) => e.name);
      if (!clean.length) { toast('Keep at least one engineer.'); return; }
      await settings.saveEngineers(clean);
      toast('Engineers saved');
      go('/settings');
    };
  };
  draw();
}

// ---- backup ----------------------------------------------------------------

async function invoiceSummary() {
  const docs = await db.all('invoices');
  const unpaid = docs.filter((d) => d.kind === 'invoice' && d.status === 'sent').length;
  return docs.length ? `${docs.filter((d) => d.kind === 'invoice').length} invoices, ${docs.filter((d) => d.kind === 'quote').length} quotes${unpaid ? `, ${unpaid} unpaid` : ''}` : 'Made from signed jobs and surveys';
}

async function toolsSummary() {
  const tools = (await db.all('tools')).filter((t) => t.status !== 'retired');
  const warn = toolWarnings(tools).length;
  return tools.length ? `${tools.length} tool${tools.length === 1 ? '' : 's'}${warn ? `, ${warn} need${warn === 1 ? 's' : ''} attention` : ''}` : 'Jetters, cameras and other kit, and who has them';
}
const toolsWarn = async () => toolWarnings(await db.all('tools')).length;

async function cloudSummary(backup) {
  const rc = await settings.reportCloud();
  const parts = [];
  if (backup.places.length) parts.push(`Backups: ${backup.places.map((p) => p.provider || 'cloud').join(', ')}`);
  if (rc.mode !== 'off') parts.push(`PDFs: ${rc.provider || 'cloud folder'}`);
  return parts.join(' · ') || 'Google Drive, OneDrive, Dropbox and more';
}

async function adminBackup() {
  const b = await settings.backup();
  const company = await settings.company();
  const locals = await listLocalBackups();

  render(`${bar({ title: 'Backup and restore', back: '/settings', right: helpButton('backup') })}
    <main>
      <div class="card">
        <h2>Status</h2>
        <dl class="kv">
          <dt>Last backup</dt><dd>${b.lastBackupAt ? h(formatDateTime(b.lastBackupAt)) : 'Never'}</dd>
          <dt>Cloud</dt><dd>${b.places.length ? b.places.map((p) => `${h(placeLabel(p))}${p.lastAt ? `, ${h(formatDateTime(p.lastAt))}` : ''}`).join('<br>') : 'Not set up: backups stay on this device'}</dd>
        </dl>
        ${b.lastError ? `<p class="error-text">${h(b.lastError)}</p>` : ''}
        <div class="stack" style="margin-top:12px"><button class="btn go block" id="now">Back up now</button></div>
      </div>

      <form class="card" id="f">
        <h2>Settings</h2>
        <label class="field"><span>Backup password</span><div class="pw"><input class="input" name="password" type="password" value="${h(b.password)}" autocomplete="new-password"><button type="button" class="link" id="showpw">Show</button></div></label>
        <p class="hint">Backups are encrypted with this password. You need it to restore, including on a new phone. Keep it somewhere safe: it can’t be recovered.</p>
        <div class="row2">
          <label class="field"><span>Automatic backup</span><select class="input" name="frequency">
            <option value="daily" ${b.frequency === 'daily' ? 'selected' : ''}>Every day</option>
            <option value="weekly" ${b.frequency === 'weekly' ? 'selected' : ''}>Every week</option>
            <option value="off" ${b.frequency === 'off' ? 'selected' : ''}>Off</option></select></label>
          <label class="field"><span>Copies kept on this device</span><select class="input" name="keepLocal">
            ${[3, 5, 10, 20].map((n) => `<option ${Number(b.keepLocal) === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        </div>
        <label class="agree"><input type="checkbox" name="includePhotos" ${b.includePhotos ? 'checked' : ''}><span>Include job photos (bigger backup files)</span></label>
        <p class="hint">Automatic backups run when you open the app and one is due, and after each signed survey and job.</p>
        <button type="button" class="btn small" id="saveSettings">Save backup settings</button>
      </form>

      <div class="card">
        <h2>Cloud storage</h2>
        <p class="hint">Send every backup to Google Drive, OneDrive, Dropbox, Box or another cloud service (up to 3 at once).</p>
        <div class="stack" style="margin-top:8px">
          <button class="btn block" data-go="/admin/cloud">${b.places.length ? 'Manage cloud storage' : 'Set up cloud storage'}</button>
          <button class="btn block" id="saveAs">Save a dated copy to…</button>
          <button class="btn block" id="share">Share a backup file</button>
        </div>
      </div>

      <div class="card" id="storage">
        <h2>Space on this device</h2>
        <p class="hint" id="storageInfo">Working it out…</p>
        <p class="hint">Photos take nearly all the space, and make backups big and slow. Archiving removes the photos of old signed jobs from this device once their PDFs are safe in the cloud. Details and signatures stay.</p>
        <button class="btn block" id="archive">Archive old jobs</button>
      </div>

      <div class="card">
        <h2>Restore</h2>
        <p class="hint">Restore on this device, or on a new or second phone, tablet or PC. You can bring everything back, or just the company setup (details, logo, terms, email, engineers, PIN and materials) for another engineer’s phone.</p>
        <div class="stack" style="margin-top:8px"><button class="btn block" id="restore">Restore from a backup file</button></div>
        ${locals.length ? `<h2 style="margin-top:18px">Copies on this device</h2><div class="lines">${locals.map((f) => `<div class="line static">
          <span class="line-main"><span class="line-name">${h(f.name.replace('.gjbackup', ''))}</span><span class="line-sub">${f.size ? h(formatBytes(f.size)) : ''}</span></span>
          <span class="line-right"><button class="link" data-restore="${h(f.name)}">Restore</button> <button class="link" data-sharecopy="${h(f.name)}">Share</button></span></div>`).join('')}</div>` : ''}
      </div>
    </main>`);

  const f = $('#f');
  const readSettings = () => ({
    password: f.password.value, frequency: f.frequency.value, keepLocal: Number(f.keepLocal.value), includePhotos: f.includePhotos.checked,
  });
  const ensurePassword = async () => {
    const cur = await settings.backup();
    if (cur.password) return true;
    const typed = f.password.value;
    if (typed && typed.length >= 6) { await settings.saveBackup(readSettings()); return true; }
    toast('Set a backup password (at least 6 characters) first.');
    f.password.focus();
    return false;
  };
  $('#showpw').onclick = () => {
    const show = f.password.type === 'password';
    f.password.type = show ? 'text' : 'password';
    $('#showpw').textContent = show ? 'Hide' : 'Show';
  };
  $('#saveSettings').onclick = async () => {
    const s = readSettings();
    if (s.password && s.password.length < 6) { toast('Use at least 6 characters for the backup password.'); return; }
    if (b.password && s.password !== b.password
      && !(await ask({ title: 'Change the backup password?', text: 'New backups use the new password. Older backup files still need the old one.', ok: 'Change' }))) return;
    await settings.saveBackup(s);
    toast('Backup settings saved');
    adminBackup();
  };
  $('#now').onclick = async () => {
    if (!(await ensurePassword())) return;
    const btn = $('#now');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Backing up…';
    try {
      toast(backupMessage(await runBackup()), 7000);
    } catch (e) { toast(friendlyError(e), 6000); }
    adminBackup();
  };
  storageUse().then((u) => {
    const el = $('#storageInfo');
    if (el) el.textContent = `Photos: ${formatBytes(u.photos)} (${u.count})${u.receipts ? ` · receipts ${formatBytes(u.receipts)}` : ''}${u.quota ? ` · the app uses ${formatBytes(u.usage)} of ${formatBytes(u.quota)} available` : ''}.`;
  });
  $('#archive').onclick = async () => {
    const rc = await settings.reportCloud();
    let days = 180;
    for (;;) {
      const list = await archiveCandidates(days);
      const ready = list.filter((c) => c.ready);
      const waiting = list.filter((c) => !c.ready);
      const size = (l) => formatBytes(l.reduce((a, c) => a + c.bytes, 0));
      const r = await sheet(`<h3>Archive old jobs</h3>
        <label class="field"><span>Signed more than</span><select class="input" id="age">${[[90, '3 months ago'], [180, '6 months ago'], [365, '1 year ago'], [730, '2 years ago']].map(([d, l]) => `<option value="${d}" ${d === days ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        ${list.length ? `<p><strong>${list.length} job${list.length === 1 ? '' : 's'}</strong> with photos (${size(list)}).</p>
          <p class="hint">${ready.length ? `${ready.length} ${ready.length === 1 ? 'has its PDFs' : 'have their PDFs'} in ${h(rc.provider || 'the cloud')} and can be archived now (${size(ready)}).` : 'None has its PDFs in the cloud yet.'}
          ${waiting.length ? ` ${waiting.length} ${waiting.length === 1 ? 'isn’t' : 'aren’t'} in the cloud yet${rc.mode === 'off' ? ': set up report PDFs in Settings → Cloud storage first.' : '.'}` : ''}</p>` : '<p class="hint">Nothing to archive: no signed jobs that old still have photos here.</p>'}
        <div class="stack">
          ${waiting.length && rc.mode !== 'off' ? `<button class="btn block" data-a="copy">Save ${waiting.length} missing PDF${waiting.length === 1 ? '' : 's'} to ${h(rc.provider || 'the cloud')}</button>` : ''}
          ${rc.mode === 'off' && waiting.length ? '<button class="btn block" data-a="cloud">Set up cloud storage</button>' : ''}
          ${ready.length ? `<button class="btn block go" data-a="go">Archive ${ready.length} job${ready.length === 1 ? '' : 's'}, free ${size(ready)}</button>` : ''}
          <button class="btn block" data-a="0">Close</button>
        </div>`, (s2, close) => {
        s2.querySelector('#age').onchange = (e) => close({ age: Number(e.target.value) });
        s2.querySelectorAll('[data-a]').forEach((x) => x.addEventListener('click', () => close(x.dataset.a === '0' ? null : { a: x.dataset.a })));
      });
      if (!r) return;
      if (r.age) { days = r.age; continue; }
      if (r.a === 'cloud') { go('/admin/cloud'); return; }
      if (r.a === 'copy') {
        toast('Saving PDFs…', 60000);
        const n = await copyMissingPdfs(waiting, (i, of) => toast(`Saving PDFs… ${i} of ${of}`, 60000));
        toast(`${n} of ${waiting.length} saved to ${rc.provider || 'the cloud'}`, 5000);
        continue;
      }
      if (r.a === 'go') {
        if (!(await ask({ title: `Archive ${ready.length} job${ready.length === 1 ? '' : 's'}?`, text: `Their photos are removed from this device (${size(ready)}). The full PDFs stay in ${rc.provider || 'the cloud'}. Backups made from now on are smaller. This can’t be undone on this device.`, ok: 'Archive' }))) continue;
        const freed = await archiveJobs(ready);
        toast(`Archived. Freed ${formatBytes(freed)}.`, 5000);
        adminBackup();
        return;
      }
    }
  };
  $('#saveAs').onclick = async () => {
    if (!(await ensurePassword())) return;
    try {
      const bytes = await createBackupBytes();
      const r = await native.saveCopyAs(bytes, backupFileName(company.name), 'application/octet-stream');
      toast(`Saved ${r.name || ''}`);
    } catch (e) { if (!/no location|cancel/i.test(e?.message || '')) toast(friendlyError(e)); }
  };
  $('#share').onclick = async () => {
    if (!(await ensurePassword())) return;
    try {
      const bytes = await createBackupBytes();
      await native.shareFile(bytes, backupFileName(company.name), 'application/octet-stream', 'GrandJob Sanidrain backup');
    } catch (e) { if (!/cancel/i.test(e?.message || '')) toast(friendlyError(e)); }
  };
  $('#restore').onclick = () => restoreFromFile();
  $$('[data-restore]').forEach((btn) => btn.addEventListener('click', async () => {
    try {
      const bytes = await readLocalBackup(btn.dataset.restore);
      await restoreFromFile({ bytes, label: btn.dataset.restore });
    } catch (e) { toast(friendlyError(e)); }
  }));
  $$('[data-sharecopy]').forEach((btn) => btn.addEventListener('click', async () => {
    try {
      const bytes = await readLocalBackup(btn.dataset.sharecopy);
      await native.shareFile(bytes, btn.dataset.sharecopy, 'application/octet-stream', 'GrandJob Sanidrain backup');
    } catch (e) { if (!/cancel/i.test(e?.message || '')) toast(friendlyError(e)); }
  }));
}
