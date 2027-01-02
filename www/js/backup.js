// Encrypted backup files (.gjbackup) holding every job, photo, signature,
// material, setting and the company logo.
//
// File layout:  "GJBK" | version (1 byte) | salt (16) | iv (12) | AES-GCM ciphertext
// Plaintext:    jsonLength (4 bytes, big-endian) | JSON | blob bytes back to back
// Key:          PBKDF2-SHA256 (200k rounds) from the backup password.

export const MAGIC = [0x47, 0x4a, 0x42, 0x4b]; // GJBK
export const FORMAT_VERSION = 1;
// Demo files (demo.js) say 2, so versions without demo mode refuse them instead of
// replacing the real data.
export const DEMO_VERSION = 2;
// Backups from the general GrandJob app can't be restored here (different data).
export const APP_ID = 'grandjob-sanidrain';
const ITERATIONS = 200000;

// Settings that belong to "company setup" (copied to another engineer's phone),
// including the client companies and their report layouts.
export const SETUP_KV = ['company', 'clients', 'terms', 'smtp', 'emailTemplate', 'surveyEmailTemplate', 'engineers', 'materialFields', 'pin', 'backup', 'setupDone', 'expenseSettings', 'stockSettings', 'syncSettings'];
// Never restored onto another phone: which engineer uses *this* phone.
const DEVICE_KV = ['installId', 'licence', 'syncKey', 'hqEndorsed', 'deviceLocks', 'currentEngineerId', 'deviceId', 'deviceName', 'cloudAuth', 'mailAuth', 'reportCloud', 'reportCloudAuth', 'reportCloudQueue', 'syncSeen', 'syncSeeded', 'syncParts', 'syncPartIds', 'expenseEngineerId', 'reviewOutbox', 'reviewClear', 'reviewSeen', 'reviewKey', 'reviewKeys', 'reviewGrants'];

async function deriveKey(password, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

/**
 * @param {object} meta   JSON-safe data (stores, kv, blob index is added here)
 * @param {{id:string, data:Uint8Array, [k:string]:any}[]} blobs
 * @param {string} password
 * @returns {Promise<Uint8Array>}
 */
export async function encodeBackup(meta, blobs, password, version = FORMAT_VERSION) {
  if (!password) throw new Error('Set a backup password first.');
  let offset = 0;
  const index = blobs.map(({ data, ...rest }) => {
    const entry = { ...rest, offset, length: data.length };
    offset += data.length;
    return entry;
  });
  const json = new TextEncoder().encode(JSON.stringify({ ...meta, blobs: index }));
  const plain = new Uint8Array(4 + json.length + offset);
  new DataView(plain.buffer).setUint32(0, json.length);
  plain.set(json, 4);
  let pos = 4 + json.length;
  for (const b of blobs) { plain.set(b.data, pos); pos += b.data.length; }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const out = new Uint8Array(4 + 1 + 16 + 12 + cipher.length);
  out.set(MAGIC, 0);
  out[4] = version;
  out.set(salt, 5);
  out.set(iv, 21);
  out.set(cipher, 33);
  return out;
}

export function isBackupFile(bytes) {
  return bytes && bytes.length > 33 && MAGIC.every((b, i) => bytes[i] === b);
}

/** @returns {Promise<{meta: object, blobs: {data: Uint8Array}[]}>} */
export async function decodeBackup(bytes, password) {
  if (!isBackupFile(bytes)) throw new Error('This isn’t a GrandJob Sanidrain backup file.');
  if (bytes[4] > DEMO_VERSION) throw new Error('This backup was made by a newer version of GrandJob Sanidrain. Update the app first.');
  const salt = bytes.slice(5, 21);
  const iv = bytes.slice(21, 33);
  const key = await deriveKey(password, salt);
  let plain;
  try {
    plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, bytes.slice(33)));
  } catch {
    throw new Error('Wrong backup password, or the file is damaged.');
  }
  const jsonLen = new DataView(plain.buffer).getUint32(0);
  const meta = JSON.parse(new TextDecoder().decode(plain.subarray(4, 4 + jsonLen)));
  const base = 4 + jsonLen;
  const blobs = (meta.blobs || []).map((b) => ({ ...b, data: plain.slice(base + b.offset, base + b.offset + b.length) }));
  return { meta, blobs };
}

/** Summary shown before restoring. */
export function describeBackup(meta) {
  return {
    createdAt: meta.createdAt,
    company: meta.kv?.company?.name || '',
    jobs: meta.stores?.jobs?.length || 0,
    signedJobs: (meta.stores?.jobs || []).filter((j) => j.status === 'signed').length,
    photos: (meta.blobs || []).filter((b) => b.kind === 'photo').length,
    materials: meta.stores?.materials?.length || 0,
    expenses: meta.stores?.expenses?.length || 0,
    includesPhotos: meta.includesPhotos !== false,
    appVersion: meta.appVersion,
  };
}

// ---------------------------------------------------------------------------
// Snapshot of / restore into the phone's database (db is injected for tests).
// ---------------------------------------------------------------------------

