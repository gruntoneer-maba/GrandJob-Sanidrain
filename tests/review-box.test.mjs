// Encrypted reports for review: several devices sharing one pretend folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDeviceKey, signEvent, syncOnce } from '../www/js/stock-sync.js';
import { makeReviewKey, reviewKeyRecord, checkReviewKey, sealPackage, readSealed, openSealed, unwrapKey, wrapKey } from '../www/js/review-crypto.js';
import { addToOutbox, pushReports, pullReports, clearReports, passOnKeys, sealedFileName } from '../www/js/review-box.js';
import { buildPackage, readPackage, reviewFileName, reviewRecord, blobToB64 } from '../www/js/review.js';

const PHOTO = new Uint8Array(3000).map((_, i) => (i * 7) % 256);
const makeJob = (id = 'j1', extra = {}) => ({ id, ref: 'SD-1', stage: 'survey', customerName: 'Mary Kelly', siteAddress: '12 Oak Rd', survey: { status: 'done', findings: ['Collapsed pipe'] }, ...extra });

function makeFolder() {
  const files = new Map();
  let n = 0;
  const reads = [];
  return {
    files, reads,
    json: (name) => JSON.parse(files.get(name).text),
    all: () => [...files.values()].map((f) => f.text).join('\n'),
    async list() { return [...files].map(([name, f]) => ({ name, modified: f.modified })); },
    async read(f) { reads.push(f.name); return files.get(f.name).text; },
    async write(name, text) { files.set(name, { text, modified: `m${++n}` }); },
  };
}
function makeDb() {
  const s = { kv: new Map(), jobs: new Map(), blobs: new Map(), reviews: new Map() };
  const copy = (v) => (v === undefined ? v : structuredClone(v));
  return {
    s,
    async get(k) { return copy(s.kv.get(k)); }, async set(k, v) { s.kv.set(k, copy(v)); },
    async getRec(st, id) { return copy(s[st].get(id)); }, async putRec(st, r) { s[st].set(r.id, copy(r)); },
    async getJob(id) { return copy(s.jobs.get(id)); }, async getBlob(id) { return s.blobs.get(id); },
    async putBlob(b) { s.blobs.set(b.id, b); }, async blobsForJob(id) { return [...s.blobs.values()].filter((b) => b.jobId === id); },
  };
}
async function device(id, hq = false) {
  const sign = await makeDeviceKey();
  return { id, hq, sign, db: makeDb(), reviewKey: hq ? await makeReviewKey() : null };
}
// What each device knows of the others, as stock sync would have told it.
const ctx = (folder, d, all, { canRead = all.filter((x) => x.hq) } = {}) => ({
  adapter: folder, db: d.db, me: { id: d.id, name: d.id }, signingKey: d.sign.privateKey, hqName: d.hq ? d.id : '', reviewKey: d.reviewKey,
  trust: Object.fromEntries(all.map((x) => [x.id, { jwk: x.sign.publicJwk, name: x.id }])),
  readers: canRead.map((x) => ({ id: x.id, jwk: x.reviewKey.publicJwk })),
});
async function round(c) {
  const p = await pushReports(c);
  let r = { got: 0, alerts: [] };
  if (c.reviewKey) { const files = await c.adapter.list(); await clearReports(c, files); r = await pullReports(c, files); }
  await passOnKeys(c);
  return { ...p, ...r };
}
async function finished(d, all, job = makeJob()) {
  d.db.s.jobs.set(job.id, job);
  d.db.s.blobs.set(`${job.id}-p`, { id: `${job.id}-p`, jobId: job.id, kind: 'photo', blob: new Blob([PHOTO], { type: 'image/jpeg' }) });
  const rec = reviewRecord(job, 'survey', { deviceId: d.id });
  for (const x of all) x.db.s.reviews.set(rec.id, rec); // travels through stock sync
  await addToOutbox(d.db, job.id, 'survey');
}
const reviewed = (all, id) => all.forEach((x) => x.db.s.reviews.set(id, { ...x.db.s.reviews.get(id), status: 'sent', reviewedAt: new Date(Date.now() + 1000).toISOString() }));
const photoOf = async (d, id = 'j1') => new Uint8Array(await d.db.s.blobs.get(`${id}-p`).blob.arrayBuffer());
/** A report as versions before encryption write it. */
async function oldPackage(d, job = makeJob(), sentAt = new Date().toISOString()) {
  const blobs = [{ id: `${job.id}-p`, jobId: job.id, kind: 'photo', type: 'image/jpeg', data: await blobToB64(new Blob([PHOTO])) }];
  return JSON.stringify(await signEvent(buildPackage({ job, kind: 'survey', blobs, deviceId: d.id, deviceName: d.id, sentAt }), d.sign.privateKey));
}
const S = sealedFileName('j1', 'survey');
const P = reviewFileName('j1', 'survey');

