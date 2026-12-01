import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  methodsSentence, pictureNumbers, pictureRef, defectRows, estimateTotals, nextLabel, dotDate, addDays, definitions, columnsFrom, fillPhrase, recommendationLines,
} from '../www/js/inspection.js';
import { buildInspectionReport, inspectionFileName } from '../www/js/inspection-report.js';
import { clientFromPreset, normaliseClient, CLIENT_PRESETS } from '../www/js/clients.js';

const here = dirname(fileURLToPath(import.meta.url));
const fx = (n) => new Uint8Array(readFileSync(join(here, 'fixtures', n)));
const img = (n) => new Uint8Array(readFileSync(join(here, '..', 'www', 'img', n)));
const text = (bytes) => Buffer.from(bytes).toString('latin1');
const pageCount = (bytes) => Number(text(bytes).match(/\/Type \/Pages \/Count (\d+)/)[1]);

// Made-up customer: the sample reports' customer details are never used in tests.
const company = { name: 'Sanidrain Environmental A to Z Ltd', address: 'Damastown Industrial Estate\nDublin 15', phone: '087 321 3668', email: 'contact@sanidrain.ie', vatNumber: 'IE1234567T' };
const defImages = { ratstop: img('defs/ratstop.jpg'), patch: img('defs/patch.jpg'), manhole: img('defs/manhole.jpg'), confined: img('defs/confined.jpg') };
const photos = ['before1.jpg', 'before2.jpg', 'after1.jpg', 'after2.jpg', 'after3.jpg'].map((n, i) => ({ id: `p${i}`, caption: '', bytes: fx(n) }));
export const job = {
  ref: 'SD-261130-K7QP', clientRef: 'OPC1234', customerName: 'Test Customer', siteAddress: '1 Example Street\nD15 X000\nDublin 15',
  customerPhone: '01 000 0000, 087 000 0000', customerEmail: 'test@example.ie', clientContact: 'Jo Bloggs', engineerName: 'Seán Murphy',
  survey: {
    ref: 'SS-261130-K7QP', status: 'done', startedAt: '2026-11-30T10:00:00Z', completedAt: '2026-11-30T11:00:00Z', engineerSignedName: 'Seán Murphy', engineerSignedAt: '2026-11-30T11:00:00Z',
    methods: ['CCTV drain survey', 'Smoke test'],
    defects: [{ loc: 'SMH', n: { ratstop100: 1, bung100: 1, jetwash: 1, proofing: 1 } }, { loc: 'FMH1', n: { jetwash: 1 } }, { loc: '', n: {} }],
    worksOnDay: [],
    findings: [
      { loc: 'SMH', text: 'Blocked with gravel.', photos: ['p2'] },
      { loc: 'SG', text: 'Burrow hole next to the gate.', photos: ['p1'] },
      { loc: 'SMH d/s', text: 'Smoke came out through the burrow holes, confirmed as rodent exit points.', photos: ['p3', 'p4', 'p0'] },
    ],
    recommendations: [{ loc: 'SMH, FMH1', text: 'JetVac tanker required, to unblock SMH and FMH1 and complete the survey.' }],
    estimate: { items: [{ product: '4-inch Bung', description: 'Supply and install 4-inch mechanical bung in FMH.', vat: 13.5, qty: 1, rate: 128 }, { product: '4-inch Ratstop', description: 'Supply and install upstream in FMH.', vat: 13.5, qty: 1, rate: 270 }] },
  },
};
const assetsFor = (client, logo) => ({ company, client, logo, defImages, drawings: [{ bytes: fx('site-drawing.jpg') }], photos, engineerSignature: fx('signature.jpg'), generatedAt: '2026-11-30T11:05:00Z' });

