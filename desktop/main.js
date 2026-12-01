// GrandJob Sanidrain for Windows: the same app as on Android, in an Electron window.
const { app, BrowserWindow, protocol, ipcMain, dialog, shell, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const nodemailer = require('nodemailer');
const { createHandlers } = require('./handlers');

const WWW = path.join(__dirname, 'www');
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.ico': 'image/x-icon',
};

// A fixed, secure origin (app://grandjob) so storage and encryption work and
// the data stays in the same place between versions.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 380,
    minHeight: 560,
    title: 'GrandJob Sanidrain',
    backgroundColor: '#01306E',
    autoHideMenuBar: true,
    icon: path.join(WWW, 'img', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      disableBlinkFeatures: 'Auxclick',
      webSecurity: true,
      spellcheck: true,
    },
  });
  win.removeMenu();
  win.loadURL('app://grandjob/index.html');
  // Links to websites open in the normal browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https|mailto):/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://grandjob/')) {
      e.preventDefault();
      if (/^(https|mailto):/i.test(url)) shell.openExternal(url);
    }
  });
}

app.on('second-instance', () => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});

const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; "
  + "font-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self' blob: data:; "
  + "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

app.whenReady().then(() => {
  protocol.handle('app', async (req) => {
    const url = new URL(req.url);
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    const file = path.normalize(path.join(WWW, rel));
    if (file !== WWW && !file.startsWith(WWW + path.sep)) return new Response('Forbidden', { status: 403 });
    try {
      const data = await fs.promises.readFile(file);
      return new Response(data, {
        headers: {
          'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
          // Same policy as the <meta> tag in index.html, sent as a header too.
          'Content-Security-Policy': CSP,
          'X-Content-Type-Options': 'nosniff',
        },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });

  // Camera for photos and receipts, and reminders for repeat visits; nothing else.
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => {
    cb(['media', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen', 'notifications'].includes(permission));
  });

  const handlers = createHandlers({
    fs, os, nodemailer, dialog, shell,
    userData: app.getPath('userData'),
    getWindow: () => win,
  });
  for (const [name, fn] of Object.entries(handlers)) {
    ipcMain.handle(`gj:${name}`, (event, args) => {
      if (!event.senderFrame || !event.senderFrame.url.startsWith('app://grandjob/')) throw new Error('Not allowed');
      return fn(args || {});
    });
  }

  createWindow();
});

app.on('window-all-closed', () => app.quit());
