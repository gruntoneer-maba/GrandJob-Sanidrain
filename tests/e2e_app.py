"""End-to-end browser test of GrandJob Sanidrain: setup, client companies,
site survey, job, reports, expenses, backup and restore.
Run: node tests/serve.mjs 8787 &  python3 tests/e2e_app.py
"""
import os, re, sys, subprocess
from playwright.sync_api import sync_playwright, expect
from licence_helper import use_test_key, activate

# Two fingers on the drawing stage: start 2*d0 apart around (x, y), spread to 2*d1.
PINCH_JS = """([x, y, d0, d1]) => {
  const st = document.querySelector('.draw-stage');
  const ev = (type, id, px) => st.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 11, clientX: px, clientY: y, bubbles: true, cancelable: true }));
  ev('pointerdown', 11, x - d0); ev('pointerdown', 12, x + d0);
  for (let i = 1; i <= 8; i++) { const d = d0 + (d1 - d0) * i / 8; ev('pointermove', 11, x - d); ev('pointermove', 12, x + d); }
  ev('pointerup', 11, x - d1); ev('pointerup', 12, x + d1);
}"""

BASE = os.environ.get('BASE', 'http://localhost:8787')
APP = f'{BASE}/www/index.html'
HERE = os.path.dirname(os.path.abspath(__file__))
FX = os.path.join(HERE, 'fixtures')
OUT = os.path.join(HERE, 'out')
SHOTS = os.path.join(OUT, 'shots')
os.makedirs(SHOTS, exist_ok=True)
PIN = '482915'
errors = []

def shot(page, name, full=True):
    page.screenshot(path=os.path.join(SHOTS, f'{name}.png'), full_page=full)

def new_phone(browser):
    ctx = browser.new_context(viewport={'width': 400, 'height': 860}, device_scale_factor=2, is_mobile=True, has_touch=True, accept_downloads=True)
    use_test_key(ctx)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append('CSP: ' + m.text) if 'Content Security Policy' in m.text else None)
    page.on('console', lambda m: m.type == 'error' and 'mailto' not in m.text and errors.append(m.text))
    return ctx, page

def type_pin(page, pin):
    page.wait_for_selector('.pin-keys')
    for d in pin:
        page.click(f'.pin-keys [data-k="{d}"]')

def maybe_pin(page):
    try:
        page.wait_for_selector('.pin-keys', timeout=1500)
    except Exception:
        return
    for d in PIN:
        page.click(f'.pin-keys [data-k="{d}"]')

def sign(page):
    page.wait_for_selector('#pad')
    page.evaluate("document.querySelector('#pad').scrollIntoView({block:'center'})")
    box = page.locator('#pad').bounding_box()
    x, y, w, h = box['x'], box['y'], box['width'], box['height']
    page.mouse.move(x + 30, y + h * 0.7)
    page.mouse.down()
    for i in range(1, 30):
        page.mouse.move(x + 30 + i * (w - 60) / 30, y + h * (0.35 if i % 2 else 0.7), steps=3)
    page.mouse.up()

def choose_file(page, click_selector, path):
    with page.expect_file_chooser() as fc:
        page.click(click_selector)
    fc.value.set_files(path)

def pdf_text(path):
    return subprocess.run(['pdftotext', path, '-'], capture_output=True, text=True).stdout

