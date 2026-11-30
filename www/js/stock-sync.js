// Stock sync through a shared folder (OneDrive/SharePoint, Google Drive,
// Dropbox, or a synced folder on a Windows PC).
//
// Each device writes ONE file of its own: <deviceId>.gjsync.json, holding
// every change it has made (stock moves, catalogue edits, van requests).
// It never edits anyone else's file, so nothing can clash. Syncing = write
// my file, read everybody else's, add in any changes not seen before.

export const FILE_SUFFIX = '.gjsync.json';
export const FORMAT = 1;
export const APP = 'grandjob-sanidrain';

/**
 * One sync round.
 * @param adapter  {list(): [{name, modified}], read(name): string, write(name, text)}
 * @param store    {deviceId, deviceName, eventsToPublish(devicesInFolder: Set), importEvents(events) → count,
 *                  seen: {get(): Object, set(Object)}, after?(): void}
 */
const MAX_FILE = 25 * 1024 * 1024;
const MAX_EVENTS = 250000;
const str = (v, max = 300) => typeof v === 'string' && v.length > 0 && v.length <= max;
const obj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Keep only well-formed events from another device's file. The shared folder
 *  is written by other people's devices, so nothing in it is trusted blindly. */
export function cleanEvents(events) {
  const good = [];
  let dropped = 0;
  for (const e of Array.isArray(events) ? events.slice(0, MAX_EVENTS) : []) {
    const d = obj(e) && obj(e.data) ? e.data : null;
    let ok = d && str(e.id) && str(e.deviceId || 'x') && (e.at === undefined || str(e.at, 40));
    if (ok && e.type === 'move') {
      ok = str(d.id) && str(d.materialId) && str(d.location || 'warehouse', 120)
        && typeof d.delta === 'number' && Number.isFinite(d.delta) && Math.abs(d.delta) < 1e7;
    } else if (ok && e.type === 'material') {
      ok = str(d.id) && (d.name === undefined || str(d.name, 500));
    } else if (ok && e.type === 'request') {
      ok = str(d.id) && (d.items === undefined || Array.isArray(d.items));
    } else ok = false;
    if (ok) good.push(e); else dropped++;
  }
  return { events: good, dropped };
}

export async function syncOnce(adapter, store) {
  const own = `${store.deviceId}${FILE_SUFFIX}`;
  const files = (await adapter.list()).filter((f) => f.name.endsWith(FILE_SUFFIX));
  const others = files.filter((f) => f.name !== own);

  // 1. Read every other device's file that changed since last time.
  const seen = { ...(await store.seen.get()) };
  let imported = 0;
  const problems = [];
  for (const f of others) {
    if (seen[f.name] && seen[f.name] === f.modified) continue;
    try {
      const text = await adapter.read(f);
      if (text.length > MAX_FILE) throw new Error('file is too large to be a GrandJob Sanidrain sync file');
      const doc = JSON.parse(text);
      if (!obj(doc) || doc.app !== APP || !Array.isArray(doc.events)) throw new Error('not a GrandJob Sanidrain sync file');
      if (doc.format > FORMAT) throw new Error('made by a newer GrandJob Sanidrain, update this device');
      const { events, dropped } = cleanEvents(doc.events);
      if (dropped) problems.push(`${f.name}: ${dropped} damaged change${dropped === 1 ? '' : 's'} skipped`);
      imported += await store.importEvents(events);
      seen[f.name] = f.modified;
    } catch (e) {
      problems.push(`${f.name}: ${e.message || e}`);
    }
  }
  await store.seen.set(seen);

  // 2. Publish this device's changes, plus any changes from devices that have
  //    no file in the folder (e.g. history restored from an old phone's backup),
  //    so nothing is ever stranded. Duplicates are harmless: events merge by id.
  const present = new Set(others.map((f) => f.name.slice(0, -FILE_SUFFIX.length)));
  const events = (await store.eventsToPublish(present)).sort((a, b) => (a.at || '').localeCompare(b.at || ''));
  await adapter.write(own, JSON.stringify({
    format: FORMAT, app: APP, deviceId: store.deviceId, deviceName: store.deviceName || '',
    updatedAt: new Date().toISOString(), events,
  }));

  if (store.after) await store.after(imported);
  return { published: events.length, imported, devices: others.length + 1, problems };
}

