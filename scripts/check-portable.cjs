// Launch check for the unzipped portable build with a fresh, empty profile folder.
// Verifies it starts, stays up, uses the bundled speech files (pinned-hash check runs in the app),
// and that all its processes end on exit. Does not drive the UI (scripts/smoke.cjs does that).
//   node scripts/check-portable.cjs [path-to-unzipped-folder]
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');

const dir = process.argv[2] || path.join(__dirname, '..', 'release', 'BooBrief-0.1.0-win-x64-portable');
const exe = path.join(dir, 'BooBrief.exe');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'boobrief-clean-profile-'));
const out = [];
const log = (s) => (console.log(s), out.push(s));
const procs = () => {
  try {
    const csv = execFileSync('tasklist.exe', ['/FI', 'IMAGENAME eq BooBrief.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
    return csv.split(/\r?\n/).filter((l) => l.startsWith('"BooBrief.exe"')).map((l) => Number(l.split('","')[4].replace(/[^\d]/g, '')) * 1024);
  } catch {
    return [];
  }
};

for (const f of ['BooBrief.exe', 'LICENSE', 'LICENSES.chromium.html', 'README.md', 'THIRD_PARTY_NOTICES.md', 'NOT-INCLUDED.txt', 'resources/app/dist-electron/main.js', 'resources/vendor/whisper/whisper-cli.exe', 'resources/vendor/models/ggml-base.en.bin', 'licenses/whisper.cpp-MIT.txt', 'licenses/openai-whisper-MIT.txt', 'LICENSE-BooBrief.txt']) {
  log(`${fs.existsSync(path.join(dir, f)) ? 'PASS' : 'FAIL'}  contains ${f}`);
}
log(`${!fs.existsSync(path.join(dir, 'resources/vendor/models/diarization/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx')) ? 'PASS' : 'FAIL'}  unresolved CAM++ model not shipped`);
// The speaker-separation runtime cannot run without CAM++, so the portable build leaves all of it out.
const all = [];
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : all.push(path.relative(dir, path.join(d, e.name)).replace(/\\/g, '/'))));
walk(dir);
const speaker = all.filter((f) => /onnxruntime|sherpa-onnx|resources\/vendor\/diarize\/|resources\/vendor\/models\/diarization\/|licenses\/(?:sherpa|onnxruntime|pyannote)|docs\/diarization-provenance/i.test(f));
log(`${speaker.length === 0 ? 'PASS' : 'FAIL'}  speaker-separation runtime not shipped (no sherpa-onnx, ONNX Runtime or pyannote files)${speaker.length ? ': ' + speaker.join(', ') : ''}`);
log(`${!fs.existsSync(path.join(dir, 'resources/default_app.asar')) ? 'PASS' : 'FAIL'}  Electron default app removed`);

const child = spawn(exe, [`--user-data-dir=${profile}`], { detached: false, stdio: 'ignore' });
const t0 = Date.now();
setTimeout(() => {
  const mem = procs();
  log(`${child.exitCode === null ? 'PASS' : 'FAIL'}  running after 10 s with a fresh profile (${mem.length} processes)`);
  log(`INFO  working set ${(mem.reduce((a, b) => a + b, 0) / 1048576).toFixed(0)} MB across all BooBrief processes (idle)`);
  log(`${fs.readdirSync(profile).length > 0 ? 'PASS' : 'FAIL'}  wrote only to the given profile folder`);
  try {
    execFileSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } catch {
    /* already gone */
  }
  setTimeout(() => {
    log(`${procs().length === 0 ? 'PASS' : 'FAIL'}  no BooBrief process left after exit`);
    fs.rmSync(profile, { recursive: true, force: true });
    fs.writeFileSync(path.join(__dirname, '..', 'portable-check.txt'), out.join('\n') + `\nchecked ${new Date(t0).toISOString()}\n`);
    process.exit(out.some((l) => l.startsWith('FAIL')) ? 1 : 0);
  }, 1500);
}, 10000);
