// Long-recording benchmark: concatenates the fictional synthetic dialogue fixtures into a ~12 minute
// 16 kHz mono WAV, runs the real WhisperRunner (whisper.cpp + sherpa-onnx), and reports wall time,
// peak memory of this process, words in vs out, and whether temp files were cleaned up.
//   npm.cmd run build && node scripts/bench-long.cjs [minutes]
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const minutes = Number(process.argv[2] || 12);
const { WhisperRunner } = require(path.join(root, 'dist-electron', 'whisperRunner.js'));
const dlg = path.join(root, 'tests', 'fixtures', 'dialogues');
const names = ['haunted-bakery', 'two-speakers', 'single-speaker', 'fast-turns'];

const pcm = (f) => {
  const b = fs.readFileSync(f);
  const i = b.indexOf('data');
  return b.subarray(i + 8, i + 8 + b.readUInt32LE(i + 4));
};
const parts = [];
const truthWords = [];
let bytes = 0;
const target = minutes * 60 * 16000 * 2;
const gap = Buffer.alloc(16000 * 2); // 1 s silence between clips
while (bytes < target) {
  for (const n of names) {
    const p = pcm(path.join(dlg, `${n}.wav`));
    parts.push(p, gap);
    bytes += p.length + gap.length;
    const truth = JSON.parse(fs.readFileSync(path.join(dlg, `${n}.truth.json`), 'utf8'));
    const turns = truth.turns || truth.segments || [];
    for (const t of turns) truthWords.push(...String(t.text || '').split(/\s+/).filter(Boolean));
    if (bytes >= target) break;
  }
}
const data = Buffer.concat(parts);
const head = Buffer.alloc(44);
head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8); head.write('fmt ', 12);
head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(16000, 24);
head.writeUInt32LE(32000, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
const wav = new Uint8Array(Buffer.concat([head, data]));
const audioS = data.length / 32000;

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boobrief-bench-'));
const runner = new WhisperRunner({ vendorDir: path.join(root, 'vendor'), tempDir });
let peakRss = 0;
let peakChild = 0;
const childMem = () => {
  try {
    const csv = execFileSync('tasklist.exe', ['/FO', 'CSV', '/NH'], { encoding: 'utf8' });
    return csv.split(/\r?\n/).filter((l) => /^"(whisper-cli|sherpa-onnx-offline-speaker-diarization)\.exe"/.test(l)).reduce((a, l) => a + Number(l.split('","')[4].replace(/[^\d]/g, '')) * 1024, 0);
  } catch {
    return 0;
  }
};
const poll = setInterval(() => {
  peakRss = Math.max(peakRss, process.memoryUsage().rss);
  peakChild = Math.max(peakChild, childMem());
}, 500);

(async () => {
  const st = await runner.status();
  const t0 = Date.now();
  const r = await runner.transcribe(wav, () => undefined, { diarize: st.diarization.available, speakers: 0 });
  const ms = Date.now() - t0;
  clearInterval(poll);
  const lines = [];
  if (!r.ok) lines.push(`FAIL  transcription: ${r.kind} ${r.message}`);
  else {
    const segWords = r.segments.flatMap((s) => s.text.split(/\s+/).filter(Boolean)).length;
    const sentWords = r.sentences.flatMap((s) => s.text.split(/\s+/).filter(Boolean)).length;
    lines.push(`INFO  audio ${(audioS / 60).toFixed(1)} min synthetic (fictional fixtures x${Math.ceil(parts.length / 2 / names.length)})`);
    lines.push(`INFO  total ${(ms / 1000).toFixed(1)} s (whisper ${(r.whisperMs / 1000).toFixed(1)} s, diarization ${r.diarization.status} ${(r.diarization.elapsedMs / 1000).toFixed(1)} s), ${(audioS / (ms / 1000)).toFixed(1)}x real time`);
    lines.push(`INFO  peak memory: node ${(peakRss / 1048576).toFixed(0)} MB, whisper/sherpa child ${(peakChild / 1048576).toFixed(0)} MB`);
    lines.push(`INFO  words: reference ~${truthWords.length}, display lines ${segWords}, content sentences ${sentWords}; speakers ${r.diarization.speakers}, unattributed ${(r.diarization.unattributedShare * 100).toFixed(0)}%`);
    lines.push(`${segWords === sentWords ? 'PASS' : 'FAIL'}  display and content views hold the same words (${segWords} vs ${sentWords})`);
    lines.push(`${segWords >= truthWords.length * 0.9 ? 'PASS' : 'FAIL'}  at least 90% of reference word count transcribed`);
  }
  lines.push(`${fs.readdirSync(tempDir).length === 0 ? 'PASS' : 'FAIL'}  temp files deleted`);
  fs.rmSync(tempDir, { recursive: true, force: true });
  const text = lines.join('\n') + `\nrun ${new Date().toISOString()}\n`;
  fs.writeFileSync(path.join(root, 'bench-long-result.txt'), text);
  console.log(text);
})();