// ---------------------------------------------------------------------------
// Adapters. `http(url, {method, headers, body})` → {status, text()} (fetch-like);
// `token()` → current access token (refreshing if needed).
// ---------------------------------------------------------------------------

async function ok(res, what) {
  if (res.status >= 200 && res.status < 300) return res;
  let detail = '';
  try { detail = (await res.text()).slice(0, 300); } catch { /* ignore */ }
  const err = new Error(`${what} failed (${res.status})${detail ? `: ${detail}` : ''}`);
  err.status = res.status;
  throw err;
}

/** Windows: a folder kept in sync by the OneDrive / Google Drive / Dropbox desktop app. */
export function folderAdapter(bridge, folder) {
  return {
    list: () => bridge.listFolder({ folder }),
    read: (f) => bridge.readFolderFile({ folder, name: f.name }),
    write: (name, text) => bridge.writeToFolder({ folder, fileName: name, bytes: new TextEncoder().encode(text) }),
  };
}

/** Microsoft 365: OneDrive or a SharePoint document library (Graph API). */
export function oneDriveAdapter({ http, token, driveId, itemId }) {
  const G = 'https://graph.microsoft.com/v1.0';
  const auth = async (extra = {}) => ({ Authorization: `Bearer ${await token()}`, ...extra });
  return {
    async list() {
      const out = [];
      let url = `${G}/drives/${driveId}/items/${itemId}/children?$select=id,name,lastModifiedDateTime,size&$top=999`;
      while (url) {
        const res = await ok(await http(url, { headers: await auth() }), 'Listing the shared folder');
        const j = JSON.parse(await res.text());
        for (const it of j.value || []) out.push({ name: it.name, id: it.id, modified: it.lastModifiedDateTime });
        url = j['@odata.nextLink'] || null;
      }
      return out;
    },
    async read(f) {
      const res = await ok(await http(`${G}/drives/${driveId}/items/${f.id}/content`, { headers: await auth() }), `Reading ${f.name}`);
      return res.text();
    },
    async write(name, text) {
      const url = `${G}/drives/${driveId}/items/${itemId}:/${encodeURIComponent(name)}:/content`;
      await ok(await http(url, { method: 'PUT', headers: await auth({ 'Content-Type': 'text/plain' }), body: text }), 'Saving to the shared folder');
    },
  };
}

/** Turn a OneDrive / SharePoint sharing link into Graph's share id. */
export function graphShareId(link) {
  const b64 = btoa(unescape(encodeURIComponent(link.trim()))).replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-');
  return `u!${b64}`;
}

export async function resolveOneDriveFolder({ http, token, link }) {
  const res = await ok(await http(`https://graph.microsoft.com/v1.0/shares/${graphShareId(link)}/driveItem?$select=id,name,folder,parentReference`, {
    headers: { Authorization: `Bearer ${await token()}`, Prefer: 'redeemSharingLink' },
  }), 'Opening the shared folder link');
  const it = JSON.parse(await res.text());
  if (!it.folder) throw new Error('That link is to a file. Share the folder instead.');
  return { driveId: it.parentReference.driveId, itemId: it.id, name: it.name };
}

