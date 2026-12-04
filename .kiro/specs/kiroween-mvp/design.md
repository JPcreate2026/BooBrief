# Kiroween MVP: design

## Pinned Wisp mode
- `electron/pinned.ts` holds the logic as pure code behind a small `PinHost` interface (unit tested without Electron). `electron/main.ts` wires it to the real `BrowserWindow`.
- Pin: window becomes always-on-top, `setFocusable(false)`, `setIgnoreMouseEvents(true)`, and is resized to Wisp (112x132) plus the room the panel needs. Wisp keeps the screen position the unpinned ghost had.
- Placement: `computePinLayout(anchor, workArea)` puts the panel below Wisp if 600 px fit (or below has more room), otherwise above. Wisp moves only if it would be off screen. The window is clamped to the work area. Drag end re-runs placement.
- Click-through: main polls the cursor every 40 ms. It enables mouse events only while the cursor is over Wisp or over the panel rectangle the renderer reports. Everything else, including where the hidden panel would be, passes through to the app below.
- Focus: hover only enables mouse events; the window stays non-focusable, so typing stays in the other app. Click on Wisp, Enter on Wisp, Ctrl+Alt+B, or focusing a form field sets "engaged": the window becomes focusable and takes focus. Blur or Esc ends engagement.
- Reveal: renderer shows the panel on zone `wisp` or `panel`, and starts a 600 ms collapse timer on `none`, unless engaged. The recording session lives in the App component, which stays mounted, so hiding the panel never touches the recorder.
- Visuals: pinned mode renders `.pin-root` (transparent) with Wisp and, when revealed, the `.card` panel. The card's background, border and shadow exist only inside the revealed panel. Recording adds `.is-recording` (red ring + REC chip) on Wisp.
- IPC added: `boo:pin-panel-rect` (validated rect or null), `boo:pin-engage` (boolean), `boo:drag-end`, plus main-to-renderer `boo:pin-layout`, `boo:pointer-zone`, `boo:pin-engage`, `boo:pin-shortcut`. All renderer-to-main channels check the sender frame. Existing `boo:set-always-on-top` now toggles pinned mode.

## Task statuses
- `ActionItem.status`: `accepted` (COMMIT or accepted request), `open` (UNASSIGNED patterns, now including "we still need someone to"), `proposed` (REQUEST question whose next turn neither accepts nor declines).
- `MeetingMinutes.proposals` holds proposed items. They never enter `actions`.
- Owner rule is unchanged: an Echo only with a commitment and attribution >= 0.8. UI and Markdown say "Needs owner" otherwise.
- Decision regex also accepts a sentence that starts "You have agreed/decided" or "You've agreed".
- `src/services/normalize.ts` fixes "Boo Brief" / "boo-brief" in Whisper text before extraction.

## Release
- `scripts/fetch-models.cjs` + `scripts/fetchLib.cjs`: HTTPS-only download to `.part`, SHA-256 check, move into place or delete and fail. Node only, so it works with PowerShell scripts disabled.
- `scripts/package-portable.cjs`: copies `node_modules/electron/dist` (Electron `LICENSE`, Chromium `LICENSES.chromium.html`), renames `electron.exe` to `BooBrief.exe`, removes `default_app.asar`, adds the app under `resources/app`, copies only hash-verified vendor files the app runs, excludes CAM++, and zips with Windows `tar.exe`.
- `scripts/make-icon.cjs` renders the existing ghost SVG to `assets/icon.png` and `.ico`. The window uses the PNG. The exe keeps Electron's icon, because changing exe resources needs a new tool (owner decision).
- `scripts/check-portable.cjs` launches the unzipped build with a fresh profile and checks contents, startup, memory and clean exit.
- `scripts/bench-long.cjs` runs the real speech pipeline on a long synthetic WAV assembled from the fictional fixtures.
