import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCode, newInstallId, normaliseId } from '../www/js/licence.js';
import { LICENCE_PUBLIC_KEYS } from '../www/js/licence-key.js';

const b64url = (bytes) => Buffer.from(bytes).toString('base64url');

async function keys() {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return { priv: k.privateKey, jwk: await crypto.subtle.exportKey('jwk', k.publicKey) };
}
async function makeCode(priv, payload) {
  const head = `SD1.${b64url(new TextEncoder().encode(JSON.stringify(payload)))}`;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, priv, new TextEncoder().encode(head));
  return `${head}.${b64url(new Uint8Array(sig))}`;
}

test('install IDs are 10 readable characters', () => {
  const id = newInstallId();
  assert.match(id, /^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
  assert.equal(normaliseId(' ab1cd-efg2h '), 'AB1CDEFG2H');
  assert.equal(normaliseId('OIL'), '011');
});

test('a code signed for this install activates it', async () => {
  const { priv, jwk } = await keys();
  const code = await makeCode(priv, { i: 'ABCDE-FGH12', n: 'Van 3', t: '2026-12-01' });
  const r = await checkCode(code, 'abcdefgh12', { jwk });
  assert.equal(r.ok, true);
  assert.equal(r.name, 'Van 3');
  // pasted with line breaks and spaces
  assert.equal((await checkCode(`  ${code.slice(0, 40)}\n${code.slice(40)} `, 'ABCDE-FGH12', { jwk })).ok, true);
});

test('codes for another device, expired, tampered or self-signed are refused', async () => {
  const { priv, jwk } = await keys();
  const code = await makeCode(priv, { i: 'ABCDE-FGH12', n: 'Van 3', t: '2026-12-01', x: '2027-01-31' });
  assert.match((await checkCode(code, 'ZZZZZ-ZZZZZ', { jwk })).reason, /different device/);
  assert.match((await checkCode(code, 'ABCDE-FGH12', { jwk, now: new Date('2027-02-01T09:00:00') })).reason, /expired/);
  assert.equal((await checkCode(code, 'ABCDE-FGH12', { jwk, now: new Date('2027-01-31T12:00:00') })).ok, true);
  const [v, p, s] = code.split('.');
  const forged = `${v}.${b64url(new TextEncoder().encode(JSON.stringify({ i: 'ZZZZZ-ZZZZZ', n: 'x' })))}.${s}`;
  assert.equal((await checkCode(forged, 'ZZZZZ-ZZZZZ', { jwk })).ok, false);
  assert.equal((await checkCode('hello', 'ABCDE-FGH12', { jwk })).ok, false);
  assert.equal((await checkCode(`${v}.${p}.AAAA`, 'ABCDE-FGH12', { jwk })).ok, false);
  // a code from someone else's key is refused by the real app key
  assert.equal((await checkCode(code, 'ABCDE-FGH12')).ok, false);
});

test('the app carries only public keys, all usable, and keeps the first one', async () => {
  for (const k of LICENCE_PUBLIC_KEYS) {
    assert.deepEqual(Object.keys(k).sort(), ['crv', 'kty', 'x', 'y']);
    await crypto.subtle.importKey('jwk', k, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  }
  assert.equal(LICENCE_PUBLIC_KEYS[0].x, 'rSYt5Ob-W-bODLrltw1Bhrpnjm11h12sMPB-cOpBrmM', 'removing it locks out devices activated in 2026');
});

test('codes from the old key and the new key both work, others don’t', async () => {
  const [old, fresh, other] = [await keys(), await keys(), await keys()];
  const jwk = [old.jwk, fresh.jwk];
  const p = { i: 'ABCDE-FGH12', n: 'Van 3', t: '2027-01-02' };
  for (const k of [old, fresh]) assert.equal((await checkCode(await makeCode(k.priv, p), p.i, { jwk })).ok, true);
  assert.equal((await checkCode(await makeCode(other.priv, p), p.i, { jwk })).ok, false);
});

test('HQ codes: tied to the device signing key, one person on several devices', async () => {
  const { keyInstallId, hqFromCode } = await import('../www/js/licence.js');
  const { makeDeviceKey } = await import('../www/js/stock-sync.js');
  const { priv, jwk } = await keys();
  const phone = await makeDeviceKey();
  const pc = await makeDeviceKey();
  const phoneId = await keyInstallId(phone.publicJwk);
  assert.match(phoneId, /^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
  assert.equal(phoneId, await keyInstallId(phone.publicJwk), 'same key, same ID');
  assert.notEqual(phoneId, await keyInstallId(pc.publicJwk));
  const name = 'Mary – Operations director';
  const phoneCode = await makeCode(priv, { i: phoneId, n: name, t: '2026-12-01', r: 'hq' });
  const pcCode = await makeCode(priv, { i: await keyInstallId(pc.publicJwk), n: name, t: '2026-12-01', r: 'hq', x: '2026-12-02' });
  assert.deepEqual(await hqFromCode(phoneCode, phone.publicJwk, { jwk }), { name, issued: '2026-12-01' });
  assert.equal((await hqFromCode(pcCode, pc.publicJwk, { jwk, now: new Date('2027-06-01') }))?.name, name, 'HQ records stay valid after the code expires');
  assert.equal(await hqFromCode(phoneCode, pc.publicJwk, { jwk }), null, 'a copied HQ code does nothing for another key');
  const plain = await makeCode(priv, { i: phoneId, n: 'John', t: '2026-12-01' });
  assert.equal(await hqFromCode(plain, phone.publicJwk, { jwk }), null);
  const r = await checkCode(phoneCode, ['OLD00-RANDM', phoneId], { jwk });
  assert.ok(r.ok && r.hq && r.for === normaliseId(phoneId));
});
