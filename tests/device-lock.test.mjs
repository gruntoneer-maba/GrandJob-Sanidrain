import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncOnce, makeDeviceKey, signEvent, FILE_SUFFIX } from '../www/js/stock-sync.js';
import { cleanLocks, mergeLocks, lockedDevices, nextLockTime } from '../www/js/device-lock.js';

const T = (n) => `2027-01-0${n}T10:00:00.000Z`;
const rec = (from, id, off, at) => ({ id: `lock:${from}:${id}`, type: 'device', deviceId: from, at, data: { id, off, by: 'HQ' }, sig: 'x' });

test('the newest decision wins, and a deactivated HQ device can’t hit back', () => {
  const ids = (list) => [...lockedDevices(list).keys()];
  assert.deepEqual(ids([rec('pc', 'eng', true, T(1))]), ['eng']);
  assert.deepEqual(ids([rec('phone', 'eng', false, T(2)), rec('pc', 'eng', true, T(1))]), [], 'another HQ device can undo it');
  assert.deepEqual(ids([rec('pc', 'phone', true, T(1)), rec('phone', 'pc', true, T(2))]), ['phone']);
  assert.deepEqual(ids([rec('pc', 'eng', true, T(1)), rec('pc', 'phone', true, T(2)), rec('phone', 'eng', false, T(3))]).sort(), ['eng', 'phone']);
  const merged = mergeLocks([rec('pc', 'eng', false, T(3))], [rec('pc', 'eng', true, T(1))]);
  assert.deepEqual(ids(merged), [], 'an old record put back in the folder changes nothing');
});

test('odd records are dropped, and a slow clock still gives a later time', () => {
  assert.equal(cleanLocks([null, {}, rec('a', 'a', false, T(1)), { ...rec('a', 'b', true, 'soon') }, { ...rec('a', 'b', true, T(1)), sig: '' }, rec('a', 'b', true, T(1))]).length, 1);
  assert.equal(cleanLocks('x').length, 0);
  assert.ok(nextLockTime([rec('pc', 'eng', true, T(5))], 'eng', Date.parse(T(1))) > T(5));
});

function folder() {
  const files = new Map();
  let clock = 0;
  return { files, adapter: {
    list: async () => [...files].map(([name, f]) => ({ name, modified: f.modified })),
    read: async (f) => files.get(f.name).text,
    write: async (name, text) => { files.set(name, { text, modified: String(++clock) }); },
  } };
}
const checkLicence = async (code, jwk) => (code === `HQ:${jwk.x}` ? { name: 'Mary' } : null);

async function device(id, hq = false) {
  const key = await makeDeviceKey();
  const events = new Map();
  const d = { id, key, events, seen: {}, trust: {}, locks: [] };
  d.store = {
    deviceId: id, deviceName: id, key, checkLicence,
    licenceCode: hq ? `HQ:${key.publicJwk.x}` : 'plain', ...(hq ? { myHq: { name: 'Mary' } } : {}),
    eventsToPublish: async (present) => [...events.values()].filter((e) => e.deviceId === id || !present.has(e.deviceId)),
    importEvents: async (list) => { let n = 0; for (const e of list) if (!events.has(e.id)) { events.set(e.id, e); n++; } return n; },
    seen: { get: async () => d.seen, set: async (v) => { d.seen = v; } },
    trust: { get: async () => d.trust, set: async (v) => { d.trust = v; } },
    knownSigs: async () => new Map([...events.values()].map((e) => [e.id, e.sig || ''])),
    saveSigs: async (l) => l.forEach((e) => events.set(e.id, e)),
    locks: { merge: async (more) => { d.locks = mergeLocks(d.locks, more); return d.locks; } },
  };
  d.customer = (cid) => events.set(cid, { id: cid, type: 'customer', deviceId: id, at: T(1), data: { id: cid, name: cid } });
  d.power = async (target, off, at) => { d.locks = mergeLocks(d.locks, [await signEvent({ ...rec(id, target, off, at), sig: undefined }, key.privateKey)]); };
  return d;
}
const docOf = (shared, id) => JSON.parse(shared.files.get(`${id}${FILE_SUFFIX}`).text);
const put = (shared, id, doc) => shared.files.set(`${id}${FILE_SUFFIX}`, { text: JSON.stringify(doc), modified: `x${Math.random()}` });

test('HQ deactivates a device: it sends its last work, takes nothing in, and opens again when HQ says', async () => {
  const shared = folder();
  const hq = await device('hq', true);
  const eng = await device('eng');
  const round = (d) => syncOnce(shared.adapter, d.store);
  await round(eng); await round(hq); await round(eng);

  await hq.power('eng', true, T(1));
  hq.customer('new-customer');
  await round(hq);
  assert.equal(hq.trust.eng.canLock, true);
  assert.equal(hq.trust.eng.lockAck, undefined, 'not locked yet');

  eng.customer('last-job');
  let r = await round(eng);
  assert.equal(r.locked, true);
  assert.equal(r.imported, 0);
  assert.ok(!eng.events.has('new-customer'), 'nothing new reaches a deactivated device');
  r = await round(hq);
  assert.ok(hq.events.has('last-job'), 'its last work reached HQ');
  assert.equal(hq.trust.eng.lockAck, T(1), 'HQ sees it locked');
  assert.equal((await round(eng)).locked, true, 'stays locked');

  await hq.power('eng', false, T(2));
  await round(hq);
  r = await round(eng);
  assert.equal(r.locked, false);
  assert.ok(eng.events.has('new-customer'), 'catches up once it is on again');
  await round(hq);
  assert.equal(hq.trust.eng.lockAck, undefined);
});

test('only a real HQ device can deactivate; made-up, changed and copied records are ignored', async () => {
  const shared = folder();
  const hq = await device('hq', true);
  const eng = await device('eng');
  const van = await device('van');
  const round = (d) => syncOnce(shared.adapter, d.store);
  for (const d of [hq, eng, van, hq, eng, van]) await round(d);

  // An engineer's device signs one itself.
  await eng.power('van', true, T(1));
  await round(eng);
  let r = await round(van);
  assert.equal(r.locked, false);
  assert.ok(r.alerts.some((a) => /eng tried to deactivate/.test(a)), r.alerts);
  eng.locks = [];

  // HQ's real record about one device, edited to name another.
  await hq.power('eng', true, T(2));
  await round(hq);
  const doc = docOf(shared, 'hq');
  doc.deviceLocks[0].data.id = 'van';
  put(shared, 'hq', doc);
  assert.equal((await round(van)).locked, false);

  // The engineer edits "off" to "on" in HQ's file: still off once HQ's own file is back.
  await round(hq);
  assert.equal((await round(eng)).locked, true);
  const undo = docOf(shared, 'hq');
  undo.deviceLocks[0].data.off = false;
  undo.deviceLocks[0].at = T(3);
  put(shared, 'hq', undo);
  assert.equal((await round(eng)).locked, true);
});

test('other devices pass a deactivation on, and a device that skipped it before updating still gets it', async () => {
  const shared = folder();
  const hq = await device('hq', true);
  const van = await device('van');
  const eng = await device('eng');
  const round = (d) => syncOnce(shared.adapter, d.store);
  await hq.power('eng', true, T(1));
  await round(hq); await round(van);
  const before = eng.store.locks;
  delete eng.store.locks; // the older version of the app
  assert.ok(!(await round(eng)).locked);
  eng.store.locks = before;
  shared.files.delete(`hq${FILE_SUFFIX}`);
  assert.equal((await round(eng)).locked, true, 'from the van’s copy, signed by HQ');
});