test('a report crosses encrypted, whole, and is cleared after review', async () => {
  const [eng, hq] = [await device('eng'), await device('hq', true)];
  const all = [eng, hq];
  const folder = makeFolder();
  await finished(eng, all);
  assert.equal((await round(ctx(folder, eng, all))).sent, 1);
  assert.deepEqual([...folder.files.keys()], [S]);
  assert.ok(!/Mary|Oak|Collapsed|SD-1/.test(folder.all()));
  assert.ok(!folder.all().includes(Buffer.from(PHOTO.slice(0, 30)).toString('base64')));
  const r = await round(ctx(folder, hq, all));
  assert.deepEqual([r.got, r.alerts], [1, []]);
  assert.equal(hq.db.s.jobs.get('j1').customerName, 'Mary Kelly');
  assert.deepEqual(await photoOf(hq), PHOTO);
  // nothing more to do: nothing is read or written again
  const before = folder.reads.length;
  assert.equal((await round(ctx(folder, hq, all))).got, 0);
  assert.equal(folder.reads.length, before);
  reviewed(all, 'j1:survey');
  await hq.db.set('reviewClear', [{ jobId: 'j1', kind: 'survey' }]);
  await round(ctx(folder, hq, all));
  assert.ok(folder.json(S).done);
  await round(ctx(folder, hq, all));
  await round(ctx(folder, eng, all));
  assert.deepEqual([await hq.db.get('reviewKeys'), await eng.db.get('reviewKeys')], [{}, {}], 'keys are dropped once reviewed');
});

test('other engineers, and anyone with the folder, can’t open it', async () => {
  const [eng, hq, other] = [await device('eng'), await device('hq', true), await device('other', true)];
  const folder = makeFolder();
  await finished(eng, [eng, hq]);
  await round(ctx(folder, eng, [eng, hq]));
  const e = readSealed(folder.files.get(S).text);
  assert.equal(await unwrapKey(e.to[0], e.keyId, other.reviewKey, 'other'), null);
  assert.equal(await unwrapKey({ ...e.to[0], tag: `other:${other.reviewKey.publicJwk.x}` }, e.keyId, other.reviewKey, 'other'), null);
});

test('a report waits on the phone until an HQ device can read it', async () => {
  const [eng, hq] = [await device('eng'), await device('hq', true)];
  const all = [eng, hq];
  const folder = makeFolder();
  await finished(eng, all);
  const r = await round(ctx(folder, eng, all, { canRead: [] }));
  assert.deepEqual([r.sent, r.held, folder.files.size], [0, 1, 0]);
  await round(ctx(folder, eng, all));
  assert.equal((await round(ctx(folder, hq, all))).got, 1);
});

test('an HQ device added later can read it: the engineer’s phone passes the key on', async () => {
  const [eng, hq, hq2] = [await device('eng'), await device('hq', true), await device('hq2', true)];
  const all = [eng, hq, hq2];
  const folder = makeFolder();
  await finished(eng, all);
  await round(ctx(folder, eng, [eng, hq]));
  // the first HQ device is lost before it ever synced
  assert.equal((await round(ctx(folder, hq2, all))).got, 0);
  assert.equal((await hq2.db.get('reviewKeys'))[S].key, undefined);
  const before = folder.reads.filter((n) => n === S).length;
  await round(ctx(folder, hq2, all));
  assert.equal(folder.reads.filter((n) => n === S).length, before, 'the big file isn’t downloaded again while waiting');
  await round(ctx(folder, eng, [eng, hq2]));
  assert.ok(!folder.json('eng.gjreviewkeys.json').keys[S].to.hq);
  const r = await round(ctx(folder, hq2, all));
  assert.deepEqual([r.got, r.alerts], [1, []]);
  assert.deepEqual(await photoOf(hq2), PHOTO);
  // and the passed-on keys go once it's reviewed
  reviewed(all, 'j1:survey');
  await round(ctx(folder, eng, [eng, hq2]));
  assert.deepEqual(folder.json('eng.gjreviewkeys.json').keys, {});
});

