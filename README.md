# BooBrief

**BooBrief by JP Create.** JP Create is the creator brand of BooBrief's author.

Less scribbling, more living... spectral energy permitting. BOO!

BooBrief turns a conversation into meeting minutes, decisions and action items. **Wisp** is the little ghost mascot and note-taking sidekick who lives on your desktop. Everything runs on your Windows PC: no network calls, no telemetry. Speech is transcribed locally with whisper.cpp. The summarizer is rule-based (keyword rules, not AI), so check its output against the transcript.

Speakers: the portable ZIP does not include speaker separation (see `NOT-INCLUDED.txt`), so in that build every microphone recording is shown as **Unlabeled** and no action owners are assigned. BooBrief does not identify who is speaking in the portable build. (The built-in Simulated demo and pasted fictional transcripts carry speaker tags written into the text, which are shown as Echo labels and can have owners.) A local source build with the speaker files can show pseudonymous Echo labels ("Echo 1", "Echo 2") that last for one session only. Either way, the words themselves can still identify people.

Demo and test data in this repository are fictional.

## Requirements

Windows 10 or 11, x64. About 600 MB free disk space (the ZIP is about 296 MB). Measured idle memory is about 360 MB. A microphone is optional. Minimum CPU and minimum RAM are untested. The portable ZIP has not been tested on a clean second PC or a fresh Windows profile; it was only run on the development PC and from an extracted copy. On the development PC, about 14.5 s of speech took about 1.3 s to transcribe; expect slower results on older CPUs.

## Run the portable build

1. Unzip `BooBrief-0.1.0-win-x64-portable.zip` anywhere you can write to (for example `C:\Tools\BooBrief`).
2. Start `BooBrief.exe`. There is no installer, no code signing and no account. Windows SmartScreen may warn about an unsigned app: choose "More info", then "Run anyway".
3. `NOT-INCLUDED.txt` lists what is left out for licensing reasons: speaker separation is not in this build (see below).

## Build from source (Windows, PowerShell)

Requirements: Node.js 20 or later, and the Windows built-in `tar.exe`. Use `npm.cmd` (PowerShell script execution can stay disabled).

```powershell
npm.cmd install                       # first time only
npm.cmd run fetch:models              # download speech engine + models, verify SHA-256 (see docs/*-provenance.md)
npm.cmd run make:speech               # first time only: generate tests/fixtures/synthetic-speech.wav (see Tests below)
npm.cmd run launch                    # build and start
npm.cmd test                          # typecheck + build + unit tests + smoke test (results in smoke-result.txt)
npm.cmd run package                   # build the portable ZIP in release\
npm.cmd run fetch:models -- --verify-only   # offline hash check of vendor\ files
```

`fetch:models` rejects any download whose SHA-256 differs from the pinned value, deletes it and stops. The CAM++ speaker-embedding model is skipped unless you pass `--include-unresolved` (local use only, see `THIRD_PARTY_NOTICES.md`).

### Tests: what a public clone runs, and what needs generated audio

The repository does not contain any test audio. The fixtures are made with the Windows built-in speech voices, and their redistribution terms have not been verified, so they are generated on your machine instead.

- **Public test suite** (`npm.cmd test`, after `fetch:models` and `make:speech`): typecheck, build, the unit tests, and the end-to-end smoke test of the real Electron app. `make:speech` is required before the smoke test. It writes `tests/fixtures/synthetic-speech.wav` (a short fictional sentence) with `System.Speech`, offline and without a microphone. Without that file, the smoke checks for audio level and local transcription fail. Tests that need the Whisper files skip themselves until `fetch:models` has run.
- **Speaker-separation tests are not part of the public suite.** They need the optional speaker files (`fetch:models -- --include-unresolved`, local use only) and four dialogue WAVs that you generate with `node scripts\make-dialogues.cjs` (also Windows voices). Without them these tests report as skipped.
- **The author's internal suite** has both sets of files. On 2026-12-04 it ran 80 unit tests, all passing, and the smoke test last passed 100 of 100 checks on 2026-11-30, before the final small patch (the patched build has not been re-run through the smoke test).

On the author's machine `make:speech` was re-run on 2026-12-04 and reproduced the original file byte for byte; the Whisper unit tests then passed on it (13.1 s of audio, 0% word error). A different Windows voice set may produce different audio.

## Use

- **Pin Wisp**: click the pin button. Only Wisp stays on screen, always on top. The area around him is click-through, so the app underneath works normally.
- **Hover over Wisp** for meeting controls. The panel opens beside him, moves onto the screen if needed, and closes about 0.6 s after you leave. Hovering never takes typing focus from the other app.
- **Click Wisp**, press **Enter** on him, or press **Ctrl+Alt+B** to open the controls with keyboard focus. **Esc** or clicking elsewhere closes them. Drag Wisp to move him.
- While recording, Wisp wears a red ring and a REC timer even when the panel is hidden. Hiding the panel never stops or restarts the recording.
- **Start recording** / **Stop recording**: with the Simulated input the ghost reads a fictional sample or a pasted synthetic transcript (Source tab). With **Microphone** (after a consent prompt) it records audio in memory and transcribes it on this device with whisper.cpp base.en. Speaker separation with sherpa-onnx is available only in a local source build with the speaker files (not in the portable ZIP).
- **Pinning keeps Wisp in place**: Wisp appears exactly where the ghost was, whether or not the summary is open.
- Tabs: Minutes, Decisions, Actions (with Open task / Accepted / Proposed and "Needs owner"), Echoes (transcript), Source. Count badges show totals. **Copy as Markdown** is the main button once minutes exist.
- Close with the X in the panel (this quits the app).

## Hands-on check for pinned mode (about 5 minutes)

1. Open Notepad with some text. Start BooBrief and click the pin button. Drag Wisp over Notepad.
2. Move the pointer away. Only Wisp is visible. Click, select text and scroll in Notepad where the panel used to be.
3. Type in Notepad, then hover over Wisp. Keep typing: the characters must still land in Notepad.
4. Move from Wisp onto "Start recording" without the panel closing. Click it, speak a fictional sentence, move away. The panel hides, Wisp keeps the red ring.
5. Hover again, press "Stop recording". Minutes appear for the same session.
6. Click Wisp, press Tab through the panel, then Esc. Drag Wisp to the bottom and right screen edges and hover: the panel must stay on screen.

## Privacy

Local-first. Audio is recorded in memory. To transcribe it, BooBrief writes a temporary WAV to a private folder (`%TEMP%\boobrief-stt`) for the local whisper.cpp process and deletes it when transcription finishes, is cancelled or fails. BooBrief also clears that folder every time it starts, so a file left behind by a force-close is normally removed at the next start (this has a unit test but has not been tested with a real forced termination, so it is not a guarantee). The in-memory recording is discarded on Reset, New session or Exit. Nothing is sent over the network. No microphone access happens before you consent. Only record yourself or synthetic speech.

Docs: [requirements](docs/requirements.md) | [design](docs/design.md) | [roadmap](docs/roadmap.md) | [speech provenance](docs/whisper-provenance.md) | [speaker provenance](docs/diarization-provenance.md) | [notices](THIRD_PARTY_NOTICES.md)

License: BooBrief's own code is MIT licensed (`LICENSE`; `LICENSE-BooBrief.txt` in the portable ZIP). Third-party components keep their own licenses, listed in `THIRD_PARTY_NOTICES.md` with texts in `licenses/`.
