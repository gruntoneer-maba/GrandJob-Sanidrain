// Deactivating devices: the rules (no storage or screens here).
//
// An HQ device signs a small "off" or "on" record for another device. The
// records travel in the sync files, next to the stock records, and every
// device passes on the ones it knows. A device that finds itself switched off
// sends its last work, then shows only the "deactivated" screen. Nothing on it
// is erased, and an "on" record from any HQ device opens it again.
//
// Record: { id, type: 'device', deviceId: the HQ device, at, data: { id: the device, off, by }, sig }

const str = (v, max = 300) => typeof v === 'string' && v.length > 0 && v.length <= max;
const isoDate = (v) => str(v, 30) && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v);

/** Only well-formed records (the shared folder is written by other devices). */
export function cleanLocks(list) {
  return (Array.isArray(list) ? list.slice(0, 2000) : []).filter((r) => r && typeof r === 'object' && r.type === 'device'
    && str(r.id, 700) && str(r.deviceId) && isoDate(r.at) && str(r.sig, 200)
    && r.data && typeof r.data === 'object' && str(r.data.id) && typeof r.data.off === 'boolean'
    && (r.data.by === undefined || r.data.by === '' || str(r.data.by, 120))
    && r.data.id !== r.deviceId); // a device can't switch itself on or off
}

const pair = (r) => JSON.stringify([r.deviceId, r.data.id]);

/** Keep the newest record from each HQ device about each device. */
export function mergeLocks(have, more) {
  const map = new Map();
  for (const r of [...(have || []), ...(more || [])]) {
    const cur = map.get(pair(r));
    if (!cur || cur.at < r.at) map.set(pair(r), r);
  }
  return [...map.values()];
}

/**
 * Who is switched off now: Map deviceId → { at, by, off: true }.
 * Read in time order, so the newest decision wins, and a device that was
 * already switched off can't switch others off (or on).
 */
export function lockedDevices(records) {
  const off = new Map();
  const sorted = [...(records || [])].sort((a, b) => a.at.localeCompare(b.at) || a.deviceId.localeCompare(b.deviceId));
  for (const r of sorted) {
    if (off.has(r.deviceId)) continue;
    if (r.data.off) off.set(r.data.id, { off: true, at: r.at, by: r.data.by || '' });
    else off.delete(r.data.id);
  }
  return off;
}

/** A time for a new record that is later than every record about that device, even if a clock is wrong. */
export function nextLockTime(records, deviceId, now = Date.now()) {
  const last = Math.max(0, ...(records || []).filter((r) => r.data.id === deviceId).map((r) => Date.parse(r.at)));
  return new Date(Math.max(now, last + 1)).toISOString();
}
