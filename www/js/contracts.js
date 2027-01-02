// Repeat visits: a contract says what is done, where, and how often (e.g. a
// bait station check every 6 weeks). Each visit is a job (or a survey first);
// when it is signed, the next visit date moves on. Shared records.

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export const UNITS = { days: 'days', weeks: 'weeks', months: 'months' };
export const CONTRACT_STATUS = { active: 'Active', paused: 'Paused', ended: 'Ended' };
export const DUE_SOON_DAYS = 7;

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parse = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
export const todayIso = (now = new Date()) => iso(now);

export function newContract(fields = {}) {
  return {
    id: uid(), name: 'Bait station checks', customerId: '', siteId: '', siteAddress: '', customerName: '', clientId: '',
    every: 6, unit: 'weeks', nextDue: '', engineerId: '', startWith: 'job', jobTitle: '', notes: '',
    status: 'active', lastVisitAt: null, lastJobId: '', visits: 0, ...fields,
  };
}

/** The date `every` `unit`s after `from` (YYYY-MM-DD). Months keep the day, or the month's last day. */
export function addInterval(from, every, unit) {
  const d = parse(from);
  const n = Math.max(1, Math.round(Number(every) || 1));
  if (unit === 'months') {
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + n);
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  } else d.setDate(d.getDate() + n * (unit === 'days' ? 1 : 7));
  return iso(d);
}

export const intervalText = (c) => `Every ${c.every} ${Number(c.every) === 1 ? String(c.unit).replace(/s$/, '') : c.unit}`;

export function daysUntil(date, now = new Date()) {
  return Math.round((parse(date) - parse(todayIso(now))) / 864e5);
}

/** 'overdue' | 'today' | 'soon' (within a week) | 'later' | '' (paused, ended, no date). */
export function dueState(c, now = new Date()) {
  if (c.status !== 'active' || !c.nextDue) return '';
  const d = daysUntil(c.nextDue, now);
  return d < 0 ? 'overdue' : d === 0 ? 'today' : d <= DUE_SOON_DAYS ? 'soon' : 'later';
}

export function dueText(c, now = new Date()) {
  const s = dueState(c, now);
  if (!s) return CONTRACT_STATUS[c.status] || '';
  const d = daysUntil(c.nextDue, now);
  return s === 'overdue' ? `Overdue by ${-d} day${d === -1 ? '' : 's'}` : s === 'today' ? 'Due today' : `Due in ${d} day${d === 1 ? '' : 's'}`;
}

/** Active contracts, soonest first; `mineFirst` puts the given engineer's first. */
export function sortByDue(contracts) {
  return contracts.filter((c) => c.status !== 'ended').sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || (a.nextDue || '9').localeCompare(b.nextDue || '9'));
}

export function dueCount(contracts, now = new Date(), engineerId = '') {
  return contracts.filter((c) => ['overdue', 'today', 'soon'].includes(dueState(c, now)) && (!engineerId || !c.engineerId || c.engineerId === engineerId)).length;
}

/** After a visit is signed: count it and move the next date on from the visit date. */
export function afterVisit(c, visitDate, jobId) {
  const done = String(visitDate || todayIso()).slice(0, 10);
  // A visit done early or late still keeps the rhythm from the day it was done.
  return { ...c, lastVisitAt: visitDate, lastJobId: jobId, visits: (Number(c.visits) || 0) + 1, nextDue: addInterval(done, c.every, c.unit) };
}

/** Reminder times for this device: 8 am on each due date, for the next `days`. */
export function reminderPlan(contracts, { now = new Date(), engineerId = '', days = 120, hour = 8 } = {}) {
  const until = new Date(now.getTime() + days * 864e5);
  const out = [];
  for (const c of contracts) {
    if (c.status !== 'active' || !c.nextDue) continue;
    if (engineerId && c.engineerId && c.engineerId !== engineerId) continue;
    const at = parse(c.nextDue);
    at.setHours(hour, 0, 0, 0);
    if (at > until) continue;
    out.push({ id: reminderId(c.id), contractId: c.id, at: at < now ? null : at, title: `${c.oneOff ? 'Job from HQ today' : 'Repeat visit due'}: ${c.name}`, body: [c.customerName, String(c.siteAddress || '').split('\n')[0]].filter(Boolean).join(', ') });
  }
  return out;
}

/** A stable positive 31-bit number for a contract (notification ids are ints). */
export function reminderId(id) {
  let x = 7;
  for (const ch of String(id)) x = (Math.imul(x, 31) + ch.charCodeAt(0)) | 0;
  return 100000 + (Math.abs(x) % 2000000000);
}
