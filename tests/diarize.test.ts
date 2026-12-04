// Phase 4 tests: word alignment heuristics (unit) and the real whisper.cpp + sherpa-onnx pipeline on
// synthetic dialogues with known speaker turns (integration, with accuracy and speed measurements).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ALIGN, alignSegments, attributeWord, filterTurns, parseTurns, wordsFromTokens, type Turn } from '../electron/align';
import { WhisperRunner, parseWhisperFull, type SttResult } from '../electron/whisperRunner';
import { createRuleBasedDiarizer, createRuleBasedSummarizer } from '../src/services/ruleBased';

const root = path.join(__dirname, '..', '..');
const vendorDir = path.join(root, 'vendor');
const dlg = (n: string) => path.join(root, 'tests', 'fixtures', 'dialogues', n);
const haveAll =
  existsSync(path.join(vendorDir, 'whisper', 'whisper-cli.exe')) &&
  existsSync(path.join(vendorDir, 'diarize', 'sherpa-onnx-offline-speaker-diarization.exe')) &&
  existsSync(dlg('two-speakers.wav'));
const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'boobrief-diar-test-'));

// ---------- unit: token -> word conversion ----------
const tok = (text: string, from: number, to: number) => ({ text, offsets: { from, to } });

test('wordsFromTokens: joins sub-word tokens, skips special tokens, keeps token times', () => {
  const s = wordsFromTokens({ startMs: 0, endMs: 2000, text: ' Hello, Lantern team.' }, [
    tok('[_BEG_]', 0, 0),
    tok(' Hello', 100, 400),
    tok(',', 400, 420),
    tok(' Lan', 500, 700),
    tok('tern', 700, 900),
    tok(' team', 950, 1300),
    tok('.', 1300, 1320),
    tok('[_TT_100]', 2000, 2000),
  ]);
  assert.equal(s.timing, 'token');
  assert.deepEqual(s.words, [
    { startMs: 100, endMs: 420, text: 'Hello,' },
    { startMs: 500, endMs: 900, text: 'Lantern' },
    { startMs: 950, endMs: 1320, text: 'team.' },
  ]);
});

test('wordsFromTokens: invalid token timing falls back to one segment-level unit', () => {
  const seg = { startMs: 1000, endMs: 3000, text: 'Two words' };
  const cases = [
    undefined,
    [tok(' Two', 1100, 1500), { text: ' words', offsets: { from: 'x', to: 2 } }], // non-numeric
    [tok(' Two', 1500, 1100), tok(' words', 1600, 1900)], // reversed
    [tok(' Two', 1100, 1500), tok(' words', 900, 1000)], // non-monotonic / outside segment
    [tok(' Two', 1100, 1500), tok(' wards', 1600, 1900)], // text mismatch
  ];
  for (const c of cases) {
    const r = wordsFromTokens(seg, c as never);
    assert.equal(r.timing, 'segment');
    assert.deepEqual(r.words, [{ startMs: 1000, endMs: 3000, text: 'Two words' }]);
  }
});

test('parseWhisperFull + parseTurns read real CLI output formats', () => {
  const json = JSON.stringify({ transcription: [{ offsets: { from: 0, to: 1000 }, text: ' Hi there.', tokens: [tok(' Hi', 0, 300), tok(' there', 300, 800), tok('.', 800, 820)] }] });
  assert.equal(parseWhisperFull(json)[0].words.length, 2);
  assert.deepEqual(parseTurns('Started\n0.031 -- 2.343 speaker_01\n3.153 -- 4.418 speaker_00\nbogus 1 -- 2\n5.0 -- 4.0 speaker_00\n'), [
    { startMs: 31, endMs: 2343, speaker: 'speaker_01' },
    { startMs: 3153, endMs: 4418, speaker: 'speaker_00' },
  ]);
});

// ---------- unit: attribution heuristics ----------
const T = (speaker: string, startMs: number, endMs: number): Turn => ({ speaker, startMs, endMs });

