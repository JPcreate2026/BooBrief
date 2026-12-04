// Hash helpers shared by fetch-models.cjs and its test.
'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');

const sha256File = (p) =>
  new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(p).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });

const hashOk = async (p, want) => fs.existsSync(p) && (await sha256File(p)) === want;

/**
 * Moves a finished download into place only if its SHA-256 matches. On a mismatch the download is
 * deleted, nothing is placed, and an error is thrown, so a bad file is never used.
 */
async function placeVerified(part, dest, expected, label = 'download') {
  const got = await sha256File(part);
  if (got !== expected) {
    fs.rmSync(part, { force: true });
    throw new Error(`SHA-256 mismatch for ${label}. Expected ${expected} but got ${got}. The download was discarded.`);
  }
  fs.renameSync(part, dest);
}

module.exports = { sha256File, hashOk, placeVerified };
