// Microphone start failures get a plain-language reason (no real device is touched).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { micErrorText } from '../src/services/microphone';

const err = (name: string, message = 'x') => Object.assign(new Error(message), { name });

test('no microphone connected: clear reason with the Simulated fallback', () => {
  assert.match(micErrorText(err('NotFoundError', 'Requested device not found')), /^No microphone found\. .*Simulated/);
  assert.match(micErrorText(err('OverconstrainedError')), /^No microphone found/);
});

test('busy, blocked and unknown microphone errors', () => {
  assert.match(micErrorText(err('NotReadableError')), /busy or unavailable/);
  assert.match(micErrorText(err('NotAllowedError')), /blocked/);
  assert.equal(micErrorText(err('TypeError', 'odd failure')), 'odd failure');
  assert.equal(micErrorText(undefined), 'The microphone could not be started.');
});
