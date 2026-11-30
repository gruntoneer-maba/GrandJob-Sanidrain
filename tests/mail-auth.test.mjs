import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { createHandlers } = require('../desktop/handlers.js');

// mail-auth.js imports db.js (IndexedDB); the pure helpers don't need it.
globalThis.indexedDB ??= { open: () => ({}) };
const { idTokenEmail, mailAuthFrom, MS_MAIL } = await import('../www/js/mail-auth.js');

const jwt = (claims) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;

test('mailbox address comes from the Microsoft id_token', () => {
  assert.equal(idTokenEmail(jwt({ preferred_username: 'seán@obriain.ie' })), 'seán@obriain.ie');
  assert.equal(idTokenEmail(jwt({ email: 'office@obriain.ie' })), 'office@obriain.ie');
  assert.equal(idTokenEmail('not a token'), '');
  const a = mailAuthFrom({ access_token: 'A', refresh_token: 'R', expires_in: 3600, id_token: jwt({ preferred_username: 'x@y.ie' }) });
  assert.equal(a.account, 'x@y.ie');
  assert.ok(a.expiresAt > Date.now() + 3000 * 1000 && a.expiresAt < Date.now() + 3600 * 1000);
  // A refresh without a new refresh token or id_token keeps the old ones.
  const b = mailAuthFrom({ access_token: 'B', expires_in: 3600 }, a);
  assert.equal(b.refreshToken, 'R');
  assert.equal(b.account, 'x@y.ie');
  assert.match(MS_MAIL.scope, /SMTP\.Send/);
});

function desk({ openExternal, fetchImpl }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gj-oauth-'));
  const sent = [];
  const h = createHandlers({
    fs, os, dialog: {}, userData: dir, getWindow: () => null, http, fetchImpl,
    nodemailer: { createTransport: (cfg) => ({ sendMail: async (m) => sent.push({ cfg, m }) }) },
    shell: { openExternal },
  });
  return { h, sent };
}

const cfg = { authUrl: MS_MAIL.authUrl, tokenUrl: MS_MAIL.tokenUrl, clientId: 'client-1', scope: MS_MAIL.scope };

test('Windows: Microsoft sign-in through the browser and a loopback address', async () => {
  let tokenForm = null;
  const { h } = desk({
    // Plays the part of the browser: Microsoft sends it back to the loopback address with a code.
    openExternal: async (url) => {
      const u = new URL(url);
      assert.equal(u.origin + u.pathname, MS_MAIL.authUrl);
      assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
      const back = new URL(u.searchParams.get('redirect_uri'));
      assert.equal(back.hostname, 'localhost');
      // A wrong state is ignored.
      await fetch(`http://127.0.0.1:${back.port}/?code=evil&state=wrong`).then((r) => assert.equal(r.status, 404));
      setTimeout(() => fetch(`http://127.0.0.1:${back.port}/?code=the-code&state=${u.searchParams.get('state')}`), 10);
    },
    fetchImpl: async (url, opts) => {
      tokenForm = Object.fromEntries(new URLSearchParams(opts.body));
      return { ok: true, status: 200, text: async () => JSON.stringify({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600 }) };
    },
  });
  const r = await h.oauthSignIn(cfg);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.token.access_token, 'AT');
  assert.equal(tokenForm.code, 'the-code');
  assert.equal(tokenForm.grant_type, 'authorization_code');
  assert.ok(tokenForm.code_verifier.length >= 43);
  assert.match(tokenForm.redirect_uri, /^http:\/\/localhost:\d+$/);
});

test('Windows: sign-in refuses other addresses, reports errors and times out', async () => {
  const { h } = desk({ openExternal: async () => {}, fetchImpl: async () => { throw new Error('should not fetch'); } });
  assert.equal((await h.oauthSignIn({ ...cfg, authUrl: 'https://evil.example/authorize' })).ok, false);
  assert.equal((await h.oauthRefresh({ ...cfg, tokenUrl: 'http://login.microsoftonline.com/x', refreshToken: 'R' })).ok, false);
  const slow = await h.oauthSignIn({ ...cfg, timeoutMs: 50 });
  assert.deepEqual(slow, { ok: false, error: 'Sign-in timed out. Try again.' });

  const denied = desk({
    openExternal: async (url) => {
      const u = new URL(url);
      const back = new URL(u.searchParams.get('redirect_uri'));
      setTimeout(() => fetch(`http://127.0.0.1:${back.port}/?error=access_denied&error_description=Need+admin+approval&state=${u.searchParams.get('state')}`), 10);
    },
    fetchImpl: async () => { throw new Error('should not fetch'); },
  });
  assert.deepEqual(await denied.h.oauthSignIn(cfg), { ok: false, error: 'Need admin approval' });

  const bad = desk({ openExternal: async () => {}, fetchImpl: async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ error: 'invalid_grant', error_description: 'AADSTS70000: The refresh token has expired.\r\nTrace ID: x' }) }) });
  assert.deepEqual(await bad.h.oauthRefresh({ ...cfg, refreshToken: 'old' }), { ok: false, error: 'AADSTS70000: The refresh token has expired.' });
});

test('Windows: email sent with a Microsoft token uses XOAUTH2, not a password', async () => {
  const { h, sent } = desk({ openExternal: async () => {}, fetchImpl: async () => ({}) });
  const r = await h.sendMail({ host: MS_MAIL.host, port: 587, security: 'starttls', username: 'x@y.ie', password: '', oauthToken: 'AT', from: 'x@y.ie', to: ['c@d.ie'], subject: 's', text: 't' });
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(sent[0].cfg.auth, { type: 'OAuth2', user: 'x@y.ie', accessToken: 'AT' });
  assert.equal(sent[0].cfg.requireTLS, true);
});
