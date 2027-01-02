// The licensing key and the list of codes, encrypted on this device.
//
// vault   = { v, salt, iterations, iv, data }: the private key and a random list
//           key, encrypted (AES-256-GCM) with a key made from the password.
// history = { iv, data }: the list of codes, encrypted with the list key.
// Changing the password only re-encrypts the vault. A backup file is both
// parts exactly as stored, so it's no use without the password.
import { importSigningKey, readPrivateKey, newPrivateKey, publicHalf, toB64url, fromB64 } from './codes.js';

export const MIN_PASSWORD = 10;
const ITERATIONS = 600000;
const FILE_TYPE = 'licensing-grandjobsanidrain-backup';
const enc = (o) => new TextEncoder().encode(JSON.stringify(o));
const dec = (b) => JSON.parse(new TextDecoder().decode(b));
const random = (n) => crypto.getRandomValues(new Uint8Array(n));

async function passwordKey(password, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(key, obj) {
  const iv = random(12);
  return { iv: toB64url(iv), data: b64big(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc(obj)))) };
}
const open = async (key, box) => dec(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(box.iv) }, key, fromB64(box.data)));

// The list can grow past what String.fromCharCode(...bytes) takes in one go.
function b64big(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x3000) s += toB64url(bytes.subarray(i, i + 0x3000)); // 0x3000 is a multiple of 3
  return s;
}

async function sealVault(secret, password) {
  if (String(password).length < MIN_PASSWORD) throw new Error('short-password');
  const salt = random(16);
  return { v: 1, salt: toB64url(salt), iterations: ITERATIONS, ...await seal(await passwordKey(password, salt, ITERATIONS), secret) };
}
async function openVault(vault, password) {
  // Bounds stop a damaged file from hanging the app.
  if (vault?.v !== 1 || !(vault.iterations >= 100000 && vault.iterations <= 5000000)) throw new Error('bad-file');
  const key = await passwordKey(password, fromB64(vault.salt), vault.iterations);
  try { return await open(key, vault); } catch { throw new Error('wrong-password'); }
}

const listKey = (raw) => crypto.subtle.importKey('raw', fromB64(raw), 'AES-GCM', false, ['encrypt', 'decrypt']);

/** `store` is { get(name), set(entries), clear() }, see store.js. */
export function createVault(store, { publicJwk } = {}) {
  let session = null; // { sign, pub, list, history } while unlocked

  async function start(secret, history) {
    const list = await listKey(secret.list);
    session = { sign: await importSigningKey(secret.key), pub: publicHalf(secret.key), list, history: history ? await open(list, history) : [] };
  }
  const need = () => { if (!session) throw new Error('locked'); return session; };
  async function save(history) {
    const s = need();
    await store.set({ history: await seal(s.list, history) });
    s.history = history;
  }

  return {
    exists: async () => !!await store.get('vault'),
    unlocked: () => !!session,
    lock() { session = null; },
    signingKey: () => need().sign,
    history: () => [...need().history],

    publicKey: () => need().pub,

    /** First use: keep `key` (anything readPrivateKey takes) under `password`. No `key`: make a new one. */
    async create(key, password) {
      const secret = { key: key ? await readPrivateKey(key, publicJwk) : await newPrivateKey(), list: toB64url(random(32)) };
      const vault = await sealVault(secret, password);
      const history = await seal(await listKey(secret.list), []);
      await store.set({ vault, history });
      await start(secret, history);
    },
    async unlock(password) {
      await start(await openVault(await store.get('vault'), password), await store.get('history'));
    },
    async changePassword(oldPassword, newPassword) {
      const secret = await openVault(await store.get('vault'), oldPassword);
      await store.set({ vault: await sealVault(secret, newPassword) });
    },
    add: (entry) => save([entry, ...need().history]),
    remove: (code) => save(need().history.filter((e) => e.code !== code)),

    async backup() {
      return JSON.stringify({ type: FILE_TYPE, vault: await store.get('vault'), history: await store.get('history') });
    },
    /** Restore a backup file onto this device. Nothing is stored unless it opens. */
    async restore(text, password) {
      let file;
      try { file = JSON.parse(text); } catch { throw new Error('bad-file'); }
      if (file?.type !== FILE_TYPE || !file.vault || !file.history) throw new Error('bad-file');
      const secret = await openVault(file.vault, password);
      // Any sound key: it may be newer than the GrandJob key this app was built with.
      await readPrivateKey(secret.key, publicHalf(secret.key));
      await start(secret, file.history);
      try { await store.set({ vault: file.vault, history: file.history }); } catch (e) { session = null; throw e; }
    },
    async erase() { await store.clear(); session = null; },
  };
}

export const isBackup = (text) => { try { return JSON.parse(text)?.type === FILE_TYPE; } catch { return false; } };
