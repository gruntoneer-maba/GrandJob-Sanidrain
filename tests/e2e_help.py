"""Help and manual: works before setup, search, chapters, links, ? buttons and the PDF.
Needs tests/out/e2e.gjbackup from e2e_app.py."""
import os
from playwright.sync_api import sync_playwright, expect
from licence_helper import use_test_key, activate

BASE = os.environ.get('BASE', 'http://localhost:8787')
APP = f'{BASE}/www/index.html'
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
SHOTS = os.path.join(OUT, 'shots')
os.makedirs(SHOTS, exist_ok=True)
errors = []

def shot(page, name):
    page.screenshot(path=os.path.join(SHOTS, f'{name}.png'))

def pin(page, digits='482915'):
    for d in digits:
        page.click(f'#modal [data-k="{d}"]')

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 400, 'height': 860}, has_touch=True, accept_downloads=True)
    use_test_key(ctx)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append('CSP: ' + m.text) if 'Content Security Policy' in m.text else None)

    # Before setup: the welcome screen links to Help.
    page.goto(APP)
    activate(page)
    page.click('text=Read how GrandJob Sanidrain works')
    expect(page.locator('.bar h1')).to_have_text('Help')
    expect(page.locator('#hidx .card.rows')).to_have_count(3)
    shot(page, '60-help-index')

    # Search
    page.fill('#hq', 'app password')
    expect(page.locator('#hres .row').first).to_contain_text('Sending reports by email')
    expect(page.locator('#hidx')).to_be_hidden()
    shot(page, '61-help-search')
    page.locator('#hres .row').first.click()
    expect(page.locator('.help h2')).to_have_text('Sending reports by email')
    expect(page.locator('.help h3', has_text='Gmail and Google Workspace')).to_be_visible()
    shot(page, '62-help-email')

    # A link inside a chapter
    page.goto(f'{APP}#/help/sync')
    expect(page.locator('.help h2')).to_have_text('Sharing stock between devices')
    expect(page.locator('.help .help-note').first).to_be_visible()
    shot(page, '63-help-sync')
    page.locator('.help a', has_text='Microsoft 365').first.click()
    expect(page.locator('.help h2')).to_have_text('Microsoft 365 (OneDrive and SharePoint)')
    shot(page, '64-help-it-microsoft')
    page.click('.bar [data-go="/help"]')
    expect(page.locator('.bar h1')).to_have_text('Help')

    # The manual PDF
    page.fill('#hq', '')
    with page.expect_download() as dl:
        page.click('#pdf')
    path = dl.value.path()
    data = open(path, 'rb').read()
    assert data.startswith(b'%PDF-1.4') and len(data) > 20000, len(data)
    assert dl.value.suggested_filename.startswith('GrandJob-Sanidrain-manual-'), dl.value.suggested_filename
    print('manual PDF OK', len(data), 'bytes')

    # Restore the company, then the ? buttons open the right chapter and Done goes back.
    page.goto(APP)
    with page.expect_file_chooser() as fc:
        page.click('#restore')
    fc.value.set_files(os.path.join(OUT, 'e2e.gjbackup'))
    page.fill('#modal input[type=password]', 'van-backup-2026')
    page.click('#modal button.primary')
    page.click('#modal [data-a="1"]')
    expect(page.locator('.company-line')).to_be_visible(timeout=10000)

    page.click('.bar [data-go="/settings"]')
    page.click('text=Help and manual')
    expect(page.locator('.bar h1')).to_have_text('Help')
    page.click('.bar [data-go="/settings"]')
    expect(page.locator('.bar h1')).to_have_text('Settings')

    page.click('text=Email')
    pin(page)
    expect(page.locator('.bar h1')).to_have_text('Email')
    page.click('.bar [aria-label="Help"]')
    expect(page.locator('.help h2')).to_have_text('Sending reports by email')
    page.click('.bar [aria-label="Close help"]')
    expect(page.locator('.bar h1')).to_have_text('Email')

    # Microsoft 365: choosing "Sign in with Microsoft" hides the password fields.
    expect(page.locator('#msChoice')).to_be_hidden()
    page.select_option('#preset', 'outlook')
    expect(page.locator('#msChoice')).to_be_visible()
    expect(page.locator('#pwFields')).to_be_visible()
    page.check('[name=auth][value=microsoft]')
    expect(page.locator('#pwFields')).to_be_hidden()
    expect(page.locator('#msStatus')).to_contain_text('isn’t set up in this build')
    expect(page.locator('#msSignIn')).to_be_disabled()
    shot(page, '66-email-microsoft')
    page.check('[name=auth][value=password]')
    expect(page.locator('#pwFields')).to_be_visible()

    page.goto(f'{APP}#/admin/sync')
    expect(page.locator('.bar h1')).to_have_text('Stock locations and sync')
    expect(page.locator('#prov')).to_contain_text('Google Drive (beta)')
    # The sign-ins stay hidden (a Dropbox folder can still be picked through the phone's folder picker).
    expect(page.locator('#prov input')).to_have_count(3)
    for hidden in ('dropbox', 'microsoft'):
        expect(page.locator(f'#prov input[value={hidden}]')).to_have_count(0)
    page.click('.bar [aria-label="Help"]')
    expect(page.locator('.help h2')).to_have_text('Sharing stock between devices')
    page.click('.bar [aria-label="Close help"]')
    expect(page.locator('.bar h1')).to_have_text('Stock locations and sync')

    page.goto(f'{APP}#/expenses')
    page.click('.bar [aria-label="Help"]')
    expect(page.locator('.help h2')).to_have_text('Expenses and receipts')

    # Tablet width
    page.set_viewport_size({'width': 1280, 'height': 800})
    page.goto(f'{APP}#/help/vans')
    expect(page.locator('.help h2')).to_have_text('Warehouse and vans')
    shot(page, '65-help-tablet')

    b.close()

assert not errors, errors
print('HELP CHECKS PASSED')