test('attributeWord: clear, uncovered and overlapping words', () => {
  const turns = [T('s0', 0, 1000), T('s1', 900, 2000)];
  assert.equal(attributeWord({ startMs: 100, endMs: 400, text: 'a' }, turns).speaker, 's0');
  assert.equal(attributeWord({ startMs: 1200, endMs: 1500, text: 'b' }, turns).speaker, 's1');
  const ov = attributeWord({ startMs: 880, endMs: 1020, text: 'c' }, turns); // inside the overlap
  assert.equal(ov.speaker, null);
  assert.equal(ov.conflict, true);
  const gap = attributeWord({ startMs: 2500, endMs: 2700, text: 'd' }, turns);
  assert.equal(gap.speaker, null);
  assert.equal(gap.covered, false);
});

test('filterTurns: minimum applies to accumulated speech per speaker, not to single turns', () => {
  const turns = [T('s0', 0, 600), T('s0', 1000, 1600), T('s0', 2000, 2900), T('s1', 3000, 4500)];
  // s0 has three short turns (2.1 s total) and is kept; s1 has one 1.5 s turn and is dropped.
  assert.deepEqual([...new Set(filterTurns(turns).map((t) => t.speaker))], ['s0']);
});

test('alignSegments: splits a segment at a speaker change, never forces uncertain words, fills only clean gaps', () => {
  const seg = wordsFromTokens({ startMs: 0, endMs: 6000, text: 'one two three four five six' }, [
    tok(' one', 0, 400),
    tok(' two', 500, 900),
    tok(' three', 2000, 2300), // gap: no turn covers it, neighbours are s0 -> filled
    tok(' four', 3000, 3400),
    tok(' five', 3900, 4100), // overlap of s0 and s1 -> stays unattributed
    tok(' six', 4700, 5600),
  ]);
  const turns = [T('s0', 0, 1000), T('s0', 2900, 4100), T('s1', 3900, 6000)];
  const { lines, stats } = alignSegments([seg], turns, { ...ALIGN, minSpeakerMs: 1000 });
  assert.deepEqual(
    lines.map((l) => [l.text, l.speaker ?? null]),
    [
      ['one two three four', 's0'],
      ['five', null],
      ['six', 's1'],
    ],
  );
  assert.equal(stats.overlapWords, 1);
  assert.ok(lines[0].attribution < 1 && lines[0].attribution > 0.8, `heuristic share ${lines[0].attribution}`);
});

test('alignSegments: no turns (diarization failed) leaves every line unattributed', () => {
  const seg = wordsFromTokens({ startMs: 0, endMs: 1000, text: 'hello' }, [tok(' hello', 0, 900)]);
  const { lines, stats } = alignSegments([seg], null);
  assert.deepEqual(lines, [{ startMs: 0, endMs: 900, text: 'hello', attribution: 0 }]);
  assert.equal(stats.speakers, 0);
});

test('owners: only reliably attributed lines become action owners', async () => {
  const { echoes, lines } = await createRuleBasedDiarizer().assignEchoes([
    { startMs: 0, text: 'I will send the notes by Friday.', speaker: 'speaker_00', attribution: 0.95 },
    { startMs: 3000, text: 'I will book the room by Monday.', speaker: 'speaker_01', attribution: 0.6 },
    { startMs: 6000, text: 'I will call the vendor.', attribution: 0 },
  ]);
  const m = await createRuleBasedSummarizer({ title: 't' }).summarize(lines, echoes);
  assert.deepEqual(
    m.actions.map((a) => [a.text, echoes.find((e) => e.id === a.echoId)?.label ?? null]),
    [
      ['Send the notes', 'Echo 1'],
      ['Book the room', null],
      ['Call the vendor', null],
    ],
  );
  assert.match(m.summary[0], /1 turn could not be attributed/);
});

test('summary wording when no speakers were separated', async () => {
  const { echoes, lines } = await createRuleBasedDiarizer().assignEchoes([{ startMs: 0, text: 'Hello.' }]);
  const m = await createRuleBasedSummarizer({ title: 't' }).summarize(lines, echoes);
  assert.match(m.summary[0], /Speakers were not separated/);
  assert.doesNotMatch(m.summary[0], /0 Echo/);
});

