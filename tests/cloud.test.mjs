import test from 'node:test';
import assert from 'node:assert/strict';
import { providerName, isLocalOnly, placeLabel, backupPlaces, addPlace, wantsCopy, queueAdd, MAX_BACKUP_PLACES } from '../www/js/cloud-places.js';

test('cloud services are recognised from Android picker addresses and Windows folders', () => {
  assert.equal(providerName('content://com.google.android.apps.docs.storage/document/acc%3D1'), 'Google Drive');
  assert.equal(providerName('com.microsoft.skydrive.content.StorageAccessProvider'), 'OneDrive');
  assert.equal(providerName('content://com.dropbox.product.android.dbapp.document_provider.documents/document/x'), 'Dropbox');
  assert.equal(providerName('com.box.android.documents'), 'Box');
  assert.equal(providerName('content://org.nextcloud.documents/tree/1'), 'Nextcloud');
  assert.equal(providerName('G:\\My Drive\\Sanidrain'), 'Google Drive');
  assert.equal(providerName('C:\\Users\\sean\\OneDrive - Sanidrain\\Backups'), 'OneDrive');
  assert.equal(providerName('C:\\Users\\sean\\Dropbox\\Office'), 'Dropbox');
  assert.equal(providerName('C:\\Users\\sean\\iCloudDrive\\GJ'), 'iCloud Drive');
  assert.equal(providerName('C:\\Users\\sean\\Box\\Reports'), 'Box');
  assert.equal(providerName('C:\\Users\\sean\\Documents'), '');
  assert.equal(providerName(''), '');
  assert.ok(isLocalOnly('content://com.android.externalstorage.documents/tree/primary%3ADownload'));
  assert.ok(!isLocalOnly('content://com.google.android.apps.docs.storage/document/1'));
});

test('backup places: the old single Google Drive link moves into the list, up to 3 places', () => {
  const old = backupPlaces({ driveUri: 'content://com.google.android.apps.docs.storage/document/1', driveName: 'backup.gjbackup', lastDriveAt: '2026-11-30T10:00:00Z' });
  assert.equal(old.length, 1);
  assert.equal(old[0].provider, 'Google Drive');
  assert.equal(placeLabel(old[0]), 'Google Drive · backup.gjbackup');
  assert.deepEqual(backupPlaces({}), []);
  let list = [];
  for (let i = 0; i < MAX_BACKUP_PLACES; i++) list = addPlace(list, { uri: `u${i}`, provider: 'Dropbox' });
  assert.equal(list.length, 3);
  assert.equal(addPlace(list, { uri: 'u1', provider: 'Box' }).length, 3); // same place replaced
  assert.throws(() => addPlace(list, { uri: 'u9' }), /up to 3/);
});

test('report copies: what is copied, and the retry queue keeps one entry per report', () => {
  assert.equal(wantsCopy({ mode: 'off' }, 'job'), false);
  assert.equal(wantsCopy({ mode: 'google', surveys: true, jobs: false }, 'job'), false);
  assert.equal(wantsCopy({ mode: 'google', surveys: true, jobs: false }, 'survey'), true);
  let q = queueAdd([], { jobId: 'a', kind: 'job' });
  q = queueAdd(q, { jobId: 'a', kind: 'survey' });
  q = queueAdd(q, { jobId: 'a', kind: 'job' });
  assert.equal(q.length, 2);
});

test('the GDPR statement names the controller, purpose, sharing, retention, rights and the DPC', async () => {
  const { DEFAULT_TERMS, GDPR_CLAUSE, OLD_GDPR_LINE } = await import('../www/js/settings.js');
  const { termsFor } = await import('../www/js/clients.js');
  const own = termsFor({ self: true, termsMode: 'company' }, GDPR_CLAUSE, { name: 'Sanidrain Environmental A to Z Ltd', email: 'contact@sanidrain.ie' });
  for (const s of ['controller', 'Sanidrain Environmental A to Z Ltd is the controller', 'lawful basis', 'cloud storage', 'EEA', '6 years', 'contacting contact@sanidrain.ie', 'Data Protection Commission', 'www.dataprotection.ie']) {
    assert.ok(own.includes(s), `missing ${s}`);
  }
  // a white-label client report names the client, not Sanidrain
  const owl = termsFor({ name: 'Owl Pest Control', email: 'info@owl.example', termsMode: 'company' }, GDPR_CLAUSE, { name: 'Sanidrain Environmental A to Z Ltd', email: 'contact@sanidrain.ie' });
  assert.ok(owl.includes('Owl Pest Control is the controller') && owl.includes('contacting info@owl.example') && !owl.includes('Sanidrain'));
  assert.ok(DEFAULT_TERMS.includes(GDPR_CLAUSE));
  assert.ok(!DEFAULT_TERMS.includes(OLD_GDPR_LINE));
});
