// Adjusts the generated Android project (run after `npx cap add android`).
// Every change is checked: a silent miss would ship a weaker app.
import { readFileSync, writeFileSync } from 'node:fs';

function edit(file, changes) {
  let s = readFileSync(file, 'utf8');
  for (const [what, from, to] of changes) {
    if (!from.test(s)) throw new Error(`${file}: can't set ${what}`);
    s = s.replace(from, to);
    console.log('set', what);
  }
  writeFileSync(file, s);
}

edit('android/app/build.gradle', [
  ['version code', /versionCode \d+/, `versionCode ${Number(process.env.VERSION_CODE || 1)}`],
  ['version name', /versionName "[^"]*"/, `versionName "${process.env.VERSION_NAME || '1.0'}"`],
  // The private release key when CI provides one, otherwise that run's throwaway key.
  ['signing key', /android\s*\{/, `android {
    signingConfigs {
        release {
            storeFile file(System.getenv('GJ_KEYSTORE') ?: (System.getProperty('user.home') + '/.android/debug.keystore'))
            storePassword System.getenv('GJ_KEYSTORE_PASSWORD') ?: 'android'
            keyAlias System.getenv('GJ_KEY_ALIAS') ?: 'androiddebugkey'
            keyPassword System.getenv('GJ_KEY_PASSWORD') ?: 'android'
        }
    }`],
  ['release signing', /buildTypes\s*\{\s*release\s*\{/, `buildTypes {
        release {
            signingConfig signingConfigs.release`],
]);

// Same reasons as GrandJob: Android 10+, no task hijacking, no copy of the
// (encrypted) key in Google's automatic backup.
edit('android/variables.gradle', [['Android 10 or newer', /minSdkVersion\s*=\s*\d+/, 'minSdkVersion = 29']]);
edit('android/app/src/main/AndroidManifest.xml', [
  ['task protection', /<activity(\s)/, '<activity android:taskAffinity=""$1'],
  ['no auto-backup', /android:allowBackup="true"/, 'android:allowBackup="false"'],
  ['launch mode (singleTask)', /android:launchMode="[^"]*"/, 'android:launchMode="singleTask"'],
]);
