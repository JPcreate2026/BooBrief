# Built with Kiro

BooBrief by JP Create. Wisp, the ghost who sits on your desktop during meetings, is a he/him.

This page describes how Kiro was used on BooBrief, using only what the project records show. Figures come from the project's own test logs and task records. Where the records say nothing, this page says nothing.

## Which Kiro features were used

| Feature | Used? | Notes |
|---|---|---|
| Kiro IDE (agent chat on Windows) | Yes | Main development environment |
| Specs (requirements, design, tasks) | Yes | `.kiro/specs/kiroween-mvp/` |
| Steering | Yes | `.kiro/steering/boobrief.md`, `inclusion: always` |
| Kiro IDE Workflows, multi-agent (multi-step runs started from the IDE, each step run by one of Kiro's built-in agent roles such as planner, coder and reviewer) | Yes | Release workflows with parallel streams (the first two had 6 and 9 steps; a third handled final promotion), plus read-only investigations. Details below |
| Parallel execution and delegation | Yes | Independent streams (product, security, submission, video, distribution, Git, Kiro evidence) ran at the same time, and a final step merged their reports |
| Custom agents (agents you define yourself) | No | None are defined in `.kiro/`. The workflows above ran Kiro's built-in agent roles. That is a different thing, so this row stays "No" |
| Agent hooks | No | `.kiro/hooks/` does not exist. A typecheck-reminder hook was considered and deferred (see below) |
| MCP servers, powers | No | |
| Kiro Crew, Kiro CLI, Kiro Web | No | BooBrief is a desktop app, not a Kiro Crew project |
| Property-based testing | No | Tests are example-based unit tests plus an end-to-end smoke test |

The "specialist roles" below are named streams inside Kiro IDE Workflows (product, security, submission, video, distribution, Git, Kiro evidence, hook review). Each stream is a task given to a built-in agent role. They are not custom agent definitions, and they are not Kiro Crew.

## Spec-driven development

`.kiro/specs/kiroween-mvp/` holds `requirements.md`, `design.md` and `tasks.md`. Requirements are written as checkable statements. Two examples: M3.5 "Hover never takes keyboard focus from the app underneath" and M3.3 "Wisp stays anchored".

`tasks.md` uses three states: done and verified by a check run during Kiro-assisted development, done in code but needing the owner's hands-on check, and not done. Open items stay visibly open (for example 4.4, a clean Windows profile or VM test, and 3.8, the exe file icon).

Effect: each requirement turned into a measurement on the real package. That is how the pin bug below was found.

Limit: the first 46 requirements (R1 to R46) were built in earlier phases before this spec session. The records do not separate how much of that work was spec-driven and how much was conversational coding.

## Steering and architectural constraints

`.kiro/steering/boobrief.md` is loaded in every session. It fixes:

- Electron security settings: context isolation, sandbox, no Node integration, CSP, no remote content, blocked navigation, permissions denied unless a phase approves one.
- IPC: narrow typed channels, arguments and sender validated in the main process, no raw `ipcRenderer` in the renderer.
- Privacy: local-first, no telemetry, no network calls with meeting data, speakers shown only as "Echo N".
- Process: ask before adding a dependency, `npm.cmd` on Windows, new capabilities behind the interfaces in `src/services/interfaces.ts`, demo data labeled fictional.

Effect: dependencies, microphone use, desktop control and publishing each waited for an explicit owner decision. The runtime dependencies are `react` and `react-dom` only.

## Security-focused development

- The smoke test of the real Electron app checks, among others: renderer has no Node access, preload exposes only the `boo` API, a CSP meta tag is present, no remote requests were attempted, no renderer errors.
- Microphone behaviour is tested: denied before consent, declining keeps the simulated input, the microphone is released after stop, error or cancel. The automated microphone checks used a synthetic audio stream through a fake device. A separate owner-attended acceptance test with a real microphone took place on 2026-12-04 (see "Owner acceptance test and known limitations"). Its results are owner-reported, and cancellation, forced-kill, early-consent timing, clean-PC and hardware cases were not verified.
- Temporary audio is deleted after each transcription. This was checked on the earlier packaged build and by unit tests (normal finish, cancel, and a startup sweep of leftovers). A real forced kill has not been tested. On 2026-12-04 the owner also reported checking by hand that the temp folder was empty after a successful transcription and after shutdown.
- A read-only security and privacy review (2026-12-04) covered credentials, local paths in public files, ignore rules, the third-party license inventory, privacy claims against code, Electron controls and IPC.
- Speech model downloads are pinned by SHA-256, and a mismatch is rejected and deleted before use (`tests/fetch.test.ts`).

## Iterative debugging: measure, fix, re-measure

| Problem | Cause | Result after fix |
|---|---|---|
| Wisp jumped 26 px up (Summary closed) and 22 px down (open) when pinned, against M3.3 | Hard-coded 150 px ghost offset in the pinning code | 0 px on the packaged build, plus real mouse and keyboard checks on a Windows desktop (12/12) |
| With Wisp pinned, the microphone consent dialog did not fit the short panel. The click on "Allow for this session" fell through to the app behind | Panel too short for the dialog | Panel grows while the dialog is open. Packaged build 31/31, Summary closed and open |
| Footer promised speaker labels the portable build cannot produce | Copy written for the source build | Footer and Markdown header now say every line is Unlabeled and no owners are assigned |
| "Test error state" button visible to users | Test hook always rendered | Shown only in the test harness, absent in the packaged app |
| Missing microphone showed only "Something went bump" | Generic error text | Now says "No microphone found. Connect one, or switch Input to Simulated." (verified by simulating the browser error, not on a machine without a microphone) |
| Summarizer edge cases found in review | Rule-based logic | Fixes for duplicate tasks keeping the owner, small talk ignored, "No worries" accepted, and the asker's own follow-up not settling a request. Unit tests added |

## Automated testing (measured)

| Result | Date | Source |
|---|---|---|
| 75/75 unit tests, 0 fail | 2026-11-30, 16:35 PT | Full `npm.cmd test` log (typecheck, build, unit, smoke) in the private release records |
| 100/100 smoke checks, ALL PASSED, 0 FAIL | 2026-11-30, 16:35 PT | Smoke result file from the same run. The PASS lines were counted: 100 PASS, 0 FAIL |
| 31/31 packaged pinned-consent checks | 2026-11-30, 16:31 PT | Packaged-build check record |
| 80/80 unit tests, 0 fail (75 existing plus 5 static guards for the final small patch) | 2026-12-04 | Unit run after the patch. The Electron smoke test was not re-run on the patched build |
| Earlier run: 70/70 unit, 87/87 smoke | 2026-11-29 | `tasks.md` acceptance table |
| 12.4-minute synthetic recording: 51.4 s total, 14.5x real time, 1497 of 1497 words kept | 2026-11-29 | `tasks.md` 2.8 |

The unit tests live in 10 files in `tests/`: diarize, fetch, integrity, mic, pipeline, release-patch, security, tasks, whisper and wisp. They are example-based; `release-patch` holds static source checks that stop five late corrections from being reverted. Audio fixtures are not in the repository: the public suite generates one with `npm.cmd run make:speech`, and the speaker-separation tests skip without optional local files (see the README). BooBrief has no property-based tests, and none are claimed here. The smoke test and the tests that drive the real package are integration checks.

Real-input checks (typing while hovering Wisp, click, select and scroll through the hidden panel, keyboard access, screen-edge placement) ran only in short attended windows with the owner's permission, against a disposable test editor.

## Owner acceptance test and known limitations

On 2026-12-04 the owner ran a manual acceptance test of the final portable build (the documentation-revised candidate) on one Windows PC, with a real microphone. These results are owner-reported. No agent observed or ran the test, and they are observations on that one computer, not benchmarks. This is separate from the automated tests above, which ran earlier.

Reported as passing: ZIP size and SHA-256 check, extraction and launch, simulated input as the default, the consent dialog (Not now and Allow), real microphone capture with local whisper.cpp base.en transcription, correct decision and action-item extraction, Markdown export, pinned mode (always on top, typing focus, click-through, hover controls, Ctrl+Alt+B), microphone release, an empty temporary-audio folder after a successful transcription and after normal shutdown, no leftover processes after shutdown, microphone-failure detection without invented notes, and recovery after reconnecting the microphone. A 10-second recording transcribed in 0.8 s.

Not verified: cancellation during transcription and its cleanup, cleanup after a real forced kill, consent given immediately after launch, a clean-PC install, and minimum hardware. The automated smoke test was not re-run on the patched build. 80 unit tests passed on 2026-12-04.

Observed, with no root cause established:
- On a second launch, a console showed Chromium cache messages ("Unable to move the cache: Access is denied (0x5)", "Unable to create cache", "GPU Cache Creation failed: -2"). The second launch showed no extra Wisp, and the first instance kept running and stayed responsive.
- After a microphone was disconnected, the error message was generic ("Eek! Something went bump...") and did not give the reason. The empty error-state footer still mentions Echo labels, although the real-microphone build has no speaker separation. Both are cosmetic and are in the post-release backlog.
- The in-app consent text says audio "is not saved" and states next-start cleanup after a force-close as certain. Read it together with the README Privacy section: a temporary copy is written during transcription, and cleanup after a forced termination is unverified.

The portable build is unsigned (SmartScreen may warn), targets Windows 10 and 11 x64, makes rule-based minutes (not AI), and has no speaker separation.

## Multi-agent workflow coordination and release readiness

The final release pass ran as two Kiro IDE Workflows with built-in agent roles. The first had 6 steps: a setup step, four parallel streams (product readiness, security and privacy, submission materials, video) and an aggregation step that wrote one dashboard. The second had 9 steps: Git and publication first, then five parallel streams (distribution, Kiro evidence, hook and testing review, positioning, video selection), then competition materials, the public file inventory and a final handoff. Each stream wrote a report with PASS, FAIL or UNVERIFIED per check. Reports mark what could not be checked as UNVERIFIED instead of assuming a pass.

What the parallel streams produced, from the run records:

- A distribution stream inspected all 120 entries of the portable ZIP (no nested archives, no speaker-separation components, only whisper.cpp and the model as bundled binaries) and re-confirmed the SHA-256.
- A Git stream found that Git is not installed in the build account, and built a reviewed 80-file staging folder for a browser upload instead. A later check showed every staged file hash equal to its original.
- A submission stream found an extra paragraph in `LICENSE` that stops GitHub from recognizing the MIT license, and removed it.
- A positioning stream compared public text with the shipped build and corrected claims about speaker identification and microphone footage.
- Two streams disagreed about the demo video. One recommended an older cut. Another found, from the build scripts, that it uses a Windows synthetic voice, which the owner had ruled out. The coordinator checked the source records and chose a different cut.
- A test and defect pass on 2026-12-04 reran typecheck and the 75 unit tests (75/75 pass, including real whisper.cpp runs) and read the main code paths. It found no blocking defect and one wording error: some in-app text said audio is never saved, while a temporary WAV is written during transcription and then deleted. The same pass found four smaller issues: microphone consent given within the first moments after launch could default to simulated text, a second launch could clear the first instance's temporary folder, pinned mode hid the reason for an error, and a package description mentioned speaker labels. After the owner approved one consolidated patch, all five were corrected in a single candidate build with five new static guard tests. The owner then ran a manual acceptance test of the documentation-revised candidate on 2026-12-04 and approved it (see the next section).

A read-only investigation workflow independently re-derived the portable ZIP's identity. It recalculated the SHA-256, found that an earlier handoff had quoted the hash of a superseded build (a stale log read while the ZIP was rebuilt), and confirmed that all 114 files in the ZIP matched the staging folder and the pinned vendor hashes. The handoff was corrected before release.

## Independent review and acceptance gates

- The `tasks.md` legend separates "verified by a check run during Kiro-assisted development" from "needs the owner's hands-on check".
- Review streams read evidence rather than trusting the previous report. A stale hash was caught this way.
- Two process-count checks on one earlier candidate were marked not valid because a leftover test instance confounded them, and they were rerun instead of counted.
- A result file from a delayed queued launch was kept but explicitly not counted.
- The release gate was `npm.cmd test` (typecheck, build, unit, smoke) plus packaged-ZIP checks. Unresolved redistribution rights (the CAM++ speaker model) were treated as a gate: the component was excluded.

## Resource-efficiency decisions

- The speaker-separation runtime (sherpa-onnx, ONNX Runtime, pyannote) could not run in the shipped configuration and had unresolved redistribution questions. It was removed from the portable ZIP, which is 296,215,646 bytes (about 282.5 MiB) in the accepted archive (the documentation-revised candidate), and kept for source builds behind a flag.
- The review passes reused existing, dated test evidence instead of rerunning suites where nothing relevant had changed. After the final small patch the unit tests were rerun, and the Electron smoke test was deliberately not run by an agent because it overwrites the clipboard.
- A Kiro hook (a reminder to run typecheck on save of `src/**`) was reviewed and deferred. `npm.cmd test` already covers typecheck, the hook format could not be verified, and it could not be tested safely without desktop control. `.kiro/` was left untouched. If a hook is added later, the owner updates this page.

## AI assistance and development process

BooBrief was developed using Kiro, leveraging spec-driven development, steering documents, coordinated agents and Kiro Workflows.

ChatGPT was also used as an advisory and creative planning assistant, supporting product ideation, development planning, prompt refinement, troubleshooting, acceptance-test guidance, creative direction and submission documentation. Kiro served as the primary software implementation environment, with human oversight, testing and approval throughout development.

## Human oversight and approval boundaries

Each of these waited for the owner: adding dependencies, microphone use (the app asks for consent, and the agent never used the owner's microphone; microphone-path checks used synthetic speech through a fake audio device), desktop control, choosing the project license, and publishing. The owner chose MIT. The real-microphone acceptance test of the final build was run by the owner, not by an agent.

## Lessons learned compared with unstructured AI coding

- A spec gives every session the same definition of done. Later sessions resumed from `tasks.md` instead of re-deriving state from code.
- Steering stopped rule drift. The assistant asked before the actions the rules name.
- Writing requirements as measurable statements turned vague "feels right" checks into numbers (26 px to 0 px).
- Marking items UNVERIFIED kept the claims honest. Claims were trimmed to match the shipped build: the portable build has local transcription and rule-based minutes, and its speakers are Unlabeled.
- Specs and steering do not stay current on their own. Two lines in `.kiro/` are historical: the steering file says no real microphone capture until Phase 2 is approved (the owner later approved it), and `tasks.md` 1.5 says no project license was recorded (an MIT license was added later, see 5.9). They were left as a record of the process.
- Not everything is covered. A clean Windows profile or VM test and a test on a machine without a microphone are still open.
