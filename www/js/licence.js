// Activation: the app only works on devices activated by Sanidrain.
//
// Each install makes a random Install ID. The owner turns that ID into an
// activation code with the private activation key (see the code maker tool),
// and the app checks the code's signature with the public key it carries.
// Codes are tied to one install, so a copied APK or code is no use elsewhere.
//
// Code format: SD1.<base64url JSON payload>.<base64url ECDSA P-256 signature>
// Payload: { i: install ID, n: engineer or device name, t: issued date, x?: expiry date }
import { db } from './db.js';
import { LICENCE_PUBLIC_KEY } from './licence-key.js';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O, U

export function newInstallId() {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  const s = [...bytes].map((b) => ALPHABET[b & 31]).join('');
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}

/** Upper case, no spaces or dashes, and the look-alike letters mapped. */
export function normaliseId(id) {
  return String(id || '').toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
}

const b64urlToBytes = (s) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

let keyPromise = null;
const publicKey = (jwk) => {
  if (jwk) return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  keyPromise ||= crypto.subtle.importKey('jwk', LICENCE_PUBLIC_KEY, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  return keyPromise;
};

/**
 * Checks an activation code for this install.
 * Returns { ok: true, name, issued, expires } or { ok: false, reason }.
 */
export async function checkCode(code, installId, { now = new Date(), jwk } = {}) {
  const clean = String(code || '').replace(/\s+/g, '');
  const parts = clean.split('.');
  if (parts.length !== 3 || parts[0] !== 'SD1') return { ok: false, reason: 'That isn’t a GrandJob Sanidrain activation code. Paste the whole code.' };
  let payload;
  try {
    const valid = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await publicKey(jwk),
      b64urlToBytes(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    if (!valid) return { ok: false, reason: 'This code isn’t valid. Ask for a new one.' };
    payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
  } catch {
    return { ok: false, reason: 'This code isn’t valid. Check it was copied in full.' };
  }
  if (normaliseId(payload.i) !== normaliseId(installId)) return { ok: false, reason: 'This code was made for a different device. Send this device’s Install ID to get its own code.' };
  if (payload.x && new Date(`${payload.x}T23:59:59`) < now) return { ok: false, reason: `This code expired on ${payload.x}. Ask for a new one.` };
  return { ok: true, name: String(payload.n || ''), issued: payload.t || '', expires: payload.x || '' };
}

// ---- this device -----------------------------------------------------------

export async function installId() {
  let id = await db.get('installId');
  if (!id) { id = newInstallId(); await db.set('installId', id); }
  return id;
}

let state = null; // cached result for this session

/** Whether this device is activated (checked once per app start). */
export async function licence() {
  if (state) return state;
  const code = await db.get('licence');
  const res = code ? await checkCode(code, await installId()) : { ok: false };
  if (res.ok) state = { ...res, code };
  return res.ok ? state : res;
}

export async function activate(code) {
  const res = await checkCode(code, await installId());
  if (!res.ok) return res;
  const clean = String(code).replace(/\s+/g, '');
  await db.set('licence', clean);
  state = { ...res, code: clean };
  return state;
}
