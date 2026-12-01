import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCode, newInstallId, normaliseId } from '../www/js/licence.js';
import { LICENCE_PUBLIC_KEY } from '../www/js/licence-key.js';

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

test('the app carries only a public key', () => {
  assert.deepEqual(Object.keys(LICENCE_PUBLIC_KEY).sort(), ['crv', 'kty', 'x', 'y']);
});
