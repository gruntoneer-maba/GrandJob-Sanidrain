// Stock sync through a shared folder (OneDrive/SharePoint, Google Drive,
// Dropbox, or a synced folder on a Windows PC).
//
// Each device writes ONE file of its own: <deviceId>.gjsync.json, holding
// every change it has made (stock moves, catalogue edits, van requests).
// It never edits anyone else's file, so nothing can clash. Syncing = write
// my file, read everybody else's, add in any changes not seen before.
// Once that file gets big, its oldest changes move to history files (sync-parts.js).
import { cleanLocks, lockedDevices } from './device-lock.js';
import { checkReviewKey } from './review-crypto.js';
import { partOf, keepParts, notReady } from './sync-parts.js';

export const FILE_SUFFIX = '.gjsync.json';
export const FORMAT = 1;
export const APP = 'grandjob-sanidrain';

/**
 * One sync round.
 * @param adapter  {list(): [{name, modified}], read(name): string, write(name, text)}
 * @param store    {deviceId, deviceName, eventsToPublish(devicesInFolder: Set), importEvents(events) → count,
 *                  seen: {get(): Object, set(Object)}, after?(): void}
 */
const MAX_FILE = 25 * 1024 * 1024;
const MAX_EVENTS = 250000;
const str = (v, max = 300) => typeof v === 'string' && v.length > 0 && v.length <= max;
const obj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Keep only well-formed events from another device's file. The shared folder
 *  is written by other people's devices, so nothing in it is trusted blindly. */
export function cleanEvents(events) {
  const good = [];
  let dropped = 0;
  for (const e of Array.isArray(events) ? events.slice(0, MAX_EVENTS) : []) {
    const d = obj(e) && obj(e.data) ? e.data : null;
    let ok = d && str(e.id) && str(e.deviceId || 'x') && (e.at === undefined || str(e.at, 40));
    if (ok && e.type === 'move') {
      ok = str(d.id) && str(d.materialId) && str(d.location || 'warehouse', 120)
        && typeof d.delta === 'number' && Number.isFinite(d.delta) && Math.abs(d.delta) < 1e7;
    } else if (ok && e.type === 'material') {
      ok = str(d.id) && (d.name === undefined || str(d.name, 500));
    } else if (ok && e.type === 'request') {
      ok = str(d.id) && (d.items === undefined || Array.isArray(d.items));
    } else if (ok && e.type === 'endorse') {
      ok = Array.isArray(d.ids) && d.ids.length <= 100000 && d.ids.every((x) => str(x, 300));
    } else if (ok && (e.type === 'tool' || e.type === 'customer' || e.type === 'contract' || e.type === 'jobsum' || e.type === 'review')) {
      ok = str(d.id) && (d.name === undefined || d.name === '' || str(d.name, 500)) && JSON.stringify(d).length < 100000;
    } else ok = false;
    if (ok) good.push(e); else dropped++;
  }
  return { events: good, dropped };
}

// ---------------------------------------------------------------------------
// Signed records. Each device has its own signing key (made on the device; the
// private half never leaves it). Every stock record it makes is signed, and its
// public key is in its sync file. Other devices remember the first key they see
// for each device and check every record against it, so a record that was
// edited by hand, made up, or put in someone else's name is spotted and ignored.
// ---------------------------------------------------------------------------

const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGN = { name: 'ECDSA', hash: 'SHA-256' };

/** The same JSON for the same record, whatever order its keys are in. */
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).filter((k) => k !== 'sig' && v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const enc = (s) => new TextEncoder().encode(s);

export async function makeDeviceKey() {
  const k = await crypto.subtle.generateKey(ECDSA, false, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', k.publicKey);
  return { privateKey: k.privateKey, publicJwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y } };
}

export async function signEvent(e, privateKey) {
  return { ...e, sig: b64(await crypto.subtle.sign(SIGN, privateKey, enc(canonical(e)))) };
}

const keyCache = new Map();
async function importPublic(jwk) {
  const id = `${jwk.x}.${jwk.y}`;
  if (!keyCache.has(id)) keyCache.set(id, crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }, ECDSA, false, ['verify']));
  return keyCache.get(id);
}

