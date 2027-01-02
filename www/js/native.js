// Phone features (Capacitor plugins) with browser fallbacks for testing.
const cap = () => (typeof window !== 'undefined' ? window.Capacitor : undefined);
export const isNative = () => !!cap()?.isNativePlatform?.();
/** Windows app (Electron) bridge, see desktop/preload.js. */
const desk = () => (typeof window !== 'undefined' ? window.GrandJobDesktop : undefined);
export const isDesktop = () => !!desk();
/** Running as an installed app (Android or Windows), not in a browser. */
export const isApp = () => isNative() || isDesktop();

function plugin(name) {
  const c = cap();
  if (!c) return undefined;
  return c.Plugins?.[name] || (c.isPluginAvailable?.(name) ? c.registerPlugin?.(name) : undefined);
}
const Native = () => plugin('GrandJobNative');
const Filesystem = () => plugin('Filesystem');
const Share = () => plugin('Share');

// ---------------------------------------------------------------- bytes <-> base64

export function bytesToBase64(bytes) {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}

export function base64ToBytes(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// ---------------------------------------------------------------- files

/**
 * Write bytes to a file in the app's storage, in chunks (backups can be large).
 * @returns {Promise<string>} file:// URI
 */
export async function writeFile(bytes, path, directory = 'CACHE') {
  const fs = Filesystem();
  const CHUNK = 3 * 1024 * 1024; // multiple of 3 so each base64 piece stands alone
  if (!bytes.length) await fs.writeFile({ path, directory, data: '', recursive: true });
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const data = bytesToBase64(bytes.subarray(i, i + CHUNK));
    if (i === 0) await fs.writeFile({ path, directory, data, recursive: true });
    else await fs.appendFile({ path, directory, data });
  }
  const { uri } = await fs.getUri({ path, directory });
  return uri;
}

export async function readFile(path, directory = 'DATA') {
  const { data } = await Filesystem().readFile({ path, directory });
  return typeof data === 'string' ? base64ToBytes(data) : new Uint8Array(await data.arrayBuffer());
}

export async function listFiles(dir, directory = 'DATA') {
  try {
    const { files } = await Filesystem().readdir({ path: dir, directory });
    return files.map((f) => (typeof f === 'string' ? { name: f } : f));
  } catch {
    return [];
  }
}

export async function deleteFile(path, directory = 'DATA') {
  try { await Filesystem().deleteFile({ path, directory }); } catch { /* already gone */ }
}

/** Share any file through Android's share sheet, or download it in a browser. */
export async function shareFile(bytes, fileName, mimeType, title) {
  if (isDesktop()) { await saveCopyAs(bytes, fileName, mimeType); return; }
  if (isNative() && Filesystem() && Share()) {
    const uri = await writeFile(bytes, `share/${fileName}`);
    await Share().share({ title, text: title, files: [uri], dialogTitle: title });
    return;
  }
  downloadBlob(new Blob([bytes], { type: mimeType }), fileName);
}

/** Share a short text (WhatsApp, email…), or copy it where sharing isn't available. Returns 'shared' or 'copied'. */
export async function shareText(text, title) {
  if (isNative() && Share()) { await Share().share({ title, text, dialogTitle: title }); return 'shared'; }
  if (!isDesktop() && navigator.share) {
    try { await navigator.share({ title, text }); return 'shared'; } catch (e) { if (e?.name === 'AbortError') return 'shared'; }
  }
  await copyText(text);
  return 'copied';
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return; } catch { /* fall back */ }
  const t = document.createElement('textarea');
  t.value = text;
  t.setAttribute('readonly', '');
  t.style.position = 'fixed';
  t.style.opacity = '0';
  document.body.appendChild(t);
  t.select();
  document.execCommand('copy');
  t.remove();
}

export function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// ---------------------------------------------------------------- cloud storage / save locations

/** Ask where to keep the backup (Google Drive, OneDrive, Dropbox…). Returns {uri, name, persisted, provider}. */
export async function chooseSaveLocation(fileName, bytes) {
  if (isDesktop()) {
    const folder = await desk().chooseFolder({ title: 'Choose a folder in Google Drive, OneDrive, Dropbox or another synced cloud folder' });
    if (!folder) throw new Error('No location chosen.');
    const r = await desk().writeToFolder({ folder, fileName, bytes });
    return { uri: `folder:${folder}|${fileName}`, name: r.path, persisted: true };
  }
  if (!isNative() || !Native()) throw new Error('Choosing a cloud location works in the Android and Windows apps.');
  const path = bytes ? await writeFile(bytes, `share/${fileName}`) : undefined;
  return Native().createDocument({ fileName, mimeType: 'application/octet-stream', path });
}

export async function writeToSavedLocation(uri, bytes, tmpName = 'drive-upload.gjbackup') {
  if (uri.startsWith('folder:')) {
    if (!isDesktop()) throw new Error('This backup folder is on the Windows PC.');
    const [folder, fileName] = uri.slice(7).split('|');
    return desk().writeToFolder({ folder, fileName, bytes });
  }
  const path = await writeFile(bytes, `share/${tmpName}`);
  try {
    return await Native().writeToUri({ uri, path });
  } finally {
    await deleteFile(`share/${tmpName}`, 'CACHE');
  }
}

