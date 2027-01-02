"""Two devices (HQ PC + engineer) sharing stock through one synced folder.
Needs tests/out/e2e.gjbackup from e2e_app.py."""
import os, sys, json, re, base64, subprocess
from playwright.sync_api import sync_playwright, expect
from licence_helper import use_test_key, activate

BASE = os.environ.get('BASE', 'http://localhost:8787')
APP = f'{BASE}/www/index.html'
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
SHOTS = os.path.join(OUT, 'shots')
PIN = '482915'
errors = []
FOLDER = {}   # the shared "OneDrive" folder: name -> {text, modified}
clock = [0]

def py_folder(op, args):
    if op == 'list':
        return [{'name': n, 'modified': str(f['modified'])} for n, f in FOLDER.items()]
    if op == 'read':
        return FOLDER[args['name']]['text']
    if op == 'write':
        clock[0] += 1
        FOLDER[args['fileName']] = {'text': args['text'], 'modified': clock[0]}
        return {'path': 'SHARED/' + args['fileName'], 'name': args['fileName']}
    raise Exception('bad op')

BRIDGE = """
(() => {
  const call = (op, args) => window.pyFolder(op, args);
  window.GrandJobDesktop = {
    platform: 'windows',
    chooseFolder: async () => 'C:\\\\Users\\\\HQ\\\\OneDrive - Murphy\\\\GrandJob Stock',
    listFolder: () => call('list', {}),
    readFolderFile: ({ name }) => call('read', { name }),
    writeToFolder: ({ fileName, bytes }) => call('write', { fileName, text: new TextDecoder().decode(bytes) }),
    canWriteFolder: async () => true,
    saveLocalBackup: async () => true, listLocalBackups: async () => [], readLocalBackup: async () => null, deleteLocalBackup: async () => true,
    saveAs: async (a) => ({ path: a.fileName, name: a.fileName }), composeEmail: async () => ({}), sendMail: async () => ({ ok: true }), openExternal: async () => true,
  };
})();
"""

def type_pin(page, pin):
    page.wait_for_selector('.pin-keys')
    for d in pin:
        page.click(f'.pin-keys [data-k="{d}"]')

def restore(page, mode, hq=False):
    page.goto(APP)
    activate(page, 'HQ office' if hq else 'Engineer phone', hq=hq)
    with page.expect_file_chooser() as fc:
        page.click('#restore')
    fc.value.set_files(os.path.join(OUT, 'e2e.gjbackup'))
    page.fill('#modal input[type=password]', 'van-backup-2026')
    page.click('#modal button.primary')
    page.check(f'input[name=mode][value={mode}]')
    page.click('#modal [data-a="1"]')
    expect(page.locator('#new')).to_be_visible(timeout=10000)

def device(browser, width, height):
    ctx = browser.new_context(viewport={'width': width, 'height': height})
    use_test_key(ctx)
    ctx.expose_function('pyFolder', py_folder)
    ctx.add_init_script(BRIDGE)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append('CSP: ' + m.text) if 'Content Security Policy' in m.text else None)
    return page

