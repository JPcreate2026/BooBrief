# BooBrief Design

## Layout

```
electron/main.ts      Main process: frameless transparent window, IPC handlers, security policy
electron/preload.ts   Exposes window.boo (11 fixed methods) via contextBridge
src/App.tsx           UI state machine, controls, summary panel
src/components/Ghost.tsx  SVG ghost, one visual per state (CSS animations in styles.css)
src/services/interfaces.ts  AudioRecorder, Transcriber, Diarizer, Summarizer contracts
src/services/simulated.ts   Simulated recorder + createTextServices(text, title)
src/services/transcriptParser.ts  Text -> speaker turns (timestamps kept only if present)
src/services/ruleBased.ts   Rule-based Diarizer (tag -> Echo N) and Summarizer (keyword rules)
src/services/markdown.ts    MeetingResult -> Markdown (optional audio note)
src/services/microphone.ts  Phase 2 AudioRecorder: getUserMedia + AnalyserNode level + in-memory MediaRecorder
electron/security.ts        Device permission policy (audio-only, app frame, consent-gated)
electron/whisperRunner.ts   Phase 3: integrity check, temp files, whisper-cli subprocess, progress, cancel, STT IPC
electron/align.ts           Phase 4: token->word validation, word/turn alignment heuristics, sherpa output parsing
src/services/wavEncode.ts   PCM16 WAV encoder and voiced-audio measure (pure, unit tested)
src/services/whisper.ts     Transcriber: Blob -> 16 kHz WAV -> boo:transcribe -> RawSegment[]
scripts/make-speech.cjs     Builds tests/fixtures/synthetic-speech.wav with Windows System.Speech
src/data/samples.ts         Fictional transcripts
tests/pipeline.test.ts      Unit/regression tests (node:test, no new dependencies)
src/services/pipeline.ts    capture -> transcribe -> assign Echoes -> summarize

scripts/smoke.cjs     Automated end-to-end + security smoke test
```

## State flow

`idle -> listening -> processing -> completed`. Any step can go to `error`. `completed` and `error` can reset or start a new session.

## Pipeline contract

`processCapture(services, capture)` runs the four services in order. Later phases swap
`createSimulatedServices()` for real local implementations without changing the UI.
Audio and model work should run in the main process (or a utility process) and reach the renderer only through new, narrowly typed IPC channels.

