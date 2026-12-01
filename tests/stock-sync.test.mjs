import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeStock, transferMoves, locations, jobLocation, vanId, WAREHOUSE } from '../www/js/stock.js';
import {
  syncOnce, FILE_SUFFIX, oneDriveAdapter, googleDriveAdapter, dropboxAdapter, graphShareId, googleFolderId, dropboxArg, dropboxPathRoot, cleanEvents,
} from '../www/js/stock-sync.js';
import { pkceChallenge, buildAuthUrl, parseRedirect } from '../www/js/cloud-auth.js';

// ---------------------------------------------------------------- stock maths

test('stock per location from movements', () => {
  const moves = [
    { materialId: 'tap', delta: 10, reason: 'delivery' },                     // old line, no location = warehouse
    ...transferMoves({ materialId: 'tap', qty: 4, from: WAREHOUSE, to: vanId('e1'), transferId: 't1' }),
    { materialId: 'tap', delta: -1, location: vanId('e1'), reason: 'job' },
    { materialId: 'elbow', delta: -2, location: vanId('e2'), reason: 'job' },
  ];
  const s = computeStock(moves);
  assert.deepEqual(s.get('tap'), { total: 9, byLoc: { warehouse: 6, 'van:e1': 3 } });
  assert.deepEqual(s.get('elbow'), { total: -2, byLoc: { 'van:e2': -2 } }, 'negative stock shows, flagged in the app');
  assert.equal(jobLocation({ engineerId: 'e1' }, { mode: 'locations' }), 'van:e1');
  assert.equal(jobLocation({ engineerId: 'e1' }, { mode: 'single' }), 'warehouse');
  assert.deepEqual(locations([{ id: 'e1', name: 'Seán' }]).map((l) => l.name), ['Warehouse / HQ', 'Seán’s van']);
});

// ---------------------------------------------------------------- sync engine with 4 devices

function folder() {
  const files = new Map();
  let clock = 0;
  return {
    files,
    adapter: {
      list: async () => [...files.entries()].map(([name, f]) => ({ name, modified: f.modified })),
      read: async (f) => files.get(f.name).text,
      write: async (name, text) => { files.set(name, { text, modified: String(++clock) }); },
    },
  };
}

function device(id) {
  const events = new Map();
  let seen = {};
  const d = {
    id,
    events,
    add(e) { events.set(e.id, { deviceId: id, at: new Date().toISOString(), ...e }); },
    store: {
      deviceId: id,
      eventsToPublish: async (present) => [...events.values()].filter((e) => e.deviceId === id || !present.has(e.deviceId)),
      importEvents: async (list) => { let n = 0; for (const e of list) if (!events.has(e.id)) { events.set(e.id, e); n++; } return n; },
      seen: { get: async () => seen, set: async (v) => { seen = v; } },
    },
    stock() { return computeStock([...events.values()].filter((e) => e.type === 'move').map((e) => e.data)); },
  };
  return d;
}

test('HQ and three engineer tablets agree on stock', async () => {
  const shared = folder();
  const hq = device('hq');
  const [t1, t2, t3] = ['t1', 't2', 't3'].map(device);
  const move = (dev, id, delta, location) => dev.add({ id, type: 'move', data: { id, materialId: 'elbow', delta, location } });

  move(hq, 'm1', 100, WAREHOUSE);                   // opening stock
  move(hq, 'm2', 50, WAREHOUSE);                    // delivery
  for (const [i, d] of [hq, t1, t2, t3].entries()) { void i; await syncOnce(shared.adapter, d.store); }
  // HQ approves 20 for engineer 1's van
  for (const m of transferMoves({ materialId: 'elbow', qty: 20, from: WAREHOUSE, to: 'van:e1', transferId: 'x' })) {
    move(hq, `tr-${m.location}`, m.delta, m.location);
  }
  move(t1, 'j1', -2, 'van:e1');                     // engineers use stock on jobs, offline or not
  move(t2, 'j2', -5, 'van:e2');
  move(t3, 'j3', -1, 'van:e3');
  for (let round = 0; round < 2; round++) for (const d of [t1, t2, t3, hq]) await syncOnce(shared.adapter, d.store);

  for (const d of [hq, t1, t2, t3]) {
    const s = d.stock().get('elbow');
    assert.equal(s.total, 142, `${d.id} total`);
    assert.equal(s.byLoc.warehouse, 130);
    assert.equal(s.byLoc['van:e1'], 18);
  }
  assert.equal(shared.files.size, 4, 'one file per device');
  assert.ok([...shared.files.keys()].every((n) => n.endsWith(FILE_SUFFIX)));
});