def chip(page, scope, label):
    page.click(f'{scope} .chip:text-is("{label}")')

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx, page = new_phone(browser)

    # ---------- welcome + setup wizard (Sanidrain details are filled in)
    page.goto(APP)
    # ---------- the app is locked until this device is activated
    page.wait_for_selector('#installId')
    shot(page, '00-activate')
    page.fill('#code', 'SD1.not-a-real.code')
    page.click('#activate')
    expect(page.locator('#err')).to_be_visible()
    page.goto(APP + '#/settings')
    expect(page.locator('#installId')).to_be_visible()
    activate(page, 'Office phone', hq=True)  # one device does both engineer and HQ work here
    expect(page.locator('#start')).to_have_text('Set up Sanidrain on this device')
    shot(page, '01-welcome')
    page.click('#start')
    # company name, website and logo are locked to Sanidrain
    expect(page.locator('#logoBox img')).to_be_visible()
    expect(page.locator('#logoBtn')).to_have_count(0)
    assert page.input_value('[name=name]') == 'Sanidrain Environmental A to Z Ltd'
    assert page.get_attribute('[name=name]', 'readonly') is not None
    assert page.get_attribute('[name=website]', 'readonly') is not None
    assert 'Damastown' in page.input_value('[name=address]')
    assert page.input_value('[name=phone]') == '087 321 3668'
    expect(page.locator('.trade-lock')).to_contain_text('Drainage & Drain Cleaning')
    expect(page.locator('.trade-lock')).to_contain_text('Pest Control')
    assert page.locator('[name=trades]').count() == 0, 'trades cannot be changed'
    page.fill('[name=vatNumber]', 'IE1234567T')
    expect(page.locator('#logoBox img')).to_be_visible()
    shot(page, '02-setup-company')
    page.click('#next')
    # client companies: the three from the sample reports are already there, with logos
    expect(page.locator('text=Who does Sanidrain work for?')).to_be_visible()
    expect(page.locator('#list .eng-row')).to_have_count(3)
    for i, name in enumerate(['Owl Pest Control', 'Rentokil', 'Clear Pest Control']):
        assert page.input_value(f'[data-i="{i}"]') == name
    expect(page.locator('#list .client-logo img')).to_have_count(3)
    shot(page, '02b-setup-clients')
    page.click('#next')
    expect(page.locator('text=Who uses the app?')).to_be_visible()
    page.locator('[data-i="0"]').fill('Seán Murphy')
    page.click('#add')
    page.locator('[data-i="1"]').fill('Ciara Walsh')
    page.click('#next')
    page.click('#pin')
    type_pin(page, '111111')
    expect(page.locator('.pin-msg')).to_contain_text('Too easy')
    type_pin(page, PIN)
    page.wait_for_selector('text=Enter it again')
    type_pin(page, PIN)
    expect(page.locator('#terms')).to_be_visible()
    assert '6 months' in page.input_value('#terms'), 'terms template based on sanidrain.ie'
    page.click('#finish')
    expect(page.locator('#new')).to_have_text('Start a site survey')
    expect(page.locator('.bar .brand')).to_contain_text('Sanidrain')
    shot(page, '04-list-empty')

    # ---------- admin: client company layouts
    page.click('[aria-label=Settings]')
    page.click('text=Client companies')
    type_pin(page, '000000')
    expect(page.locator('.pin-msg')).to_contain_text('Wrong PIN. 4 tries left')
    type_pin(page, PIN)
    expect(page.locator('.row-title').first).to_have_text('Sanidrain (own customers)')
    expect(page.locator('.row .client-logo img')).to_have_count(4)  # Sanidrain's logo too
    page.click('.row:has-text("Rentokil")')
    expect(page.locator('[name=style][value=classic]')).to_be_checked()
    expect(page.locator('[name=ratTerm][value="Rat flap"]')).to_be_checked()
    assert page.input_value('[name=contactLabel]') == 'Rentokil Contact'
    page.check('#cf [name=refRequired]')
    page.fill('#cf [name=reportTo]', 'jobs@rentokil.example')
    shot(page, '05-client-layout')
    page.click('#save')
    expect(page.locator('.row', has_text='reports to jobs@rentokil.example')).to_be_visible()
    page.click('.row:has-text("Clear Pest Control")')
    expect(page.locator('[name=style][value=modern]')).to_be_checked()
    expect(page.locator('[name=estimate]')).to_be_checked()
    assert page.input_value('[name=paymentDetails]') == '', 'bank details are not built in'
    page.fill('[name=paymentDetails]', 'Clear Pest Control Online Banking\nIBAN IE00 TEST 0000 0000 0000 00')
    page.click('#save')
    # a new client from scratch, with its own required field
    page.click('#addClient')
    page.click('.client-pick [data-k=blank]')
    page.fill('#cf [name=name]', 'Test Facilities Ltd')
    page.click('[data-addextra=survey]')
    page.fill('#xf [name=label]', 'Store number')
    page.check('#xf [name=required]')
    page.click('#xf button.primary')
    expect(page.locator('[data-extra=survey]')).to_contain_text('Store number')
    page.click('#save')
    expect(page.locator('.row', has_text='Test Facilities Ltd')).to_be_visible()

    # ---------- admin: ready-made drainage and pest items
    page.goto(APP + '#/admin/materials')
    expect(page.locator('text=No materials yet')).to_be_visible()
    page.click('#bulk')
    assert page.locator('#bl label:has-text("Monobloc kitchen tap")').count() == 0, 'no plumbing items'
    page.fill('#bq', 'ratstop 150')
    page.check('#bl input')
    page.fill('#bq', 'tamper rat')
    page.check('#bl input')
    expect(page.locator('#badd')).to_have_text('Add 2 items')
    page.click('#badd')
    page.click('.line:has-text("RatStop non-return valve 150mm")')
    page.click('#adjust')
    page.fill('#af [name=qty]', '6')
    page.click('#af button.primary')
    expect(page.locator('.stock-now')).to_contain_text('6')
    page.fill('#f [name=price]', '270')
    page.click('#save')
    expect(page.locator('.line:has-text("RatStop non-return valve 150mm") .line-sub').first).to_contain_text('€270.00')

    # ---------- survey inspection report for Rentokil
    page.goto(APP + '#/')
    page.click('#new')
    expect(page.locator('.client-pick button')).to_have_count(5)
    page.click('.client-pick button:has-text("Rentokil")')
    expect(page.locator('.stage.survey')).to_have_text('Survey inspection report')
    expect(page.locator('#f')).to_contain_text('Rentokil Contact')
    page.fill('[name=customerName]', 'Test Community Centre')
    page.fill('[name=siteAddress]', '1 Example Road\nD08 X000\nDublin 8')
    page.fill('[name=customerPhone]', '01 000 0000')
    page.fill('[name=customerEmail]', 'centre@example.ie')
    page.click('#finish')
    expect(page.locator('#toast')).to_contain_text('Add the Job reference first')
    page.fill('[name=clientRef]', 'R26999')
    page.fill('[name=clientContact]', 'Jo Bloggs')
    # site drawing: screenshot → crop → lines → labels
    choose_file(page, '#addShot', os.path.join(FX, 'map-screenshot.jpg'))
    expect(page.locator('.draw')).to_be_visible()
    expect(page.locator('[data-tool=crop]')).to_have_attribute('aria-pressed', 'true')
    def drag(x1, y1, x2, y2):
        b = page.locator('.draw canvas').bounding_box()
        page.mouse.move(b['x'] + b['width'] * x1, b['y'] + b['height'] * y1)
        page.mouse.down()
        page.mouse.move(b['x'] + b['width'] * x2, b['y'] + b['height'] * y2, steps=8)
        page.mouse.up()
    def tap(x, y):
        b = page.locator('.draw canvas').bounding_box()
        page.mouse.click(b['x'] + b['width'] * x, b['y'] + b['height'] * y)
    drag(0.02, 0.13, 0.98, 0.9)
    page.click('.draw [data-a=apply]')
    expect(page.locator('[data-tool=foul]')).to_have_attribute('aria-pressed', 'true')
    drag(0.25, 0.3, 0.25, 0.75)
    drag(0.25, 0.75, 0.8, 0.75)
    page.click('[data-tool=storm]')
    drag(0.7, 0.3, 0.7, 0.7)
    page.click('[data-tool=unknown]')
    drag(0.1, 0.9, 0.5, 0.9)
    page.click('[data-tool=label]')
    tap(0.25, 0.75)
    page.click('.draw-ask .chip:has-text("FMH1")')
    tap(0.7, 0.3)
    page.click('.draw-ask .chip:has-text("SMH1")')
    tap(0.5, 0.5)
    page.fill('.draw-ask input', 'F11')
    page.click('.draw-ask button.primary')
    shot(page, '06a-drawing', full=False)
    page.click('.draw [data-a=done]')
    expect(page.locator('.draw')).to_have_count(0)
    expect(page.locator('#sv-drawing .photo img')).to_be_visible()
    # editing keeps the lines and labels
    page.click('[data-editd]')
    expect(page.locator('.draw')).to_be_visible()
    expect(page.locator('[data-tool=foul]')).to_have_attribute('aria-pressed', 'true')
    drag(0.8, 0.75, 0.9, 0.5)
    page.click('.draw [data-a=undo]')
    # pinch to zoom on FMH1: the label stays under the fingers and can still be tapped
    b = page.locator('.draw canvas').bounding_box()
    cx, cy = b['x'] + b['width'] * 0.25, b['y'] + b['height'] * 0.75
    page.evaluate(PINCH_JS, [cx, cy, 30, 120])
    zoom = page.inner_text('.draw .zfit')
    assert zoom.endswith('%') and int(zoom[:-1]) >= 300, zoom
    nb = page.locator('.draw canvas').bounding_box()
    assert abs(nb['x'] + nb['width'] * 0.25 - cx) < 3 and abs(nb['y'] + nb['height'] * 0.75 - cy) < 3, (nb, cx, cy)
    page.click('[data-tool=label]')
    tap(0.25, 0.75)
    expect(page.locator('.draw-ask input')).to_have_value('FMH1')
    page.click('.draw-ask [data-x="0"]')
    shot(page, '06b-drawing-zoomed', full=False)
    # Move tool pans, Fit goes back
    page.click('[data-tool=move]')
    page.mouse.move(cx, cy); page.mouse.down(); page.mouse.move(cx + 60, cy - 40, steps=5); page.mouse.up()
    mb = page.locator('.draw canvas').bounding_box()
    assert abs(mb['x'] - nb['x'] - 60) < 3, (mb, nb)
    page.click('.draw [data-a=zfit]')
    expect(page.locator('.draw .zfit')).to_have_text('Fit')
    page.click('.draw [data-a=zin]')
    expect(page.locator('.draw .zfit')).to_have_text('160%')
    page.click('.draw [data-a=zfit]')
    page.click('.draw [data-a=done]')
    expect(page.locator('.draw')).to_have_count(0)
    # defect summary from the drawing's labels
    page.click('[data-addloc="FMH1"]')
    page.click('[data-addloc="F11"]')
    expect(page.locator('#sv-defects .frow')).to_have_count(2)
    page.fill('[data-dn="0"][data-c=ratstop150]', '1')
    page.fill('[data-dn="1"][data-c=rubber]', '1')
    # defect photos, one drawn on
    choose_file(page, '[data-gal=survey]', [os.path.join(FX, 'before1.jpg'), os.path.join(FX, 'before2.jpg'), os.path.join(FX, 'after1.jpg')])
    expect(page.locator('#photos-survey .photo')).to_have_count(3)
    page.locator('#photos-survey [data-draw]').first.click()
    expect(page.locator('[data-tool=arrow]')).to_have_attribute('aria-pressed', 'true')
    drag(0.2, 0.2, 0.6, 0.6)
    page.click('[data-tool=circle]')
    drag(0.55, 0.55, 0.8, 0.8)
    page.click('.draw [data-a=done]')
    expect(page.locator('#photos-survey [data-draw]').first).to_have_text('Edit drawing')
    # key findings and recommendations, with picture numbers
    expect(page.locator('#methods .chip[aria-pressed=true]')).to_have_count(2)
    expect(page.locator('#methodsLine')).to_contain_text('CCTV drain survey and smoke test were carried out')
    page.click('#sv-findings [data-additem]')
    page.fill('#sv-findings [data-loc="0"]', 'F11')
    page.click('#sv-findings [data-phrase="0"]:has-text("Rubber adaptor missing")')
    page.locator('#sv-findings [data-pic="0"]').nth(1).click()
    page.locator('#sv-findings [data-pic="0"]').nth(2).click()
    page.click('#sv-findings [data-additem]')
    page.fill('#sv-findings [data-loc="1"]', 'FMH1')
    page.fill('#sv-findings [data-text="1"]', 'Holes and gaps in the frame.')
    page.locator('#sv-findings [data-pic="1"]').nth(0).click()
    expect(page.locator('#photos-survey .photo-no').nth(1)).to_have_text('Picture 1')
    expect(page.locator('#photos-survey .photo-no').nth(0)).to_have_text('Picture 3')
    page.click('#sv-recs [data-additem]')
    page.fill('#sv-recs [data-loc="0"]', 'FMH1')
    page.click('#sv-recs [data-phrase="0"]:has-text("Ratstop")')
    assert 'Install 4” Ratstop in FMH1' in page.input_value('#sv-recs [data-text="0"]')
    shot(page, '06-survey')
    # it all comes back after leaving
    page.goto(APP + '#/')
    expect(page.locator('.docket .client')).to_have_text('Rentokil')
    expect(page.locator('.docket .meta')).to_contain_text('R26999')
    page.click('.docket')
    expect(page.locator('#sv-findings .frow')).to_have_count(2)
    page.click('#finish')
    expect(page.locator('text=Operator sign-off')).to_be_visible()
    sign(page)
    page.click('#finish')
    expect(page.locator('text=Survey done.')).to_be_visible()
    shot(page, '08-survey-done')
    with page.expect_download() as dl:
        page.click('#share')
    survey_pdf = os.path.join(OUT, 'e2e-survey.pdf')
    dl.value.save_as(survey_pdf)
    assert dl.value.suggested_filename.startswith('SurveyInspection-R26999-'), dl.value.suggested_filename
    txt = pdf_text(survey_pdf)
    for s_ in ['Survey inspection report', 'Customer name', 'Test Community Centre', 'Customer number', 'Rentokil Contact', 'Jo Bloggs', 'R26999', 'Table of contents',
               'Rat flap', 'Site drawing', 'Codes description', 'Defect summary', 'Works carried out on day of survey', 'N/a', 'Key findings',
               'CCTV drain survey and smoke test were carried out', 'F11 – The rubber adaptor is missing. (Pictures 1, 2)', 'FMH1 – Holes and gaps in the frame. (Picture 3)',
               'Key recommendations', 'Install 4” Ratstop in FMH1', 'Defect photos', 'Picture 3', 'Operator signature: Seán Murphy']:
        assert s_ in txt, f'survey PDF missing {s_}'
    assert 'Sanidrain' not in txt, 'Rentokil reports are white-label'
    subprocess.run(['pdftoppm', '-r', '50', '-png', survey_pdf, os.path.join(SHOTS, '09-survey-pdf')])
    print('survey inspection report OK')
    page.click('#email')
    expect(page.locator('#ef [name=to]')).to_have_value('jobs@rentokil.example')
    with page.expect_download():
        page.click('#sendBtn')
    page.wait_for_timeout(400)

    # ---------- start the job from the survey
    page.goto(APP + '#/')
    expect(page.locator('.docket .state')).to_contain_text('Survey emailed')
    page.click('.docket')
    expect(page.locator('.summary')).to_contain_text('F11 – The rubber adaptor is missing.')
    page.click('#start')
    expect(page.locator('.client-line')).to_contain_text('Rentokil')
    expect(page.locator('.hint.recs')).to_contain_text('FMH1 – Install 4” Ratstop in FMH1')
    assert page.input_value('[name=clientRef]') == 'R26999'
    page.fill('[name=workDone]', 'Fitted a Ratstop in FMH1 and a new rubber adaptor in F11.')
    chip(page, '[data-chips=treatment]', 'RatStop / rat flap fitted')
    page.click('[data-addrow=ratstops]')
    page.fill('[data-t=ratstops][data-r="0"][data-c=location]', 'FMH1')
    page.fill('[data-t=ratstops][data-r="0"][data-c=serial]', 'B2026-114')
    page.click('#addCat')
    page.click('#ml [data-m]:has-text("RatStop non-return valve 150mm")')
    page.click('#lf button.primary')
    choose_file(page, '[data-gal=after]', os.path.join(FX, 'after2.jpg'))
    expect(page.locator('#photos-after .photo')).to_have_count(1)
    page.click('#sign')
    page.check('#ok')
    page.check('#terms')
    sign(page)
    page.click('#finish')
    expect(page.locator('text=Engineer sign-off').first).to_be_visible()
    sign(page)
    page.click('#finish')
    expect(page.locator('text=Job done.')).to_be_visible()
    with page.expect_download() as dl:
        page.click('#share')
    pdf_path = os.path.join(OUT, 'e2e-report.pdf')
    dl.value.save_as(pdf_path)
    txt = pdf_text(pdf_path)
    for s_ in ['JOB REPORT', 'Rentokil', 'Job reference: R26999', 'Site survey SS-', 'Key recommendations', 'FMH1 – Install 4” Ratstop in FMH1', 'B2026-114', 'Materials used', 'After photos (1)']:
        assert s_ in txt, f'job PDF missing {s_}'
    assert 'Sanidrain' not in txt and '€270.00' not in txt
    print('job report OK')
    page.goto(APP + '#/admin/materials')
    expect(page.locator('.line:has-text("RatStop non-return valve 150mm") .line-right')).to_contain_text('5 each')

    # ---------- Clear: modern layout with an estimate
    page.goto(APP + '#/')
    page.click('[data-tab=surveys]')
    page.click('#new')
    page.click('.client-pick button:has-text("Clear Pest Control")')
    page.fill('[name=customerName]', 'Test House')
    page.fill('[name=siteAddress]', '10 Example Avenue\nA96 X000\nCo. Dublin')
    page.fill('[name=clientRef]', 'CP26999')
    page.click('#sv-recs [data-additem]')
    page.fill('#sv-recs [data-loc="0"]', 'FMH')
    page.click('#sv-recs [data-phrase="0"]:has-text("Bung")')
    page.click('#addLine')
    page.fill('[data-e="0"][data-k=product]', 'ratstop 150')
    page.click('.combo-opt:has-text("RatStop non-return valve 150mm")')
    assert page.input_value('[data-e="0"][data-k=rate]') == '270'
    page.fill('[data-e="0"][data-k=qty]', '2')
    page.locator('[data-e="0"][data-k=qty]').blur()
    expect(page.locator('#estTotal')).to_contain_text('€612.90')
    page.click('#finish')
    page.click('text=Continue anyway')
    sign(page)
    page.click('#finish')
    with page.expect_download() as dl:
        page.click('#share')
    clear_pdf = os.path.join(OUT, 'e2e-clear.pdf')
    dl.value.save_as(clear_pdf)
    txt = pdf_text(clear_pdf)
    for s_ in ['10 EXAMPLE AVENUE', 'Clear Pest Control | 13 Adelaide Road', 'Lead Drain Tech', 'Estimate', 'EXPIRATION DATE', '540.00', '€612.90', 'VAT @ 13.5%', 'IBAN IE00 TEST', 'Technician sign-off']:
        assert s_ in txt, f'Clear PDF missing {s_}'
    subprocess.run(['pdftoppm', '-r', '50', '-png', clear_pdf, os.path.join(SHOTS, '10-clear-pdf')])
    print('Clear report OK')

    # ---------- a client with a required extra field
    page.goto(APP + '#/')
    page.click('#new')
    page.click('.client-pick button:has-text("Test Facilities Ltd")')
    page.fill('[name=siteAddress]', '2 Example Park, Dublin 15')
    page.click('#finish')
    expect(page.locator('#toast')).to_contain_text('Store number')
    page.fill('[data-f^=x_store]', '4471')
    page.click('#finish')
    page.click('text=Continue anyway')
    page.click('text=Continue anyway')
    sign(page)
    page.click('#finish')
    expect(page.locator('text=Survey done.')).to_be_visible()

    # ---------- Sanidrain's own customer: Sanidrain's logo, prices on the job report
    page.goto(APP + '#/')
    page.click('[data-tab=surveys]')
    page.click('#new')
    page.click('.client-pick button:has-text("Sanidrain (own customers)")')
    page.fill('[name=customerName]', 'Siobhán Ó Briain')
    page.fill('[name=siteAddress]', '12 Main Street, Ballincollig, Co. Cork')
    page.fill('[name=customerEmail]', 'siobhan@example.ie')
    page.click('#sv-findings [data-additem]')
    page.fill('#sv-findings [data-loc="0"]', 'FG1')
    page.click('#sv-findings [data-phrase="0"]:has-text("Gully grid missing")')
    page.click('#finish')
    page.click('text=Continue anyway')
    sign(page)
    page.click('#finish')
    with page.expect_download() as dl:
        page.click('#share')
    own_survey = os.path.join(OUT, 'e2e-own-survey.pdf')
    dl.value.save_as(own_survey)
    txt = pdf_text(own_survey)
    for s_ in ['Sanidrain Environmental A to Z Ltd | Damastown Industrial Estate', 'Lead drain technician', 'FG1 – Gully grid missing.']:
        assert s_ in txt, f'own survey missing {s_}'
    page.click('#start')
    page.fill('[name=workDone]', 'Fitted a new gully grid.')
    page.click('#addCat')
    page.click('#ml [data-m]:has-text("RatStop non-return valve 150mm")')
    page.click('#lf button.primary')
    page.click('#sign')
    page.click('text=Continue anyway')
    page.check('#ok')
    page.check('#terms')
    sign(page)
    page.click('#finish')
    expect(page.locator('text=Engineer sign-off').first).to_be_visible()
    sign(page)
    page.click('#finish')
    with page.expect_download() as dl:
        page.click('#share')
    own_pdf = os.path.join(OUT, 'e2e-own-report.pdf')
    dl.value.save_as(own_pdf)
    txt = pdf_text(own_pdf)
    for s_ in ['Sanidrain Environmental A to Z Ltd', 'Damastown Industrial Estate', 'VAT IE1234567T', 'Chargeable materials', '€270.00', 'Siobhán Ó Briain']:
        assert s_ in txt, f'own report missing {s_}'
    page.click('#email')
    expect(page.locator('#ef [name=to]')).to_have_value('siobhan@example.ie')
    page.click('#ef [data-a="0"]')
    print('own customer OK')

    # ---------- customers: saved automatically from the signed survey and job
    page.goto(APP + '#/customers')
    expect(page.locator('#list')).to_contain_text('Siobhán Ó Briain')
    page.locator('#list .line', has_text='Siobhán').click()
    expect(page.locator('#sites textarea').first).to_have_value('12 Main Street, Ballincollig, Co. Cork')
    shot(page, '16-customer')
    page.goto(APP + '#/')
    page.click('[data-tab=surveys]')
    page.click('#new')
    page.click('.client-pick button:has-text("Sanidrain (own customers)")')
    page.click('#pickCust')
    page.fill('#cq', 'ballincollig')
    page.click('#cl [data-c]')
    expect(page.locator('[name=customerEmail]')).to_have_value('siobhan@example.ie')
    expect(page.locator('[name=siteAddress]')).to_have_value('12 Main Street, Ballincollig, Co. Cork')
    print('customers OK')

    # ---------- repeat visits: due today, banner on home, start a visit
    import datetime
    today = datetime.date.today().isoformat()
    page.goto(APP + '#/visits')
    page.click('#save')
    page.select_option('#f [name=customerId]', label='Siobhán Ó Briain')
    page.fill('#f [name=name]', 'Bait station check')
    page.fill('#f [name=nextDue]', today)
    page.click('#save')
    expect(page.locator('main')).to_contain_text('Due today')
    shot(page, '17-visits')
    page.goto(APP + '#/')
    expect(page.locator('#visitsDue')).to_contain_text('1 repeat visit is due this week')
    page.goto(APP + '#/visits')
    page.click('[data-start]')
    expect(page.locator('[name=jobTitle]')).to_have_value('Bait station check')
    expect(page.locator('[name=customerName]')).to_have_value('Siobhán Ó Briain')
    visit_url = page.url
    print('repeat visits OK')

    # ---------- tools: HQ books a jetter out, the engineer checks it, ticks it on a job
    page.goto(APP + '#/tools')
    expect(page.locator('main h2')).to_contain_text('’s tools')
    eng_name = page.inner_text('main h2').split('’s tools')[0]
    page.goto(APP + '#/admin/tools')
    maybe_pin(page)
    page.click('#save')
    page.fill('#f [name=name]', 'Ridgid jetter 3000 psi')
    page.fill('#f [name=serial]', 'RJ-4471')
    page.select_option('#f [name=holder]', label=eng_name)
    page.click('#save')
    expect(page.locator('#groups')).to_contain_text('Ridgid jetter 3000 psi')
    page.goto(APP + '#/tools')
    expect(page.locator('main')).to_contain_text('RJ-4471')
    page.click('#check')
    page.click('#modal [data-a="1"]')
    expect(page.locator('#toast')).to_contain_text('All tools checked')
    page.goto(visit_url)
    page.locator('#toolsUsed label.chip').first.click()
    expect(page.locator('#toolsUsed')).to_contain_text('(1)')
    print('tools OK')

    # ---------- invoice from the signed own-customer job
    page.goto(APP + '#/')
    page.click('[data-tab=signed]')
    page.locator('.docket:has-text("Siobhán")').click()
    page.click('[data-make=invoice]')
    maybe_pin(page)
    expect(page.locator('.bar h1')).to_contain_text('Invoice SD-INV-')
    expect(page.locator('#f [name="b.name"]')).to_have_value('Siobhán Ó Briain')
    expect(page.locator('#lines .inv-line')).to_have_count(1)
    shot(page, '18-invoice')
    with page.expect_download() as dl:
        page.click('#share')
    inv_pdf = os.path.join(OUT, 'e2e-invoice.pdf')
    dl.value.save_as(inv_pdf)
    txt = pdf_text(inv_pdf)
    for s_ in ['INVOICE', 'SD-INV-', 'Siobhán Ó Briain', 'RatStop non-return valve 150mm', 'Total due']:
        assert s_ in txt, f'invoice missing {s_}'
    page.goto(APP + '#/admin/invoices')
    expect(page.locator('main')).to_contain_text('Siobhán Ó Briain')
    print('invoice OK')

    # ---------- archiving: nothing old enough yet
    page.goto(APP + '#/admin/backup')
    maybe_pin(page)
    expect(page.locator('#storageInfo')).to_contain_text('Photos:')
    page.click('#archive')
    expect(page.locator('#modal')).to_contain_text('Nothing to archive')
    page.click('#modal [data-a="0"]')
    print('archive OK')

    # ---------- expenses: receipts with reference numbers, report to management
    page.goto(APP + '#/')
    page.click('[aria-label=Expenses]')
    page.click('#mgmt')
    page.fill('#mf [name=to]', 'office@sanidrain.ie')
    page.click('#mf button.primary')
    page.click('text=Add receipt')
    choose_file(page, '#gp', os.path.join(FX, 'before2.jpg'))
    page.fill('#f [name=total]', '72.40')
    page.fill('#f [name=vat]', '13.54')
    page.fill('#f [name=supplier]', 'Circle K Blanchardstown')
    page.select_option('#f [name=category]', 'Fuel')
    page.click('#save')
    expect(page.locator('#toast')).to_contain_text('Saved as EXP-SM-26-0001')
    page.click('#send')
    with page.expect_download() as dl:
        page.click('#sendBtn')
    exp_pdf = os.path.join(OUT, 'e2e-expenses.pdf')
    dl.value.save_as(exp_pdf)
    txt = pdf_text(exp_pdf)
    for s_ in ['EXPENSE REPORT', 'EXR-SM-26-001', 'EXP-SM-26-0001', 'Circle K Blanchardstown', '€72.40']:
        assert s_ in txt, f'expense PDF missing {s_}'
    page.wait_for_timeout(400)
    print('expenses OK')

    # ---------- backup
    page.goto(APP + '#/admin/backup')
    page.fill('#f [name=password]', 'van-backup-2026')
    page.click('#saveSettings')
    with page.expect_download() as dl:
        page.click('#now')
    backup_path = os.path.join(OUT, 'e2e.gjbackup')
    dl.value.save_as(backup_path)
    assert open(backup_path, 'rb').read(4) == b'GJBK'
    print('backup OK', os.path.getsize(backup_path), 'bytes')

    # ---------- company setup only on a second engineer's phone: clients come across
    ctx2, p2 = new_phone(browser)
    p2.goto(APP)
    activate(p2, 'Second phone')
    choose_file(p2, '#restore', backup_path)
    p2.fill('#modal input[type=password]', 'wrong-password')
    p2.click('#modal button.primary')
    expect(p2.locator('#toast')).to_contain_text('Wrong backup password')
    p2.fill('#modal input[type=password]', 'van-backup-2026')
    p2.click('#modal button.primary')
    expect(p2.locator('text=Restore this backup?')).to_be_visible()
    p2.check('input[name=mode][value=setup]')
    p2.click('#modal [data-a="1"]')
    expect(p2.locator('#new')).to_be_visible(timeout=10000)
    expect(p2.locator('.docket')).to_have_count(0)
    p2.click('#new')
    expect(p2.locator('.client-pick button')).to_have_count(5)
    expect(p2.locator('.client-pick button:has-text("Rentokil") img')).to_be_visible()
    p2.click('#modal [data-a="0"]')
    p2.goto(APP + '#/admin/clients')
    type_pin(p2, PIN)
    p2.click('.row:has-text("Test Facilities Ltd")')
    expect(p2.locator('[data-extra=survey]')).to_contain_text('Store number')
    p2.goto(APP + '#/admin/clients')
    p2.click('.row:has-text("Clear Pest Control")')
    assert 'IBAN IE00 TEST' in p2.input_value('[name=paymentDetails]')
    print('setup-only restore OK')

    # ---------- restore everything on a replacement phone
    ctx3, p3 = new_phone(browser)
    p3.goto(APP)
    activate(p3, 'Replacement phone')
    choose_file(p3, '#restore', backup_path)
    p3.fill('#modal input[type=password]', 'van-backup-2026')
    p3.click('#modal button.primary')
    p3.click('#modal [data-a="1"]')
    expect(p3.locator('#new')).to_be_visible(timeout=10000)
    p3.click('[data-tab=signed]')
    expect(p3.locator('.docket')).to_have_count(2)
    p3.locator('.docket:has-text("Test Community Centre")').click()
    expect(p3.locator('.summary img.sig').first).to_be_visible()
    for _ in range(100):  # no wait_for_function: it needs eval, which the app's CSP blocks
        if p3.evaluate("[...document.querySelectorAll('.summary img')].every(i => i.complete && i.naturalWidth > 0)"):
            break
        p3.wait_for_timeout(100)
    shot(p3, '14-restored-job')
    print('full restore OK')

    # ---------- settings screen
    page.goto(APP + '#/settings')
    expect(page.locator('.about')).to_contain_text('GrandJob Sanidrain')
    expect(page.locator('.about')).to_contain_text('Made by Andrei B. A. for Sanidrain Environmental ATOZ LTD')
    expect(page.locator('#licenceInfo')).to_contain_text('Activated for Office phone')
    page.click('.credits summary')
    expect(page.locator('.credits')).to_contain_text('Map imagery © Google')
    expect(page.locator('.rows', has_text='Client companies')).to_contain_text('4 clients: Clear Pest Control, Owl Pest Control, Rentokil, Test Facilities Ltd')
    shot(page, '15-settings')
    browser.close()

if errors:
    print('PAGE ERRORS:', errors)
    sys.exit(1)
print('ALL E2E CHECKS PASSED')
