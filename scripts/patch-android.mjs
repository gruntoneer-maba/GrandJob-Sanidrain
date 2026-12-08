// Adjusts the generated Android project (run after `npx cap add android`):
//  - version code/name from the build number
//  - drop duplicate licence files from the email library (they clash when packaging)
//  - release build signed with the CI key, Android auto-backup off
import { readFileSync, writeFileSync } from 'node:fs';

const file = 'android/app/build.gradle';
let g = readFileSync(file, 'utf8');
const code = process.env.VERSION_CODE || '1';
const name = process.env.VERSION_NAME || '1.0';

g = g.replace(/versionCode \d+/, `versionCode ${code}`)
  .replace(/versionName "[^"]*"/, `versionName "${name}"`);

if (!g.includes('META-INF/NOTICE.md')) {
  g = g.replace(/android\s*\{/, `android {
    packagingOptions {
        resources {
            excludes += ['META-INF/NOTICE.md', 'META-INF/LICENSE.md', 'META-INF/NOTICE', 'META-INF/LICENSE', 'META-INF/DEPENDENCIES']
        }
    }`);
}
// Release build (not debug): no debugger, no run-as access to the app's data.
// Signed with the same CI key as before so new versions install over old ones.
if (!g.includes('signingConfigs')) {
  g = g.replace(/android\s*\{/, `android {
    signingConfigs {
        release {
            // The private release key when CI provides one, otherwise the shared CI key.
            storeFile file(System.getenv('GJ_KEYSTORE') ?: (System.getProperty('user.home') + '/.android/debug.keystore'))
            storePassword System.getenv('GJ_KEYSTORE_PASSWORD') ?: 'android'
            keyAlias System.getenv('GJ_KEY_ALIAS') ?: 'androiddebugkey'
            keyPassword System.getenv('GJ_KEY_PASSWORD') ?: 'android'
        }
    }`);
  g = g.replace(/buildTypes\s*\{\s*release\s*\{/, (m) => `${m}\n            signingConfig signingConfigs.release`);
}
writeFileSync(file, g);

// Let sign-in pages (Microsoft, Dropbox) hand back to the app: com.cybercorvus.grandjob.sanidrain://oauth
const manifestFile = 'android/app/src/main/AndroidManifest.xml';
let mf = readFileSync(manifestFile, 'utf8');
if (!mf.includes('android:host="oauth"')) {
  mf = mf.replace('</activity>', `    <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="com.cybercorvus.grandjob.sanidrain" android:host="oauth" />
            </intent-filter>
        </activity>`);
  writeFileSync(manifestFile, mf);
}
// Other apps can't slip into GrandJob's task (StrandHogg / task hijacking).
if (!mf.includes('android:taskAffinity')) mf = mf.replace(/<activity(\s)/, '<activity android:taskAffinity=""$1');
// Keep Capacitor's singleTask launch mode. The empty taskAffinity above is what
// stops task hijacking. singleTop lets Android stack a second copy of the app's
// screen (and a second web view) on top of the first, e.g. from a notification
// tap or a sign-in page handing back; that copy can stay on a white screen.
mf = mf.replace(/android:launchMode="(singleTop|standard)"/g, 'android:launchMode="singleTask"');

// Android 10 or newer: older versions have unfixed security holes, allow the
// weak v1 APK signature (Janus) and are open to StrandHogg 2.0 task hijacking.
const varsFile = 'android/variables.gradle';
try {
  let v = readFileSync(varsFile, 'utf8');
  v = v.replace(/minSdkVersion\s*=\s*\d+/, 'minSdkVersion = 29');
  writeFileSync(varsFile, v);
  console.log('minSdk:', v.match(/minSdkVersion\s*=\s*\d+/)?.[0]);
} catch { console.log('no variables.gradle'); }

// No Android auto-backup of app data to Google: customer data and the SMTP
// password stay on the device. GrandJob has its own encrypted backups.
mf = mf.replace(/android:allowBackup="true"/, 'android:allowBackup="false"');
if (!mf.includes('android:allowBackup')) mf = mf.replace('<application', '<application android:allowBackup="false"');
writeFileSync(manifestFile, mf);
console.log('allowBackup off:', mf.includes('android:allowBackup="false"'));
console.log('release signing:', g.includes('signingConfig signingConfigs.release'));
console.log('deep link:', mf.includes('android:host="oauth"'));
console.log(g.match(/versionCode \d+|versionName "[^"]*"|META-INF\/NOTICE.md/g));