test('unchanged files are not re-read; bad files are reported, not fatal', async () => {
  const shared = folder();
  const a = device('a');
  const b = device('b');
  a.add({ id: 'e1', type: 'move', data: { id: 'e1', materialId: 'x', delta: 1 } });
  await syncOnce(shared.adapter, a.store);
  let reads = 0;
  const counting = { ...shared.adapter, read: async (f) => { reads++; return shared.adapter.read(f); } };
  await syncOnce(counting, b.store);
  await syncOnce(counting, b.store);
  assert.equal(reads, 1);
  shared.files.set('junk.gjsync.json', { text: 'not json', modified: 'z' });
  const r = await syncOnce(counting, b.store);
  assert.equal(r.problems.length, 1);
  assert.equal(b.stock().get('x').total, 1);
});

// ---------------------------------------------------------------- provider adapters (fake servers)

function fakeHttp(routes) {
  const calls = [];
  const http = async (url, opts = {}) => {
    calls.push({ url, ...opts });
    for (const [match, fn] of routes) {
      if (match(url, opts)) {
        const r = fn(url, opts);
        return { status: r.status || 200, text: async () => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body)) };
      }
    }
    return { status: 404, text: async () => 'nope' };
  };
  return { http, calls };
}

test('OneDrive / SharePoint adapter', async () => {
  const { http, calls } = fakeHttp([
    [(u) => u.includes('/children'), () => ({ body: { value: [{ id: 'f1', name: 'a.gjsync.json', lastModifiedDateTime: 'T1' }] } })],
    [(u) => u.includes('/items/f1/content'), () => ({ body: '{"x":1}' })],
    [(u, o) => o.method === 'PUT', () => ({ status: 201, body: {} })],
  ]);
  const a = oneDriveAdapter({ http, token: async () => 'TOK', driveId: 'D', itemId: 'I' });
  assert.deepEqual(await a.list(), [{ name: 'a.gjsync.json', id: 'f1', modified: 'T1' }]);
  assert.equal(await a.read({ id: 'f1', name: 'a' }), '{"x":1}');
  await a.write('me.gjsync.json', '{}');
  const put = calls.find((c) => c.method === 'PUT');
  assert.equal(put.url, 'https://graph.microsoft.com/v1.0/drives/D/items/I:/me.gjsync.json:/content');
  assert.equal(put.headers.Authorization, 'Bearer TOK');
  assert.equal(graphShareId('https://contoso.sharepoint.com/:f:/s/x/abc?e=1'), 'u!aHR0cHM6Ly9jb250b3NvLnNoYXJlcG9pbnQuY29tLzpmOi9zL3gvYWJjP2U9MQ');
});

test('Google Drive adapter creates then updates its file', async () => {
  let created = 0;
  const { http, calls } = fakeHttp([
    [(u) => u.startsWith('https://www.googleapis.com/drive/v3/files?q='), () => ({ body: { files: created ? [{ id: 'new1', name: 'me.gjsync.json', modifiedTime: 'T' }] : [] } })],
    [(u, o) => o.method === 'POST' && u.includes('uploadType=multipart'), () => { created++; return { body: { id: 'new1' } }; }],
    [(u, o) => o.method === 'PATCH', () => ({ body: {} })],
  ]);
  const a = googleDriveAdapter({ http, token: async () => 'G', folderId: 'FOLDER' });
  await a.write('me.gjsync.json', '{"a":1}');
  await a.write('me.gjsync.json', '{"a":2}');
  const post = calls.find((c) => c.method === 'POST');
  assert.match(post.body, /"parents":\["FOLDER"\]/);
  assert.match(post.headers['Content-Type'], /^multipart\/related; boundary=/);
  assert.ok(calls.find((c) => c.method === 'PATCH').url.includes('/files/new1?uploadType=media'));
  assert.equal(googleFolderId('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp?usp=sharing'), '1AbCdEfGhIjKlMnOp');
  assert.throws(() => googleFolderId('hello'));
});

