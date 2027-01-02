// Stock screens: my van, van requests (HQ), stock sync set-up.
import { helpButton } from './views-help.js';
import { db, deviceInfo, forgetDeviceCache } from './db.js';
import { settings } from './settings.js';
import { formatDateTime } from './report.js';
import { locations, locationName, vanId, WAREHOUSE, REQUEST_STATUS } from './stock.js';
import { matchesTrades, searchMatch } from './trades.js';
import {
  stockSettings, saveStockSettings, syncSettings, saveSyncSettings, stockLevels, createRequest, approveRequest,
  rejectRequest, cancelRequest, runSync, syncConfigured, resolveFolder,
  deviceKey, trustedDevices, blockDevice, acceptNewKey, syncAlerts, clearSyncAlerts, hqStatus,
} from './stock-service.js';
import { keyFingerprint } from './stock-sync.js';
import { SPLIT_AT } from './sync-parts.js';
import { PROVIDERS, providerReady, signIn, signOut, currentAuth } from './cloud-auth.js';
import { isDesktop, isNative, chooseFolder, folderHere } from './native.js';
import { isLocalOnly } from './cloud-places.js';
import { requireAdmin } from './admin-lock.js';
import { offNote, offButton, wireOffButtons } from './views-lock.js';
import { h, $, $$, render, go, bar, toast, ask, sheet, friendlyError, ICON } from './ui.js';

const fmt = (n) => String(Math.round((Number(n) || 0) * 1000) / 1000);
const ago = (iso) => {
  if (!iso) return 'never';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  return formatDateTime(iso);
};

const fileSize = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
/** This device's sync file is big and can't be split until these devices are updated. */
const sizeWarning = (r) => (r?.waiting?.length ? `This device’s sync file is getting large (${fileSize(r.size)}). Update GrandJob Sanidrain on ${r.waiting.join(', ')} so it can be split into smaller files.` : '');

/** Small status strip used on stock screens. */
export async function syncStrip() {
  const s = await syncSettings();
  if (!syncConfigured(s)) return '';
  const cls = s.lastError ? 'error' : '';
  return `<div class="sync ${cls}" id="syncStrip"><span>${s.lastError ? `Stock sync problem: ${h(s.lastError)}` : `Stock synced ${h(ago(s.lastSyncAt))}${s.lastResult ? ` · ${s.lastResult.devices} device${s.lastResult.devices === 1 ? '' : 's'}` : ''}`}</span>
    <button id="syncNow">Sync now</button></div>${sizeWarning(s.lastResult) ? `<p class="error-text">${h(sizeWarning(s.lastResult))}</p>` : ''}`;
}

export function wireSyncStrip(redraw) {
  $('#syncNow')?.addEventListener('click', async () => {
    const b = $('#syncNow');
    const here = location.hash;
    b.disabled = true;
    b.textContent = 'Syncing…';
    try {
      const r = await runSync();
      toast(r ? (r.imported ? `Synced: ${r.imported} new change${r.imported === 1 ? '' : 's'}` : 'Stock is up to date') : 'Stock sync isn’t set up on this device');
    } catch (e) { toast(friendlyError(e), 6000); }
    if (location.hash === here) redraw(); // not if the user has moved on meanwhile
  });
}

// ---------------------------------------------------------------------------
// My van (engineers, no PIN)
// ---------------------------------------------------------------------------

