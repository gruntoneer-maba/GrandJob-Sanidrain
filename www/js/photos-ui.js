// Photo cards for jobs and surveys: take or pick photos, caption, remove.
// The page needs <div class="card" id="photos-KIND"> for each kind, and the
// hidden file inputs #cam and #gal.
import { db } from './db.js';
import { processPhoto } from './images.js';
import { isDesktop, hasNativeCamera, takeNativePhoto } from './native.js';
import { openDrawing } from './draw.js';
import { h, $, $$, ask, toast, uuid, friendlyError, captureFromCamera, onLeave } from './ui.js';

/** Object URLs for stored blobs, revoked when the screen changes. */
export async function blobUrls(ids) {
  const urls = {};
  for (const id of ids) {
    const rec = await db.getBlob(id);
    if (rec) urls[id] = URL.createObjectURL(rec.blob);
  }
  onLeave(() => Object.values(urls).forEach((u) => URL.revokeObjectURL(u)));
  return urls;
}

/**
 * @param job    the job record (photos live in job.photos with a kind)
 * @param kinds  [{ kind, title, hint }]
 * @param stamp  text (or a function giving it) burned into each photo before the time, e.g. the reference
 * @param label  optional (photo) => text shown on each photo, e.g. "Picture 3"
 * @param onChange optional, called after photos are added, removed or drawn on
 * @returns {{ urls, redraw }}
 */
export async function photoCards(job, kinds, { stamp, label = null, onChange = () => {} }) {
  job.photos = job.photos || [];
  const urls = await blobUrls(job.photos.map((p) => p.id));
  let addingKind = kinds[0].kind;
  const draw = () => {
    for (const { kind, title, hint } of kinds) {
      const list = job.photos.filter((p) => p.kind === kind);
      $(`#photos-${kind}`).innerHTML = `<h2>${h(title)} <span class="count">${list.length ? `(${list.length})` : ''}</span></h2>
        ${list.length ? `<div class="photos">${list.map((p) => `
          <div class="photo"><img src="${urls[p.id] || ''}" alt="${h(p.caption || `${title} photo`)}">
            ${label ? `<span class="photo-no">${h(label(p))}</span>` : ''}
            <button class="remove" data-remove="${h(p.id)}" aria-label="Remove photo">×</button>
            <button class="drawbtn" data-draw="${h(p.id)}">${p.shapes?.length ? 'Edit drawing' : 'Draw on it'}</button>
            <input data-caption="${h(p.id)}" value="${h(p.caption)}" placeholder="Add a caption"></div>`).join('')}</div>`
          : `<p class="hint">${h(hint)}</p>`}
        <div class="photo-add"><button class="btn primary" data-cam="${kind}">Take photo</button><button class="btn" data-gal="${kind}">From gallery</button></div>`;
    }
    $$('[data-cam]').forEach((b) => b.addEventListener('click', async () => {
      addingKind = b.dataset.cam;
      if (hasNativeCamera()) {
        rememberCapture({ jobId: job.id, kind: addingKind, route: location.hash.slice(1) });
        try {
          const shot = await takeNativePhoto();
          if (shot) await addFiles([shot]);
        } catch (e) { toast(friendlyError(e)); }
        forgetCapture();
        return;
      }
      if (!isDesktop()) { rememberCapture({ jobId: job.id, kind: addingKind, route: location.hash.slice(1) }); $('#cam').click(); return; }
      const shot = await captureFromCamera();
      if (shot) addFiles([shot]);
    }));
    $$('[data-gal]').forEach((b) => b.addEventListener('click', () => { addingKind = b.dataset.gal; rememberCapture({ jobId: job.id, kind: addingKind, route: location.hash.slice(1) }); $('#gal').click(); }));
    $$('[data-remove]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await ask({ title: 'Remove this photo?', ok: 'Remove', danger: true }))) return;
      const gone = job.photos.find((p) => p.id === b.dataset.remove);
      job.photos = job.photos.filter((p) => p.id !== b.dataset.remove);
      await db.deleteBlob(b.dataset.remove);
      if (gone?.originalId) await db.deleteBlob(gone.originalId);
      await db.putJob(job);
      draw();
      onChange();
    }));
    $$('[data-draw]').forEach((b) => b.addEventListener('click', async () => {
      const p = job.photos.find((x) => x.id === b.dataset.draw);
      if (!p) return;
      const src = await db.getBlob(p.originalId || p.id);
      if (!src) return;
      const r = await openDrawing({ blob: src.blob, shapes: p.shapes || [], mode: 'photo', title: label ? label(p) : 'Draw on the photo' });
      if (!r) return;
      if (!p.originalId) p.originalId = p.id;
      await db.putBlob({ id: p.originalId, jobId: job.id, kind: 'photo', blob: r.base });
      const nid = uuid();
      await db.putBlob({ id: nid, jobId: job.id, kind: 'photo', blob: r.image });
      if (p.id !== p.originalId) await db.deleteBlob(p.id);
      const old = p.id;
      p.id = nid;
      p.shapes = r.shapes;
      for (const list of [job.survey?.findings, job.survey?.recommendations]) {
        for (const it of list || []) it.photos = (it.photos || []).map((x) => (x === old ? nid : x));
      }
      urls[nid] = URL.createObjectURL(r.image);
      await db.putJob(job);
      draw();
      onChange();
    }));
    $$('[data-caption]').forEach((inp) => inp.addEventListener('change', async () => {
      const p = job.photos.find((x) => x.id === inp.dataset.caption);
      if (p) { p.caption = inp.value; await db.putJob(job); }
    }));
  };
  const addFiles = async (files) => {
    if (!files.length) return;
    toast(files.length > 1 ? `Adding ${files.length} photos…` : 'Adding photo…');
    for (const file of files) {
      try {
        const text = `${typeof stamp === 'function' ? stamp() : stamp}  ${new Date().toLocaleString('en-IE', { dateStyle: 'medium', timeStyle: 'short' })}`;
        const { blob, takenAt } = await processPhoto(file, text);
        const pid = uuid();
        await db.putBlob({ id: pid, jobId: job.id, kind: 'photo', blob });
        job.photos.push({ id: pid, kind: addingKind, caption: '', takenAt });
        urls[pid] = URL.createObjectURL(blob);
      } catch (e) { toast(friendlyError(e)); }
    }
    await db.putJob(job);
    draw();
    onChange();
  };
  $('#cam').addEventListener('change', (e) => { forgetCapture(); addFiles([...e.target.files]); e.target.value = ''; });
  $('#gal').addEventListener('change', (e) => { forgetCapture(); addFiles([...e.target.files]); e.target.value = ''; });
  $('#cam').addEventListener('cancel', forgetCapture);
  $('#gal').addEventListener('cancel', forgetCapture);
  draw();
  return { urls, redraw: draw };
}