export async function canWriteSavedLocation(uri) {
  if (uri?.startsWith('folder:')) return isDesktop() && desk().canWriteFolder({ folder: uri.slice(7).split('|')[0] });
  if (!isNative() || !Native() || !uri) return false;
  try { return (await Native().canWrite({ uri })).canWrite; } catch { return false; }
}

/** Choose a folder for report PDFs. Returns {uri, name, provider}. */
export async function chooseFolder(title) {
  if (isDesktop()) {
    const folder = await desk().chooseFolder({ title });
    if (!folder) throw new Error('No location chosen.');
    return { uri: folder, name: folder, provider: folder };
  }
  if (!isNative() || !Native()) throw new Error('Choosing a folder works in the Android and Windows apps.');
  return Native().pickFolder();
}

/** Write a file into a chosen folder (replacing one with the same name). */
export async function writeIntoFolder(uri, fileName, bytes, mimeType = 'application/pdf') {
  if (isDesktop()) return desk().writeToFolder({ folder: uri, fileName, bytes });
  const tmp = `share/upload-${Date.now()}.tmp`;
  const path = await writeFile(bytes, tmp);
  try {
    return await Native().writeToFolder({ uri, fileName, mimeType, path });
  } finally {
    await deleteFile(tmp, 'CACHE');
  }
}

export async function canWriteFolder(uri) {
  if (!uri) return false;
  if (isDesktop()) return desk().canWriteFolder({ folder: uri });
  if (!isNative() || !Native()) return false;
  try { return (await Native().canWrite({ uri })).canWrite; } catch { return false; }
}

/** Is this stock folder one this device can open? (A Windows path means nothing on a phone, and the other way round.) */
export const folderHere = (where) => !!where && (isDesktop() ? !/^content:/i.test(where) : isNative() && /^content:/i.test(where));

/** Stock sync's shared folder, with the same calls on Windows and Android. */
export function folderBridge() {
  if (isDesktop()) return desk();
  const call = async (fn) => {
    try { return await fn(); } catch (e) {
      if (e?.code === 'NO_ACCESS') throw new Error('GrandJob Sanidrain can’t open the stock folder any more. Choose it again in Stock locations and sync.');
      throw e;
    }
  };
  return {
    listFolder: ({ folder }) => call(async () => (await Native().listFolder({ uri: folder })).files),
    readFolderFile: ({ folder, name, id, size }) => call(() => Native().readFolderFile({ uri: folder, name, id, size })),
    writeToFolder: ({ folder, fileName, bytes }) => call(async () => {
      const tmp = `share/stock-${Date.now()}.tmp`;
      const path = await writeFile(bytes, tmp);
      try {
        return await Native().writeToFolder({ uri: folder, fileName, mimeType: 'application/json', path, exactName: true });
      } finally {
        await deleteFile(tmp, 'CACHE');
      }
    }),
  };
}