export async function viewVan() {
  const [engineers, current, company, ss] = await Promise.all([settings.engineers(), settings.currentEngineer(), settings.company(), stockSettings()]);
  if (ss.mode !== 'locations') { go('/settings', { replace: true }); return; }
  const eng = current || engineers[0];
  const [materials, levels, requests] = await Promise.all([db.allMaterials(), stockLevels(), db.allRequests()]);
  const loc = vanId(eng.id);
  const inVan = materials.filter((m) => (levels.get(m.id)?.byLoc[loc] || 0) !== 0)
    .map((m) => ({ m, qty: levels.get(m.id).byLoc[loc] }));
  const mine = requests.filter((r) => r.engineerId === eng.id).slice(0, 15);

  render(`${bar({ title: `${eng.name}’s van`, back: '/settings', right: helpButton('vans') })}
    <main>
      ${await syncStrip()}
      <div class="card">
        <h2>In the van <span class="count">${inVan.length ? `(${inVan.length})` : ''}</span></h2>
        ${inVan.length ? `<div class="lines">${inVan.map(({ m, qty }) => `<div class="line static">
          <span class="line-main"><span class="line-name">${h(m.name)}</span><span class="line-sub">${h(m.sku || '')}</span></span>
          <span class="line-right ${qty < 0 ? 'low' : ''}">${h(fmt(qty))} ${h(m.unit || '')}</span></div>`).join('')}</div>`
          : '<p class="hint">Nothing in the van yet. Request stock from HQ and it appears here once approved.</p>'}
        ${inVan.some((x) => x.qty < 0) ? '<p class="error-text">Minus figures mean more was used than the van had. HQ can see this.</p>' : ''}
      </div>
      <div class="card">
        <h2>My requests</h2>
        ${mine.length ? mine.map((r) => `<div class="req">
          <div class="req-head"><strong>${h(formatDateTime(r.createdAt))}</strong><span class="pill ${r.status}">${h(REQUEST_STATUS[r.status] || r.status)}</span></div>
          <p class="hint" style="margin:4px 0">${r.lines.map((l) => `${h(fmt(l.sent ?? l.qty))} ${h(l.unit || '')} ${h(l.name)}${l.sent !== undefined && l.sent !== l.qty ? ` (asked ${h(fmt(l.qty))})` : ''}`).join(' · ')}</p>
          ${r.reason ? `<p class="hint">HQ: ${h(r.reason)}</p>` : ''}
          ${r.status === 'requested' ? `<button class="link" data-cancel="${h(r.id)}">Cancel request</button>` : ''}
        </div>`).join('') : '<p class="hint">No requests yet.</p>'}
      </div>
    </main>
    <div class="actions"><div class="fab-row"><button class="btn go" id="req">Request stock</button></div></div>`);

  wireSyncStrip(viewVan);
  $$('[data-cancel]').forEach((b) => b.addEventListener('click', async () => {
    const r = requests.find((x) => x.id === b.dataset.cancel);
    if (!(await ask({ title: 'Cancel this request?', ok: 'Cancel request', cancel: 'Keep it', danger: true }))) return;
    await cancelRequest(r);
    viewVan();
  }));
  $('#req').onclick = async () => {
    const items = materials.filter((m) => m.active !== false && matchesTrades(m, company.trades || []));
    if (!items.length) { toast('The stock list is empty. HQ adds items in Settings → Materials and stock.'); return; }
    const qty = {};
    const result = await sheet(`<h3>Request stock for your van</h3>
      <input class="search" id="rq" type="search" placeholder="Search items">
      <div class="bulk-list" id="rl"></div>
      <label class="field"><span>Note for HQ <em>(optional)</em></span><input class="input" id="rn" placeholder="e.g. for the Kelly job on Friday"></label>
      <p class="totals" id="rc"></p>
      <div class="btns"><button type="button" class="btn" data-a="0">Cancel</button><button class="btn go" id="rs" disabled>Send request</button></div>`, (s, close) => {
      const draw = () => {
        const q = s.querySelector('#rq').value;
        s.querySelector('#rl').innerHTML = items.filter((m) => searchMatch(`${m.name} ${m.sku || ''}`, q)).map((m) => {
          const wh = levels.get(m.id)?.byLoc[WAREHOUSE] || 0;
          return `<div class="rq-row"><span class="bl-name">${h(m.name)}<br><small>HQ has ${h(fmt(wh))} ${h(m.unit || '')}</small></span>
            <input class="input qty" type="number" inputmode="decimal" min="0" step="any" data-m="${h(m.id)}" value="${h(qty[m.id] || '')}" placeholder="0" aria-label="Quantity of ${h(m.name)}"></div>`;
        }).join('') || '<p class="hint">No matches.</p>';
        s.querySelectorAll('[data-m]').forEach((inp) => inp.addEventListener('input', () => { qty[inp.dataset.m] = inp.value; count(); }));
      };
      const count = () => {
        const n = Object.values(qty).filter((v) => Number(v) > 0).length;
        s.querySelector('#rc').textContent = n ? `${n} item${n === 1 ? '' : 's'} in this request` : '';
        s.querySelector('#rs').disabled = !n;
      };
      s.querySelector('#rq').addEventListener('input', draw);
      s.querySelector('[data-a="0"]').onclick = () => close(null);
      s.querySelector('#rs').onclick = () => close({ note: s.querySelector('#rn').value.trim() });
      draw();
    });
    if (!result) return;
    try {
      const lines = Object.entries(qty).filter(([, v]) => Number(v) > 0).map(([id, v]) => {
        const m = materials.find((x) => x.id === id);
        return { materialId: id, name: m.name, unit: m.unit, qty: Number(v) };
      });
      await createRequest(eng, lines, result.note);
      toast('Request sent to HQ');
      viewVan();
    } catch (e) { toast(friendlyError(e)); }
  };
}

