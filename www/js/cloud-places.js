// Cloud storage places: where backups and report PDFs are copied to.
//
// Backups can go to up to three places at once, in any cloud service:
//   Android: any app in the system "Save to" picker (Google Drive, OneDrive,
//            Dropbox, Box, Nextcloud, MEGA, pCloud…). The same file is updated
//            every time.
//   Windows: a folder inside a synced cloud folder (Google Drive for desktop,
//            OneDrive, Dropbox, iCloud for Windows, Box Drive…).
// Report and survey PDFs can be copied automatically once signed:
//   'folder' Windows synced cloud folder (any service)
//   'tree'   Android folder from an app that offers folders (Nextcloud, OneDrive, …)
//   'google' Android: straight into a Google Drive folder, signing in with Google
// Uploads that fail (no signal) wait in a queue and are retried.

export const MAX_BACKUP_PLACES = 3;

const KNOWN = [
  [/google|gdrive|my ?drive|com\.google\.android\.apps\.docs/i, 'Google Drive'],
  [/onedrive|skydrive|sharepoint|microsoft/i, 'OneDrive'],
  [/dropbox/i, 'Dropbox'],
  [/icloud/i, 'iCloud Drive'],
  [/nextcloud/i, 'Nextcloud'],
  [/owncloud/i, 'ownCloud'],
  [/pcloud/i, 'pCloud'],
  [/mega\.(privacy|nz)|[\\/]mega[\\/]|^mega$/i, 'MEGA'],
  [/synology/i, 'Synology Drive'],
  [/com\.box\.|box\.android|[\\/]box[\\/]|^box$/i, 'Box'],
  [/sync\.com|[\\/]sync[\\/]/i, 'Sync.com'],
  [/proton/i, 'Proton Drive'],
];

/** "Google Drive", "Dropbox"… from a picker address or a folder path; '' when unknown. */
export function providerName(where) {
  const s = String(where || '');
  if (!s) return '';
  for (const [re, name] of KNOWN) if (re.test(s)) return name;
  return '';
}

/** Places that are on this phone rather than in a cloud service. */
export function isLocalOnly(where) {
  return /com\.android\.(externalstorage|providers\.downloads|providers\.media)/i.test(String(where || ''));
}

/** A short label for a place: "Dropbox · backup.gjbackup". */
export function placeLabel(p) {
  const who = p.provider || providerName(p.uri) || (isLocalOnly(p.uri) ? 'This device' : 'Cloud');
  return p.name ? `${who} · ${p.name.split(/[\\/]/).pop()}` : who;
}

/** Backup places, moving the older single "Google Drive" link into the list. */
export function backupPlaces(b) {
  const list = Array.isArray(b?.places) ? b.places.filter((p) => p && p.uri) : [];
  if (!list.length && b?.driveUri) {
    list.push({ uri: b.driveUri, name: b.driveName || '', provider: providerName(b.driveUri) || providerName(b.driveName) || 'Google Drive', lastAt: b.lastDriveAt || null, error: null });
  }
  return list.slice(0, MAX_BACKUP_PLACES);
}

export function addPlace(list, place) {
  const rest = list.filter((p) => p.uri !== place.uri);
  if (rest.length >= MAX_BACKUP_PLACES) throw new Error(`You can save backups to up to ${MAX_BACKUP_PLACES} places. Remove one first.`);
  return [...rest, place];
}

export const REPORT_FOLDER = 'Sanidrain reports';

export const DEFAULT_REPORT_CLOUD = {
  mode: 'off', // 'off' | 'folder' | 'tree' | 'google'
  uri: '', // folder path (Windows) or folder address (Android)
  name: '',
  provider: '',
  folderId: '', // Google Drive folder
  account: '',
  surveys: true,
  jobs: true,
  lastAt: null,
  lastError: null,
};

/** Should this report be copied to the cloud automatically? */
export function wantsCopy(cfg, kind) {
  if (!cfg || cfg.mode === 'off') return false;
  return kind === 'survey' ? cfg.surveys !== false : cfg.jobs !== false;
}

/** Add an upload to the queue (one entry per report; the newest wins). */
export function queueAdd(queue, item) {
  const key = `${item.kind}:${item.jobId}`;
  return [...(queue || []).filter((q) => `${q.kind}:${q.jobId}` !== key), { ...item, tries: 0 }];
}
