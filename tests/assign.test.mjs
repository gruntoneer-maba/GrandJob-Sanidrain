import test from 'node:test';
import assert from 'node:assert/strict';
import { newAssignment, repeatVisits, assignedTo, assignmentState, assignmentText, assignmentGroups, toFinish, finished, isFor } from '../www/js/assign.js';
import { newContract, reminderPlan, dueState, afterVisit, sortByDue } from '../www/js/contracts.js';
import { syncOnce, makeDeviceKey, cleanEvents } from '../www/js/stock-sync.js';

const now = new Date('2027-01-04T07:00:00');
const tom = { id: 'e1', name: 'Tom Byrne' };
const make = (f = {}) => newAssignment({ name: 'Blocked drain', customerName: 'Mary Kelly', siteAddress: '1 Oak Rd\nDublin', nextDue: '2027-01-04', engineerId: 'e1', engineerName: 'Tom Byrne', ...f });

test('an assigned job shows for its engineer until it is started', () => {
  const a = make();
  const other = make({ engineerId: 'e2', engineerName: 'Ciara' });
  const visit = newContract({ engineerId: 'e1', nextDue: '2027-01-04' });
  const all = [a, other, visit];
  assert.deepEqual(assignedTo(all, tom), [a]);
  assert.deepEqual(repeatVisits(all), [visit]);
  assert.ok(isFor(a, { id: 'typed-in-by-hand', name: ' tom byrne' }), 'the same engineer, added by hand on the phone');
  assert.deepEqual(assignedTo(all, tom, { jobs: [{ id: 'j1', contractId: a.id }] }), [], 'started on this phone');
  assert.deepEqual(assignedTo([{ ...a, status: 'ended' }], tom), [], 'cancelled by HQ');
  assert.equal(assignmentText(a, [], now), 'Due today');
});

test('progress comes from the shared job summaries', () => {
  const a = make();
  const sum = { id: 'j1', contractId: a.id, stage: 'survey', engineerName: 'Tom Byrne' };
  assert.equal(assignmentState(a, [{ ...sum, contractId: '' }]).state, 'waiting');
  assert.equal(assignmentState(a, [sum]).state, 'started');
  assert.deepEqual(toFinish([a], [sum]), []);
  const signed = { ...sum, stage: 'signed', signedAt: '2027-01-04T12:00:00Z' };
  assert.equal(assignmentState(a, [signed]).state, 'done');
  const [done] = toFinish([a], [signed]);
  assert.equal(done.doneAt, signed.signedAt);
  assert.equal(done.lastJobId, 'j1');
  assert.equal(assignmentState(done, []).state, 'done', 'still done if the signed job is deleted later');
  assert.deepEqual(toFinish([done], [signed]), []);
  const g = assignmentGroups([a, done, make({ status: 'ended' }), newContract()], []);
  assert.deepEqual(Object.values(g).map((l) => l.length), [1, 0, 1, 1]);
});

test('reminder at 8 am on the day', () => {
  const [r] = reminderPlan([make()], { now });
  assert.equal(r.at.getHours(), 8);
  assert.match(r.title, /^Job from HQ today: Blocked drain/);
  assert.equal(r.body, 'Mary Kelly, 1 Oak Rd');
});

test('older versions can read it, and it stays away once done', () => {
  const a = make({ instructions: 'Gate code 1234' });
  assert.equal(cleanEvents([{ id: 'contract:x', type: 'contract', deviceId: 'hq', data: a }]).dropped, 0);
  assert.equal(a.notes, '', 'older versions print notes on the customer’s report');
  assert.equal(dueState(a, now), 'today');
  assert.equal(afterVisit(a, '2027-01-04', 'j1').nextDue, '2037-01-04');
  assert.deepEqual(sortByDue([finished(a, { jobId: 'j1' })]), []);
});

// ---------------------------------------------------------------- through the shared folder

async function device(id, hq) {
  const key = await makeDeviceKey();
  const events = new Map();
  const recs = new Map();
  let seen = {};
  let trust = {};
  const apply = (e) => { const c = recs.get(e.data.id); if (!c || c.updatedAt < e.data.updatedAt) recs.set(e.data.id, e.data); };
  let n = 0;
  return {
    recs,
    put(data) { const at = new Date(Date.UTC(2027, 0, 4, 9, 0, id.length * 10 + n++)).toISOString(); const e = { id: `contract:${data.id}:${at}`, type: 'contract', deviceId: id, at, data: { ...data, updatedAt: at } }; events.set(e.id, e); apply(e); },
    store: {
      deviceId: id, deviceName: id, key, licenceCode: hq ? 'HQ-CODE' : 'CODE', myHq: hq ? { name: 'HQ' } : null,
      checkLicence: async (code) => (code === 'HQ-CODE' ? { name: 'HQ' } : null),
      eventsToPublish: async (present) => [...events.values()].filter((e) => e.deviceId === id || !present.has(e.deviceId)),
      importEvents: async (list) => { for (const e of list) { events.set(e.id, e); apply(e); } return list.length; },
      knownSigs: async () => new Map([...events.values()].map((e) => [e.id, e.sig || ''])),
      saveSigs: async (l) => l.forEach((e) => events.set(e.id, e)),
      current: async (type, recId) => recs.get(recId),
      seen: { get: async () => seen, set: async (v) => { seen = v; } },
      trust: { get: async () => trust, set: async (v) => { trust = v; } },
    },
  };
}

test('only HQ can assign, change or delete an assigned job; repeat visits stay open to all', async () => {
  const files = new Map();
  let clock = 0;
  const folder = {
    list: async () => [...files].map(([name, f]) => ({ name, modified: f.modified })),
    read: async (f) => files.get(f.name).text,
    write: async (name, text) => { files.set(name, { text, modified: String(++clock) }); },
  };
  const hq = await device('hq', true);
  const eng = await device('phone', false);
  const mate = await device('phone-two', false);
  const a = make({ id: 'a1' });
  hq.put(a);
  for (const d of [hq, eng, mate]) assert.deepEqual((await syncOnce(folder, d.store)).alerts, []);
  assert.equal(eng.recs.get('a1').name, 'Blocked drain');

  // An older version signs the job off and moves the date on: ignored quietly.
  eng.put(afterVisit(a, '2027-01-04', 'j1'));
  eng.put(newContract({ id: 'v1', name: 'Bait check' }));
  await syncOnce(folder, eng.store);
  const quiet = await syncOnce(folder, hq.store);
  assert.deepEqual(quiet.alerts, []);
  assert.equal(hq.recs.get('a1').nextDue, '2027-01-04');
  assert.equal(hq.recs.get('v1').name, 'Bait check');

  // Made up, taken over, cancelled or deleted by an engineer's device: refused, and HQ is told.
  eng.put(make({ id: 'fake' }));
  eng.put({ ...a, engineerId: 'e2', oneOff: false });
  eng.put({ ...a, status: 'ended' });
  eng.put({ id: 'a1', deleted: true, name: '' });
  await syncOnce(folder, eng.store);
  for (const d of [hq, mate]) {
    const r = await syncOnce(folder, d.store);
    assert.ok(r.alerts.some((x) => x.includes('4 changes only HQ can make')), r.alerts.join());
    assert.ok(!d.recs.has('fake'));
    assert.equal(d.recs.get('a1').engineerId, 'e1');
    assert.equal(d.recs.get('a1').status, 'active');
  }
});