def sync_now(page):
    page.evaluate("document.getElementById('toast').textContent = ''")  # don't match an old message
    page.click('#syncNow')
    expect(page.locator('#toast')).to_have_text(re.compile(r'Synced: \d+ new change|Stock is up to date|New job from HQ'), timeout=10000)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])

    # ---------- HQ PC: switch on warehouse + vans and connect the shared folder
    hq = device(b, 1280, 800)
    restore(hq, 'all', hq=True)
    hq.goto(APP + '#/admin/sync')
    type_pin(hq, PIN)
    hq.check('input[name=mode][value=locations]')
    expect(hq.locator('input[name=provider][value=folder]')).to_be_checked()
    hq.click('#pickFolder')
    expect(hq.locator('#toast')).to_contain_text('Connected', timeout=10000)
    assert len(FOLDER) == 1, FOLDER.keys()
    hq.screenshot(path=os.path.join(SHOTS, '50-sync-setup.png'), full_page=True)
    # delivery of 10 RatStops into the warehouse
    hq.goto(APP + '#/admin/materials')
    hq.locator('.line', has_text='RatStop non-return valve 150mm').click()
    expect(hq.locator('.loc-table')).to_contain_text('Warehouse / HQ')
    hq.click('#adjust')
    hq.fill('#af [name=qty]', '10')
    hq.click('#af button.primary')
    expect(hq.locator('.loc-table')).to_contain_text('14 each')
    print('HQ set up OK')

    # ---------- Engineer device: copy the company setup, pick Ciara, connect the same folder
    eng = device(b, 400, 860)
    restore(eng, 'setup')
    eng.goto(APP + '#/settings')
    eng.select_option('#eng', label='Ciara Walsh')
    eng.goto(APP + '#/admin/sync')
    type_pin(eng, PIN)
    eng.check('input[name=mode][value=locations]')  # backup predates the switch; a fresh one would carry it
    eng.click('#pickFolder')
    expect(eng.locator('#toast')).to_contain_text('2 devices', timeout=10000)
    eng.goto(APP + '#/admin/materials')
    # HQ's code reached the engineer's phone: the materials list is HQ only now
    expect(eng.locator('main')).to_contain_text('Only HQ devices can do this')
    expect(eng.locator('main')).to_contain_text('HQ office')
    print('engineer sees HQ is HQ OK')

    # ---------- Engineer requests 3 RatStops for the van
    eng.goto(APP + '#/settings')
    eng.click('text=My van stock')
    expect(eng.locator('text=Nothing in the van yet')).to_be_visible()
    eng.click('#req')
    eng.fill('#rq', 'ratstop 150')
    eng.fill('#rl [data-m]', '3')
    eng.fill('#rn', 'For the Kelly job')
    eng.screenshot(path=os.path.join(SHOTS, '51-request.png'))
    eng.click('#rs')
    expect(eng.locator('.pill.requested')).to_have_text('Waiting for HQ')
    sync_now(eng)

    # ---------- HQ approves (sends 3)
    hq.goto(APP + '#/admin/requests')
    sync_now(hq)
    expect(hq.locator('.req', has_text='Ciara Walsh')).to_contain_text('Asked 3')
    hq.screenshot(path=os.path.join(SHOTS, '52-approve.png'))
    hq.click('[data-approve]')
    expect(hq.locator('#toast')).to_contain_text('Moved to Ciara Walsh’s van')
    sync_now(hq)
    print('request + approval OK')

    # ---------- Engineer sees 3 in the van, uses 1 on a job
    eng.goto(APP + '#/van')
    sync_now(eng)
    expect(eng.locator('.line', has_text='RatStop non-return valve 150mm')).to_contain_text('3 each')
    expect(eng.locator('.pill.approved')).to_be_visible()
    eng.screenshot(path=os.path.join(SHOTS, '53-van.png'), full_page=True)
    eng.goto(APP + '#/')
    eng.click('#new')
    eng.click('.client-pick button:has-text("Sanidrain (own customers)")')
    expect(eng.locator('[name=engineerId] option:checked')).to_have_text('Ciara Walsh')
    eng.fill('[name=customerName]', 'Aoife Kelly')
    eng.fill('[name=siteAddress]', '3 Example Lane, Dublin 15')
    def pad_sign():
        eng.wait_for_selector('#pad')
        eng.evaluate("document.querySelector('#pad').scrollIntoView({block:'center'})")
        bx = eng.locator('#pad').bounding_box()
        eng.mouse.move(bx['x'] + 30, bx['y'] + 120); eng.mouse.down()
        for i in range(1, 25):
            eng.mouse.move(bx['x'] + 30 + i * 12, bx['y'] + (60 if i % 2 else 140), steps=2)
        eng.mouse.up()
    eng.click('#finish')
    eng.click('#modal [data-a="1"]')  # no findings
    eng.click('#modal [data-a="1"]')  # no drawing
    pad_sign()
    eng.click('#finish')
    expect(eng.locator('text=Survey done.')).to_be_visible()
    eng.click('#start')
    eng.fill('[name=workDone]', 'Fitted a RatStop.')
    eng.click('#addCat')
    expect(eng.locator('#ml [data-m]', has_text='RatStop non-return valve 150mm')).to_contain_text('3 each in the van')
    eng.click('#ml [data-m]:has-text("RatStop non-return valve 150mm")')
    eng.click('#lf button.primary')
    eng.click('#sign')
    eng.click('#modal [data-a="1"]')  # no after photos
    eng.check('#terms'); eng.check('#ok')
    for who in ['customer', 'engineer']:
        pad_sign()
        eng.click('#finish')
        if who == 'customer':
            expect(eng.locator('.sign-intro')).to_have_text('Engineer sign-off')
    expect(eng.locator('text=Job done.')).to_be_visible()
    # Reports go to HQ: no emailing from the engineer's phone
    expect(eng.locator('#reviewCard')).to_contain_text('HQ review')
    assert eng.locator('#email').count() == 0
    eng.goto(APP + '#/van')
    sync_now(eng)
    expect(eng.locator('.line', has_text='RatStop non-return valve 150mm')).to_contain_text('2 each')

    # ---------- HQ sees the warehouse, the van and the total
    hq.goto(APP + '#/admin/materials')
    sync_now(hq)
    hq.locator('.line', has_text='RatStop non-return valve 150mm').click()
    table = hq.locator('.loc-table')
    expect(table).to_contain_text('Ciara Walsh’s van')
    txt = table.inner_text()
    assert 'Warehouse / HQ\n11 each' in txt and 'Ciara Walsh’s van\n2 each' in txt and 'Total\n13 each' in txt, txt
    hq.screenshot(path=os.path.join(SHOTS, '54-hq-locations.png'), full_page=True)
    assert len([n for n in FOLDER if n.endswith('.gjsync.json')]) == 2, list(FOLDER)
    reports = {n: f['text'] for n, f in FOLDER.items() if n.startswith('review-')}
    assert len(reports) == 2 and all(n.endswith('.gjsealed.json') for n in reports), list(FOLDER)
    assert not any(w in t for t in reports.values() for w in ['Aoife', 'Kelly', 'Example Lane', 'RatStop', 'Ciara']), 'a report is readable in the folder'
    print('HQ totals OK: warehouse 11, Ciara van 2, total 13')

    # ---------- HQ review: the survey and the job came in for review
    hq.goto(APP + '#/reviews')
    expect(hq.locator('[data-tab=review]')).to_contain_text('(2)')
    expect(hq.locator('#list .docket')).to_have_count(2)
    expect(hq.locator('#list')).to_contain_text('Aoife Kelly')
    hq.screenshot(path=os.path.join(SHOTS, '57-for-review.png'), full_page=True)
    hq.click('#list .docket:has-text("Survey report")')
    expect(hq.locator('#reviewCard')).to_contain_text('Ciara Walsh sent this survey report')
    hq.click('#rvEdit')
    expect(hq.locator('body')).to_contain_text('changing a finished survey for review')
    hq.fill('[name=customerPhone]', '01 555 0199')
    hq.click('#finish')
    expect(hq.locator('body')).to_contain_text('For review')
    hq.click('#rvOk')
    hq.click('#modal [data-a="1"]')
    expect(hq.locator('.review-mark')).to_contain_text('Reviewed by HQ office')
    job_id = hq.url.split('/survey/')[1].split('/')[0]
    b64 = hq.evaluate("""async (id) => {
      const [{ db }, { makePdf }] = await Promise.all([import('./js/db.js'), import('./js/services.js')]);
      const { bytes } = await makePdf(await db.getJob(id), 'survey');
      let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s);
    }""", job_id)
    pdf = os.path.join(OUT, 'e2e-reviewed-survey.pdf')
    open(pdf, 'wb').write(base64.b64decode(b64))
    txt = subprocess.run(['pdftotext', pdf, '-'], capture_output=True, text=True).stdout
    assert 'Reviewed by HQ: HQ office' in txt and '01 555 0199' in txt, txt[-600:]
    # the job: start emailing, change mind; then approve
    hq.goto(APP + '#/job/' + job_id)
    expect(hq.locator('#reviewCard')).to_contain_text('job report')
    hq.click('#rvSend')
    hq.click('#modal [data-a="0"]')
    expect(hq.locator('#reviewCard')).to_be_visible()
    hq.click('#rvEdit')
    hq.fill('[name=workDone]', 'Fitted a RatStop non-return valve on the main line.')
    hq.click('#sign')
    expect(hq.locator('body')).to_contain_text('on the main line')
    hq.click('#rvOk')
    hq.click('#modal [data-a="1"]')
    expect(hq.locator('.review-mark')).to_contain_text('Reviewed by HQ office')
    hq.goto(APP + '#/van')
    sync_now(hq)
    assert all(json.loads(f['text']).get('done') for n, f in FOLDER.items() if n.startswith('review-')), 'review files not cleared'
    hq.goto(APP + '#/reviews')
    expect(hq.locator('#list')).to_contain_text('Nothing to review')
    # the engineer sees it was reviewed
    eng.goto(APP + '#/van')
    sync_now(eng)
    eng.goto(APP + '#/job/' + job_id)
    expect(eng.locator('#reviewCard')).to_contain_text('Reviewed by HQ office')
    eng.screenshot(path=os.path.join(SHOTS, '58-reviewed.png'), full_page=True)
    print('HQ review OK')

    # ---------- signed records: every record in the folder is signed; a hand edit is caught
    docs = {n: json.loads(f['text']) for n, f in FOLDER.items() if n.endswith('.gjsync.json')}
    for n, d in docs.items():
        assert d.get('deviceKey') and all(e.get('sig') for e in d['events'] if e['deviceId'] == d['deviceId']), n
    hq.goto(APP + '#/admin/sync')
    hq_id = None
    for n, d in docs.items():
        if any(e['type'] == 'move' and e['data'].get('location', '').startswith('van:') and e['data'].get('delta', 0) < 0 and e['deviceId'] == d['deviceId'] for e in d['events']):
            eng_file = n
    d = docs[eng_file]
    used = next(e for e in d['events'] if e['type'] == 'move' and e['deviceId'] == d['deviceId'] and e['data']['delta'] < 0)
    used['data']['delta'] = -0.0001  # pretend almost nothing was used
    clock[0] += 1
    FOLDER[eng_file] = {'text': json.dumps(d), 'modified': clock[0]}
    hq.click('#syncNow2')
    expect(hq.locator('#security')).to_contain_text('changed after being made', timeout=10000)
    expect(hq.locator('#security')).to_contain_text('Key ')
    hq.screenshot(path=os.path.join(SHOTS, '55-sync-security.png'), full_page=True)
    print('signed records OK: hand edit caught')

    # ---------- tools and customers travel through the same folder
    hq.goto(APP + '#/admin/tools')
    if hq.locator('.pin-keys').count():
        type_pin(hq, PIN)
    hq.click('#save')
    hq.fill('#f [name=name]', 'CCTV camera RIDGID SeeSnake')
    hq.select_option('#f [name=holder]', label='Ciara Walsh')
    hq.click('#save')
    expect(hq.locator('#groups')).to_contain_text('CCTV camera RIDGID SeeSnake')
    hq.goto(APP + '#/customers')
    hq.click('#save')
    hq.fill('#f [name=name]', 'Tesco Blanchardstown')
    hq.click('#addSite')
    hq.fill('#sites textarea', 'Blanchardstown Centre, Dublin 15')
    hq.click('#save')
    hq.goto(APP + '#/van')
    sync_now(hq)
    eng.goto(APP + '#/van')
    sync_now(eng)
    eng.goto(APP + '#/tools')
    expect(eng.locator('main')).to_contain_text('CCTV camera RIDGID SeeSnake')
    eng.goto(APP + '#/customers')
    expect(eng.locator('#list')).to_contain_text('Tesco Blanchardstown')
    print('tools and customers synced OK')

    # ---------- HQ devices: the engineer's phone can't use HQ screens; HQ sees the dashboard
    eng.goto(APP + '#/admin/requests')
    if eng.locator('.pin-keys').count():
        type_pin(eng, PIN)
    expect(eng.locator('main')).to_contain_text('Only HQ devices can do this', timeout=10000)
    eng.goto(APP + '#/settings')
    expect(eng.locator('main')).not_to_contain_text('Tool register')
    expect(eng.locator('#becomeHq')).to_be_visible()
    hq.goto(APP + '#/admin/hq')
    if hq.locator('.pin-keys').count():
        type_pin(hq, PIN)
    expect(hq.locator('.tiles')).to_contain_text('Signed today')
    expect(hq.locator('#today')).to_contain_text('Ciara Walsh')
    expect(hq.locator('main')).to_contain_text('HQ device for HQ office')
    hq.screenshot(path=os.path.join(SHOTS, '56-hq-dashboard.png'), full_page=True)
    hq.goto(APP + '#/admin/sync')
    expect(hq.locator('#security')).to_contain_text('HQ devices are set up')
    print('HQ devices and dashboard OK')

    # ---------- HQ assigns a one-off job; it appears on Ciara's phone, filled in
    hq.goto(APP + '#/admin/hq')
    hq.click('#given [data-go="/assign/new"]')
    hq.select_option('[name=customerId]', 'new')
    hq.click('#save')
    expect(hq.locator('#toast')).to_contain_text('Add the customer’s name')
    hq.fill('[name=newName]', 'Nora Quinn')
    hq.fill('[name=newPhone]', '01 555 0142')
    hq.fill('[name=newAddress]', '8 Example Mews\nDublin 7')
    hq.fill('[name=name]', 'Blocked drain in the yard')
    hq.select_option('[name=engineerId]', label='Ciara Walsh')
    hq.fill('[name=instructions]', 'Be there for 10 am.\nGate code 2468 <b>')
    hq.screenshot(path=os.path.join(SHOTS, '64-assign-form.png'), full_page=True)
    hq.click('#save')
    expect(hq.locator('#toast')).to_contain_text('Assigned to Ciara Walsh')
    expect(hq.locator('main')).to_contain_text('Nora Quinn · Blocked drain in the yard')
    hq.goto(APP + '#/van')
    sync_now(hq)
    eng.goto(APP + '#/van')
    sync_now(eng)
    eng.goto(APP + '#/visits')
    expect(eng.locator('main')).not_to_contain_text('Nora Quinn')
    eng.goto(APP + '#/')
    expect(eng.locator('#assigned')).to_contain_text('Assigned to Ciara Walsh')
    eng.screenshot(path=os.path.join(SHOTS, '65-assigned-home.png'), full_page=True)
    eng.click('#assigned .docket')
    expect(eng.locator('main')).to_contain_text('Gate code 2468 <b>')
    expect(eng.locator('main')).to_contain_text('01 555 0142')
    assert eng.locator('#save, #cancel').count() == 0, 'engineers can only read and start it'
    eng.screenshot(path=os.path.join(SHOTS, '66-assigned-job.png'), full_page=True)
    eng.click('#startNow')
    expect(eng.locator('[name=customerName]')).to_have_value('Nora Quinn')
    expect(eng.locator('[name=siteAddress]')).to_have_value('8 Example Mews\nDublin 7')
    expect(eng.locator('#fromHq')).to_contain_text('Gate code 2468')
    eng.screenshot(path=os.path.join(SHOTS, '67-assigned-survey.png'))
    eng.click('#finish')
    eng.click('#modal [data-a="1"]')
    eng.click('#modal [data-a="1"]')
    pad_sign()
    eng.click('#finish')
    eng.click('#start')
    expect(eng.locator('[name=jobTitle]')).to_have_value('Blocked drain in the yard')
    expect(eng.locator('#fromHq')).to_contain_text('Gate code 2468')
    expect(eng.locator('[name=notes]')).to_have_value('')
    eng.goto(APP + '#/')
    expect(eng.locator('#list')).to_be_visible()
    expect(eng.locator('#assigned')).to_have_count(0)
    eng.goto(APP + '#/assign/new')
    expect(eng.locator('#toast')).to_contain_text('Only HQ can assign jobs')
    eng.goto(APP + '#/van')
    sync_now(eng)
    hq.goto(APP + '#/van')
    sync_now(hq)
    hq.goto(APP + '#/assigned')
    expect(hq.locator('.card', has_text='Started')).to_contain_text('Nora Quinn')
    eng.goto(APP + '#/')
    eng.click('[data-tab=todo]')
    eng.click('#list .docket:has-text("Nora Quinn")')
    eng.fill('[name=workDone]', 'Cleared the blockage.')
    eng.click('#sign')
    eng.click('#modal [data-a="1"]')
    eng.check('#terms'); eng.check('#ok')
    for who in ['customer', 'engineer']:
        pad_sign()
        eng.click('#finish')
        if who == 'customer':
            expect(eng.locator('.sign-intro')).to_have_text('Engineer sign-off')
    expect(eng.locator('text=Job done.')).to_be_visible()
    eng.goto(APP + '#/van')
    sync_now(eng)
    hq.goto(APP + '#/van')
    sync_now(hq)
    hq.goto(APP + '#/assigned')
    expect(hq.locator('.card', has_text='Done')).to_contain_text('Nora Quinn')
    saved = hq.evaluate("async () => (await (await import('./js/db.js')).db.all('contracts')).find((c) => c.oneOff)")
    assert saved['doneAt'] and saved['status'] == 'ended', saved
    # change of plan: a second job for a saved customer, then cancelled
    hq.goto(APP + '#/assign/new')
    hq.select_option('[name=customerId]', label='Tesco Blanchardstown')
    hq.fill('[name=name]', 'Check the grease trap')
    hq.select_option('[name=engineerId]', label='Ciara Walsh')
    hq.click('#save')
    hq.goto(APP + '#/van')
    sync_now(hq)
    eng.goto(APP + '#/van')
    sync_now(eng)
    eng.goto(APP + '#/')
    expect(eng.locator('#assigned')).to_contain_text('Check the grease trap')
    hq.goto(APP + '#/assigned')
    hq.click('.line:has-text("grease trap")')
    hq.click('#cancel')
    hq.click('#modal [data-a="1"]')
    expect(hq.locator('.card', has_text='Cancelled')).to_contain_text('grease trap')
    hq.goto(APP + '#/van')
    sync_now(hq)
    eng.goto(APP + '#/van')
    sync_now(eng)
    eng.goto(APP + '#/')
    expect(eng.locator('#list')).to_be_visible()
    expect(eng.locator('#assigned')).to_have_count(0)
    alerts = [a['text'] for a in hq.evaluate("async () => (await import('./js/stock-service.js')).syncAlerts()")]
    assert not any('only HQ can make' in a for a in alerts), alerts
    print('assigned jobs OK')
    hq.goto(APP + '#/admin/sync')
    expect(hq.locator('#security')).to_be_visible()

    # ---------- HQ deactivates the engineer's phone, then opens it again
    assert hq.locator('[data-power]').count() == 1, 'no button for this device itself'
    eng.goto(APP + '#/admin/sync')
    if eng.locator('.pin-keys').count():
        type_pin(eng, PIN)
    expect(eng.locator('#security')).to_contain_text('on an HQ device')
    assert eng.locator('[data-power]').count() == 0, 'engineers have no Deactivate button'
    hq.screenshot(path=os.path.join(SHOTS, '59-security-deactivate.png'), full_page=True)
    hq.goto(APP + '#/admin/hq')
    hq.click('[data-power][data-to=off]')
    expect(hq.locator('#modal')).to_contain_text('Nothing on it is erased')
    hq.screenshot(path=os.path.join(SHOTS, '60-deactivate-ask.png'))
    hq.click('#modal [data-a="1"]')
    expect(hq.locator('#toast')).to_contain_text('will lock when it next syncs', timeout=10000)
    expect(hq.locator('[data-off]')).to_contain_text('Not locked yet')
    # the phone is in the middle of the customers screen when it syncs by itself
    eng.goto(APP + '#/customers')
    expect(eng.locator('#list')).to_contain_text('Tesco Blanchardstown')
    eng.evaluate("window.dispatchEvent(new Event('online'))")
    expect(eng.locator('#deactivated')).to_contain_text('by HQ office', timeout=10000)
    eng.screenshot(path=os.path.join(SHOTS, '61-deactivated.png'), full_page=True)
    for path in ['#/', '#/settings', '#/help', '#/admin/backup', '#/job/' + job_id]:
        eng.goto(APP + path)
        eng.reload()
        expect(eng.locator('#deactivated')).to_be_visible()
        expect(eng.locator('body')).not_to_contain_text('Tesco')
    eng.click('#lockCheck')
    expect(eng.locator('#lockMsg')).to_contain_text('Still deactivated', timeout=10000)
    hq.click('#refresh')
    expect(hq.locator('[data-off]')).to_contain_text('Locked', timeout=10000)
    expect(hq.locator('[data-off]')).not_to_contain_text('Not locked yet')
    hq.screenshot(path=os.path.join(SHOTS, '62-dashboard-locked.png'), full_page=True)
    hq.click('[data-power][data-to=on]')
    hq.click('#modal [data-a="1"]')
    expect(hq.locator('#toast')).to_contain_text('will open when it next syncs', timeout=10000)
    eng.goto(APP + '#/customers')
    eng.click('#lockCheck')
    expect(eng.locator('#list')).to_contain_text('Tesco Blanchardstown', timeout=10000)
    hq.goto(APP + '#/van')
    sync_now(hq)
    hq.goto(APP + '#/admin/hq')
    expect(hq.locator('[data-power][data-to=off]')).to_be_visible()
    assert hq.locator('[data-off]').count() == 0
    print('deactivate and reactivate OK')

    # ---------- Years of stock changes: old ones move to history files, totals stay the same
    COUNT = int(os.environ.get('HISTORY', '9000'))
    hq.evaluate("""async (count) => {
      const { db } = await import('./js/db.js');
      const m = (await db.allMaterials()).find((x) => x.name.startsWith('RatStop non-return valve 150'));
      const at = Date.parse('2026-01-01');
      for (let i = 0; i < count; i += 3000) {
        await db.addMovements(Array.from({ length: Math.min(3000, count - i) }, (_, k) => ({
          materialId: m.id, delta: (i + k) % 3 ? 1 : -1, reason: 'add', note: 'Delivery from the supplier', at: new Date(at + (i + k) * 1000).toISOString() })));
      }
    }""", COUNT)
    total = """async () => {
      const [{ db }, { computeStock }] = await Promise.all([import('./js/db.js'), import('./js/stock.js')]);
      const m = (await db.allMaterials()).find((x) => x.name.startsWith('RatStop non-return valve 150'));
      return [computeStock(await db.all('movements')).get(m.id).total, m.stock, (await db.all('movements')).length];
    }"""
    run = """async () => { const t = performance.now(); const r = await (await import('./js/stock-service.js')).runSync(); return { ms: Math.round(performance.now() - t), ...r }; }"""
    first = hq.evaluate(run)
    history = sorted(n for n in FOLDER if re.search(r'\.a\d{4}\.gjsync\.json$', n))
    assert history and first['parts'] == len(history), (first, FOLDER.keys())
    assert all(len(f['text'].encode()) < 5 * 1024 * 1024 for n, f in FOLDER.items() if n.endswith('.gjsync.json'))
    took = eng.evaluate(run)
    # (Both devices were set up from one backup, so copies of its records are reported as "changed".)
    assert not took['problems'] and not [a for a in took['alerts'] if 'changed after' not in a], (took['problems'], took['alerts'])
    a, b2 = hq.evaluate(total), eng.evaluate(total)
    assert a == b2 and a[0] == a[1], (a, b2)
    stamps = {n: FOLDER[n]['modified'] for n in history}
    again = hq.evaluate(run)
    later = eng.evaluate(run)
    assert stamps == {n: FOLDER[n]['modified'] for n in history} and not later['imported']
    print('sync times in ms: split', first['ms'], '· first read', took['ms'], '· after that', again['ms'], later['ms'])
    hq.goto(APP + '#/')
    hq.goto(APP + '#/admin/sync')
    hq.wait_for_selector('.pin-keys, #syncSize')
    if hq.locator('.pin-keys').count():
        type_pin(hq, PIN)
    expect(hq.locator('#syncSize')).to_contain_text('history file')
    hq.locator('.card', has=hq.locator('#syncSize')).screenshot(path=os.path.join(SHOTS, '63-sync-size.png'))
    print('history files OK:', len(history))
    b.close()

if errors:
    print('PAGE ERRORS', errors); sys.exit(1)
print('STOCK SYNC CHECKS PASSED')
