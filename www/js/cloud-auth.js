// Signing in to Microsoft 365, Google and Dropbox for stock sync.
// Microsoft and Dropbox: OAuth 2 with PKCE in the phone's browser, back to the
// app through com.cybercorvus.grandjob.sanidrain://oauth. Google: Android's own sign-in.
import { CONFIG } from './config.js';
import { db } from './db.js';

export const REDIRECT_URI = 'com.cybercorvus.grandjob.sanidrain://oauth';
const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/drive';

export const PROVIDERS = {
  microsoft: {
    name: 'Microsoft 365 (OneDrive / SharePoint)',
    authUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    clientId: () => CONFIG.MS_CLIENT_ID,
    scope: 'offline_access openid profile User.Read Files.ReadWrite.All',
    extra: { prompt: 'select_account' },
  },
  dropbox: {
    name: 'Dropbox',
    authUrl: 'https://www.dropbox.com/oauth2/authorize',
    tokenUrl: 'https://api.dropboxapi.com/oauth2/token',
    clientId: () => CONFIG.DROPBOX_APP_KEY,
    scope: '',
    extra: { token_access_type: 'offline' },
  },
  google: { name: 'Google Drive' },
};

export const isConfiguredId = (v) => !!v && !String(v).startsWith('__');
export function providerReady(p) {
  if (p === 'google') return true;
  return isConfiguredId(PROVIDERS[p]?.clientId());
}

// ---------------------------------------------------------------- PKCE

export const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function pkceChallenge(verifier) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(hash));
}

export async function pkcePair() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  return { verifier, challenge: await pkceChallenge(verifier) };
}

export function buildAuthUrl(provider, { challenge, state }) {
  const p = PROVIDERS[provider];
  const q = new URLSearchParams({
    client_id: p.clientId(), response_type: 'code', redirect_uri: REDIRECT_URI,
    code_challenge: challenge, code_challenge_method: 'S256', state, ...p.extra,
  });
  if (p.scope) q.set('scope', p.scope);
  return `${p.authUrl}?${q}`;
}

export function parseRedirect(url) {
  const u = new URL(url.replace(/^com\.cybercorvus\.grandjob\.sanidrain:\/\//, 'https://app/'));
  const q = u.searchParams;
  return { code: q.get('code'), state: q.get('state'), error: q.get('error_description') || q.get('error') };
}

// ---------------------------------------------------------------- device glue

const cap = () => window.Capacitor;
const plugin = (name) => cap()?.Plugins?.[name] || (cap()?.isPluginAvailable?.(name) ? cap().registerPlugin(name) : undefined);

/** Token requests go through the app (not the web view) so sign-in servers accept them. */
export async function postForm(url, form) {
  const r = await plugin('GrandJobNative').httpPostForm({ url, form });
  let body = {};
  try { body = JSON.parse(r.body || '{}'); } catch { /* not JSON */ }
  if (r.status < 200 || r.status >= 300) {
    throw new Error(body.error_description || body.error_summary || body.error || `Sign-in failed (${r.status})`);
  }
  return body;
}

let waiting = null;
let listening = false;
function listenForRedirect() {
  if (listening) return;
  listening = true;
  plugin('App')?.addListener('appUrlOpen', ({ url }) => {
    if (!url || !url.startsWith(REDIRECT_URI) || !waiting) return;
    const w = waiting;
    waiting = null;
    plugin('Browser')?.close?.().catch?.(() => {});
    w.resolve(parseRedirect(url));
  });
}

function waitForRedirect(ms = 5 * 60 * 1000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { waiting = null; reject(new Error('Sign-in timed out. Try again.')); }, ms);
    waiting = { resolve: (v) => { clearTimeout(timer); resolve(v); } };
  });
}

const save = (auth) => db.set('cloudAuth', auth);
export const currentAuth = () => db.get('cloudAuth');