/** Save a one-off copy anywhere the user picks. */
export async function saveCopyAs(bytes, fileName, mimeType) {
  if (isDesktop()) {
    const ext = fileName.split('.').pop();
    const r = await desk().saveAs({ fileName, bytes, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (!r) throw new Error('No location chosen.');
    return r;
  }
  if (!isNative() || !Native()) { downloadBlob(new Blob([bytes], { type: mimeType }), fileName); return { name: fileName }; }
  const path = await writeFile(bytes, `share/${fileName}`);
  return Native().saveCopy({ fileName, mimeType, path });
}

// ---------------------------------------------------------------- email

export const canSendSmtp = () => isDesktop() || (isNative() && !!Native());

/** Send through SMTP. attachments: [{bytes, filename, mimeType}]
 *  With smtp.auth === 'microsoft' it signs in to Microsoft 365 with a token
 *  (XOAUTH2) instead of a password, retrying once with a fresh token. */
export async function sendSmtp(smtp, mail) {
  if (smtp.auth !== 'microsoft') return sendSmtpOnce(smtp, mail);
  const { mailAccessToken, MS_MAIL } = await import('./mail-auth.js');
  const viaMs = (a) => ({ ...smtp, host: MS_MAIL.host, port: MS_MAIL.port, security: 'starttls', username: a.account, password: '', oauthToken: a.accessToken });
  try {
    return await sendSmtpOnce(viaMs(await mailAccessToken()), mail);
  } catch (e) {
    if (!/sign|auth|535|password|token/i.test(String(e.message || e))) throw e;
    return sendSmtpOnce(viaMs(await mailAccessToken({ force: true })), mail);
  }
}

async function sendSmtpOnce(smtp, { to, cc = [], subject, text, attachments = [] }) {
  if (isDesktop()) {
    const r = await desk().sendMail({
      host: smtp.host, port: Number(smtp.port) || 587, security: smtp.security,
      username: smtp.username, password: smtp.password, oauthToken: smtp.oauthToken || '',
      from: smtp.fromEmail, fromName: smtp.fromName, replyTo: smtp.replyTo || '',
      to, cc, subject, text,
      attachments: attachments.map((a) => ({ bytes: a.bytes, filename: a.filename, mimeType: a.mimeType })),
    });
    if (!r.ok) throw new Error(r.error);
    return;
  }
  const files = [];
  for (const a of attachments) {
    files.push({ path: await writeFile(a.bytes, `mail/${a.filename}`), filename: a.filename, mimeType: a.mimeType });
  }
  try {
    await Native().sendMail({
      host: smtp.host, port: Number(smtp.port) || 587, security: smtp.security,
      username: smtp.username, password: smtp.password, oauthToken: smtp.oauthToken || '',
      from: smtp.fromEmail, fromName: smtp.fromName, replyTo: smtp.replyTo || '',
      to, cc, subject, text, attachments: files,
    });
  } finally {
    for (const a of attachments) await deleteFile(`mail/${a.filename}`, 'CACHE');
  }
}

/** Open the phone's email app with everything filled in. */
export async function composeEmail({ to, cc = [], subject, text, attachment }) {
  if (isDesktop()) {
    await desk().composeEmail({ to, cc, subject, text, fileName: attachment?.filename, bytes: attachment?.bytes });
    return 'app';
  }
  if (isNative() && Native()) {
    const path = attachment ? await writeFile(attachment.bytes, `share/${attachment.filename}`) : undefined;
    await Native().composeEmail({ to, cc, subject, text, path, mimeType: attachment?.mimeType || 'application/pdf' });
    return 'app';
  }
  if (attachment) downloadBlob(new Blob([attachment.bytes], { type: attachment.mimeType }), attachment.filename);
  const q = new URLSearchParams({ subject, body: text, ...(cc.length ? { cc: cc.join(',') } : {}) });
  window.location.href = `mailto:${to.map(encodeURIComponent).join(',')}?${q.toString().replace(/\+/g, '%20')}`;
  return 'mailto';
}

export async function hideSplash() {
  try { await plugin('SplashScreen')?.hide(); } catch { /* optional */ }
}

// ---------------------------------------------------------------- backups kept on this device

export async function saveLocalBackup(name, bytes) {
  if (isDesktop()) return desk().saveLocalBackup({ name, bytes });
  return writeFile(bytes, `backups/${name}`, 'DATA');
}

export async function listLocalBackupFiles() {
  if (isDesktop()) return desk().listLocalBackups();
  if (!isNative()) return [];
  return (await listFiles('backups')).filter((f) => f.name.endsWith('.gjbackup'));
}

export async function readLocalBackupFile(name) {
  if (isDesktop()) return desk().readLocalBackup({ name });
  return readFile(`backups/${name}`);
}

export async function deleteLocalBackupFile(name) {
  if (isDesktop()) return desk().deleteLocalBackup({ name });
  return deleteFile(`backups/${name}`);
}

// ---------------------------------------------------------------- maps

/** Google Maps link for an address (opens the Maps app on Android). */
export const mapsUrl = (query) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(String(query || '').replace(/\s*\n\s*/g, ', '))}`;

export async function openMaps(query) {
  const url = mapsUrl(query);
  if (isNative() && Native()) {
    try { await Native().openUrl({ url }); return; } catch { /* fall back to the browser */ }
  }
  window.open(url, '_blank', 'noopener');
}

// ---------------------------------------------------------------- camera (Android)
//
// The camera app runs outside GrandJob. On phones short of memory Android may
// close GrandJob while the camera is open; the Camera plugin then hands the
// photo back when the app restarts (appRestoredResult), so nothing is lost.

const CameraPlugin = () => plugin('Camera');
export const hasNativeCamera = () => isNative() && !!CameraPlugin();

const blobFrom = async (webPath) => {
  const r = await fetch(webPath);
  if (!r.ok) throw new Error('Could not read the photo');
  return r.blob();
};

/** Take a photo with the phone's camera. Resolves a Blob, or null if cancelled. */
export async function takeNativePhoto() {
  try {
    const r = await CameraPlugin().getPhoto({
      source: 'CAMERA', resultType: 'uri', quality: 85, width: 2000, correctOrientation: true, saveToGallery: false, allowEditing: false,
    });
    return r?.webPath ? blobFrom(r.webPath) : null;
  } catch (e) {
    if (/cancel/i.test(e?.message || '')) return null;
    throw e;
  }
}

/** Called with the photo when the app was restarted while the camera was open. */
export function onRestoredPhoto(fn) {
  plugin('App')?.addListener?.('appRestoredResult', async (ev) => {
    if (ev?.pluginId !== 'Camera' || !ev.success || !ev.data?.webPath) return;
    try { fn(await blobFrom(ev.data.webPath)); } catch { /* photo gone */ }
  });
}
