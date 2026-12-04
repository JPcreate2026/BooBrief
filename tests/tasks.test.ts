// Task status, owner certainty, brand spelling, Markdown labels and transcript integrity (synthetic data only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTextServices } from '../src/services/simulated';
import { processCapture } from '../src/services/pipeline';
import { createRuleBasedDiarizer, createRuleBasedSummarizer } from '../src/services/ruleBased';
import { speakerNote, toMarkdown } from '../src/services/markdown';
import { fixBrandName } from '../src/services/normalize';
import { ALIGN, alignSegments, wordsFromTokens, type Turn } from '../electron/align';
import type { MeetingResult, TranscriptLine } from '../src/types';

async function run(text: string): Promise<MeetingResult> {
  const s = createTextServices(text, 'Fictional test meeting');
  await s.recorder.start();
  return processCapture(s, await s.recorder.stop());
}
const echo = (r: MeetingResult, id: string | null) => r.echoes.find((e) => e.id === id)?.label ?? null;

test('open task: "We still need someone to ..." is an open task that needs an owner', async () => {
  const r = await run('Speaker A: We still need someone to decorate the bakery.\nSpeaker B: Noted.');
  assert.equal(r.minutes.actions.length, 1);
  const a = r.minutes.actions[0];
  assert.equal(a.text, 'Decorate the bakery');
  assert.equal(a.status, 'open');
  assert.equal(a.echoId, null);
});

test('accepted commitment: "I will ..." from a reliably attributed Echo has an owner', async () => {
  const r = await run('Speaker A: Hello.\nSpeaker B: I will order the supplies by Monday.');
  const a = r.minutes.actions[0];
  assert.deepEqual([a.status, echo(r, a.echoId), a.due], ['accepted', 'Echo 2', 'Monday']);
});

test('accepted but uncertain owner: attribution below 0.8 keeps the task and shows Needs owner', async () => {
  const lines: TranscriptLine[] = [{ text: 'I will send the notes by Friday.', echoId: 'e1', attribution: 0.55 }];
  const echoes = [{ id: 'e1', label: 'Echo 1', color: '#fff' }];
  const m = await createRuleBasedSummarizer({ title: 'T' }).summarize(lines, echoes);
  assert.deepEqual([m.actions[0].status, m.actions[0].echoId], ['accepted', null]);
  const md = toMarkdown({ echoes, lines, minutes: m });
  assert.match(md, /- \[ \] Send the notes \(Needs owner; accepted; due Friday\)/);
});

