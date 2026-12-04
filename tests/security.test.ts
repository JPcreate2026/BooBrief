// Unit tests for the main-process device permission policy (Phase 2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installMediaPolicy, type PermissionSession } from '../electron/security';
import { toMarkdown } from '../src/services/markdown';

function fakeSession() {
  const h: { req?: Function; check?: Function } = {};
  const ses: PermissionSession = {
    setPermissionRequestHandler: (fn) => (h.req = fn),
    setPermissionCheckHandler: (fn) => (h.check = fn),
  };
  const request = (wc: unknown, perm: string, details: unknown) => {
    let granted: boolean | undefined;
    h.req!(wc, perm, (g: boolean) => (granted = g), details);
    return granted;
  };
  const check = (wc: unknown, perm: string, details: unknown) => h.check!(wc, perm, 'file:///', details) as boolean;
  return { ses, request, check };
}

const APP = { id: 'app' };
const OTHER = { id: 'other' };
const audio = { mediaTypes: ['audio'], isMainFrame: true };

test('media policy: everything denied before consent', () => {
  const f = fakeSession();
  installMediaPolicy(f.ses, (wc) => wc === (APP as never));
  assert.equal(f.request(APP, 'media', audio), false);
  assert.equal(f.check(APP, 'media', { mediaType: 'audio' }), false);
});

test('media policy: after consent only audio for the app main frame', () => {
  const f = fakeSession();
  const p = installMediaPolicy(f.ses, (wc) => wc === (APP as never));
  p.setConsent(true);
  assert.equal(f.request(APP, 'media', audio), true);
  assert.equal(f.check(APP, 'media', { mediaType: 'audio' }), true);
  assert.equal(f.request(APP, 'media', { mediaTypes: ['video'] }), false, 'camera');
  assert.equal(f.request(APP, 'media', { mediaTypes: ['audio', 'video'] }), false, 'audio+video');
  assert.equal(f.request(APP, 'media', { mediaTypes: [] }), false, 'empty / screen capture');
  assert.equal(f.request(APP, 'media', { mediaTypes: ['audio'], isMainFrame: false }), false, 'subframe');
  assert.equal(f.request(OTHER, 'media', audio), false, 'other webContents');
  assert.equal(f.check(null, 'media', { mediaType: 'audio' }), false, 'null webContents');
  for (const perm of ['notifications', 'geolocation', 'clipboard-read', 'display-capture', 'openExternal', 'fullscreen']) {
    assert.equal(f.request(APP, perm, audio), false, perm);
  }
});

test('media policy: revoking consent denies again', () => {
  const f = fakeSession();
  const p = installMediaPolicy(f.ses, (wc) => wc === (APP as never));
  p.setConsent(true);
  p.setConsent(false);
  assert.equal(f.request(APP, 'media', audio), false);
  assert.equal(p.hasConsent(), false);
});

test('markdown: audio note marks real capture vs simulated transcript', () => {
  const md = toMarkdown(
    { echoes: [], lines: [], minutes: { title: 'T', method: 'rule-based', summary: [], decisions: [], actions: [], proposals: [] } },
    { audioNote: 'Real microphone audio was captured but NOT transcribed.' },
  );
  assert.match(md, /\n> Real microphone audio was captured but NOT transcribed\.\n/);
});