export async function collectSnapshot(db, { includePhotos = true, appVersion = '' } = {}) {
  const [jobs, materials, movements, expenses, requests, events, kv, blobRecs, tools, customers, contracts, jobsums, reviews] = await Promise.all([
    db.all('jobs'), db.all('materials'), db.all('movements'), db.all('expenses').catch(() => []),
    db.all('requests').catch(() => []), db.all('events').catch(() => []), db.kvAll(), db.all('blobs'),
    db.all('tools').catch(() => []), db.all('customers').catch(() => []), db.all('contracts').catch(() => []), db.all('jobsums').catch(() => []), db.all('reviews').catch(() => []),
  ]);
  const blobs = [];
  for (const rec of blobRecs) {
    if (!includePhotos && rec.kind === 'photo') continue;
    const { blob, ...rest } = rec;
    blobs.push({ ...rest, type: blob.type, data: new Uint8Array(await blob.arrayBuffer()) });
  }
  const kvOut = { ...kv };
  DEVICE_KV.forEach((k) => delete kvOut[k]);
  return {
    meta: {
      app: APP_ID, format: FORMAT_VERSION, appVersion, createdAt: new Date().toISOString(),
      includesPhotos: includePhotos,
      stores: { jobs, materials, movements, expenses, requests, events, tools, customers, contracts, jobsums, reviews },
      kv: kvOut,
    },
    blobs,
  };
}

/**
 * mode 'all':   replace everything on this phone with the backup.
 * mode 'setup': company settings, PIN, terms, email, engineers, materials and the
 *               logo only; this phone's jobs are kept. For setting up another engineer.
 */
export async function applyRestore(db, { meta, blobs }, { mode = 'all' } = {}) {
  if (meta.app !== APP_ID) throw new Error(meta.app === 'grandjob' ? 'This backup is from the general GrandJob app, not GrandJob Sanidrain.' : 'This isn’t a GrandJob Sanidrain backup file.');
  if (meta.demo) throw new Error('This is a demo file. It can’t replace real data.');
  const toBlob = (b) => {
    const { data, offset, length, type, ...rest } = b;
    return { ...rest, blob: new Blob([data], { type: type || 'application/octet-stream' }) };
  };
  const kv = meta.kv || {};
  if (mode === 'all') {
    await db.clear(['jobs', 'blobs', 'materials', 'movements', 'expenses', 'requests', 'events', 'tools', 'customers', 'contracts', 'jobsums', 'reviews']);
    const keepDevice = {};
    for (const k of DEVICE_KV) keepDevice[k] = await db.get(k);
    // The stock history is now the backup's: read every sync file again, or records
    // from files that haven't changed since would be missed.
    delete keepDevice.syncSeen;
    delete keepDevice.reviewSeen; // same for reports waiting for review
    await db.clear(['kv']);
    await db.bulkPut('jobs', meta.stores?.jobs || []);
    await db.bulkPut('materials', meta.stores?.materials || []);
    await db.bulkPut('movements', meta.stores?.movements || []);
    await db.bulkPut('expenses', meta.stores?.expenses || []);
    await db.bulkPut('requests', meta.stores?.requests || []);
    await db.bulkPut('events', meta.stores?.events || []);
    for (const st of ['tools', 'customers', 'contracts', 'jobsums', 'reviews']) await db.bulkPut(st, meta.stores?.[st] || []);
    await db.bulkPut('blobs', blobs.map(toBlob));
    await db.bulkKv({ ...kv, ...Object.fromEntries(Object.entries(keepDevice).filter(([, v]) => v !== undefined)) });
  } else {
    const setup = Object.fromEntries(Object.entries(kv).filter(([k]) => SETUP_KV.includes(k)));
    if (setup.backup) setup.backup = { ...setup.backup, driveUri: '', driveName: '', places: [], lastBackupAt: null, lastDriveAt: null, lastError: null };
    if (setup.syncSettings) setup.syncSettings = { ...setup.syncSettings, lastSyncAt: null, lastError: null, lastResult: null, localFolder: '', folderName: '', pathRoot: '' };
    await db.bulkKv(setup);
    await db.clear(['materials', 'movements']);
    await db.bulkPut('materials', meta.stores?.materials || []);
    // Shared lists the new device needs straight away (stock sync keeps them up to date).
    for (const st of ['tools', 'customers', 'contracts']) await db.bulkPut(st, meta.stores?.[st] || []);
    // The company logo and every client company's logo.
    const logos = blobs.filter((b) => b.kind === 'logo' || b.id === kv.company?.logoId);
    if (logos.length) await db.bulkPut('blobs', logos.map(toBlob));
  }
  return describeBackup(meta);
}

export function backupFileName(companyName, date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  const slug = String(companyName || 'GrandJob').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 30) || 'GrandJob';
  return `${slug}-backup-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}.gjbackup`;
}

/** Is an automatic backup due? */
export function backupDue(settings, nowMs = Date.now()) {
  if (!settings.password || settings.frequency === 'off') return false;
  if (!settings.lastBackupAt) return true;
  const gap = settings.frequency === 'weekly' ? 7 * 864e5 : 864e5;
  return nowMs - new Date(settings.lastBackupAt).getTime() >= gap - 5 * 60e3;
}
