import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeBackup, decodeBackup, collectSnapshot, applyRestore, describeBackup, backupDue, backupFileName, isBackupFile } from '../www/js/backup.js';
import { hashPin, checkPin, isValidPin } from '../www/js/pin.js';

function fakeDb(init = {}) {
  const s = { jobs: new Map(), blobs: new Map(), materials: new Map(), movements: new Map(), expenses: new Map(), requests: new Map(), events: new Map(), tools: new Map(), customers: new Map(), contracts: new Map(), invoices: new Map(), jobsums: new Map(), kv: new Map() };
  for (const [store, recs] of Object.entries(init)) {
    if (store === 'kv') Object.entries(recs).forEach(([k, v]) => s.kv.set(k, v));
    else recs.forEach((r) => s[store].set(r.id, r));
  }
  return {
    s,
    async all(store) { return [...s[store].values()]; },
    async kvAll() { return Object.fromEntries(s.kv); },
    async get(k) { return s.kv.get(k); },
    async clear(stores) { stores.forEach((x) => s[x].clear()); },
    async bulkPut(store, recs) { recs.forEach((r) => s[store].set(r.id, r)); },
    async bulkKv(entries) { Object.entries(entries).forEach(([k, v]) => s.kv.set(k, v)); },
  };
}

const bytes = (n, seed) => Uint8Array.from({ length: n }, (_, i) => (i * seed) & 255);

const source = () => fakeDb({
  jobs: [{ id: 'j1', ref: 'GJ-1', status: 'signed', photos: [{ id: 'p1' }] }, { id: 'j2', ref: 'GJ-2', status: 'draft' }],
  materials: [{ id: 'm1', name: 'Tap', stock: 4 }],
  movements: [{ id: 'mv1', materialId: 'm1', delta: -1 }],
  expenses: [{ id: 'x1', ref: 'EXP-SM-26-0001', engineerId: 'e1', total: 45.6 }],
  blobs: [
    { id: 'p1', jobId: 'j1', kind: 'photo', blob: new Blob([bytes(5000, 7)], { type: 'image/jpeg' }) },
    { id: 's1', jobId: 'j1', kind: 'signature', blob: new Blob([bytes(800, 3)], { type: 'image/jpeg' }) },
    { id: 'logo', jobId: null, kind: 'logo', blob: new Blob([bytes(300, 5)], { type: 'image/jpeg' }) },
    { id: 'client-logo-c1', jobId: null, kind: 'logo', blob: new Blob([bytes(200, 9)], { type: 'image/jpeg' }) },
  ],
  kv: { company: { name: 'Murphy Plumbing', logoId: 'logo' }, clients: [{ id: 'c1', name: 'Dublin Facilities', logoId: 'client-logo-c1' }], terms: { text: 'T&C' }, setupDone: true, currentEngineerId: 'e1', pin: { hash: 'x', salt: 'y' }, backup: { password: 'pw', driveUri: 'content://x' } },
});

test('backup round trip keeps everything and is encrypted', async () => {
  const db = source();
  const snap = await collectSnapshot(db, { appVersion: '2.0.1' });
  const file = await encodeBackup(snap.meta, snap.blobs, 'correct horse');
  assert.ok(isBackupFile(file));
  assert.ok(!Buffer.from(file).toString('latin1').includes('Murphy'), 'company name must not be readable');
  await assert.rejects(decodeBackup(file, 'wrong'), /Wrong backup password/);
  const decoded = await decodeBackup(file, 'correct horse');
  const info = describeBackup(decoded.meta);
  assert.deepEqual([info.company, info.jobs, info.signedJobs, info.photos, info.materials], ['Murphy Plumbing', 2, 1, 1, 1]);
  assert.equal(decoded.meta.kv.currentEngineerId, undefined, 'device-only setting is not exported');
  const photo = decoded.blobs.find((b) => b.id === 'p1');
  assert.deepEqual(photo.data, bytes(5000, 7));
});

