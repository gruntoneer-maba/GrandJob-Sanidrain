// Glue between storage, the PDF report, email and backups.
import { db } from './db.js';
import { settings, fillTemplate } from './settings.js';
import { buildJobReport, reportFileName, formatDate } from './report.js';
import { buildInspectionReport, inspectionFileName } from './inspection-report.js';
import { pictureNumbers } from './inspection.js';
import { getClient, termsFor } from './clients.js';
import { collectSnapshot, encodeBackup, decodeBackup, applyRestore, backupFileName, backupDue } from './backup.js';
import * as native from './native.js';
import { CONFIG } from './config.js';
import { placeLabel, wantsCopy, queueAdd, REPORT_FOLDER } from './cloud-places.js';

const bytesOf = async (id) => {
  const rec = await db.getBlob(id);
  return rec ? new Uint8Array(await rec.blob.arrayBuffer()) : undefined;
};

// ---------------------------------------------------------------- report

/** The client a job is for: the copy saved when it was signed, else the current one. */
async function clientFor(job, snap) {
  return snap?.client || (await getClient(job.clientId));
}

/** Logo bytes: the client's own logo, or Sanidrain's for its own customers. */
async function logosFor(client, company) {
  const liveCompany = await settings.company();
  const companyLogo = await bytesOf(liveCompany.logoId || company.logoId);
  if (client?.self) return { logo: companyLogo, contractorLogo: undefined };
  return { logo: await bytesOf(client?.logoId), contractorLogo: companyLogo };
}

export async function makeReport(job) {
  const company = job.snapshot?.company || (await settings.company());
  const client = await clientFor(job, job.snapshot);
  const terms = job.snapshot ? job.snapshot.terms : termsFor(client, (await settings.terms()).text, await settings.company());
  const photos = [];
  for (const p of job.photos || []) {
    if (p.kind === 'survey') continue;
    const bytes = await bytesOf(p.id);
    if (bytes) photos.push({ ...p, bytes });
  }
  const pdf = buildJobReport(job, {
    company,
    client,
    terms,
    fields: await settings.materialFields(),
    ...(await logosFor(client, company)),
    photos,
    customerSignature: await bytesOf(job.customerSignatureId),
    engineerSignature: await bytesOf(job.engineerSignatureId),
    generatedAt: new Date().toISOString(),
  });
  return { bytes: pdf, fileName: reportFileName(job) };
}

const DEF_IMAGES = ['ratstop', 'patch', 'manhole', 'confined'];
let defCache = null;
/** The pictures for the definitions pages (bundled with the app). */
async function definitionImages() {
  if (defCache) return defCache;
  const out = {};
  for (const k of DEF_IMAGES) {
    try {
      const r = await fetch(`img/defs/${k}.jpg`);
      if (r.ok) out[k] = new Uint8Array(await r.arrayBuffer());
    } catch { /* leave the picture out */ }
  }
  defCache = out;
  return out;
}

export async function makeSurveyReport(job) {
  const sv = job.survey || {};
  const company = sv.snapshot?.company || (await settings.company());
  const client = await clientFor(job, sv.snapshot);
  const list = (job.photos || []).filter((p) => p.kind === 'survey');
  const photos = [];
  for (const p of pictureNumbers(list, sv.findings, sv.recommendations).order) {
    const bytes = await bytesOf(p.id);
    if (bytes) photos.push({ ...p, bytes });
  }
  const drawings = [];
  for (const d of sv.drawings || []) {
    const bytes = await bytesOf(d.imageId);
    if (bytes) drawings.push({ bytes, caption: d.caption || '' });
  }
  const { logo } = await logosFor(client, company);
  const pdf = buildInspectionReport(job, {
    company,
    client,
    logo,
    defImages: client.showDefinitions ? await definitionImages() : {},
    drawings,
    photos,
    engineerSignature: await bytesOf(sv.engineerSignatureId),
    contactSignature: await bytesOf(sv.contactSignatureId),
    generatedAt: new Date().toISOString(),
  });
  return { bytes: pdf, fileName: inspectionFileName(job) };
}

/** 'job' → the job report, 'survey' → the site survey. */
export const makePdf = (job, kind = 'job') => (kind === 'survey' ? makeSurveyReport(job) : makeReport(job));