test('Dropbox adapter', async () => {
  const { http, calls } = fakeHttp([
    [(u) => u.endsWith('/list_folder'), () => ({ body: { entries: [{ '.tag': 'file', name: 'a.gjsync.json', rev: 'r1', path_lower: '/grandjob stock/a.gjsync.json' }, { '.tag': 'folder', name: 'x' }], has_more: false } })],
    [(u) => u.endsWith('/download'), () => ({ body: '{}' })],
    [(u) => u.endsWith('/upload'), () => ({ body: {} })],
  ]);
  const a = dropboxAdapter({ http, token: async () => 'D', path: 'GrandJob Stock/' });
  assert.deepEqual((await a.list()).map((f) => f.name), ['a.gjsync.json']);
  await a.write('me.gjsync.json', '{}');
  const up = calls.find((c) => c.url.endsWith('/upload'));
  assert.deepEqual(JSON.parse(up.headers['Dropbox-API-Arg']), { path: '/GrandJob Stock/me.gjsync.json', mode: 'overwrite', mute: true });
  assert.equal(dropboxArg({ path: '/Seán' }), '{"path":"/Se\\u00e1n"}');
  assert.equal(up.headers['Dropbox-API-Path-Root'], undefined);
});

test('Dropbox team space uses the team root', async () => {
  assert.equal(dropboxPathRoot({ '.tag': 'user', root_namespace_id: '7', home_namespace_id: '7' }), '');
  const root = dropboxPathRoot({ '.tag': 'team', root_namespace_id: '9001', home_namespace_id: '7' });
  assert.deepEqual(JSON.parse(root), { '.tag': 'root', root: '9001' });
  const { http, calls } = fakeHttp([[(u) => u.endsWith('/upload'), () => ({ body: {} })]]);
  await dropboxAdapter({ http, token: async () => 'D', path: '/Team/Stock', pathRoot: root }).write('me.gjsync.json', '{}');
  assert.equal(calls[0].headers['Dropbox-API-Path-Root'], root);
});

// ---------------------------------------------------------------- sign-in

