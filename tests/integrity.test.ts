// Phase 4.1 regression tests: content extraction must use complete chronological sentences and stay
// identical whether diarization is on, off, uncertain or failed. Owners are attached afterwards.
// Fixture: the owner's Haunted Bakery manual test script (fictional), synthesized with two Windows voices.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { alignSegments, wordsFromTokens, type Turn } from '../electron/align';
import { WhisperRunner } from '../electron/whisperRunner';
import { createRuleBasedDiarizer, createRuleBasedSummarizer } from '../src/services/ruleBased';
import { parseTranscript } from '../src/services/transcriptParser';
import { processCapture } from '../src/services/pipeline';
import type { MeetingServices } from '../src/services/interfaces';
import type { MeetingResult, RawSegment } from '../src/types';

const root = path.join(__dirname, '..', '..');
const vendorDir = path.join(root, 'vendor');
const wavFile = path.join(root, 'tests', 'fixtures', 'dialogues', 'haunted-bakery.wav');
const haveAll = existsSync(path.join(vendorDir, 'diarize', 'sherpa-onnx-offline-speaker-diarization.exe')) && existsSync(wavFile);

const SCRIPT = `Speaker A: Welcome to the Haunted Bakery planning meeting. We've decided to open on December fifteenth. I will finish designing the menu by Friday.
Speaker B: That sounds great. I will order the baking supplies by Monday. Our biggest concern is that the packaging might arrive late.
Speaker A: We've agreed to use white boxes as a backup. We still need someone to decorate the bakery.
Speaker B: I will also prepare the advertising materials by Wednesday.
Speaker A: Excellent. Thank you for joining today's meeting.`;

// Owner's expected results. `key` finds the relevant spoken sentence; it is test data, not an extraction rule.
const EXPECTED = {
  decisions: [
    { name: 'Open December 15', key: /open on december/i },
    { name: 'Use white boxes as backup', key: /white boxes/i },
  ],
  actions: [
    { name: 'Finish menu design', key: /menu/i, owner: 'A', due: 'Friday' },
    { name: 'Order baking supplies', key: /baking supplies/i, owner: 'B', due: 'Monday' },
    { name: 'Decorate bakery', key: /decorate/i, owner: null, due: null },
    { name: 'Prepare advertising materials', key: /advertising/i, owner: 'B', due: 'Wednesday' },
  ],
};

const services = (views: RawSegment[] | { lines: RawSegment[]; content: RawSegment[] }): MeetingServices => ({
  recorder: { kind: 'simulated', start: async () => undefined, stop: async () => ({ source: 'simulated', durationMs: 0 }) },
  transcriber: { transcribe: async () => views },
  diarizer: createRuleBasedDiarizer(),
  summarizer: createRuleBasedSummarizer({ title: 'Haunted Bakery (fictional)' }),
});
const run = (views: Parameters<typeof services>[0]) => processCapture(services(views), { source: 'simulated', durationMs: 0 });
const contentSignature = (r: MeetingResult) =>
  JSON.stringify({ d: r.minutes.decisions, a: r.minutes.actions.map((a) => [a.text, a.due]) });

// ---------- unit: the reported failure pattern, without engines ----------
const tok = (text: string, from: number, to: number) => ({ text, offsets: { from, to } });
function timedSentence(text: string, startMs: number, msPerWord = 300) {
  const ws = text.split(' ');
  const tokens = ws.map((w, i) => tok(' ' + w, startMs + i * msPerWord, startMs + (i + 1) * msPerWord - 20));
  return wordsFromTokens({ startMs, endMs: startMs + ws.length * msPerWord, text }, tokens);
}

test('fragmented speaker lines no longer break sentences, deadlines or decisions', async () => {
  // Turns end early and the next speaker's turn swallows the late-timed final word, as observed manually.
  const segs = [timedSentence('I will order the baking supplies by Monday.', 0), timedSentence("We've agreed to use white boxes as a backup.", 3000)];
  const turns: Turn[] = [
    { speaker: 'speaker_01', startMs: 0, endMs: 2000 }, // covers "I will order the baking supplies by"
    { speaker: 'speaker_00', startMs: 2050, endMs: 6000 }, // "Monday." lands here
  ];
  const { lines, sentences } = alignSegments(segs, turns);
  assert.ok(lines.length > sentences.length, 'display lines are split (expected)');
  assert.deepEqual(
    sentences.map((s) => s.text),
    ['I will order the baking supplies by Monday.', "We've agreed to use white boxes as a backup."],
  );
  const toRaw = (s: (typeof lines)[number]): RawSegment => ({ startMs: s.startMs, text: s.text, attribution: s.attribution, ...(s.speaker ? { speaker: s.speaker } : {}) });
  const r = await run({ lines: lines.map(toRaw), content: sentences.map(toRaw) });
  assert.deepEqual(r.minutes.decisions, ["We've agreed to use white boxes as a backup."]);
  const supplies = r.minutes.actions.find((a) => /baking supplies/i.test(a.text));
  assert.equal(supplies?.due, 'Monday', 'deadline kept');
  // Owner may be the dominant speaker of that sentence or unassigned, never the speaker of the stray word.
  const label = (id: string | null) => r.echoes.find((e) => e.id === id)?.label ?? null;
  const fragSpeakerEcho = r.lines.find((l) => l.text === 'Monday.')?.echoId;
  assert.notEqual(supplies?.echoId ?? null, fragSpeakerEcho ?? '__none__');
  assert.ok([null, 'Echo 1', 'Echo 2'].includes(label(supplies?.echoId ?? null)));
});

