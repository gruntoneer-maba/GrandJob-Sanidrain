// Demo mode: made-up data to try things out on, in a database of its own.
//
// Opening a demo backup never touches the real database. The demo has no
// sign-ins or email settings, and its "shared folder" is pretend (kept inside the
// demo database), so nothing in it can reach the real folder or other devices.
import { db, isDemo, setDemo, fillDemo } from './db.js';
import { h, toast, ask } from './ui.js';
import { computeStock } from './stock.js';

const FOLDER = 'demoFolder';
// Copied in so the demo opens activated, with the same HQ role. Nothing else is.
const FROM_DEVICE = ['licence', 'installId', 'syncKey'];

/** Open a demo backup (see scripts/make-demo.mjs). Real data stays as it is. */
export async function startDemo(meta) {
  const { oldDevice, deviceId, deviceName } = meta.demo;
  const kv = { ...meta.kv, deviceId, deviceName };
  for (const k of FROM_DEVICE) { const v = await db.get(k); if (v !== undefined) kv[k] = v; }
  const text = JSON.stringify({ ...oldDevice, updatedAt: new Date().toISOString() });
  kv[FOLDER] = { [`${oldDevice.deviceId}.gjsync.json`]: { text, modified: 1 } };
  const s = meta.stores;
  const movements = s.events.filter((e) => e.type === 'move').map((e) => e.data);
  const levels = computeStock(movements);
  const materials = s.materials.map((m) => ({ ...m, stock: levels.get(m.id)?.total || 0 }));
  await fillDemo({ ...s, materials, movements }, kv);
  setDemo(true);
}

/** The pretend shared folder. */
export const demoAdapter = {
  async list() { return Object.entries((await db.get(FOLDER)) || {}).map(([name, f]) => ({ name, modified: String(f.modified) })); },
  async read(f) { return (await db.get(FOLDER))[f.name].text; },
  async write(name, text) {
    const all = (await db.get(FOLDER)) || {};
    all[name] = { text, modified: (all[name]?.modified || 0) + 1 };
    await db.set(FOLDER, all);
  },
};

const oldFile = async () => Object.entries((await db.get(FOLDER)) || {}).find(([name, f]) => name.startsWith('demo-old') && !JSON.parse(f.text).parts);

/** The strip at the top of every screen while the demo is open. */
export async function demoBanner() {
  if (!isDemo()) return;
  const el = document.createElement('div');
  el.id = 'demoBar';
  el.className = 'sync waiting';
  document.body.prepend(el);
  const draw = async () => {
    const old = await oldFile();
    el.innerHTML = `<span><strong>Demo</strong> · made-up data. Your real data is safe and isn’t syncing.</span>
      ${old ? `<button id="demoUpdate">Pretend ${h(JSON.parse(old[1].text).deviceName)} was updated</button>` : ''}<button id="demoLeave">Leave demo</button>`;
    el.querySelector('#demoUpdate')?.addEventListener('click', async () => {
      const [name, f] = old;
      await demoAdapter.write(name, JSON.stringify({ ...JSON.parse(f.text), parts: [], updatedAt: new Date().toISOString() }));
      await draw();
      toast('Done. Now tap Sync now to see the file split.', 6000);
    });
    el.querySelector('#demoLeave').addEventListener('click', async () => {
      if (!(await ask({ title: 'Leave the demo?', text: 'The demo data is removed and your real data opens again.', ok: 'Leave demo' }))) return;
      setDemo(false);
      location.hash = '#/';
      location.reload();
    });
  };
  await draw();
}
