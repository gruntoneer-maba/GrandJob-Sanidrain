import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { invoiceTotals, billToFor, linesFromJob, linesFromEstimate, newDocument, formatNumber, docFileName } from '../www/js/invoices.js';
import { buildInvoicePdf } from '../www/js/invoice-report.js';

const here = dirname(fileURLToPath(import.meta.url));
const company = { name: 'Sanidrain Environmental A to Z Ltd', address: 'Damastown Industrial Estate\nDublin 15', phone: '087 321 3668', email: 'contact@sanidrain.ie', website: 'sanidrain.ie', vatNumber: 'IE1234567X', regNumber: '654321', vatRate: 13.5, currency: 'EUR' };
const job = {
  id: 'j1', ref: 'SD-261201-AB12', clientId: 'own', jobTitle: 'Unblock foul drain and fit RatStop', customerName: 'Mary Byrne', customerEmail: 'mary@example.ie', siteAddress: '12 Oak Road\nDublin 15', clientRef: 'PO 4471',
  materials: [
    { name: 'High-pressure jetting', qty: 2, unit: 'hour', unitPrice: 95, chargeable: true },
    { name: 'RatStop non-return valve 150mm', qty: 1, unit: 'each', unitPrice: 185, chargeable: true },
    { name: 'Gloves', qty: 1, unit: 'pair', unitPrice: 2, chargeable: false },
  ],
};

test('invoice totals: VAT per rate', () => {
  const t = invoiceTotals([{ qty: 2, rate: 95, vat: 13.5 }, { qty: 1, rate: 185, vat: 23 }]);
  assert.deepEqual(t.summary, [{ rate: 13.5, net: 190, vat: 25.65 }, { rate: 23, net: 185, vat: 42.55 }]);
  assert.equal(t.net, 375);
  assert.equal(t.gross, 443.2);
});

test('who is billed: the customer on own jobs, the client company otherwise', () => {
  assert.equal(billToFor(job, { self: true }).name, 'Mary Byrne');
  const owl = { name: 'Owl Pest Control', address: '1 Owl St', email: '', reportTo: 'jobs@owl.example, ops@owl.example' };
  assert.deepEqual(billToFor(job, owl), { name: 'Owl Pest Control', address: '1 Owl St', email: 'jobs@owl.example', phone: '' });
});

test('an invoice from a job, and a quote from a survey estimate, as Sanidrain-styled PDFs', () => {
  assert.equal(linesFromJob(job, 13.5).length, 2, 'free items are left out');
  const d = newDocument({ kind: 'invoice', job, client: { self: true }, company, number: formatNumber('SD-INV-', 7), today: '2026-12-01' });
  assert.match(d.number, /^SD-INV-\d{4}-0007$/);
  assert.equal(d.due, '2026-12-31');
  assert.ok(d.reference.includes('Job SD-261201-AB12') && d.reference.includes('PO 4471'));
  assert.equal(docFileName(d), `Invoice-${d.number}.pdf`);
  const logo = new Uint8Array(readFileSync(join(here, '..', 'www', 'img', 'brand', 'sanidrain-logo.jpg')));
  const pdf = buildInvoicePdf(d, { company, logo, invoicing: { accountName: 'Sanidrain Environmental A to Z Ltd', bank: 'AIB', iban: 'IE00 TEST 0000 0000 0000 00', bic: 'AIBKIE2D', paymentDays: 30, footer: 'Thank you for your business.' } });
  const text = Buffer.from(pdf).toString('latin1');
  assert.ok(text.startsWith('%PDF'));
  mkdirSync(join(here, 'out'), { recursive: true });
  writeFileSync(join(here, 'out', 'sample-invoice.pdf'), pdf);

  const sv = { estimate: { items: [{ product: 'CCTV survey', description: 'Full drain run', qty: 1, rate: 250, vat: 13.5 }, { product: 'Patch repair', qty: 2, rate: 320, vat: 13.5 }, {}] } };
  assert.equal(linesFromEstimate(sv).length, 2);
  const q = newDocument({ kind: 'quote', job: { ...job, survey: sv }, client: { self: true }, company, number: formatNumber('SD-Q-', 1), today: '2026-12-01' });
  assert.equal(q.lines[0].description, 'CCTV survey: Full drain run');
  writeFileSync(join(here, 'out', 'sample-quote.pdf'), buildInvoicePdf(q, { company, logo, invoicing: {} }));
});
