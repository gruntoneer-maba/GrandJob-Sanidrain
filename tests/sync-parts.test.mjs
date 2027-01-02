// Stock sync files stay small: old records move to history files, totals never change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { syncOnce as syncNew, makeDeviceKey, FILE_SUFFIX } from '../www/js/stock-sync.js';
import { partOf, partName, cutParts, notReady } from '../www/js/sync-parts.js';
import { computeStock } from '../www/js/stock.js';

// Set OLD_SYNC to an older stock-sync.js to check that version reads history files too.
const old = process.env.OLD_SYNC ? await import(process.env.OLD_SYNC) : null;
const limits = { splitAt: 6000, partSize: 4000, forceAt: 40000 };

function folder() {
  const files = new Map();
  let clock = 0;
  const reads = [];
  return { files, reads, adapter: {
    list: async () => [...files].map(([name, f]) => ({ name, modified: f.modified })),
    read: async (f) => { reads.push(f.name); return files.get(f.name).text; },
    write: async (name, text) => { files.set(name, { text, modified: String(++clock) }); },
  } };
}
const checkLicence = async (code, jwk) => (code === `HQ:${jwk.x}` ? { name: 'Mary' } : null);
let tick = Date.parse('2026-01-01T00:00:00Z');
const at = () => new Date(tick += 1000).toISOString();

async function device(id, { hq = false, sync = syncNew } = {}) {
  const key = await makeDeviceKey();
  const events = new Map();
  const d = { id, events, seen: {}, trust: {}, parts: undefined, partIds: undefined, n: 0 };
  const gone = (e) => e.data.id && [...events.values()].some((x) => x.data.deleted && x.data.id === e.data.id && x !== e);
  d.store = {
    deviceId: id, deviceName: id, key, checkLicence, limits,
    licenceCode: hq ? `HQ:${key.publicJwk.x}` : 'plain', ...(hq ? { myHq: { name: 'Mary' } } : {}),
    eventsToPublish: async (present) => [...events.values()].filter((e) => e.deviceId === id || !present.has(e.deviceId)),
    importEvents: async (list) => {
      let n = 0;
      for (const e of list) {
        if (events.has(e.id)) continue;
        if (e.data.deleted) for (const x of [...events.values()]) if (x.data.id === e.data.id) events.delete(x.id);
        if (gone(e)) continue;
        events.set(e.id, e); n++;
      }
      return n;
    },
    seen: { get: async () => d.seen, set: async (v) => { d.seen = v; } },
    trust: { get: async () => d.trust, set: async (v) => { d.trust = structuredClone(v); } },
    knownSigs: async () => new Map([...events.values()].map((e) => [e.id, e.sig || ''])),
    idsFrom: async (dev) => [...events.values()].filter((e) => e.deviceId === dev).map((e) => e.id),
    saveSigs: async (l) => l.forEach((e) => events.set(e.id, e)),
    parts: { get: async () => d.parts, set: async (v) => { d.parts = structuredClone(v); } },
    partIds: { get: async () => d.partIds, set: async (v) => { d.partIds = structuredClone(v); } },
    eventIds: async () => new Set(events.keys()),
    getEvents: async (ids) => ids.map((i) => events.get(i)).filter(Boolean),
  };
  d.use = (count, delta = -1) => {
    for (let i = 0; i < count; i++) {
      const eid = `${id}-${++d.n}`;
      const t = at();
      events.set(eid, { id: eid, type: 'move', deviceId: id, at: t, data: { id: eid, materialId: 'bait', delta, location: 'warehouse', reason: 'job', jobId: 'j1', at: t } });
    }
  };
  d.customer = (cid, deleted = false) => {
    if (deleted) for (const x of [...events.values()]) if (x.data.id === cid) events.delete(x.id);
    const t = at();
    events.set(`customer:${cid}:${t}`, { id: `customer:${cid}:${t}`, type: 'customer', deviceId: id, at: t, data: deleted ? { id: cid, deleted: true, name: '' } : { id: cid, name: `Name of ${cid}` } });
  };
  d.total = () => computeStock([...events.values()].filter((e) => e.type === 'move').map((e) => e.data)).get('bait')?.total || 0;
  d.sync = (f) => sync(f.adapter, d.store);
  return d;
}
const partsIn = (f, id) => [...f.files.keys()].filter((n) => partOf(n)?.device === id).sort();
const docOf = (f, name) => JSON.parse(f.files.get(name).text);
const main = (id) => `${id}${FILE_SUFFIX}`;
const clean = (r) => { assert.deepEqual(r.alerts, []); assert.deepEqual(r.problems, []); return r; };

