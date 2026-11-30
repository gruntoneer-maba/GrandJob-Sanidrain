"""Repack the Angus Mail jar for sending only, exactly as the Android build does
(plugins/grandjob-native/android/build.gradle), so the CI email test runs the
same code the app ships. Usage: python tests/mail_send_only.py IN.jar OUT.jar"""
import os, re, sys, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
EXTRA = os.path.join(HERE, '..', 'plugins', 'grandjob-native', 'android', 'mail-send-only')
patterns = [l.strip() for l in open(os.path.join(EXTRA, 'excludes.txt')) if l.strip() and not l.startswith('#')]


def ant(p):
    """Ant/Gradle pattern to a regex: ** crosses folders, * doesn't."""
    out = ''
    i = 0
    while i < len(p):
        if p.startswith('**', i):
            out += '.*'
            i += 2
        elif p[i] == '*':
            out += '[^/]*'
            i += 1
        else:
            out += re.escape(p[i])
            i += 1
    return re.compile(out + '$')


rules = [ant(p) for p in patterns]


def excluded(name):
    return any(r.match(name) for r in rules)


src, dst = sys.argv[1], sys.argv[2]
dropped = 0
with zipfile.ZipFile(src) as zin, zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        if excluded(item.filename):
            dropped += 1
            continue
        zout.writestr(item, zin.read(item.filename))
    for root, _, files in os.walk(EXTRA):
        for f in files:
            if f == 'excludes.txt':
                continue
            full = os.path.join(root, f)
            zout.write(full, os.path.relpath(full, EXTRA).replace(os.sep, '/'))
print(f'send-only jar: left out {dropped} files')
