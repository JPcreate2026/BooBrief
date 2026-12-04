// Phase 3 tests: WAV helpers, whisper output parsing and the real whisper.cpp runner on synthetic speech.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { WhisperRunner, isWav, parseWhisperJson } from '../electron/whisperRunner';
import { encodeWav, voicedMs } from '../src/services/wavEncode';
import { createRuleBasedDiarizer, createRuleBasedSummarizer } from '../src/services/ruleBased';

const root = path.join(__dirname, '..', '..');
const vendorDir = path.join(root, 'vendor');
const fixture = path.join(root, 'tests', 'fixtures', 'synthetic-speech.wav');
const haveWhisper = existsSync(path.join(vendorDir, 'whisper', 'whisper-cli.exe')) && existsSync(fixture);
// Text spoken by scripts/make-speech.cjs (fictional).
const REFERENCE =
  'hello this is a synthetic test voice for boobrief project lantern is fictional we agreed to move the launch to the seventeenth i will fix both onboarding bugs by friday';

const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'boobrief-stt-test-'));
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/boo brief/g, 'boobrief')
    .replace(/\b17th\b/g, 'seventeenth')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
function wer(ref: string[], hyp: string[]): number {
  const d = Array.from({ length: ref.length + 1 }, (_, i) => [i, ...Array(hyp.length).fill(0)]);
  for (let j = 1; j <= hyp.length; j++) d[0][j] = j;
  for (let i = 1; i <= ref.length; i++)
    for (let j = 1; j <= hyp.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (ref[i - 1] === hyp[j - 1] ? 0 : 1));
  return d[ref.length][hyp.length] / ref.length;
}

test('encodeWav: valid 16 kHz mono PCM16 header and size', () => {
  const wav = encodeWav(new Float32Array(16000));
  assert.equal(wav.length, 44 + 32000);
  assert.ok(isWav(wav));
  const v = new DataView(wav.buffer);
  assert.equal(v.getUint16(22, true), 1);
  assert.equal(v.getUint32(24, true), 16000);
  assert.equal(v.getUint16(34, true), 16);
});

test('voicedMs: silence is 0, a tone is detected', () => {
  assert.equal(voicedMs(new Float32Array(16000)), 0);
  const tone = Float32Array.from({ length: 16000 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 440 * i) / 16000));
  assert.ok(voicedMs(tone) >= 900);
});

test('parseWhisperJson: keeps real offsets, drops non-speech markers and segments without offsets', () => {
  const json = JSON.stringify({
    transcription: [
      { offsets: { from: 0, to: 1200 }, text: ' Hello there.' },
      { offsets: { from: 1200, to: 3000 }, text: ' [BLANK_AUDIO]' },
      { offsets: { from: 3000, to: 4000 }, text: ' (music)' },
      { text: ' No offsets here.' },
      { offsets: { from: 4000, to: 5000 }, text: '   ' },
    ],
  });
  assert.deepEqual(parseWhisperJson(json), [{ startMs: 0, endMs: 1200, text: 'Hello there.' }]);
});

