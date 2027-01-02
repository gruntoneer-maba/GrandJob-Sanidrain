"""Stock sync set-up on Android, from a company backup made on a Windows PC.
Android is faked: a Capacitor bridge with the folder calls of GrandJobNativePlugin.
Run e2e_app.py first (writes the backup)."""
import base64, json, os, re
from playwright.sync_api import sync_playwright, expect
from licence_helper import use_test_key, activate

APP = 'http://localhost:8787/www/'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
SHOTS = os.path.join(OUT, 'shots')
PIN = '482915'
FOLDER, TMP, errors = {}, {}, []
clock = [0]
READS, STALE = [], [False]


def native(op, a):
    if op == 'writeFile': TMP[a['path']] = base64.b64decode(a['data'])
    elif op == 'appendFile': TMP[a['path']] += base64.b64decode(a['data'])
    elif op == 'deleteFile': TMP.pop(a['path'], None)
    elif op == 'getUri': return {'uri': 'file:///' + a['path']}
    elif op == 'listFolder': return {'files': [{'id': 'doc/' + n, 'name': n, 'size': '1', 'modified': f['modified']} for n, f in FOLDER.items()]}
    elif op == 'readFolderFile':
        assert a['id'] == 'doc/' + a['name'] and a['size'], a
        READS.append(a['name'])
        return {'text': FOLDER[a['name']]['text'], 'stale': STALE[0]}
    elif op == 'writeToFolder':
        assert a['exactName'] and a['mimeType'] == 'application/json', a
        clock[0] += 1
        FOLDER[a['fileName']] = {'text': TMP[a['path'].replace('file:///', '')].decode(), 'modified': f'{clock[0]}:1'}
        return {'name': a['fileName']}
    return {}


BRIDGE = """
(() => {
  const call = (op) => (a) => window.pyNative(op, a || {});
  window.pick = 'cancel';
  window.Capacitor = { isNativePlatform: () => true, isPluginAvailable: () => false, Plugins: {
    Filesystem: { writeFile: call('writeFile'), appendFile: call('appendFile'), deleteFile: call('deleteFile'), getUri: call('getUri'), readdir: async () => ({ files: [] }) },
    GrandJobNative: {
      pickFolder: async () => {
        if (window.pick === 'cancel') throw Object.assign(new Error('No location chosen.'), { code: 'CANCELLED' });
        return { uri: window.pick, name: 'GrandJob Stock', persisted: true, provider: new URL(window.pick).host };
      },
      listFolder: async (a) => { if (window.lost) throw Object.assign(new Error('x'), { code: 'NO_ACCESS' }); return call('listFolder')(a); },
      readFolderFile: call('readFolderFile'), writeToFolder: call('writeToFolder'), canWrite: async () => ({ canWrite: true }),
    },
  } };
})();
"""

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 400, 'height': 860}, device_scale_factor=2)
    use_test_key(ctx)
    ctx.expose_function('pyNative', native)
    ctx.add_init_script(BRIDGE)
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(APP)
    activate(pg, 'Engineer phone')
    with pg.expect_file_chooser() as fc:
        pg.click('#restore')
    fc.value.set_files(os.path.join(OUT, 'e2e.gjbackup'))
    pg.fill('#modal input[type=password]', 'van-backup-2026')
    pg.click('#modal button.primary')
    pg.check('input[name=mode][value=setup]')
    pg.click('#modal [data-a="1"]')
    expect(pg.locator('#new')).to_be_visible(timeout=10000)
    # What a company backup from an HQ PC leaves on the phone: the PC's folder option.
    pg.evaluate("""async () => { const { saveSyncSettings } = await import('./js/stock-service.js');
      await saveSyncSettings({ provider: 'folder', enabled: true, localFolder: 'C:\\\\\\\\Dropbox\\\\\\\\GrandJob Stock' }); }""")
    pg.goto(APP + '#/admin/sync')
    pg.wait_for_selector('.pin-keys')
    for d in PIN:
        pg.click(f'.pin-keys [data-k="{d}"]')

    prov = lambda v: pg.locator(f'input[name=provider][value="{v}"]')
    expect(prov('folder')).to_be_checked()
    expect(pg.locator('#conn')).to_contain_text('No folder chosen')  # not the PC's path
    expect(pg.locator('#conn')).not_to_contain_text('on this PC')

    # Google and back again, and no sharing at all
    prov('google').check()
    expect(pg.locator('#signin')).to_be_visible()
    prov('').check()
    expect(pg.locator('#conn')).to_have_count(0)
    prov('google').check()
    expect(pg.locator('#signin')).to_be_visible()
    prov('folder').check()
    expect(pg.locator('#pickFolder')).to_be_visible()
    pg.screenshot(path=os.path.join(SHOTS, '70-android-sync.png'), full_page=True)

    # Backing out of the picker changes nothing; choosing a folder connects
    pg.click('#pickFolder')
    expect(pg.locator('#pickFolder')).to_have_text('Choose folder')
    pg.evaluate("window.pick = 'content://com.dropbox.android.documents/tree/1'")
    pg.click('#pickFolder')
    expect(pg.locator('#toast')).to_contain_text('1 device in the folder', timeout=10000)
    expect(pg.locator('#conn')).to_contain_text('GrandJob Stock')
    assert [n for n in FOLDER if n.endswith('.gjsync.json')], FOLDER.keys()
    assert not [t for t in TMP if 'stock-' in t], TMP.keys()
    pg.click('#syncNow2')
    expect(pg.locator('#toast')).to_have_text(re.compile('up to date|Synced'), timeout=10000)

    # A file another device adds is read; one that may be an older copy is read again next time
    FOLDER['hqpc.gjsync.json'] = {'modified': '5:5', 'text': json.dumps({'format': 1, 'app': 'grandjob-sanidrain', 'deviceId': 'hqpc', 'deviceName': 'HQ PC', 'events': []})}
    for stale, reads in ((True, 1), (False, 2), (False, 2)):
        STALE[0] = stale
        pg.evaluate("document.getElementById('toast').textContent = ''")
        pg.click('#syncNow2')
        expect(pg.locator('#toast')).to_have_text(re.compile('up to date|Synced'), timeout=10000)
        assert READS.count('hqpc.gjsync.json') == reads, READS
    expect(pg.locator('body')).to_contain_text('2 devices in the folder')

    # A folder only on the phone: connects, with a warning
    pg.evaluate("window.pick = 'content://com.android.externalstorage.documents/tree/primary%3AStock'")
    pg.click('#pickFolder')
    expect(pg.locator('#toast')).to_contain_text('only on this device', timeout=10000)

    # Access lost: says so plainly
    pg.evaluate('window.lost = true')
    pg.click('#syncNow2')
    expect(pg.locator('#toast')).to_contain_text('Choose it again', timeout=10000)

    # Changing a working connection asks first
    prov('google').check()
    pg.locator('#modal button', has_text=re.compile('Cancel')).click()
    expect(prov('folder')).to_be_checked()
    prov('google').check()
    pg.locator('#modal button', has_text='Change').click()
    expect(pg.locator('#signin')).to_be_visible()
    b.close()
assert not errors, errors
print('ANDROID SYNC OK')
