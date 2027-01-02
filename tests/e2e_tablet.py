"""Tablet layout test (landscape 1280x800). Needs tests/out/e2e.gjbackup from e2e_app.py."""
import time, os, sys
from playwright.sync_api import sync_playwright, expect
from licence_helper import use_test_key, activate

BASE = os.environ.get('BASE', 'http://localhost:8787')
APP = f'{BASE}/www/index.html'
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
SHOTS = os.path.join(OUT, 'shots')
FX = os.path.join(HERE, 'fixtures')
errors = []

def shot(page, name):
    page.screenshot(path=os.path.join(SHOTS, f'{name}.png'))

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 800}, has_touch=True)
    use_test_key(ctx)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append('CSP: ' + m.text) if 'Content Security Policy' in m.text else None)
    page.goto(APP)
    activate(page)
    shot(page, '30-tablet-welcome')
    with page.expect_file_chooser() as fc:
        page.click('#restore')
    fc.value.set_files(os.path.join(OUT, 'e2e.gjbackup'))
    page.fill('#modal input[type=password]', 'van-backup-2026')
    page.click('#modal button.primary')
    page.click('#modal [data-a="1"]')

    # split view: list left, placeholder right
    expect(page.locator('.split #paneList .company-line')).to_be_visible(timeout=10000)
    expect(page.locator('#paneDetail .pane-empty')).to_be_visible()
    # a new site survey opens on the right, list stays on the left
    page.click('#new')
    page.click('.client-pick button:has-text("Owl Pest Control")')
    expect(page.locator('#paneDetail [name=customerName]')).to_be_visible()
    expect(page.locator('#paneList .docket.sel')).to_have_count(1)
    page.fill('[name=customerName]', 'Aoife Kelly')
    page.fill('[name=siteAddress]', '3 Example Lane, Dublin 15')
    page.wait_for_timeout(600)
    expect(page.locator('#paneList .docket.sel .who')).to_have_text('Aoife Kelly')  # list follows the edits
    # two columns in the detail pane
    left = page.locator('#paneDetail .cols > .col').nth(0).bounding_box()
    right = page.locator('#paneDetail .cols > .col').nth(1).bounding_box()
    assert right['x'] > left['x'] + 200 and abs(right['y'] - left['y']) < 5, (left, right)
    expect(page.locator('#paneDetail .bar h1')).to_have_text('Aoife Kelly')
    shot(page, '31-tablet-survey')
    # the drawing editor fills the screen
    with page.expect_file_chooser() as fc:
        page.click('#addShot')
    fc.value.set_files(os.path.join(HERE, 'fixtures', 'map-screenshot.jpg'))
    expect(page.locator('.draw')).to_be_visible()
    cv = page.locator('.draw canvas').bounding_box()
    assert cv['height'] > 500, cv
    shot(page, '31b-tablet-drawing')
    page.click('.draw [data-a=cancel]')
    # signed job from the list
    page.click('[data-tab=signed]')
    page.locator('#paneList .docket').first.click()
    expect(page.locator('#paneDetail .summary img.sig').first).to_be_visible()
    shot(page, '32-tablet-signed')
    # dialogs are centred, not bottom sheets
    page.click('#email')
    box = page.locator('#modal .sheet').bounding_box()
    assert box['width'] <= 560 and box['y'] + box['height'] < 780 and box['x'] > 300, box
    shot(page, '33-tablet-dialog')
    page.click('#modal [data-a="0"]')

    # signing: summary left, big pad right
    page.click('[data-tab=surveys]')
    page.locator('#paneList .docket', has_text='Aoife Kelly').click()
    page.click('#finish')
    page.click('#modal [data-a="1"]')  # no findings -> continue
    page.click('#modal [data-a="1"]')  # no drawing -> continue
    expect(page.locator('#pad')).to_be_visible()
    pad = page.locator('#pad').bounding_box()
    assert pad['height'] >= 300 and pad['x'] > 600, pad
    shot(page, '34-tablet-sign')

    # expenses split view
    page.goto(APP + '#/expenses')
    page.click('[data-tab=sent]')
    page.click('[data-view]')
    page.locator('#paneList .xrow').first.click()
    expect(page.locator('#paneDetail .xref')).to_contain_text(f'EXP-SM-{time.strftime("%y")}-000')
    expect(page.locator('#paneList .xrow.sel')).to_have_count(1)
    shot(page, '35-tablet-expenses')

    # portrait tablet (800 wide): back to the single-column layout
    page.set_viewport_size({'width': 800, 'height': 1280})
    page.wait_for_timeout(500)
    expect(page.locator('.split')).to_have_count(0)
    shot(page, '36-tablet-portrait')
    page.set_viewport_size({'width': 1280, 'height': 800})
    page.wait_for_timeout(500)
    expect(page.locator('.split')).to_have_count(1)
    page.goto(APP + '#/settings')
    shot(page, '37-tablet-settings')
    b.close()

if errors:
    print('PAGE ERRORS', errors); sys.exit(1)
print('TABLET CHECKS PASSED')
