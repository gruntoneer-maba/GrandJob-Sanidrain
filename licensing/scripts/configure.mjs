// Stamps the version number into www/js/config.js (used by GitHub Actions).
import { readFileSync, writeFileSync } from 'node:fs';

const v = process.env.APP_VERSION;
if (!/^\d+\.\d+\.\d+$/.test(v || '')) throw new Error('APP_VERSION must look like 1.0.7');
const file = new URL('../www/js/config.js', import.meta.url);
writeFileSync(file, readFileSync(file, 'utf8').replace('__APP_VERSION__', v));
