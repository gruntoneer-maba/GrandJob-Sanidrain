import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// The real check GrandJob runs when an engineer pastes a code.
import { checkCode, hqFromCode, keyInstallId } from '../../www/js/licence.js';
import { makeDeviceKey } from '../../www/js/stock-sync.js';
import { makeCode, parseInstallId, readPrivateKey, importSigningKey, publicKeyText, grandJobKnows } from '../www/js/codes.js';
import { createVault, isBackup } from '../www/js/vault.js';
import { TEXT } from '../www/js/i18n.js';

async function pair() {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const { x, y, kty, crv } = await crypto.subtle.exportKey('jwk', k.publicKey);
  return { jwk: await crypto.subtle.exportKey('jwk', k.privateKey), pub: { kty, crv, x, y }, key: k.privateKey };
}
const memory = () => { const m = new Map(); return { get: async (k) => m.get(k), set: async (e) => { for (const [k, v] of Object.entries(e)) m.set(k, v); }, clear: async () => m.clear(), m }; };
const PW = 'correct horse battery';

test('it signs for the same public key GrandJob trusts', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.equal(read('../www/js/licence-key.js'), read('../../www/js/licence-key.js'));
});

test('GrandJob accepts the codes, with name, expiry and HQ', async () => {
  const { jwk, pub } = await pair();
  const key = await importSigningKey(jwk);
  const o = { today: '2026-12-28', publicJwk: pub };
  const plain = await makeCode(key, { id: 'Install ID: abcde-fgh12', name: '  Seán  Ó Brien ' }, o);
  const r = await checkCode(plain.code, 'ABCDE-FGH12', { jwk: pub });
  assert.deepEqual([r.ok, r.name, r.hq, r.expires, r.issued], [true, 'Seán Ó Brien', false, '', '2026-12-28']);
  assert.equal((await checkCode(plain.code, 'ZZZZZ-ZZZZZ', { jwk: pub })).ok, false);

  const dated = await makeCode(key, { id: 'ABCDE-FGH12', name: 'Van 3', expires: '2027-01-31' }, o);
  assert.equal((await checkCode(dated.code, 'ABCDE-FGH12', { jwk: pub, now: new Date('2027-01-31T12:00') })).ok, true);
  assert.match((await checkCode(dated.code, 'ABCDE-FGH12', { jwk: pub, now: new Date('2027-02-01T12:00') })).reason, /expired/);

  const device = await makeDeviceKey();
  const hq = await makeCode(key, { id: await keyInstallId(device.publicJwk), name: 'Mary', hq: true }, o);
  assert.equal((await hqFromCode(hq.code, device.publicJwk, { jwk: pub })).name, 'Mary');
});

test('bad details are refused', async () => {
  const { key, pub } = await pair();
  const o = { today: '2026-12-28', publicJwk: pub };
  await assert.rejects(makeCode(key, { id: 'ABC', name: 'x' }, o), /bad-id/);
  await assert.rejects(makeCode(key, { id: 'ABCDE-FGH12', name: ' ' }, o), /no-name/);
  await assert.rejects(makeCode(key, { id: 'ABCDE-FGH12', name: 'x', expires: '2026-12-27' }, o), /bad-expiry/);
  await assert.rejects(makeCode((await pair()).key, { id: 'ABCDE-FGH12', name: 'x' }, o), /wrong-key/);
});

test('Install IDs are found in what engineers paste', () => {
  assert.equal(parseInstallId('GrandJob Sanidrain activation request\nInstall ID: AB1CD-EFG2H'), 'AB1CD-EFG2H');
  assert.equal(parseInstallId('ab1cdefg2h'), 'AB1CD-EFG2H');
  assert.equal(parseInstallId('HQ ID AB1CD EFG2H thanks'), 'AB1CD-EFG2H');
  assert.equal(parseInstallId('OIL00-AAAAA'), '01100-AAAAA');
  for (const bad of ['', 'hello', 'UUUUU-UUUUU', 'AB1CD-EFG2', 'Install ID: AB1CD-EFG2HJ']) assert.equal(parseInstallId(bad), null, bad);
});