test('proposed task: an unanswered request is a proposal, not an action item', async () => {
  const r = await run('Speaker A: Can you send the invoice by Friday?\nSpeaker B: Let me look at the calendar first.');
  assert.deepEqual(r.minutes.actions, []);
  assert.deepEqual(r.minutes.proposals.map((p) => [p.text, p.status, p.echoId]), [['Send the invoice', 'proposed', null]]);
  assert.match(toMarkdown(r), /## Proposed, not accepted\n- \[ \] Send the invoice \(asked, nobody accepted/);
});

test('request that is accepted becomes an accepted action, not a proposal', async () => {
  const r = await run('Speaker A: Can you send the invoice by Friday?\nSpeaker B: Sure.');
  assert.equal(r.minutes.proposals.length, 0);
  assert.deepEqual([r.minutes.actions[0].status, echo(r, r.minutes.actions[0].echoId)], ['accepted', 'Echo 2']);
});

test('declined request is neither an action nor a proposal', async () => {
  const r = await run('Speaker A: Can you send the invoice by Friday?\nSpeaker B: Sorry, I am out that week.');
  assert.deepEqual([r.minutes.actions.length, r.minutes.proposals.length], [0, 0]);
});

test('task raised as open and then committed keeps the owner and the earliest due date', async () => {
  const r = await run('Speaker A: We still need someone to book the venue by Monday.\nSpeaker B: I will book the venue.');
  assert.equal(r.minutes.actions.length, 1);
  const a = r.minutes.actions[0];
  assert.deepEqual([a.text, a.status, echo(r, a.echoId), a.due], ['Book the venue', 'accepted', 'Echo 2', 'Monday']);
});

test('conversational requests are not proposals; "No worries" is not a decline', async () => {
  const r = await run('Speaker A: Can you hear me?\nSpeaker B: Loud and clear.\nSpeaker A: Can you send the slides by Friday?\nSpeaker B: No worries.');
  assert.deepEqual(r.minutes.proposals, []);
  assert.deepEqual(r.minutes.actions.map((a) => [a.text, a.status]), [['Send the slides', 'accepted']]);
});

test('the asker carrying on does not settle a request: it stays a proposal', async () => {
  const r = await run('Speaker A: Can you draft the poster by Friday? Okay, next topic.\nSpeaker B: The budget looks fine.');
  assert.deepEqual(r.minutes.actions, []);
  assert.deepEqual(r.minutes.proposals.map((p) => p.text), ['Draft the poster']);
});

test('decision survives the "You have agreed" misrecognition, hedged talk still does not count', async () => {
  const r = await run('Speaker A: You have agreed to open on December 15.\nSpeaker B: Maybe you have agreed to something else?');
  assert.deepEqual(r.minutes.decisions, ['You have agreed to open on December 15.']);
});

test('brand spelling: "Boo Brief" becomes BooBrief, other text is untouched', () => {
  assert.equal(fixBrandName('Hello Boo Brief. boo-brief is fun, and a boo is a ghost.'), 'Hello BooBrief. BooBrief is fun, and a boo is a ghost.');
});

test('Echo labels are stable by first appearance across repeated runs', async () => {
  const text = 'B: One.\nA: Two.\nB: Three.\nC: Four.';
  const a = await run(text);
  const b = await run(text);
  assert.deepEqual(a.lines.map((l) => echo(a, l.echoId)), ['Echo 1', 'Echo 2', 'Echo 1', 'Echo 3']);
  assert.deepEqual(a.lines.map((l) => l.echoId), b.lines.map((l) => l.echoId));
});

test('Markdown carries speaker labels for every transcript line and no original tags', async () => {
  const r = await run('Alice: Hello there.\nBob: Hi.');
  const md = toMarkdown(r);
  assert.match(md, /- \*\*Echo 1\*\*: Hello there\./);
  assert.match(md, /- \*\*Echo 2\*\*: Hi\./);
  assert.ok(!/Alice|Bob/.test(md));
  assert.match(md, /pseudonymous Echo labels/);
});

test('no speaker separation: footer note and Markdown say Unlabeled, never promise Echo labels', async () => {
  // Untagged text (like Whisper output without the speaker model) gets only the Unlabeled speaker.
  const r = await run('We decided to paint the kitchen purple. We still need someone to buy paint by Friday.');
  assert.deepEqual(r.echoes.map((e) => e.label), ['Unlabeled']);
  const note = speakerNote(r.echoes);
  assert.match(note, /every line is Unlabeled and no owners are assigned/);
  assert.doesNotMatch(note, /Echo labels/);
  const md = toMarkdown(r);
  assert.match(md, /every line is Unlabeled/);
  assert.doesNotMatch(md, /pseudonymous Echo labels/);
  assert.match(md, /- \*\*Unlabeled\*\*: /);
  // Acceptance example: one paint-colour decision, one open paint task due Friday, no invented owner.
  assert.ok(r.minutes.decisions.some((d) => /paint the kitchen purple/i.test(d)), JSON.stringify(r.minutes.decisions));
  const buy = r.minutes.actions.find((a) => /buy paint/i.test(a.text));
  assert.ok(buy, JSON.stringify(r.minutes.actions));
  assert.equal(buy.echoId, null);
  assert.equal(buy.status, 'open');
  assert.equal(buy.due, 'Friday');
  assert.match(speakerNote(null), /pseudonymous Echo labels/, 'before any session the general note applies');
});

// ---- transcript alignment: no word is lost or duplicated in either view ----
const tok = (text: string, from: number, to: number) => ({ text, offsets: { from, to } });
const T = (speaker: string, a: number, b: number): Turn => ({ speaker, startMs: a, endMs: b });
const words = (s: string) => s.split(/\s+/).filter(Boolean);

test('alignment keeps every word, in order, in both the display and content views', () => {
  const text = 'We start now. Then Boo brief ships soon! Can you check it? Sure thing';
  const ws = words(text);
  const toks = ws.map((w, i) => tok(' ' + w, i * 500, i * 500 + 400));
  const seg = wordsFromTokens({ startMs: 0, endMs: ws.length * 500, text }, toks);
  // Speakers swap mid-sentence and one stretch has no turn at all.
  const turns = [T('s0', 0, 1900), T('s1', 2000, 3900), T('s0', 4500, ws.length * 500)];
  const { lines, sentences } = alignSegments([seg], turns, { ...ALIGN, minSpeakerMs: 1000 });
  assert.deepEqual(words(lines.map((l) => l.text).join(' ')), ws, 'display lines');
  assert.deepEqual(words(sentences.map((s) => s.text).join(' ')), ws, 'content sentences');
  assert.ok(sentences.length >= 3, 'sentences cut at . ! ?');
});

// ---- 10-20 minute synthetic recording: transcript views and extraction stay consistent ----
test('15-minute synthetic meeting: no lost words, deterministic, measured time and heap', async () => {
  const sentences = [
    'Welcome to the fictional lantern planning meeting.',
    'We agreed to open on December 15.',
    'I will finalize the menu by Friday.',
    'We still need someone to decorate the room.',
    'Can you book the venue by Monday?',
    'Sure.',
    'Maybe we could add a second night.',
  ];
  const durationMs = 15 * 60_000;
  const perMs = 6000;
  const segs: ReturnType<typeof wordsFromTokens>[] = [];
  const all: string[] = [];
  for (let i = 0; i * perMs < durationMs; i++) {
    const text = sentences[i % sentences.length];
    const ws = words(text);
    const step = (perMs - 400) / ws.length;
    segs.push(wordsFromTokens({ startMs: i * perMs, endMs: (i + 1) * perMs, text }, ws.map((w, k) => tok(' ' + w, i * perMs + k * step, i * perMs + k * step + step * 0.8))));
    all.push(...ws);
  }
  const turns: Turn[] = [];
  for (let i = 0; i * perMs < durationMs; i++) turns.push(T(`s${i % 3}`, i * perMs, (i + 1) * perMs - 100));
  const before = process.memoryUsage();
  const t0 = performance.now();
  const one = async () => {
    const { lines, sentences: content } = alignSegments(segs, turns, ALIGN);
    const toRaw = (x: (typeof lines)[number]) => ({ startMs: x.startMs, text: x.text, attribution: x.attribution, ...(x.speaker ? { speaker: x.speaker } : {}) });
    const svc = { recorder: createTextServices('x', 'x').recorder, transcriber: { transcribe: async () => ({ lines: lines.map(toRaw), content: content.map(toRaw) }) }, diarizer: createRuleBasedDiarizer(), summarizer: createRuleBasedSummarizer({ title: 'Synthetic 15 min' }) };
    return { lines, r: await processCapture(svc, { source: 'microphone', durationMs }) };
  };
  const a = await one();
  const ms = performance.now() - t0;
  const after = process.memoryUsage();
  const b = await one();
  assert.deepEqual(words(a.lines.map((l) => l.text).join(' ')), all, 'no lost words across 15 minutes');
  assert.deepEqual(a.r.minutes, b.r.minutes, 'deterministic');
  assert.ok(a.r.minutes.decisions.length >= 1 && a.r.minutes.actions.length >= 2);
  console.log(`# 15-min synthetic: ${segs.length} segments, ${all.length} words, ${a.r.echoes.length} Echoes in ${ms.toFixed(0)} ms, heap +${((after.heapUsed - before.heapUsed) / 1048576).toFixed(1)} MB, rss ${(after.rss / 1048576).toFixed(0)} MB`);
  assert.ok(ms < 5000, `took ${ms} ms`);
});