// ---------------------------------------------------------------- email

const splitList = (s) => String(s || '').split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
const unique = (list) => [...new Map(list.map((x) => [x.toLowerCase(), x])).values()];

export async function emailDefaults(job, kind = 'job') {
  const survey = kind === 'survey';
  const [tpl, company, smtp] = await Promise.all([survey ? settings.surveyEmail() : settings.email(), settings.company(), settings.smtp()]);
  const client = await clientFor(job, survey ? job.survey?.snapshot : job.snapshot);
  const vars = {
    customer: job.customerName || 'there',
    ref: survey ? job.survey?.ref : job.ref,
    company: company.name,
    client: client?.self ? company.name : client?.name || '',
    clientRef: job.clientRef || '',
    address: String(job.siteAddress || '').split('\n')[0],
    engineer: (survey ? job.survey?.engineerSignedName || job.survey?.engineerName : job.engineerSignedName) || job.engineerName || '',
    date: formatDate(survey ? job.survey?.completedAt : job.completedAt || job.customerSignedAt),
    job: job.jobTitle || '',
  };
  const to = [...splitList(client?.reportTo)];
  if (client?.sendToCustomer && job.customerEmail) to.unshift(job.customerEmail);
  return {
    to: unique(to),
    cc: unique([...splitList(smtp.defaultCc), ...splitList(client?.reportCc)]),
    subject: fillTemplate(tpl.subject, vars),
    text: fillTemplate(tpl.body, vars),
  };
}

export const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s).trim());

/** Email a PDF: SMTP when set up, otherwise the phone's email app. */
export async function sendPdfEmail(bytes, fileName, { to, cc = [], subject, text, useApp = false }) {
  const attachment = { bytes, filename: fileName, mimeType: 'application/pdf' };
  const smtp = await settings.smtp();
  if (!useApp && settings.smtpReady(smtp) && native.canSendSmtp()) {
    await native.sendSmtp(smtp, { to, cc, subject, text, attachments: [attachment] });
    return 'smtp';
  }
  return native.composeEmail({ to, cc, subject, text, attachment });
}

/**
 * Send the job report or the survey. Uses SMTP when set up; otherwise hands
 * over to the phone's email app. Records who it went to.
 * @returns {Promise<'smtp'|'app'|'mailto'>}
 */
export async function sendReport(job, { to, cc, subject, text, useApp = false }, kind = 'job') {
  const { bytes, fileName } = await makePdf(job, kind);
  const method = await sendPdfEmail(bytes, fileName, { to, cc, subject, text, useApp });
  const entry = { to, cc, at: new Date().toISOString(), method };
  if (kind === 'survey') job.survey.emails = [...(job.survey.emails || []), entry];
  else job.emails = [...(job.emails || []), entry];
  await db.putRec('jobs', job);
  return method;
}

export async function sendTestEmail(smtp, to) {
  await native.sendSmtp(smtp, {
    to: [to], cc: [], subject: 'GrandJob Sanidrain test email',
    text: 'This is a test email from GrandJob Sanidrain. Your email settings work.',
  });
}

// ---------------------------------------------------------------- backups


export async function createBackupBytes({ includePhotos, password } = {}) {
  const b = await settings.backup();
  const snap = await collectSnapshot(db, { includePhotos: includePhotos ?? b.includePhotos, appVersion: CONFIG.VERSION });
  return encodeBackup(snap.meta, snap.blobs, password ?? b.password);
}

export async function listLocalBackups() {
  if (!native.isApp()) return [];
  const files = await native.listLocalBackupFiles();
  return files.sort((a, b) => (b.mtime || 0) - (a.mtime || 0) || b.name.localeCompare(a.name));
}

export const readLocalBackup = (name) => native.readLocalBackupFile(name);
export const deleteLocalBackup = (name) => native.deleteLocalBackupFile(name);

/**
 * Make a backup now: keep a copy on the phone (rotating), and update the same
 * backup file in every cloud place that is set up. Returns what happened.
 */
