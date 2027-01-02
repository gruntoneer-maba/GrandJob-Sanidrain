// One-off jobs HQ assigns to an engineer. They travel as repeat-visit records
// (type "contract") marked `oneOff`, so phones on an older version still take
// them in, show them under Repeat visits and can start them.
// HQ writes the record. Progress isn't written to it by engineers: it comes from
// the job summaries every device already shares (jobsums, by contractId).
import { newContract, dueState, dueText } from './contracts.js';

export const isOneOff = (c) => !!c?.oneOff;
export const repeatVisits = (contracts) => contracts.filter((c) => !isOneOff(c));

export function newAssignment(fields = {}) {
  return newContract({
    name: '', startWith: 'survey', oneOff: true, engineerName: '', assignedAt: null, assignedBy: '',
    // Apart from `notes`, which older versions print on the customer's report.
    instructions: '',
    // Older versions move the date on after signing: far enough that it doesn't come back.
    every: 120, unit: 'months', ...fields,
  });
}

const norm = (s) => String(s || '').trim().toLowerCase();
/** Is it for this engineer? By name too: an engineer added by hand on a phone has another id there. */
export const isFor = (c, engineer) => !engineer || c.engineerId === engineer.id || (!!norm(c.engineerName) && norm(c.engineerName) === norm(engineer.name));

/** { state: 'waiting'|'started'|'done'|'cancelled', sum } from the shared job summaries. */
export function assignmentState(c, sums = []) {
  const theirs = sums.filter((s) => s.contractId === c.id && !s.deleted);
  const signed = theirs.find((s) => s.stage === 'signed') || null;
  if (c.doneAt || signed) return { state: 'done', sum: signed || theirs.find((s) => s.id === c.lastJobId) || null };
  if (c.status === 'ended') return { state: 'cancelled', sum: null };
  return theirs.length ? { state: 'started', sum: theirs[0] } : { state: 'waiting', sum: null };
}

export function assignmentText(c, sums = [], now = new Date()) {
  const { state, sum } = assignmentState(c, sums);
  if (state === 'done') return 'Done';
  if (state === 'cancelled') return 'Cancelled';
  if (state === 'started') return sum.stage === 'surveyed' ? 'Surveyed' : 'Started';
  return dueText(c, now);
}

const byDate = (a, b) => (a.nextDue || '9').localeCompare(b.nextDue || '9');

/** Jobs assigned to this engineer that haven't been started on this device yet, soonest first. */
export function assignedTo(contracts, engineer, { sums = [], jobs = [] } = {}) {
  const here = new Set(jobs.map((j) => j.contractId).filter(Boolean));
  return contracts.filter((c) => isOneOff(c) && isFor(c, engineer) && !here.has(c.id) && ['waiting', 'started'].includes(assignmentState(c, sums).state)).sort(byDate);
}

/** Everything HQ assigned, in groups for the list. */
export function assignmentGroups(contracts, sums = []) {
  const g = { waiting: [], started: [], done: [], cancelled: [] };
  for (const c of contracts.filter(isOneOff)) g[assignmentState(c, sums).state].push(c);
  g.waiting.sort(byDate);
  g.started.sort(byDate);
  for (const k of ['done', 'cancelled']) g[k].sort((a, b) => byDate(b, a));
  return g;
}

export const lateCount = (list, now = new Date()) => list.filter((c) => dueState(c, now) === 'overdue').length;

/** The record once the job is signed. Ended, so older versions stop listing it too. */
export const finished = (c, { jobId = '', at = null } = {}) => ({ ...c, status: 'ended', doneAt: at || new Date().toISOString(), lastVisitAt: at, lastJobId: jobId, visits: 1 });

/** Assignments whose job is signed but aren't marked done yet, as they should be saved (by HQ). */
export function toFinish(contracts, sums) {
  return contracts.filter((c) => isOneOff(c) && !c.doneAt).map((c) => {
    const { state, sum } = assignmentState(c, sums);
    return state === 'done' ? finished(c, { jobId: sum.id, at: sum.signedAt }) : null;
  }).filter(Boolean);
}
