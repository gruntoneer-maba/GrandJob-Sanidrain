// HQ review of reports before they go to the customer or client company.
//
// When there is an HQ device in the shared stock folder, an engineer's device
// does not email a finished survey or signed job itself. It writes a review
// package to the shared folder: the whole record and its photos, drawings and
// signatures, signed with the device's own key. HQ devices pick it up, show it
// under "For review", let HQ change it, then HQ emails it. The report then says
// who reviewed it and when.
//
// Each package is one file: review-<jobId>-<kind>.gjreview.json. After HQ has
// sent the report, the file is overwritten with a small "done" marker so the
// folder doesn't fill up with photos. Who reviewed what travels as a signed
// 'review' record through the normal stock sync, so every device knows.

export const REVIEW_SUFFIX = '.gjreview.json';
export const REVIEW_FORMAT = 1;
export const KINDS = ['survey', 'job'];
const MAX_PACKAGE = 60 * 1024 * 1024;

export const reviewId = (jobId, kind) => `${jobId}:${kind}`;
export const reviewFileName = (jobId, kind) => `review-${String(jobId).replace(/[^\w-]/g, '')}-${kind}${REVIEW_SUFFIX}`;
export const kindLabel = (kind) => (kind === 'survey' ? 'survey report' : 'job report');

/** The shared review record: what the For review list and the engineer's status line show. */
export function reviewRecord(job, kind, { status = 'waiting', deviceId = '', clientName = '', prev = null } = {}) {
  return {
    ...(prev || {}),
    id: reviewId(job.id, kind),
    name: job.customerName || firstLine(job.siteAddress) || 'Report',
    jobId: job.id,
    kind,
    status,
    ref: kind === 'survey' ? (job.clientRef || job.survey?.ref || job.ref || '') : (job.ref || ''),
    customerName: job.customerName || '',
    site: firstLine(job.siteAddress),
    clientName,
    engineerName: (kind === 'survey' ? job.survey?.engineerSignedName : job.engineerSignedName) || job.engineerName || '',
    fromDevice: prev?.fromDevice || deviceId,
    sentAt: prev?.sentAt || new Date().toISOString(),
  };
}

const firstLine = (s) => String(s || '').split('\n')[0].trim();

/** The package written to the shared folder (signed by the caller). */
export function buildPackage({ job, kind, blobs, deviceId, deviceName = '', sentAt = new Date().toISOString() }) {
  return {
    app: 'grandjob-sanidrain', format: REVIEW_FORMAT, type: 'review',
    id: reviewId(job.id, kind), jobId: job.id, kind, deviceId, deviceName, sentAt,
    record: job,
    blobs: blobs.map((b) => ({ id: b.id, jobId: b.jobId, kind: b.kind || '', type: b.type || 'image/jpeg', data: b.data })),
  };
}

export const doneMarker = (pkg, by = '') => ({ app: 'grandjob-sanidrain', format: REVIEW_FORMAT, type: 'review', id: pkg.id, jobId: pkg.jobId, kind: pkg.kind, done: true, by, at: new Date().toISOString() });

const str = (v, max = 300) => typeof v === 'string' && v.length > 0 && v.length <= max;

/** Parse and check a package from the shared folder. Returns null if it isn't one we can use. */
export function readPackage(text) {
  if (typeof text !== 'string' || text.length > MAX_PACKAGE) return null;
  let p;
  try { p = JSON.parse(text); } catch { return null; }
  if (!p || p.app !== 'grandjob-sanidrain' || p.type !== 'review' || !KINDS.includes(p.kind) || !str(p.jobId)) return null;
  if (p.id !== reviewId(p.jobId, p.kind)) return null;
  if (p.done) return { ...p, done: true };
  if (!str(p.deviceId) || !str(p.sentAt, 40) || !p.record || typeof p.record !== 'object' || p.record.id !== p.jobId) return null;
  if (!Array.isArray(p.blobs) || p.blobs.length > 2000) return null;
  // Only blobs that belong to this job, with plain ids (no surprises in the database).
  if (!p.blobs.every((b) => b && str(b.id) && b.jobId === p.jobId && typeof b.data === 'string' && /^[\w/+=]*$/.test(b.data.slice(0, 200)))) return null;
  if (p.kind === 'survey' && !p.record.survey) return null;
  return p;
}

/**
 * Put an incoming record together with what this HQ device already has.
 * The engineer's version wins, except where HQ has already reviewed a part:
 * a job sent after its survey was reviewed keeps HQ's reviewed survey.
 */
export function mergeIncoming(local, incoming, kind) {
  if (!local) return { ...incoming, reviewed: incoming.reviewed || {} };
  const out = { ...incoming, reviewed: { ...(incoming.reviewed || {}), ...(local.reviewed || {}) } };
  for (const k of KINDS) {
    if (k === kind) delete out.reviewed[k]; // a fresh copy for review: HQ looks at it again
  }
  if (kind === 'job' && local.reviewed?.survey && local.survey) out.survey = local.survey;
  if (kind === 'survey' && local.stage === 'job' && incoming.stage !== 'job') {
    // HQ already has the job from a later package: keep it, take the new survey.
    return { ...local, survey: incoming.survey, reviewed: { ...out.reviewed } };
  }
  return out;
}

/** Line printed on the report once HQ has reviewed it. */
export function reviewedLine(mark, dotDate = (s) => s) {
  if (!mark?.by) return '';
  return `Reviewed by HQ: ${mark.by}${mark.at ? `, ${dotDate(mark.at)}` : ''}`;
}

/** Statuses shown to people. */
export function statusText(rec) {
  if (!rec) return '';
  if (rec.status === 'waiting') return 'Waiting for HQ review';
  if (rec.status === 'sent') return `Reviewed by ${rec.reviewedBy || 'HQ'} and emailed`;
  if (rec.status === 'approved') return `Reviewed by ${rec.reviewedBy || 'HQ'}`;
  return '';
}

/** Blob ↔ base64, for the package. */
export async function blobToB64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export const b64ToBlob = (b64, type = 'image/jpeg') => new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type });