export async function runBackup() {
  const b = await settings.backup();
  if (!b.password) throw new Error('Set a backup password in Backup settings first.');
  const company = await settings.company();
  const bytes = await createBackupBytes();
  const name = backupFileName(company.name);
  const result = { name, size: bytes.length, local: false, cloud: [], cloudErrors: [] };

  if (native.isApp()) {
    await native.saveLocalBackup(name, bytes);
    result.local = true;
    const all = await listLocalBackups();
    for (const old of all.slice(Math.max(1, Number(b.keepLocal) || 5))) await deleteLocalBackup(old.name);
  }

  const now = new Date().toISOString();
  const places = [];
  for (const p of b.places) {
    try {
      await native.writeToSavedLocation(p.uri, bytes);
      result.cloud.push(placeLabel(p));
      places.push({ ...p, lastAt: now, error: null });
    } catch (e) {
      const msg = e.message || String(e);
      result.cloudErrors.push(`${placeLabel(p)}: ${msg}`);
      places.push({ ...p, error: msg });
    }
  }
  if (!native.isApp() && !b.places.length) {
    // Browser (testing): download the file instead.
    native.downloadBlob(new Blob([bytes], { type: 'application/octet-stream' }), name);
  }
  await settings.saveBackup({ places, driveUri: '', driveName: '', lastBackupAt: now, lastError: result.cloudErrors.join(' · ') || null });
  return { ...result, bytes };
}

/** A short "Backed up…" message for a backup result. */
export function backupMessage(r) {
  const where = [r.local ? 'this device' : '', ...r.cloud].filter(Boolean);
  return `Backed up (${formatBytes(r.size)})${where.length ? ` to ${where.join(', ')}` : ''}${r.cloudErrors.length ? `. Failed: ${r.cloudErrors.join('; ')}` : ''}`;
}

const formatBytes = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// ---------------------------------------------------------------- report PDFs to the cloud

const DRIVE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UP = 'https://www.googleapis.com/upload/drive/v3';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';

/** Google sign-in for report copies (kept apart from the stock sync account). */
export async function googleReportToken({ force = false } = {}) {
  const a = await db.get('reportCloudAuth');
  if (!force && a?.accessToken && Date.now() < (a.expiresAt || 0)) return a.accessToken;
  const plugin = window.Capacitor?.Plugins?.GrandJobNative;
  if (!plugin) throw new Error('Google Drive sign-in works in the Android app. On Windows, choose your Google Drive folder instead.');
  const r = await plugin.googleAuthorize({ scopes: [DRIVE_SCOPE] });
  const auth = { accessToken: r.accessToken, expiresAt: Date.now() + 50 * 60 * 1000, account: r.email || a?.account || '' };
  await db.set('reportCloudAuth', auth);
  return auth.accessToken;
}

async function driveFetch(url, opts = {}) {
  let res = await fetch(url, { ...opts, headers: { ...opts.headers, Authorization: `Bearer ${await googleReportToken()}` } });
  if (res.status === 401) res = await fetch(url, { ...opts, headers: { ...opts.headers, Authorization: `Bearer ${await googleReportToken({ force: true })}` } });
  if (!res.ok) {
    let msg = `Google Drive said ${res.status}`;
    try { msg = (await res.json()).error?.message || msg; } catch { /* not JSON */ }
    throw new Error(msg);
  }
  return res;
}

const q = (s) => encodeURIComponent(s);
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

/** The "Sanidrain reports" folder in My Drive (made the first time). */
export async function ensureDriveFolder() {
  const found = await (await driveFetch(`${DRIVE}/files?q=${q(`name = '${esc(REPORT_FOLDER)}' and mimeType = 'application/vnd.google-apps.folder' and 'root' in parents and trashed = false`)}&fields=files(id,name)`)).json();
  if (found.files?.length) return found.files[0].id;
  const made = await (await driveFetch(`${DRIVE}/files?fields=id`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: REPORT_FOLDER, mimeType: 'application/vnd.google-apps.folder' }),
  })).json();
  return made.id;
}

export async function uploadToDrive(folderId, fileName, bytes) {
  const found = await (await driveFetch(`${DRIVE}/files?q=${q(`name = '${esc(fileName)}' and '${esc(folderId)}' in parents and trashed = false`)}&fields=files(id)&supportsAllDrives=true&includeItemsFromAllDrives=true`)).json();
  const id = found.files?.[0]?.id;
  if (id) {
    await driveFetch(`${DRIVE_UP}/files/${id}?uploadType=media&supportsAllDrives=true`, { method: 'PATCH', headers: { 'Content-Type': 'application/pdf' }, body: new Blob([bytes], { type: 'application/pdf' }) });
    return;
  }
  const boundary = `gj${Date.now()}`;
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: fileName, parents: [folderId], mimeType: 'application/pdf' })}\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`,
    bytes, `\r\n--${boundary}--`,
  ]);
  await driveFetch(`${DRIVE_UP}/files?uploadType=multipart&supportsAllDrives=true&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
}