test('if the phone is lost instead, the other HQ device passes the key on', async () => {
  const [eng, hq, hq2] = [await device('eng'), await device('hq', true), await device('hq2', true)];
  const all = [eng, hq, hq2];
  const folder = makeFolder();
  await finished(eng, all);
  await round(ctx(folder, eng, [eng, hq]));
  await round(ctx(folder, hq, all));
  assert.equal((await round(ctx(folder, hq2, all))).got, 1);
});

test('unencrypted reports already in the folder are encrypted and blanked, and none is lost', async () => {
  const [eng, hq, hq2] = [await device('eng'), await device('hq', true), await device('hq2', true)];
  const all = [eng, hq, hq2];
  const folder = makeFolder();
  const old = await oldPackage(eng);
  await folder.write(P, old);
  hq.db.s.reviews.set('j1:survey', { id: 'j1:survey', status: 'waiting' });
  // hq2 isn't updated yet, so only hq can be named as a reader
  const r = await round(ctx(folder, hq, all, { canRead: [hq] }));
  assert.deepEqual([r.got, r.alerts], [1, []]);
  assert.ok(folder.json(P).done && !/Mary/.test(folder.all()));
  // hq2 updates: hq passes the key on
  await round(ctx(folder, hq, all));
  assert.equal((await round(ctx(folder, hq2, all))).got, 1);
  assert.deepEqual(await photoOf(hq2), PHOTO);
  // the phone, still on the old version, sends a corrected one
  await folder.write(P, await oldPackage(eng, makeJob('j1', { customerName: 'Mary Corrected' }), new Date(Date.now() + 5000).toISOString()));
  assert.equal((await round(ctx(folder, hq, all))).got, 1);
  assert.equal(hq.db.s.jobs.get('j1').customerName, 'Mary Corrected');
  assert.ok(folder.json(P).done && !/Mary/.test(folder.all()));
  assert.equal((await round(ctx(folder, hq2, all))).got, 1);
  assert.equal(hq2.db.s.jobs.get('j1').customerName, 'Mary Corrected');
});

test('a report read before the update is encrypted without coming in twice', async () => {
  const [eng, hq] = [await device('eng'), await device('hq', true)];
  const folder = makeFolder();
  await folder.write(P, await oldPackage(eng));
  await hq.db.set('reviewSeen', { [P]: 'm1' });
  assert.equal((await round(ctx(folder, hq, [eng, hq]))).got, 0);
  assert.equal(hq.db.s.jobs.size, 0, 'deleted at HQ: stays deleted');
  assert.ok(folder.json(P).done && readSealed(folder.files.get(S).text).keyId);
});

test('an older unencrypted copy never replaces a newer encrypted one', async () => {
  const [eng, hq] = [await device('eng'), await device('hq', true)];
  const all = [eng, hq];
  const folder = makeFolder();
  await folder.write(P, await oldPackage(eng, makeJob(), '2026-12-01T10:00:00.000Z'));
  await finished(eng, all, makeJob('j1', { customerName: 'Newer' }));
  await round(ctx(folder, eng, all));
  const sealed = folder.files.get(S).text;
  assert.equal((await round(ctx(folder, hq, all))).got, 1);
  assert.equal(hq.db.s.jobs.get('j1').customerName, 'Newer');
  assert.equal(folder.files.get(S).text, sealed);
  assert.ok(folder.json(P).done);
});

test('the unencrypted file is kept if the encrypted one can’t be written, or a newer one just arrived', async () => {
  const [eng, hq] = [await device('eng'), await device('hq', true)];
  const all = [eng, hq];
  const folder = makeFolder();
  const old = await oldPackage(eng);
  await folder.write(P, old);
  const broken = { ...folder, write: async () => { throw new Error('offline'); } };
  await round({ ...ctx(folder, hq, all), adapter: broken }).catch(() => {});
  assert.equal(folder.files.get(P).text, old);
  // next round: a newer one lands between reading and blanking
  const newer = await oldPackage(eng, makeJob('j1', { customerName: 'Newer' }), new Date(Date.now() + 5000).toISOString());
  const racing = { ...folder, write: async (n, t) => { await folder.write(n, t); if (n === S) await folder.write(P, newer); } };
  await round({ ...ctx(folder, hq, all), adapter: racing });
  assert.equal(folder.files.get(P).text, newer);
  await round(ctx(folder, hq, all));
  assert.equal(hq.db.s.jobs.get('j1').customerName, 'Newer');
  assert.ok(folder.json(P).done);
});

