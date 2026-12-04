// Builds fictional multi-speaker test dialogues with the built-in Windows voices (System.Speech).
// Output: tests/fixtures/dialogues/<name>.wav (16 kHz mono PCM16) and <name>.truth.json with the
// exact start/end of every turn, so diarization accuracy can be measured. No downloads, no network.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const OUT = path.join(__dirname, '..', 'tests', 'fixtures', 'dialogues');
const VOICES = { A: 'Microsoft Zira Desktop', B: 'Microsoft David Desktop' };

// All content is fictional. gapMs is the silence before the turn.
const DIALOGUES = {
  'two-speakers': [
    ['A', 'Thanks for joining the Lantern planning call. Let us review the beta.', 0],
    ['B', 'Happy to help. The beta build is ready for testing on all devices.', 600],
    ['A', 'Great news. I will send the release notes by Thursday.', 600],
    ['B', 'I will update the test plan by Friday.', 600],
    ['A', 'We agreed to ship the beta next Monday.', 600],
    ['B', 'Sounds good. I will book the demo room for the launch review.', 600],
  ],
  'single-speaker': [
    ['B', 'This is a short solo update about the fictional Harbor project.', 0],
    ['B', 'The prototype is running and the first tests look stable.', 500],
    ['B', 'I will draft the budget summary by Wednesday.', 500],
    ['B', 'That is all from me for today.', 500],
  ],
  // Owner's Phase 4 manual test script (fictional), used as a Phase 4.1 regression fixture.
  'haunted-bakery': [
    ['A', "Welcome to the Haunted Bakery planning meeting. We've decided to open on December fifteenth. I will finish designing the menu by Friday.", 0],
    ['B', 'That sounds great. I will order the baking supplies by Monday. Our biggest concern is that the packaging might arrive late.', 600],
    ['A', "We've agreed to use white boxes as a backup. We still need someone to decorate the bakery.", 600],
    ['B', 'I will also prepare the advertising materials by Wednesday.', 600],
    ['A', "Excellent. Thank you for joining today's meeting.", 600],
  ],
  'fast-turns': [
    ['A', 'Can you review the slides by Tuesday?', 0],
    ['B', 'Sure.', 80],
    ['A', 'Thanks.', 80],
    ['B', 'No problem at all.', 80],
    ['A', 'Next topic is the venue.', 80],
    ['B', 'Okay.', 80],
  ],
};

const RATE = 16000;
const pcmOf = (file) => {
  const b = fs.readFileSync(file);
  let o = 12;
  while (o + 8 <= b.length) {
    const id = b.toString('ascii', o, o + 4);
    const size = b.readUInt32LE(o + 4);
    if (id === 'data') return b.subarray(o + 8, o + 8 + size);
    o += 8 + size + (size % 2);
  }
  throw new Error('no data chunk in ' + file);
};
const wav = (pcm) => {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
};

fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'boobrief-dialogue-'));
try {
  for (const [name, turns] of Object.entries(DIALOGUES).filter(([n]) => !process.argv[2] || n === process.argv[2])) {
    const files = turns.map((_, i) => path.join(tmp, `${name}-${i}.wav`));
    const ps = [
      'Add-Type -AssemblyName System.Speech',
      '$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)',
      '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
      ...turns.map(([who, text], i) =>
        [`$s.SelectVoice('${VOICES[who]}')`, `$s.SetOutputToWaveFile('${files[i].replace(/'/g, "''")}', $f)`, `$s.Speak('${text.replace(/'/g, "''")}')`].join('; '),
      ),
      '$s.SetOutputToNull(); $s.Dispose()',
    ].join('\n');
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'inherit' });
    const parts = [];
    const truth = [];
    let t = 0;
    turns.forEach(([who, text, gapMs], i) => {
      const gap = Buffer.alloc(Math.round((gapMs / 1000) * RATE) * 2);
      const pcm = pcmOf(files[i]);
      parts.push(gap, pcm);
      t += gapMs;
      const dur = (pcm.length / 2 / RATE) * 1000;
      truth.push({ speaker: who, startMs: Math.round(t), endMs: Math.round(t + dur), text });
      t += dur;
    });
    parts.push(Buffer.alloc(RATE)); // 0.5 s tail
    fs.writeFileSync(path.join(OUT, `${name}.wav`), wav(Buffer.concat(parts)));
    fs.writeFileSync(path.join(OUT, `${name}.truth.json`), JSON.stringify({ voices: VOICES, turns: truth }, null, 2));
    console.log(`${name}: ${turns.length} turns, ${(t / 1000).toFixed(1)} s`);
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