test('history file names', () => {
  assert.deepEqual(partOf(partName('ab-1', 3)), { device: 'ab-1', n: 3 });
  assert.equal(partOf('ab-1.gjsync.json'), null);
  const c = cutParts([{ id: 'x'.repeat(50) }, { id: 'y'.repeat(50) }, { id: 'z' }], { splitAt: 20, partSize: 70 });
  assert.deepEqual([c.parts.length, c.rest.length], [2, 1]);
});

test('a big file is split, every total stays right, and history files are read only once', async () => {
  const f = folder();
  const [a, b] = [await device('a'), await device('b', { hq: true })];
  await b.sync(f); await a.sync(f);
  a.use(100);
  const r = clean(await a.sync(f));
  assert.ok(r.parts > 1 && r.size <= limits.splitAt);
  const all = [...partsIn(f, 'a'), main('a')].flatMap((n) => docOf(f, n).events.map((e) => e.id));
  assert.equal(all.length, 100);
  assert.equal(new Set(all).size, 100);
  clean(await b.sync(f));
  assert.equal(b.total(), -100);
  a.use(1);
  clean(await a.sync(f));
  f.reads.length = 0;
  clean(await b.sync(f));
  assert.deepEqual(f.reads, [main('a')]);
  assert.equal(b.total(), -101);
  // A brand new device, and one that was away the whole time, get everything.
  const c = await device('c');
  clean(await c.sync(f));
  assert.equal(c.total(), -101);
  // Its own history files aren't written again.
  const before = partsIn(f, 'a').map((n) => f.files.get(n).modified);
  clean(await a.sync(f));
  assert.deepEqual(partsIn(f, 'a').map((n) => f.files.get(n).modified), before);
});

test('a device that was offline for the whole split catches up with no double counting', async () => {
  const f = folder();
  const [a, b] = [await device('a'), await device('b', { hq: true })];
  a.use(10);
  await a.sync(f); await b.sync(f); await a.sync(f);
  assert.equal(b.total(), -10); // b now goes offline holding records that will move to a history file
  b.use(5, 2);
  for (let i = 0; i < 6; i++) { a.use(30); await a.sync(f); }
  clean(await b.sync(f));
  clean(await a.sync(f));
  assert.deepEqual([a.total(), b.total()], [-180, -180]);
});

test('splitting waits for devices on an older version, but not for ever', async () => {
  const f = folder();
  const a = await device('a');
  const doc = { format: 1, app: 'grandjob-sanidrain', deviceId: 'old', deviceName: 'Old phone', events: [] };
  f.files.set(main('old'), { text: JSON.stringify({ ...doc, updatedAt: new Date().toISOString() }), modified: 'o1' });
  a.use(40);
  let r = clean(await a.sync(f));
  assert.deepEqual([r.parts, r.waiting], [0, ['Old phone']]);
  a.use(200);
  r = clean(await a.sync(f)); // too big to wait
  assert.ok(r.parts > 0);
  const t = { old: { name: 'Old', fileAt: '2026-01-01T00:00:00Z' } };
  const inFolder = new Set(['old']);
  assert.deepEqual(notReady(t, { inFolder, now: Date.parse('2026-01-10') }), ['Old']);
  assert.deepEqual(notReady(t, { inFolder, now: Date.parse('2026-03-10') }), []);
  assert.deepEqual(notReady({ old: { ...t.old, canSplit: true } }, { inFolder, now: Date.parse('2026-01-10') }), []);
});

test('a deleted customer leaves the history files too', async () => {
  const f = folder();
  const [a, b] = [await device('a'), await device('b')];
  a.customer('kelly');
  a.use(60);
  await b.sync(f); await a.sync(f); await b.sync(f);
  const inFolder = () => [...f.files.values()].some((x) => x.text.includes('Name of kelly'));
  assert.ok(docOf(f, partsIn(f, 'a')[0]).events.some((e) => e.type === 'customer'));
  b.customer('kelly', true); // deleted on the other device
  await b.sync(f);
  clean(await a.sync(f));
  clean(await a.sync(f));
  assert.equal(inFolder(), false);
  clean(await b.sync(f));
  assert.deepEqual([a.total(), b.total()], [-60, -60]);
});

