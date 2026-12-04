# Kiroween MVP: tasks

Legend: [x] done and verified by a check Kiro ran, [~] done in code but needs the owner's hands-on check, [ ] not done.
Everything below was performed by Kiro on 2026-11-29 unless marked "before".

## 0. Baseline (before this session)
- [x] R1 to R46 built in earlier phases. Baseline `npm.cmd test` re-run at session start: build, 41 unit tests and the smoke test all passed.

## 1. Spec and release foundation
- [x] 1.1 This spec (requirements, design, tasks, acceptance).
- [x] 1.2 README with reproducible Windows setup (`npm.cmd` only, no PowerShell scripts).
- [x] 1.3 `scripts/fetch-models.cjs`: documented URLs, pinned SHA-256, mismatch rejected and deleted before use (tests/fetch.test.ts). `--verify-only` passes for all vendor files.
- [x] 1.4 THIRD_PARTY_NOTICES.md and `licenses/` (whisper.cpp, Whisper weights, sherpa-onnx, ONNX Runtime, pyannote, React). Electron `LICENSE` and Chromium `LICENSES.chromium.html` ship in the ZIP.
- [x] 1.5 Project license: none recorded, so none applied (owner decision).
- [x] 1.6 Public-file review: removed the one machine path from docs/whisper-provenance.md. README keeps no machine paths. `.kiro/steering` keeps its project-root path (workspace rule, not shipped). No real meeting data found; samples and fixtures are fictional.

## 2. Recording-to-minutes
- [x] 2.1 "We still need someone to ..." becomes an open task (Haunted Bakery "decorate the bakery" now captured).
- [x] 2.2 "You have agreed ..." kept as a decision.
- [x] 2.3 "Boo Brief" becomes BooBrief in Whisper text.
- [x] 2.4 Statuses proposed / open / accepted; "Needs owner" in UI and Markdown; proposals listed separately.
- [x] 2.5 Reviewer fixes: duplicate task keeps the owner, small-talk requests ignored, "No worries" accepted, the asker's own follow-up does not settle a request.
- [x] 2.6 "pseudonymous Echo labels" wording; summarizer called rule-based.
- [x] 2.7 Tests: stable Echo labels, uncertain owner, unaccepted and declined requests, Markdown speaker labels, alignment without lost words, 15-minute synthetic pipeline (tests/tasks.test.ts).
- [x] 2.8 Real Whisper + diarization on a 12.4-minute synthetic WAV (scripts/bench-long.cjs): 51.4 s total, 14.5x real time, peak 528 MB in the speech subprocesses, 1497 of 1497 words in both views, temp files deleted.
- [x] 2.9 Packaged build with synthetic speech through a fake audio device (no real microphone): exact transcript, 1 decision (paint the kitchen purple), 1 open task (Buy paint, due Friday, no owner), Unlabeled lines (packaged regression 25/25, release-verify/RELEASE-CANDIDATE.md). A real-voice acceptance test is not claimed in this record.

## 3. Wisp pinned mode
- [x] 3.1 PinController with placement, zones, focus and drag rules (tests/wisp.test.ts, 12 tests).
- [x] 3.2 Renderer: Wisp-only view, hover reveal, 600 ms collapse, engage by click / Enter / Ctrl+Alt+B, Esc, first-pin hint, recording ring and REC chip.
- [x] 3.3 Smoke: pin, Wisp-only DOM, hint, click-through state, hover reveal without focus, record while pinned, hide, indicator, reveal, stop, same-session minutes, keyboard engage, engaged stays open, blur collapses, unpin restores the card.
- [x] 3.4 Native click-through in the former panel area: a click placed the caret (line 161 -> 149), a drag selected 25 characters, and 5 wheel notches scrolled (first visible line 120 -> 105). Real Windows input, attended run 20261129-102656, packaged build A4D1F171, disposable editor (release-verify/wisptest3-result.txt).
- [x] 3.5 Typing while hovering Wisp: controls visible, editor kept focus, editor ended with AAABBB (same run).
- [x] 3.6 Screen-edge placement: on RC2, Wisp dragged to the bottom-right corner stayed inside the 2560x1392 work area and its panel opened on screen (primary monitor only).
- [x] 3.7 Extras: adaptive ghost size, primary Copy as Markdown, speech-engine-missing notice, window icon from the ghost art, tab count badges, reduced motion for all animation, focus outlines on all controls.
- [x] 3.10 RC2 native pinned checks (run 20261129-112146-2099): typing while hovering, click/select/scroll through the hidden panel, Wisp to button, Tab, Escape, Ctrl+Alt+B, bottom-right placement, pin with Summary open (0 px). 12/12 pass (release-verify/wisptest4-result.txt).
- [ ] 3.8 Exe file icon (needs a resource-editing tool: owner decision).
- [x] 3.9 Wisp anchor when pinning. Measured on build A4D1F171: dy=-26 px (summary closed) and +22 px (summary open), because pin() assumed the ghost centre sat 150 px below the window top. Fixed: the renderer sends the measured ghost centre (validated by parseGhostPoint) and unpin restores from the same offset. Packaged RC: dx=0 dy=0 for pin and unpin, summary open and closed (release-verify/rc-check-result.txt). Unit tests added.

