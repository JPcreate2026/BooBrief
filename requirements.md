# Kiroween MVP: requirements

Target: feature freeze on December 1, 2026. Windows portable build. Owner-approved scope only: no local LLM, no new integrations, no GPU work, no code signing, no installer, no publishing.

"Before this session" means work already done and documented in `docs/requirements.md` (R1 to R46). "This session" means work Kiro performed on 2026-11-29.

## Already completed before this session
- Widget, states, demo data, rule-based minutes, Markdown copy (R1 to R17).
- Consent-gated microphone capture in memory (R18 to R24).
- Local whisper.cpp transcription with pinned hashes (R25 to R33).
- Local sherpa-onnx diarization, session-only Echo labels, owner threshold 0.8 (R34 to R42).
- Content view of complete sentences for extraction, separate display view (R43 to R46).

## Added this session

### M1 Release foundation
- M1.1 Reproducible Windows setup instructions in README, using `npm.cmd` only.
- M1.2 `npm.cmd run fetch:models` downloads the documented sources, verifies SHA-256 and rejects a mismatched download before use.
- M1.3 THIRD_PARTY_NOTICES.md and `licenses/` cover Electron, Chromium, React, whisper.cpp, Whisper weights, sherpa-onnx, ONNX Runtime and pyannote.
- M1.4 Project license: no owner choice is recorded, so none is applied.
- M1.5 Public files contain no machine-specific paths, private material or real meeting data.

### M2 Dependable recording-to-minutes
- M2.1 "We still need someone to X" is an open task with no owner.
- M2.2 A decision phrased "You have agreed to X" (a known Whisper misrecognition of "We have agreed") is kept.
- M2.3 Whisper output "Boo Brief" is shown as "BooBrief".
- M2.4 Each task has a status: proposed (asked, nobody accepted), open (clear task, nobody assigned) or accepted (committed, or a request someone accepted).
- M2.5 "Needs owner" replaces "Owner not stated" when the task is clear but attribution is missing or uncertain.
- M2.6 Unaccepted requests appear only under "Proposed, not accepted" and are never action items. Declined requests appear nowhere.
- M2.7 Privacy copy says "pseudonymous Echo labels". The summarizer is described as rule-based.
- M2.8 Extraction keeps using the original chronological content view.
- M2.9 Tests cover stable Echo labels, uncertain owners, unaccepted requests, speaker labels in Markdown and transcript alignment without lost words, plus a 10 to 20 minute synthetic recording with time and memory.

### M3 Wisp pinned desktop experience
- M3.1 Pinned and pointer away: only Wisp is visible. No panel, background, border or panel shadow.
- M3.2 Everything except Wisp (and the revealed panel) is click-through for clicks, selection and scrolling.
- M3.3 Hovering over Wisp reveals the controls. Wisp stays anchored; the panel opens above or below, whichever fits, and the window stays on the work area.
- M3.4 The pointer can move from Wisp onto a panel button without the panel collapsing. The panel stays open while it is in use (pointer, focused form field, keyboard). It collapses about 0.6 s after the pointer leaves.
- M3.5 Hover never takes keyboard focus from the app underneath.
- M3.6 Clicking Wisp, pressing Enter on Wisp, or Ctrl+Alt+B opens the controls with focus. Esc or clicking elsewhere returns to hover-only.
- M3.7 Dragging, unpinning and the unpinned widget keep working.
- M3.8 While recording, Wisp shows a red ring and REC timer when collapsed. Hiding or revealing the panel keeps the same session.
- M3.9 First pin shows "Hover over Wisp for meeting controls." once.
- M3.10 Labels "Start recording" and "Stop recording" (the existing "■ Stop" control is the stop action).
- M3.11 As time permits: adaptive ghost size, primary export button, speech-engine-missing state, app icon, count badges, reduced motion, keyboard and contrast checks.

### M4 Package and verify
- M4.1 Portable ZIP from the existing toolchain with README, notices and the models cleared for redistribution.
- M4.2 Unresolved assets are excluded, listed, and their effect explained.
- M4.3 Fresh test, typecheck, build and smoke results, kept separate from historical logs.
- M4.4 Clean-profile launch of the packaged app; hands-on checks listed for anything the tools cannot verify.
