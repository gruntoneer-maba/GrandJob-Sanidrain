// Main-process helpers for the Windows app. Dependencies are passed in so
// this file can be unit-tested without Electron.
const path = require('node:path');

function smtpError(e) {
  const code = e && (e.code || e.responseCode);
  if (code === 'EAUTH' || code === 535) return "The email server didn't accept the username or password. For Gmail and Outlook use an app password.";
  if (code === 'EDNS' || code === 'ENOTFOUND') return "Can't reach the email server. Check the server name and your connection.";
  if (code === 'ETIMEDOUT' || code === 'ESOCKET' || code === 'ECONNECTION') return 'The email server took too long or refused the connection. Check the port and security setting.';
  if (code === 'ETLS') return 'Secure connection failed. Try the other security option (SSL/TLS or STARTTLS).';
  return (e && e.message) || 'Sending failed.';
}

// Sign-in servers the Windows app may talk to for "Sign in with Microsoft".
const OAUTH_HOSTS = new Set(['login.microsoftonline.com']);
const oauthUrlOk = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && OAUTH_HOSTS.has(x.hostname); } catch { return false; } };
const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function createHandlers({ fs, os, nodemailer, dialog, shell, userData, getWindow, http = require('node:http'), crypto = require('node:crypto'), fetchImpl = globalThis.fetch }) {
  const backupsDir = path.join(userData, 'backups');
  const tmpDir = path.join(os.tmpdir(), 'GrandJob');
  const safeName = (n) => String(n || 'file').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 150);
  const toBuffer = (bytes) => Buffer.from(bytes.buffer ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : bytes);

  // Folders the user picked in a folder dialog. Only these can be listed, read or
  // written, so the page can't touch any other folder on the PC even if it misbehaves.
  const allowedFile = path.join(userData, 'allowed-folders.json');
  let allowed = null;
  const norm = (f) => path.resolve(String(f || '')).toLowerCase();
  async function loadAllowed() {
    if (allowed) return allowed;
    try { allowed = new Set(JSON.parse(await fs.promises.readFile(allowedFile, 'utf8'))); } catch { allowed = new Set(); }
    return allowed;
  }
  async function allow(folder) {
    const set = await loadAllowed();
    set.add(norm(folder));
    await fs.promises.mkdir(userData, { recursive: true });
    await fs.promises.writeFile(allowedFile, JSON.stringify([...set]));
  }
  async function checkFolder(folder) {
    if (!folder || !(await loadAllowed()).has(norm(folder))) {
      const e = new Error('Choose this folder again in GrandJob before using it.');
      e.code = 'FOLDER_NOT_CHOSEN';
      throw e;
    }
    return folder;
  }

  async function postToken(url, form) {
    const r = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString() });
    let body = {};
    try { body = JSON.parse(await r.text()); } catch { /* not JSON */ }
    if (!r.ok) throw new Error(body.error_description ? String(body.error_description).split('\r\n')[0] : body.error || `Sign-in failed (${r.status})`);
    return body;
  }

  async function writeAtomic(file, bytes) {
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.part`;
    await fs.promises.writeFile(tmp, toBuffer(bytes));
    await fs.promises.rename(tmp, file);
  }

  return {
    async sendMail(o) {
      const transport = nodemailer.createTransport({
        host: o.host,
        port: Number(o.port) || 587,
        secure: o.security === 'ssl',
        requireTLS: o.security === 'starttls',
        ignoreTLS: o.security === 'none',
        auth: o.oauthToken ? { type: 'OAuth2', user: o.username, accessToken: o.oauthToken }
          : o.username ? { user: o.username, pass: o.password } : undefined,
        connectionTimeout: 20000,
        greetingTimeout: 20000,
        socketTimeout: 120000,
      });
      try {
        await transport.sendMail({
          from: { name: o.fromName || '', address: o.from },
          to: o.to, cc: o.cc && o.cc.length ? o.cc : undefined,
          replyTo: o.replyTo || undefined,
          subject: o.subject, text: o.text,
          attachments: (o.attachments || []).map((a) => ({ filename: a.filename, content: toBuffer(a.bytes), contentType: a.mimeType })),
        });
        return { ok: true };
      } catch (e) {
        return { ok: false, error: smtpError(e) };
      }
    },

    /**
     * "Sign in with Microsoft" on Windows: OAuth 2 + PKCE in the PC's browser,
     * back to a one-off address on this PC (http://localhost:<port>), which only
     * accepts the one answer it is waiting for. Returns {ok, token} or {ok:false, error}.
     */
    async oauthSignIn({ authUrl, tokenUrl, clientId, scope, extra = {}, timeoutMs = 5 * 60 * 1000 }) {
      if (!oauthUrlOk(authUrl) || !oauthUrlOk(tokenUrl)) return { ok: false, error: 'That sign-in address isn’t allowed.' };
      const verifier = b64url(crypto.randomBytes(32));
      const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
      const state = b64url(crypto.randomBytes(16));
      let server;
      let server6;
      try {
        const got = await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('Sign-in timed out. Try again.')), timeoutMs);
          const onRequest = (req, res) => {
            const u = new URL(req.url, 'http://localhost');
            if (u.pathname !== '/' || u.searchParams.get('state') !== state) { res.writeHead(404); res.end(); return; }
            const ok = !!u.searchParams.get('code');
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'" });
            res.end(`<!doctype html><meta charset="utf-8"><title>GrandJob</title><body style="font:18px system-ui;padding:40px">${ok ? 'Signed in. You can close this tab and go back to GrandJob.' : 'Sign-in didn’t finish. Go back to GrandJob and try again.'}</body>`);
            clearTimeout(timer);
            resolve({ code: u.searchParams.get('code'), error: u.searchParams.get('error_description') || u.searchParams.get('error') });
          };
          server = http.createServer(onRequest);
          server.on('error', reject);
          // Loopback only. "localhost" may mean the IPv4 or the IPv6 address, so listen on both.
          server.listen(0, '127.0.0.1', async () => {
            const port = server.address().port;
            server6 = http.createServer(onRequest);
            server6.on('error', () => { /* no IPv6 on this PC */ });
            server6.listen(port, '::1');
            const redirect = `http://localhost:${port}`;
            server.redirect = redirect;
            const q = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state, scope, ...extra });
            try { await shell.openExternal(`${authUrl}?${q}`); } catch (e) { reject(e); }
          });
        });
        if (got.error || !got.code) return { ok: false, error: got.error || 'Sign-in was cancelled.' };
        const token = await postToken(tokenUrl, { client_id: clientId, grant_type: 'authorization_code', code: got.code, redirect_uri: server.redirect, code_verifier: verifier, scope });
        return { ok: true, token };
      } catch (e) {
        return { ok: false, error: e.message || String(e) };
      } finally {
        if (server) server.close();
        if (server6) server6.close();
      }
    },

    async oauthRefresh({ tokenUrl, clientId, scope, refreshToken }) {
      if (!oauthUrlOk(tokenUrl)) return { ok: false, error: 'That sign-in address isn’t allowed.' };
      try {
        return { ok: true, token: await postToken(tokenUrl, { client_id: clientId, grant_type: 'refresh_token', refresh_token: refreshToken, scope }) };
      } catch (e) {
        return { ok: false, error: e.message || String(e) };
      }
    },

    async saveAs({ fileName, bytes, filters }) {
      const r = await dialog.showSaveDialog(getWindow(), { defaultPath: safeName(fileName), filters });
      if (r.canceled || !r.filePath) return null;
      await writeAtomic(r.filePath, bytes);
      shell.showItemInFolder(r.filePath);
      return { path: r.filePath, name: path.basename(r.filePath) };
    },

    async chooseFolder({ title }) {
      const r = await dialog.showOpenDialog(getWindow(), { title, properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths?.length) return null;
      await allow(r.filePaths[0]);
      return r.filePaths[0];
    },

    async writeToFolder({ folder, fileName, bytes }) {
      await checkFolder(folder);
      const file = path.join(folder, safeName(fileName));
      await writeAtomic(file, bytes);
      return { path: file, name: path.basename(file) };
    },

    async canWriteFolder({ folder }) {
      try {
        await checkFolder(folder);
        await fs.promises.access(folder, fs.constants.W_OK);
        return true;
      } catch {
        return false;
      }
    },

    /** Stock sync: files in a folder kept in sync by OneDrive / Google Drive / Dropbox for desktop. */
    async listFolder({ folder }) {
      await checkFolder(folder);
      const names = await fs.promises.readdir(folder);
      const out = [];
      for (const name of names) {
        try {
          const st = await fs.promises.stat(path.join(folder, name));
          if (st.isFile()) out.push({ name, modified: `${st.mtimeMs}:${st.size}` });
        } catch { /* file being synced */ }
      }
      return out;
    },

    async readFolderFile({ folder, name }) {
      await checkFolder(folder);
      return fs.promises.readFile(path.join(folder, safeName(name)), 'utf8');
    },

    async saveLocalBackup({ name, bytes }) {
      await writeAtomic(path.join(backupsDir, safeName(name)), bytes);
      return true;
    },

    async listLocalBackups() {
      try {
        const names = (await fs.promises.readdir(backupsDir)).filter((n) => n.endsWith('.gjbackup'));
        const out = [];
        for (const name of names) {
          const st = await fs.promises.stat(path.join(backupsDir, name));
          out.push({ name, size: st.size, mtime: st.mtimeMs });
        }
        return out.sort((a, b) => b.mtime - a.mtime);
      } catch {
        return [];
      }
    },

    async readLocalBackup({ name }) {
      return new Uint8Array(await fs.promises.readFile(path.join(backupsDir, safeName(name))));
    },

    async deleteLocalBackup({ name }) {
      try { await fs.promises.unlink(path.join(backupsDir, safeName(name))); } catch { /* gone */ }
      return true;
    },

    /** Windows can't attach files through mailto, so save the PDF and show it next to the new email. */
    async composeEmail({ to, cc, subject, text, fileName, bytes }) {
      let file = null;
      if (bytes) {
        file = path.join(tmpDir, safeName(fileName));
        await writeAtomic(file, bytes);
      }
      const q = new URLSearchParams();
      if (cc && cc.length) q.set('cc', cc.join(','));
      q.set('subject', subject || '');
      q.set('body', text || '');
      await shell.openExternal(`mailto:${(to || []).map(encodeURIComponent).join(',')}?${q.toString().replace(/\+/g, '%20')}`);
      if (file) shell.showItemInFolder(file);
      return { file };
    },

    async openExternal({ url }) {
      if (!/^(https:|mailto:)/i.test(String(url))) return false;
      await shell.openExternal(url);
      return true;
    },
  };
}

module.exports = { createHandlers, smtpError };