## 5. Release fixes (2026-11-29, afternoon)
- [x] 5.1 Footer and Markdown header: with no Echo they now say every line is Unlabeled and no owners are assigned (speakerNote in markdown.ts; unit test; packaged RC check).
- [x] 5.2 "Test error state" renders only with `?test` (smoke loads with it; packaged app does not). Smoke still exercises the error state; packaged RC check confirms the button is absent.
- [x] 5.3 Packaged temp-audio cleanup: %TEMP%\boobrief-stt empty after every packaged transcription run (0 files before and after).
- [x] 5.4 No microphone: getUserMedia NotFoundError now shows "No microphone found. Connect one, or switch Input to Simulated." instead of only "Something went bump" (micErrorText; unit test). Verified in the packaged app by making getUserMedia fail in the page (simulation, not a machine without a microphone).
- [x] 5.5 ONNX Runtime notice checked against Microsoft's NuGet license pages for 1.28.0 and 1.29.0 (identical text). The shipped 1.28.2 build is not published on NuGet/PyPI; ThirdPartyNotices.txt for it is not available.
- [x] 5.6 README states the portable build's Unlabeled speakers; local transcription and rule-based minutes unchanged.
- [x] 5.8 Portable ZIP leaves out the unused speaker-separation runtime (sherpa-onnx, ONNX Runtime, pyannote); `--with-speaker-runtime` keeps it for local builds. Staged build 321912CE...6EC5: 75/75 unit, 18/18 portable, 25/25 packaged regression, 11/12 removal checks (Source-tab wording not yet verified).
- [x] 5.9 Final candidate 2600E499...67A3 with MIT LICENSE (LICENSE-BooBrief.txt in the ZIP), speaker runtime omitted: 75/75 unit, smoke passed, 15/15 license/runtime/Source-tab checks, packaged regression passed for the final build; two process-count checks confounded by a leftover test instance and pending a clean rerun (release-verify/RELEASE-CANDIDATE.md).
- [x] 5.10 Steering: machine path replaced with "the repository root"; public file set rescanned (79 files, 0 findings).
- [x] 5.11 (2026-11-30) Pinned consent: in Wisp's short panel the consent dialog did not fit and the click on "Allow for this session" fell through to the app behind. The panel now grows while the dialog is open and returns to its compact size after. Smoke: Summary closed, both buttons fully visible without scrolling, the pointer on each button is in the panel zone, Not now / Allow / back to Simulated give the right permission state, compact height restored (100/100). Packaged build of 2026-11-30 (earlier archive): 31/31 with Summary closed and open (release-verify/RELEASE-CANDIDATE.md).
- [x] 5.7 Rollback copy of the previous verified ZIP: release-rollback/BooBrief-0.1.0-win-x64-portable-A4D1F171.zip (hash re-checked).

## 4. Package and verify
- [x] 4.1 `npm.cmd run package` builds `release/BooBrief-0.1.0-win-x64-portable.zip` (about 282.5 MiB). The accepted archive, the documentation-revised candidate, is 296,215,646 bytes.
- [x] 4.2 CAM++ model excluded and listed in NOT-INCLUDED.txt and THIRD_PARTY_NOTICES.md.
- [x] 4.3 `scripts/check-portable.cjs`: contents, launch with a fresh profile folder, idle memory (about 342 to 374 MB across 4 processes), clean exit.
- [ ] 4.4 Clean Windows user profile or VM, with and without a microphone (not available to Kiro).

## Acceptance checks
| Check | How | Result |
|-------|-----|--------|
| Typecheck, build, unit, smoke | `node scripts/final-run.cjs` (runs `npm.cmd test` once) | Pass on 2026-11-29: 70/70 unit, 87/87 smoke (final-run.txt) |
| Fetch rejects bad hash | tests/fetch.test.ts | Pass |
| Long recording | `node scripts/bench-long.cjs 12` | Pass (bench-long-result.txt) |
| Portable launch | `node scripts/check-portable.cjs` | Pass (portable-check.txt) |
| Pinned mode on a real desktop | release-verify/wisptest3-result.txt (typing while hovering, click/select/scroll through hidden panel) | Pass on A4D1F171; remaining pinned checks pending (wisptest4) |
| Release candidate RC2 | release-verify/RELEASE-CANDIDATE.md | BB9CF445...8C1A: 75/75 unit, smoke ALL PASSED, 25/25 packaged checks |
