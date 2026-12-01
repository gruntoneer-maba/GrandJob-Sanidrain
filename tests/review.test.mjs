import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPackage, readPackage, mergeIncoming, reviewFileName, reviewRecord, doneMarker, statusText, blobToB64, b64ToBlob } from '../www/js/review.js';
import { makeDeviceKey, signEvent, verifyEvent, needsHq, cleanEvents } from '../www/js/stock-sync.js';

const job = { id: 'j1', ref: 'SD-1', stage: 'job', status: 'signed', customerName: 'Mary', siteAddress: '12 Oak Rd\nDublin', engineerSignedName: 'Seán', survey: { status: 'done', ref: 'SS-1' } };

test('a package round-trips, and only blobs of that job are accepted', async () => {
  const data = await blobToB64(new Blob([new Uint8Array([1, 2, 3, 250])]));
  const pkg = buildPackage({ job, kind: 'job', blobs: [{ id: 'b1', jobId: 'j1', kind: 'photo', data }], deviceId: 'dev-a' });
  const back = readPackage(JSON.stringify(pkg));
  assert.equal(back.jobId, 'j1');
  assert.deepEqual([...new Uint8Array(await b64ToBlob(back.blobs[0].data).arrayBuffer())], [1, 2, 3, 250]);
  assert.equal(readPackage(JSON.stringify({ ...pkg, blobs: [{ id: 'b2', jobId: 'other', data }] })), null);
  assert.equal(readPackage(JSON.stringify({ ...pkg, id: 'x:job' })), null);
  assert.equal(readPackage('not json'), null);
  assert.equal(readPackage(JSON.stringify({ ...pkg, kind: 'invoice', id: 'j1:invoice' })), null);
  assert.ok(readPackage(JSON.stringify(doneMarker(pkg, 'Mary'))).done);
  assert.equal(reviewFileName('j1', 'survey'), 'review-j1-survey.gjreview.json');
});

test('a package edited after it was signed is caught', async () => {
  const k = await makeDeviceKey();
  const pkg = await signEvent(buildPackage({ job, kind: 'job', blobs: [], deviceId: 'dev-a' }), k.privateKey);
  assert.ok(await verifyEvent(pkg, k.publicJwk));
  const tampered = { ...pkg, record: { ...pkg.record, customerName: 'Someone else' } };
  assert.equal(await verifyEvent(tampered, k.publicJwk), false);
});

test('merging keeps a survey HQ already reviewed', () => {
  const local = { ...job, survey: { status: 'done', ref: 'SS-1', findings: ['edited by HQ'] }, reviewed: { survey: { by: 'Mary', at: 'x' } } };
  const incoming = { ...job, survey: { status: 'done', ref: 'SS-1', findings: ['original'] }, workDone: 'Jetted' };
  const m = mergeIncoming(local, incoming, 'job');
  assert.deepEqual(m.survey.findings, ['edited by HQ']);
  assert.equal(m.workDone, 'Jetted');
  assert.equal(m.reviewed.survey.by, 'Mary');
  assert.equal(m.reviewed.job, undefined);
  assert.equal(mergeIncoming(null, incoming, 'job').workDone, 'Jetted');
});

test('only HQ can say a report was reviewed; anyone can hand one in', () => {
  const rec = reviewRecord(job, 'job', { deviceId: 'dev-a', clientName: 'Owl' });
  assert.equal(rec.id, 'j1:job');
  assert.equal(rec.engineerName, 'Seán');
  assert.equal(rec.site, '12 Oak Rd');
  assert.equal(needsHq({ type: 'review', data: rec }), false);
  assert.equal(needsHq({ type: 'review', data: { ...rec, status: 'sent' } }), true);
  assert.equal(cleanEvents([{ id: 'review:j1:job:t', type: 'review', deviceId: 'd', data: rec }]).events.length, 1);
  assert.equal(statusText({ status: 'sent', reviewedBy: 'Mary' }), 'Reviewed by Mary and emailed');
  assert.equal(statusText(rec), 'Waiting for HQ review');
});