test('restore everything onto another phone', async () => {
  const snap = await collectSnapshot(source());
  const file = await encodeBackup(snap.meta, snap.blobs, 'pw');
  const target = fakeDb({ jobs: [{ id: 'old', ref: 'OLD' }], kv: { currentEngineerId: 'e9' } });
  await applyRestore(target, await decodeBackup(file, 'pw'), { mode: 'all' });
  assert.deepEqual([...target.s.jobs.keys()].sort(), ['j1', 'j2']);
  assert.equal(target.s.expenses.get('x1').ref, 'EXP-SM-26-0001', 'expenses come back too');
  assert.equal(target.s.kv.get('currentEngineerId'), 'e9', 'this phone keeps its own engineer');
  assert.equal(target.s.kv.get('company').name, 'Murphy Plumbing');
  const p = target.s.blobs.get('p1');
  assert.equal(p.blob.type, 'image/jpeg');
  assert.deepEqual(new Uint8Array(await p.blob.arrayBuffer()), bytes(5000, 7));
  assert.equal(p.offset, undefined);
});

test('restore company setup only keeps this phone\'s jobs', async () => {
  const snap = await collectSnapshot(source());
  const file = await encodeBackup(snap.meta, snap.blobs, 'pw');
  const target = fakeDb({ jobs: [{ id: 'mine', ref: 'MINE' }] });
  await applyRestore(target, await decodeBackup(file, 'pw'), { mode: 'setup' });
  assert.deepEqual([...target.s.jobs.keys()], ['mine']);
  assert.equal(target.s.expenses.size, 0, 'expenses are not copied to another engineer\'s phone');
  assert.ok(target.s.blobs.has('logo'));
  assert.ok(target.s.blobs.has('client-logo-c1'), 'client company logos come across');
  assert.equal(target.s.kv.get('clients')[0].name, 'Dublin Facilities', 'client companies are part of the setup');
  assert.ok(!target.s.blobs.has('p1'));
  assert.equal(target.s.materials.size, 1);
  assert.equal(target.s.kv.get('backup').driveUri, '', 'Drive link is per phone');
  assert.equal(target.s.kv.get('setupDone'), true);
});

test('backup without photos', async () => {
  const snap = await collectSnapshot(source(), { includePhotos: false });
  assert.equal(snap.blobs.length, 3);
  assert.equal(snap.meta.includesPhotos, false);
});

test('rejects files that are not backups', async () => {
  await assert.rejects(decodeBackup(new Uint8Array(100), 'pw'), /isn’t a GrandJob Sanidrain backup/);
  // A backup from the general GrandJob app can't be restored over Sanidrain's data.
  const other = { meta: { app: 'grandjob', stores: {}, kv: {} }, blobs: [] };
  await assert.rejects(applyRestore(fakeDb(), other, { mode: 'all' }), /general GrandJob app/);
});

test('backup schedule', () => {
  const now = Date.parse('2026-11-26T12:00:00Z');
  assert.equal(backupDue({ password: '', frequency: 'daily' }, now), false);
  assert.equal(backupDue({ password: 'x', frequency: 'off' }, now), false);
  assert.equal(backupDue({ password: 'x', frequency: 'daily', lastBackupAt: null }, now), true);
  assert.equal(backupDue({ password: 'x', frequency: 'daily', lastBackupAt: '2026-11-25T13:00:00Z' }, now), false);
  assert.equal(backupDue({ password: 'x', frequency: 'daily', lastBackupAt: '2026-11-25T11:00:00Z' }, now), true);
  assert.equal(backupDue({ password: 'x', frequency: 'weekly', lastBackupAt: '2026-11-22T11:00:00Z' }, now), false);
  assert.match(backupFileName('Murphy Plumbing & Heating', new Date(2026, 10, 26, 9, 5)), /^Murphy-Plumbing-Heating-backup-2026-11-26-0905\.gjbackup$/);
});

test('admin PIN: hash, check, lockout after 5 wrong tries', async () => {
  assert.equal(isValidPin('123456'), true);
  assert.equal(isValidPin('12345'), false);
  assert.equal(isValidPin('12a456'), false);
  let rec = await hashPin('482915');
  assert.equal((await checkPin('482915', rec)).ok, true);
  const t0 = 1_000_000;
  for (let i = 1; i <= 4; i++) {
    const r = await checkPin('000000', rec, t0);
    assert.equal(r.ok, false);
    assert.equal(r.triesLeft, 5 - i);
    rec = r.record;
  }
  const locked = await checkPin('000000', rec, t0);
  assert.equal(locked.locked, true);
  rec = locked.record;
  assert.equal((await checkPin('482915', rec, t0 + 1000)).locked, true, 'even the right PIN waits during lockout');
  assert.equal((await checkPin('482915', rec, t0 + 61_000)).ok, true);
});
