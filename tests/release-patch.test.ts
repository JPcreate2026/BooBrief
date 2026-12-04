// Release patch guards (Q1, Q2, Q5, Q6, Q7). These are static source checks, not behavioral tests:
// they keep the corrected wording and guards from being reverted. Behavior is covered by the smoke test
// and the owner's acceptance test on the packaged app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';

const root = path.join(__dirname, '..', '..');
const read = (...p: string[]) => readFileSync(path.join(root, ...p), 'utf8');
const app = read('src', 'App.tsx');
const main = read('electron', 'main.ts');
const pkg = JSON.parse(read('package.json')) as { description: string };

test('Q1: in-app privacy text mentions the temporary copy and no longer claims "not saved to disk"', () => {
  assert.ok(!/not saved to disk/i.test(app), 'old claim removed');
  assert.ok(!/in memory only, not saved/i.test(app), 'old captured-audio claim removed');
  assert.match(app, /temporary copy is written to your Windows temp folder/);
  assert.match(app, /deleted when transcription finishes, is cancelled or fails/);
  assert.match(app, /is not saved/, 'the smoke test looks for "not saved" in the consent dialog');
  assert.ok(!/guarantee|always deleted/i.test(app), 'no cleanup guarantee after unexpected termination');
});

test('Q2: a second instance does not run startup (which sweeps the shared temp folder)', () => {
  assert.match(main, /const gotLock = app\.requestSingleInstanceLock\(\);/);
  assert.match(main, /app\.whenReady\(\)\.then\(\(\) => \{\s*if \(!gotLock\) return;/);
});

test('Q5: package description no longer promises speaker labels', () => {
  assert.ok(!/speaker labels/i.test(pkg.description), pkg.description);
});

test('Q6: allowing the microphone waits for the speech-engine check instead of defaulting to simulated text', () => {
  const allow = app.slice(app.indexOf('const allowMic'), app.indexOf('const onMicStatus'));
  assert.match(allow, /await window\.boo\?\.sttStatus\(\)/);
  assert.match(allow, /setCheckingStt\(true\)/);
  assert.ok(!/stt\?\.available \? 'whisper' : 'text'/.test(allow), 'old racy default removed');
  assert.match(app, /Checking speech engine\.\.\./);
});

test('Q7: the pinned panel shows the error reason and the recovery options', () => {
  const pin = app.slice(app.indexOf('card pin-panel'), app.indexOf('{consentEl}', app.indexOf('card pin-panel')));
  const errAt = pin.indexOf("state === 'error'");
  assert.ok(errAt >= 0, 'error block present in the pinned panel');
  assert.ok(errAt < pin.indexOf('{controlsEl}'), 'shown above the New session / Reset buttons');
  assert.match(pin, /role="alert"/);
  assert.match(pin, /New session/);
});
