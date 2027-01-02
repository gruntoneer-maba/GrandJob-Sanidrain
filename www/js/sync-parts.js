// Keeping stock sync files small, without losing anything.
//
// A device's sync file holds every change it ever made, so it only grows. Once
// it passes SPLIT_AT, its oldest records are moved, unchanged and still signed,
// into "history files" next to it: <deviceId>.a0001.gjsync.json, .a0002… A
// history file is then left alone, so other devices read it once and never again.
//
// Nothing is added up or thrown away. Every record keeps its id, so stock totals
// can't drift, however long a device was offline. History files are ordinary sync
// files, so older versions of the app read them too.

const MB = 1024 * 1024;
export const SPLIT_AT = 4 * MB; // Google's simple upload is meant for files up to 5 MB
export const PART_SIZE = 3 * MB;
export const FORCE_AT = 15 * MB; // other devices refuse files over 25 MB, so don't wait for updates past this
const QUIET_DAYS = 30; // a device silent this long doesn't hold the split back
const REWRITE_AFTER = 10 * 60 * 1000; // cloud folders can be slow to list a new file

const PART = /^(.+)\.a(\d{4,})\.gjsync\.json$/;

/** {device, n} for a history file's name, null for anything else. */
export function partOf(name) {
  const m = PART.exec(String(name));
  return m ? { device: m[1], n: Number(m[2]) } : null;
}
export const partName = (device, n) => `${device}.a${String(n).padStart(4, '0')}.gjsync.json`;

const bytes = (s) => new TextEncoder().encode(s).length;
export const eventBytes = (events) => events.reduce((n, e) => n + bytes(JSON.stringify(e)) + 1, 0);

/** Take the oldest records off the front until what's left is under `splitAt`. */
export function cutParts(events, { splitAt = SPLIT_AT, partSize = PART_SIZE } = {}) {
  const sizes = events.map((e) => bytes(JSON.stringify(e)) + 1);
  let left = sizes.reduce((a, b) => a + b, 0);
  const parts = [];
  let i = 0;
  while (left > splitAt && i < events.length) {
    const from = i;
    let size = 0;
    while (i < events.length && (i === from || size + sizes[i] <= partSize)) size += sizes[i++];
    parts.push(events.slice(from, i));
    left -= size;
  }
  return { parts, rest: events.slice(i) };
}

/**
 * Names of devices that still run a version from before history files. That
 * version reads them correctly, but would warn that records went missing.
 */
export function notReady(trust, { inFolder, off = new Map(), now = Date.now() }) {
  return Object.entries(trust)
    .filter(([id, t]) => inFolder.has(id) && !t.self && !t.blocked && !off.has(id) && !t.canSplit
      && now - (Date.parse(t.fileAt || t.lastSeen || '') || 0) < QUIET_DAYS * 86400000)
    .map(([, t]) => t.name || 'Unnamed device');
}

/**
 * Look after this device's history files and make new ones when needed.
 * @param ctx {store, adapter, files (own history files in the folder), events (to publish, signed, oldest first),
 *             build(events, n) → text, parse(text) → verified events, waitFor: [names], problems, limits?, now?}
 * @returns {{events, names, size, waiting}} what goes in the main file
 */
export async function keepParts({ store, adapter, files, events, build, parse, waitFor, problems, frozen = false, limits = {}, now = Date.now() }) {
  const splitAt = limits.splitAt || SPLIT_AT;
  const forceAt = limits.forceAt || FORCE_AT;
  let own = ((await store.parts.get()) || []).map((p) => ({ ...p }));
  const listed = new Map(files.map((f) => [f.name, f]));
  const save = () => store.parts.set(own);

  if (!frozen && (own.length || files.length)) {
    let have = await store.eventIds();
    /** Put back records that are in a history file but not on this device (after restoring a backup). */
    const recover = async (list) => {
      const lost = list.filter((e) => !have.has(e.id));
      if (!lost.length) return;
      await store.importEvents(lost); // skips anything that was deleted on purpose
      have = await store.eventIds();
    };
    for (const f of files) {
      if (own.some((p) => p.name === f.name)) continue;
      try {
        const list = await parse(await adapter.read(f));
        await recover(list);
        own.push({ name: f.name, ids: list.map((e) => e.id).filter((id) => have.has(id)), at: now, modified: f.modified });
      } catch (e) { problems.push(`${f.name}: ${e.message || e}`); }
    }
    for (const p of own) {
      const f = listed.get(p.name);
      let rewrite = !f && now - (p.at || 0) > REWRITE_AFTER;
      try {
        if (f) {
          const altered = p.modified !== f.modified; // also true once after writing it, which checks the upload
          if (altered || p.ids.some((id) => !have.has(id))) {
            let list = null;
            const text = await adapter.read(f);
            try { list = await parse(text); } catch { /* damaged: written again below */ }
            if (list) await recover(list.filter((e) => p.ids.includes(e.id)));
            const inFile = new Set((list || []).map((e) => e.id));
            rewrite = !list || p.ids.some((id) => !inFile.has(id) || !have.has(id));
          }
          p.modified = f.modified;
        }
        if (!rewrite) continue;
        // A customer deleted everywhere must leave the history files as well.
        const ids = p.ids.filter((id) => have.has(id));
        await adapter.write(p.name, build(await store.getEvents(ids), partOf(p.name).n));
        Object.assign(p, { ids, at: now, modified: null });
      } catch (e) { problems.push(`${p.name}: ${e.message || e}`); }
    }
    await save();
  }

  const stored = new Set(own.flatMap((p) => p.ids));
  let main = events.filter((e) => !stored.has(e.id));
  let size = eventBytes(main);
  let waiting = [];
  if (!frozen && size > splitAt) {
    if (waitFor.length && size < forceAt) waiting = waitFor;
    else {
      const cut = cutParts(main, limits);
      let n = Math.max(0, ...own.map((p) => partOf(p.name).n), ...files.map((f) => partOf(f.name).n));
      // History file first, main file after: if this stops half way, records are in both, never in neither.
      for (const list of cut.parts) {
        const name = partName(store.deviceId, ++n);
        await adapter.write(name, build(list, n));
        own.push({ name, ids: list.map((e) => e.id), at: now, modified: null });
        await save();
      }
      main = cut.rest;
      size = eventBytes(main);
    }
  }
  return { events: main, names: own.map((p) => p.name), size, waiting };
}
