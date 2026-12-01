// HQ dashboard data. Every device shares a one-line summary of each of its
// surveys and jobs (reference, customer, site, engineer, status) through stock
// sync, so HQ sees all engineers' work on one screen. No photos or reports.
import { db } from './db.js';
import { materialTotals } from './materials.js';

/** The shared summary of a job. */
export function jobSummary(job, { clientName = '', vatRate = 0 } = {}) {
  const sv = job.survey || null;
  const signed = job.status === 'signed';
  return {
    id: job.id,
    ref: job.ref || '',
    title: job.jobTitle || (job.stage === 'survey' ? 'Site survey' : 'Job'),
    stage: signed ? 'signed' : job.stage === 'survey' ? (sv?.status === 'done' ? 'surveyed' : 'survey') : 'job',
    customerName: job.customerName || '',
    site: String(job.siteAddress || '').split('\n')[0].slice(0, 120),
    clientId: job.clientId || '',
    clientName,
    engineerId: job.engineerId || '',
    engineerName: job.engineerSignedName || job.engineerName || '',
    startedAt: job.startedAt || job.createdAt || null,
    surveyedAt: sv?.completedAt || null,
    signedAt: signed ? job.customerSignedAt || job.updatedAt || null : null,
    value: signed ? materialTotals(job.materials || [], vatRate).gross || 0 : 0,
    contractId: job.contractId || '',
  };
}

/** Share (or update) a job's summary. Safe to call at every milestone. */
export async function shareJobSummary(job) {
  try {
    const [{ getClient }, { settings }, { syncSoon }] = await Promise.all([import('./clients.js'), import('./settings.js'), import('./stock-service.js')]);
    const [client, company] = await Promise.all([getClient(job.clientId), settings.company()]);
    const next = jobSummary(job, { clientName: client?.self ? 'Sanidrain' : client?.name || '', vatRate: company.vatRate });
    const cur = await db.getRec('jobsums', job.id);
    const same = cur && Object.keys(next).every((k) => JSON.stringify(cur[k] ?? null) === JSON.stringify(next[k] ?? null));
    if (same) return;
    await db.putShared('jobsum', next);
    syncSoon();
  } catch { /* the dashboard is a convenience: never block a job */ }
}

export async function removeJobSummary(id) {
  try {
    if (await db.getRec('jobsums', id)) await db.deleteShared('jobsum', id);
  } catch { /* nothing to remove */ }
}

const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-CA') : ''); // YYYY-MM-DD, local

/** Figures for the dashboard from the shared summaries. */
export function dashboardFigures(sums, now = new Date()) {
  const today = now.toLocaleDateString('en-CA');
  const live = sums.filter((s) => !s.deleted);
  const signedToday = live.filter((s) => day(s.signedAt) === today).sort((a, b) => (b.signedAt || '').localeCompare(a.signedAt || ''));
  const open = live.filter((s) => s.stage !== 'signed').sort((a, b) => (a.startedAt || '').localeCompare(b.startedAt || ''));
  const startedToday = open.filter((s) => day(s.startedAt) === today);
  // jobs signed per day, last 14 days
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = d.toLocaleDateString('en-CA');
    days.push({ key, label: d.toLocaleDateString('en-IE', { weekday: 'narrow' }), date: d.getDate(), n: live.filter((s) => day(s.signedAt) === key).length });
  }
  const byEngineer = new Map();
  for (const s of live) {
    const k = s.engineerName || 'Unassigned';
    const e = byEngineer.get(k) || { name: k, today: 0, open: 0, week: 0 };
    if (day(s.signedAt) === today) e.today++;
    if (s.stage !== 'signed') e.open++;
    if (s.signedAt && (now - new Date(s.signedAt)) < 7 * 864e5) e.week++;
    byEngineer.set(k, e);
  }
  return {
    signedToday, startedToday, open, days,
    engineers: [...byEngineer.values()].filter((e) => e.today || e.open || e.week).sort((a, b) => b.today - a.today || b.week - a.week || a.name.localeCompare(b.name)),
    valueToday: signedToday.reduce((a, s) => a + (Number(s.value) || 0), 0),
  };
}

export const ageDays = (iso, now = new Date()) => (iso ? Math.max(0, Math.floor((now - new Date(iso)) / 864e5)) : 0);
