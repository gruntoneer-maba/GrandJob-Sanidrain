// Everything lives on the phone in IndexedDB:
//   jobs       job records
//   blobs      photos, signatures, logo (Blob)
//   materials  catalogue items with stock levels
//   movements  stock changes (kept as a log so a shared stock can sync later)
//   expenses   engineers' receipts (photos are in blobs, linked by jobId = expense id)
//   requests   van stock requests from engineers to HQ
//   events     shareable change log (stock moves, catalogue edits, requests, tools,
//              customers, repeat-visit contracts) for stock sync
//   tools      tool register: jetters, cameras… and who has them
//   customers  customers and their sites
//   contracts  repeat visits (e.g. a bait station check every 6 weeks)
//   jobsums    one-line summary of every device's jobs, for the HQ dashboard
//   reviews    reports waiting for, or done by, HQ review (shared)
//   kv         settings: company, terms, smtp, backup, engineers, fields, pin…

const REAL_DB = 'grandjob-sanidrain';
const DEMO_DB = 'grandjob-sanidrain-demo';
const DEMO_FLAG = 'gj.demo';
const readFlag = () => { try { return localStorage.getItem(DEMO_FLAG) === '1'; } catch { return false; } };
// Fixed while the app is open, so a sync or save under way can never switch databases.
const demo = readFlag();
/** Is this the demo (made-up data in its own database, see demo.js)? */
export const isDemo = () => demo;
/** Takes effect when the app reloads. */
export function setDemo(on) {
  if (on) localStorage.setItem(DEMO_FLAG, '1'); else localStorage.removeItem(DEMO_FLAG);
  localStorage.removeItem('gj.last'); // that screen belongs to the other database
}
const DB_VERSION = 8; // 7: invoicing removed; 8: HQ review of reports
export const STORES = ['jobs', 'blobs', 'materials', 'movements', 'expenses', 'requests', 'events', 'tools', 'customers', 'contracts', 'jobsums', 'reviews', 'kv'];
/** Records shared through stock sync, newest edit wins: event type → store. */
export const SHARED = { tool: 'tools', customer: 'customers', contract: 'contracts', jobsum: 'jobsums', review: 'reviews' };
let dbPromise = null;

function open() {
  dbPromise ||= openNamed(demo ? DEMO_DB : REAL_DB);
  return dbPromise;
}

function openNamed(name) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('jobs')) db.createObjectStore('jobs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('blobs')) {
        db.createObjectStore('blobs', { keyPath: 'id' }).createIndex('jobId', 'jobId');
      }
      if (!db.objectStoreNames.contains('materials')) db.createObjectStore('materials', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('movements')) {
        db.createObjectStore('movements', { keyPath: 'id' }).createIndex('materialId', 'materialId');
      }
      if (!db.objectStoreNames.contains('expenses')) {
        db.createObjectStore('expenses', { keyPath: 'id' }).createIndex('engineerId', 'engineerId');
      }
      if (!db.objectStoreNames.contains('requests')) db.createObjectStore('requests', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('events')) {
        db.createObjectStore('events', { keyPath: 'id' }).createIndex('deviceId', 'deviceId');
      }
      for (const st of ['tools', 'customers', 'contracts', 'jobsums', 'reviews']) if (!db.objectStoreNames.contains(st)) db.createObjectStore(st, { keyPath: 'id' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      // Invoicing was taken out of the app: drop its records and settings.
      if (db.objectStoreNames.contains('invoices')) db.deleteObjectStore('invoices');
      const kv = req.transaction.objectStore('kv');
      for (const k of ['invoicing', 'seq:invoice', 'seq:quote']) kv.delete(k);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Fill the demo database, replacing any earlier demo. Never touches the real one. */
export async function fillDemo(stores, kv) {
  const d = await openNamed(DEMO_DB);
  try {
    await new Promise((resolve, reject) => {
      const t = d.transaction(STORES, 'readwrite');
      for (const st of STORES) t.objectStore(st).clear();
      for (const st of STORES) for (const r of (st !== 'kv' && stores[st]) || []) t.objectStore(st).put(r);
      for (const [k, v] of Object.entries(kv)) t.objectStore('kv').put(v, k);
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Storage transaction aborted'));
    });
  } finally { d.close(); }
}
/** Clear away a demo that was left. */
export function removeDemo() { if (!demo && !readFlag()) indexedDB.deleteDatabase(DEMO_DB); }

const wrap = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

async function tx(stores, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let result;
    Promise.resolve(fn(t)).then((r) => { result = r; }, reject);
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Storage transaction aborted'));
  });
}