// ---------- integration: real engines on synthetic dialogues ----------
interface Truth {
  turns: { speaker: string; startMs: number; endMs: number; text: string }[];
}
const truthOf = (n: string): Truth => JSON.parse(readFileSync(dlg(`${n}.truth.json`), 'utf8'));
const ov = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
const truthSpeakerAt = (t: Truth, s: number, e: number) =>
  t.turns.map((x) => [x.speaker, ov(s, e, x.startMs, x.endMs)] as const).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

async function runDialogue(name: string, speakers: number) {
  const tempDir = tmp();
  try {
    const runner = new WhisperRunner({ vendorDir, tempDir });
    const wav = new Uint8Array(readFileSync(dlg(`${name}.wav`)));
    const out: SttResult = await runner.transcribe(wav, () => undefined, { diarize: true, speakers });
    if (!out.ok) throw new Error(out.message);
    const res = out;
    assert.deepEqual(readdirSync(tempDir), [], 'temp files deleted');
    const truth = truthOf(name);
    // Map clusters to truth speakers by majority overlap; then score attributed time.
    const votes = new Map<string, Map<string, number>>();
    for (const l of res.segments) {
      if (!l.speaker) continue;
      const ts = truthSpeakerAt(truth, l.startMs, l.endMs);
      if (!ts) continue;
      const m = votes.get(l.speaker) ?? new Map();
      m.set(ts, (m.get(ts) ?? 0) + (l.endMs - l.startMs));
      votes.set(l.speaker, m);
    }
    const map = new Map([...votes].map(([c, m]) => [c, [...m].sort((a, b) => b[1] - a[1])[0][0]]));
    let correct = 0;
    let attributed = 0;
    let total = 0;
    for (const l of res.segments) {
      const d = l.endMs - l.startMs;
      total += d;
      if (!l.speaker) continue;
      attributed += d;
      if (map.get(l.speaker) === truthSpeakerAt(truth, l.startMs, l.endMs)) correct += d;
    }
    const audioSec = (wav.length - 44) / 32000;
    const r = {
      res,
      map,
      accuracy: attributed ? correct / attributed : 0,
      unassigned: res.diarization.unattributedShare, // word-level share from the runner
      lineUnassigned: total ? 1 - attributed / total : 1,
      clusters: votes.size,
      rtf: res.diarization.elapsedMs / 1000 / audioSec,
    };
    console.log(
      `# ${name} (speakers=${speakers || 'auto'}): ${r.clusters} Echo(es) for ${new Set(truth.turns.map((t) => t.speaker)).size} voices, ` +
        `attribution accuracy ${(r.accuracy * 100).toFixed(1)}%, unassigned ${(r.unassigned * 100).toFixed(1)}%, ` +
        `whisper ${res.whisperMs} ms + diarization ${res.diarization.elapsedMs} ms for ${audioSec.toFixed(1)} s audio (diarization RTF ${r.rtf.toFixed(3)})`,
    );
    return r;
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

async function owners(name: string, r: Awaited<ReturnType<typeof runDialogue>>, expected: Record<string, string>) {
  const { echoes, lines } = await createRuleBasedDiarizer().assignEchoes(
    r.res.ok ? r.res.segments.map((s) => ({ startMs: s.startMs, text: s.text, attribution: s.attribution, ...(s.speaker ? { speaker: s.speaker } : {}) })) : [],
  );
  const m = await createRuleBasedSummarizer({ title: name }).summarize(lines, echoes);
  // Echo id -> cluster tag -> truth speaker
  const echoToCluster = new Map<string, string>();
  for (const l of lines) {
    const seg = r.res.ok ? r.res.segments.find((s) => s.startMs === l.startMs && s.text === l.text) : undefined;
    if (seg?.speaker && l.echoId !== 'e0') echoToCluster.set(l.echoId, seg.speaker);
  }
  let right = 0;
  let wrong = 0;
  let unassigned = 0;
  for (const [needle, who] of Object.entries(expected)) {
    const a = m.actions.find((x) => x.text.toLowerCase().includes(needle));
    assert.ok(a, `action "${needle}" missing: ${JSON.stringify(m.actions)}`);
    if (!a.echoId) unassigned++;
    else if (r.map.get(echoToCluster.get(a.echoId) ?? '') === who) right++;
    else wrong++;
  }
  console.log(`# ${name} owners: ${right} correct, ${wrong} wrong, ${unassigned} unassigned of ${Object.keys(expected).length}`);
  return { right, wrong, unassigned, minutes: m };
}

test('two speakers (Auto): correct Echoes, owners and no wrong attributions', { skip: !haveAll }, async () => {
  const r = await runDialogue('two-speakers', 0);
  assert.equal(r.clusters, 2);
  assert.ok(r.accuracy >= 0.95, `accuracy ${r.accuracy}`);
  assert.ok(r.unassigned <= 0.25, `unassigned ${r.unassigned}`);
  const o = await owners('two-speakers', r, { 'send the release notes': 'A', 'update the test plan': 'B', 'book the demo room': 'B' });
  assert.equal(o.wrong, 0);
  assert.ok(o.right >= 2);
  assert.ok(o.minutes.decisions.some((d) => /agreed to ship the beta/i.test(d)));
});

test('two speakers (expected count 2) matches Auto', { skip: !haveAll }, async () => {
  const r = await runDialogue('two-speakers', 2);
  assert.equal(r.clusters, 2);
  assert.ok(r.accuracy >= 0.95, `accuracy ${r.accuracy}`);
});

test('single speaker: one Echo, owner attributed', { skip: !haveAll }, async () => {
  const r = await runDialogue('single-speaker', 0);
  assert.equal(r.clusters, 1);
  const o = await owners('single-speaker', r, { 'draft the budget summary': 'B' });
  assert.equal(o.wrong, 0);
});

test('fast turns with very short replies: uncertain speech is kept, no wrong owner', { skip: !haveAll }, async () => {
  const r = await runDialogue('fast-turns', 0);
  assert.ok(r.res.ok && r.res.segments.length > 0);
  const o = await owners('fast-turns', r, { 'review the slides': 'B' });
  assert.equal(o.wrong, 0, 'a request must never be attributed to the wrong person');
  assert.ok(r.accuracy >= 0.8 || r.clusters <= 1, `accuracy ${r.accuracy}`);
});

test('diarization unavailable: transcript still returned, everything Unlabeled', { skip: !haveAll }, async () => {
  const tempDir = tmp();
  const empty = tmp();
  try {
    const runner = new WhisperRunner({ vendorDir, tempDir, diarizeVendorDir: empty });
    const st = await runner.status();
    assert.equal(st.available, true);
    assert.equal(st.diarization.available, false);
    const res = await runner.transcribe(new Uint8Array(readFileSync(dlg('two-speakers.wav'))), () => undefined, { diarize: true });
    assert.ok(res.ok);
    if (!res.ok) return;
    assert.equal(res.diarization.status, 'unavailable');
    assert.ok(res.segments.length > 0 && res.segments.every((s) => !s.speaker));
    assert.deepEqual(readdirSync(tempDir), []);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
    rmSync(empty, { recursive: true, force: true });
  }
});

test('cancel during diarization kills sherpa-onnx and deletes the shared WAV', { skip: !haveAll }, async () => {
  const tempDir = tmp();
  try {
    const runner = new WhisperRunner({ vendorDir, tempDir });
    await runner.status();
    let sawDiarizing = false;
    const p = runner.transcribe(new Uint8Array(readFileSync(dlg('two-speakers.wav'))), (_pct, phase) => {
      if (phase === 'diarizing' && !sawDiarizing) {
        sawDiarizing = true;
        runner.cancel();
      }
    }, { diarize: true });
    const res = await p;
    assert.ok(sawDiarizing, 'diarization phase reached');
    assert.equal(res.ok === false && res.kind, 'cancelled');
    assert.equal(runner.busy, false);
    assert.deepEqual(readdirSync(tempDir), []);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});
