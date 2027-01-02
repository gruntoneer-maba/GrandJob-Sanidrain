// Makes the demo backup: years of made-up stock changes, big enough to show the
// sync file warning and the split into history files.
//   node scripts/make-demo.mjs out.gjbackup [password]
// Every name, address and number is invented.
import { writeFileSync } from 'node:fs';
import { encodeBackup, APP_ID, FORMAT_VERSION, DEMO_VERSION } from '../www/js/backup.js';
import { LIBRARY } from '../www/js/trades.js';
import { WAREHOUSE, vanId } from '../www/js/stock.js';
import { newTool } from '../www/js/tools.js';

const [, , out = 'demo.gjbackup', password = 'demo-2027'] = process.argv;
let seed = 20270102;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (l) => l[int(0, l.length - 1)];
const id = (() => { let n = 0; return () => `demo0000-0000-4000-8000-${String(++n).padStart(12, '0')}`; })();

const ME = 'demo-device';
const OLD = 'demo-old-phone';
const END = Date.parse('2027-01-02T09:00:00Z');
const DAYS = 3 * 365;
const engineers = ['Demo Aoife', 'Demo Brian', 'Demo Ciara', 'Demo Declan', 'Demo Emer'].map((name) => ({ id: id(), name }));
const events = [];
const log = (type, key, data, at, deviceId = ME) => events.push({ id: key, type, deviceId, at, data });

const start = new Date(END - DAYS * 864e5).toISOString();
const materials = LIBRARY.slice(0, 200).filter((_, i) => i % 4 === 0).map((l) => ({
  id: id(), name: l.name, sku: '', unit: l.unit || 'each', price: int(2, 90), chargeableDefault: true, trackStock: true,
  lowStock: 10, custom: {}, active: true, trades: [l.trade], updatedAt: start,
}));
for (const m of materials) log('material', `mat:${m.id}:${start}`, m, start);

// Stock: a delivery when the warehouse runs low, transfers to vans, and use on jobs.
const level = new Map();
const get = (m, l) => level.get(`${m.id}|${l}`) || 0;
const move = (m, delta, location, at, extra, deviceId = ME) => {
  level.set(`${m.id}|${location}`, get(m, location) + delta);
  const data = { id: id(), materialId: m.id, delta, location, jobId: null, note: '', transferId: null, requestId: null, by: 'Demo HQ', deviceId, at, ...extra };
  log('move', data.id, data, at, deviceId);
};
const towns = ['Ballydemo', 'Sampletown', 'Testbridge', 'Mockford', 'Exampleton'];
const customers = Array.from({ length: 60 }, (_, i) => {
  const at = new Date(Date.parse(start) + i * 864e5).toISOString();
  return { id: id(), name: `Demo Customer ${i + 1}`, phone: `01 555 0${String(100 + i)}`, email: `customer${i + 1}@example.com`, notes: '', clientId: 'sanidrain',
    sites: [{ id: id(), address: `${i + 1} Example Street\n${pick(towns)}`, contact: '', contactPhone: '', notes: '' }], updatedAt: at, updatedBy: 'Demo HQ' };
});
for (const c of customers) log('customer', `customer:${c.id}:${c.updatedAt}`, c, c.updatedAt);

const jobsums = [];
let ref = 0;
for (let day = 0; day < DAYS; day++) {
  const date = Date.parse(start) + day * 864e5;
  if ([0, 6].includes(new Date(date).getUTCDay())) continue;
  for (let j = 0; j < 2; j++) {
    const e = pick(engineers);
    const van = vanId(e.id);
    const c = pick(customers);
    const jobId = id();
    const no = `DEMO-${++ref}`;
    const at = (min) => new Date(date + (8 * 60 + j * 180 + min) * 60000).toISOString();
    for (let k = 0; k < 2; k++) {
      const m = pick(materials);
      const qty = int(1, 3);
      if (get(m, van) < qty) {
        if (get(m, WAREHOUSE) < 12) move(m, 60, WAREHOUSE, at(0), { reason: 'add', note: 'Demo delivery' });
        const transferId = id();
        move(m, -12, WAREHOUSE, at(1), { reason: 'transfer', transferId });
        move(m, 12, van, at(1), { reason: 'transfer', transferId });
      }
      move(m, -qty, van, at(90), { reason: 'job', jobId, note: no, by: e.name });
    }
    const sum = { id: jobId, ref: no, title: 'Job', stage: 'signed', customerName: c.name, site: c.sites[0].address.split('\n')[0], clientId: 'sanidrain', clientName: 'Sanidrain',
      engineerId: e.id, engineerName: e.name, startedAt: at(0), surveyedAt: at(20), signedAt: at(95), value: int(90, 900), contractId: '', updatedAt: at(95), updatedBy: e.name };
    jobsums.push(sum);
    for (const [stage, min] of [['survey', 0], ['surveyed', 20], ['job', 40]]) {
      const v = { ...sum, stage, surveyedAt: min < 20 ? null : sum.surveyedAt, signedAt: null, value: 0, updatedAt: at(min) };
      log('jobsum', `jobsum:${jobId}:${v.updatedAt}`, v, v.updatedAt);
    }
    log('jobsum', `jobsum:${jobId}:${sum.updatedAt}`, sum, sum.updatedAt);
  }
}
const tools = ['Demo jetter', 'Demo CCTV camera', 'Demo drain locator', 'Demo rods', 'Demo ladder'].map((name, i) => newTool({ id: id(), name, holder: vanId(engineers[i].id), updatedAt: start, updatedBy: 'Demo HQ' }));
for (const t of tools) log('tool', `tool:${t.id}:${start}`, t, start);
const reqAt = new Date(END - 36e5).toISOString();
const request = { id: id(), engineerId: engineers[2].id, engineerName: engineers[2].name, lines: [{ materialId: materials[0].id, name: materials[0].name, unit: materials[0].unit, qty: 4 }],
  note: 'Demo request', status: 'requested', createdAt: reqAt, updatedAt: reqAt };
log('request', `req:${request.id}:${reqAt}`, request, reqAt);

// The other device in the pretend folder still has an older version of the app.
const mine = events.slice();
events.length = 0;
for (let i = 0; i < 5; i++) move(materials[i], -1, vanId(engineers[2].id), new Date(END - (i + 1) * 864e5).toISOString(), { reason: 'job', jobId: id(), note: `DEMO-OLD-${i + 1}`, by: engineers[2].name }, OLD);
const oldDevice = { format: 1, app: APP_ID, deviceId: OLD, deviceName: 'Demo Ciara’s old phone', events: events.slice() };

const meta = {
  app: APP_ID, format: FORMAT_VERSION, appVersion: 'demo', createdAt: new Date(END).toISOString(), includesPhotos: true,
  demo: { deviceId: ME, deviceName: 'Demo device', oldDevice },
  stores: { events: mine, materials, customers, tools, jobsums, requests: [request] },
  kv: { setupDone: true, engineers, stockSettings: { mode: 'locations' }, syncSettings: { provider: 'folder', localFolder: 'Pretend demo folder', enabled: true }, syncSeeded: true, jobsumBackfill: start },
};
const bytes = await encodeBackup(meta, [], password, DEMO_VERSION);
writeFileSync(out, bytes);
console.log(`${out}: ${(bytes.length / 1048576).toFixed(1)} MB, ${mine.length} records, ${mine.filter((e) => e.type === 'move').length} stock changes, ${jobsums.length} jobs. Password: ${password}`);