test('keys: JWK, PEM and raw PKCS#8 are read, any other key is refused', async () => {
  const { jwk, key, pub } = await pair();
  const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', key));
  const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(der).toString('base64').match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----`;
  for (const form of [jwk, JSON.stringify(jwk), pem, der]) assert.equal((await readPrivateKey(form, pub)).d, jwk.d);
  await assert.rejects(readPrivateKey(jwk), /wrong-key/, 'GrandJob’s real public key');
  await assert.rejects(readPrivateKey({ ...(await pair()).jwk, x: pub.x, y: pub.y }, pub));
  for (const junk of ['', 'hello', '{}', JSON.stringify(pub)]) await assert.rejects(readPrivateKey(junk, pub), /not-a-key/);
});

test('vault: encrypted at rest, password change, backup and restore', async () => {
  const { jwk, pub } = await pair();
  const store = memory();
  const v = createVault(store, { publicJwk: pub });
  await assert.rejects(v.create(jwk, 'short'), /short-password/);
  assert.equal(await v.exists(), false);
  await v.create(jwk, PW);
  await v.add(await makeCode(v.signingKey(), { id: 'ABCDE-FGH12', name: 'Secret Name' }, { publicJwk: pub }));
  assert.equal(v.signingKey().extractable, false);
  const raw = JSON.stringify([...store.m]);
  assert.ok(!raw.includes(jwk.d) && !raw.includes('Secret Name'));

  v.lock();
  assert.throws(() => v.signingKey(), /locked/);
  await assert.rejects(v.unlock('wrong password'), /wrong-password/);
  await v.unlock(PW);
  assert.equal(v.history()[0].name, 'Secret Name');

  await assert.rejects(v.changePassword('wrong password', 'another password'), /wrong-password/);
  await v.changePassword(PW, 'another password');
  v.lock();
  await assert.rejects(v.unlock(PW), /wrong-password/);
  await v.unlock('another password');
  const file = await v.backup();
  assert.ok(isBackup(file) && !file.includes(jwk.d) && !file.includes('Secret Name'));

  const other = memory();
  const w = createVault(other, { publicJwk: pub });
  await assert.rejects(w.restore(file, PW), /wrong-password/);
  await assert.rejects(w.restore('{}', PW), /bad-file/);
  assert.equal(other.m.size, 0);
  await w.restore(file, 'another password');
  assert.equal(w.history().length, 1);
  await w.remove(w.history()[0].code);
  assert.equal(w.history().length, 0);
  await w.erase();
  assert.equal(await w.exists(), false);
});

test('a new key: made on the device, backed up, and accepted by GrandJob once it knows the public half', async () => {
  const v = createVault(memory());
  await v.create(null, PW);
  const pub = v.publicKey();
  assert.deepEqual(Object.keys(pub).sort(), ['crv', 'kty', 'x', 'y']);
  assert.equal(grandJobKnows(pub), false);
  assert.equal(publicKeyText(pub), `GJKEY1.${pub.x}.${pub.y}`);
  const file = await v.backup();
  const w = createVault(memory());
  await w.restore(file, PW);
  assert.deepEqual(w.publicKey(), pub);
  const { code } = await makeCode(w.signingKey(), { id: 'ABCDE-FGH12', name: 'Van 3' }, { publicJwk: w.publicKey() });
  assert.equal((await checkCode(code, 'ABCDE-FGH12', { jwk: pub })).ok, true);
  assert.equal((await checkCode(code, 'ABCDE-FGH12')).ok, false, 'not before GrandJob is updated');
  const other = createVault(memory());
  await other.create(null, PW);
  assert.notEqual(other.publicKey().x, pub.x);
});

test('a long list of codes still saves', async () => {
  const { jwk, pub } = await pair();
  const v = createVault(memory(), { publicJwk: pub });
  await v.create(jwk, PW);
  await v.add({ code: 'x', name: 'n'.repeat(400000) });
  v.lock();
  await v.unlock(PW);
  assert.equal(v.history()[0].name.length, 400000);
});

test('English and Romanian have the same wording keys and marks', () => {
  assert.deepEqual(Object.keys(TEXT.ro).sort(), Object.keys(TEXT.en).sort());
  const marks = (s) => (String(s).match(/\{\w+\}/g) || []).sort();
  for (const k of Object.keys(TEXT.en)) assert.deepEqual(marks(TEXT.ro[k]), marks(TEXT.en[k]), k);
  assert.equal(TEXT.ro.helpText.length, TEXT.en.helpText.length);
});

test('no private key in the app', () => {
  assert.doesNotMatch(readFileSync(new URL('../www/js/licence-key.js', import.meta.url), 'utf8'), /\bd:/);
});
