// Live email test for the Windows app: sends through the real nodemailer (from
// desktop/node_modules) to tests/smtp_capture.py and checks what arrived.
// Usage: node tests/smtp-live.mjs OUTDIR PORT
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const [out, port] = process.argv.slice(2);
const require = createRequire(new URL('../desktop/package.json', import.meta.url));
const nodemailer = require('nodemailer');
const { createHandlers } = require('./handlers.js');

const h = createHandlers({ fs, os, nodemailer, dialog: {}, shell: {}, userData: fs.mkdtempSync(path.join(os.tmpdir(), 'gj-smtp-')), getWindow: () => null });
const pdf = new TextEncoder().encode('%PDF-1.4 test report GJ-261126-K7QP');
const base = {
  host: '127.0.0.1', port: Number(port), security: 'none', username: 'engineer@test.ie', password: 'p@ss w0rd',
  from: 'jobs@test.ie', fromName: 'Ó Briain Plumbing', to: ['customer@test.ie'], cc: ['office@test.ie'],
  subject: 'Job report GJ-261126-K7QP – Seán’s kitchen', text: 'Report attached.\nThanks, Seán',
  attachments: [{ filename: 'GJ-261126-K7QP.pdf', mimeType: 'application/pdf', bytes: Array.from(pdf) }],
};

const r = await h.sendMail(base);
assert.deepEqual(r, { ok: true }, JSON.stringify(r));
const eml = fs.readFileSync(path.join(out, '1.eml'), 'utf8');
assert.match(eml, /filename="?GJ-261126-K7QP\.pdf/);
assert.ok(eml.includes(Buffer.from(pdf).toString('base64')), 'attachment bytes');
assert.match(fs.readFileSync(path.join(out, '1.rcpt'), 'utf8'), /customer@test\.ie.*office@test\.ie/);

// Header injection through the subject must not create a new header.
const bad = await h.sendMail({ ...base, subject: 'Hi\r\nBcc: attacker@evil.test' });
assert.equal(bad.ok, true);
const eml2 = fs.readFileSync(path.join(out, '2.eml'), 'utf8');
assert.ok(!/^Bcc:/mi.test(eml2), 'no injected Bcc header');
assert.ok(!fs.readFileSync(path.join(out, '2.rcpt'), 'utf8').includes('attacker'), 'no extra recipient');

// Wrong password is reported, not thrown, as a password problem.
const wrong = await h.sendMail({ ...base, password: 'nope' });
assert.equal(wrong.ok, false);
try {
  await nodemailer.createTransport({ host: '127.0.0.1', port: Number(port), ignoreTLS: true, auth: { user: base.username, pass: 'nope' } })
    .sendMail({ from: base.from, to: base.to, subject: 'x', text: 'x' });
} catch (e) { console.log('raw wrong-password error:', e.code, e.responseCode, e.message); }
assert.match(wrong.error, /username or password/, wrong.error);

// Microsoft 365 "Sign in with Microsoft": token instead of a password.
const oauth = await h.sendMail({ ...base, password: '', oauthToken: 'test-token-123' });
assert.deepEqual(oauth, { ok: true }, JSON.stringify(oauth));
const oauthBad = await h.sendMail({ ...base, password: '', oauthToken: 'expired' });
assert.equal(oauthBad.ok, false);

console.log('Windows email (nodemailer', require('nodemailer/package.json').version, '): OK; wrong password →', wrong.error);
