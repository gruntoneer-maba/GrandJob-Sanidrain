"""Windows app test: the web app with a simulated Electron bridge and Chrome's fake camera.
Needs tests/out/e2e.gjbackup from e2e_app.py."""
import os, sys, json
from playwright.sync_api import sync_playwright, expect
from licence_helper import use_test_key, activate

BASE = os.environ.get('BASE', 'http://localhost:8787')
APP = f'{BASE}/www/index.html'
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
SHOTS = os.path.join(OUT, 'shots')
PIN = '482915'
errors = []

BRIDGE = """
(() => {
  const calls = []; const local = {};
  window.__desk = { calls, local };
  const rec = (name, args, ret) => { calls.push({ name, args: JSON.parse(JSON.stringify(args || {}, (k, v) => v instanceof Uint8Array ? { bytes: v.length } : v)) }); return Promise.resolve(ret); };
  window.GrandJobDesktop = {
    platform: 'windows',
    sendMail: (a) => rec('sendMail', a, { ok: true }),
    saveAs: (a) => rec('saveAs', a, { path: 'C:\\\\Users\\\\Mihai\\\\Documents\\\\' + a.fileName, name: a.fileName }),
    chooseFolder: (a) => rec('chooseFolder', a, 'G:\\\\My Drive\\\\GrandJob'),
    writeToFolder: (a) => rec('writeToFolder', a, { path: a.folder + '\\\\' + a.fileName, name: a.fileName }),
    canWriteFolder: (a) => rec('canWriteFolder', a, true),
    saveLocalBackup: (a) => { local[a.name] = a.bytes; return rec('saveLocalBackup', a, true); },
    listLocalBackups: (a) => rec('listLocalBackups', a, Object.entries(local).map(([name, b]) => ({ name, size: b.length, mtime: Date.now() }))),
    readLocalBackup: (a) => rec('readLocalBackup', a, local[a.name]),
    deleteLocalBackup: (a) => { delete local[a.name]; return rec('deleteLocalBackup', a, true); },
    composeEmail: (a) => rec('composeEmail', a, { file: 'C:\\\\tmp\\\\' + a.fileName }),
    openExternal: (a) => rec('openExternal', a, true),
  };
})();
"""

def calls(page, name):
    return [c for c in page.evaluate('window.__desk.calls') if c['name'] == name]

