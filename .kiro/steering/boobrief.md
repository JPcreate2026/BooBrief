---
inclusion: always
---

# BooBrief project rules

- Project root is the repository root. Do not modify files outside it.
- Stack: Electron + React + TypeScript + Vite. Ask before adding any dependency.
- Use `npm.cmd` on Windows; PowerShell script execution is disabled and must not be changed.
- Electron security is non-negotiable: contextIsolation, sandbox, nodeIntegration off, CSP, no remote content, blocked navigation, permission requests denied unless a phase explicitly approves one.
- IPC: add only narrow, typed channels. Validate arguments and the sender in main. Never expose ipcRenderer or Node APIs directly.
- Privacy: local-first, no telemetry, no network calls with meeting data. Speakers are only "Echo N".
- No real microphone capture until Phase 2 is approved by the owner.
- New capabilities go behind the interfaces in src/services/interfaces.ts.
- Validate with `npm.cmd test` (typecheck + build + smoke). Results are in smoke-result.txt.
- Keep docs short: docs/requirements.md, docs/design.md, docs/roadmap.md.
- Tone: playful ghost, professional UX. Demo data must stay clearly labeled fictional.
