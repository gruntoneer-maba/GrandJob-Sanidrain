// Small key/value store (IndexedDB). Everything secret in it is already encrypted.
let opening = null;
const database = () => (opening ||= new Promise((resolve, reject) => {
  const r = indexedDB.open('licensing', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => { opening = null; reject(r.error); };
}));

async function run(mode, fn) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode);
    const req = fn(tx.objectStore('kv'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const store = {
  get: (name) => run('readonly', (s) => s.get(name)),
  /** All entries are written together or not at all. */
  set: (entries) => run('readwrite', (s) => { for (const [k, v] of Object.entries(entries)) s.put(v, k); }),
  clear: () => run('readwrite', (s) => s.clear()),
};