export const PHOTO_INPUTS = `<input type="file" id="cam" accept="image/*" capture="environment" hidden>
    <input type="file" id="gal" accept="image/*" multiple hidden>`;

// ---------------------------------------------------------------- if Android closes the app

const CAPTURE_KEY = 'gj.capture';
export function rememberCapture(c) { try { localStorage.setItem(CAPTURE_KEY, JSON.stringify({ ...c, at: Date.now() })); } catch { /* private mode */ } }
export function forgetCapture() { try { localStorage.removeItem(CAPTURE_KEY); } catch { /* ignore */ } }
export function pendingCapture() {
  try {
    const c = JSON.parse(localStorage.getItem(CAPTURE_KEY) || 'null');
    return c && Date.now() - c.at < 2 * 3600e3 ? c : null;
  } catch { return null; }
}

/** Add a photo to a job or survey that isn't on screen (after a restart). */
export async function addPhotoTo(jobId, kind, blob) {
  const job = await db.getJob(jobId);
  if (!job) return false;
  const stamp = kind === 'survey' ? (job.clientRef || job.survey?.ref || job.ref) : job.ref;
  const { blob: out, takenAt } = await processPhoto(blob, `${stamp}  ${new Date().toLocaleString('en-IE', { dateStyle: 'medium', timeStyle: 'short' })}`);
  const pid = uuid();
  await db.putBlob({ id: pid, jobId: job.id, kind: 'photo', blob: out });
  job.photos = [...(job.photos || []), { id: pid, kind, caption: '', takenAt }];
  await db.putJob(job);
  return true;
}