test('wording helpers', () => {
  assert.equal(methodsSentence(['CCTV drain survey', 'Smoke test']), 'CCTV drain survey and smoke test were carried out, to identify rodent entry/exit points.');
  assert.equal(methodsSentence(['CCTV drain survey']), 'CCTV drain survey was carried out, to identify rodent entry/exit points.');
  assert.equal(methodsSentence(['CCTV drain survey', 'Smoke test', 'Dye test']), 'CCTV drain survey, smoke test and dye test were carried out, to identify rodent entry/exit points.');
  assert.equal(methodsSentence([]), '');
  assert.equal(nextLabel('FMH', ['FMH1', 'fmh2', 'SG1']), 'FMH3');
  assert.equal(nextLabel('SG', []), 'SG1');
  assert.equal(fillPhrase('Install 4” Ratstop in {loc}.', 'FMH5'), 'Install 4” Ratstop in FMH5.');
  assert.deepEqual(recommendationLines(job.survey), ['SMH, FMH1 – JetVac tanker required, to unblock SMH and FMH1 and complete the survey.']);
  assert.equal(dotDate('2026-11-03T10:00:00Z'), '03.11.2026');
  assert.equal(dotDate(addDays('2026-11-19T10:00:00Z', 14)), '03.12.2026');
  assert.equal(definitions('Rat flap')[0].title, 'Rat flap');
  assert.deepEqual(columnsFrom(['bung100', 'nope'], { bung100: '4-inch Bung' }), [{ id: 'bung100', label: '4-inch Bung' }]);
});

test('pictures are numbered in the order the findings refer to them', () => {
  const { order, numbers } = pictureNumbers(photos, job.survey.findings, job.survey.recommendations);
  assert.deepEqual(order.map((p) => p.id), ['p2', 'p1', 'p3', 'p4', 'p0']);
  assert.equal(pictureRef(['p2'], numbers), '(Picture 1)');
  assert.equal(pictureRef(['p3', 'p4', 'p0'], numbers), '(Pictures 3-5)');
  assert.equal(pictureRef(['p2', 'p3'], numbers), '(Pictures 1, 3)');
  assert.equal(pictureRef(['p2', 'p1', 'p4'], numbers), '(Pictures 1, 2, 4)');
  assert.equal(pictureRef([], numbers), '');
});

test('defect summary rows and estimate totals', () => {
  const cols = CLIENT_PRESETS.clear.columns;
  assert.deepEqual(defectRows(job.survey.defects, cols), [{ loc: 'SMH', cells: ['1', '', '1', '1', ''] }, { loc: 'FMH1', cells: ['', '', '', '1', ''] }]);
  const t = estimateTotals(job.survey.estimate.items);
  assert.deepEqual([t.net, t.vat, t.gross], [398, 53.73, 451.73]);
  assert.deepEqual(t.summary.map((v) => [v.rate, v.net, v.vat]), [[13.5, 398, 53.73], [23, 0, 0]]);
  assert.equal(estimateTotals([{ product: '', description: '', rate: 0 }]).lines.length, 0, 'empty lines are ignored');
});

test('presets match the sample reports', () => {
  const owl = clientFromPreset('owl', 'c-owl');
  assert.equal(owl.style, 'classic');
  assert.equal(owl.coverLabels.customerName, 'Contact name');
  assert.equal(owl.showContractor, false, 'white-label');
  const rk = clientFromPreset('rentokil', 'c-rk');
  assert.equal(rk.ratTerm, 'Rat flap');
  assert.equal(rk.contactLabel, 'Rentokil Contact');
  const clear = clientFromPreset('clear', 'c-cl');
  assert.equal(clear.style, 'modern');
  assert.equal(clear.estimate, true);
  assert.equal(clear.paymentDetails, '', 'bank details are entered by an admin, not built in');
  assert.equal(clear.engineerLabel, 'Lead Drain Tech');
  assert.deepEqual(clear.columns.map((c) => c.label), ['4-inch Ratstop', '6-inch Ratstop', '4-inch Bung', 'Jet wash', 'Other works']);
  const self = normaliseClient({ id: 'sanidrain' });
  assert.equal(self.style, 'modern');
  assert.equal(self.estimate, true);
});

