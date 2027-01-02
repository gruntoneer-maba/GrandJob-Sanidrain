// Stock locations, van requests and the shared-folder sync, tied to storage.
import { db, deviceInfo, SHARED, isDemo } from './db.js';
import { demoAdapter } from './demo.js';
import { settings } from './settings.js';
import { computeStock, transferMoves, WAREHOUSE, vanId } from './stock.js';
import {
  syncOnce, folderAdapter, oneDriveAdapter, googleDriveAdapter, dropboxAdapter, dropboxPathRoot,
  resolveOneDriveFolder, googleFolderId, keyFingerprint, needsHq,
} from './stock-sync.js';
import { folderBridge, folderHere } from './native.js';
import { accessToken, authedFetch, currentAuth } from './cloud-auth.js';
import { mergeLocks, lockedDevices, nextLockTime } from './device-lock.js';

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('')}`);

// ---------------------------------------------------------------- settings

export async function stockSettings() {
  return { mode: 'single', ...(await db.get('stockSettings')) };
}
export const saveStockSettings = (s) => db.set('stockSettings', s);

export async function syncSettings() {
  return { provider: '', enabled: false, intervalMin: 5, ...(await db.get('syncSettings')) };
}
export async function saveSyncSettings(patch) {
  const next = { ...(await syncSettings()), ...patch };
  await db.set('syncSettings', next);
  return next;
}

export async function stockLevels() {
  return computeStock(await db.all('movements'));
}

// ---------------------------------------------------------------- van requests

export async function createRequest(engineer, lines, note = '') {
  const r = {
    id: uid(), engineerId: engineer.id, engineerName: engineer.name,
    lines: lines.filter((l) => Number(l.qty) > 0).map((l) => ({ materialId: l.materialId, name: l.name, unit: l.unit, qty: Number(l.qty) })),
    note, status: 'requested', createdAt: new Date().toISOString(),
  };
  if (!r.lines.length) throw new Error('Add at least one item.');
  await db.putRequest(r);
  syncSoon();
  return r;
}

/** HQ approves: the items move from the warehouse into the engineer's van. */
export async function approveRequest(r, { approver, qtys = {} } = {}) {
  const transferId = uid();
  const moves = [];
  const lines = r.lines.map((l) => ({ ...l, sent: qtys[l.materialId] ?? l.qty }));
  for (const l of lines) {
    if (!(Number(l.sent) > 0)) continue;
    moves.push(...transferMoves({ materialId: l.materialId, qty: l.sent, from: WAREHOUSE, to: vanId(r.engineerId), transferId, requestId: r.id, note: `Request for ${r.engineerName}` }));
  }
  await db.addMovements(moves.map((m) => ({ ...m, by: approver })));
  await db.putRequest({ ...r, lines, status: 'approved', decidedBy: approver, decidedAt: new Date().toISOString(), transferId });
  syncSoon();
}

export async function rejectRequest(r, { approver, reason = '' } = {}) {
  await db.putRequest({ ...r, status: 'rejected', decidedBy: approver, decidedAt: new Date().toISOString(), reason });
  syncSoon();
}

export async function cancelRequest(r) {
  await db.putRequest({ ...r, status: 'cancelled', decidedAt: new Date().toISOString() });
  syncSoon();
}

/** Move stock between any two places (e.g. van back to the warehouse). */
export async function transferStock({ materialId, qty, from, to, by, note = '' }) {
  await db.addMovements(transferMoves({ materialId, qty, from, to, transferId: uid(), note }).map((m) => ({ ...m, by })));
  syncSoon();
}

// ---------------------------------------------------------------- sync

const listeners = new Set();
export const onSyncChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const notify = () => listeners.forEach((fn) => { try { fn(); } catch { /* ignore */ } });

export function syncConfigured(s) {
  if (isDemo()) return true;
  if (!s.enabled || !s.provider) return false;
  if (s.provider === 'folder') return folderHere(s.localFolder);
  if (s.provider === 'microsoft') return !!s.folder?.itemId;
  if (s.provider === 'google') return !!s.folderId;
  if (s.provider === 'dropbox') return !!s.path;
  return false;
}

/** Work out where the shared folder is, from what the admin pasted. */
export async function resolveFolder(provider, input) {
  const token = () => accessToken();
  if (provider === 'microsoft') return { folder: await resolveOneDriveFolder({ http: authedFetch, token, link: input }) };
  if (provider === 'google') return { folderId: googleFolderId(input) };
  if (provider === 'dropbox') {
    const path = `/${String(input).trim().replace(/^https?:\/\/\S+/i, '').replace(/^\/+|\/+$/g, '')}`;
    if (path === '/') throw new Error('Enter the shared folder’s path in Dropbox, e.g. /GrandJob Stock');
    // Team spaces: work from the team root so team folders are found by the same path on every device.
    let pathRoot = '';
    try {
      const r = await authedFetch('https://api.dropboxapi.com/2/users/get_current_account', { method: 'POST', headers: { Authorization: `Bearer ${await token()}` } });
      if (r.ok) pathRoot = dropboxPathRoot(JSON.parse(await r.text()).root_info);
    } catch { /* personal account or offline: use the member's own folder */ }
    return { path, pathRoot };
  }
  throw new Error('Unknown provider');
}

function adapterFor(s) {
  if (isDemo()) return demoAdapter; // whatever the settings say: the demo never reaches a real folder
  const token = () => accessToken();
  if (s.provider === 'folder') return folderAdapter(folderBridge(), s.localFolder);
  if (s.provider === 'microsoft') return oneDriveAdapter({ http: authedFetch, token, driveId: s.folder.driveId, itemId: s.folder.itemId });
  if (s.provider === 'google') return googleDriveAdapter({ http: authedFetch, token, folderId: s.folderId });
  if (s.provider === 'dropbox') return dropboxAdapter({ http: authedFetch, token, path: s.path, pathRoot: s.pathRoot || '' });
  throw new Error('Stock sync isn’t set up.');
}

// ---------------------------------------------------------------- signing keys

import { deviceKey, hqFromCode, licence as ownLicence } from './licence.js';

export { deviceKey };

// ---------------------------------------------------------------- HQ devices

/** This device's code, and whether it is an HQ device. */
async function hqContext() {
  const lic = await ownLicence();
  const me = lic.ok && lic.hq ? { name: lic.name, issued: lic.issued } : null;
  if (me) await endorseOnce(me);
  return { licenceCode: lic.ok ? lic.code : '', myHq: me };
}

/** Records HQ has vouched for (made before there was an HQ device). */
async function endorsedIds() {
  const trust = (await db.get('syncTrust')) || {};
  const set = new Set();
  for (const e of await db.all('events')) if (e.type === 'endorse' && (trust[e.deviceId]?.hq || trust[e.deviceId]?.self)) for (const id of e.data.ids || []) set.add(id);
  return set;
}

/**
 * The first time a device becomes HQ, it vouches for the HQ-only records that
 * other devices made before HQ devices existed, so every device keeps the same
 * stock history. Anything after that must come from an HQ device.
 */
async function endorseOnce(me) {
  if (await db.get('hqEndorsed')) return;
  const trust = (await db.get('syncTrust')) || {};
  const { id: myId } = await deviceInfo();
  const ids = (await db.all('events'))
    .filter((e) => e.deviceId !== myId && !trust[e.deviceId]?.hq && e.type !== 'endorse' && needsHq(e, null))
    .map((e) => e.id);
  const at = new Date().toISOString();
  if (ids.length) await db.putRec('events', { id: `endorse:${myId}:${at}`, type: 'endorse', deviceId: myId, at, data: { id: `endorse-${myId}`, ids, by: me.name } });
  await db.set('hqEndorsed', new Date().toISOString());
}

/** Is this device allowed to use HQ screens? (Yes until HQ devices are set up.) */
export async function canDoHq() {
  const s = await hqStatus();
  return !s.mode || s.me;
}

export async function hqStatus() {
  const [lic, trust] = await Promise.all([ownLicence(), db.get('syncTrust')]);
  const me = lic.ok && lic.hq;
  const others = Object.values(trust || {}).filter((t) => t.hq && !t.self);
  return { me, name: me ? lic.name : '', mode: me || others.length > 0, hqDevices: others };
}

// ---------------------------------------------------------------- deactivated devices

let lockWrites = Promise.resolve();
/** Add deactivation records (one write at a time, so a sync can't undo a tap). */
function mergeLockRecords(records) {
  const next = lockWrites.then(async () => {
    const have = (await db.get('deviceLocks')) || [];
    const all = mergeLocks(have, records);
    if (records.length) await db.set('deviceLocks', all);
    return all;
  });
  lockWrites = next.catch(() => {});
  return next;
}

/** Devices HQ has switched off: Map id → {at, by}. */
export const deactivatedDevices = async () => lockedDevices(await db.get('deviceLocks'));

/** Set when HQ has switched this device off: {at, by}, otherwise null. */
export async function thisDeviceLock() {
  const records = await db.get('deviceLocks');
  return records?.length ? lockedDevices(records).get((await deviceInfo()).id) || null : null;
}

/** HQ: switch another device off, or on again. It happens when that device next syncs. */
export async function setDeviceOff(id, off) {
  const [hq, me, key] = await Promise.all([hqStatus(), deviceInfo(), deviceKey()]);
  if (!hq.me) throw new Error('Only an HQ device can do this.');
  if (id === me.id) throw new Error('A device can’t deactivate itself. Use another HQ device.');
  const at = nextLockTime(await db.get('deviceLocks'), id);
  await mergeLockRecords([await signEvent({ id: `lock:${me.id}:${id}`, type: 'device', deviceId: me.id, at, data: { id, off, by: hq.name || 'HQ' } }, key.privateKey)]);
}

/** Devices this one knows, with their key fingerprints and any warnings. */
export async function trustedDevices() {
  const trust = (await db.get('syncTrust')) || {};
  const off = await deactivatedDevices();
  return Promise.all(Object.entries(trust).map(async ([id, t]) => ({
    id, ...t, off: off.get(id) || null, fingerprint: t.jwk ? await keyFingerprint(t.jwk) : '', pendingFingerprint: t.pendingJwk ? await keyFingerprint(t.pendingJwk) : '',
  })));
}

async function editTrust(id, fn) {
  const trust = (await db.get('syncTrust')) || {};
  if (!trust[id]) return;
  trust[id] = fn(trust[id]);
  await db.set('syncTrust', trust);
  await db.set('syncSeen', {}); // read every file again with the new rules
}
export const blockDevice = (id, blocked = true) => editTrust(id, (t) => ({ ...t, blocked }));
export const acceptNewKey = (id) => editTrust(id, (t) => ({ ...t, jwk: t.pendingJwk || t.jwk, pendingJwk: undefined, keyChangedAt: new Date().toISOString() }));

export async function syncAlerts() { return (await db.get('syncAlerts')) || []; }
export const clearSyncAlerts = () => db.set('syncAlerts', []);
async function addAlerts(list) {
  if (!list?.length) return;
  const at = new Date().toISOString();
  const cur = await syncAlerts();
  const next = [...list.map((text) => ({ text, at })), ...cur.filter((a) => !list.includes(a.text))].slice(0, 30);
  await db.set('syncAlerts', next);
}

let running = null;
let again = false;

/** Sync now. Safe to call often: rounds never overlap. */
export function runSync({ quiet = false } = {}) {
  // Tapping Sync while a round is under way: wait for it, then do a fresh one,
  // so changes made on other devices just now are picked up.
  if (running && !quiet) return running.catch(() => {}).then(() => runSync({ quiet }));
  if (running) { again = true; return running; }
  running = (async () => {
    const s = await syncSettings();
    if (!syncConfigured(s)) return null;
    if (!isDemo() && s.provider !== 'folder' && !(await currentAuth())) {
      await saveSyncSettings({ lastError: 'Sign in on this device to sync stock.' });
      return null;
    }
    if (!isDemo() && typeof navigator !== 'undefined' && navigator.onLine === false) return null;
    try {
      if (!(await db.get('syncSeeded'))) { await db.seedEvents(); await db.set('syncSeeded', true); }
      const me = await deviceInfo();
      const wasLocked = !!(await thisDeviceLock());
      const eng = await settings.currentEngineer();
      const result = await syncOnce(adapterFor(s), {
        deviceId: me.id,
        deviceName: me.name || eng?.name || '',
        eventsToPublish: (present) => db.eventsToPublish(present),
        importEvents: (ev) => db.importEvents(ev),
        seen: { get: async () => (await db.get('syncSeen')) || {}, set: (v) => db.set('syncSeen', v) },
        after: () => db.recomputeStock(computeStock),
        key: await deviceKey(),
        trust: { get: async () => (await db.get('syncTrust')) || {}, set: (v) => db.set('syncTrust', v) },
        knownSigs: () => db.knownSigs(),
        idsFrom: (id) => db.idsFrom(id),
        saveSigs: (ev) => db.saveSigs(ev),
        ...(await hqContext()),
        checkLicence: (code, jwk) => hqFromCode(code, jwk),
        current: (type, id) => db.getRec(SHARED[type], id),
        endorsed: () => endorsedIds(),
        locks: { merge: mergeLockRecords },
        parts: { get: () => db.get('syncParts'), set: (v) => db.set('syncParts', v) },
        partIds: { get: () => db.get('syncPartIds'), set: (v) => db.set('syncPartIds', v) },
        eventIds: () => db.eventIds(),
        getEvents: (ids) => db.getEvents(ids),
      });
      await addAlerts(result.alerts);
      if (result.locked !== wasLocked) notify(); // lock (or open) the screen now, before any reports are sent
      try {
        const rv = await reviewRound(adapterFor(s));
        await addAlerts(rv.alerts);
        Object.assign(result, { reviewsSent: rv.sent, reviewsIn: rv.got });
      } catch (e) { result.problems.push(`Reports for review: ${e.message || e}`); }
      await saveSyncSettings({
        lastSyncAt: new Date().toISOString(), lastError: result.problems.length ? result.problems.join('; ') : null,
        lastResult: { imported: result.imported, devices: result.devices, size: result.size, parts: result.parts, waiting: result.waiting },
      });
      return result;
    } catch (e) {
      await saveSyncSettings({ lastError: e.message || String(e) });
      if (!quiet) throw e;
      return null;
    }
  })().finally(() => {
    running = null;
    notify();
    if (again) { again = false; setTimeout(() => runSync({ quiet: true }), 0); }
  });
  return running;
}

let soonTimer = null;
/** Sync a few seconds after a local stock change (batches quick edits). */
export function syncSoon(ms = 3000) {
  clearTimeout(soonTimer);
  soonTimer = setTimeout(() => runSync({ quiet: true }), ms);
}

let started = false;
export function startAutoSync() {
  if (started) return;
  started = true;
  setTimeout(() => runSync({ quiet: true }), 2500);
  setInterval(async () => {
    const s = await syncSettings();
    if (syncConfigured(s) && document.visibilityState === 'visible') runSync({ quiet: true });
  }, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') runSync({ quiet: true }); });
  window.addEventListener('online', () => runSync({ quiet: true }));
}

// ---------------------------------------------------------------- HQ review of reports

import {
  REVIEW_SUFFIX, KINDS, reviewId, reviewFileName, reviewRecord, buildPackage, readPackage, doneMarker, mergeIncoming,
  blobToB64, b64ToBlob,
} from './review.js';
import { signEvent, verifyEvent } from './stock-sync.js';

/** Reports from this device go to HQ first: there is an HQ device in the folder, and this isn't one. */
export async function reviewNeeded() {
  const [s, hq] = await Promise.all([syncSettings(), hqStatus()]);
  return syncConfigured(s) && !hq.me && hq.hqDevices.length > 0;
}

export const getReview = (jobId, kind) => db.getRec('reviews', reviewId(jobId, kind)).catch(() => null);

/** Engineer: hand a finished survey or signed job to HQ. Sent at the next sync. */
export async function sendForReview(job, kind) {
  const me = await deviceInfo();
  const prev = await getReview(job.id, kind);
  const { allClients } = await import('./clients.js');
  const clientName = (await allClients()).find((c) => c.id === job.clientId)?.name || '';
  await db.putShared('review', reviewRecord(job, kind, { status: 'waiting', deviceId: me.id, clientName, prev: prev?.status === 'waiting' ? prev : null }));
  const out = (await db.get('reviewOutbox')) || [];
  if (!out.some((o) => o.jobId === job.id && o.kind === kind)) out.push({ jobId: job.id, kind });
  await db.set('reviewOutbox', out);
  syncSoon(500);
}

/** HQ: mark a report as reviewed (and emailed, if it was). The engineer's package is cleared from the folder. */
export async function finishReview(job, kind, { emailed = false } = {}) {
  const hq = await hqStatus();
  const prev = await getReview(job.id, kind);
  const mark = { by: hq.name || 'HQ', at: new Date().toISOString() };
  job.reviewed = { ...(job.reviewed || {}), [kind]: mark };
  await db.putJob(job);
  await db.putShared('review', { ...(prev || reviewRecord(job, kind)), status: emailed ? 'sent' : 'approved', reviewedBy: mark.by, reviewedAt: mark.at });
  const clear = (await db.get('reviewClear')) || [];
  if (!clear.some((c) => c.jobId === job.id && c.kind === kind)) clear.push({ jobId: job.id, kind });
  await db.set('reviewClear', clear);
  syncSoon(500);
}

/** HQ: put the reviewed mark on before the PDF is made (it is printed on the report). */
export async function markReviewed(job, kind) {
  const hq = await hqStatus();
  job.reviewed = { ...(job.reviewed || {}), [kind]: { by: hq.name || 'HQ', at: new Date().toISOString() } };
  await db.putJob(job);
}

/** Reports waiting for this HQ device, newest first. */
export async function reviewQueue() {
  const recs = await db.all('reviews').catch(() => []);
  const jobs = new Map((await db.allJobs()).map((j) => [j.id, j]));
  return recs.filter((r) => r.status === 'waiting' && !r.deleted)
    .map((r) => ({ ...r, here: jobs.has(r.jobId) && (!!jobs.get(r.jobId).reviewIn?.[r.kind]) }))
    .sort((a, b) => (b.sentAt || '').localeCompare(a.sentAt || ''));
}

async function pushOutbox(adapter, key, me) {
  const out = (await db.get('reviewOutbox')) || [];
  const left = [];
  let sent = 0;
  let problem = null;
  for (const o of out) {
    const job = await db.getJob(o.jobId);
    if (!job) continue;
    try {
      const blobs = await Promise.all((await db.blobsForJob(job.id)).filter((b) => b.blob).map(async (b) => ({
        id: b.id, jobId: b.jobId, kind: b.kind, type: b.blob.type || 'image/jpeg', data: await blobToB64(b.blob),
      })));
      const pkg = await signEvent(buildPackage({ job, kind: o.kind, blobs, deviceId: me.id, deviceName: me.name || '' }), key.privateKey);
      await adapter.write(reviewFileName(job.id, o.kind), JSON.stringify(pkg));
      job.reviewSent = { ...(job.reviewSent || {}), [o.kind]: pkg.sentAt };
      await db.putRec('jobs', job);
      sent++;
    } catch (e) {
      left.push(o);
      problem = e;
    }
  }
  await db.set('reviewOutbox', left);
  if (problem) throw problem; // the rest goes at the next sync
  return sent;
}

async function clearDone(adapter, files, by) {
  const clear = (await db.get('reviewClear')) || [];
  const left = [];
  for (const c of clear) {
    const name = reviewFileName(c.jobId, c.kind);
    if (!files.some((x) => x.name === name)) continue;
    try { await adapter.write(name, JSON.stringify(doneMarker({ id: reviewId(c.jobId, c.kind), jobId: c.jobId, kind: c.kind }, by))); } catch { left.push(c); }
  }
  await db.set('reviewClear', left);
}

/** HQ: bring in packages from engineers' devices. */
async function pullInbox(adapter, files, trust) {
  const seen = (await db.get('reviewSeen')) || {};
  const alerts = [];
  let got = 0;
  const list = files.filter((f) => f.name.endsWith(REVIEW_SUFFIX) && seen[f.name] !== String(f.modified || ''))
    .sort((a, b) => Number(b.name.endsWith(`-survey${REVIEW_SUFFIX}`)) - Number(a.name.endsWith(`-survey${REVIEW_SUFFIX}`))); // surveys first
  for (const f of list) {
    let pkg;
    try { pkg = readPackage(await adapter.read(f)); } catch { continue; } // try again next round
    seen[f.name] = String(f.modified || '');
    if (!pkg || pkg.done) continue;
    if (f.name !== reviewFileName(pkg.jobId, pkg.kind)) continue;
    const t = trust[pkg.deviceId];
    if (!t?.jwk || t.blocked || !(await verifyEvent(pkg, t.jwk))) {
      alerts.push(`A ${pkg.kind} report for review in ${f.name} isn’t signed by a known device. It was ignored.`);
      continue;
    }
    const local = await db.getJob(pkg.jobId);
    if (local?.reviewIn?.[pkg.kind] === pkg.sentAt) continue;
    if (local && !local.reviewIn) { // never let a package replace a job made on this device
      alerts.push(`A report for review from ${t.name || 'a device'} has the same id as a job made on this device. It was ignored.`);
      continue;
    }
    for (const b of pkg.blobs) {
      const had = await db.getBlob(b.id);
      if (had && had.jobId !== pkg.jobId) continue; // another job's photo: leave it alone
      await db.putBlob({ id: b.id, jobId: b.jobId, kind: b.kind, blob: b64ToBlob(b.data, b.type) });
    }
    const merged = mergeIncoming(local, pkg.record, pkg.kind);
    merged.reviewIn = { ...(local?.reviewIn || {}), [pkg.kind]: pkg.sentAt };
    merged.reviewFrom = { ...(local?.reviewFrom || {}), [pkg.kind]: { device: t.name || pkg.deviceName || '', at: pkg.sentAt } };
    await db.putRec('jobs', merged);
    got++;
  }
  await db.set('reviewSeen', seen);
  return { got, alerts };
}

/** One review round, after the stock sync (so new devices' keys are known). */
async function reviewRound(adapter) {
  const [me, hq, key, trust] = await Promise.all([deviceInfo(), hqStatus(), deviceKey(), db.get('syncTrust')]);
  const sent = await pushOutbox(adapter, key, me);
  if (!hq.me || (await thisDeviceLock())) return { sent, got: 0, alerts: [] };
  const files = await adapter.list();
  await clearDone(adapter, files, hq.name);
  const r = await pullInbox(adapter, files, trust || {});
  if (r.got) window.dispatchEvent?.(new Event('gj:changed'));
  return { sent, ...r };
}
