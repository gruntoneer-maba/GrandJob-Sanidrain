// Settings → Cloud storage: backups to several cloud services, and copies of
// signed report and survey PDFs in a cloud folder.
import { settings } from './settings.js';
import { helpButton } from './views-help.js';
import { formatDateTime } from './report.js';
import * as native from './native.js';
import {
  providerName, isLocalOnly, placeLabel, addPlace, MAX_BACKUP_PLACES, REPORT_FOLDER,
} from './cloud-places.js';
import {
  createBackupBytes, runBackup, backupMessage, googleReportToken, ensureDriveFolder, cloudQueue, retryCloudQueue,
} from './services.js';
import { db } from './db.js';
import { h, $, $$, render, bar, toast, ask, askText, friendlyError } from './ui.js';
import { googleFolderId } from './stock-sync.js';

const cancelled = (e) => /no location|cancel/i.test(e?.message || '');

export async function adminCloud() {
  const b = await settings.backup();
  const rc = await settings.reportCloud();
  const queue = await cloudQueue();
  const desktop = native.isDesktop();
  const app = native.isApp();
  const access = await Promise.all(b.places.map((p) => (app ? native.canWriteSavedLocation(p.uri) : Promise.resolve(true))));
  const folderOk = rc.mode === 'folder' || rc.mode === 'tree' ? await native.canWriteFolder(rc.uri) : true;
  const google = rc.mode === 'google' ? await db.get('reportCloudAuth') : null;

  const placeRow = (p, i) => `<div class="line static">
    <span class="line-main"><span class="line-name">${h(placeLabel(p))}</span>
      <span class="line-sub">${p.lastAt ? `Last saved ${h(formatDateTime(p.lastAt))}` : 'Not saved yet'}${!access[i] ? ' · <span class="neg">access lost, add it again</span>' : ''}${p.error ? ` · <span class="neg">${h(p.error)}</span>` : ''}</span></span>
    <span class="line-right"><button class="link" data-remove="${i}">Remove</button></span></div>`;

  const modeName = { folder: 'Synced cloud folder', tree: 'Folder from a cloud app', google: 'Google Drive' }[rc.mode];
  render(`${bar({ title: 'Cloud storage', back: '/settings', right: helpButton('cloud') })}
    <main>
      <div class="card">
        <h2>Backups in the cloud</h2>
        <p class="hint">${desktop
          ? 'Choose a folder inside Google Drive, OneDrive, Dropbox, iCloud Drive, Box or another cloud service synced to this PC. Every backup updates the same file there.'
          : 'Pick any cloud app in the “Save to” screen: Google Drive, OneDrive, Dropbox, Box, Nextcloud, MEGA, pCloud… The app must be installed and signed in. Every backup updates the same file, and most services keep earlier versions.'}
          You can use up to ${MAX_BACKUP_PLACES} places, for example Google Drive and Dropbox.</p>
        ${b.places.length ? `<div class="lines">${b.places.map(placeRow).join('')}</div>` : '<p class="hint"><strong>No cloud places yet.</strong> Backups are only kept on this device.</p>'}
        <div class="stack" style="margin-top:10px">
          ${b.places.length < MAX_BACKUP_PLACES ? `<button class="btn block" id="addPlace">${b.places.length ? 'Add another cloud place' : 'Add a cloud place'}</button>` : ''}
          ${b.places.length ? '<button class="btn block" id="backupNow">Back up to all places now</button>' : ''}
        </div>
      </div>

      <div class="card">
        <h2>Report and survey PDFs</h2>
        <p class="hint">Save a copy of every signed report and survey in a cloud folder, so the office has them all without asking. If there’s no signal, the copy waits and is sent later.</p>
        ${rc.mode === 'off' ? `<div class="stack" style="margin-top:8px">
            ${desktop ? '<button class="btn block" id="pickFolder">Choose a synced cloud folder</button>' : ''}
            ${app && !desktop ? `<button class="btn block" id="pickGoogle">Google Drive (sign in with Google)</button>
              <button class="btn block" id="pickTree">A folder from another cloud app</button>
              <p class="hint">“Another cloud app” works with apps that offer folders in the picker, such as Dropbox, Nextcloud, OneDrive or a work file server. Google Drive is easiest with the button above.</p>` : ''}
            ${!app ? '<p class="hint">Works in the Android and Windows apps.</p>' : ''}
          </div>`
        : `<dl class="kv">
            <dt>Saving to</dt><dd>${h(rc.provider || modeName)}${rc.name ? ` · ${h(rc.mode === 'google' ? rc.name : rc.name.split(/[\\/]/).pop())}` : ''}${!folderOk ? ' · <span class="neg">access lost, choose it again</span>' : ''}</dd>
            ${rc.mode === 'google' ? `<dt>Google account</dt><dd>${h(google?.account || rc.account || 'Signed in')}</dd>` : ''}
            <dt>Last saved</dt><dd>${rc.lastAt ? h(formatDateTime(rc.lastAt)) : 'Nothing yet'}</dd>
            ${queue.length ? `<dt>Waiting</dt><dd>${queue.length} PDF${queue.length === 1 ? '' : 's'} to send</dd>` : ''}
          </dl>
          ${rc.lastError ? `<p class="error-text">${h(rc.lastError)}</p>` : ''}
          <label class="agree"><input type="checkbox" id="wantSurveys" ${rc.surveys !== false ? 'checked' : ''}><span>Signed site surveys</span></label>
          <label class="agree"><input type="checkbox" id="wantJobs" ${rc.jobs !== false ? 'checked' : ''}><span>Signed job reports</span></label>
          <div class="stack" style="margin-top:8px">
            ${queue.length ? '<button class="btn block go" id="sendWaiting">Send waiting PDFs now</button>' : ''}
            ${rc.mode === 'google' ? '<button class="btn block" id="googleShared">Use a shared Google Drive folder…</button>' : ''}
            <button class="btn block" id="changeFolder">Choose another place</button>
            <button class="btn block" id="stopReports">Stop saving PDFs to the cloud</button>
          </div>`}
      </div>

      <div class="card">
        <h2>Other ways</h2>
        <ul class="hint" style="padding-left:18px;margin:0">
          <li><strong>Share PDF</strong> on any report sends it to any app: Google Drive, OneDrive, Dropbox, WhatsApp, email…</li>
          <li><strong>Save PDF to…</strong> saves one copy wherever you pick.</li>
          <li>In <strong>Backup and restore</strong>: <strong>Save a dated copy to…</strong> and <strong>Share a backup file</strong>.</li>
          <li>Stock can be shared between devices through Microsoft 365, Google Drive or Dropbox in <strong>Stock locations and sync</strong>.</li>
        </ul>
      </div>
    </main>`);

  // ---- backups
  $('#addPlace')?.addEventListener('click', async () => {
    if (!b.password) { toast('Set a backup password in Backup and restore first.', 5000); return; }
    if (!app) { toast('Adding a cloud place works in the Android and Windows apps.'); return; }
    try {
      toast('Preparing backup…', 20000);
      const bytes = await createBackupBytes();
      const fileName = b.places.length ? `Sanidrain-GrandJob-backup-${b.places.length + 1}.gjbackup` : 'Sanidrain-GrandJob-backup.gjbackup';
      const r = await native.chooseSaveLocation(fileName, bytes);
      if (!r.persisted) { toast('Saved once, but that place can’t be updated automatically. Pick a cloud app instead.', 7000); return; }
      const provider = providerName(r.provider) || providerName(r.uri) || providerName(r.name) || '';
      const now = new Date().toISOString();
      const places = addPlace(b.places, { uri: r.uri, name: r.name || fileName, provider, lastAt: now, error: null });
      await settings.saveBackup({ places, driveUri: '', driveName: '', lastBackupAt: now });
      toast(isLocalOnly(r.provider || r.uri)
        ? 'Saved, but that place is on this device, not in the cloud. Add a cloud app too.'
        : `Backups now also go to ${provider || 'that cloud place'}`, 6000);
    } catch (e) { if (!cancelled(e)) toast(friendlyError(e), 6000); }
    adminCloud();
  });
  $$('[data-remove]').forEach((btn) => btn.addEventListener('click', async () => {
    const p = b.places[Number(btn.dataset.remove)];
    if (!(await ask({ title: `Stop backing up to ${placeLabel(p)}?`, text: 'The backup file already there is left as it is.', ok: 'Remove' }))) return;
    await settings.saveBackup({ places: b.places.filter((x) => x !== p), driveUri: '', driveName: '' });
    adminCloud();
  }));
  $('#backupNow')?.addEventListener('click', async () => {
    const btn = $('#backupNow');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Backing up…';
    try { toast(backupMessage(await runBackup()), 7000); } catch (e) { toast(friendlyError(e), 6000); }
    adminCloud();
  });

  // ---- report PDFs
  const useFolder = async (kind) => {
    try {
      const r = await native.chooseFolder(kind === 'folder'
        ? 'Choose a folder in Google Drive, OneDrive, Dropbox or another synced cloud folder'
        : 'Choose a folder for report PDFs');
      const provider = providerName(r.provider) || providerName(r.uri) || providerName(r.name) || '';
      await settings.saveReportCloud({ mode: kind, uri: r.uri, name: r.name || '', provider, folderId: '', lastError: null });
      toast(`Signed reports will be saved to ${provider || r.name || 'that folder'}`, 5000);
      if (isLocalOnly(r.uri)) toast('That folder is on this device, not in the cloud.', 6000);
    } catch (e) { if (!cancelled(e)) toast(friendlyError(e), 6000); }
    adminCloud();
  };
  const useGoogle = async () => {
    try {
      await db.del('reportCloudAuth');
      await googleReportToken({ force: true });
      const folderId = await ensureDriveFolder();
      const auth = await db.get('reportCloudAuth');
      await settings.saveReportCloud({ mode: 'google', uri: '', name: REPORT_FOLDER, provider: 'Google Drive', folderId, account: auth?.account || '', lastError: null });
      toast(`Signed reports will be saved to “${REPORT_FOLDER}” in Google Drive`, 6000);
    } catch (e) { if (!cancelled(e)) toast(friendlyError(e), 7000); }
    adminCloud();
  };
  $('#pickFolder')?.addEventListener('click', () => useFolder('folder'));
  $('#pickTree')?.addEventListener('click', () => useFolder('tree'));
  $('#pickGoogle')?.addEventListener('click', useGoogle);
  $('#changeFolder')?.addEventListener('click', () => (desktop ? useFolder('folder') : rc.mode === 'google' ? useGoogle() : useFolder('tree')));
  $('#googleShared')?.addEventListener('click', async () => {
    const link = await askText({ title: 'Shared Google Drive folder', label: 'Paste the folder link (from Share → Copy link)', value: '' });
    if (!link) return;
    try {
      const folderId = googleFolderId(link);
      await settings.saveReportCloud({ folderId, name: 'Shared folder', lastError: null });
      toast('Reports will be saved to the shared folder');
    } catch (e) { toast(friendlyError(e)); }
    adminCloud();
  });
  $('#stopReports')?.addEventListener('click', async () => {
    if (!(await ask({ title: 'Stop saving PDFs to the cloud?', text: 'PDFs already saved stay where they are.', ok: 'Stop' }))) return;
    await settings.saveReportCloud({ mode: 'off', uri: '', name: '', provider: '', folderId: '', account: '', lastError: null });
    await db.del('reportCloudAuth');
    await db.set('reportCloudQueue', []);
    adminCloud();
  });
  $('#wantSurveys')?.addEventListener('change', (e) => settings.saveReportCloud({ surveys: e.target.checked }));
  $('#wantJobs')?.addEventListener('change', (e) => settings.saveReportCloud({ jobs: e.target.checked }));
  $('#sendWaiting')?.addEventListener('click', async () => {
    const btn = $('#sendWaiting');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Sending…';
    const n = await retryCloudQueue();
    const left = (await cloudQueue()).length;
    toast(left ? `Sent ${n}. ${left} still waiting: ${(await settings.reportCloud()).lastError || 'try again later'}` : `Sent ${n} PDF${n === 1 ? '' : 's'}`, 6000);
    adminCloud();
  });
}
