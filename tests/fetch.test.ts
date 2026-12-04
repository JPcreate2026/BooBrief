// The model-fetch script must never use a download whose SHA-256 does not match (offline test).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const lib = require(path.join(__dirname, '..', '..', 'scripts', 'fetchLib.cjs')) as {
  placeVerified(part: string, dest: string, expected: string, label?: string): Promise<void>;
  hashOk(p: string, want: string): Promise<boolean>;
};
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');

test('fetch: a matching download is moved into place', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'boobrief-fetch-'));
  const data = Buffer.from('fictional model bytes');
  fs.writeFileSync(path.join(dir, 'm.part'), data);
  await lib.placeVerified(path.join(dir, 'm.part'), path.join(dir, 'm.bin'), sha(data), 'model');
  assert.ok(fs.existsSync(path.join(dir, 'm.bin')));
  assert.ok(!fs.existsSync(path.join(dir, 'm.part')));
  assert.equal(await lib.hashOk(path.join(dir, 'm.bin'), sha(data)), true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('fetch: a mismatched download is rejected, deleted, and never placed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'boobrief-fetch-'));
  fs.writeFileSync(path.join(dir, 'm.part'), Buffer.from('tampered bytes'));
  await assert.rejects(lib.placeVerified(path.join(dir, 'm.part'), path.join(dir, 'm.bin'), sha(Buffer.from('expected bytes')), 'model'), /SHA-256 mismatch for model/);
  assert.ok(!fs.existsSync(path.join(dir, 'm.bin')), 'bad file must not be placed');
  assert.ok(!fs.existsSync(path.join(dir, 'm.part')), 'bad download must be deleted');
  fs.rmSync(dir, { recursive: true, force: true });
});
