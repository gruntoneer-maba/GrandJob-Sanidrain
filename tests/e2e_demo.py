"""The demo backup: opens in its own database, shows the size warning, splits, and leaves real data alone.
Needs tests/out/e2e.gjbackup (e2e_app.py) and tests/out/demo.gjbackup (node scripts/make-demo.mjs tests/out/demo.gjbackup)."""
import os, sys, re
from playwright.sync_api import sync_playwright, expect
from licence_helper import use_test_key, activate

APP = os.environ.get('BASE', 'http://localhost:8787') + '/www/index.html'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
SHOTS = os.path.join(OUT, 'shots')
errors = []

COUNTS = """async () => {
  const { db, STORES } = await import('./js/db.js');
  const out = {};
  for (const s of STORES) if (s !== 'kv') out[s] = (await db.all(s)).map((r) => r.id).sort();
  out.licence = await db.get('licence'); out.deviceId = await db.get('deviceId'); out.sync = await db.get('syncSettings');
  return out;
}"""

def choose(page, name, password):
    page.evaluate("import('./js/setup.js').then((m) => { m.restoreFromFile(); })") if page.locator('#restore').count() == 0 else None
    with page.expect_file_chooser() as fc:
        if page.locator('#restore').count():
            page.click('#restore')
    fc.value.set_files(os.path.join(OUT, name))
    page.fill('#modal input[type=password]', password)
    page.click('#modal button.primary')

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 400, 'height': 860}, device_scale_factor=2)
    use_test_key(ctx)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(APP)
    activate(page, 'HQ office', hq=True)
    choose(page, 'e2e.gjbackup', 'van-backup-2026')
    page.click('#modal [data-a="1"]')
    expect(page.locator('#new')).to_be_visible(timeout=10000)
    page.evaluate("async () => (await import('./js/stock-service.js')).saveSyncSettings({ provider: 'google', enabled: true, folderId: 'REALFOLDER123' })")
    page.wait_for_timeout(5500)  # let start-up jobs finish, so the two counts can be compared
    real = page.evaluate(COUNTS)
    assert real['jobs']

    hosts = []
    ctx.on('request', lambda r: hosts.append(r.url) if 'localhost' not in r.url and not r.url.startswith(('blob:', 'data:')) else None)
    page.goto(APP + '#/admin/backup')
    page.wait_for_selector('.pin-keys')
    for d in '482915':
        page.click(f'.pin-keys [data-k="{d}"]')
    page.wait_for_selector('#restore')
    choose(page, 'demo.gjbackup', 'demo-2027')
    expect(page.locator('#modal')).to_contain_text('Your real data stays on this device')
    page.screenshot(path=os.path.join(SHOTS, '70-demo-open.png'))
    page.click('#modal [data-a="1"]')
    expect(page.locator('#demoBar')).to_contain_text('Your real data is safe', timeout=30000)

    page.goto(APP + '#/admin/sync')
    expect(page.locator('#syncNow2')).to_be_visible()
    page.click('#syncNow2')
    expect(page.locator('main')).to_contain_text('This device’s sync file is getting large', timeout=60000)
    expect(page.locator('main')).to_contain_text('Update GrandJob Sanidrain on Demo Ciara’s old phone')
    expect(page.locator('#security')).to_contain_text('HQ device for HQ office')
    page.screenshot(path=os.path.join(SHOTS, '71-demo-warning.png'), full_page=True)
    warned = page.locator('#syncSize').inner_text()
    stock = """async () => { const { db } = await import('./js/db.js'); return (await db.allMaterials()).map((m) => [m.name, m.stock]); }"""
    before = page.evaluate(stock)

    page.click('#demoUpdate')
    expect(page.locator('#demoUpdate')).to_have_count(0)
    page.click('#syncNow2')
    expect(page.locator('#syncSize')).to_contain_text('history file', timeout=60000)
    expect(page.locator('main')).not_to_contain_text('getting large')
    print(warned, '->', page.locator('#syncSize').inner_text())
    page.screenshot(path=os.path.join(SHOTS, '72-demo-split.png'), full_page=True)
    assert page.evaluate(stock) == before
    page.goto(APP + '#/admin/hq')
    expect(page.locator('main')).to_contain_text('Demo')
    page.screenshot(path=os.path.join(SHOTS, '73-demo-hq.png'))
    page.reload()
    expect(page.locator('#demoBar')).to_be_visible()

    page.click('#demoLeave')
    page.click('#modal [data-a="1"]')
    page.wait_for_selector('#new')
    assert page.locator('#demoBar').count() == 0
    back = page.evaluate(COUNTS)
    for k in real:
        if k != 'sync':
            assert back[k] == real[k], k
    assert back['sync']['folderId'] == 'REALFOLDER123'
    assert not hosts, hosts
    page.wait_for_timeout(6500)
    assert page.evaluate("async () => (await indexedDB.databases()).map((d) => d.name)") == ['grandjob-sanidrain']
    print('demo OK: real data unchanged, nothing sent')
    b.close()
if errors:
    print('PAGE ERRORS', errors); sys.exit(1)
print('DEMO CHECKS PASSED')