test('PKCE matches the RFC 7636 example', async () => {
  assert.equal(await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});

test('sign-in links and the redirect back to the app', () => {
  globalThis.window = globalThis.window || {};
  const url = new URL(buildAuthUrl('dropbox', { challenge: 'CH', state: 'ST' }));
  assert.equal(url.origin + url.pathname, 'https://www.dropbox.com/oauth2/authorize');
  assert.equal(url.searchParams.get('redirect_uri'), 'com.cybercorvus.grandjob.sanidrain://oauth');
  assert.equal(url.searchParams.get('token_access_type'), 'offline');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  const ms = new URL(buildAuthUrl('microsoft', { challenge: 'CH', state: 'ST' }));
  assert.match(ms.searchParams.get('scope'), /Files\.ReadWrite\.All/);
  assert.deepEqual(parseRedirect('com.cybercorvus.grandjob.sanidrain://oauth?code=abc&state=ST'), { code: 'abc', state: 'ST', error: null });
});

test('history restored from a phone that no longer syncs is still shared', async () => {
  const shared = folder();
  const hq = device('hq');
  const eng = device('eng');
  // HQ restored an old phone's backup: these events belong to "oldphone", which has no file.
  hq.events.set('old1', { id: 'old1', type: 'move', deviceId: 'oldphone', at: '2026-01-01', data: { id: 'old1', materialId: 'tap', delta: 5 } });
  hq.add({ id: 'new1', type: 'move', data: { id: 'new1', materialId: 'tap', delta: 10 } });
  await syncOnce(shared.adapter, hq.store);
  await syncOnce(shared.adapter, eng.store);
  assert.equal(eng.stock().get('tap').total, 15);
  // Once the old phone does sync, nobody republishes its events for it.
  const old = device('oldphone');
  old.events.set('old1', hq.events.get('old1'));
  await syncOnce(shared.adapter, old.store);
  await syncOnce(shared.adapter, hq.store);
  const hqFile = JSON.parse(shared.files.get('hq.gjsync.json').text);
  assert.deepEqual(hqFile.events.map((e) => e.id), ['new1']);
});

test('damaged or hostile events from the folder are skipped', () => {
  const good = { id: 'm1', type: 'move', deviceId: 'd', at: '2026-11-26T10:00:00Z', data: { id: 'm1', materialId: 'x', delta: -2, location: 'warehouse' } };
  const { events, dropped } = cleanEvents([
    good,
    { id: 'm2', type: 'move', data: { id: 'm2', materialId: 'x', delta: 'lots' } },
    { id: 'm3', type: 'move', data: { id: 'm3', materialId: 'x', delta: 1e12 } },
    { id: 'm4', type: 'move', data: { id: 'm4', materialId: 'x', delta: Infinity } },
    { id: 'z', type: 'delete-everything', data: { id: 'z' } },
    { id: 'mat:a', type: 'material', data: { id: 'a', name: 'Elbow' } },
    { id: 'req:r', type: 'request', data: { id: 'r', items: 'nope' } },
    null, 'text', [], { type: 'move' },
  ]);
  assert.deepEqual(events.map((e) => e.id), ['m1', 'mat:a']);
  assert.equal(dropped, 9);
  assert.deepEqual(cleanEvents('not a list'), { events: [], dropped: 0 });
});

// ---------------------------------------------------------------- signed records

async function signedDevice(id, name) {
  const { makeDeviceKey } = await import('../www/js/stock-sync.js');
  const d = device(id);
  let trust = {};
  d.store.deviceName = name;
  d.store.key = await makeDeviceKey();
  d.store.trust = { get: async () => trust, set: async (v) => { trust = v; } };
  d.store.knownSigs = async () => new Map([...d.events.values()].map((e) => [e.id, e.sig || '']));
  d.store.idsFrom = async (dev) => [...d.events.values()].filter((e) => e.deviceId === dev).map((e) => e.id);
  d.store.saveSigs = async (list) => list.forEach((e) => d.events.set(e.id, e));
  d.trust = () => trust;
  return d;
}
const move = (id, materialId, delta, location = WAREHOUSE) => ({ id, type: 'move', data: { id, materialId, delta, location } });
const fileOf = (shared, id) => JSON.parse(shared.files.get(`${id}${FILE_SUFFIX}`).text);
const putFile = (shared, id, doc) => shared.files.set(`${id}${FILE_SUFFIX}`, { text: JSON.stringify(doc), modified: `x${Math.random()}` });

test('signed stock records: edits, forgeries, swapped keys and deletions are caught', async () => {
  const { canonical, verifyEvent } = await import('../www/js/stock-sync.js');
  const shared = folder();
  const hq = await signedDevice('hq', 'HQ office');
  const van = await signedDevice('van1', 'John – Van 2');
  van.add(move('m1', 'jetter-nozzle', -2, vanId('john')));
  van.add(move('m2', 'bait', -10, vanId('john')));
  await syncOnce(shared.adapter, van.store);
  const doc = fileOf(shared, 'van1');
  assert.ok(doc.deviceKey && doc.events.every((e) => e.sig), 'records are signed and the key is published');
  assert.ok(await verifyEvent(doc.events[0], doc.deviceKey));
  assert.equal(canonical({ b: 1, a: { d: 2, c: 3 } }), canonical({ a: { c: 3, d: 2 }, b: 1 }));

  let r = await syncOnce(shared.adapter, hq.store);
  assert.equal(r.imported, 2);
  assert.deepEqual(r.alerts, []);
  assert.equal(hq.trust().van1.name, 'John – Van 2');

  // 1. The engineer edits a record by hand (−10 bait becomes −1) and adds a made-up one.
  const edited = fileOf(shared, 'van1');
  edited.events[1].data.delta = -1;
  edited.events.push({ id: 'fake', type: 'move', deviceId: 'van1', at: '2026-12-01T10:00:00Z', data: { id: 'fake', materialId: 'bait', delta: 50, location: WAREHOUSE }, sig: edited.events[0].sig });
  putFile(shared, 'van1', edited);
  r = await syncOnce(shared.adapter, hq.store);
  assert.equal(r.imported, 0);
  assert.ok(r.alerts.some((a) => /1 stock record failed the security check/.test(a)), r.alerts);
  assert.ok(r.alerts.some((a) => /1 record was changed after being made/.test(a)), r.alerts);
  assert.equal(hq.stock().get('bait').total, -10, 'the original record stands');

  // 2. Someone replaces the whole file with a new key and their own records.
  const thief = await signedDevice('van1', 'John – Van 2');
  thief.add(move('steal', 'jetter-nozzle', 20));
  await syncOnce(shared.adapter, thief.store);
  r = await syncOnce(shared.adapter, hq.store);
  assert.ok(r.alerts.some((a) => /different security key/.test(a)), r.alerts);
  assert.ok(r.alerts.some((a) => /failed the security check/.test(a)));
  assert.ok(r.alerts.some((a) => /2 of its records are missing/.test(a)), r.alerts);
  assert.equal(hq.stock().get('jetter-nozzle').total, -2);
  assert.ok(hq.trust().van1.pendingJwk, 'kept for an admin to accept if the phone was really replaced');

  // 3. A file posing as a new device, carrying records signed in another device's name.
  const forged = { format: 1, app: 'grandjob-sanidrain', deviceId: 'ghost', deviceName: 'Ghost', events: [{ ...doc.events[0], id: 'g1', data: { ...doc.events[0].data, id: 'g1' } }] };
  putFile(shared, 'ghost', forged);
  r = await syncOnce(shared.adapter, hq.store);
  assert.equal(r.imported, 0);
  assert.ok(r.alerts.some((a) => /Ghost: 1 stock record failed/.test(a)), r.alerts);

  // 4. Records from an older version (no key yet) are still accepted, as unsigned.
  putFile(shared, 'old', { format: 1, app: 'grandjob-sanidrain', deviceId: 'old', events: [{ id: 'o1', type: 'move', deviceId: 'old', data: { id: 'o1', materialId: 'bait', delta: 5, location: WAREHOUSE } }] });
  r = await syncOnce(shared.adapter, hq.store);
  assert.equal(r.imported, 1);

  // 5. A blocked device's new records are ignored.
  hq.trust().old.blocked = true;
  putFile(shared, 'old', { format: 1, app: 'grandjob-sanidrain', deviceId: 'old', events: [{ id: 'o2', type: 'move', deviceId: 'old', data: { id: 'o2', materialId: 'bait', delta: 5, location: WAREHOUSE } }] });
  r = await syncOnce(shared.adapter, hq.store);
  assert.equal(r.imported, 0);
});

test('records passed on for a device with no file keep its signature and key', async () => {
  const shared = folder();
  const a = await signedDevice('a', 'Old phone');
  a.add(move('a1', 'bait', -3));
  await syncOnce(shared.adapter, a.store);
  const b = await signedDevice('b', 'Office');
  await syncOnce(shared.adapter, b.store);
  shared.files.delete(`a${FILE_SUFFIX}`); // old phone gone
  await syncOnce(shared.adapter, b.store); // b now passes a's records on
  const bdoc = fileOf(shared, 'b');
  assert.ok(bdoc.keys.a && bdoc.events.find((e) => e.id === 'a1').sig);
  const c = await signedDevice('c', 'New tablet');
  const r = await syncOnce(shared.adapter, c.store);
  assert.equal(r.imported, 1);
  assert.deepEqual(r.alerts, []);
});
