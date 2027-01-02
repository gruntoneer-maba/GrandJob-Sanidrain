// Encryption for reports waiting for HQ review (no storage or screens here).
//
// Each HQ device makes a reading key. The private half never leaves the device;
// the public half goes in its sync file, signed with the device's own key. A
// report is encrypted once with a fresh key of its own (AES-256-GCM), and that
// key is then locked separately for each HQ device (ECDH P-256, HKDF-SHA256,
// AES-256-GCM). Only those HQ devices can open it. The report inside is still
// signed by the engineer's device, so HQ can tell who made it.
import { REVIEW_FORMAT, KINDS, reviewId } from './review.js';
import { canonical, signEvent, verifyEvent } from './stock-sync.js';

export const SEALED_FORMAT = REVIEW_FORMAT + 1;
const APP = 'grandjob-sanidrain';
const MAX_SEALED = 60 * 1024 * 1024;
const ECDH = { name: 'ECDH', namedCurve: 'P-256' };
const str = (v, max = 300) => typeof v === 'string' && v.length > 0 && v.length <= max;
const obj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const enc = (s) => new TextEncoder().encode(s);
const random = (n) => crypto.getRandomValues(new Uint8Array(n));

export function bytesToB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function b64ToBytes(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// ---------------------------------------------------------------- HQ reading keys

const publicPart = (k) => ({ kty: 'EC', crv: 'P-256', x: k.x, y: k.y });
const goodJwk = (k) => obj(k) && k.kty === 'EC' && k.crv === 'P-256' && str(k.x, 100) && str(k.y, 100);

/** A new reading key. The private half can be used here but never read out. */
export async function makeReviewKey() {
  const k = await crypto.subtle.generateKey(ECDH, false, ['deriveBits']);
  return { privateKey: k.privateKey, publicJwk: publicPart(await crypto.subtle.exportKey('jwk', k.publicKey)), at: new Date().toISOString() };
}

/** The public half, signed with the device's own key, as it goes in its sync file. */
export const reviewKeyRecord = (reviewKey, deviceId, signingKey) => signEvent({ type: 'reviewkey', deviceId, at: reviewKey.at, data: { jwk: reviewKey.publicJwk } }, signingKey);

/** Is this really `deviceId`'s reading key, signed with the key we know it by? */
export async function checkReviewKey(rec, deviceId, jwk) {
  return obj(rec) && rec.type === 'reviewkey' && rec.deviceId === deviceId && str(rec.at, 40) && obj(rec.data) && goodJwk(rec.data.jwk)
    && !!jwk && verifyEvent(rec, jwk);
}

/** Names one device's reading key, so a report says who can already open it. */
export const readerTag = (reader) => `${reader.id}:${reader.jwk.x}`;

// ---------------------------------------------------------------- locking a report's key for one HQ device

async function wrappingKey(privateKey, jwk, keyId, tag) {
  const pub = await crypto.subtle.importKey('jwk', publicPart(jwk), ECDH, false, []);
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, privateKey, 256);
  const base = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc(`${APP} review key|${keyId}|${tag}`) },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Lock a report's key so only `reader` ({id, jwk}) can use it. */
export async function wrapKey(key, keyId, reader) {
  const once = await crypto.subtle.generateKey(ECDH, false, ['deriveBits']);
  const iv = random(12);
  const k = await wrappingKey(once.privateKey, reader.jwk, keyId, readerTag(reader));
  return {
    tag: readerTag(reader), epk: publicPart(await crypto.subtle.exportKey('jwk', once.publicKey)), iv: bytesToB64(iv),
    key: bytesToB64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, b64ToBytes(key)))),
  };
}

