// Downloads the local speech engine and models into vendor/ and verifies every file by SHA-256.
//
// Sources, versions and hashes are documented in docs/whisper-provenance.md and docs/diarization-provenance.md.
// Each download goes to a ".part" file and is moved into place only if its SHA-256 matches the pinned value.
// A mismatch deletes the download and stops the script. Files already present with the right hash are not
// downloaded again. The app itself never downloads anything. Node only, no dependencies, no PowerShell scripts.
//
//   npm.cmd run fetch:models                        download what is missing, verify, unpack
//   npm.cmd run fetch:models -- --verify-only       no network, hash check only
//   npm.cmd run fetch:models -- --include-unresolved   also fetch the CAM++ model (local development only)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const vendor = path.join(root, 'vendor');
const args = new Set(process.argv.slice(2));
const verifyOnly = args.has('--verify-only');
const includeUnresolved = args.has('--include-unresolved');

const ASSETS = [
  {
    name: 'whisper.cpp v1.9.5 Windows x64 CPU (MIT)',
    url: 'https://github.com/ggml-org/whisper.cpp/releases/download/b5454/whisper-bin-x64.zip',
    target: 'whisper-bin-x64.zip',
    size: 8928640,
    sha256: '6ba69e3482d7826214f90a6a9c84ca07782aec1e1d0c6a7c30c994fd5d816ccb',
  },
  {
    name: 'Whisper base.en model, ggml (MIT)',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/80da2d8bfee42b0e836fc3a9890373e5defc00a6/ggml-base.en.bin',
    target: 'models/ggml-base.en.bin',
    size: 147964211,
    sha256: 'a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002',
  },
  {
    name: 'sherpa-onnx v2.0.3 Windows x64 (Apache-2.0)',
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.3/sherpa-onnx-v2.0.3-win-x64-shared-MT-Release.tar.bz2',
    target: 'sherpa-onnx-v2.0.3-win-x64-shared-MT-Release.tar.bz2',
    size: 32180449,
    sha256: '1d2414ac8921f718ba3188782f80475f525a3d82eeb59cef75ceb9360fbf8182',
  },
  {
    name: 'pyannote segmentation-3.0, ONNX (MIT)',
    url: 'https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/9403a6902bb58e3d5ae8c7e77c3422de279db2e0/model.onnx',
    target: 'models/diarization/pyannote-segmentation-3.0.onnx',
    size: 5992913,
    sha256: '220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079',
  },
  {
    name: '3D-Speaker CAM++ en VoxCeleb embedding (Apache-2.0; training-data question unresolved)',
    unresolved: true,
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx',
    target: 'models/diarization/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx',
    size: 29596979,
    sha256: '98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5',
  },
];

// Installed files the app verifies at run time (also pinned in electron/whisperRunner.ts).
const INSTALLED = {
  'whisper/whisper-cli.exe': '331dba46d6427105d2b802cdbc7eae916ea1c5abf9b0d3b5cfe460d8db8e4366',
  'whisper/whisper.dll': '034396d75bb5720c1851674ff64a96192b58f6927b68d334ebd254ce6cad9674',
  'whisper/ggml.dll': '31fe18616d872af9b6134b47a6dff8072ae4ecbe5df0273f4f8dc36766c9db8e',
  'whisper/ggml-base.dll': 'bede0d6b2d387236ecd2b5dd676d51c8984b5b6e0ae461a12174e9c01345c5f0',
  'diarize/sherpa-onnx-offline-speaker-diarization.exe': '7546a220118bc801dae9ade3c105919dc790e247725c3e02baf882a05b7cca4e',
  'diarize/onnxruntime.dll': '7f66f939a881baf4f46a2216496798edf4a1429878b646d12674aa62f27d8a25',
  'diarize/onnxruntime_providers_shared.dll': '551d0e1fe4c227d8542314ba718d52f4379e0c7bfe729a37c59833a884e27b4d',
};

const { sha256File, hashOk, placeVerified } = require('./fetchLib.cjs');