// ---------------------------------------------------------------------------
// Requests (HQ, admin)
// ---------------------------------------------------------------------------

export async function viewRequests() {
  const [requests, levels, current] = await Promise.all([db.allRequests(), stockLevels(), settings.currentEngineer()]);
  const waiting = requests.filter((r) => r.status === 'requested');
  const done = requests.filter((r) => r.status !== 'requested').slice(0, 30);
  const approver = current?.name || 'HQ';
  const card = (r) => `<div class="card req">
    <div class="req-head"><strong>${h(r.engineerName)}</strong><span class="pill ${r.status}">${h(REQUEST_STATUS[r.status])}</span></div>
    <p class="hint" style="margin:2px 0 10px">${h(formatDateTime(r.createdAt))}${r.note ? ` · “${h(r.note)}”` : ''}</p>
    ${r.status === 'requested' ? `<div class="lines">${r.lines.map((l) => {
      const wh = levels.get(l.materialId)?.byLoc[WAREHOUSE] || 0;
      return `<div class="line static rq-row"><span class="line-main"><span class="line-name">${h(l.name)}</span>
        <span class="line-sub ${wh < l.qty ? 'neg' : ''}">Asked ${h(fmt(l.qty))} · warehouse has ${h(fmt(wh))} ${h(l.unit || '')}</span></span>
        <input class="input qty" type="number" inputmode="decimal" min="0" step="any" data-r="${h(r.id)}" data-m="${h(l.materialId)}" value="${h(l.qty)}" aria-label="Quantity to send"></div>`;
    }).join('')}</div>
    <div class="photo-add"><button class="btn danger small" data-reject="${h(r.id)}">Reject</button><button class="btn primary" data-approve="${h(r.id)}">Approve and move to van</button></div>`
    : `<p class="hint">${r.lines.map((l) => `${h(fmt(l.sent ?? l.qty))} ${h(l.unit || '')} ${h(l.name)}`).join(' · ')}</p>
       <p class="hint">${r.decidedBy ? `By ${h(r.decidedBy)}, ` : ''}${h(formatDateTime(r.decidedAt))}${r.reason ? ` · ${h(r.reason)}` : ''}</p>`}
  </div>`;
  render(`${bar({ title: 'Van requests', back: '/admin/materials', right: helpButton('vans') })}
    <main>
      ${await syncStrip()}
      ${waiting.length ? waiting.map(card).join('') : '<div class="empty"><strong>No requests waiting</strong>Engineers request stock from Settings → My van stock.</div>'}
      ${done.length ? `<h2 style="margin:20px 2px 10px">Earlier requests</h2>${done.map(card).join('')}` : ''}
    </main>`);
  wireSyncStrip(viewRequests);
  $$('[data-approve]').forEach((b) => b.addEventListener('click', async () => {
    const r = requests.find((x) => x.id === b.dataset.approve);
    const qtys = {};
    $$(`[data-r="${CSS.escape(r.id)}"]`).forEach((inp) => { qtys[inp.dataset.m] = Number(inp.value) || 0; });
    b.disabled = true;
    try {
      await approveRequest(r, { approver, qtys });
      toast(`Moved to ${r.engineerName}’s van`);
    } catch (e) { toast(friendlyError(e)); }
    viewRequests();
  }));
  $$('[data-reject]').forEach((b) => b.addEventListener('click', async () => {
    const r = requests.find((x) => x.id === b.dataset.reject);
    const reason = await sheet(`<h3>Reject this request?</h3><form id="jf">
      <label class="field"><span>Reason for ${h(r.engineerName)} <em>(optional)</em></span><input class="input" name="reason" placeholder="e.g. out of stock until Monday"></label>
      <div class="btns"><button type="button" class="btn" data-a="0">Back</button><button class="btn danger">Reject</button></div></form>`, (s, close) => {
      s.querySelector('[data-a="0"]').onclick = () => close(null);
      s.querySelector('#jf').onsubmit = (e) => { e.preventDefault(); close(e.target.reason.value.trim()); };
    });
    if (reason === null) return;
    await rejectRequest(r, { approver, reason });
    viewRequests();
  }));
}

