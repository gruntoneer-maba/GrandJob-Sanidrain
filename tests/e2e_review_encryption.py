"""Encrypted reports for review, with real devices: an engineer's phone, an HQ PC and a
second HQ device added later. Covers an HQ that isn't updated yet, and old unencrypted reports."""
import json, os, sys
from playwright.sync_api import sync_playwright, expect
from licence_helper import use_test_key, activate

APP = os.environ.get('BASE', 'http://localhost:8787') + '/www/index.html'
SHOTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out', 'shots')
FOLDER, errors, clock = {}, [], [0]


def folder(op, a):
    if op == 'list': return [{'name': n, 'modified': str(f['modified'])} for n, f in FOLDER.items()]
    if op == 'read': return FOLDER[a['name']]['text']
    clock[0] += 1
    FOLDER[a['fileName']] = {'text': a['text'], 'modified': clock[0]}
    return {}


BRIDGE = """window.GrandJobDesktop = { platform: 'windows', canWriteFolder: async () => true,
  listFolder: () => window.pyFolder('list', {}), readFolderFile: (a) => window.pyFolder('read', { name: a.name }),
  writeToFolder: (a) => window.pyFolder('write', { fileName: a.fileName, text: new TextDecoder().decode(a.bytes) }),
  saveLocalBackup: async () => true, listLocalBackups: async () => [], readLocalBackup: async () => null, deleteLocalBackup: async () => true };"""


def device(b, name, hq=False, w=400):
    ctx = b.new_context(viewport={'width': w, 'height': 800}, device_scale_factor=2)
    use_test_key(ctx)
    ctx.expose_function('pyFolder', folder)
    ctx.add_init_script(BRIDGE)
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(APP)
    activate(pg, name, hq=hq)
    pg.evaluate("""async (name) => { const { db } = await import('./js/db.js');
      await db.set('setupDone', true); await db.set('deviceName', name);
      await db.set('syncSettings', { provider: 'folder', enabled: true, localFolder: 'C:\\\\Dropbox\\\\GrandJob Stock' }); }""", name)
    pg.reload()
    return pg


def sync(pg):
    return pg.evaluate("async () => (await import('./js/stock-service.js')).runSync()")


def survey(pg, id, customer):
    pg.evaluate("""async ([id, customerName]) => {
      const { db } = await import('./js/db.js');
      const c = new OffscreenCanvas(40, 40); c.getContext('2d').fillRect(0, 0, 20, 20);
      await db.putBlob({ id: id + '-p', jobId: id, kind: 'photo', blob: await c.convertToBlob({ type: 'image/jpeg' }) });
      const job = { id, stage: 'survey', status: 'draft', customerName, siteAddress: '1 Secret Road', createdAt: new Date().toISOString(),
        survey: { status: 'done', completedAt: new Date().toISOString(), ref: 'SS-1', engineerSignedName: 'Ciara' } };
      await db.putJob(job);
      await (await import('./js/stock-service.js')).sendForReview(job, 'survey');
    }""", [id, customer])


def here(pg, id):
    return pg.evaluate("""async (id) => { const { db } = await import('./js/db.js'); const b = await db.getBlob(id + '-p');
      const j = await db.getJob(id); return j ? [j.customerName, b.blob.size > 100] : null; }""", id)


def reports():
    return '\n'.join(f['text'] for n, f in FOLDER.items() if n.startswith('review-'))


