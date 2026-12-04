// Runs `npm.cmd test` once (refusing to start if another BooBrief test is running) and writes a dated summary.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..');
const others = execFileSync('powershell.exe', ['-NoProfile', '-Command', "(Get-CimInstance Win32_Process -Filter \"Name='electron.exe'\" | ? { $_.CommandLine -match 'BooBrief' }).Count"], { encoding: 'utf8' }).trim();
const out = path.join(root, 'final-run.txt');
if (others && others !== '0') {
  fs.writeFileSync(out, `NOT RUN: ${others} BooBrief electron processes still running\n`);
  process.exit(2);
}
const t0 = new Date();
const r = spawnSync('npm.cmd', ['test'], { cwd: root, encoding: 'utf8', shell: true, maxBuffer: 64 * 1024 * 1024 });
const log = (r.stdout || '') + (r.stderr || '');
fs.writeFileSync(path.join(root, 'full-test.log'), log);
const unit = log.split(/\r?\n/).filter((l) => /\b(tests|pass|fail) \d+$/.test(l.trim())).map((l) => l.trim().replace(/^\S+\s/, ''));
const failedUnits = log.split(/\r?\n/).filter((l) => /^\S*\s*(✖|Γ£û)/.test(l)).slice(0, 10);
const smoke = fs.readFileSync(path.join(root, 'smoke-result.txt'), 'utf8').split(/\r?\n/).filter(Boolean);
fs.writeFileSync(
  out,
  [
    `started ${t0.toISOString()}, finished ${new Date().toISOString()}`,
    `npm test exit ${r.status}`,
    `unit: ${unit.join(', ')}`,
    ...failedUnits,
    `smoke: ${smoke.filter((l) => l.startsWith('PASS')).length} PASS, ${smoke.filter((l) => l.startsWith('FAIL')).length} FAIL, last line "${smoke.at(-1)}"`,
    ...smoke.filter((l) => /^(FAIL|INFO)/.test(l)),
  ].join('\n') + '\n',
);
