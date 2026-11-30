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
  const terms = job.snapshot ? job.snapshot.terms : termsFor(client, (await settings.terms()).text);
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
 * Make a backup now: keep a copy on the phone (rotating), and overwrite the
 * linked Google Drive file if one is set. Returns what happened.
 */
export async function runBackup() {
  const b = await settings.backup();
  if (!b.password) throw new Error('Set a backup password in Backup settings first.');
  const company = await settings.company();
  const bytes = await createBackupBytes();
  const name = backupFileName(company.name);
  const result = { name, size: bytes.length, local: false, drive: false, driveError: null };

  if (native.isApp()) {
    await native.saveLocalBackup(name, bytes);
    result.local = true;
    const all = await listLocalBackups();
    for (const old of all.slice(Math.max(1, Number(b.keepLocal) || 5))) await deleteLocalBackup(old.name);
  }

  const patch = { lastBackupAt: new Date().toISOString(), lastError: null };
  if (b.driveUri) {
    try {
      await native.writeToSavedLocation(b.driveUri, bytes);
      result.drive = true;
      patch.lastDriveAt = patch.lastBackupAt;
    } catch (e) {
      result.driveError = e.message || String(e);
      patch.lastError = `Google Drive: ${result.driveError}`;
    }
  }
  if (!native.isApp() && !b.driveUri) {
    // Browser (testing): download the file instead.
    native.downloadBlob(new Blob([bytes], { type: 'application/octet-stream' }), name);
  }
  await settings.saveBackup(patch);
  return { ...result, bytes };
}

let autoRunning = false;
/** Called on start-up and when the app comes back to the front. */
export async function maybeAutoBackup() {
  if (autoRunning || !native.isApp()) return null;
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
