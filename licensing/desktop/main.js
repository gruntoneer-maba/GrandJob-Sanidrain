// Licensing-GrandJobSanidrain for Windows: the same app as on Android, in a window.
// The page gets no bridge to Windows at all; it only needs the clipboard and
// the normal "Save as" window for backups.
const { app, BrowserWindow, protocol, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const WWW = path.join(__dirname, 'www');
const ORIGIN = 'app://licensing/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };

// A fixed, secure origin so encryption works and the data survives updates.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

let win = null;
function createWindow() {
  win = new BrowserWindow({
    width: 900,
    height: 820,
    minWidth: 380,
    minHeight: 560,
    title: 'Licensing-GrandJobSanidrain',
    backgroundColor: '#01306E',
    autoHideMenuBar: true,
    icon: path.join(WWW, 'img', 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-frame-navigate', (e) => { if (!e.url.startsWith(ORIGIN)) e.preventDefault(); });
  win.loadURL(`${ORIGIN}index.html`);
}

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());

app.whenReady().then(() => {
  // The pages carry their own content security policy in a <meta> tag.
  protocol.handle('app', async (req) => {
    const file = path.normalize(path.join(WWW, decodeURIComponent(new URL(req.url).pathname)));
    if (!file.startsWith(WWW + path.sep)) return new Response('Forbidden', { status: 403 });
    try {
      return new Response(await fs.promises.readFile(file), {
        headers: { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' },
      });
    } catch { return new Response('Not found', { status: 404 }); }
  });
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(['clipboard-sanitized-write', 'persistent-storage'].includes(permission)));
  // Nothing in this app talks to the internet.
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (d, cb) => cb({ cancel: true }));
  createWindow();
});
