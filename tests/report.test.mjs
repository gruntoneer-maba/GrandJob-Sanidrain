import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildJobReport, reportFileName } from '../www/js/report.js';
import { toWinAnsi, wrapText, jpegSize, PdfDoc } from '../www/js/pdf.js';
import { materialTotals, lineTotal, applyStockForJob, reportDetails, isLowStock } from '../www/js/materials.js';
import { fillTemplate, formatMoney, DEFAULT_TERMS } from '../www/js/settings.js';

const here = dirname(fileURLToPath(import.meta.url));
const fx = (n) => new Uint8Array(readFileSync(join(here, 'fixtures', n)));

const fields = [
  { id: 'part', label: 'Part no.', type: 'text', showOnReport: true },
  { id: 'colour', label: 'Colour', type: 'text', showOnReport: false },
];

export const job = {
  id: '6b1f0c2e-1111-4a4a-9c9c-123456789abc',
  ref: 'GJ-261126-4821',
  jobTitle: 'Replace kitchen tap & fix leak under sink',
  customerName: 'Siobhán Ó Briain',
  customerPhone: '087 123 4567',
  customerEmail: 'siobhan@example.ie',
  siteAddress: '12 Main Street, Ballincollig, Co. Cork, P31 XY12',
  workDone: 'Removed old mixer tap and fitted new monobloc tap. Replaced perished compression fitting on cold feed — leak fixed. Tested for 20 minutes, no drips.\nLeft old tap with the customer as requested.',
  notes: 'Recommend replacing the isolation valves at next service (€35 parts).',
  startedAt: '2026-11-26T09:05:00Z',
  completedAt: '2026-11-26T11:40:00Z',
  engineerName: 'Seán Murphy',
  engineerSignedName: 'Seán Murphy',
  engineerSignedAt: '2026-11-26T11:43:00Z',
  customerSignedName: 'Siobhán Ó Briain',
  customerSignedAt: '2026-11-26T11:42:00Z',
  customerSatisfied: true,
  termsAccepted: true,
  materials: [
    { id: 'l1', materialId: 'm1', name: 'Monobloc kitchen tap, brushed steel', qty: 1, unit: 'each', unitPrice: 89.5, chargeable: true, custom: { part: 'MT-220', colour: 'steel' } },
    { id: 'l2', name: '15mm compression elbow', qty: 2, unit: 'each', unitPrice: 4.25, chargeable: true },
    { id: 'l3', materialId: 'm3', name: 'PTFE tape', qty: 0.5, unit: 'roll', unitPrice: 1.2, chargeable: false },
    { id: 'l4', name: 'Flexible tap connectors (customer supplied)', qty: 2, unit: 'each', unitPrice: 0, chargeable: false },
  ],
};

const assets = {
  company: {
    name: 'Murphy Plumbing & Heating', address: 'Unit 4, Kilnap Business Park, Cork, T23 AB12',
    phone: '021 456 7890', email: 'office@murphyplumbing.ie', website: 'murphyplumbing.ie',
    vatNumber: 'IE1234567T', regNumber: '654321', vatRate: 13.5, currency: 'EUR',
  },
  terms: DEFAULT_TERMS,
  fields,
  logo: fx('logo.jpg'),
  generatedAt: '2026-11-26T11:44:00Z',
  customerSignature: fx('signature.jpg'),
  engineerSignature: fx('signature2.jpg'),
  photos: [
    { kind: 'before', caption: 'Leak under sink', takenAt: '2026-11-26T09:10:00Z', bytes: fx('before1.jpg') },
    { kind: 'before', caption: 'Old tap', takenAt: '2026-11-26T09:11:00Z', bytes: fx('before2.jpg') },
    { kind: 'after', caption: 'New tap fitted', takenAt: '2026-11-26T11:30:00Z', bytes: fx('after1.jpg') },
    { kind: 'after', caption: 'Dry under sink', takenAt: '2026-11-26T11:31:00Z', bytes: fx('after2.jpg') },
    { kind: 'after', caption: '', takenAt: '2026-11-26T11:32:00Z', bytes: fx('after3.jpg') },
  ],
};