function download(url, dest, hops = 0) {
  return new Promise((resolve, reject) => {
    if (hops > 5) return reject(new Error('too many redirects'));
    const u = new URL(url);
    if (u.protocol !== 'https:') return reject(new Error(`refusing non-HTTPS URL: ${url}`));
    https
      .get(u, { headers: { 'User-Agent': 'BooBrief-fetch-models' } }, (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
          res.resume();
          return resolve(download(new URL(res.headers.location, u).toString(), dest, hops + 1));
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
        }
        const out = fs.createWriteStream(dest);
        res.pipe(out);
        out.on('finish', () => out.close(resolve));
        out.on('error', reject);
        res.on('error', reject);
      })
      .on('error', reject);
  });
}

function untar(archive, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const r = spawnSync('tar.exe', ['-xf', archive, '-C', dest], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`tar.exe failed to unpack ${path.basename(archive)}`);
}
function findDir(base, name) {
  for (const e of fs.readdirSync(base, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const p = path.join(base, e.name);
    if (e.name === name) return p;
    const hit = findDir(p, name);
    if (hit) return hit;
  }
  return null;
}

(async () => {
  const failed = [];
  for (const a of ASSETS) {
    if (a.unresolved && !includeUnresolved) {
      console.log(`SKIP    ${a.name}: redistribution unresolved (--include-unresolved for local development)`);
      continue;
    }
    const dest = path.join(vendor, a.target);
    if (await hashOk(dest, a.sha256)) {
      console.log(`OK      ${a.name}`);
      continue;
    }
    if (verifyOnly) {
      console.log(`MISSING ${a.name} (absent or hash mismatch): ${a.target}`);
      failed.push(a.name);
      continue;
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const part = dest + '.part';
    console.log(`FETCH   ${a.name}`);
    try {
      await download(a.url, part);
      await placeVerified(part, dest, a.sha256, a.name);
      console.log(`OK      ${a.name} verified`);
    } catch (e) {
      fs.rmSync(part, { force: true });
      console.log(`FAILED  ${e.message}`);
      failed.push(a.name);
    }
  }
  if (failed.length) {
    console.error(`Not usable: ${failed.join('; ')}`);
    process.exit(1);
  }

  if (!verifyOnly) {
    // Unpack only archives that were just verified.
    const tmp = path.join(vendor, '_unpack');
    if (!(await hashOk(path.join(vendor, 'whisper/whisper-cli.exe'), INSTALLED['whisper/whisper-cli.exe']))) {
      fs.rmSync(tmp, { recursive: true, force: true });
      untar(path.join(vendor, 'whisper-bin-x64.zip'), tmp);
      fs.mkdirSync(path.join(vendor, 'whisper'), { recursive: true });
      fs.cpSync(path.join(tmp, 'Release'), path.join(vendor, 'whisper'), { recursive: true });
      fs.rmSync(tmp, { recursive: true, force: true });
    }
    if (!(await hashOk(path.join(vendor, 'diarize/sherpa-onnx-offline-speaker-diarization.exe'), INSTALLED['diarize/sherpa-onnx-offline-speaker-diarization.exe']))) {
      fs.rmSync(tmp, { recursive: true, force: true });
      untar(path.join(vendor, 'sherpa-onnx-v2.0.3-win-x64-shared-MT-Release.tar.bz2'), tmp);
      const bin = findDir(tmp, 'bin');
      if (!bin) throw new Error('sherpa-onnx archive has no bin folder');
      fs.mkdirSync(path.join(vendor, 'diarize'), { recursive: true });
      for (const f of ['sherpa-onnx-offline-speaker-diarization.exe', 'onnxruntime.dll', 'onnxruntime_providers_shared.dll']) {
        fs.copyFileSync(path.join(bin, f), path.join(vendor, 'diarize', f));
      }
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }

  const bad = [];
  for (const [rel, want] of Object.entries(INSTALLED)) {
    const ok = await hashOk(path.join(vendor, rel), want);
    console.log(`${ok ? 'OK     ' : 'BAD    '} installed ${rel}`);
    if (!ok) bad.push(rel);
  }
  if (bad.length) {
    console.error(`Installed files do not match the pinned hashes: ${bad.join(', ')}`);
    process.exit(1);
  }
  console.log('All pinned files verified.');
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