/** Google Drive (My Drive or a shared drive). */
export function googleDriveAdapter({ http, token, folderId }) {
  const D = 'https://www.googleapis.com/drive/v3';
  const U = 'https://www.googleapis.com/upload/drive/v3';
  const auth = async (extra = {}) => ({ Authorization: `Bearer ${await token()}`, ...extra });
  let ids = {};
  const adapter = {
    async list() {
      const out = [];
      let pageToken = '';
      do {
        const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
        const url = `${D}/files?q=${q}&fields=nextPageToken,files(id,name,modifiedTime)&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${pageToken ? `&pageToken=${pageToken}` : ''}`;
        const res = await ok(await http(url, { headers: await auth() }), 'Listing the shared folder');
        const j = JSON.parse(await res.text());
        for (const f of j.files || []) out.push({ name: f.name, id: f.id, modified: f.modifiedTime });
        pageToken = j.nextPageToken || '';
      } while (pageToken);
      ids = Object.fromEntries(out.map((f) => [f.name, f.id]));
      return out;
    },
    async read(f) {
      const res = await ok(await http(`${D}/files/${f.id}?alt=media&supportsAllDrives=true`, { headers: await auth() }), `Reading ${f.name}`);
      return res.text();
    },
    async write(name, text) {
      if (!ids[name]) await adapter.list();
      if (ids[name]) {
        await ok(await http(`${U}/files/${ids[name]}?uploadType=media&supportsAllDrives=true`, {
          method: 'PATCH', headers: await auth({ 'Content-Type': 'application/json' }), body: text,
        }), 'Saving to the shared folder');
        return;
      }
      const boundary = `gj${Date.now()}`;
      const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folderId], mimeType: 'application/json' })}\r\n`
        + `--${boundary}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${boundary}--`;
      const res = await ok(await http(`${U}/files?uploadType=multipart&supportsAllDrives=true&fields=id`, {
        method: 'POST', headers: await auth({ 'Content-Type': `multipart/related; boundary=${boundary}` }), body,
      }), 'Saving to the shared folder');
      ids[name] = JSON.parse(await res.text()).id;
    },
  };
  return adapter;
}

export function googleFolderId(linkOrId) {
  const s = String(linkOrId || '').trim();
  const m = s.match(/folders\/([\w-]{10,})/) || s.match(/[?&]id=([\w-]{10,})/);
  if (m) return m[1];
  if (/^[\w-]{10,}$/.test(s)) return s;
  throw new Error('Paste the Google Drive folder link (it contains /folders/…).');
}

/** Dropbox (personal or team folder). Paths must be sent ASCII-safe in the API header. */
export const dropboxArg = (obj) => JSON.stringify(obj).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** Dropbox teams with a team space: paths start at the team root, not the member's own folder. */
export const dropboxPathRoot = (rootInfo) => (rootInfo && rootInfo.root_namespace_id && rootInfo.root_namespace_id !== rootInfo.home_namespace_id
  ? JSON.stringify({ '.tag': 'root', root: String(rootInfo.root_namespace_id) }) : '');

export function dropboxAdapter({ http, token, path, pathRoot = '' }) {
  const folder = `/${String(path || '').replace(/^\/+|\/+$/g, '')}`;
  const auth = async (extra = {}) => ({ Authorization: `Bearer ${await token()}`, ...(pathRoot ? { 'Dropbox-API-Path-Root': pathRoot } : {}), ...extra });
  return {
    async list() {
      const out = [];
      let res = await ok(await http('https://api.dropboxapi.com/2/files/list_folder', {
        method: 'POST', headers: await auth({ 'Content-Type': 'application/json' }), body: JSON.stringify({ path: folder, limit: 2000 }),
      }), 'Listing the shared folder');
      let j = JSON.parse(await res.text());
      for (;;) {
        for (const e of j.entries || []) if (e['.tag'] === 'file') out.push({ name: e.name, id: e.id, modified: e.rev || e.server_modified, path: e.path_lower });
        if (!j.has_more) break;
        res = await ok(await http('https://api.dropboxapi.com/2/files/list_folder/continue', {
          method: 'POST', headers: await auth({ 'Content-Type': 'application/json' }), body: JSON.stringify({ cursor: j.cursor }),
        }), 'Listing the shared folder');
        j = JSON.parse(await res.text());
      }
      return out;
    },
    async read(f) {
      const res = await ok(await http('https://content.dropboxapi.com/2/files/download', {
        method: 'POST', headers: await auth({ 'Dropbox-API-Arg': dropboxArg({ path: f.path || `${folder}/${f.name}` }) }),
      }), `Reading ${f.name}`);
      return res.text();
    },
    async write(name, text) {
      await ok(await http('https://content.dropboxapi.com/2/files/upload', {
        method: 'POST',
        headers: await auth({ 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': dropboxArg({ path: `${folder}/${name}`, mode: 'overwrite', mute: true }) }),
        body: new TextEncoder().encode(text),
      }), 'Saving to the shared folder');
    },
  };
}