with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    hq = device(b, 'HQ PC', hq=True, w=1100)
    eng = device(b, 'Ciara phone')
    sync(hq)
    # ---------- HQ is on a version from before encryption: its file has no reading key
    name = next(n for n in FOLDER if n.endswith('.gjsync.json') and 'reviewKey' in json.loads(FOLDER[n]['text']))
    old = json.loads(FOLDER[name]['text']); del old['reviewKey']
    folder('write', {'fileName': name, 'text': json.dumps(old)})
    sync(eng)
    survey(eng, 'j1', 'Aoife Secret')
    r = sync(eng)
    assert any('waiting on this device' in x for x in r['problems']), r
    assert not reports()
    eng.goto(APP + '#/survey/j1')
    expect(eng.locator('#reviewCard')).to_contain_text('HQ has to update GrandJob')
    eng.screenshot(path=os.path.join(SHOTS, '70-waiting-for-hq-update.png'))
    # ---------- HQ updates: the report goes by itself, encrypted
    sync(hq); r = sync(eng)
    assert r['reviewsSent'] == 1 and not r['problems'], r
    assert reports() and 'Secret' not in reports()
    eng.goto(APP + '#/'); eng.goto(APP + '#/survey/j1')
    expect(eng.locator('#reviewCard')).to_contain_text('Waiting for HQ review')
    r = sync(hq)
    assert r['reviewsIn'] == 1 and here(hq, 'j1') == ['Aoife Secret', True], r
    print('held until HQ can read, then sent encrypted OK')

    # ---------- a report left unencrypted by the old version
    eng.evaluate("""async () => {
      const [{ db, deviceInfo }, { buildPackage, blobToB64, reviewFileName, reviewRecord }, { signEvent }, { deviceKey }] = await Promise.all(
        ['db', 'review', 'stock-sync', 'licence'].map((m) => import(`./js/${m}.js`)));
      const me = await deviceInfo();
      const job = { ...(await db.getJob('j1')), id: 'j2', customerName: 'Brian Secret' };
      const data = await blobToB64((await db.getBlob('j1-p')).blob);
      await db.putShared('review', reviewRecord(job, 'survey', { deviceId: me.id }));
      const pkg = await signEvent(buildPackage({ job, kind: 'survey', blobs: [{ id: 'j2-p', jobId: 'j2', kind: 'photo', data }], deviceId: me.id }), (await deviceKey()).privateKey);
      await window.pyFolder('write', { fileName: reviewFileName('j2', 'survey'), text: JSON.stringify(pkg) });
    }""")
    assert 'Brian Secret' in reports()
    sync(eng); r = sync(hq)
    assert r['reviewsIn'] == 1 and here(hq, 'j2') == ['Brian Secret', True], r
    assert 'Secret' not in reports() and json.loads(FOLDER['review-j2-survey.gjreview.json']['text'])['done']
    print('old unencrypted report read, encrypted and blanked OK')

    # ---------- a second HQ device joins after both were sent
    hq2 = device(b, 'HQ phone', hq=True)
    r = sync(hq2)
    assert r['reviewsIn'] == 0 and not [a for a in r['alerts'] if 'review' in a], r
    hq2.goto(APP + '#/reviews')
    expect(hq2.locator('#list')).to_contain_text('Encrypted for other HQ devices')
    hq2.screenshot(path=os.path.join(SHOTS, '71-second-hq-waiting.png'))
    sync(eng); sync(hq); r = sync(hq2)
    assert r['reviewsIn'] == 2 and here(hq2, 'j1') == ['Aoife Secret', True] and here(hq2, 'j2')[1], r
    hq2.goto(APP + '#/'); hq2.goto(APP + '#/reviews')
    expect(hq2.locator('#list button.docket')).to_have_count(2)
    print('second HQ device added later OK')

    # ---------- reviewed on one, gone on the other, keys cleared, and restarts keep the keys
    hq2.reload()
    hq2.goto(APP + '#/survey/j1')
    hq2.click('#rvOk'); hq2.click('#modal [data-a="1"]')
    expect(hq2.locator('.review-mark')).to_contain_text('Reviewed by HQ phone')
    sync(hq2); sync(hq); sync(eng); sync(hq2)
    assert json.loads(FOLDER['review-j1-survey.gjsealed.json']['text'])['done']
    kv = "async (k) => (await import('./js/db.js')).db.get(k)"
    for pg in (hq, hq2, eng):
        assert 'review-j1-survey.gjsealed.json' not in (pg.evaluate(kv, 'reviewKeys') or {})
    hq.reload()
    survey(eng, 'j3', 'Cara Secret')
    sync(eng)
    for pg in (hq, hq2):
        r = sync(pg)
        assert here(pg, 'j3') == ['Cara Secret', True], r
    assert 'Secret' not in reports()
    b.close()

if errors: print('PAGE ERRORS', errors); sys.exit(1)
print('REVIEW ENCRYPTION CHECKS PASSED')
