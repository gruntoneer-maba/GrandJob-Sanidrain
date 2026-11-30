// "Sign in with Microsoft" for sending email through Microsoft 365, instead of
// a mailbox password (Microsoft is switching password sign-in for SMTP off).
// Uses OAuth 2 with PKCE: on Android through the phone's browser, on Windows
// through the PC's browser and a one-off local address. The token is used with
// SMTP XOAUTH2 against smtp.office365.com.
import { CONFIG } from './config.js';
import { db } from './db.js';
import { isConfiguredId, pkceSignIn, postForm } from './cloud-auth.js';

export const MS_MAIL = {
  authUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
  tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
  scope: 'offline_access openid email https://outlook.office.com/SMTP.Send',
  host: 'smtp.office365.com',
  port: 587,
};

const KEY = 'mailAuth';
const desk = () => (typeof window !== 'undefined' ? window.GrandJobDesktop : undefined);
const native = () => typeof window !== 'undefined' && !!window.Capacitor?.isNativePlatform?.();

export const microsoftMailReady = () => isConfiguredId(CONFIG.MS_CLIENT_ID);
export const currentMailAuth = () => db.get(KEY);
export const signOutMail = () => db.del(KEY);

/** The email address in a Microsoft id_token (no signature check: it's only shown and used as the SMTP user). */
export function idTokenEmail(idToken) {
  try {
    const part = String(idToken || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(decodeURIComponent(escape(atob(part + '='.repeat((4 - (part.length % 4)) % 4)))));
    return json.preferred_username || json.email || json.upn || '';
  } catch {
    return '';
  }
}

/** Turn a token response into what we keep on the device. */
export function mailAuthFrom(t, previous = {}) {
  return {
    provider: 'microsoft',
    accessToken: t.access_token,
    refreshToken: t.refresh_token || previous.refreshToken,
    expiresAt: Date.now() + ((Number(t.expires_in) || 3600) - 120) * 1000,
    account: idTokenEmail(t.id_token) || previous.account || '',
  };
}

const cfg = () => ({ authUrl: MS_MAIL.authUrl, tokenUrl: MS_MAIL.tokenUrl, clientId: CONFIG.MS_CLIENT_ID, scope: MS_MAIL.scope, extra: { prompt: 'select_account' } });

/** Sign in with Microsoft for email on this device. Returns {account}. */
export async function signInMail() {
  if (!microsoftMailReady()) throw new Error('Microsoft sign-in isn’t set up in this build yet. See Help → Sending reports by email.');
  let t;
  if (desk()?.oauthSignIn) {
    const r = await desk().oauthSignIn(cfg());
    if (!r.ok) throw new Error(r.error);
    t = r.token;
  } else if (native()) {
    t = await pkceSignIn(cfg());
  } else {
    throw new Error('Microsoft sign-in works in the GrandJob Sanidrain app on Android or Windows.');
  }
  const auth = mailAuthFrom(t);
  if (!auth.account) throw new Error('Microsoft didn’t say which mailbox you signed in to. Try again.');
  await db.set(KEY, auth);
  return auth;
}

/** A valid token for sending, refreshed when needed. */
export async function mailAccessToken({ force = false } = {}) {
  const auth = await currentMailAuth();
  if (!auth?.refreshToken) throw new Error('Sign in with Microsoft again in Settings → Email.');
  if (!force && auth.accessToken && Date.now() < (auth.expiresAt || 0)) return auth;
  const c = cfg();
  let t;
  try {
    if (desk()?.oauthRefresh) {
      const r = await desk().oauthRefresh({ tokenUrl: c.tokenUrl, clientId: c.clientId, scope: c.scope, refreshToken: auth.refreshToken });
      if (!r.ok) throw new Error(r.error);
      t = r.token;
    } else {
      t = await postForm(c.tokenUrl, { client_id: c.clientId, grant_type: 'refresh_token', refresh_token: auth.refreshToken, scope: c.scope });
    }
  } catch (e) {
    throw new Error(`Sign in with Microsoft again in Settings → Email (${e.message || e}).`);
  }
  const next = mailAuthFrom(t, auth);
  await db.set(KEY, next);
  return next;
}