test('content is identical with no, uncertain or full attribution; owners only when reliable', async () => {
  const segs = [timedSentence('I will finish designing the menu by Friday.', 0)];
  const covered = alignSegments(segs, [{ speaker: 'speaker_00', startMs: 0, endMs: 4000 }]);
  const uncertain = alignSegments(segs, [
    { speaker: 'speaker_00', startMs: 0, endMs: 1300 },
    { speaker: 'speaker_01', startMs: 1200, endMs: 4000 },
  ]);
  const none = alignSegments(segs, null);
  const toRaw = (s: (typeof none.sentences)[number]): RawSegment => ({ startMs: s.startMs, text: s.text, attribution: s.attribution, ...(s.speaker ? { speaker: s.speaker } : {}) });
  const results = await Promise.all([covered, uncertain, none].map((x) => run({ lines: x.lines.map(toRaw), content: x.sentences.map(toRaw) })));
  const sigs = results.map(contentSignature);
  assert.equal(new Set(sigs).size, 1, `content differs: ${sigs.join(' | ')}`);
  assert.equal(results[0].minutes.actions[0].due, 'Friday');
  assert.ok(results[0].minutes.actions[0].echoId, 'fully covered -> owner');
  assert.equal(results[1].minutes.actions[0].echoId, null, 'mixed speakers -> no owner');
  assert.equal(results[2].minutes.actions[0].echoId, null, 'no diarization -> no owner');
});

// ---------- text baseline: what the existing rules can extract from the exact script ----------
async function textBaseline() {
  return run(parseTranscript(SCRIPT));
}

test('text baseline documents existing rule limitations (not architectural)', async () => {
  const r = await textBaseline();
  const lim: string[] = [];
  for (const d of EXPECTED.decisions) if (!r.minutes.decisions.some((x) => d.key.test(x))) lim.push(`decision "${d.name}"`);
  for (const a of EXPECTED.actions) {
    const got = r.minutes.actions.find((x) => a.key.test(x.text));
    if (!got) lim.push(`action "${a.name}"`);
    else if (got.due !== a.due) lim.push(`deadline of "${a.name}"`);
  }
  console.log(`# text baseline: ${r.minutes.decisions.length} decisions, ${r.minutes.actions.length} actions; rule limitations: ${lim.join(', ') || 'none'}`);
});

