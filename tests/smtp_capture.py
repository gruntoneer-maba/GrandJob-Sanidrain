"""A local SMTP server for the live email test: accepts one login, saves every
message it receives into the folder given, one .eml file each.
Usage: python tests/smtp_capture.py OUTDIR PORT"""
import base64, os, sys, time
from aiosmtpd.controller import Controller
from aiosmtpd.smtp import AuthResult, LoginPassword

OUT, PORT = sys.argv[1], int(sys.argv[2])
os.makedirs(OUT, exist_ok=True)


class Save:
    n = 0

    # Microsoft 365 style sign-in with a token (XOAUTH2).
    async def auth_XOAUTH2(self, server, args):
        blob = args[1] if len(args) > 1 else await server.challenge_auth('')
        if isinstance(blob, str):
            blob = blob.encode()
        try:
            text = base64.b64decode(blob).decode()
        except Exception:
            return AuthResult(success=False, handled=False)
        ok = text == 'user=engineer@test.ie\x01auth=Bearer test-token-123\x01\x01'
        return AuthResult(success=ok, handled=False, auth_data='engineer@test.ie' if ok else None)

    async def handle_DATA(self, server, session, envelope):
        Save.n += 1
        with open(os.path.join(OUT, f'{Save.n}.eml'), 'wb') as f:
            f.write(envelope.original_content or envelope.content)
        with open(os.path.join(OUT, f'{Save.n}.rcpt'), 'w') as f:
            f.write(' '.join(envelope.rcpt_tos))
        return '250 OK'


def auth(server, session, envelope, mechanism, data):
    ok = isinstance(data, LoginPassword) and data.login == b'engineer@test.ie' and data.password == b'p@ss w0rd'
    return AuthResult(success=ok, handled=False)


c = Controller(Save(), hostname='127.0.0.1', port=PORT, authenticator=auth, auth_require_tls=False, auth_required=True)
c.start()
print('SMTP capture listening on', PORT, flush=True)
try:
    while True:  # the controller serves from its own thread
        time.sleep(3600)
except KeyboardInterrupt:
    c.stop()