test('classic report (Owl): same sections and order as the sample', () => {
  const client = clientFromPreset('owl', 'c-owl');
  const bytes = buildInspectionReport(job, assetsFor(client, img('clients/owl.jpg')));
  const t = text(bytes);
  const order = ['Survey inspection report', 'Table of contents', 'Definitions', 'Ratstop', 'Localised patch repair', 'Double sealed manhole', 'Confined space',
    'Site drawing', 'This sketch is not to scale', 'Codes description', 'Defect summary', 'Works carried out on day of survey', 'N/a',
    'Key findings', 'Key recommendations', 'Defect photos', 'Picture 1', 'Operator signature: '];
  let at = 0;
  for (const s of order) {
    const i = t.indexOf(`(${s}`, at) >= 0 ? t.indexOf(`(${s}`, at) : t.indexOf(s, at);
    assert.ok(i >= 0, `missing or out of order: ${s}`);
    at = i;
  }
  for (const s of ['Contact name', 'Customer contact', '30.11.2026', 'OPC1234', 'Cover page', 'Page 3-4', 'Property drawing', 'Pictures', 'Ratstop', '100mm', 'Jet VAC']) assert.ok(t.includes(s), `missing ${s}`);
  assert.ok(!t.includes('Sanidrain'), 'the client report is white-label');
  assert.ok(!t.includes('Estimate'), 'no estimate for Owl');
  assert.equal(pageCount(bytes), 10); // bigger photos: landscape photos get their own row
  mkdirSync(join(here, 'out'), { recursive: true });
  writeFileSync(join(here, 'out', 'sample-owl.pdf'), bytes);
});

test('classic report (Rentokil): rat flap and the Rentokil contact', () => {
  const bytes = buildInspectionReport(job, assetsFor(clientFromPreset('rentokil', 'c-rk'), img('clients/rentokil.jpg')));
  const t = text(bytes);
  for (const s of ['Rat flap', 'Rentokil Contact', 'Jo Bloggs', 'Customer email', 'Gully grid', 'Rubber']) assert.ok(t.includes(s), `missing ${s}`);
  writeFileSync(join(here, 'out', 'sample-rentokil.pdf'), bytes);
});

test('modern report (Clear): header, footer, estimate and VAT summary', () => {
  const client = { ...clientFromPreset('clear', 'c-cl'), paymentDetails: 'Online banking\nIBAN IE00 TEST 0000 0000 0000 00' };
  const bytes = buildInspectionReport(job, assetsFor(client, img('clients/clear.jpg')));
  const t = text(bytes);
  for (const s of ['Clear Pest Control | 13 Adelaide Road, Dublin, D02 P950', 'VAT ID: IE3967001', '1 EXAMPLE STREET', 'Lead Drain Tech', 'Defect photographs', 'Technician sign-off',
    'Estimate', 'EXPIRATION DATE', '14.12.2026', '4-inch Ratstop', '398.00', '53.73', '\u0080451.73', 'VAT @ 13.5%', 'VAT @ 23%', 'Accepted by', 'IBAN IE00 TEST']) {
    assert.ok(t.includes(s), `missing ${s}`);
  }
  writeFileSync(join(here, 'out', 'sample-clear.pdf'), bytes);
});

test('Sanidrain’s own report: modern, Sanidrain details, no estimate when nothing is priced', () => {
  const self = normaliseClient({ id: 'sanidrain' });
  const own = { ...job, clientRef: '', survey: { ...job.survey, estimate: { items: [] }, worksOnDay: ['Jetted FMH1 to FMH2'] } };
  const bytes = buildInspectionReport(own, assetsFor(self, fx('logo.jpg')));
  const t = text(bytes);
  for (const s of ['Sanidrain Environmental A to Z Ltd | Damastown Industrial Estate, Dublin 15', 'SS-261130-K7QP', 'Lead drain technician', 'Jetted FMH1 to FMH2', 'Ratstop', 'Other']) {
    assert.ok(t.includes(s), `missing ${s}`);
  }
  assert.ok(!t.includes('(Estimate)'));
  assert.equal(inspectionFileName(own), 'SurveyInspection-SS-261130-K7QP-1-Example-Street.pdf');
  writeFileSync(join(here, 'out', 'sample-sanidrain.pdf'), bytes);
});

test('a bare survey still builds', () => {
  const bare = { ref: 'SD-1', survey: { ref: 'SS-1', startedAt: '2026-11-30T10:00:00Z' } };
  const bytes = buildInspectionReport(bare, { company, client: normaliseClient({ id: 'sanidrain', showDefinitions: false }) });
  assert.ok(text(bytes).startsWith('%PDF-1.4'));
  assert.ok(text(bytes).includes('No photos.'));
});
