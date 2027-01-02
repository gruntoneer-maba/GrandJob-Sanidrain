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
export const acceptNewKey = (id) => editTrust(id, (t) => ({ ...t, jwk: t.pendingJwk || t.jwk, pendingJwk: undefined, keyChangedAt: new Date().toISOString(),
  ...(t.pendingJwk ? { hq: undefined, licence: undefined, reviewKey: undefined } : {}) })); // the new key has to prove it's HQ again

export async function syncAlerts() { return (await db.get('syncAlerts')) || []; }
export const clearSyncAlerts = () => db.set('syncAlerts', []);
async function addAlerts(list) {
  if (!list?.length) return;
  const at = new Date().toISOString();
  const cur = await syncAlerts();
  const next = [...list.map((text) => ({ text, at })), ...cur.filter((a) => !list.includes(a.text))].slice(0, 30);
  await db.set('syncAlerts', next);
}

export const HQ_NEEDS_UPDATE = 'HQ has to update GrandJob and sync first, so reports can be sent encrypted. They then go by themselves.';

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
      const [key, hq] = [await deviceKey(), await hqContext()];
      const result = await syncOnce(adapterFor(s), {
        deviceId: me.id,
        deviceName: me.name || eng?.name || '',
        eventsToPublish: (present) => db.eventsToPublish(present),
        importEvents: (ev) => db.importEvents(ev),
        seen: { get: async () => (await db.get('syncSeen')) || {}, set: (v) => db.set('syncSeen', v) },
        after: () => db.recomputeStock(computeStock),
        key,
        trust: { get: async () => (await db.get('syncTrust')) || {}, set: (v) => db.set('syncTrust', v) },
        knownSigs: () => db.knownSigs(),
        idsFrom: (id) => db.idsFrom(id),
        saveSigs: (ev) => db.saveSigs(ev),
        ...hq,
        checkLicence: (code, jwk) => hqFromCode(code, jwk),
        current: (type, id) => db.getRec(SHARED[type], id),
        endorsed: () => endorsedIds(),
        locks: { merge: mergeLockRecords },
        reviewKey: hq.myHq ? await reviewKeyRecord(await ownReviewKey(), me.id, key.privateKey) : null,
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
        if (rv.held) result.problems.push(`${rv.held} report${rv.held === 1 ? ' is' : 's are'} waiting on this device. ${HQ_NEEDS_UPDATE}`);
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

import { reviewId, reviewRecord } from './review.js';
import { makeReviewKey, reviewKeyRecord, checkReviewKey } from './review-crypto.js';
import { addToOutbox, pushReports, clearReports, pullReports, passOnKeys, sealedFileName } from './review-box.js';
import { signEvent } from './stock-sync.js';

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
  await addToOutbox(db, job.id, kind);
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
  const keys = (await db.get('reviewKeys')) || {};
  const locked = (r) => { const k = keys[sealedFileName(r.jobId, r.kind)]; return !!k && !k.key; };
  return recs.filter((r) => r.status === 'waiting' && !r.deleted)
    .map((r) => ({ ...r, here: jobs.has(r.jobId) && (!!jobs.get(r.jobId).reviewIn?.[r.kind]), locked: locked(r) }))
    .sort((a, b) => (b.sentAt || '').localeCompare(a.sentAt || ''));
}

/** This HQ device's key for reading reports (made once; the private half can't be read out). */
async function ownReviewKey() {
  let k = await db.get('reviewKey');
  if (!k?.privateKey || !k?.publicJwk) { k = await makeReviewKey(); await db.set('reviewKey', k); }
  return k;
}

/**
 * The HQ devices that can read a report: activated with a real HQ code, with a
 * reading key signed by that device, and not blocked or deactivated. All of it is
 * checked here each time, never taken from a flag in the shared folder.
 */
async function reviewReaders() {
  const [trust, off, me, hq] = await Promise.all([db.get('syncTrust'), deactivatedDevices(), deviceInfo(), hqStatus()]);
  const readers = [];
  for (const [id, t] of Object.entries(trust || {})) {
    if (id === me.id || t.blocked || off.has(id) || !t.reviewKey) continue;
    if (!(await hqFromCode(t.licence, t.jwk)) || !(await checkReviewKey(t.reviewKey, id, t.jwk))) continue;
    readers.push({ id, jwk: t.reviewKey.data.jwk });
  }
  if (hq.me) readers.push({ id: me.id, jwk: (await ownReviewKey()).publicJwk });
  return readers;
}

/** Engineer: is there an HQ device that can read encrypted reports? If not, they wait on this device. */
export const hqCanRead = async () => (await reviewReaders()).length > 0;

/** One review round, after the stock sync (so new devices' keys are known). */
async function reviewRound(adapter) {
  const [me, hq, key, trust, readers] = await Promise.all([deviceInfo(), hqStatus(), deviceKey(), db.get('syncTrust'), reviewReaders()]);
  const ctx = { adapter, db, me, signingKey: key.privateKey, trust: trust || {}, hqName: hq.name, reviewKey: hq.me ? await ownReviewKey() : null, readers };
  const { sent, held } = await pushReports(ctx);
  if (!hq.me || (await thisDeviceLock())) {
    await passOnKeys(ctx);
    return { sent, held, got: 0, alerts: [] };
  }
  const files = await adapter.list();
  await clearReports(ctx, files);
  const r = await pullReports(ctx, files);
  if (r.got) window.dispatchEvent?.(new Event('gj:changed'));
  await passOnKeys(ctx);
  return { sent, held, ...r };
}
