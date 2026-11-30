// Admin mode: unlocked with the 6-digit PIN, stays open for a few minutes.
import { db } from './db.js';
import { checkPin, hashPin, UNLOCK_MS } from './pin.js';
import { pinPad } from './ui.js';

let unlockedUntil = 0;
export const isAdminUnlocked = () => Date.now() < unlockedUntil;
export const lockAdmin = () => { unlockedUntil = 0; };

export async function verifyPinEntry(pin) {
  const rec = await db.get('pin');
  if (!rec) return { ok: true };
  const r = await checkPin(pin, rec);
  await db.set('pin', r.record);
  if (r.ok) return { ok: true };
  if (r.locked) return { ok: false, message: `Too many wrong tries. Wait ${r.waitSeconds} seconds.` };
  return { ok: false, message: `Wrong PIN. ${r.triesLeft} ${r.triesLeft === 1 ? 'try' : 'tries'} left.` };
}

/** Ask for the admin PIN unless admin mode is already open. */
export async function requireAdmin(reason = 'Enter the admin PIN to continue.') {
  if (isAdminUnlocked()) { unlockedUntil = Date.now() + UNLOCK_MS; return true; }
  if (!(await db.get('pin'))) return true;
  const ok = await pinPad({ title: 'Admin PIN', text: reason, check: verifyPinEntry });
  if (ok) unlockedUntil = Date.now() + UNLOCK_MS;
  return ok;
}

export async function savePin(pin) {
  await db.set('pin', { ...(await hashPin(pin)), fails: 0, lockedUntil: 0 });
}

/** Two-step "enter new PIN / confirm" flow. Resolves the PIN or null. */
export async function chooseNewPin(title = 'Choose an admin PIN') {
  let first = null;
  const ok1 = await pinPad({
    title,
    text: 'Six digits. Needed to change company settings, materials and backups.',
    check: async (p) => {
      if (/^(\d)\1{5}$/.test(p) || p === '123456' || p === '654321') return { ok: false, message: 'Too easy to guess. Choose another.' };
      first = p;
      return { ok: true };
    },
  });
  if (!ok1) return null;
  const ok2 = await pinPad({ title: 'Enter it again', text: 'Confirm your new admin PIN.', check: async (p) => (p === first ? { ok: true } : { ok: false, message: 'That didn’t match. Try again.' }) });
  return ok2 ? first : null;
}