function checkXref(bytes) {
  const text = Buffer.from(bytes).toString('latin1');
  const start = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.equal(text.slice(start, start + 4), 'xref');
  const rows = text.slice(start).split('\n').slice(3).filter((l) => / 00000 n $/.test(l));
  rows.forEach((row, i) => {
    const off = Number(row.slice(0, 10));
    assert.equal(text.slice(off, off + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`, `object ${i + 1} offset`);
  });
  return text;
}

test('WinAnsi keeps Irish fadas and the euro sign', () => {
  assert.deepEqual(toWinAnsi('Seán €'), [83, 101, 0xe1, 110, 32, 0x80]);
  assert.deepEqual(toWinAnsi('Ő'), [79]);
  assert.deepEqual(toWinAnsi('漢'), [63]);
});

test('wrapText respects width and line breaks', () => {
  const lines = wrapText('one two three four five six seven eight nine ten\nnext', 10, 80);
  assert.ok(lines.length > 2);
  assert.equal(lines.at(-1), 'next');
});

test('jpegSize reads dimensions', () => {
  assert.equal(jpegSize(fx('before2.jpg')).width, 600);
  assert.equal(jpegSize(fx('before2.jpg')).height, 800);
});

test('escapes brackets and backslashes in text', () => {
  const d = new PdfDoc();
  d.addPage();
  d.text(10, 10, 'a (b) \\ c');
  assert.ok(Buffer.from(d.build()).toString('latin1').includes('(a \\(b\\) \\\\ c) Tj'));
});

test('material totals with VAT', () => {
  assert.equal(lineTotal({ qty: 2, unitPrice: 4.25 }), 8.5);
  const t = materialTotals(job.materials, 13.5);
  assert.equal(t.net, 98);
  assert.equal(t.vat, 13.23);
  assert.equal(t.gross, 111.23);
  assert.equal(t.chargeableCount, 2);
  assert.equal(t.freeCount, 2);
  assert.equal(materialTotals([], 0).gross, 0);
});

test('stock is taken once per job', async () => {
  const moves = [];
  const moveStock = async (id, delta) => { moves.push([id, delta]); return { id }; };
  const j = structuredClone(job);
  await applyStockForJob(j, moveStock);
  await applyStockForJob(j, moveStock);
  assert.deepEqual(moves, [['m1', -1], ['m3', -0.5]]);
  assert.equal(j.stockApplied, true);
});

test('report details and low stock', () => {
  assert.equal(reportDetails(job.materials[0], fields), 'Part no.: MT-220');
  assert.equal(isLowStock({ stock: 2, lowStock: 2 }), true);
  assert.equal(isLowStock({ stock: 3, lowStock: 2 }), false);
  assert.equal(isLowStock({ stock: 0, lowStock: '' }), false);
});

test('email template placeholders', () => {
  assert.equal(fillTemplate('Hi {customer}, ref {ref} {missing}', { customer: 'Mary', ref: 'GJ-1' }), 'Hi Mary, ref GJ-1 {missing}');
  assert.equal(formatMoney(1234.5), '€1,234.50');
});

test('builds the full report', () => {
  const bytes = buildJobReport(job, assets);
  const text = checkXref(bytes);
  assert.ok(text.startsWith('%PDF-1.4'));
  const pages = Number(text.match(/\/Type \/Pages \/Count (\d+)/)[1]);
  assert.ok(pages >= 3, `expected 3+ pages, got ${pages}`);
  for (const s of ['Chargeable materials', 'Non-chargeable materials', 'Terms and conditions', 'Print name', '\\(customer supplied\\)']) {
    assert.ok(text.includes(s), `missing ${s}`);
  }
  mkdirSync(join(here, 'out'), { recursive: true });
  writeFileSync(join(here, 'out', 'sample-report.pdf'), bytes);
});

test('minimal report: no logo, materials, photos, notes or terms', () => {
  const bytes = buildJobReport({ ...job, materials: [], notes: '', customerSatisfied: false, termsAccepted: false },
    { company: { name: '' }, photos: [] });
  const text = checkXref(bytes);
  assert.ok(!text.includes('Chargeable materials'));
});

test('file name is safe', () => {
  assert.equal(reportFileName(job), 'JobReport-GJ-261126-4821-Siobhán-Ó-Briain.pdf');
});

test('photos are laid out large: portrait pairs share a row, landscape gets its own', async () => {
  const { planPhotoRows } = await import('../www/js/report-kit.js');
  const rows = planPhotoRows([{ w: 300, h: 400 }, { w: 300, h: 400 }, { w: 400, h: 300 }, { w: 300, h: 400 }], 500, 16, 330);
  assert.deepEqual(rows.map((r) => r.items), [[0, 1], [2], [3]]);
  assert.equal(rows[0].cellW, 242);
  assert.ok(rows[0].h > 300 && rows[0].h <= 330);
  assert.equal(rows[1].cellW, 500);
  assert.equal(rows[1].h, 330); // 500 * 0.75 = 375, capped
  assert.deepEqual(planPhotoRows([], 500, 16, 330), []);
});
