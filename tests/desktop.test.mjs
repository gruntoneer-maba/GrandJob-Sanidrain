import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { createHandlers, smtpError } = require('../desktop/handlers.js');

function setup(overrides = {}) {
  const dir = overrides.dir || fs.mkdtempSync(path.join(os.tmpdir(), 'gj-desk-'));
  const sent = [];
  const opened = [];
  const shown = [];
  const h = createHandlers({
    fs, os: { tmpdir: () => dir },
    nodemailer: { createTransport: (cfg) => ({ sendMail: async (m) => { if (overrides.fail) { const e = new Error('Invalid login'); e.code = 'EAUTH'; throw e; } sent.push({ cfg, m }); } }) },
    dialog: {
      showSaveDialog: async (w, o) => ({ canceled: false, filePath: path.join(dir, 'out', o.defaultPath) }),
      showOpenDialog: async () => ({ canceled: false, filePaths: [path.join(dir, 'My Drive')] }),
    },
    shell: { openExternal: async (u) => opened.push(u), showItemInFolder: (f) => shown.push(f) },
    userData: path.join(dir, 'userData'),
    getWindow: () => null,
  });
  return { h, dir, sent, opened, shown };
}

test('SMTP email with a PDF attachment', async () => {
  const { h, sent } = setup();
  const r = await h.sendMail({
    host: 'smtp.gmail.com', port: 587, security: 'starttls', username: 'me@x.ie', password: 'pw',
    from: 'office@x.ie', fromName: 'Murphy Plumbing', to: ['a@b.ie', 'c@d.ie'], cc: [], subject: 'Report', text: 'Hi',
    attachments: [{ bytes: new Uint8Array([37, 80, 68, 70]), filename: 'r.pdf', mimeType: 'application/pdf' }],
  });
  assert.deepEqual(r, { ok: true });
  assert.equal(sent[0].cfg.requireTLS, true);
  assert.equal(sent[0].cfg.secure, false);
  assert.deepEqual(sent[0].cfg.auth, { user: 'me@x.ie', pass: 'pw' });
  assert.deepEqual(sent[0].m.to, ['a@b.ie', 'c@d.ie']);
  assert.equal(sent[0].m.cc, undefined);
  assert.equal(sent[0].m.attachments[0].content.toString(), '%PDF');
});

test('SMTP errors come back as plain messages', async () => {
  const { h } = setup({ fail: true });
  const r = await h.sendMail({ host: 'h', from: 'a@b.ie', to: ['x@y.ie'] });
  assert.equal(r.ok, false);
  assert.match(r.error, /app password/);
  assert.match(smtpError({ code: 'ENOTFOUND' }), /Can't reach/);
});

test('backups: local copies and the Google Drive folder', async () => {
  const { h, dir } = setup();
  await h.saveLocalBackup({ name: 'A-backup-1.gjbackup', bytes: new Uint8Array([1, 2, 3]) });
  await h.saveLocalBackup({ name: 'A-backup-2.gjbackup', bytes: new Uint8Array([4]) });
  const list = await h.listLocalBackups();
  assert.deepEqual(list.map((f) => f.name).sort(), ['A-backup-1.gjbackup', 'A-backup-2.gjbackup']);
  assert.deepEqual([...(await h.readLocalBackup({ name: 'A-backup-1.gjbackup' }))], [1, 2, 3]);
  await h.deleteLocalBackup({ name: 'A-backup-2.gjbackup' });
  assert.equal((await h.listLocalBackups()).length, 1);
  assert.deepEqual(await h.readLocalBackup({ name: '../../escape' }).catch(() => 'blocked'), 'blocked');

  const folder = await h.chooseFolder({ title: 't' });
  fs.mkdirSync(folder, { recursive: true });
  const w = await h.writeToFolder({ folder, fileName: 'Murphy-GrandJob-backup.gjbackup', bytes: new Uint8Array([9]) });
  assert.equal(fs.readFileSync(w.path)[0], 9);
  await h.writeToFolder({ folder, fileName: 'Murphy-GrandJob-backup.gjbackup', bytes: new Uint8Array([7]) });
  assert.equal(fs.readFileSync(w.path)[0], 7, 'same file is overwritten');
  assert.equal(await h.canWriteFolder({ folder }), true);
  assert.equal(await h.canWriteFolder({ folder: path.join(dir, 'missing') }), false);

  // Folders nobody picked in the dialog are refused, even if they exist.
  const other = path.join(dir, 'not-chosen');
  fs.mkdirSync(other, { recursive: true });
  fs.writeFileSync(path.join(other, 'secret.txt'), 'x');
  await assert.rejects(h.writeToFolder({ folder: other, fileName: 'x.txt', bytes: new Uint8Array([1]) }), /Choose this folder again/);
  await assert.rejects(h.listFolder({ folder: other }), /Choose this folder again/);
  await assert.rejects(h.readFolderFile({ folder: other, name: 'secret.txt' }), /Choose this folder again/);
  assert.equal(await h.canWriteFolder({ folder: other }), false);
  // The choice is remembered after a restart.
  const again = setup({ dir });
  assert.equal(await again.h.canWriteFolder({ folder }), true);
  assert.equal(await h.openExternal({ url: 'file:///C:/Windows/system32/calc.exe' }), false);
  assert.equal(await h.openExternal({ url: 'http://example.com' }), false);
});

test('save as and email app hand-off', async () => {
  const { h, opened, shown } = setup();
  const r = await h.saveAs({ fileName: 'JobReport-GJ-1-Mary.pdf', bytes: new Uint8Array([1]) });
  assert.ok(fs.existsSync(r.path));
  assert.equal(shown[0], r.path);
  const c = await h.composeEmail({ to: ['a@b.ie'], cc: ['c@d.ie'], subject: 'Job report', text: 'Hello there', fileName: 'r.pdf', bytes: new Uint8Array([1]) });
  assert.ok(fs.existsSync(c.file));
  assert.match(opened[0], /^mailto:a%40b\.ie\?cc=c%40d\.ie&subject=Job%20report&body=Hello%20there$/);
  assert.equal(await h.openExternal({ url: 'file:///etc/passwd' }), false);
});
