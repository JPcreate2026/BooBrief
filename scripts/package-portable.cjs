// Builds a portable Windows ZIP with the existing toolchain (no installer, no signing, no new dependencies):
// Electron's prebuilt runtime from node_modules + the built app + the redistributable speech files.
//
//   npm.cmd run package        (runs the build first)
//
// Every speech file is checked against the SHA-256 pinned in electron/whisperRunner.ts before it is copied.
// Files whose redistribution is unresolved are listed in EXCLUDED and are never copied.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { hashOk, sha256File } = require('./fetchLib.cjs');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const electronDist = path.join(root, 'node_modules', 'electron', 'dist');
const vendor = path.join(root, 'vendor');
// Options:
//   --out <dir>              write the stage folder and ZIP somewhere else (default: release\)
//   --with-speaker-runtime   also ship sherpa-onnx, ONNX Runtime and the pyannote model (CAM++ stays excluded)
// Default: the speaker-separation runtime is left out. Without CAM++ it can never run, and the app falls back
// to Unlabeled lines either way. vendor\ is not touched, so local source builds keep the capability.
const argv = process.argv.slice(2);
const outArg = argv.indexOf('--out');
const WITH_SPEAKER_RUNTIME = argv.includes('--with-speaker-runtime');
const out = outArg >= 0 && argv[outArg + 1] ? path.resolve(argv[outArg + 1]) : path.join(root, 'release');
const name = `BooBrief-${pkg.version}-win-x64-portable`;
const stage = path.join(out, name);
const zip = path.join(out, `${name}.zip`);

// Redistribution unresolved: see docs/diarization-provenance.md and THIRD_PARTY_NOTICES.md.
const EXCLUDED = {
  'models/diarization/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx':
    'CAM++ speaker-embedding model: Apache-2.0 per publisher, but trained on VoxCeleb2 (public YouTube video). Needs owner review.',
};
// Pinned engine programs the app never runs (whisper.cpp ships many test and demo tools).
const NEVER_COPIED = /^whisper\/(?:bench|command|main|stream|test-|wchess|whisper-(?:bench|command|lsp|quantize|server|stream|talk-llama|vad)|parakeet|llama\.dll|SDL2)/;

const cp = (from, to) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
};

