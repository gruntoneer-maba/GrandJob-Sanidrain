// Making activation codes for GrandJob Sanidrain.
//
// Code format (checked by GrandJob in www/js/licence.js):
//   SD1.<base64url JSON payload>.<base64url ECDSA P-256 signature>
//   payload { i: install ID, n: name, t: issued date, x?: expiry date, r?: 'hq' }
import { LICENCE_PUBLIC_KEYS } from './licence-key.js';

const ALG = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGN = { name: 'ECDSA', hash: 'SHA-256' };
const ID = /^[0-9A-HJKMNP-TV-Z]{10}$/;

export const toB64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const fromB64 = (s) => Uint8Array.from(atob(s.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/**
 * The Install ID in some pasted text ("Install ID: AB1CD-EFG2H", the ID alone,
 * or the ID typed without its dash). Returns 'AB1CD-EFG2H' or null.
 */
export function parseInstallId(text) {
  const s = String(text || '').trim();
  const clean = (v) => v.toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
  const labelled = s.match(/\bID\b\s*[:=]?\s*([0-9a-z]{5}[\s-]?[0-9a-z]{5})(?![0-9a-z])/i);
  const v = clean(labelled ? labelled[1] : s);
  return ID.test(v) ? `${v.slice(0, 5)}-${v.slice(5)}` : null;
}

/** Today (or `d`) as YYYY-MM-DD in local time. */
export const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Reads a private key given as a JWK (object or JSON text), PEM or raw PKCS#8.
 * Returns a plain private JWK, or throws Error('not-a-key' | 'wrong-key').
 * Only a key that GrandJob trusts (or `trusted`) is accepted.
 */
export async function readPrivateKey(input, trusted = LICENCE_PUBLIC_KEYS) {
  let jwk;
  try {
    let v = input;
    if (typeof v === 'string') v = v.trim().startsWith('{') ? JSON.parse(v) : fromB64(v.replace(/-----[^-]+-----/g, ''));
    if (v instanceof Uint8Array || v instanceof ArrayBuffer) {
      v = await crypto.subtle.exportKey('jwk', await crypto.subtle.importKey('pkcs8', v, ALG, true, ['sign']));
    }
    if (!v?.d) throw new Error();
    jwk = { kty: 'EC', crv: 'P-256', x: v.x, y: v.y, d: v.d };
    await importSigningKey(jwk);
  } catch { throw new Error('not-a-key'); }
  const publicJwk = [trusted].flat().find((k) => k.x === jwk.x && k.y === jwk.y);
  if (!publicJwk) throw new Error('wrong-key');
  // Prove the private half really belongs to that public half.
  if (!await signs(await importSigningKey(jwk), publicJwk)) throw new Error('wrong-key');
  return jwk;
}

/** A brand new licensing key, as a private JWK. */
export async function newPrivateKey() {
  const k = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
  const { x, y, d } = await crypto.subtle.exportKey('jwk', k.privateKey);
  return { kty: 'EC', crv: 'P-256', x, y, d };
}

/** The public half only: safe to send to anyone. */
export const publicHalf = ({ x, y }) => ({ kty: 'EC', crv: 'P-256', x, y });
export const publicKeyText = ({ x, y }) => `GJKEY1.${x}.${y}`;
/** Does this copy of the app know GrandJob accepts this key? */
export const grandJobKnows = ({ x, y }) => LICENCE_PUBLIC_KEYS.some((k) => k.x === x && k.y === y);

/** A signing key that can't be read back out of the browser. */
export const importSigningKey = (jwk) => crypto.subtle.importKey('jwk', jwk, ALG, false, ['sign']);

const verify = async (publicJwk, sig, data) => crypto.subtle.verify(SIGN, await crypto.subtle.importKey('jwk', publicJwk, ALG, false, ['verify']), sig, data);

async function signs(key, publicJwk) {
  const data = crypto.getRandomValues(new Uint8Array(32));
  return verify(publicJwk, await crypto.subtle.sign(SIGN, key, data), data);
}

/**
 * Makes an activation code and checks it with the matching public key.
 * Throws Error('bad-id' | 'no-name' | 'bad-expiry' | 'wrong-key').
 */
export async function makeCode(key, { id, name, hq = false, expires = '' }, { today = localDate(), publicJwk }) {
  const i = parseInstallId(id);
  if (!i) throw new Error('bad-id');
  const n = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  if (!n) throw new Error('no-name');
  if (expires && (!/^\d{4}-\d{2}-\d{2}$/.test(expires) || expires < today)) throw new Error('bad-expiry');
  const payload = { i, n, t: today, ...(expires ? { x: expires } : {}), ...(hq ? { r: 'hq' } : {}) };
  const head = `SD1.${toB64url(new TextEncoder().encode(JSON.stringify(payload)))}`;
  const data = new TextEncoder().encode(head);
  const sig = new Uint8Array(await crypto.subtle.sign(SIGN, key, data));
  if (!await verify(publicJwk, sig, data)) throw new Error('wrong-key');
  return { code: `${head}.${toB64url(sig)}`, id: i, name: n, issued: today, expires, hq: !!hq };
}