/** Put a PDF in the cloud place that is set up for report PDFs. */
export async function uploadPdfToCloud(bytes, fileName) {
  const cfg = await settings.reportCloud();
  if (cfg.mode === 'off') throw new Error('Choose where to save reports in Settings → Cloud storage first.');
  if (cfg.mode === 'google') {
    let folderId = cfg.folderId;
    if (!folderId) { folderId = await ensureDriveFolder(); await settings.saveReportCloud({ folderId }); }
    await uploadToDrive(folderId, fileName, bytes);
  } else {
    await native.writeIntoFolder(cfg.uri, fileName, bytes, 'application/pdf');
  }
  await settings.saveReportCloud({ lastAt: new Date().toISOString(), lastError: null });
  return cfg.provider || 'the cloud';
}

/** Copy one report or survey PDF to the cloud place that is set up. */
export async function copyReportToCloud(job, kind = 'job') {
  const cfg = await settings.reportCloud();
  const { bytes, fileName } = await makePdf(job, kind);
  await uploadPdfToCloud(bytes, fileName);
  const at = new Date().toISOString();
  const fresh = (await db.getRec('jobs', job.id)) || job;
  if (kind === 'survey' && fresh.survey) fresh.survey.cloudCopyAt = at; else fresh.cloudCopyAt = at;
  await db.putRec('jobs', fresh);
  return { fileName, where: cfg.provider || 'the cloud' };
}

/** After signing: copy the PDF if that's switched on; if it fails, keep it for later. */
export async function autoCopyReport(job, kind = 'job') {
  const cfg = await settings.reportCloud();
  if (!wantsCopy(cfg, kind)) return null;
  try {
    return await copyReportToCloud(job, kind);
  } catch (e) {
    await db.set('reportCloudQueue', queueAdd(await db.get('reportCloudQueue'), { jobId: job.id, kind }));
    await settings.saveReportCloud({ lastError: e.message || String(e) });
    return null;
  }
}

export async function cloudQueue() { return (await db.get('reportCloudQueue')) || []; }

let retrying = false;
/** Try the uploads that are waiting (on start-up and when the app comes back). */
export async function retryCloudQueue() {
  if (retrying) return 0;
  const queue = await cloudQueue();
  const cfg = await settings.reportCloud();
  if (!queue.length || cfg.mode === 'off') return 0;
  retrying = true;
  let done = 0;
  try {
    const left = [];
    for (const item of queue) {
      const job = await db.getRec('jobs', item.jobId);
      if (!job) continue;
      try {
        await copyReportToCloud(job, item.kind);
        done += 1;
      } catch (e) {
        left.push({ ...item, tries: (item.tries || 0) + 1 });
        await settings.saveReportCloud({ lastError: e.message || String(e) });
      }
    }
    await db.set('reportCloudQueue', left);
  } finally {
    retrying = false;
  }
  return done;
}

let autoRunning = false;
/** Called on start-up and when the app comes back to the front. */
export async function maybeAutoBackup() {
  if (autoRunning || !native.isApp()) return null;
  retryCloudQueue().catch(() => {});
  const b = await settings.backup();
  if (!backupDue(b)) return null;
  autoRunning = true;
  try {
    const r = await runBackup();
    return r;
  } catch (e) {
    await settings.saveBackup({ lastError: e.message || String(e) });
    return null;
  } finally {
    autoRunning = false;
  }
}

export async function readBackupFile(bytes, password) {
  return decodeBackup(bytes, password);
}

export async function restoreBackup(decoded, mode) {
  return applyRestore(db, decoded, { mode });
}

// ---------------------------------------------------------------- archiving old jobs

/**
 * Signed jobs older than `days` that still have photos on this device. A job is
 * "ready" once its PDFs are in the cloud (job report, and the survey if it has one),
 * so nothing is lost when its photos are removed here.
 */