## Rule-based extraction (temporary)
- Decision: sentence with "we agreed/decided", "let's go with", "decision is", "approved", or a bare "Agreed." followed by a statement.
- Action: "I will / I'll / I'm going to ..." (owner = speaker), "we need to / we should ..." (no owner), or "Can you X?" answered "Sure/Yes/OK" by another speaker (owner = replier).
- Due date only from "by/before/until/due" + day, date or relative phrase. Otherwise null.
- Questions and sentences with if/maybe/might/probably/perhaps are skipped. Summary lists counts, the opening line and quoted risk/issue sentences only.
- Replace by swapping `diarizer`/`summarizer` in `createTextServices`. `MeetingMinutes.method` records the source.
## Microphone capture (Phase 2)
- Mic mode passes `createMicrophoneRecorder()` to `createTextServices`, so the pipeline is unchanged. `AudioCapture` now carries `source`, `audio` (Blob), `mimeType`, `bytes`.
- Transcriber is still the text stand-in. Phase 3 replaces it with a local speech-to-text that reads `capture.audio`.
- Consent: renderer dialog -> `boo:set-mic-consent(true)` -> main enables the policy. Switching to Simulated sends `false`.
- Cleanup: `recorder.dispose()` stops tracks, closes the AudioContext and drops chunks. The object URL is revoked on Discard, Reset and New session.
## Local transcription (Phase 3)
- Renderer decodes the recording (`decodeAudioData`), resamples with `OfflineAudioContext(1, n, 16000)`, encodes PCM16 WAV and sends the bytes over `boo:transcribe` (max 60 min).
- Main writes `<uuid>.wav` to `%TEMP%\boobrief-stt`, runs `whisper-cli.exe -m base.en -l en -np -pp -sns -oj` with no shell and fixed arguments, streams `progress = N%` as `boo:stt-progress`, reads the JSON and deletes both files.
- Mic + Whisper uses `{ microphone recorder, whisper transcriber, rule-based diarizer, rule-based summarizer }`. Phase 4 swaps the diarizer.
- Measured on the dev machine (AVX-512 CPU): 13.1 s of synthetic speech in 0.76 s, about 17x real time, 0% WER. Stop-to-minutes in the app: about 0.9 s for 14.5 s of audio.
## Speaker diarization (Phase 4)
Not part of the portable ZIP (see Kiroween MVP below); the measurements here come from a source build with the speaker files.
- Pipeline in main: write WAV -> `whisper-cli -ojf` (token times) -> `sherpa-onnx-offline-speaker-diarization` (Auto: `--clustering.cluster-threshold=0.5`, or `--clustering.num-clusters=N`; `--min-duration-on=0.3 --min-duration-off=0.5`) -> align -> delete WAV/JSON.
- Alignment (`electron/align.ts`): a word goes to a speaker when at least 50% of its first 700 ms lies in that speaker's turns and it leads the next speaker by at least 20%. Speakers with under 2 s of total speech are ignored. Uncovered words may join only the segment's dominant speaker (nearest turn within 700 ms and clearly nearer than any other speaker, or the same speaker on both sides). Overlap words are never filled. Lines split only where two different attributed speakers meet; ambiguous words between them become their own Unlabeled line. A line gets a speaker only if at least 50% of its word time is attributed. Its `attribution` is the duration-weighted share: a heuristic, not a probability.
- Renderer: segments carry `speaker` (cluster tag) and `attribution`. The existing rule-based diarizer maps tags to Echo N for this session only. The summarizer uses an Echo as owner only if attribution >= 0.8.
- Measured on synthetic two-voice dialogues (Windows David and Zira voices), dev machine: diarization RTF ~0.04 (about 25x real time). Attributed speech was 100% correct in all three dialogues; 16-36% of word time stayed Unlabeled (more for very short replies); action owners 4 correct, 0 wrong, 1 left unassigned.
## Transcript integrity (Phase 4.1)
- `alignSegments` returns two views from the same attributed words: `lines` (split where attributed speakers change, for display) and `sentences` (`buildSentences`: words re-joined in time order and cut only at `.`, `!` or `?`).
- A sentence's speaker is the one with the most attributed word time, if that speaker covers at least 50% of it. `attribution` is that speaker's duration-weighted heuristic share. Owners still need at least 0.8.
- The `Transcriber` may return `{ lines, content }`. `processCapture` maps both through one `assignEchoes` call (same Echo numbers) and gives `content` to the summarizer. Text input returns one list, used for both.
- The Phase 5 summarizer should consume `content` (chronological sentences with optional Echo and attribution) the same way.
- Haunted Bakery regression (owner's script, synthetic voices): 2 of 2 decisions, 3 of 4 actions, all 3 deadlines kept; owners 1 correct, 0 wrong, 2 left unassigned (attribution below 0.8). Results are identical with diarization off or unavailable. The missed "We still need someone to decorate the bakery" is a rule limitation: the text baseline misses it too.
## Security

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`.
- IPC: 10 channels (`boo:transcribe` also takes `{ diarize, speakers }` validated in main; progress events carry a phase; `boo:stt-status`, `boo:transcribe` (WAV bytes only), `boo:transcribe-cancel`, plus progress events main -> renderer; `boo:set-mic-consent` toggles the mic policy; ``boo:copy-text`` writes a string of at most 100,000 chars to the clipboard), each validates argument types and checks that the sender is the app's main frame.
- Navigation and `window.open` are blocked. Only the bundled `index.html` is loaded.
- CSP: `default-src 'none'`, scripts from self only, `connect-src 'none'`.
- Permissions: only microphone audio for the app window after consent (`electron/security.ts`). Everything else is denied.
- CSP adds `media-src blob:` for in-memory playback only.
- Single-instance lock. Closing the window or Exit quits the app.

## Kiroween MVP
Pinned Wisp mode (`electron/pinned.ts`), task statuses, release and packaging scripts: see `.kiro/specs/kiroween-mvp/design.md`. IPC grew by `boo:pin-panel-rect`, `boo:pin-engage`, `boo:drag-end` and four main-to-renderer events, all sender-checked.
- Pin anchor: `boo:set-always-on-top` also takes the ghost's measured centre (window px, validated by `parseGhostPoint`). Wisp is anchored there and unpin restores the card from the same offset, so the summary-open layout no longer makes Wisp jump.
- Speaker note: `speakerNote()` (markdown.ts) words the footer and Markdown header. Without any Echo it says every line is Unlabeled and no owners are assigned.
- Portable ZIP: `package-portable.cjs` omits the speaker-separation runtime by default (it cannot run without the excluded CAM++ model); `--with-speaker-runtime` includes it. The runner then reports "Speaker separation is not included in this build."
- Test-only controls ("Test error state") render only when `index.html` is loaded with `?test` (the smoke test does this). The packaged app loads it without a query.
## Window
Pinned mode uses a Wisp-sized transparent window plus room for the panel (see the spec). Unpinned:

380x380 collapsed, 720 tall when expanded and clamped to the work area. Drag is pointer-based: the renderer sends deltas and main moves the window, so a click without movement triggers the BOO reaction.