test('runner: rejects non-WAV input and reports missing files as unavailable', async () => {
  const dir = tmp();
  try {
    const r = new WhisperRunner({ vendorDir: dir, tempDir: path.join(dir, 't') });
    assert.equal((await r.transcribe(new Uint8Array([1, 2, 3]))).ok, false);
    const st = await r.status();
    assert.equal(st.available, false);
    assert.match(st.reason ?? '', /Missing/);
    assert.equal(st.diarization.available, false);
    assert.equal(st.diarization.reason, 'Speaker separation is not included in this build.', 'no sherpa runtime: plain reason, not a file name');
    const res = await r.transcribe(encodeWav(new Float32Array(16000)));
    assert.equal(res.ok === false && res.kind, 'unavailable');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runner: synthetic speech -> accurate timestamped segments -> rule-based minutes', { skip: !haveWhisper }, async () => {
  const tempDir = tmp();
  try {
    const r = new WhisperRunner({ vendorDir, tempDir });
    const st = await r.status();
    assert.equal(st.available, true, st.reason ?? '');
    const file = readFileSync(fixture);
    const wav = new Uint8Array(file);
    const progress: number[] = [];
    const res = await r.transcribe(wav, (p) => progress.push(p));
    assert.ok(res.ok, !res.ok ? res.message : '');
    if (!res.ok) return;
    const audioSec = (file.length - 44) / file.readUInt32LE(28); // byte rate from the WAV header
    const text = res.segments.map((s) => s.text).join(' ');
    const w = wer(norm(REFERENCE), norm(text));
    console.log(`# perf: ${audioSec.toFixed(1)} s audio in ${(res.elapsedMs / 1000).toFixed(2)} s (${(audioSec / (res.elapsedMs / 1000)).toFixed(1)}x real time), WER ${(w * 100).toFixed(1)}%`);
    console.log(`# transcript: ${text}`);
    assert.ok(w <= 0.1, `WER ${w}`);
    assert.ok(res.segments.length >= 2);
    assert.ok(res.segments.every((s, i, a) => s.endMs >= s.startMs && (i === 0 || s.startMs >= a[i - 1].startMs)), 'monotonic timestamps');
    assert.ok(progress.includes(100), 'progress reported');
    assert.deepEqual(readdirSync(tempDir), [], 'temp files deleted');

    // Real transcript through the existing rule-based pipeline. No speaker info -> no owners.
    const { echoes, lines } = await createRuleBasedDiarizer().assignEchoes(res.segments.map((s) => ({ startMs: s.startMs, text: s.text })));
    assert.deepEqual(echoes.map((e) => e.label), ['Unlabeled']);
    const m = await createRuleBasedSummarizer({ title: 't' }).summarize(lines, echoes);
    assert.ok(m.decisions.some((d) => /agreed to move the launch/i.test(d)), JSON.stringify(m.decisions));
    const fix = m.actions.find((a) => /fix both onboarding bugs/i.test(a.text));
    assert.ok(fix, JSON.stringify(m.actions));
    assert.equal(fix.echoId, null, 'owner not invented');
    assert.equal(fix.due, 'Friday');
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('runner: digital silence yields no invented speech', { skip: !haveWhisper }, async () => {
  const tempDir = tmp();
  try {
    const res = await new WhisperRunner({ vendorDir, tempDir }).transcribe(encodeWav(new Float32Array(16000 * 3)));
    assert.ok(res.ok);
    assert.deepEqual(res.ok && res.segments, [], 'silence must not produce text');
    assert.deepEqual(readdirSync(tempDir), []);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('runner: cancel kills the subprocess and deletes temp files', { skip: !haveWhisper }, async () => {
  const tempDir = tmp();
  try {
    const r = new WhisperRunner({ vendorDir, tempDir });
    await r.status();
    const noise = Float32Array.from({ length: 16000 * 120 }, () => (Math.random() - 0.5) * 0.2);
    const t0 = Date.now();
    const p = r.transcribe(encodeWav(noise));
    setTimeout(() => r.cancel(), 500);
    const res = await p;
    assert.equal(res.ok === false && res.kind, 'cancelled');
    assert.ok(Date.now() - t0 < 5000, 'cancel is prompt');
    assert.equal(r.busy, false);
    assert.deepEqual(readdirSync(tempDir), []);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('runner: sweep removes leftovers only inside its own temp folder', () => {
  const dir = tmp();
  try {
    const t = path.join(dir, 'stt');
    require('node:fs').mkdirSync(t);
    require('node:fs').writeFileSync(path.join(t, 'old.wav'), 'x');
    require('node:fs').writeFileSync(path.join(dir, 'keep.txt'), 'x');
    new WhisperRunner({ vendorDir: dir, tempDir: t }).sweep();
    assert.deepEqual(readdirSync(t), []);
    assert.ok(existsSync(path.join(dir, 'keep.txt')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