export async function archiveCandidates(days = 180, now = Date.now()) {
  const cutoff = new Date(now - days * 864e5).toISOString();
  const jobs = (await db.allJobs()).filter((j) => j.status === 'signed' && !j.archivedAt && (j.customerSignedAt || j.updatedAt || '') < cutoff);
  const out = [];
  for (const j of jobs) {
    const photos = (await db.blobsForJob(j.id)).filter((b) => b.kind === 'photo');
    if (!photos.length) continue;
    const surveyDone = j.survey?.status === 'done';
    out.push({ job: j, photos: photos.length, bytes: photos.reduce((a, b) => a + (b.blob?.size || 0), 0), ready: !!j.cloudCopyAt && (!surveyDone || !!j.survey.cloudCopyAt) });
  }
  return out;
}

/** Copy the missing PDFs of these jobs to the cloud. Returns how many jobs are now ready. */
export async function copyMissingPdfs(list, onProgress = () => {}) {
  let ok = 0;
  for (const [i, c] of list.entries()) {
    onProgress(i + 1, list.length);
    try {
      let j = await db.getJob(c.job.id);
      if (j.survey?.status === 'done' && !j.survey.cloudCopyAt) { await copyReportToCloud(j, 'survey'); j = await db.getJob(j.id); }
      if (!j.cloudCopyAt) await copyReportToCloud(j, 'job');
      ok++;
    } catch { /* stays not ready */ }
  }
  return ok;
}

/** Remove the photos of these jobs from this device (signatures, details and the PDFs in the cloud stay). */
export async function archiveJobs(list) {
  let freed = 0;
  for (const c of list) {
    const j = await db.getJob(c.job.id);
    if (!j || j.archivedAt) continue;
    const photos = (await db.blobsForJob(j.id)).filter((b) => b.kind === 'photo');
    for (const b of photos) { freed += b.blob?.size || 0; await db.deleteBlob(b.id); }
    j.archivedAt = new Date().toISOString();
    j.archivedPhotos = photos.length;
    await db.putRec('jobs', j);
  }
  return freed;
}

/** Space used by photos and receipts on this device. */
export async function storageUse() {
  const blobs = await db.all('blobs');
  const sum = (k) => blobs.filter((b) => b.kind === k).reduce((a, b) => a + (b.blob?.size || 0), 0);
  let quota = null;
  try { quota = await navigator.storage?.estimate?.(); } catch { /* not available */ }
  return { photos: sum('photo'), receipts: sum('receipt'), count: blobs.filter((b) => b.kind === 'photo').length, usage: quota?.usage || 0, quota: quota?.quota || 0 };
}

// ---------------------------------------------------------------- invoices and quotes

export async function invoicingSettings() {
  const { DEFAULT_INVOICING } = await import('./invoices.js');
  return { ...DEFAULT_INVOICING, ...(await db.get('invoicing')) };
}

export async function makeInvoicePdf(d) {
  const [{ buildInvoicePdf }, { docFileName }] = await Promise.all([import('./invoice-report.js'), import('./invoices.js')]);
  const company = await settings.company();
  const bytes = buildInvoicePdf(d, { company, logo: await bytesOf(company.logoId), invoicing: await invoicingSettings() });
  return { bytes, fileName: docFileName(d) };
}

/** Make a new invoice or quote for a job (numbered on this device). */
export async function createInvoice(job, kind = 'invoice') {
  const { newDocument, formatNumber } = await import('./invoices.js');
  const inv = await invoicingSettings();
  const n = await db.nextSeq(kind);
  const d = newDocument({ kind, job, client: await clientFor(job, job.snapshot), company: await settings.company(), settings: inv, number: formatNumber(kind === 'quote' ? inv.quotePrefix : inv.invoicePrefix, n) });
  await db.putRec('invoices', d);
  return d;
}

export async function sendInvoiceEmail(d, { to, cc, subject, text, useApp = false }) {
  const { bytes, fileName } = await makeInvoicePdf(d);
  const method = await sendPdfEmail(bytes, fileName, { to, cc, subject, text, useApp });
  const next = { ...d, status: d.status === 'draft' ? 'sent' : d.status, emails: [...(d.emails || []), { to, cc, at: new Date().toISOString(), method }] };
  await db.putRec('invoices', next);
  return next;
}