def type_pin(page, pin):
    page.wait_for_selector('.pin-keys')
    for d in pin:
        page.click(f'.pin-keys [data-k="{d}"]')

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 800})
    use_test_key(ctx)
    ctx.grant_permissions(['camera'])
    ctx.add_init_script(BRIDGE)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append('CSP: ' + m.text) if 'Content Security Policy' in m.text else None)
    page.goto(APP)
    activate(page)
    with page.expect_file_chooser() as fc:
        page.click('#restore')
    fc.value.set_files(os.path.join(OUT, 'e2e.gjbackup'))
    page.fill('#modal input[type=password]', 'van-backup-2026')
    page.click('#modal button.primary')
    page.click('#modal [data-a="1"]')
    expect(page.locator('#paneList .company-line')).to_be_visible(timeout=10000)

    # email app hand-off (no SMTP yet)
    page.click('[data-tab=signed]')
    page.locator('#paneList .docket').first.click()
    page.click('#email')
    expect(page.locator('#sendBtn')).to_have_text('Open email app')
    page.click('#sendBtn')
    page.wait_for_timeout(500)
    c = calls(page, 'composeEmail')
    assert c and c[0]['args']['to'] == ['siobhan@example.ie'] and c[0]['args']['bytes']['bytes'] > 10000, c
    print('email app hand-off OK')

    # SMTP set up -> sends directly from the PC
    page.goto(APP + '#/admin/email')
    type_pin(page, PIN)
    page.select_option('#preset', 'gmail')
    page.fill('#f [name=username]', 'office@murphyplumbing.ie')
    page.fill('#f [name=password]', 'abcd efgh ijkl mnop')
    page.fill('#f [name=fromName]', 'Murphy Plumbing')
    page.fill('#f [name=fromEmail]', 'office@murphyplumbing.ie')
    page.click('#save')
    expect(page.locator('text=Email settings saved')).to_be_visible()
    page.goto(APP + '#/')
    expect(page.locator('#paneList .docket').first).to_be_visible()
    page.click('[data-tab=signed]')
    page.locator('#paneList .docket').first.click()
    page.click('#email')
    expect(page.locator('#sendBtn')).to_have_text('Send')
    page.fill('#ef [name=to]', 'siobhan@example.ie, office@murphyplumbing.ie')
    page.click('#sendBtn')
    expect(page.locator('#toast')).to_have_text('Report sent')
    s = calls(page, 'sendMail')[0]['args']
    assert s['host'] == 'smtp.gmail.com' and s['security'] == 'starttls' and s['to'] == ['siobhan@example.ie', 'office@murphyplumbing.ie'], s
    assert s['attachments'][0]['filename'].startswith('JobReport-') and s['attachments'][0]['bytes']['bytes'] > 10000
    print('SMTP send OK')

    # Share PDF -> Save as dialog
    page.locator('#paneList .docket').first.click()
    page.click('#share')
    page.wait_for_timeout(500)
    assert calls(page, 'saveAs')[0]['args']['fileName'].endswith('.pdf')
    print('save PDF OK')

    # Cloud storage: backups to a synced Google Drive folder, plus copies of report PDFs
    page.goto(APP + '#/admin/backup')
    page.click('[data-go="/admin/cloud"]')
    expect(page.locator('#addPlace')).to_have_text('Add a cloud place')
    page.click('#addPlace')
    expect(page.locator('.lines')).to_contain_text('Google Drive', timeout=10000)
    page.click('#pickFolder')
    expect(page.locator('.kv')).to_contain_text('Google Drive', timeout=10000)
    page.screenshot(path=os.path.join(SHOTS, '40-desktop-cloud.png'), full_page=True)
    page.click('#backupNow')
    expect(page.locator('#toast')).to_contain_text('Backed up', timeout=10000)
    expect(page.locator('#toast')).to_contain_text('Google Drive')
    w = calls(page, 'writeToFolder')
    assert len(w) == 2 and w[0]['args']['folder'] == 'G:\\My Drive\\GrandJob' and w[1]['args']['fileName'] == w[0]['args']['fileName'], w
    page.goto(APP + '#/admin/backup')
    expect(page.locator('.kv')).to_contain_text('Google Drive')
    expect(page.locator('[data-restore]')).to_have_count(1)
    print('cloud backups OK')
    # a signed job: save its PDF to the cloud folder
    page.goto(APP + '#/')
    page.locator('#paneList .docket').first.click()
    expect(page.locator('#cloud')).to_have_text('Save to Google Drive')
    page.click('#cloud')
    expect(page.locator('#toast')).to_contain_text('to Google Drive', timeout=10000)
    w = calls(page, 'writeToFolder')
    assert w[-1]['args']['fileName'].endswith('.pdf') and w[-1]['args']['folder'] == 'G:\\My Drive\\GrandJob', w[-1]
    expect(page.locator('#cloudInfo')).to_contain_text('just now')
    print('report PDF to cloud OK')

    # Camera: take a photo with the PC/tablet camera
    page.goto(APP + '#/')
    page.click('#new')
    page.click('.client-pick button:has-text("Sanidrain (own customers)")')
    expect(page.locator('#pasteShot')).to_be_visible()  # Windows: paste a Google Maps screenshot
    page.click('[data-cam=survey]')
    expect(page.locator('.cam video')).to_be_visible()
    for _ in range(100):  # no wait_for_function: it needs eval, which the app's CSP blocks
        if page.evaluate("document.querySelector('.cam video').videoWidth > 0"):
            break
        page.wait_for_timeout(100)
    page.screenshot(path=os.path.join(SHOTS, '41-desktop-camera.png'))
    page.click('[data-a=snap]')
    expect(page.locator('#photos-survey .photo')).to_have_count(1)
    print('camera OK')
    b.close()

if errors:
    print('PAGE ERRORS', errors); sys.exit(1)
print('DESKTOP CHECKS PASSED')