// ---------------------------------------------------------------------------
// Stock set-up: locations on/off + sync (admin)
// ---------------------------------------------------------------------------

export async function viewStockSync() {
  const [ss, s, auth, me, current] = await Promise.all([stockSettings(), syncSettings(), currentAuth(), deviceInfo(), settings.currentEngineer()]);
  const desktop = isDesktop();
  const providers = [
    ['microsoft', 'Microsoft 365', 'OneDrive or a SharePoint folder'],
    ['google', 'Google Drive (beta)', 'My Drive or a shared drive. Beta: limited to the first 100 people to sign in'],
    ['dropbox', 'Dropbox', 'A shared Dropbox folder'],
    ...(desktop ? [['folder', 'A synced folder on this PC', 'OneDrive, Google Drive or Dropbox for desktop']]
      : [['folder', 'A folder from a cloud app', 'Dropbox, Nextcloud or another app on this device'],
        ['', 'Don’t share', 'Stock stays on this device only']]),
  // Microsoft 365 and Dropbox need app registrations; they stay hidden until set up in config.js.
  ].filter(([id]) => !id || id === 'folder' || id === 'google' || providerReady(id) || s.provider === id);
  const chosen = s.provider || (desktop ? 'folder' : '');
  const signedIn = auth && auth.provider === chosen;
  const folderText = chosen === 'microsoft' ? s.folder?.name : chosen === 'google' ? s.folderId : chosen === 'dropbox' ? s.path : '';
  const localFolder = folderHere(s.localFolder) ? s.folderName || s.localFolder : ''; // a backup can carry another device's folder
  const connected = syncConfigured({ ...s, provider: chosen, enabled: true });
  const [devices, alerts, myKey] = connected ? await Promise.all([trustedDevices(), syncAlerts(), deviceKey()]) : [[], [], null];
  const myPrint = myKey ? await keyFingerprint(myKey.publicJwk) : '';
  const hqNow = await hqStatus();
  const others = devices.filter((d) => d.id !== me.id).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  const deviceRow = (d) => `<div class="line static">
    <span class="line-main"><span class="line-name">${h(d.name || 'Unnamed device')}${d.hq ? ` <span class="pill">HQ${d.hq.name ? ` · ${h(d.hq.name)}` : ''}</span>` : ''}${d.blocked ? ' · <span class="neg">blocked</span>' : ''}</span>
      <span class="line-sub">${d.fingerprint ? `Key ${h(d.fingerprint)}` : 'Not signing yet (older version)'}${d.canSplit === false && d.size > SPLIT_AT ? ` · <span class="neg">large sync file (${h(fileSize(d.size))}): update GrandJob Sanidrain on it</span>` : ''}${d.pendingFingerprint ? ` · <span class="neg">new key ${h(d.pendingFingerprint)} waiting</span>` : ''}</span>${offNote(d)}</span>
    <span class="line-right dev-btns">${d.pendingFingerprint ? `<button class="link" data-accept="${h(d.id)}">Accept new key</button> ` : ''}<button class="link" data-block="${h(d.id)}" data-on="${d.blocked ? '0' : '1'}">${d.blocked ? 'Unblock' : 'Block'}</button>${hqNow.me ? ` ${offButton(d)}` : ''}</span></div>`;

  render(`${bar({ title: 'Stock locations and sync', back: '/admin/materials', right: helpButton('sync') })}
    <main>
      <div class="card">
        <h2>How stock is kept</h2>
        <div class="choice">
          <label><input type="radio" name="mode" value="single" ${ss.mode !== 'locations' ? 'checked' : ''}><span><strong>One stock for the company</strong><br>Jobs take items straight off the total.</span></label>
          <label><input type="radio" name="mode" value="locations" ${ss.mode === 'locations' ? 'checked' : ''}><span><strong>Warehouse and vans</strong><br>Engineers request stock for their van, HQ approves, and jobs take items out of the engineer’s van. HQ sees what is in each van.</span></label>
        </div>
      </div>

      <div class="card">
        <h2>Share stock between devices</h2>
        <p class="hint">Every phone, tablet and PC keeps its own file in one shared folder and reads everyone else’s. Nobody overwrites anyone, so HQ and every engineer see the same figures once they have signal.</p>
        <div class="choice" id="prov">${providers.map(([id, name, sub]) => `<label><input type="radio" name="provider" value="${id}" ${chosen === id ? 'checked' : ''}>
          <span><strong>${h(name)}</strong><br>${h(sub)}${id && id !== 'folder' && !providerReady(id) ? '<br><em class="neg">Not set up in this build yet (see Help)</em>' : ''}</span></label>`).join('')}</div>
      </div>

      ${chosen ? `<div class="card" id="conn">
        <h2>${chosen === 'folder' ? 'Synced folder' : `${h(PROVIDERS[chosen].name)}`}</h2>
        ${chosen === 'folder' ? `
          <p class="hint">${desktop ? 'Pick the shared folder inside OneDrive, Google Drive or Dropbox on this PC (for SharePoint: “Sync” or “Add shortcut to My files” first).'
            : 'Open the picker’s menu (☰), tap your cloud app, such as Dropbox, and pick the shared stock folder. If the app isn’t in the menu, it has to be installed and signed in first. A plain folder on the device only works if a sync app copies it to the shared one.'}</p>
          <p>${localFolder ? `<strong>${h(localFolder)}</strong>` : 'No folder chosen.'}</p>
          <button class="btn" id="pickFolder">${localFolder ? 'Choose another folder' : 'Choose folder'}</button>`
        : `
          ${isNative() ? '' : '<p class="error-text">Signing in to cloud storage works in the Android app.</p>'}
          <p>${signedIn ? `Signed in${auth.account ? ` as <strong>${h(auth.account)}</strong>` : ''} on this device.` : 'Not signed in on this device.'}</p>
          <div class="photo-add">${signedIn ? '<button class="btn small" id="signout">Sign out</button>' : `<button class="btn primary" id="signin">Sign in to ${h(chosen === 'microsoft' ? 'Microsoft 365' : chosen === 'google' ? 'Google' : 'Dropbox')}</button>`}</div>
          <label class="field" style="margin-top:14px"><span>${chosen === 'dropbox' ? 'Shared folder path in Dropbox' : 'Link to the shared folder'}</span>
            <input class="input" id="folderInput" value="${h(s.provider === chosen ? (s.link || '') : '')}" placeholder="${chosen === 'dropbox' ? '/GrandJob Stock' : chosen === 'google' ? 'https://drive.google.com/drive/folders/…' : 'https://…sharepoint.com/:f:/…'}" autocapitalize="off"></label>
          <p class="hint">${chosen === 'dropbox' ? 'HQ creates the folder and shares it with each engineer’s Dropbox; everyone uses the same path.' : 'HQ creates one folder, shares it (edit access) with every engineer’s account, and copies its link here. Each device uses the same link.'}</p>
          <button class="btn" id="connect" ${signedIn ? '' : 'disabled'}>Connect folder</button>`}
        ${folderText && s.provider === chosen ? `<p class="hint" style="margin-top:10px">Connected: ${h(folderText)}</p>` : ''}
      </div>` : ''}

      <div class="card">
        <h2>This device</h2>
        <label class="field"><span>Device name <em>(shown to HQ)</em></span><input class="input" id="devName" value="${h(me.name || (current ? `${current.name}’s ${desktop ? 'PC' : 'phone'}` : ''))}"></label>
        ${connected ? `<p class="hint">Last sync: ${h(ago(s.lastSyncAt))}${s.lastResult ? `, ${s.lastResult.devices} device${s.lastResult.devices === 1 ? '' : 's'} in the folder` : ''}.</p>
          ${s.lastResult?.size ? `<p class="hint" id="syncSize">Sync file: ${h(fileSize(s.lastResult.size))}${s.lastResult.parts ? `, plus ${s.lastResult.parts} history file${s.lastResult.parts === 1 ? '' : 's'}` : ''}.</p>` : ''}
          ${sizeWarning(s.lastResult) ? `<p class="error-text">${h(sizeWarning(s.lastResult))}</p>` : ''}
          ${s.lastError ? `<p class="error-text">${h(s.lastError)}</p>` : ''}
          <div class="photo-add"><button class="btn go" id="syncNow2">Sync now</button><button class="btn small" id="stop">Stop syncing on this device</button></div>` : ''}
      </div>

      ${connected ? `<div class="card" id="security">
        <h2>Security</h2>
        <p class="hint">Every stock record is signed by the device that made it. Records changed by hand, made up, or sent in another device’s name are ignored and listed here. This device’s key: <strong>${h(myPrint)}</strong>${hqNow.me ? ` · <span class="pill">HQ device for ${h(hqNow.name)}</span>` : ''}.</p>
        <p class="hint">${hqNow.mode ? 'HQ devices are set up: approving requests, warehouse stock, the materials list and tool bookings are only accepted from HQ devices.' : 'No HQ devices yet: any device with the admin PIN can approve requests and change stock. Give the office devices an HQ activation code to lock that down.'}</p>
        ${alerts.length ? `<div class="alerts">${alerts.map((a) => `<p class="error-text">${h(a.text)} <span class="hint">(${h(ago(a.at))})</span></p>`).join('')}</div>
          <button class="link" id="clearAlerts">Clear warnings</button>` : '<p class="hint"><strong>No warnings.</strong></p>'}
        ${others.length ? `<h3 style="margin:14px 0 4px">Devices in the folder</h3><div class="lines">${others.map(deviceRow).join('')}</div>
          <p class="hint">Compare a key with the one shown on that device’s own Stock sync screen. Accept a new key only when you know the device was reset or replaced. Blocking ignores that device’s new records; records already in are kept. ${hqNow.me ? '<strong>Deactivate</strong> locks GrandJob on that device when it next syncs. Nothing on it is erased, and you can reactivate it.' : 'To lock a lost device or a leaver’s device, use <strong>Deactivate</strong> here on an HQ device.'}</p>` : ''}
      </div>` : ''}
    </main>`);

  const here = location.hash;
  const again = () => { if (location.hash === here) viewStockSync(); }; // only if still on this screen
  $('#clearAlerts')?.addEventListener('click', async () => { await clearSyncAlerts(); again(); });
  $$('[data-accept]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await requireAdmin())) return;
    if (!(await ask({ title: 'Accept the new key?', text: 'Only if you know this device was reset or replaced. Its records signed with the new key will then be accepted.', ok: 'Accept' }))) return;
    await acceptNewKey(b.dataset.accept);
    try { await runSync(); } catch { /* shown below */ }
    again();
  }));
  wireOffButtons(again);
  $$('[data-block]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await requireAdmin())) return;
    const on = b.dataset.on === '1';
    if (on && !(await ask({ title: 'Block this device?', text: 'Its new stock records will be ignored on this device. Records already in are kept.', ok: 'Block' }))) return;
    await blockDevice(b.dataset.block, on);
    again();
  }));

  const save = async () => { await saveStockSettings({ ...ss, mode: $('input[name=mode]:checked').value }); };
  $$('input[name=mode]').forEach((r) => r.addEventListener('change', async () => { await save(); toast('Saved'); }));
  $$('input[name=provider]').forEach((r) => r.addEventListener('change', async () => {
    if (connected && !(await ask({ title: 'Change where stock is shared?', text: 'This device stops syncing with the folder it uses now, until you connect the new one. Stock already on it stays.', ok: 'Change' }))) { again(); return; }
    await saveSyncSettings({ provider: r.value, enabled: false, folder: null, folderId: '', path: '', pathRoot: '', link: '', localFolder: '', folderName: '' });
    again();
  }));
  $('#devName').addEventListener('change', async (e) => { await db.set('deviceName', e.target.value.trim()); forgetDeviceCache(); toast('Saved'); });
  $('#signin')?.addEventListener('click', async () => {
    try {
      const a = await signIn(chosen);
      toast(`Signed in${a.account ? ` as ${a.account}` : ''}`);
    } catch (e) { toast(friendlyError(e), 7000); }
    again();
  });
  $('#signout')?.addEventListener('click', async () => { await signOut(); await saveSyncSettings({ enabled: false }); again(); });
  $('#connect')?.addEventListener('click', async () => {
    const input = $('#folderInput').value.trim();
    if (!input) { toast('Paste the shared folder link first.'); return; }
    const b = $('#connect');
    b.disabled = true;
    b.textContent = 'Connecting…';
    try {
      const where = await resolveFolder(chosen, input);
      await saveSyncSettings({ provider: chosen, link: input, ...where, enabled: true, lastError: null });
      const r = await runSync();
      toast(r ? `Connected. ${r.devices} device${r.devices === 1 ? '' : 's'} in the folder.` : 'Connected');
    } catch (e) {
      toast(friendlyError(e), 8000);
    }
    again();
  });
  $('#pickFolder')?.addEventListener('click', async () => {
    try {
      const f = await chooseFolder('Choose the shared GrandJob Sanidrain stock folder');
      if (f.persisted === false) throw new Error('That app doesn’t let GrandJob Sanidrain keep using the folder. Choose another one.');
      await saveSyncSettings({ provider: 'folder', localFolder: f.uri, folderName: f.name || '', enabled: true, lastError: null });
      const r = await runSync();
      const found = r ? `Connected. ${r.devices} device${r.devices === 1 ? '' : 's'} in the folder.` : 'Connected';
      if (isLocalOnly(f.uri)) toast(`${found} This folder is only on this device: a sync app has to copy it to the shared one.`, 9000);
      else toast(found);
    } catch (e) {
      if (/no location|cancel/i.test(e?.message || '')) return;
      toast(friendlyError(e), 8000);
    }
    again();
  });
  $('#syncNow2')?.addEventListener('click', async () => {
    try {
      const r = await runSync();
      toast(r ? (r.imported ? `Synced: ${r.imported} new change${r.imported === 1 ? '' : 's'}` : 'Stock is up to date') : 'Nothing to sync');
    } catch (e) { toast(friendlyError(e), 8000); }
    again();
  });
  $('#stop')?.addEventListener('click', async () => {
    if (!(await ask({ title: 'Stop syncing stock on this device?', text: 'Stock already on this device stays. Other devices keep syncing.', ok: 'Stop syncing' }))) return;
    await saveSyncSettings({ enabled: false });
    again();
  });
}

/** Per-location table for a material (admin material screen). */
export function locationTable(m, level, engineers) {
  const locs = locations(engineers);
  const byLoc = level?.byLoc || {};
  const extra = Object.keys(byLoc).filter((k) => !locs.some((l) => l.id === k));
  const rows = [...locs.map((l) => [l.id, l.name]), ...extra.map((k) => [k, locationName(k, engineers)])]
    .map(([id, name]) => ({ id, name, qty: byLoc[id] || 0 }))
    .filter((r) => r.id === WAREHOUSE || r.qty !== 0);
  return `<div class="lines loc-table">${rows.map((r) => `<div class="line static"><span class="line-main"><span class="line-name">${h(r.name)}</span></span>
    <span class="line-right ${r.qty < 0 ? 'low' : ''}">${h(fmt(r.qty))} ${h(m.unit || '')}</span></div>`).join('')}
    <div class="line static"><span class="line-main"><strong>Total</strong></span><span class="line-right">${h(fmt(level?.total || 0))} ${h(m.unit || '')}</span></div></div>`;
}

export { requireAdmin, ICON };