export async function verifyEvent(e, jwk) {
  if (typeof e.sig !== 'string' || e.sig.length > 200) return false;
  try { return await crypto.subtle.verify(SIGN, await importPublic(jwk), unb64(e.sig), enc(canonical(e))); } catch { return false; }
}

const goodJwk = (k) => obj(k) && k.kty === 'EC' && k.crv === 'P-256' && str(k.x, 100) && str(k.y, 100);
export const sameKey = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y;
/** Short code people can compare on two screens, e.g. "4F2A-91C0". */
export async function keyFingerprint(jwk) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc(`${jwk.x}.${jwk.y}`)));
  const hex = [...h.slice(0, 4)].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4)}`;
}

/**
 * Sort another device's records into trusted / refused, against the keys this
 * device has pinned. Records from a device whose key we don't know yet (made by
 * an older version, before signing) are accepted as "unsigned".
 */
export async function checkRecords(events, trust, known = new Map()) {
  const good = [];
  let refused = 0;
  let changed = 0;
  let unsigned = 0;
  for (const e of events) {
    const t = trust[e.deviceId];
    if (t?.blocked) { refused++; continue; }
    if (known.has(e.id)) {
      // Already have it: just check it wasn't rewritten since.
      const had = known.get(e.id);
      if (had && (e.sig !== had || (t?.jwk && !(await verifyEvent(e, t.jwk))))) changed++;
      continue;
    }
    if (t?.jwk) {
      if (e.sig && (await verifyEvent(e, t.jwk))) good.push(e); else refused++;
    } else if (!e.sig) { good.push(e); unsigned++; } else refused++;
  }
  return { good, refused, changed, unsigned };
}

// ---------------------------------------------------------------------------
// HQ-only records. Once any HQ device is known, these are accepted only when
// signed by an HQ device (one activated with an HQ code):
//   materials list edits; stock moves other than "used on a job";
//   decisions on van requests; new tools, tool bookings and tool details;
//   one-off jobs assigned to an engineer (assign.js).
// Engineers can still: use stock on jobs, ask for and cancel van requests,
// report tool faults, check tools, hand tools back, and anything to do with
// customers, repeat visits and their own jobs.
// ---------------------------------------------------------------------------

const TOOL_FIELDS_ANYONE = new Set(['status', 'notes', 'checkedAt', 'checkedBy', 'lastUsedAt', 'lastJobRef', 'updatedAt', 'updatedBy', 'holder']);

export function needsHq(e, prev = null) {
  const d = e.data || {};
  switch (e.type) {
    case 'material':
    case 'endorse':
      return true;
    case 'move':
      return !(d.reason === 'job' && Number(d.delta) < 0 && d.jobId);
    case 'request':
      return !['requested', 'cancelled'].includes(d.status);
    case 'review': // anyone can hand a report to HQ; only HQ can say it was reviewed
      return d.status !== 'waiting';
    case 'contract': // repeat visits: anyone. Jobs HQ assigns: HQ only.
      return !!(d.oneOff || prev?.oneOff);
    case 'tool': {
      if (d.deleted || !prev) return true;
      if (d.holder !== prev.holder && d.holder !== 'warehouse') return true;
      if (d.status === 'retired' && prev.status !== 'retired') return true;
      for (const k of new Set([...Object.keys(d), ...Object.keys(prev)])) {
        if (!TOOL_FIELDS_ANYONE.has(k) && JSON.stringify(d[k] ?? null) !== JSON.stringify(prev[k] ?? null)) return true;
      }
      return false;
    }
    default:
      return false;
  }
}

/** An older version signed off an assigned job and moved its date on, as for a repeat visit. Not taken in, but no cause for alarm. */
const oldVersionVisit = (e) => e.type === 'contract' && !!e.data.oneOff && e.data.status === 'active' && Number(e.data.visits) > 0 && !!e.data.lastJobId;

/**
 * One sync round.
 * store: {deviceId, deviceName, eventsToPublish(present), importEvents(events) → count,
 *         seen: {get, set}, after?(),
 *         key?: {privateKey, publicJwk}        this device's signing key
 *         trust?: {get(), set()}               pinned keys: deviceId → {jwk, name, firstSeen, blocked}
 *         knownSigs?(): Map id → sig           records this device already has
 *         idsFrom?(deviceId): [id]              that device's records this device has
 *         saveSigs?(events)                    remember signatures added to own records
 *         licenceCode?                         this device's activation code (shared, so others can see if it's HQ)
 *         myHq?: {name}                        set when this device is an HQ device
 *         checkLicence?(code, jwk) → {name}|null  is that an HQ code for that key?
 *         current?(type, id)                   the saved version of a tool or contract (to see what an edit changed)
 *         endorsed?() → Set                    older records HQ has vouched for
 *         locks?: {merge(records) → all}       devices HQ has switched off (see device-lock.js)
 *         reviewKey?: record | null            HQ devices: the public key for encrypting reports to them (see review-crypto.js)
 *         parts?: {get(), set()}                this device's history files (see sync-parts.js); needs eventIds and getEvents
 *         partIds?: {get(), set()}              ids in other devices' history files: name → [id]
 *         eventIds?() → Set, getEvents?(ids), limits?}
 *
 * A device that HQ has switched off still sends its own last work, but takes
 * nothing in until HQ switches it on again.
 */
export async function syncOnce(adapter, store) {
  const own = `${store.deviceId}${FILE_SUFFIX}`;
  const files = (await adapter.list()).filter((f) => f.name.endsWith(FILE_SUFFIX));
  const ownParts = files.filter((f) => partOf(f.name)?.device === store.deviceId);
  const others = files.filter((f) => f.name !== own && !ownParts.includes(f));
  const mains = others.filter((f) => !partOf(f.name));
  const present = new Set(mains.map((f) => f.name.slice(0, -FILE_SUFFIX.length)));

  // 1. Read every other device's file that changed since last time.
  let seen = { ...(await store.seen.get()) };
  // First round after the update that added deactivation: read every file once more,
  // in case an older version skipped over a deactivation in a file that hasn't changed.
  if (store.locks && !seen['#locks']) seen = { '#locks': '1' };
  // Same after the update that encrypts reports: an older version didn't keep HQ's reading key.
  if (store.reviewKey !== undefined && !seen['#reviewKey']) {
    seen = Object.fromEntries(Object.entries(seen).filter(([n]) => n.startsWith('#') || partOf(n)));
    seen['#reviewKey'] = '1';
  }
  const trust = { ...((await store.trust?.get()) || {}) };
  if (store.key) trust[store.deviceId] = { ...trust[store.deviceId], jwk: store.key.publicJwk, name: store.deviceName || trust[store.deviceId]?.name || '', self: true };
  if (store.key && store.myHq) trust[store.deviceId] = { ...trust[store.deviceId], hq: store.myHq, licence: store.licenceCode };
  else if (store.key && trust[store.deviceId]) delete trust[store.deviceId].hq;
  const endorsed = (await store.endorsed?.()) || new Set();
  const known = (await store.knownSigs?.()) || new Map();
  let imported = 0;
  const problems = [];
  const alerts = [];
  // Pass 1: read the files that changed, and learn their keys and HQ codes.
  const docs = [];
  const failed = new Set(); // devices whose own file couldn't be read this time
  const hadParts = others.length > mains.length;
  const partIds = { ...((hadParts && (await store.partIds?.get())) || {}) };
  const readFile = async (f) => {
    const part = partOf(f.name);
    // A history file leans on the keys and HQ code in the main file: wait until that can be read.
    if (part && failed.has(part.device)) return;
    try {
      const text = await adapter.read(f);
      if (text.length > MAX_FILE) throw new Error('file is too large to be a GrandJob Sanidrain sync file');
      const doc = JSON.parse(text);
      if (!obj(doc) || doc.app !== APP || !Array.isArray(doc.events)) throw new Error('not a GrandJob Sanidrain sync file');
      if (doc.format > FORMAT) throw new Error('made by a newer GrandJob Sanidrain, update this device');
      const fileDevice = part ? part.device : str(doc.deviceId) ? doc.deviceId : f.name.slice(0, -FILE_SUFFIX.length);
      const who = (id) => trust[id]?.name || (id === fileDevice && str(doc.deviceName, 120) ? doc.deviceName : 'a device');
      // Keys offered by this file: its own, and those of devices it passes records on for.
      const offered = { ...(obj(doc.keys) ? doc.keys : {}) };
      if (goodJwk(doc.deviceKey)) offered[fileDevice] = doc.deviceKey;
      for (const [id, jwk] of Object.entries(offered)) {
        if (!str(id) || !goodJwk(jwk)) continue;
        if (!trust[id]?.jwk) {
          trust[id] = { ...trust[id], jwk, name: trust[id]?.name || (id === fileDevice ? String(doc.deviceName || '').slice(0, 120) : ''), firstSeen: new Date().toISOString() };
        } else if (!sameKey(trust[id].jwk, jwk)) {
          alerts.push(`${who(id)}: a different security key appeared in ${f.name}. Records signed with it are ignored. If that device was reset or replaced, an admin can accept the new key.`);
          if (id === fileDevice) trust[id] = { ...trust[id], pendingJwk: jwk };
        }
      }
      trust[fileDevice] ||= { name: '', firstSeen: new Date().toISOString() };
      if (!part) {
        const t = trust[fileDevice];
        if (str(doc.deviceName, 120)) t.name = doc.deviceName;
        t.lastFile = f.modified;
        t.lastSeen = new Date().toISOString();
        t.fileAt = str(doc.updatedAt, 40) ? doc.updatedAt : '';
        t.size = text.length;
        t.canSplit = Array.isArray(doc.parts);
        if (await checkReviewKey(doc.reviewKey, fileDevice, t.jwk)) t.reviewKey = doc.reviewKey; // signed, so it can't be swapped in the folder
        t.parts = (t.canSplit ? doc.parts : []).filter((n) => str(n) && partOf(n)?.device === fileDevice).slice(0, 1000);
      }
      // HQ codes offered by this file (its own, and those of devices it passes on for).
      const lic = { ...(obj(doc.licences) ? doc.licences : {}) };
      if (str(doc.licence, 2000)) lic[fileDevice] = doc.licence;
      if (store.checkLicence) {
        for (const [id, code] of Object.entries(lic)) {
          if (!str(code, 2000) || !trust[id]?.jwk || trust[id].hq || trust[id].self) continue;
          const hq = await store.checkLicence(code, trust[id].jwk);
          if (hq) trust[id] = { ...trust[id], hq, licence: code };
        }
      }
      // Has that device locked itself, as HQ asked? (Signed, so it can't be faked by hand.)
      if (store.locks && !part) {
        const t = trust[fileDevice];
        t.canLock = Array.isArray(doc.deviceLocks);
        const ack = doc.lockAck;
        if (obj(ack) && ack.type === 'lockack' && ack.deviceId === fileDevice && obj(ack.data) && str(ack.data.lock, 40) && t.jwk && (await verifyEvent(ack, t.jwk))) t.lockAck = ack.data.lock;
        else delete t.lockAck;
      }
      const { events, dropped } = cleanEvents(doc.events);
      if (dropped) problems.push(`${f.name}: ${dropped} damaged change${dropped === 1 ? '' : 's'} skipped`);
      docs.push({ f, doc, part, fileDevice, who, events });
      if (part) partIds[f.name] = events.map((e) => e.id);
    } catch (e) {
      if (!part) failed.add(f.name.slice(0, -FILE_SUFFIX.length));
      problems.push(`${f.name}: ${e.message || e}`);
    }
  };
  const isNew = (f) => !(seen[f.name] && seen[f.name] === f.modified) || (store.partIds && partOf(f.name) && !partIds[f.name]);
  const byMainFirst = [...mains, ...others.filter((f) => partOf(f.name))];
  const changed = byMainFirst.filter(isNew);
  for (const f of changed) await readFile(f);

  // Devices HQ has switched off or on. Only records signed by a real HQ device count.
  let locks = [];
  let lock = null;
  if (store.locks) {
    const good = [];
    for (const { doc } of docs) {
      for (const r of cleanLocks(doc.deviceLocks)) {
        const t = trust[r.deviceId];
        if (!t?.jwk || !(await verifyEvent(r, t.jwk))) continue;
        if (t.hq) good.push(r);
        else alerts.push(`${t.name || 'A device'} tried to deactivate or reactivate a device, but it isn’t an HQ device. It was ignored.`);
      }
    }
    locks = await store.locks.merge(good);
    lock = lockedDevices(locks).get(store.deviceId) || null;
  }

  // HQ's endorsements of older records. If new ones arrived, read every file
  // again, so records refused before are looked at once more.
  let newEndorsement = false;
  for (const { events } of docs) {
    for (const e of events) {
      if (e.type !== 'endorse' || !trust[e.deviceId]?.hq || !(await verifyEvent(e, trust[e.deviceId].jwk))) continue;
      for (const id of e.data.ids) if (!endorsed.has(id)) { endorsed.add(id); newEndorsement = true; }
    }
  }
  if (newEndorsement && !lock) for (const f of byMainFirst) if (!changed.includes(f)) await readFile(f);

  // Pass 2: check every record, then take in the good ones.
  const hqMode = Object.values(trust).some((t) => t.hq);
  // HQ's records first (an engineer's tool check needs the tool to exist), and each device's oldest first.
  const rank = (d) => `${trust[d.fileDevice]?.hq ? 0 : 1}|${d.fileDevice}|${d.part ? String(d.part.n).padStart(9, '0') : 'main'}`;
  docs.sort((a, b) => (rank(a) < rank(b) ? -1 : 1));
  for (const { f, fileDevice, who, events } of lock ? [] : docs) { // switched off: take nothing in
    try {
      const check = await checkRecords(events, trust, known);
      if (hqMode) {
        const keep = [];
        let notHq = 0;
        for (const e of check.good) {
          if (!trust[e.deviceId]?.hq && !endorsed.has(e.id)) {
            const prev = (e.type === 'tool' || e.type === 'contract') && store.current ? await store.current(e.type, e.data.id) : null;
            if (needsHq(e, prev)) { if (!oldVersionVisit(e)) notHq++; continue; }
          }
          keep.push(e);
        }
        if (notHq) alerts.push(`${who(fileDevice)}: ${notHq} change${notHq === 1 ? '' : 's'} only HQ can make ${notHq === 1 ? 'was' : 'were'} ignored (approving requests, warehouse stock, the materials list, tool bookings or assigned jobs). That device isn’t an HQ device.`);
        check.good = keep;
      }
      if (check.refused) alerts.push(`${who(fileDevice)}: ${check.refused} stock record${check.refused === 1 ? '' : 's'} failed the security check and ${check.refused === 1 ? 'was' : 'were'} ignored (changed by hand, made up, or from a blocked device).`);
      if (check.changed) alerts.push(`${who(fileDevice)}: ${check.changed} record${check.changed === 1 ? ' was' : 's were'} changed after being made. The original ${check.changed === 1 ? 'record is' : 'records are'} kept.`);
      // Endorsements first, so the records they vouch for go in together.
      check.good.sort((x, y) => (y.type === 'endorse') - (x.type === 'endorse'));
      imported += await store.importEvents(check.good);
      for (const e of check.good) known.set(e.id, e.sig || '');
      seen[f.name] = f.modified;
    } catch (e) {
      problems.push(`${f.name}: ${e.message || e}`);
    }
  }
  if (!lock) {
    const names = new Set(others.map((f) => f.name));
    for (const [id, t] of Object.entries(trust)) {
      if (present.has(id) && !t.blocked && t.parts?.some((n) => !names.has(n))) problems.push(`${t.name || 'A device'}: some of its older stock history hasn’t reached the shared folder yet`);
    }
    // Did any records disappear from a device's files? (Checked last, so deletions are already in.)
    for (const { fileDevice, part, who, events } of docs) {
      const t = trust[fileDevice];
      if (part || !store.idsFrom || !t?.jwk) continue;
      const theirs = others.filter((f) => partOf(f.name)?.device === fileDevice).map((f) => f.name);
      if (t.parts?.some((n) => !names.has(n)) || theirs.some((n) => !partIds[n])) continue; // not all here yet
      const inFiles = new Set(events.map((e) => e.id));
      for (const n of theirs) for (const id of partIds[n]) inFiles.add(id);
      const missing = (await store.idsFrom(fileDevice)).filter((id) => !inFiles.has(id)).length;
      if (missing) alerts.push(`${who(fileDevice)}: ${missing} of its records ${missing === 1 ? 'is' : 'are'} missing from its file (deleted?). This device still has ${missing === 1 ? 'it' : 'them'}.`);
    }
    if (hadParts && store.partIds && docs.some((d) => d.part)) await store.partIds.set(Object.fromEntries(Object.entries(partIds).filter(([n]) => names.has(n))));
  }
  await store.seen.set(seen);
  if (store.trust) await store.trust.set(trust);

  // 2. Publish this device's changes, plus any changes from devices that have
  //    no file in the folder (e.g. history restored from an old phone's backup),
  //    so nothing is ever stranded. Duplicates are harmless: events merge by id.
  //    Own records are signed; others keep the signature they came with.
  let events = (await store.eventsToPublish(present)).sort((a, b) => (a.at || '').localeCompare(b.at || ''));
  if (store.key) {
    const fresh = [];
    events = await Promise.all(events.map(async (e) => {
      if (e.deviceId !== store.deviceId || e.sig) return e;
      const signed = await signEvent(e, store.key.privateKey);
      fresh.push(signed);
      return signed;
    }));
    if (fresh.length && store.saveSigs) await store.saveSigs(fresh);
  }
  /** What every file of this device starts with: who made it, and the keys needed to check what's in it. */
  const header = (list, signers = []) => {
    const keys = {};
    const licences = {};
    for (const { deviceId: id } of [...list, ...signers]) if (store.key && id !== store.deviceId && trust[id]?.jwk) keys[id] = trust[id].jwk;
    for (const id of Object.keys(keys)) if (trust[id].licence) licences[id] = trust[id].licence;
    return {
      format: FORMAT, app: APP, deviceId: store.deviceId, deviceName: store.deviceName || '',
      ...(store.key ? { deviceKey: store.key.publicJwk, keys } : {}),
      ...(store.licenceCode ? { licence: store.licenceCode, licences } : {}),
    };
  };
  let kept = { events, names: [], size: 0, waiting: [] };
  if (store.parts) {
    kept = await keepParts({
      store, adapter, files: ownParts, events, problems, frozen: !!lock, limits: store.limits,
      waitFor: notReady(trust, { inFolder: present, off: lockedDevices(locks) }),
      build: (list, n) => JSON.stringify({ ...header(list), part: n, ...(store.locks ? { deviceLocks: [] } : {}), events: list }),
      parse: async (text) => {
        const doc = JSON.parse(text);
        if (!obj(doc) || doc.app !== APP || !Array.isArray(doc.events)) throw new Error('not a GrandJob Sanidrain sync file');
        return (await checkRecords(cleanEvents(doc.events).events, trust)).good;
      },
    });
  }
  const lockAck = lock && store.key
    ? await signEvent({ type: 'lockack', deviceId: store.deviceId, at: new Date().toISOString(), data: { lock: lock.at } }, store.key.privateKey) : null;
  await adapter.write(own, JSON.stringify({
    ...header(kept.events, locks), // whoever reads a deactivation must be able to check the HQ device that signed it
    ...(store.locks ? { deviceLocks: locks } : {}),
    ...(lockAck ? { lockAck } : {}),
    ...(store.reviewKey ? { reviewKey: store.reviewKey } : {}),
    ...(store.parts ? { parts: kept.names } : {}),
    updatedAt: new Date().toISOString(), events: kept.events,
  }));

  if (store.after) await store.after(imported);
  return { published: events.length, imported, devices: mains.length + 1, problems, alerts, locked: !!lock, size: kept.size, parts: kept.names.length, waiting: kept.waiting };
}

// ---------------------------------------------------------------------------
// Adapters. `http(url, {method, headers, body})` → {status, text()} (fetch-like);
// `token()` → current access token (refreshing if needed).
// ---------------------------------------------------------------------------

async function ok(res, what) {
  if (res.status >= 200 && res.status < 300) return res;
  let detail = '';
  try { detail = (await res.text()).slice(0, 300); } catch { /* ignore */ }
  const err = new Error(`${what} failed (${res.status})${detail ? `: ${detail}` : ''}`);
  err.status = res.status;
  throw err;
}

/** A folder on this device that another app keeps in sync (Windows or Android, see folderBridge in native.js). */
export function folderAdapter(bridge, folder) {
  return {
    list: () => bridge.listFolder({ folder }),
    async read(f) {
      const r = await bridge.readFolderFile({ folder, name: f.name, id: f.id, size: f.size });
      if (typeof r === 'string') return r;
      if (r.stale) f.modified = ''; // perhaps an older copy: use it, but read the file again next round
      return r.text;
    },
    write: (name, text) => bridge.writeToFolder({ folder, fileName: name, bytes: new TextEncoder().encode(text) }),
  };
}

/** Microsoft 365: OneDrive or a SharePoint document library (Graph API). */
export function oneDriveAdapter({ http, token, driveId, itemId }) {
  const G = 'https://graph.microsoft.com/v1.0';
  const auth = async (extra = {}) => ({ Authorization: `Bearer ${await token()}`, ...extra });
  return {
    async list() {
      const out = [];
      let url = `${G}/drives/${driveId}/items/${itemId}/children?$select=id,name,lastModifiedDateTime,size&$top=999`;
      while (url) {
        const res = await ok(await http(url, { headers: await auth() }), 'Listing the shared folder');
        const j = JSON.parse(await res.text());
        for (const it of j.value || []) out.push({ name: it.name, id: it.id, modified: it.lastModifiedDateTime });
        url = j['@odata.nextLink'] || null;
      }
      return out;
    },
    async read(f) {
      const res = await ok(await http(`${G}/drives/${driveId}/items/${f.id}/content`, { headers: await auth() }), `Reading ${f.name}`);
      return res.text();
    },
    async write(name, text) {
      const url = `${G}/drives/${driveId}/items/${itemId}:/${encodeURIComponent(name)}:/content`;
      await ok(await http(url, { method: 'PUT', headers: await auth({ 'Content-Type': 'text/plain' }), body: text }), 'Saving to the shared folder');
    },
  };
}

/** Turn a OneDrive / SharePoint sharing link into Graph's share id. */
export function graphShareId(link) {
  const b64 = btoa(unescape(encodeURIComponent(link.trim()))).replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-');
  return `u!${b64}`;
}

export async function resolveOneDriveFolder({ http, token, link }) {
  const res = await ok(await http(`https://graph.microsoft.com/v1.0/shares/${graphShareId(link)}/driveItem?$select=id,name,folder,parentReference`, {
    headers: { Authorization: `Bearer ${await token()}`, Prefer: 'redeemSharingLink' },
  }), 'Opening the shared folder link');
  const it = JSON.parse(await res.text());
  if (!it.folder) throw new Error('That link is to a file. Share the folder instead.');
  return { driveId: it.parentReference.driveId, itemId: it.id, name: it.name };
}