test('a lost, altered or damaged history file is put right by its owner', async () => {
  const f = folder();
  const [a, b] = [await device('a'), await device('b')];
  await b.sync(f); a.use(60); await a.sync(f); await a.sync(f);
  const name = partsIn(f, 'a')[0];
  const good = f.files.get(name).text;

  f.files.delete(name);
  let r = await b.sync(f);
  assert.match(r.problems.join(), /hasn’t reached the shared folder/);
  assert.deepEqual(r.alerts, []);
  await a.sync(f);
  assert.equal(f.files.has(name), false); // could just be slow to appear
  a.parts.forEach((p) => { p.at = 0; });
  await a.sync(f);
  assert.equal(f.files.get(name).text, good);
  clean(await b.sync(f));
  assert.equal(b.total(), -60);

  const doc = JSON.parse(good);
  doc.events[0].data.delta = 999;
  doc.events.pop();
  f.files.set(name, { text: JSON.stringify(doc), modified: 'hacked' });
  a.use(1); await a.sync(f); // puts it right straight away
  assert.equal(f.files.get(name).text, good);

  f.files.set(name, { text: JSON.stringify(doc), modified: 'hacked2' });
  r = await b.sync(f);
  assert.match(r.alerts.join(), /changed after being made/);
  assert.match(r.alerts.join(), /1 of its records is missing/);
  assert.equal(b.total(), -61);
  await a.sync(f);
  f.files.set(name, { text: '{"app":', modified: 'cut' });
  await a.sync(f);
  assert.equal(f.files.get(name).text, good);
});

test('restoring an old backup doesn’t empty the history files; the records come back', async () => {
  const f = folder();
  const a = await device('a');
  a.use(60); await a.sync(f); await a.sync(f);
  for (const id of docOf(f, partsIn(f, 'a')[1]).events.map((e) => e.id)) a.events.delete(id);
  assert.ok(a.total() > -60);
  clean(await a.sync(f));
  assert.equal(a.total(), -60);
  // Same when the list of history files is lost as well.
  const n = partsIn(f, 'a').length;
  a.parts = undefined;
  clean(await a.sync(f));
  assert.equal(partsIn(f, 'a').length, n);
  const b = await device('b');
  clean(await b.sync(f));
  assert.equal(b.total(), -60);
});

test('stopping half way through a split loses nothing', async () => {
  const f = folder();
  const [a, b] = [await device('a'), await device('b')];
  a.use(60);
  const write = f.adapter.write;
  let left = 1;
  f.adapter.write = async (n, t) => { if (!left--) throw new Error('no signal'); return write(n, t); };
  await assert.rejects(a.sync(f), /no signal/);
  f.adapter.write = write;
  clean(await a.sync(f));
  clean(await b.sync(f));
  assert.deepEqual([a.total(), b.total()], [-60, -60]);
});

test('if the main file can’t be read, its history files wait for it', async () => {
  const f = folder();
  const [hq, b] = [await device('hq', { hq: true }), await device('b')];
  hq.use(60, 1); // deliveries: only accepted from HQ
  hq.events.forEach((e) => { e.data.reason = 'add'; });
  await hq.sync(f);
  const read = f.adapter.read;
  f.adapter.read = async (x) => { if (x.name === main('hq')) throw new Error('timeout'); return read(x); };
  await b.sync(f);
  assert.equal(b.total(), 0);
  f.adapter.read = read;
  clean(await b.sync(f));
  assert.equal(b.total(), 60);
});

test('an older version of the app gets the same totals', { skip: !old }, async () => {
  const f = folder();
  const [a, hq] = [await device('a'), await device('hq', { hq: true })];
  const o = await device('o', { sync: old?.syncOnce });
  a.use(10); await a.sync(f); await hq.sync(f); await o.sync(f);
  o.use(3); await o.sync(f);
  a.use(300); await a.sync(f); await a.sync(f);
  assert.ok(partsIn(f, 'a').length > 2);
  const r = await o.sync(f);
  assert.deepEqual(r.problems, []);
  assert.ok(r.alerts.every((x) => /missing from its file/.test(x))); // why splitting waits for updates
  clean(await hq.sync(f));
  assert.deepEqual([a.total(), o.total(), hq.total()], [-313, -313, -313]);
  clean(await a.sync(f));
  assert.equal(a.total(), -313);
});
