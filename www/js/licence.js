// Activation: the app only works on devices activated by Sanidrain.
//
// Each install makes a random Install ID. The owner turns that ID into an
// activation code with the private activation key (see the code maker tool),
// and the app checks the code's signature with the public key it carries.
// Codes are tied to one install, so a copied APK or code is no use elsewhere.
//
// Code format: SD1.<base64url JSON payload>.<base64url ECDSA P-256 signature>
// Payload: { i: install ID, n: person or device name, t: issued date, x?: expiry date, r?: 'hq' }
//
// HQ devices: a code with r: 'hq' makes the device an HQ device (approving
// requests, warehouse stock, the materials list, tool bookings).
// The Install ID of a new device is worked out from its own signing key (the
// key that signs its stock records), so an HQ code proves to every other device
// that records signed with that key come from HQ. One person can have several
// HQ devices (a phone and a PC): one code each, with the same name.
import { db } from './db.js';
import { LICENCE_PUBLIC_KEYS } from './licence-key.js';
import { makeDeviceKey } from './stock-sync.js';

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

const importKey = (jwk) => crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
let keysPromise = null;
/** The keys a code may be signed with: the app's own, or the one(s) given by a test. */
const publicKeys = (jwk) => {
  if (jwk) return Promise.all([jwk].flat().map(importKey));
  keysPromise ||= Promise.all(LICENCE_PUBLIC_KEYS.map(importKey));
  return keysPromise;
};

/**
 * Checks an activation code for this install.
 * Returns { ok: true, name, issued, expires } or { ok: false, reason }.
 */
export async function checkCode(code, installId, { now = new Date(), jwk, ignoreExpiry = false } = {}) {
  const ids = (Array.isArray(installId) ? installId : [installId]).filter(Boolean).map(normaliseId);
  const clean = String(code || '').replace(/\s+/g, '');
  const parts = clean.split('.');
  if (parts.length !== 3 || parts[0] !== 'SD1') return { ok: false, reason: 'That isn’t a GrandJob Sanidrain activation code. Paste the whole code.' };
  let payload;
  try {
    const sig = b64urlToBytes(parts[2]);
    const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    let valid = false;
    for (const key of await publicKeys(jwk)) valid ||= await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig, signed);
    if (!valid) return { ok: false, reason: 'This code isn’t valid. Ask for a new one.' };
    payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
  } catch {
    return { ok: false, reason: 'This code isn’t valid. Check it was copied in full.' };
  }
  if (!ids.includes(normaliseId(payload.i))) return { ok: false, reason: 'This code was made for a different device. Send this device’s Install ID to get its own code.' };
  if (!ignoreExpiry && payload.x && new Date(`${payload.x}T23:59:59`) < now) return { ok: false, reason: `This code expired on ${payload.x}. Ask for a new one.` };
  return { ok: true, name: String(payload.n || '').slice(0, 80), issued: payload.t || '', expires: payload.x || '', hq: payload.r === 'hq', for: normaliseId(payload.i) };
}

/** The Install ID that belongs to a signing key: 10 characters from a hash of it. */
export async function keyInstallId(jwk) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${jwk.x}.${jwk.y}`)));
  let bits = 0;
  let acc = 0;
  let out = '';
  for (const b of h) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5 && out.length < 10) { out += ALPHABET[(acc >> (bits - 5)) & 31]; bits -= 5; }
    if (out.length >= 10) break;
  }
  return `${out.slice(0, 5)}-${out.slice(5)}`;
}

/** Is `code` a valid HQ code for the device whose signing key is `jwk`? Returns {name} or null. */
export async function hqFromCode(code, jwk, opts = {}) {
  if (!code || !jwk) return null;
  const r = await checkCode(code, await keyInstallId(jwk), { ...opts, ignoreExpiry: true });
  return r.ok && r.hq ? { name: r.name, issued: r.issued } : null;
}

// ---- this device -----------------------------------------------------------

/** This device's signing key (made once; the private half can't be read out). */
export async function deviceKey() {
  let k = await db.get('syncKey');
  if (!k?.privateKey || !k?.publicJwk) { k = await makeDeviceKey(); await db.set('syncKey', k); }
  return k;
}

/** The ID an HQ code must be made for (tied to this device's signing key). */
export async function hqInstallId() { return keyInstallId((await deviceKey()).publicJwk); }

/** New devices: worked out from the signing key. Devices from before keep their random ID. */
export async function installId() {
  let id = await db.get('installId');
  if (!id) { id = await hqInstallId(); await db.set('installId', id); }
  return id;
}

const acceptedIds = async () => [await installId(), await hqInstallId()];

let state = null; // cached result for this session

/** Whether this device is activated (checked once per app start). */
export async function licence() {
  if (state) return state;
  const code = await db.get('licence');
  const res = code ? await checkCode(code, await acceptedIds()) : { ok: false };
  // HQ only counts when the code is tied to this device's signing key.
  if (res.ok) state = { ...res, hq: res.hq && res.for === normaliseId(await hqInstallId()), code };
  return res.ok ? state : res;
}

export async function activate(code) {
  let res = await checkCode(code, await acceptedIds());
  if (!res.ok) return res;
  res = { ...res, hq: res.hq && res.for === normaliseId(await hqInstallId()) };
  const clean = String(code).replace(/\s+/g, '');
  await db.set('licence', clean);
  state = { ...res, code: clean };
  return state;
}