/** Google Drive (My Drive or a shared drive). */
export function googleDriveAdapter({ http, token, folderId }) {
  const D = 'https://www.googleapis.com/drive/v3';
  const U = 'https://www.googleapis.com/upload/drive/v3';
  const auth = async (extra = {}) => ({ Authorization: `Bearer ${await token()}`, ...extra });
  let ids = {};
  const adapter = {
    async list() {
      const out = [];
      let pageToken = '';
      do {
        const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
        const url = `${D}/files?q=${q}&fields=nextPageToken,files(id,name,modifiedTime)&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${pageToken ? `&pageToken=${pageToken}` : ''}`;
        const res = await ok(await http(url, { headers: await auth() }), 'Listing the shared folder');
        const j = JSON.parse(await res.text());
        for (const f of j.files || []) out.push({ name: f.name, id: f.id, modified: f.modifiedTime });
        pageToken = j.nextPageToken || '';
      } while (pageToken);
      ids = Object.fromEntries(out.map((f) => [f.name, f.id]));
      return out;
    },
    async read(f) {
      const res = await ok(await http(`${D}/files/${f.id}?alt=media&supportsAllDrives=true`, { headers: await auth() }), `Reading ${f.name}`);
      return res.text();
    },
    async write(name, text) {
      if (!ids[name]) await adapter.list();
      if (ids[name]) {
        await ok(await http(`${U}/files/${ids[name]}?uploadType=media&supportsAllDrives=true`, {
          method: 'PATCH', headers: await auth({ 'Content-Type': 'application/json' }), body: text,
        }), 'Saving to the shared folder');
        return;
      }
      const boundary = `gj${Date.now()}`;
      const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folderId], mimeType: 'application/json' })}\r\n`
        + `--${boundary}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${boundary}--`;
      const res = await ok(await http(`${U}/files?uploadType=multipart&supportsAllDrives=true&fields=id`, {
        method: 'POST', headers: await auth({ 'Content-Type': `multipart/related; boundary=${boundary}` }), body,
      }), 'Saving to the shared folder');
      ids[name] = JSON.parse(await res.text()).id;
    },
  };
  return adapter;
}

export function googleFolderId(linkOrId) {
  const s = String(linkOrId || '').trim();
  const m = s.match(/folders\/([\w-]{10,})/) || s.match(/[?&]id=([\w-]{10,})/);
  if (m) return m[1];
  if (/^[\w-]{10,}$/.test(s)) return s;
  throw new Error('Paste the Google Drive folder link (it contains /folders/…).');
}

/** Dropbox (personal or team folder). Paths must be sent ASCII-safe in the API header. */
export const dropboxArg = (obj) => JSON.stringify(obj).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** Dropbox teams with a team space: paths start at the team root, not the member's own folder. */
export const dropboxPathRoot = (rootInfo) => (rootInfo && rootInfo.root_namespace_id && rootInfo.root_namespace_id !== rootInfo.home_namespace_id
  ? JSON.stringify({ '.tag': 'root', root: String(rootInfo.root_namespace_id) }) : '');

export function dropboxAdapter({ http, token, path, pathRoot = '' }) {
  const folder = `/${String(path || '').replace(/^\/+|\/+$/g, '')}`;
  const auth = async (extra = {}) => ({ Authorization: `Bearer ${await token()}`, ...(pathRoot ? { 'Dropbox-API-Path-Root': pathRoot } : {}), ...extra });
  return {
    async list() {
      const out = [];
      const first = await http('https://api.dropboxapi.com/2/files/list_folder', {
        method: 'POST', headers: await auth({ 'Content-Type': 'application/json' }), body: JSON.stringify({ path: folder, limit: 2000 }),
      });
      if (first.status === 409) throw new Error(`There’s no folder “${folder}” in this Dropbox. Check the spelling, and that the shared folder was accepted (Add to my Dropbox).`);
      let res = await ok(first, 'Listing the shared folder');
      let j = JSON.parse(await res.text());
      for (;;) {
        for (const e of j.entries || []) if (e['.tag'] === 'file') out.push({ name: e.name, id: e.id, modified: e.rev || e.server_modified, path: e.path_lower });
        if (!j.has_more) break;
        res = await ok(await http('https://api.dropboxapi.com/2/files/list_folder/continue', {
          method: 'POST', headers: await auth({ 'Content-Type': 'application/json' }), body: JSON.stringify({ cursor: j.cursor }),
        }), 'Listing the shared folder');
        j = JSON.parse(await res.text());
      }
      return out;
    },
    async read(f) {
      const res = await ok(await http('https://content.dropboxapi.com/2/files/download', {
        method: 'POST', headers: await auth({ 'Dropbox-API-Arg': dropboxArg({ path: f.path || `${folder}/${f.name}` }) }),
      }), `Reading ${f.name}`);
      return res.text();
    },
    async write(name, text) {
      await ok(await http('https://content.dropboxapi.com/2/files/upload', {
        method: 'POST',
        headers: await auth({ 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': dropboxArg({ path: `${folder}/${name}`, mode: 'overwrite', mute: true }) }),
        body: new TextEncoder().encode(text),
      }), 'Saving to the shared folder');
    },
  };
}
