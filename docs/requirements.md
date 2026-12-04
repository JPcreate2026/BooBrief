# BooBrief Requirements

BooBrief is a friendly desktop ghost that turns conversations into meeting minutes, decisions and action items with speakers shown only as session-only pseudonyms ("Echoes").

## Phase 1 (prototype, simulated)

| ID | Requirement | Status |
|----|-------------|--------|
| R1 | Small, floating, frameless, draggable ghost widget | Done |
| R2 | Optional always-on-top toggle | Done |
| R3 | Animated ghost: float, blink, sway, click reaction ("BOO!") | Done |
| R4 | States: idle, listening, processing, completed, error | Done |
| R5 | Start/stop recording controls (simulated, no microphone) | Done |
| R6 | Visible recording indicator with timer | Done |
| R7 | Expandable summary panel: minutes, decisions, actions, transcript | Done |
| R8 | Fictional sample data with pseudonymous Echo speakers | Done |
| R9 | Clearly labeled demo mode | Done |
| R10 | Exit control that quits the app and all its processes | Done |

## Phase 1.5 (text to minutes, rule-based)
| ID | Requirement | Status |
|----|-------------|--------|
| R11 | Four fictional sample transcripts, selectable in the Source tab | Done |
| R12 | Paste a synthetic transcript (`Speaker X: text`, optional `[mm:ss]`), max 20,000 chars | Done |
| R13 | Speaker tags map to Echo N by first appearance; tags are discarded. Untagged text is "Unlabeled" | Done |
| R14 | Keyword rules extract decisions, action items, owners and due dates | Done |
| R15 | No invention: missing owner shows "Owner not stated", missing date "No date stated"; hedged or questioned statements are skipped | Done |
| R16 | Copy as Markdown to clipboard | Done |
| R17 | UI and export label output as rule-based, synthetic input | Done |
## Phase 2 (local microphone capture)
| ID | Requirement | Status |
|----|-------------|--------|
| R18 | Input toggle: Simulated (default) or Microphone. Simulated demo unchanged | Done |
| R19 | Explicit consent dialog before any mic access; declining keeps Simulated. Consent lasts until switching back or exit | Done |
| R20 | Mic status (off, asking, live, released, blocked, error), MIC LIVE indicator, timer, live audio-level meter | Done |
| R21 | The recording is kept in memory (MediaRecorder chunks to Blob), with playback and Discard, and never sent anywhere. Only the temporary WAV for local transcription touches disk (see R31) | Done |
| R22 | Mic released on Stop, Reset, New session, error, device unplug, window unload and Exit | Done |
| R23 | Main process grants only `media` with audio-only, app main frame, after consent. Camera and all other permissions denied | Done |
| R24 | Simulated input is not real audio: UI, badge and Markdown say the transcript and minutes are simulated from the Source tab. (Microphone input is transcribed locally by whisper.cpp, see the Phase 3 items.) | Done |
## Phase 3 (local speech-to-text)
| ID | Requirement | Status |
|----|-------------|--------|
| R25 | Microphone recordings are transcribed on this device with whisper.cpp base.en after Stop (default when available) | Done |
| R26 | WebM/Opus is converted to 16 kHz mono PCM16 WAV in the renderer with Web Audio (no ffmpeg) | Done |
| R27 | Segments keep Whisper's real timestamps. No speaker is assigned (shown as "Unlabeled"), so no owners are invented | Done |
| R28 | Real transcript feeds the existing rule-based minutes, decisions and actions | Done |
| R29 | Visible progress (converting, transcribing %) and Cancel; cancel discards the session | Done |
| R30 | Silence returns "No speech detected" (checked in renderer and main, since Whisper invents words on silence). Empty or undecodable recordings show an error | Done |
| R31 | Temp WAV/JSON only in a private temp folder, deleted after every run, on cancel, error, timeout, startup and quit. Subprocess killed on cancel, timeout and quit | Done |
| R32 | Engine and model hashes verified before use. If missing or changed, Local Whisper is disabled with a reason and simulated modes still work | Done |
| R33 | UI, badge and Markdown distinguish local Whisper transcripts from simulated input | Done |
## Phase 4 (local speaker diarization)
Source-build only. The portable ZIP leaves the speaker-separation runtime and model out (redistribution not cleared), so microphone recordings there are Unlabeled with no owners. Do not describe R34 to R46 as available in the distributed build.
| ID | Requirement | Status |
|----|-------------|--------|
| R34 | sherpa-onnx diarizes the same temporary WAV that Whisper used, then the file is deleted | Done |
| R35 | Whisper token timestamps (`-ojf`) are validated and joined into words. Invalid timing falls back to segment level | Done |
| R36 | Words are attributed by overlap with speaker turns. Overlap, unclear and uncovered speech stays Unlabeled. Reliability is a heuristic, not a calibrated confidence | Done |
| R37 | Minimum durations apply to speaker turns (0.3 s) and to each speaker's total speech (2 s), never to single words | Done |
| R38 | Cluster tags map to Echo N per session by first appearance. No embeddings or cross-session identities are kept | Done |
| R39 | Action owners need a commitment in the text and line attribution >= 0.8. Accepted requests need both speakers reliable, otherwise "Owner not stated" | Done |
| R40 | Speakers setting: Auto (default), 1-6, or Do not separate | Done |
| R41 | Diarization unavailable, failed or timed out: transcript kept, all lines Unlabeled, reason shown. Cancel kills whichever process is running | Done |
| R42 | Accurate wording: "session-only pseudonyms" instead of "anonymous"; no "0 Echoes" summary | Done |
## Phase 4.1 (transcript integrity)
| ID | Requirement | Status |
|----|-------------|--------|
| R43 | Extraction runs on a content view: the chronological Whisper words rebuilt into complete sentences, never split by speaker | Done |
| R44 | Speaker split lines are a display view only (Echoes tab, export) | Done |
| R45 | Each sentence gets its dominant speaker afterwards. Owners still need attribution >= 0.8, otherwise "Owner not stated" | Done |
| R46 | Decisions, actions and deadlines are identical with diarization on, off, uncertain, unavailable or failed | Done |
## Kiroween MVP
Requirements M1 to M4 live in `.kiro/specs/kiroween-mvp/requirements.md` (pinned Wisp mode, task statuses, release foundation, portable build).

## Non-functional

- Windows-first. Electron + React + TypeScript, minimal dependencies.
- Local-first: the app makes no network requests at runtime, no telemetry, no remote content. Only the setup script `fetch:models` downloads files, with pinned SHA-256 hashes.
- Electron hardening: context isolation, sandbox, no renderer Node, narrow IPC, CSP, device permissions denied.
- Speakers are only ever shown as Echo N, a pseudonym valid for one session. No names, voiceprints or cross-session identities are stored or inferred. Transcript content can still identify people, so Echo labels are not anonymization.
