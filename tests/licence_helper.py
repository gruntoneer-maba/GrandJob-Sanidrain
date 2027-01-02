"""Activation for the browser tests.

The tests swap the app's public key for this TEST key pair (by intercepting
js/licence-key.js), then sign the Install ID shown on screen. The real app
never trusts this key: it only accepts codes from Sanidrain's private key.
"""
import json

TEST_PUBLIC = "{\"kty\":\"EC\",\"x\":\"2A6GxWcxFg5QBA3upVIomhdFZ3YIXuyoYp2ZeTjxDgw\",\"y\":\"oL3lm7zcGeB_zxjeKkaSICFFLzLObaeRz-GS0EACEEY\",\"crv\":\"P-256\"}"
TEST_PRIVATE = "{\"kty\":\"EC\",\"x\":\"2A6GxWcxFg5QBA3upVIomhdFZ3YIXuyoYp2ZeTjxDgw\",\"y\":\"oL3lm7zcGeB_zxjeKkaSICFFLzLObaeRz-GS0EACEEY\",\"crv\":\"P-256\",\"d\":\"W7I48EtZU9sCmayZbZE4LWyKCdaKuOWIC5sTMieEYPs\"}"

KEY_JS = "export const LICENCE_PUBLIC_KEYS = [" + TEST_PUBLIC + "];\n"

SIGN_JS = """async ([jwk, id, name, hq]) => {
  const key = await crypto.subtle.importKey('jwk', JSON.parse(jwk), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const enc = (b) => btoa(String.fromCharCode(...b)).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
  const head = 'SD1.' + enc(new TextEncoder().encode(JSON.stringify(Object.assign({ i: id, n: name, t: '2026-12-01' }, hq ? { r: 'hq' } : {}))));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(head)));
  return head + '.' + enc(sig);
}"""


def use_test_key(ctx):
    """Call once per browser context, before opening the app."""
    ctx.route('**/js/licence-key.js', lambda route: route.fulfill(status=200, content_type='text/javascript', body=KEY_JS))


def activate(page, name='Test device', hq=False):
    """Complete the activation screen (the app opens on it until activated)."""
    page.wait_for_selector('#installId')
    iid = page.inner_text('#installId').strip()
    code = page.evaluate(SIGN_JS, [TEST_PRIVATE, iid, name, hq])
    page.fill('#code', code)
    page.click('#activate')
    page.wait_for_selector('#installId', state='detached')
