import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { normaliseClient, branding, termsFor, SELF_ID } from '../www/js/clients.js';
import { JOB_SECTIONS, sectionsFor, missingRequired, displayValue, tableRows, filledSections, isEmpty } from '../www/js/forms.js';
import { buildJobReport } from '../www/js/report.js';
import { tint } from '../www/js/report-kit.js';

const here = dirname(fileURLToPath(import.meta.url));
const fx = (n) => new Uint8Array(readFileSync(join(here, 'fixtures', n)));
const pdfText = (bytes) => Buffer.from(bytes).toString('latin1');

const company = {
  name: 'Sanidrain Environmental A to Z Ltd', address: 'Damastown Industrial Estate\nDublin 15', phone: '087 321 3668',
  email: 'contact@sanidrain.ie', website: 'sanidrain.ie', vatNumber: 'IE1234567T', vatRate: 13.5, currency: 'EUR', logoId: 'company-logo',
};
const client = normaliseClient({
  id: 'c1', name: 'Dublin Facilities Management Ltd', address: '1 Grand Canal Square, Dublin 2', colour: '#7A1F5C', refLabel: 'Work order no.',
  refRequired: true, reportTo: 'jobs@dfm.ie', logoId: 'client-logo-c1',
  survey: { extra: [{ id: 'x_store', label: 'Store number', type: 'text', required: true }] },
  job: { sections: ['drainWorks', 'pestWorks'], extra: [] },
});

export const job = {
  ref: 'SD-261130-K7QP', clientId: 'c1', clientRef: 'WO-48213', customerName: 'Tesco Express Blanchardstown',
  siteAddress: 'Main Street, Blanchardstown, Dublin 15', siteContact: 'Aoife Byrne', siteContactPhone: '086 111 2222',
  jobTitle: 'Unblock foul drain and fit RatStop', workDone: 'Jetted 150mm foul drain MH2 to MH3, removed fat build-up. Fitted RatStop to MH3 outlet.',
  engineerName: 'Seán Murphy', engineerSignedName: 'Seán Murphy', customerSignedName: 'Aoife Byrne', customerSatisfied: true,
  startedAt: '2026-11-30T09:00:00Z', completedAt: '2026-11-30T12:00:00Z', customerSignedAt: '2026-11-30T11:58:00Z', engineerSignedAt: '2026-11-30T12:00:00Z',
  materials: [{ name: 'RatStop non-return valve 150mm', qty: 1, unit: 'each', unitPrice: 145, chargeable: true }],
  values: { methods: ['High-pressure jetting'], outcome: 'Cleared – flowing freely', ratstops: [{ location: 'MH3 outlet', size: '150mm', serial: 'B2026-114' }] },
  survey: {
    ref: 'SS-261130-K7QP', status: 'done', startedAt: '2026-11-28T10:00:00Z', completedAt: '2026-11-28T11:00:00Z',
    engineerName: 'Seán Murphy', engineerSignedName: 'Seán Murphy', engineerSignedAt: '2026-11-28T11:00:00Z',
    contactSignedName: 'Aoife Byrne', contactSignedAt: '2026-11-28T10:59:00Z',
    values: { x_store: '4471' },
    findings: [{ loc: 'SMH', text: 'Burrow holes in SMH.', photos: [] }],
    recommendations: [{ loc: 'MH3', text: 'Install 6” Ratstop in MH3.' }],
  },
};

