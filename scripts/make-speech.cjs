// Generates a short synthetic-speech WAV (fictional text) with the built-in Windows
// speech synthesizer (System.Speech). No downloads, no network. Used by the smoke test
// as the fake microphone input, and handy to play through speakers for manual testing.
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const out = path.join(__dirname, '..', 'tests', 'fixtures', 'synthetic-speech.wav');
fs.mkdirSync(path.dirname(out), { recursive: true });
const text =
  'Hello, this is a synthetic test voice for BooBrief. ' +
  'Project Lantern is fictional. We agreed to move the launch to the seventeenth. ' +
  'I will fix both onboarding bugs by Friday.';
const ps =
  'Add-Type -AssemblyName System.Speech; ' +
  '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; ' +
  `$s.SetOutputToWaveFile('${out.replace(/'/g, "''")}'); ` +
  `$s.Speak('${text.replace(/'/g, "''")}'); $s.Dispose()`;
execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'inherit' });
console.log(`wrote ${out} (${fs.statSync(out).size} bytes)`);