/** Open a locked key with this device's reading key. Null if it wasn't locked for it. */
export async function unwrapKey(wrap, keyId, reviewKey, deviceId) {
  if (!obj(wrap) || !reviewKey || !goodJwk(wrap.epk) || !str(wrap.iv, 40) || !str(wrap.key, 200)) return null;
  const tag = readerTag({ id: deviceId, jwk: reviewKey.publicJwk });
  if (wrap.tag !== tag) return null;
  try {
    const k = await wrappingKey(reviewKey.privateKey, wrap.epk, keyId, tag);
    return bytesToB64(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(wrap.iv) }, k, b64ToBytes(wrap.key))));
  } catch { return null; }
}

// ---------------------------------------------------------------- the report

// Photos go in as plain bytes, so the encrypted file is no bigger than the old one.
function pack(pkg) {
  const files = pkg.blobs.map((b) => b64ToBytes(b.data));
  const json = enc(JSON.stringify({ ...pkg, blobs: pkg.blobs.map((b, i) => ({ ...b, data: files[i].length })) }));
  const out = new Uint8Array(4 + json.length + files.reduce((n, f) => n + f.length, 0));
  new DataView(out.buffer).setUint32(0, json.length);
  out.set(json, 4);
  let pos = 4 + json.length;
  for (const f of files) { out.set(f, pos); pos += f.length; }
  return out;
}
function unpack(bytes) {
  const end = 4 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(0);
  const pkg = JSON.parse(new TextDecoder().decode(bytes.subarray(4, end)));
  let pos = end;
  pkg.blobs = pkg.blobs.map((b) => {
    const data = bytesToB64(bytes.subarray(pos, pos + b.data));
    pos += b.data;
    return { ...b, data };
  });
  return pkg;
}

const head = (e) => ({ app: APP, format: SEALED_FORMAT, type: 'review-sealed', id: e.id, jobId: e.jobId, kind: e.kind, sentAt: e.sentAt, keyId: e.keyId });
const aad = (e) => enc(canonical(head(e)));
const aes = (key, use) => crypto.subtle.importKey('raw', b64ToBytes(key), 'AES-GCM', false, [use]);

/** Encrypt a signed package for these HQ devices. Returns the file's text and the key, so it can be passed to HQ devices added later. */
export async function sealPackage(pkg, readers) {
  if (!readers.length) throw new Error('No HQ device can read reports yet.');
  const key = bytesToB64(random(32));
  const e = head({ ...pkg, keyId: bytesToB64(random(12)) });
  const iv = random(12);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(e) }, await aes(key, 'encrypt'), pack(pkg)));
  const to = [];
  for (const r of readers) to.push(await wrapKey(key, e.keyId, r));
  const text = JSON.stringify({ ...e, to, iv: bytesToB64(iv), data: bytesToB64(data) });
  if (text.length > MAX_SEALED) throw new Error('A report is too large to send to HQ. Remove some photos from it.');
  return { text, entry: { id: e.id, keyId: e.keyId, sentAt: e.sentAt, key, to: to.map((w) => w.tag) } };
}

/** Read the outside of an encrypted report, or a "done" marker. Null if it's neither. */
export function readSealed(text) {
  if (typeof text !== 'string' || text.length > MAX_SEALED) return null;
  let e;
  try { e = JSON.parse(text); } catch { return null; }
  if (!obj(e) || e.app !== APP || !KINDS.includes(e.kind) || !str(e.jobId) || e.id !== reviewId(e.jobId, e.kind)) return null;
  if (e.done) return { ...e, done: true };
  if (e.type !== 'review-sealed' || e.format !== SEALED_FORMAT || !str(e.keyId, 40) || !str(e.sentAt, 40) || !str(e.iv, 40) || typeof e.data !== 'string' || !Array.isArray(e.to) || e.to.length > 200) return null;
  return e;
}

/** Decrypt. Null when the key is wrong or the file was changed. */
export async function openSealed(e, key) {
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(e.iv), additionalData: aad(e) }, await aes(key, 'decrypt'), b64ToBytes(e.data));
    const pkg = unpack(new Uint8Array(plain));
    return pkg.id === e.id && pkg.sentAt === e.sentAt ? pkg : null;
  } catch { return null; }
}
