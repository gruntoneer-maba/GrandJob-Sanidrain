// 6-digit admin PIN: stored only as a salted PBKDF2 hash, with a lockout
// after repeated wrong tries. Admin mode stays unlocked for a few minutes.

const ITERATIONS = 120000;
const MAX_TRIES = 5;
const LOCK_MS = 60 * 1000;
export const UNLOCK_MS = 5 * 60 * 1000;

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (s) => new Uint8Array(s.match(/../g).map((x) => parseInt(x, 16)));

export const isValidPin = (pin) => /^\d{6}$/.test(String(pin));

export async function hashPin(pin, saltHex) {
  const salt = saltHex ? unhex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, key, 256);
  return { salt: hex(salt), hash: hex(bits) };
}

/** Pure PIN check against a stored record; returns {ok, record} with updated try counters. */
export async function checkPin(pin, record, nowMs = Date.now()) {
  const r = { fails: 0, lockedUntil: 0, ...record };
  if (r.lockedUntil && nowMs < r.lockedUntil) {
    return { ok: false, locked: true, waitSeconds: Math.ceil((r.lockedUntil - nowMs) / 1000), record: r };
  }
  const { hash } = await hashPin(pin, r.salt);
  if (hash === r.hash) return { ok: true, record: { ...r, fails: 0, lockedUntil: 0 } };
  const fails = (r.fails || 0) + 1;
  const locked = fails >= MAX_TRIES;
  return {
    ok: false,
    locked,
    triesLeft: locked ? 0 : MAX_TRIES - fails,
    waitSeconds: locked ? LOCK_MS / 1000 : 0,
    record: { ...r, fails: locked ? 0 : fails, lockedUntil: locked ? nowMs + LOCK_MS : 0 },
  };
}