async function accountName(provider, token) {
  try {
    if (provider === 'microsoft') {
      const r = await fetch('https://graph.microsoft.com/v1.0/me?$select=displayName,userPrincipalName', { headers: { Authorization: `Bearer ${token}` } });
      const j = await r.json();
      return j.userPrincipalName || j.displayName || '';
    }
    if (provider === 'dropbox') {
      const r = await fetch('https://api.dropboxapi.com/2/users/get_current_account', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      const j = await r.json();
      return j.email || j.name?.display_name || '';
    }
  } catch { /* name is only for display */ }
  return '';
}

/**
 * Android: run an OAuth 2 + PKCE sign-in in the phone's browser and swap the code
 * for tokens. cfg: {authUrl, tokenUrl, clientId, scope, extra}. Returns the token response.
 */
export async function pkceSignIn(cfg) {
  listenForRedirect();
  const { verifier, challenge } = await pkcePair();
  const state = b64url(crypto.getRandomValues(new Uint8Array(12)));
  const q = new URLSearchParams({
    client_id: cfg.clientId, response_type: 'code', redirect_uri: REDIRECT_URI,
    code_challenge: challenge, code_challenge_method: 'S256', state, ...(cfg.extra || {}),
  });
  if (cfg.scope) q.set('scope', cfg.scope);
  const done = waitForRedirect();
  await plugin('Browser').open({ url: `${cfg.authUrl}?${q}`, presentationStyle: 'popover' });
  const back = await done;
  if (back.error) throw new Error(back.error);
  if (back.state !== state || !back.code) throw new Error('Sign-in was interrupted. Try again.');
  return postForm(cfg.tokenUrl, {
    client_id: cfg.clientId, grant_type: 'authorization_code', code: back.code, redirect_uri: REDIRECT_URI, code_verifier: verifier,
    ...(cfg.scope ? { scope: cfg.scope } : {}),
  });
}

/** Sign in on this device. Returns the saved auth record. */
export async function signIn(provider) {
  if (!cap()?.isNativePlatform?.()) throw new Error('Signing in works in the Android app. On Windows, choose a synced folder instead.');
  if (provider === 'google') {
    const r = await plugin('GrandJobNative').googleAuthorize({ scopes: [GOOGLE_SCOPE] });
    const auth = { provider, accessToken: r.accessToken, expiresAt: Date.now() + 50 * 60 * 1000, account: r.email || '' };
    await save(auth);
    return auth;
  }
  if (!providerReady(provider)) throw new Error(`${PROVIDERS[provider].name} isn’t set up in this build yet. See Help → Sharing stock between devices.`);
  listenForRedirect();
  const { verifier, challenge } = await pkcePair();
  const state = b64url(crypto.getRandomValues(new Uint8Array(12)));
  const done = waitForRedirect();
  await plugin('Browser').open({ url: buildAuthUrl(provider, { challenge, state }), presentationStyle: 'popover' });
  const back = await done;
  if (back.error) throw new Error(back.error);
  if (back.state !== state || !back.code) throw new Error('Sign-in was interrupted. Try again.');
  const p = PROVIDERS[provider];
  const t = await postForm(p.tokenUrl, {
    client_id: p.clientId(), grant_type: 'authorization_code', code: back.code, redirect_uri: REDIRECT_URI, code_verifier: verifier,
    ...(p.scope ? { scope: p.scope } : {}),
  });
  const auth = {
    provider, accessToken: t.access_token, refreshToken: t.refresh_token,
    expiresAt: Date.now() + ((Number(t.expires_in) || 3600) - 60) * 1000,
  };
  auth.account = await accountName(provider, auth.accessToken);
  await save(auth);
  return auth;
}

/** A valid access token, refreshed when needed. */
export async function accessToken({ force = false } = {}) {
  const auth = await currentAuth();
  if (!auth?.accessToken) throw new Error('Not signed in to the stock sync account on this device.');
  if (!force && Date.now() < (auth.expiresAt || 0)) return auth.accessToken;
  if (auth.provider === 'google') {
    const r = await plugin('GrandJobNative').googleAuthorize({ scopes: [GOOGLE_SCOPE] });
    Object.assign(auth, { accessToken: r.accessToken, expiresAt: Date.now() + 50 * 60 * 1000 });
  } else {
    if (!auth.refreshToken) throw new Error('Sign in again to keep stock syncing.');
    const p = PROVIDERS[auth.provider];
    const t = await postForm(p.tokenUrl, {
      client_id: p.clientId(), grant_type: 'refresh_token', refresh_token: auth.refreshToken, ...(p.scope ? { scope: p.scope } : {}),
    });
    Object.assign(auth, {
      accessToken: t.access_token, refreshToken: t.refresh_token || auth.refreshToken,
      expiresAt: Date.now() + ((Number(t.expires_in) || 3600) - 60) * 1000,
    });
  }
  await save(auth);
  return auth.accessToken;
}

export async function signOut() {
  await db.del('cloudAuth');
}

/** fetch with the current token; one retry with a fresh token on 401. */
export async function authedFetch(url, opts = {}) {
  let res = await fetch(url, opts);
  if (res.status === 401 && opts.headers?.Authorization) {
    const t = await accessToken({ force: true });
    res = await fetch(url, { ...opts, headers: { ...opts.headers, Authorization: `Bearer ${t}` } });
  }
  return res;
}
