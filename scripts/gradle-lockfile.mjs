// Turns `gradlew dependencies` output into a gradle.lockfile, so OSV-Scanner
// can check the Android libraries for known vulnerabilities.
// Usage: node scripts/gradle-lockfile.mjs deps.txt [more.txt…] > gradle.lockfile
import fs from 'node:fs';

const deps = new Map();
for (const file of process.argv.slice(2)) {
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    // e.g. "|    +--- androidx.core:core:1.13.0 -> 1.15.0 (*)"
    const m = line.match(/[+\\]--- ([\w.-]+):([\w.-]+):([^\s]+)(?: -> ([^\s]+))?/);
    if (!m) continue;
    const version = m[4] || m[3];
    if (!/^\d/.test(version)) continue;
    deps.set(`${m[1]}:${m[2]}:${version}`, true);
  }
}
const out = ['# Generated for OSV-Scanner from gradlew dependencies', ...[...deps.keys()].sort().map((d) => `${d}=releaseRuntimeClasspath`), 'empty='];
process.stdout.write(`${out.join('\n')}\n`);
