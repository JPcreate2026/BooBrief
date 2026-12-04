// Unit + regression tests for the Phase 1.5 text-to-minutes pipeline (synthetic data only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLES } from '../src/data/samples';
import { parseTranscript } from '../src/services/transcriptParser';
import { createTextServices } from '../src/services/simulated';
import { processCapture } from '../src/services/pipeline';
import { toMarkdown } from '../src/services/markdown';
import type { MeetingResult } from '../src/types';

async function run(text: string, title = 'Test'): Promise<MeetingResult> {
  const s = createTextServices(text, title);
  await s.recorder.start();
  return processCapture(s, await s.recorder.stop());
}
const sample = (id: string) => SAMPLES.find((x) => x.id === id)!;
const label = (r: MeetingResult, id: string | null) => r.echoes.find((e) => e.id === id)?.label ?? null;
const actions = (r: MeetingResult) => r.minutes.actions.map((a) => [a.text, label(r, a.echoId), a.due]);

test('parser: timestamps, speakers, continuation lines, untimed input', () => {
  const segs = parseTranscript('[01:05] Speaker A: Hello there.\ncontinued here\nSpeaker B: Hi.\n\n');
  assert.deepEqual(segs, [
    { speaker: 'Speaker A', startMs: 65000, text: 'Hello there. continued here' },
    { speaker: 'Speaker B', text: 'Hi.' },
  ]);
});

test('diarizer: Echo N by first appearance, original tags never kept', async () => {
  const r = await run('Bob: One.\nAlice: Two.\nbob: Three.\nno tag line first?');
  assert.deepEqual(r.echoes.map((e) => e.label), ['Echo 1', 'Echo 2']);
  assert.deepEqual(r.lines.map((l) => l.echoId), ['e1', 'e2', 'e1']);
  assert.ok(!JSON.stringify(r).match(/Bob|Alice/i), 'speaker names must not survive');
});

test('diarizer: untagged text gets an Unlabeled speaker, never an invented Echo', async () => {
  const r = await run('Just some notes without speakers.');
  assert.deepEqual(r.echoes.map((e) => e.label), ['Unlabeled']);
});

test('sample lantern: decisions and owned, dated actions', async () => {
  const r = await run(sample('lantern').text);
  assert.equal(r.minutes.method, 'rule-based');
  assert.equal(r.echoes.length, 4);
  assert.deepEqual(r.minutes.decisions, ['Launch moves to the 17th.']);
  assert.deepEqual(actions(r), [
    ['Draft the support FAQ', 'Echo 4', 'the 15th'],
    ['Fix both onboarding bugs', 'Echo 2', 'Friday'],
    ['Finish the setup guide', 'Echo 3', 'Monday'],
    ['Hold a go/no-go check', null, 'the 15th'],
  ]);
});

test('sample budget: request + acceptance assigns the replier; unowned stays unowned', async () => {
  const r = await run(sample('budget').text);
  assert.deepEqual(r.minutes.decisions, ['We decided to keep catering as planned.']);
  assert.deepEqual(actions(r), [
    ['Get two alternative venue quotes', 'Echo 2', 'next week'],
    ['Confirm headcount with the organizers', null, 'Friday'],
    ['Update the budget sheet', 'Echo 3', 'Thursday'],
  ]);
});

test('sample triage: undated commitment keeps due null', async () => {
  const r = await run(sample('triage').text);
  assert.deepEqual(r.minutes.decisions, [
    'We agreed to pause new feature work until it is fixed.',
    'Decision is to postpone ticket two to next sprint.',
  ]);
  assert.deepEqual(actions(r), [['Investigate the login issue', 'Echo 3', 'tomorrow']]);
});

test('sample brainstorm: hedged talk yields no decisions or actions', async () => {
  const r = await run(sample('brainstorm').text);
  assert.deepEqual(r.minutes.decisions, []);
  assert.deepEqual(r.minutes.actions, []);
  assert.ok(r.minutes.summary.some((s) => s.includes('no explicit decisions')));
});

test('no invention: commitment without a date, question without acceptance', async () => {
  const r = await run('A: I will write the report.\nB: Can you review it by Monday?\nA: Hmm, I am not sure.');
  assert.deepEqual(actions(r), [['Write the report', 'Echo 1', null]]);
  assert.deepEqual(r.minutes.decisions, []);
});

test('markdown export marks rule-based origin and missing owners/dates', async () => {
  const r = await run('A: I will write the report.\nB: We need to book a room by Friday.');
  const md = toMarkdown(r);
  assert.match(md, /rule-based extraction, synthetic input/);
  assert.match(md, /- \[ \] Write the report \(Echo 1; no date stated\)/);
  assert.match(md, /- \[ \] Book a room \(Needs owner; (?:accepted|open); due Friday\)/);
  assert.match(md, /## Decisions\n_None stated._/);
});

test('every sample is labeled fictional', () => {
  assert.ok(SAMPLES.length >= 4);
  for (const s of SAMPLES) assert.match(s.title, /fictional/);
});