test('made-up, swapped and damaged files are refused', async () => {
  const [eng, hq, bad] = [await device('eng'), await device('hq', true), await device('bad')];
  const all = [eng, hq];
  const readers = ctx(makeFolder(), hq, all).readers;
  const folder = makeFolder();
  // anyone can encrypt something for HQ, but not sign it as the engineer
  const fake = await signEvent(buildPackage({ job: makeJob(), kind: 'survey', blobs: [], deviceId: 'eng' }), bad.sign.privateKey);
  await folder.write(S, (await sealPackage(fake, readers)).text);
  let r = await round(ctx(folder, hq, all));
  assert.equal(r.got, 0);
  assert.match(r.alerts[0], /isn’t signed by a known device/);
  const pkg = readPackage(await oldPackage(eng));
  const { text, entry } = await sealPackage(pkg, readers);
  const e = readSealed(text);
  assert.deepEqual(await openSealed(e, entry.key), pkg);
  assert.equal(await openSealed({ ...e, sentAt: '2020-01-01T00:00:00.000Z' }, entry.key), null);
  await folder.write(S, JSON.stringify({ ...e, data: `AAAA${e.data.slice(4)}` }));
  r = await round(ctx(folder, hq, all));
  assert.match(r.alerts[0], /damaged or incomplete/);
  await folder.write(S, text);
  assert.equal((await round(ctx(folder, hq, all))).got, 1);
});

test('a report finished again while it is being sent is sent again', async () => {
  const [eng, hq] = [await device('eng'), await device('hq', true)];
  const all = [eng, hq];
  const folder = makeFolder();
  await finished(eng, all);
  const slow = { ...folder, write: async (n, t) => { await folder.write(n, t); await addToOutbox(eng.db, 'j1', 'survey'); } };
  await pushReports({ ...ctx(folder, eng, all), adapter: slow });
  assert.equal((await eng.db.get('reviewOutbox')).length, 1);
});

test('HQ’s reading key travels in its sync file, signed, and can’t be swapped', async () => {
  const hq = await device('hq', true);
  const rec = await reviewKeyRecord(hq.reviewKey, 'hq', hq.sign.privateKey);
  const files = makeFolder();
  const store = (id, extra) => {
    const kv = {};
    return { deviceId: id, deviceName: id, eventsToPublish: async () => [], importEvents: async () => 0, kv,
      seen: { get: async () => kv.seen || {}, set: async (v) => { kv.seen = v; } }, trust: { get: async () => kv.trust || {}, set: async (v) => { kv.trust = v; } }, ...extra };
  };
  await syncOnce(files, store('hq', { key: hq.sign, reviewKey: rec }));
  // a phone that read HQ's file with the old version looks at it once more
  const eng = store('eng', { key: (await device('eng')).sign, reviewKey: null });
  eng.kv.seen = { '#locks': '1', 'hq.gjsync.json': 'm1' };
  await syncOnce(files, eng);
  assert.deepEqual(eng.kv.trust.hq.reviewKey, rec);
  // someone swaps in their own key
  const mine = await makeReviewKey();
  const doc = files.json('hq.gjsync.json');
  doc.reviewKey = { ...rec, data: { jwk: mine.publicJwk } };
  await files.write('hq.gjsync.json', JSON.stringify(doc));
  await syncOnce(files, eng);
  assert.deepEqual(eng.kv.trust.hq.reviewKey, rec);
  assert.equal(await checkReviewKey(rec, 'someone-else', hq.sign.publicJwk), false);
  const w = await wrapKey('AAAA', 'k', { id: 'hq', jwk: hq.reviewKey.publicJwk });
  assert.equal(await unwrapKey(w, 'k', hq.reviewKey, 'hq'), 'AAAA');
});
