import test from 'node:test';
import assert from 'node:assert/strict';
import { jobSummary, dashboardFigures, ageDays } from '../www/js/hq.js';

test('job summaries carry no photos or reports, only what the dashboard needs', () => {
  const s = jobSummary({ id: 'j', ref: 'SD-1', stage: 'job', status: 'signed', jobTitle: 'Jetting', customerName: 'Mary', siteAddress: '12 Oak Rd\nDublin', engineerName: 'John', customerSignedAt: '2026-12-01T10:00:00Z', photos: [{ id: 'p' }], materials: [{ name: 'x', qty: 2, unitPrice: 50, chargeable: true }], survey: { status: 'done' } }, { clientName: 'Sanidrain', vatRate: 13.5 });
  assert.equal(s.stage, 'signed');
  assert.equal(s.site, '12 Oak Rd');
  assert.equal(s.value, 113.5);
  assert.ok(!('photos' in s) && !('materials' in s) && !('survey' in s));
  assert.equal(jobSummary({ id: 'k', stage: 'survey', survey: { status: 'done', completedAt: 'x' } }).stage, 'surveyed');
  assert.equal(jobSummary({ id: 'k', stage: 'survey' }).stage, 'survey');
});

test('dashboard figures: today, open jobs oldest first, 14 days, per engineer', () => {
  const now = new Date('2026-12-01T16:00:00');
  const sums = [
    { id: 'a', stage: 'signed', signedAt: '2026-12-01T09:00:00', engineerName: 'John', value: 100 },
    { id: 'b', stage: 'signed', signedAt: '2026-12-01T12:00:00', engineerName: 'Ciara', value: 50 },
    { id: 'c', stage: 'signed', signedAt: '2026-11-28T12:00:00', engineerName: 'John' },
    { id: 'd', stage: 'job', startedAt: '2026-11-25T08:00:00', engineerName: 'John' },
    { id: 'e', stage: 'survey', startedAt: '2026-12-01T08:00:00', engineerName: 'Ciara' },
    { id: 'f', deleted: true },
  ];
  const f = dashboardFigures(sums, now);
  assert.deepEqual(f.signedToday.map((s) => s.id), ['b', 'a']);
  assert.deepEqual(f.open.map((s) => s.id), ['d', 'e']);
  assert.deepEqual(f.startedToday.map((s) => s.id), ['e']);
  assert.equal(f.valueToday, 150);
  assert.equal(f.days.length, 14);
  assert.equal(f.days.at(-1).n, 2);
  assert.equal(f.days.find((d) => d.key === '2026-11-28').n, 1);
  assert.deepEqual(f.engineers.map((e) => [e.name, e.today, e.week, e.open]), [['John', 1, 2, 1], ['Ciara', 1, 1, 1]]);
  assert.equal(ageDays('2026-11-25T08:00:00', now), 6);
});
