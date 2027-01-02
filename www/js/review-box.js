// Sending reports to HQ through the shared folder, encrypted (see review-crypto.js).
//
//   review-<jobId>-<kind>.gjsealed.json   the encrypted report (then a small "done" marker)
//   <deviceId>.gjreviewkeys.json          keys passed on to HQ devices that were added or
//                                         updated after a report was sent. Each device writes
//                                         only its own, so nothing can be overwritten.
//   review-<jobId>-<kind>.gjreview.json   the old, unencrypted kind. Never written any more:
//                                         HQ encrypts any it finds and blanks the old file.
//
// The sealed files have a new name on purpose. Versions from before encryption don't look
// at them, so they can't mark one as read without having understood it.
//
// Whoever can open a waiting report (the engineer's device that sent it, and each HQ
// device that has it) keeps its key and passes it on. So a report stays readable when
// an HQ device is added, lost or replaced.
//
// ctx: { adapter, db, me: {id, name}, signingKey, trust, hqName ('' if not HQ), reviewKey (HQ only), readers: [{id, jwk}] }
import {
  REVIEW_SUFFIX, reviewId, reviewFileName, buildPackage, readPackage, doneMarker, mergeIncoming, blobToB64, b64ToBlob,
} from './review.js';
import { sealPackage, readSealed, openSealed, wrapKey, unwrapKey, readerTag } from './review-crypto.js';
import { signEvent, verifyEvent } from './stock-sync.js';

export const SEALED_SUFFIX = '.gjsealed.json';
export const KEYS_SUFFIX = '.gjreviewkeys.json';
export const sealedFileName = (jobId, kind) => reviewFileName(jobId, kind).replace(REVIEW_SUFFIX, SEALED_SUFFIX);

const getKeys = async (db) => (await db.get('reviewKeys')) || {};
const stamp = (f) => String(f.modified || '');

/** Add a report to the list of those to send. */
export async function addToOutbox(db, jobId, kind) {
  const out = ((await db.get('reviewOutbox')) || []).filter((o) => !(o.jobId === jobId && o.kind === kind));
  out.push({ jobId, kind, n: crypto.getRandomValues(new Uint32Array(1))[0] });
  await db.set('reviewOutbox', out);
}
/** Take one off, unless it was added again while it was being sent. */
async function removeFromOutbox(db, o) {
  await db.set('reviewOutbox', ((await db.get('reviewOutbox')) || []).filter((x) => !(x.jobId === o.jobId && x.kind === o.kind && x.n === o.n)));
}

/** Send finished reports. They wait on this device (`held`) until an HQ device can read them. */
export async function pushReports({ adapter, db, me, signingKey, readers }) {
  const out = (await db.get('reviewOutbox')) || [];
  if (out.length && !readers.length) return { sent: 0, held: out.length };
  let sent = 0;
  let problem = null;
  for (const o of out) {
    try {
      const job = await db.getJob(o.jobId);
      if (job) {
        const blobs = await Promise.all((await db.blobsForJob(job.id)).filter((b) => b.blob).map(async (b) => ({
          id: b.id, jobId: b.jobId, kind: b.kind, type: b.blob.type || 'image/jpeg', data: await blobToB64(b.blob),
        })));
        const pkg = await signEvent(buildPackage({ job, kind: o.kind, blobs, deviceId: me.id, deviceName: me.name || '' }), signingKey);
        const { text, entry } = await sealPackage(pkg, readers);
        const name = sealedFileName(job.id, o.kind);
        await adapter.write(name, text);
        await db.set('reviewKeys', { ...(await getKeys(db)), [name]: entry });
        const now = (await db.getJob(job.id)) || job;
        now.reviewSent = { ...(now.reviewSent || {}), [o.kind]: pkg.sentAt };
        await db.putRec('jobs', now);
        sent++;
      }
      await removeFromOutbox(db, o);
    } catch (e) { problem = e; }
  }
  if (problem) throw problem; // the rest goes at the next sync
  return { sent, held: 0 };
}