test('clients: defaults, Sanidrain itself and branding', () => {
  const self = normaliseClient({ id: SELF_ID });
  assert.equal(self.self, true);
  assert.equal(self.showPrices, true);
  assert.equal(self.sendToCustomer, true);
  assert.equal(self.showContractor, false);
  assert.equal(client.showPrices, false, 'client reports hide prices unless switched on');
  assert.equal(normaliseClient({ id: 'x', colour: 'red' }).colour, '#0B4A7D', 'bad colours fall back to the brand colour');
  const b = branding(client, company);
  assert.equal(b.name, 'Dublin Facilities Management Ltd');
  assert.equal(b.logoId, 'client-logo-c1');
  assert.equal(b.contractor, null, 'client reports are white-label by default');
  assert.equal(branding({ ...client, showContractor: true }, company).contractor.name, company.name);
  assert.equal(b.vatNumber, '', 'Sanidrain’s VAT number isn’t shown as the client’s');
  assert.equal(branding({ ...client, vatNumber: 'IE999' }, company).vatNumber, 'IE999');
  assert.equal(branding(self, company).logoId, 'company-logo');
  assert.equal(branding(self, company).contractor, null);
  assert.equal(termsFor(client, 'Sanidrain terms'), 'Sanidrain terms');
  assert.equal(termsFor({ ...client, termsMode: 'own', terms: 'Client terms' }, 'Sanidrain terms'), 'Client terms');
  assert.equal(termsFor({ ...client, termsMode: 'none' }, 'Sanidrain terms'), '');
});

test('forms: extra survey fields and the job sections', () => {
  const s = sectionsFor(client, 'survey');
  assert.deepEqual(s.map((x) => x.id), ['extra'], 'surveys follow the inspection report; only extra fields come from forms');
  assert.deepEqual(missingRequired(s, {}), ['Store number']);
  assert.deepEqual(missingRequired(s, job.survey.values), []);
  assert.deepEqual(sectionsFor(client, 'job').map((x) => x.id), ['drainWorks', 'pestWorks']);
  assert.equal(sectionsFor(normaliseClient({ id: SELF_ID }), 'job').length, JOB_SECTIONS.length);
  const jids = JOB_SECTIONS.flatMap((x) => x.fields.map((f) => f.id));
  assert.equal(new Set(jids).size, jids.length, 'job field ids are unique');
});

test('forms: values for the report', () => {
  const ratstops = JOB_SECTIONS.find((x) => x.id === 'pestWorks').fields.find((f) => f.id === 'ratstops');
  assert.deepEqual(tableRows(ratstops, [{ location: 'MH3 outlet', size: '150mm' }, {}]), [['MH3 outlet', '150mm', '', '']], 'blank rows are dropped');
  assert.equal(isEmpty(ratstops, [{}, { location: '' }]), true);
  assert.equal(displayValue({ type: 'yesno' }, 'no'), 'No');
  assert.equal(displayValue({ type: 'multi' }, ['Droppings', 'Burrows']), 'Droppings, Burrows');
  assert.equal(displayValue({ type: 'number', money: true }, '850', { money: (n) => `€${n.toFixed(2)}` }), '€850.00');
  assert.equal(displayValue({ type: 'date' }, '2027-01-15'), '15 January 2027');
  assert.ok(!filledSections(sectionsFor(client, 'job'), job.values).some((x) => x.id === 'followUp'), 'sections the client doesn’t use are left out');
});

test('client job report: client header, survey, no prices', () => {
  const bytes = buildJobReport(job, { company, client, logo: fx('logo.jpg'), contractorLogo: fx('logo.jpg'), photos: [], terms: 'Terms.', customerSignature: fx('signature.jpg'), engineerSignature: fx('signature2.jpg') });
  const text = pdfText(bytes);
  for (const s of ['JOB REPORT', 'Dublin Facilities Management Ltd', 'Site survey SS-261130-K7QP', 'Key recommendations', 'Install 6', 'Drainage works', 'RatStops / rat flaps fitted', 'B2026-114', 'Materials used']) {
    assert.ok(text.includes(s), `missing ${s}`);
  }
  assert.ok(!text.includes('Chargeable materials') && !text.includes('145.00'), 'prices hidden for this client');
  const priced = pdfText(buildJobReport(job, { company, client: { ...client, showPrices: true }, photos: [] }));
  assert.ok(priced.includes('Chargeable materials') && priced.includes('145.00'));
  mkdirSync(join(here, 'out'), { recursive: true });
  writeFileSync(join(here, 'out', 'sample-client-report.pdf'), bytes);
});

test('tint mixes towards white', () => {
  assert.equal(tint('#000000', 0.5), '#808080');
  assert.equal(tint('#0B4A7D', 0), '#0b4a7d');
});
