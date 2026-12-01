// Stock locations, van requests and the shared-folder sync, tied to storage.
import { db, deviceInfo, SHARED } from './db.js';
import { settings } from './settings.js';
import { computeStock, transferMoves, WAREHOUSE, vanId } from './stock.js';
import {
  syncOnce, folderAdapter, oneDriveAdapter, googleDriveAdapter, dropboxAdapter, dropboxPathRoot,
  resolveOneDriveFolder, googleFolderId, keyFingerprint, needsHq,
} from './stock-sync.js';
import { accessToken, authedFetch, currentAuth } from './cloud-auth.js';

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
  if (!s.enabled || !s.provider) return false;
  if (s.provider === 'folder') return !!s.localFolder;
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
  const token = () => accessToken();
  if (s.provider === 'folder') return folderAdapter(window.GrandJobDesktop, s.localFolder);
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

/** Devices this one knows, with their key fingerprints and any warnings. */
export async function trustedDevices() {
  const trust = (await db.get('syncTrust')) || {};
  return Promise.all(Object.entries(trust).map(async ([id, t]) => ({
    id, ...t, fingerprint: t.jwk ? await keyFingerprint(t.jwk) : '', pendingFingerprint: t.pendingJwk ? await keyFingerprint(t.pendingJwk) : '',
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
  if (running) { again = true; return running; }
  running = (async () => {
    const s = await syncSettings();
    if (!syncConfigured(s)) return null;
    if (s.provider !== 'folder' && !(await currentAuth())) {
      await saveSyncSettings({ lastError: 'Sign in on this device to sync stock.' });
      return null;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
    try {
      if (!(await db.get('syncSeeded'))) { await db.seedEvents(); await db.set('syncSeeded', true); }
      const me = await deviceInfo();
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
      });
      await addAlerts(result.alerts);
      await saveSyncSettings({
        lastSyncAt: new Date().toISOString(), lastError: result.problems.length ? result.problems.join('; ') : null,
        lastResult: { imported: result.imported, devices: result.devices },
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