/** HQ: replace reviewed reports with a small marker. */
export async function clearReports({ adapter, db, hqName }, files) {
  const clear = (await db.get('reviewClear')) || [];
  const left = [];
  for (const c of clear) {
    for (const name of [sealedFileName(c.jobId, c.kind), reviewFileName(c.jobId, c.kind)]) {
      if (!files.some((x) => x.name === name)) continue;
      try { await adapter.write(name, JSON.stringify(doneMarker({ id: reviewId(c.jobId, c.kind), jobId: c.jobId, kind: c.kind }, hqName))); } catch { if (!left.includes(c)) left.push(c); }
    }
  }
  await db.set('reviewClear', left);
}

/** Save a report on this HQ device. 'in' = new here, 'known' = already had it, 'refused' = not a report we can trust. */
async function takeIn({ db, trust }, pkg, fileName, alerts) {
  const t = trust[pkg.deviceId];
  if (!t?.jwk || t.blocked || !(await verifyEvent(pkg, t.jwk))) {
    alerts.push(`A ${pkg.kind} report for review in ${fileName} isn’t signed by a known device. It was ignored.`);
    return 'refused';
  }
  const local = await db.getJob(pkg.jobId);
  if (local?.reviewIn?.[pkg.kind] === pkg.sentAt) return 'known';
  if (local && !local.reviewIn) { // never let a package replace a job made on this device
    alerts.push(`A report for review from ${t.name || 'a device'} has the same id as a job made on this device. It was ignored.`);
    return 'refused';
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
  return 'in';
}

const surveysFirst = (a, b) => Number(b.name.includes('-survey.')) - Number(a.name.includes('-survey.'));

/** HQ: bring in reports from engineers' devices. */
export async function pullReports(ctx, files) {
  const { adapter, db, me, reviewKey, readers } = ctx;
  const seen = (await db.get('reviewSeen')) || {};
  const keys = await getKeys(db);
  const alerts = [];
  let got = 0;

  // Keys other devices passed on to this one: keyId → [locked key]. Only looked at when one is missing.
  let passedOn = null;
  const open = async (wraps, keyId) => (await Promise.all(wraps.map((w) => unwrapKey(w, keyId, reviewKey, me.id)))).filter(Boolean);
  const passed = async (keyId) => {
    if (!passedOn) {
      passedOn = new Map();
      for (const f of files.filter((x) => x.name.endsWith(KEYS_SUFFIX) && x.name !== `${me.id}${KEYS_SUFFIX}`)) {
        try {
          const doc = JSON.parse(await adapter.read(f));
          for (const g of Object.values(doc.keys || {})) {
            const wrap = Object.hasOwn(g.to || {}, me.id) && g.to[me.id];
            if (wrap) passedOn.set(g.keyId, [...(passedOn.get(g.keyId) || []), wrap]);
          }
        } catch { /* looked at again next round */ }
      }
    }
    return open(passedOn.get(keyId) || [], keyId);
  };

  // 1. Encrypted reports.
  const sealed = files.filter((f) => f.name.endsWith(SEALED_SUFFIX));
  for (const f of sealed.sort(surveysFirst)) {
    const waiting = keys[f.name] && !keys[f.name].key ? keys[f.name] : null;
    if (seen[f.name] === stamp(f) && !(waiting && (await passed(waiting.keyId)).length)) continue;
    let text;
    try { text = await adapter.read(f); } catch { continue; } // try again next round
    const e = readSealed(text);
    if (e && f.name !== sealedFileName(e.jobId, e.kind)) { seen[f.name] = stamp(f); continue; }
    if (e?.done) { seen[f.name] = stamp(f); delete keys[f.name]; continue; }
    let pkg = null;
    let key = null;
    if (e) {
      let opened = await open(e.to, e.keyId);
      if (!opened.length) opened = await passed(e.keyId);
      for (const k of opened) { pkg = await openSealed(e, k); if (pkg) { key = k; break; } }
      if (!opened.length) { // not locked for this device (yet): another device passes the key on
        keys[f.name] = { id: e.id, keyId: e.keyId, sentAt: e.sentAt };
        seen[f.name] = stamp(f);
        continue;
      }
      pkg = pkg && readPackage(JSON.stringify(pkg));
    }
    seen[f.name] = stamp(f);
    if (!pkg || pkg.done) {
      alerts.push(`A report for review (${f.name}) is damaged or incomplete. If it doesn’t arrive soon, ask the engineer to open it and tap “Send it again”.`);
      continue;
    }
    const r = await takeIn(ctx, pkg, f.name, alerts);
    if (r === 'refused') continue;
    keys[f.name] = { id: e.id, keyId: e.keyId, sentAt: e.sentAt, key, to: e.to.map((w) => w?.tag).filter((t) => typeof t === 'string') };
    if (r === 'in') got++;
  }

  // 2. Unencrypted ones, from before encryption or from a device that isn't updated yet.
  for (const f of files.filter((x) => x.name.endsWith(REVIEW_SUFFIX)).sort(surveysFirst)) {
    const mark = `#${f.name}`; // "dealt with by a version that encrypts"
    if (seen[mark] === stamp(f)) continue;
    const had = seen[f.name] === stamp(f); // read before the update: don't bring it in twice
    const sealedName = f.name.replace(REVIEW_SUFFIX, SEALED_SUFFIX);
    const twin = sealed.find((x) => x.name === sealedName);
    if (twin && seen[sealedName] !== stamp(twin)) continue; // the encrypted copy couldn't be read just now: wait for it
    let text;
    try { text = await adapter.read(f); } catch { continue; }
    const pkg = readPackage(text);
    const ours = pkg && !pkg.done && f.name === reviewFileName(pkg.jobId, pkg.kind);
    const newer = ours && keys[sealedName]?.sentAt > pkg.sentAt;
    let trusted = false;
    if (ours && (newer || had)) trusted = await signedByKnown(ctx, pkg);
    else if (ours) {
      const r = await takeIn(ctx, pkg, f.name, alerts);
      if (r === 'in') got++;
      trusted = r !== 'refused';
    }
    seen[f.name] = stamp(f);
    if (!trusted) { seen[mark] = stamp(f); continue; }
    try {
      const rec = await db.getRec('reviews', pkg.id);
      const finished = rec && rec.status !== 'waiting' && rec.reviewedAt > pkg.sentAt;
      if (!newer && !finished && keys[sealedName]?.sentAt !== pkg.sentAt) {
        const s = await sealPackage(pkg, readers);
        await adapter.write(sealedName, s.text);
        keys[sealedName] = s.entry;
      }
      // Blank the old file, unless the engineer's device has just sent a newer one.
      if ((await adapter.read({ ...f })) === text) await adapter.write(f.name, JSON.stringify(doneMarker(pkg)));
    } catch { /* not marked as dealt with: tried again next round */ }
  }

  await db.set('reviewSeen', seen);
  await db.set('reviewKeys', keys);
  return { got, alerts };
}

async function signedByKnown({ trust }, pkg) {
  const t = trust[pkg.deviceId];
  return !!t?.jwk && !t.blocked && verifyEvent(pkg, t.jwk);
}

/** Pass the keys of waiting reports on to HQ devices that couldn't open them when they were sent. */
export async function passOnKeys({ adapter, db, me, readers }) {
  const keys = await getKeys(db);
  const had = (await db.get('reviewGrants')) || {};
  const next = {};
  let changed = false;
  for (const [name, k] of Object.entries(keys)) {
    const rec = await db.getRec('reviews', k.id);
    if (rec && rec.status !== 'waiting') { delete keys[name]; continue; } // reviewed: no longer needed
    if (!k.key) continue;
    const old = had[name]?.keyId === k.keyId ? had[name].to : {};
    const to = {};
    for (const r of readers) {
      if (r.id === me.id || k.to.includes(readerTag(r))) continue;
      if (old[r.id]?.tag === readerTag(r)) to[r.id] = old[r.id];
      else { to[r.id] = await wrapKey(k.key, k.keyId, r); changed = true; }
    }
    if (Object.keys(to).length) next[name] = { keyId: k.keyId, to };
  }
  changed ||= Object.keys(had).length !== Object.keys(next).length;
  if (changed) {
    await adapter.write(`${me.id}${KEYS_SUFFIX}`, JSON.stringify({ app: 'grandjob-sanidrain', type: 'review-keys', deviceId: me.id, keys: next }));
    await db.set('reviewGrants', next);
  }
  await db.set('reviewKeys', keys);
}

