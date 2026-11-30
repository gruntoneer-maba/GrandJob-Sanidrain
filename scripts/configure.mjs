// Stamps the version number into www/js/config.js (used by GitHub Actions).
import { readFileSync, writeFileSync } from 'node:fs';

const file = new URL('../www/js/config.js', import.meta.url);
let src = readFileSync(file, 'utf8');
for (const [token, env] of [['__APP_VERSION__', 'APP_VERSION'], ['__MS_CLIENT_ID__', 'MS_CLIENT_ID'], ['__DROPBOX_APP_KEY__', 'DROPBOX_APP_KEY']]) {
  const v = process.env[env]?.trim();
  if (v) { src = src.replace(token, v.replace(/'/g, '')); console.log(`${env} set`); }
  else if (env !== 'APP_VERSION') console.log(`${env} not set: that sign-in option will show as not set up`);
}
writeFileSync(file, src);