(async () => {
  for (const need of ['dist/renderer/index.html', 'dist-electron/main.js', 'dist-electron/preload.js', 'dist-electron/whisperRunner.js']) {
    if (!fs.existsSync(path.join(root, need))) throw new Error(`Missing ${need}. Run npm.cmd run build first.`);
  }
  if (!fs.existsSync(path.join(electronDist, 'electron.exe'))) throw new Error('node_modules/electron/dist/electron.exe not found. Run npm.cmd install.');
  const { PINNED, PINNED_DIARIZE } = require(path.join(root, 'dist-electron', 'whisperRunner.js'));

  fs.rmSync(stage, { recursive: true, force: true });
  fs.rmSync(zip, { force: true });
  fs.mkdirSync(stage, { recursive: true });

  // 1. Electron runtime (carries Electron's LICENSE and Chromium's LICENSES.chromium.html).
  fs.cpSync(electronDist, stage, { recursive: true });
  fs.renameSync(path.join(stage, 'electron.exe'), path.join(stage, 'BooBrief.exe'));
  fs.rmSync(path.join(stage, 'resources', 'default_app.asar'), { force: true });
  for (const f of ['LICENSE', 'LICENSES.chromium.html']) {
    if (!fs.existsSync(path.join(stage, f))) throw new Error(`Electron runtime is missing ${f}`);
  }

  // 2. The app.
  const app = path.join(stage, 'resources', 'app');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(
    path.join(app, 'package.json'),
    JSON.stringify({ name: pkg.name, productName: 'BooBrief', version: pkg.version, description: pkg.description, main: pkg.main, private: true }, null, 2) + '\n',
  );
  fs.cpSync(path.join(root, 'dist'), path.join(app, 'dist'), { recursive: true });
  fs.cpSync(path.join(root, 'dist-electron'), path.join(app, 'dist-electron'), { recursive: true });
  if (fs.existsSync(path.join(root, 'assets'))) fs.cpSync(path.join(root, 'assets'), path.join(app, 'assets'), { recursive: true });

  // 3. Speech engine and models cleared for redistribution, hash-checked before copying.
  const included = [];
  const excluded = [];
  const omitted = [];
  for (const [rel, want] of Object.entries({ ...PINNED, ...PINNED_DIARIZE })) {
    if (EXCLUDED[rel]) {
      excluded.push([rel, EXCLUDED[rel]]);
      continue;
    }
    if (!WITH_SPEAKER_RUNTIME && rel in PINNED_DIARIZE) {
      omitted.push(rel);
      continue;
    }
    if (NEVER_COPIED.test(rel)) continue;
    const src = path.join(vendor, rel);
    if (!(await hashOk(src, want))) throw new Error(`vendor/${rel} is missing or does not match its pinned SHA-256. Run npm.cmd run fetch:models.`);
    cp(src, path.join(stage, 'resources', 'vendor', rel));
    included.push(rel);
  }
  const seg = path.join(vendor, 'models', 'diarization', 'pyannote-segmentation-3.0.LICENSE');
  if (WITH_SPEAKER_RUNTIME && fs.existsSync(seg)) cp(seg, path.join(stage, 'resources', 'vendor', 'models', 'diarization', 'pyannote-segmentation-3.0.LICENSE'));

  // 4. Docs and notices. License texts and provenance for omitted components are not shipped.
  const SPEAKER_DOCS = /^(?:sherpa-onnx|onnxruntime|pyannote)/i;
  for (const f of ['README.md', 'THIRD_PARTY_NOTICES.md']) cp(path.join(root, f), path.join(stage, f));
  for (const f of fs.readdirSync(path.join(root, 'licenses'))) {
    if (!WITH_SPEAKER_RUNTIME && SPEAKER_DOCS.test(f)) continue;
    cp(path.join(root, 'licenses', f), path.join(stage, 'licenses', f));
  }
  fs.mkdirSync(path.join(stage, 'docs'), { recursive: true });
  for (const f of ['whisper-provenance.md', ...(WITH_SPEAKER_RUNTIME ? ['diarization-provenance.md'] : [])]) cp(path.join(root, 'docs', f), path.join(stage, 'docs', f));
  if (fs.existsSync(path.join(root, 'LICENSE'))) {
    const lic = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8');
    if (/\[[A-Z ]+\]|<[A-Z_ ]+>/.test(lic)) throw new Error('LICENSE still contains placeholder text; set the copyright holder before packaging.');
    cp(path.join(root, 'LICENSE'), path.join(stage, 'LICENSE-BooBrief.txt'));
  }
  fs.writeFileSync(
    path.join(stage, 'NOT-INCLUDED.txt'),
    'Not included because redistribution is unresolved (see THIRD_PARTY_NOTICES.md):\n\n' +
      excluded.map(([r, why]) => `- ${r}\n  ${why}\n`).join('\n') +
      (omitted.length
        ? '\nNot included because it cannot run without the file above (speaker-separation runtime):\n\n' + omitted.map((r) => `- ${r}\n`).join('') +
          '  sherpa-onnx speaker diarization, its ONNX Runtime DLLs and the pyannote segmentation model.\n'
        : '') +
      '\nEffect: speaker separation is not available in this build. Transcription (whisper.cpp) and minutes still work, every line is shown as Unlabeled, and no action owners are assigned.\n' +
      'Speaker separation can be used from a local source build: `npm.cmd run fetch:models -- --include-unresolved`, then `npm.cmd run launch`.\n',
  );

  // 5. ZIP with the Windows built-in bsdtar (proper forward-slash entry names).
  const r = spawnSync('tar.exe', ['-a', '-c', '-f', zip, '-C', out, name], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('tar.exe failed to create the ZIP');
  const size = fs.statSync(zip).size;
  console.log(`Staged   ${stage}`);
  console.log(`Included ${included.length} speech files; excluded ${excluded.length}: ${excluded.map(([r]) => r).join(', ') || 'none'}`);
  console.log(`Omitted  ${omitted.length} speaker-runtime files${omitted.length ? '' : ' (--with-speaker-runtime)'}`);
  console.log(`ZIP      ${zip}`);
  console.log(`Size     ${size} bytes (${(size / 1048576).toFixed(1)} MiB)`);
  console.log(`SHA-256  ${await sha256File(zip)}`);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