const now = () => new Date().toISOString();
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('')}`);

/** This device's id and name (kept on the device only, not in backups). */
let deviceCache = null;
export async function deviceInfo() {
  if (deviceCache) return deviceCache;
  let id = await db.get('deviceId');
  if (!id) { id = uid(); await db.set('deviceId', id); }
  const name = (await db.get('deviceName')) || '';
  deviceCache = { id, name };
  return deviceCache;
}
export function forgetDeviceCache() { deviceCache = null; }

export const db = {
  // generic
  all: (store) => tx(store, 'readonly', (t) => wrap(t.objectStore(store).getAll())),
  getRec: (store, id) => tx(store, 'readonly', (t) => wrap(t.objectStore(store).get(id))),
  putRec: (store, rec) => tx(store, 'readwrite', (t) => wrap(t.objectStore(store).put(rec))).then(() => rec),
  delRec: (store, id) => tx(store, 'readwrite', (t) => wrap(t.objectStore(store).delete(id))),

  // jobs
  getJob(id) { return this.getRec('jobs', id); },
  async allJobs() {
    const list = await this.all('jobs');
    return list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  },
  putJob(job) { job.updatedAt = now(); return this.putRec('jobs', job); },
  async deleteJob(id) {
    const blobs = await this.blobsForJob(id);
    await tx(['blobs', 'jobs'], 'readwrite', (t) => {
      blobs.forEach((b) => t.objectStore('blobs').delete(b.id));
      t.objectStore('jobs').delete(id);
    });
  },

  // blobs
  putBlob(rec) { return this.putRec('blobs', rec); },
  getBlob(id) { return id ? this.getRec('blobs', id) : Promise.resolve(undefined); },
  deleteBlob(id) { return this.delRec('blobs', id); },
  blobsForJob: (jobId) => tx('blobs', 'readonly', (t) => wrap(t.objectStore('blobs').index('jobId').getAll(jobId))),

  // materials + stock
  allMaterials() { return this.all('materials').then((l) => l.sort((a, b) => a.name.localeCompare(b.name))); },

  /** Save a catalogue item and log it for stock sync (stock level itself is derived). */
  async putMaterial(m) {
    m.updatedAt = now();
    const me = await deviceInfo();
    const { stock, ...shared } = m;
    await tx(['materials', 'events'], 'readwrite', (t) => {
      t.objectStore('materials').put(m);
      t.objectStore('events').put({ id: `mat:${m.id}:${m.updatedAt}`, type: 'material', deviceId: me.id, at: m.updatedAt, data: shared });
    });
    return m;
  },

  /** Record stock movements (and their sync events) in one go; updates cached totals. */
  async addMovements(list) {
    const me = await deviceInfo();
    return tx(['materials', 'movements', 'events'], 'readwrite', async (t) => {
      const out = [];
      for (const item of list) {
        const m = await wrap(t.objectStore('materials').get(item.materialId));
        if (!m) continue;
        const at = item.at || now();
        const mv = {
          id: item.id || uid(), materialId: item.materialId, delta: Number(item.delta) || 0,
          location: item.location || 'warehouse', reason: item.reason, jobId: item.jobId || null,
          note: item.note || '', transferId: item.transferId || null, requestId: item.requestId || null,
          by: item.by || me.name, deviceId: me.id, at,
        };
        m.stock = Math.round(((Number(m.stock) || 0) + mv.delta) * 1000) / 1000;
        mv.stockAfter = m.stock;
        t.objectStore('materials').put(m);
        t.objectStore('movements').put(mv);
        t.objectStore('events').put({ id: mv.id, type: 'move', deviceId: me.id, at, data: mv });
        out.push(m);
      }
      return out;
    });
  },
  async moveStock(materialId, delta, info = {}) {
    const [m] = await this.addMovements([{ materialId, delta, ...info }]);
    return m || null;
  },
  movementsFor: (materialId) => tx('movements', 'readonly', (t) => wrap(t.objectStore('movements').index('materialId').getAll(materialId))),

  // van stock requests
  allRequests() { return this.all('requests').then((l) => l.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))); },
  async putRequest(r) {
    r.updatedAt = now();
    const me = await deviceInfo();
    await tx(['requests', 'events'], 'readwrite', (t) => {
      t.objectStore('requests').put(r);
      t.objectStore('events').put({ id: `req:${r.id}:${r.updatedAt}`, type: 'request', deviceId: me.id, at: r.updatedAt, data: r });
    });
    return r;
  },

  // tools, customers, contracts: shared records, logged for stock sync
  async putShared(type, rec) {
    const store = SHARED[type];
    rec.updatedAt = now();
    const me = await deviceInfo();
    rec.updatedBy = rec.updatedBy || me.name || '';
    await tx([store, 'events'], 'readwrite', (t) => {
      t.objectStore(store).put(rec);
      t.objectStore('events').put({ id: `${type}:${rec.id}:${rec.updatedAt}`, type, deviceId: me.id, at: rec.updatedAt, data: rec });
    });
    return rec;
  },
  /**
   * Delete a shared record everywhere: its saved versions are removed and a
   * marker with no details is shared, so other devices delete it too.
   */
  async deleteShared(type, id) {
    const store = SHARED[type];
    const me = await deviceInfo();
    const at = now();
    const prefix = `${type}:${id}:`;
    await tx([store, 'events'], 'readwrite', (t) => {
      t.objectStore(store).delete(id);
      t.objectStore('events').delete(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
      t.objectStore('events').put({ id: `${prefix}${at}`, type, deviceId: me.id, at, data: { id, deleted: true, name: '', updatedAt: at } });
    });
  },
  /** Every saved version of a shared record, oldest first (its history). */
  async historyOf(type, id) {
    const prefix = `${type}:${id}:`;
    const keys = await tx('events', 'readonly', (t) => wrap(t.objectStore('events').getAll(IDBKeyRange.bound(prefix, `${prefix}\uffff`))));
    return keys.map((e) => e.data).sort((a, b) => (a.updatedAt || '').localeCompare(b.updatedAt || ''));
  },

  // sync events
  /** Events this device shares: its own, and any whose device has no file in the folder. */
  async eventsToPublish(devicesInFolder) {
    const me = await deviceInfo();
    const all = await this.all('events');
    return all.filter((e) => e.deviceId === me.id || !devicesInFolder.has(e.deviceId));
  },
  eventIds: () => tx('events', 'readonly', (t) => wrap(t.objectStore('events').getAllKeys())).then((k) => new Set(k)),
  getEvents: (ids) => tx('events', 'readonly', (t) => Promise.all(ids.map((id) => wrap(t.objectStore('events').get(id))))).then((l) => l.filter(Boolean)),
  /** id → signature ('' when unsigned) of every record this device has. */
  async knownSigs() { return new Map((await this.all('events')).map((e) => [e.id, e.sig || ''])); },
  idsFrom: (deviceId) => tx('events', 'readonly', (t) => wrap(t.objectStore('events').index('deviceId').getAllKeys(deviceId))),
  /** Store the signatures added to this device's own records when they were first shared. */
  saveSigs: (events) => tx('events', 'readwrite', (t) => events.forEach((e) => t.objectStore('events').put(e))),

  /**
   * Bring in other devices' events: store them and apply their changes.
   * Catalogue items and requests: the newest edit wins. Moves: added once.
   */
  async importEvents(events) {
    if (!events.length) return 0;
    return tx(['events', 'movements', 'materials', 'requests', ...Object.values(SHARED)], 'readwrite', async (t) => {
      let n = 0;
      for (const e of events) {
        if (await wrap(t.objectStore('events').getKey(e.id))) continue;
        t.objectStore('events').put(e);
        n++;
        if (e.type === 'move') {
          t.objectStore('movements').put(e.data);
        } else if (e.type === 'material') {
          const cur = await wrap(t.objectStore('materials').get(e.data.id));
          if (!cur || (cur.updatedAt || '') < (e.data.updatedAt || '')) t.objectStore('materials').put({ ...e.data, stock: cur?.stock || 0 });
        } else if (e.type === 'request') {
          const cur = await wrap(t.objectStore('requests').get(e.data.id));
          if (!cur || (cur.updatedAt || '') < (e.data.updatedAt || '')) t.objectStore('requests').put(e.data);
        } else if (SHARED[e.type]) {
          const st = t.objectStore(SHARED[e.type]);
          if (e.data.deleted) {
            // Deleted on another device: remove it and its earlier versions here too.
            const prefix = `${e.type}:${e.data.id}:`;
            st.delete(e.data.id);
            t.objectStore('events').delete(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
            t.objectStore('events').put(e);
            continue;
          }
          const versions = await wrap(t.objectStore('events').getAll(IDBKeyRange.bound(`${e.type}:${e.data.id}:`, `${e.type}:${e.data.id}:\uffff`)));
          if (versions.some((v) => v.data?.deleted)) { t.objectStore('events').delete(e.id); continue; } // already deleted
          const cur = await wrap(st.get(e.data.id));
          if (!cur || (cur.updatedAt || '') < (e.data.updatedAt || '')) st.put(e.data);
        }
      }
      return n;
    });
  },

  /** Recalculate every item's total from all movements (after a sync). */
  async recomputeStock(computeStock) {
    const moves = await this.all('movements');
    const levels = computeStock(moves);
    await tx('materials', 'readwrite', async (t) => {
      const s = t.objectStore('materials');
      for (const m of await wrap(s.getAll())) {
        const total = levels.get(m.id)?.total || 0;
        if (m.stock !== total) { m.stock = total; s.put(m); }
      }
    });
    return levels;
  },

  /** Log existing data as events so it is shared the first time sync is switched on. */
  async seedEvents() {
    const me = await deviceInfo();
    const have = await this.eventIds();
    const [moves, mats, reqs] = await Promise.all([this.all('movements'), this.all('materials'), this.all('requests')]);
    const add = [];
    for (const [type, store] of Object.entries(SHARED)) {
      for (const r of await this.all(store)) {
        const id = `${type}:${r.id}:${r.updatedAt}`;
        if (!have.has(id)) add.push({ id, type, deviceId: me.id, at: r.updatedAt || now(), data: r });
      }
    }
    for (const mv of moves) if (!have.has(mv.id)) add.push({ id: mv.id, type: 'move', deviceId: mv.deviceId || me.id, at: mv.at, data: { location: 'warehouse', deviceId: me.id, ...mv } });
    for (const m of mats) {
      const id = `mat:${m.id}:${m.updatedAt}`;
      if (!have.has(id)) { const { stock, ...shared } = m; add.push({ id, type: 'material', deviceId: me.id, at: m.updatedAt || now(), data: shared }); }
    }
    for (const r of reqs) {
      const id = `req:${r.id}:${r.updatedAt}`;
      if (!have.has(id)) add.push({ id, type: 'request', deviceId: me.id, at: r.updatedAt || now(), data: r });
    }
    // Movements made before this version had no location: they were warehouse stock.
    await tx(['events', 'movements'], 'readwrite', (t) => {
      for (const e of add) {
        t.objectStore('events').put(e);
        if (e.type === 'move' && !moves.find((x) => x.id === e.id).location) t.objectStore('movements').put(e.data);
      }
    });
    return add.length;
  },

  // expenses
  async expensesFor(engineerId) {
    const list = await tx('expenses', 'readonly', (t) => wrap(t.objectStore('expenses').index('engineerId').getAll(engineerId)));
    return list.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.ref || '').localeCompare(a.ref || ''));
  },
  putExpense(e) { e.updatedAt = now(); return this.putRec('expenses', e); },
  async deleteExpense(id) {
    const blobs = await this.blobsForJob(id);
    await tx(['blobs', 'expenses'], 'readwrite', (t) => {
      blobs.forEach((b) => t.objectStore('blobs').delete(b.id));
      t.objectStore('expenses').delete(id);
    });
  },
  /** Next number in a named sequence (e.g. one per engineer), kept in settings. */
  async nextSeq(name) {
    return tx('kv', 'readwrite', async (t) => {
      const s = t.objectStore('kv');
      const n = ((await wrap(s.get(`seq:${name}`))) || 0) + 1;
      s.put(n, `seq:${name}`);
      return n;
    });
  },

  // settings
  get: (key) => tx('kv', 'readonly', (t) => wrap(t.objectStore('kv').get(key))),
  set: (key, value) => tx('kv', 'readwrite', (t) => wrap(t.objectStore('kv').put(value, key))),
  del: (key) => tx('kv', 'readwrite', (t) => wrap(t.objectStore('kv').delete(key))),
  async kvAll() {
    return tx('kv', 'readonly', async (t) => {
      const s = t.objectStore('kv');
      const [keys, values] = await Promise.all([wrap(s.getAllKeys()), wrap(s.getAll())]);
      return Object.fromEntries(keys.map((k, i) => [k, values[i]]));
    });
  },

  async clear(stores = STORES) {
    await tx(stores, 'readwrite', (t) => stores.forEach((s) => t.objectStore(s).clear()));
  },

  /** Bulk write used by restore. */
  async bulkPut(store, records) {
    await tx(store, 'readwrite', (t) => records.forEach((r) => t.objectStore(store).put(r)));
  },
  async bulkKv(entries) {
    await tx('kv', 'readwrite', (t) => Object.entries(entries).forEach(([k, v]) => t.objectStore('kv').put(v, k)));
  },
};

export async function requestPersistentStorage() {
  try { if (navigator.storage?.persist) await navigator.storage.persist(); } catch { /* optional */ }
}
