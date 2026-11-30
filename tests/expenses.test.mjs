import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { initials, expenseRef, reportRef, expenseTotals, period, isReimbursable } from '../www/js/expenses.js';
import { buildExpenseReport } from '../www/js/expense-report.js';

const here = dirname(fileURLToPath(import.meta.url));
const fx = (n) => new Uint8Array(readFileSync(join(here, 'fixtures', n)));

const expenses = [
  { id: 'a', ref: 'EXP-SM-26-0001', date: '2026-11-03', supplier: 'Circle K Ballincollig', category: 'Fuel', paidBy: 'personal', total: 72.4, vat: 13.54 },
  { id: 'b', ref: 'EXP-SM-26-0002', date: '2026-11-05', supplier: 'Chadwicks', category: 'Materials and parts', paidBy: 'company', total: 45.6, vat: 8.53, jobRef: 'GJ-261105-K7Q2', note: 'Fittings for the Ó Briain job' },
  { id: 'c', ref: 'EXP-SM-26-0003', date: '2026-11-07', supplier: 'Cork City Council parking', category: 'Parking and tolls', paidBy: 'cash', total: 4.5 },
];

test('initials and reference numbers', () => {
  assert.equal(initials('Seán Murphy'), 'SM');
  assert.equal(initials('Mihai-Andrei Bodogan-Axinte'), 'MA');
  assert.equal(initials('Ciara'), 'CI');
  assert.equal(initials(''), 'XX');
  assert.equal(expenseRef('Seán Murphy', 7, new Date(2026, 10, 1)), 'EXP-SM-26-0007');
  assert.equal(reportRef('Seán Murphy', 3, new Date(2026, 10, 1)), 'EXR-SM-26-003');
});

test('expense totals and what to reimburse', () => {
  const t = expenseTotals(expenses);
  assert.equal(t.total, 122.5);
  assert.equal(t.vat, 22.07);
  assert.equal(t.reimburse, 76.9, 'own card + cash');
  assert.equal(t.companyPaid, 45.6);
  assert.equal(t.byCategory.Fuel, 72.4);
  assert.equal(isReimbursable({ paidBy: 'company' }), false);
  assert.deepEqual(period(expenses), { from: '2026-11-03', to: '2026-11-07' });
});

test('builds the expense report PDF', () => {
  const bytes = buildExpenseReport(
    { ref: 'EXR-SM-26-001', engineerName: 'Seán Murphy', createdAt: '2026-11-26T09:00:00Z' },
    expenses,
    {
      company: { name: 'Murphy Plumbing & Heating', currency: 'EUR' },
      logo: fx('logo.jpg'),
      receipts: { a: [fx('before2.jpg')], b: [fx('after1.jpg'), fx('after2.jpg'), fx('after3.jpg')] },
    },
  );
  const text = Buffer.from(bytes).toString('latin1');
  const pages = Number(text.match(/\/Type \/Pages \/Count (\d+)/)[1]);
  assert.equal(pages, 1 + 1 + 2 + 1, 'summary + receipt a + receipt b (2 pages) + receipt c');
  for (const s of ['EXP-SM-26-0001', 'EXP-SM-26-0003', 'To reimburse to the engineer', 'No receipt photo attached.']) assert.ok(text.includes(s), s);
  mkdirSync(join(here, 'out'), { recursive: true });
  writeFileSync(join(here, 'out', 'sample-expenses.pdf'), bytes);
});
