# BooBrief Roadmap
| Phase | Goal | Key work |
|-------|------|----------|
| 1 | Awaken the Ghost (done) | Widget, states, simulated pipeline, demo data, hardening, smoke test |
| 1.5 | Give the Ghost a Brain (done) | Synthetic transcripts, paste input, Echo mapping, rule-based minutes, Markdown copy, unit tests |
| 2 | Let the Ghost Listen (done) | Explicit consent prompt, mic permission scoped to the app, `AudioRecorder` implementation, temp-file handling and deletion |
| 3 | Hear the Whispers (done) | Offline speech-to-text (whisper.cpp) behind `Transcriber`, run outside the renderer |
| 4 | Identify the Echoes (done in code; source build only, not in the portable ZIP) | Local diarization behind `Diarizer`, mapping clusters to Echo N only |
| 4.1 | Transcript Integrity (done) | Content view of complete sentences for extraction, speaker attached afterwards, Haunted Bakery regression |
| K | Kiroween MVP (done in code, awaiting owner hands-on check) | Wisp pinned mode, task statuses, release scripts, portable ZIP. Spec: `.kiro/specs/kiroween-mvp/` |
| 5 | Summarization (deferred past Kiroween) | Local model behind `Summarizer`, consuming the content view |
| 6 | Polish and export | Settings persistence, installer packaging, code signing, exe icon |
Each phase needs owner review before it starts. Model and dependency choices need approval.

## Done in the Kiroween MVP (2026-11-29)
- Wisp pinned mode: click-through except Wisp and the revealed panel, hover reveal without focus, click/Enter/Ctrl+Alt+B for keyboard access, edge-aware placement, recording ring while collapsed.
- "We still need someone to ..." is an open task. "You have agreed ..." is kept as a decision. "Boo Brief" becomes BooBrief.
- Task statuses: proposed, open, accepted. "Needs owner" when attribution is uncertain.
- Privacy wording: "pseudonymous Echo labels". Summarizer described as rule-based.
- Adaptive ghost size, primary Copy as Markdown button, speech-engine-missing notice, window icon from the ghost art, tab count badges, reduced motion for all animation.
- `npm.cmd run fetch:models` (SHA-256 verified), `npm.cmd run package` (portable ZIP), THIRD_PARTY_NOTICES.md.

## Open items
- Owner hands-on check of pinned mode on a real desktop (README "Hands-on check").
- CAM++ speaker-embedding model: redistribution unresolved, so the ZIP ships without speaker separation.
- Exe icon is still Electron's (needs a resource editor, i.e. a new tool).
- Wisp can shift about 40 px when pinning from the expanded view (the anchor assumes the collapsed ghost position).
- Rule gaps: "we should / we need to" also matches ordinary talk ("We should be fine"); "I can take that" does not claim an open task.
- Owners are often left unassigned because sentence-final words are rarely attributed. DTW timestamps (`--dtw base.en`) are the planned remedy.
- Diarization tuning on real voices: measure on consented recordings before relying on owners.
