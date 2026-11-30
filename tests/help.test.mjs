import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTERS, GROUPS, parseBody, searchHelp, plain, chapter } from '../www/js/help-content.js';
import { buildManual, runs, layoutRuns } from '../www/js/manual-pdf.js';

test('every chapter has a group, unique id and parses', () => {
  const ids = new Set();
  for (const c of CHAPTERS) {
    assert.ok(!ids.has(c.id), c.id);
    ids.add(c.id);
    assert.ok(GROUPS.some((g) => g.id === c.group), c.id);
    const blocks = parseBody(c.body);
    assert.ok(blocks.length > 2, c.id);
    for (const b of blocks) assert.ok(['h', 'p', 'ul', 'ol', 'note'].includes(b.t));
  }
});

test('every link inside the manual goes to a real chapter', () => {
  for (const c of CHAPTERS) {
    for (const [, id] of c.body.matchAll(/\[\[([\w-]+)\|/g)) assert.ok(chapter(id), `${c.id} links to missing ${id}`);
  }
});

test('the screens with a ? button have their chapter', () => {
  for (const id of ['surveys', 'clients', 'email', 'materials', 'pin', 'backup', 'expenses', 'vans', 'sync', 'it-microsoft', 'it-google', 'it-dropbox']) assert.ok(chapter(id), id);
});

test('search finds the right chapter', () => {
  assert.equal(searchHelp('app password')[0].chapter.id, 'email');
  assert.equal(searchHelp('admin consent')[0].chapter.id, 'it-microsoft');
  assert.equal(searchHelp('google maps screenshot')[0].chapter.id, 'surveys');
  assert.equal(searchHelp('defect summary')[0].chapter.id, 'surveys');
  assert.ok(searchHelp('rat flap').some((x) => x.chapter.id === 'clients'));
  assert.equal(searchHelp('client company logo')[0].chapter.id, 'clients');
  assert.ok(searchHelp('van request').some((x) => x.chapter.id === 'vans'));
  assert.deepEqual(searchHelp(''), []);
  assert.deepEqual(searchHelp('zzqx'), []);
});

test('inline markup', () => {
  assert.equal(plain('Tap **Sync now** in [[sync|Sharing stock]]'), 'Tap Sync now in Sharing stock');
  assert.deepEqual(runs('Tap **Save**, then go'), [{ text: 'Tap ', bold: false }, { text: 'Save', bold: true }, { text: ', then go', bold: false }]);
  const lines = layoutRuns(runs('Tap **Save**, then go'), 10, 500);
  assert.equal(lines.length, 1);
  assert.deepEqual(lines[0].map((w) => w.text), ['Tap', 'Save', ',', 'then', 'go']);
  // The comma sits right after "Save", with no space.
  const save = lines[0][1];
  const comma = lines[0][2];
  assert.ok(comma.x > save.x && comma.x - save.x < 30);
  assert.ok(layoutRuns(runs('word '.repeat(60)), 10, 200).length > 5);
});

test('manual PDF builds with cover, contents and every chapter', () => {
  const pdf = buildManual({ company: { name: 'Ó Briain Plumbing' }, version: '2.0.9' });
  const text = Buffer.from(pdf).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4'));
  const pages = Number(text.match(/\/Type \/Pages \/Count (\d+)/)[1]);
  assert.ok(pages >= CHAPTERS.length + 2, `only ${pages} pages`);
  assert.ok(text.includes('(GrandJob Sanidrain manual)'));
  assert.ok(!text.includes('→'));
});