// ---------- integration: real engines, all attribution modes ----------
async function audioRun(opts: { diarize: boolean; speakers?: number; diarizeVendorDir?: string }) {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'boobrief-integrity-'));
  try {
    const runner = new WhisperRunner({ vendorDir, tempDir, ...(opts.diarizeVendorDir ? { diarizeVendorDir: opts.diarizeVendorDir } : {}) });
    const res = await runner.transcribe(new Uint8Array(readFileSync(wavFile)), () => undefined, opts);
    if (!res.ok) throw new Error(res.message);
    const toRaw = (s: (typeof res.segments)[number]): RawSegment => ({ startMs: s.startMs, text: s.text, attribution: s.attribution, ...(s.speaker ? { speaker: s.speaker } : {}) });
    const r = await run({ lines: res.segments.map(toRaw), content: res.sentences.map(toRaw) });
    return { res, r };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

test('Haunted Bakery: extraction consistent across diarization modes, failures classified', { skip: !haveAll }, async () => {
  const empty = mkdtempSync(path.join(os.tmpdir(), 'boobrief-nodiar-'));
  try {
    const modes = {
      auto: await audioRun({ diarize: true }),
      two: await audioRun({ diarize: true, speakers: 2 }),
      off: await audioRun({ diarize: false }),
      unavailable: await audioRun({ diarize: true, diarizeVendorDir: empty }),
    };
    assert.equal(modes.unavailable.res.ok && modes.unavailable.res.diarization.status, 'unavailable');
    // 1. Content extraction is identical in every mode.
    const sigs = Object.entries(modes).map(([k, m]) => [k, contentSignature(m.r)] as const);
    for (const [k, s] of sigs) assert.equal(s, sigs[0][1], `content in mode "${k}" differs from "${sigs[0][0]}"`);
    // 2. Without diarization nothing gets an owner.
    for (const k of ['off', 'unavailable'] as const) assert.ok(modes[k].r.minutes.actions.every((a) => a.echoId === null), `${k}: owners must be unassigned`);

    // 3. Grade the Auto run against the owner's expectations, classifying every miss.
    const { res, r } = modes.auto;
    const base = await textBaseline();
    const sentences = res.ok ? res.sentences : [];
    const transcriptHas = (key: RegExp) => sentences.some((s) => key.test(s.text));
    const truth = JSON.parse(readFileSync(wavFile.replace('.wav', '.truth.json'), 'utf8')) as { turns: { speaker: string; startMs: number; endMs: number }[] };
    const truthAt = (ms: number) => truth.turns.find((t) => ms >= t.startMs - 300 && ms <= t.endMs + 300)?.speaker ?? null;
    // Echo -> truth voice, by the majority voice of sentences carrying that Echo.
    const votes = new Map<string, Map<string, number>>();
    for (const c of r.content ?? []) {
      const v = truthAt(c.startMs ?? -1);
      if (c.echoId === 'e0' || !v) continue;
      const m = votes.get(c.echoId) ?? new Map();
      m.set(v, (m.get(v) ?? 0) + 1);
      votes.set(c.echoId, m);
    }
    const echoVoice = (id: string | null) => (id ? [...(votes.get(id) ?? new Map())].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null : null);

    const report: string[] = [];
    const architectural: string[] = [];
    const classify = (what: string, inBaseline: boolean, key: RegExp) => {
      if (!inBaseline) return `rule limitation (also missed on the exact script text)`;
      if (!transcriptHas(key)) return `transcription (sentence not transcribed as spoken)`;
      const s = sentences.find((x) => key.test(x.text))!;
      const b = SCRIPT.split(/(?<=[.!?])\s+/).find((x) => key.test(x))!.replace(/^Speaker [AB]: /, '');
      if (s.text.replace(/\W/g, '').toLowerCase() !== b.replace(/\W/g, '').toLowerCase()) return `transcription (Whisper wrote "${s.text}")`;
      architectural.push(what);
      return 'ARCHITECTURAL';
    };
    for (const d of EXPECTED.decisions) {
      const ok = r.minutes.decisions.some((x) => d.key.test(x));
      report.push(`decision "${d.name}": ${ok ? 'captured' : 'missed - ' + classify(d.name, base.minutes.decisions.some((x) => d.key.test(x)), d.key)}`);
    }
    let ownersRight = 0;
    let ownersWrong = 0;
    let ownersUnassigned = 0;
    for (const a of EXPECTED.actions) {
      const got = r.minutes.actions.find((x) => a.key.test(x.text));
      const baseGot = base.minutes.actions.find((x) => a.key.test(x.text));
      if (!got) {
        report.push(`action "${a.name}": missed - ${classify(a.name, !!baseGot, a.key)}`);
        continue;
      }
      let line = `action "${a.name}": captured`;
      if (got.due !== a.due) line += `, deadline ${got.due ?? 'none'} vs ${a.due ?? 'none'} - ${classify(`deadline of ${a.name}`, baseGot?.due === a.due, a.key)}`;
      else line += `, deadline ${got.due ?? 'none (correct)'}`;
      const voice = echoVoice(got.echoId);
      if (!got.echoId) {
        line += ', owner unassigned';
        if (a.owner) ownersUnassigned++;
      } else if (voice === a.owner) {
        line += `, owner correct (${r.echoes.find((e) => e.id === got.echoId)?.label})`;
        ownersRight++;
      } else {
        line += `, owner WRONG`;
        ownersWrong++;
      }
      report.push(line);
    }
    const attributedSentences = (r.content ?? []).filter((c) => c.echoId !== 'e0').length;
    console.log(`# Haunted Bakery transcript: ${sentences.map((s) => s.text).join(' / ')}`);
    console.log(`# Haunted Bakery: ${res.ok ? res.diarization.speakers : 0} Echoes, ${attributedSentences}/${(r.content ?? []).length} sentences attributed, ${Math.round((res.ok ? res.diarization.unattributedShare : 1) * 100)}% word time Unlabeled, display lines ${r.lines.length} vs content sentences ${(r.content ?? []).length}`);
    for (const l of report) console.log(`#   ${l}`);
    console.log(`#   owners: ${ownersRight} correct, ${ownersWrong} wrong, ${ownersUnassigned} unassigned`);
    assert.deepEqual(architectural, [], `architectural failures: ${architectural.join(', ')}`);
    assert.equal(ownersWrong, 0, 'no owner may be wrong');
    // Complete sentences: every content sentence ends with sentence punctuation.
    assert.ok(sentences.every((s) => /[.!?]["')\]]*$/.test(s.text)), 'content sentences are complete');
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});
