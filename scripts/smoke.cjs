// Smoke test: loads the built renderer with the real preload, drives a full demo
// session through every ghost state, and checks security properties. No network, no mic.
// Results are written to smoke-result.txt and stdout. Exit code 0 = all passed.
const { app, BrowserWindow, clipboard, ipcMain, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const root = path.join(__dirname, '..');
// Fake microphone fed with synthetic speech (npm run make:speech). Never a real device.
const SPEECH = path.join(root, 'tests', 'fixtures', 'synthetic-speech.wav');
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
// No 'use-fake-ui-for-media-stream': it bypasses Electron's permission handler, so the real policy must decide.
if (fs.existsSync(SPEECH)) app.commandLine.appendSwitch('use-file-for-fake-audio-capture', SPEECH);
const OUT = path.join(root, 'smoke-result.txt');
fs.writeFileSync(OUT, '');
const log = (s) => {
  console.log(s);
  fs.appendFileSync(OUT, s + '\n');
};
const results = [];
const check = (name, ok, extra = '') => {
  results.push(!!ok);
  log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' ' + extra : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const finish = (code) => {
  log(code === 0 ? 'ALL PASSED' : `${results.filter((r) => !r).length || 1} FAILED`);
  app.exit(code);
};

// Hard stop so the test can never hang or linger.
setTimeout(() => {
  log('FAIL  timeout after 180s');
  finish(1);
}, 180000).unref();

async function run() {
  const win = new BrowserWindow({
    width: 380, height: 380, show: false, frame: false,
    webPreferences: {
      preload: path.join(root, 'dist-electron', 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  const errors = [];
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error' || e.level === 'warning') errors.push(e.message);
  });
  win.webContents.on('preload-error', (_e, _p, err) => errors.push(`preload: ${err}`));
  win.webContents.on('render-process-gone', (_e, d) => errors.push(`renderer gone: ${d.reason}`));
  const remote = [];
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => {
    const isRemote = !/^(file|devtools|chrome-extension|data):/.test(d.url);
    if (isRemote) remote.push(d.url);
    cb({ cancel: isRemote });
  });

  // Mirrors the validated copy handler in electron/main.ts (the smoke window does not load main.ts).
  ipcMain.handle('boo:copy-text', (e, text) => {
    if (e.sender !== win.webContents || typeof text !== 'string' || !text || text.length > 100000) return false;
    clipboard.writeText(text);
    return true;
  });
  // Real policy module from electron/security.ts, plus a mirror of main.ts's consent channel.
  const media = require(path.join(root, 'dist-electron', 'security.js')).installMediaPolicy(session.defaultSession, (wc) => wc === win.webContents);
  ipcMain.handle('boo:set-mic-consent', (e, on) => {
    if (e.sender !== win.webContents || typeof on !== 'boolean') return false;
    media.setConsent(on);
    return media.hasConsent();
  });
  // Real speech-to-text IPC handlers and runner from electron/whisperRunner.ts, private temp dir.
  const { WhisperRunner, registerSttIpc } = require(path.join(root, 'dist-electron', 'whisperRunner.js'));
  const sttTemp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'boobrief-smoke-stt-'));
  const stt = new WhisperRunner({ vendorDir: path.join(root, 'vendor'), tempDir: sttTemp });
  registerSttIpc(ipcMain, { runner: stt, isTrusted: (e) => e.sender === win.webContents, sendProgress: (p) => win.webContents.send('boo:stt-progress', p) });
  // ?test unlocks test-only controls such as "Test error state"; the packaged app never loads with it.
  await win.loadFile(path.join(root, 'dist', 'renderer', 'index.html'), { query: { test: '1' } });
  const js = (code) => win.webContents.executeJavaScript(code);
  const click = (sel, text) =>
    js(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find(x => x.textContent.includes(${JSON.stringify(text)})); if (!b) return false; b.click(); return true; })()`);
  const waitFor = async (expr, ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await js(expr)) return true;
      await sleep(100);
    }
    return false;
  };

  check('renderer has no Node access', (await js('typeof require + typeof process')) === 'undefinedundefined');
  check('preload exposes only boo API', (await js('Object.keys(window.boo).sort().join()')) === 'cancelTranscribe,copyText,dragEnd,dragMove,dragStart,onPinEngage,onPinLayout,onPinShortcut,onPointerZone,onTranscribeProgress,quit,setAlwaysOnTop,setEngaged,setExpanded,setMicConsent,setPanelRect,sttStatus,transcribe');
  check('CSP meta present', await js("!!document.querySelector('meta[http-equiv=Content-Security-Policy]')"));
  check('demo + rule-based badge visible', await js("document.body.innerText.includes('DEMO MODE') && document.body.innerText.includes('rule-based')"));
  check('idle state', await js("!!document.querySelector('.ghost-idle')"));

  check('start button clicked', await click('button', 'Start recording'));
  check('listening state + REC indicator', await waitFor("!!document.querySelector('.ghost-listening') && !!document.querySelector('.rec')", 2000));
  await sleep(1500);

  check('stop button clicked', await click('button', 'Stop'));
  check('processing state', await waitFor("!!document.querySelector('.ghost-processing')", 1000));
  check('completed state', await waitFor("!!document.querySelector('.ghost-completed')", 8000));
  check('summary panel auto-expanded with minutes', await js("!!document.querySelector('.panel') && document.body.innerText.includes('Project Lantern')"));
  await click('.tabs button', 'Actions');
  check('4 action items with Echo labels', await waitFor("document.querySelectorAll('.actions li').length === 4 && document.querySelector('.echo-tag').textContent.startsWith('Echo')", 1000));
  await click('.tabs button', 'Echoes');
  check('8 pseudonymous transcript lines', await waitFor("document.querySelectorAll('.transcript li').length === 8", 1000));
  await click('.tabs button', 'Minutes');
  check('rule-based label in minutes', await waitFor("document.body.innerText.includes('Rule-based keyword extraction')", 1000));
  clipboard.writeText('');
  await click('button', 'Copy as Markdown');
  const copiedUi = await waitFor("document.body.innerText.includes('Copied!')", 2000);
  const md = String(await clipboard.readText());
  check('markdown copied to clipboard', copiedUi && md.startsWith('# Project Lantern') && md.includes('## Action items') && md.includes('rule-based'));
  // Pasted synthetic transcript via the Source tab.
  const setPaste = (v) => js(`(() => { const t = document.querySelector('.source textarea'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, ${JSON.stringify(v)}); t.dispatchEvent(new Event('input', { bubbles: true })); return t.value.length; })()`);
  await click('button', 'Reset');
  await click('.tabs button', 'Source');
  check('source tab lists 4 samples', await waitFor("document.querySelectorAll('.source option').length === 4", 1000));
  await js("document.querySelectorAll('.source input[type=radio]')[1].click()");
  await waitFor("!document.querySelector('.source textarea').disabled", 1000);
  check('empty paste disables start', await js("[...document.querySelectorAll('button')].find(b => b.textContent.includes('Start recording')).disabled"));
  await setPaste('Speaker X: We agreed to use the blue theme.\nSpeaker Y: Will you send the mockups?\nSpeaker X: Hmm, maybe.');
  check('start pasted session', await click('button', 'Start recording'));
  await sleep(800);
  await click('button', 'Stop');
  check('pasted session completes', await waitFor("!!document.querySelector('.ghost-completed')", 8000));
  await click('.tabs button', 'Decisions');
  check('pasted decision extracted', await waitFor("document.body.innerText.includes('We agreed to use the blue theme.')", 1000));
  await click('.tabs button', 'Actions');
  check('no invented action for unaccepted request', await waitFor("document.body.innerText.includes('No explicit action items were stated.')", 1000));
  await click('.tabs button', 'Echoes');
  check('pasted speakers anonymized', await waitFor("document.querySelectorAll('.transcript li').length === 3 && !document.querySelector('.transcript').innerText.includes('Speaker')", 1000));
  await click('button', 'Test error');
  check('error state', await waitFor("!!document.querySelector('.ghost-error')", 1000));
  await click('button', 'Reset');
  check('reset returns to idle', await waitFor("!!document.querySelector('.ghost-idle')", 1000));

  // ---- Phase 2: microphone capture ----
  const gum = (c) => js(`navigator.mediaDevices.getUserMedia(${JSON.stringify(c)}).then(s => { s.getTracks().forEach(t => t.stop()); return 'granted'; }, e => e.name)`);
  const denied = async (name, c) => { const r = await gum(c); check(name, r === 'NotAllowedError', r === 'NotAllowedError' ? '' : '(got ' + r + ')'); };
  await click('button', 'Reset');
  await denied('mic denied before consent', { audio: true });
  // Test-side instrumentation: remember every stream so we can verify the device is released.
  await js(`(() => { const o = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); window.__streams = []; navigator.mediaDevices.getUserMedia = async (c) => { const s = await o(c); window.__streams.push(s); return s; }; })()`);
  const allEnded = "window.__streams.length > 0 && window.__streams.every(s => s.getTracks().every(t => t.readyState === 'ended'))";
  await click('.input-toggle button', 'Microphone');
  check('consent dialog shown', await waitFor("!!document.querySelector('.consent') && document.querySelector('.consent').innerText.includes('not saved')", 1000));
  await click('.consent button', 'Not now');
  check('declining keeps simulated input', await waitFor("!document.querySelector('.consent') && document.body.innerText.includes('DEMO MODE')", 1000));
  await denied('mic still denied after declining', { audio: true });
  await click('.input-toggle button', 'Microphone');
  await waitFor("!!document.querySelector('.consent')", 1000);
  await click('.consent button', 'Allow');
  check('Whisper is the default mic transcript when available', await waitFor("document.body.innerText.includes('local Whisper')", 4000));
  // Phase 2 checks below use the simulated transcript explicitly.
  await click('.tabs button', 'Source');
  await click('.stt-choice label', 'Source text');
  check('mic input mode labeled', await waitFor("document.body.innerText.includes('MIC INPUT') && document.body.innerText.includes('simulated transcript')", 2000));
  await denied('camera denied even with mic consent', { video: true });
  await click('button', 'Start recording');
  check('MIC LIVE indicator + status', await waitFor("!!document.querySelector('.rec.mic') && document.querySelector('.mic-status').textContent.includes('Mic live')", 5000));
  check('audio level responds to synthetic speech', await waitFor("parseFloat(document.querySelector('.level-fill')?.dataset.level || '0') > 0.05", 5000));
  check('no live transcript claimed during mic capture', await js("!document.querySelector('.transcript')"));
  await sleep(2500);
  check('recording timer advances', await js("/MIC LIVE 00:0[2-9]/.test(document.querySelector('.rec.mic').textContent)"));
  await click('button', 'Stop');
  check('mic session completes', await waitFor("!!document.querySelector('.ghost-completed')", 8000));
  check('microphone released after stop', await js(allEnded) && (await js("document.querySelector('.mic-status').textContent")) === 'Mic released');
  check('captured audio in memory, labeled not transcribed', await js("(() => { const c = document.querySelector('.capture'); return !!c && /\\d+ KB/.test(c.innerText) && c.innerText.includes('NOT transcribed') && c.querySelector('audio').src.startsWith('blob:'); })()"));
  await click('.capture button', 'Discard audio');
  check('discard drops the clip', await waitFor("!document.querySelector('.capture audio') && document.querySelector('.capture').innerText.includes('Audio discarded')", 1000));
  clipboard.writeText('');
  await click('button', 'Copy as Markdown');
  await waitFor("document.body.innerText.includes('Copied!')", 2000);
  check('markdown notes real audio vs simulated transcript', String(await clipboard.readText()).includes('NOT transcribed'));
  await click('button', 'Reset');
  check('reset clears capture', await waitFor("!document.querySelector('.capture')", 1000));
  await click('button', 'Start recording');
  await waitFor("!!document.querySelector('.rec.mic')", 5000);
  await click('button', 'Test error');
  check('error releases microphone', await waitFor(`!!document.querySelector('.ghost-error') && ${allEnded}`, 2000));
  await click('button', 'Reset');
  await click('button', 'Start recording');
  await waitFor("!!document.querySelector('.rec.mic')", 5000);
  await click('button', 'Stop');
  await waitFor("!!document.querySelector('.ghost-completed')", 8000);
  await click('button', 'New session');
  check('new session discards previous clip and records again', await waitFor("!!document.querySelector('.rec.mic') && !document.querySelector('.capture')", 5000));
  await click('button', 'Stop');
  await waitFor("!!document.querySelector('.ghost-completed')", 8000);
  check('all streams released', await js(allEnded));
  // ---- Phase 3: local Whisper transcription of synthetic speech ----
  await click('button', 'Reset');
  await click('.tabs button', 'Source');
  await click('.stt-choice label', 'Local');
  check('local Whisper mode labeled', await waitFor("document.body.innerText.includes('MIC INPUT · local Whisper')", 1000));
  check('speaker setting offered with Auto default', await waitFor("document.querySelector('.stt-choice .speakers select')?.value === 'auto' && document.querySelectorAll('.stt-choice .speakers option').length === 8", 2000));
  const watchPhases = `(() => { window.__phases = new Set(); const b = document.querySelector('.bubble'); new MutationObserver(() => window.__phases.add(b.textContent)).observe(b, { childList: true, subtree: true, characterData: true }); })()`;
  await click('button', 'Start recording');
  check('whisper session recording', await waitFor("!!document.querySelector('.rec.mic')", 5000));
  await js(watchPhases);
  await sleep(14500); // one full pass of the 13 s synthetic speech file
  const t0 = Date.now();
  await click('button', 'Stop');
  check('whisper transcription completes', await waitFor("!!document.querySelector('.ghost-completed')", 30000), `(${Date.now() - t0} ms stop-to-minutes)`);
  log(`INFO  stop-to-minutes ${Date.now() - t0} ms for ~14.5 s of audio`);
  check('progress phases shown', await js("[...window.__phases].some(t => t.includes('Hearing the whispers') || t.includes('spectral ears') || t.includes('Telling the Echoes apart'))"));
  check('capture labeled as locally transcribed', await waitFor("document.querySelector('.capture')?.innerText.includes('Transcribed on this device with whisper.cpp')", 1000));
  check('speaker separation summary shown', await js("/Speakers separated on this device: 1 Echo/.test(document.querySelector('.capture').innerText) && document.querySelector('.capture').innerText.includes('heuristic')"));
  check('session-only pseudonym wording in footer', await js("document.querySelector('.panel-foot').innerText.includes('pseudonymous Echo labels') && !/anonymous/i.test(document.body.innerText)"));
  await click('.tabs button', 'Echoes');
  check('real transcript text', await waitFor("/synthetic test voice|Project Lantern|onboarding bugs/i.test(document.querySelector('.transcript')?.innerText || '')", 1000));
  check('segments carry timestamps and session Echo labels', await js("(() => { const lis = [...document.querySelectorAll('.transcript li')]; return lis.length > 0 && lis.every(li => li.querySelector('.ts') && /^(Echo \\d+|Unlabeled)$/.test(li.querySelector('.echo-tag').textContent)) && lis.some(li => li.querySelector('.echo-tag').textContent === 'Echo 1'); })()"));
  check('single synthetic voice is one Echo', await js("![...document.querySelectorAll('.transcript .echo-tag')].some(t => t.textContent === 'Echo 2')"));
  await click('.tabs button', 'Decisions');
  check('decision extracted from real speech', await waitFor("/agreed to move the launch/i.test(document.querySelector('.panel-body').innerText)", 1000));
  await click('.tabs button', 'Actions');
  check('action from real speech, owner only the single Echo or not stated, due Friday', await waitFor("(() => { const li = [...document.querySelectorAll('.actions li')].find(l => /onboarding bugs/i.test(l.innerText)); return !!li && /Echo 1|Needs owner/.test(li.innerText) && !/Echo [2-9]/.test(li.innerText) && li.innerText.includes('Due: Friday'); })()", 1000));
  clipboard.writeText('');
  await click('button', 'Copy as Markdown');
  await waitFor("document.body.innerText.includes('Copied!')", 2000);
  check('markdown labeled as local Whisper transcript', String(await clipboard.readText()).includes('local Whisper transcript'));
  check('whisper temp files deleted', fs.readdirSync(sttTemp).length === 0 && !stt.busy);
  // Cancel: click Cancel the moment it appears after Stop.
  await click('button', 'Reset');
  await click('button', 'Start recording');
  await waitFor("!!document.querySelector('.rec.mic')", 5000);
  await sleep(10000);
  await js(`(() => { new MutationObserver((_, o) => { const c = [...document.querySelectorAll('.controls button')].find(b => b.textContent.trim() === 'Cancel'); if (c) { c.click(); o.disconnect(); } }).observe(document.querySelector('.controls'), { childList: true, subtree: true }); [...document.querySelectorAll('button')].find(b => b.textContent.includes('Stop')).click(); })()`);
  check('cancel returns to idle and discards audio', await waitFor("!!document.querySelector('.ghost-idle') && document.querySelector('.bubble').textContent.includes('Cancelled') && !document.querySelector('.capture')", 10000));
  check('no whisper process or temp files after cancel', await (async () => { await sleep(300); return !stt.busy && fs.readdirSync(sttTemp).length === 0; })());
  await click('button', 'Reset');
  await click('.input-toggle button', 'Simulated');
  await waitFor("document.body.innerText.includes('DEMO MODE')", 1000);
  await denied('switching back to simulated revokes consent', { audio: true });
  // ---- Pinned Wisp mode: the real PinController (electron/pinned.ts) drives this window ----
  // The OS cursor is not moved here; a fake cursor position feeds the controller's poll step.
  // Native click-through and keyboard focus on a real desktop still need the manual check in README.
  {
    const { screen } = require('electron');
    const { PinController, parsePanelRect } = require(path.join(root, 'dist-electron', 'pinned.js'));
    let cursor = { x: -9000, y: -9000 };
    const calls = [];
    const pin = new PinController(
      {
        win: {
          getBounds: () => win.getBounds(),
          setBounds: (b) => win.setBounds(b),
          setIgnoreMouseEvents: (i) => { calls.push('ignore:' + i); win.setIgnoreMouseEvents(i); },
          setFocusable: (f) => { calls.push('focusable:' + f); win.setFocusable(f); },
          focus: () => { calls.push('focus'); win.focus(); },
          blur: () => win.blur(),
          setAlwaysOnTop: (on) => win.setAlwaysOnTop(on),
        },
        workAreaFor: (b) => screen.getDisplayMatching(b).workArea,
        cursor: () => cursor,
        send: (c, p) => win.webContents.send(c, p),
      },
      1_000_000,
    );
    ipcMain.handle('boo:set-always-on-top', (e, on) => {
      if (e.sender !== win.webContents || typeof on !== 'boolean') return false;
      if (on) pin.pin(410);
      else pin.unpin(410);
      return pin.isPinned;
    });
    ipcMain.on('boo:pin-panel-rect', (e, r) => e.sender === win.webContents && pin.setPanelRect(parsePanelRect(r)));
    ipcMain.on('boo:pin-engage', (e, on) => e.sender === win.webContents && typeof on === 'boolean' && pin.setEngaged(on));
    ipcMain.on('boo:drag-start', (e) => e.sender === win.webContents && pin.dragStart());
    ipcMain.on('boo:drag-end', (e) => e.sender === win.webContents && pin.dragEnd());
    const hover = (zone) => {
      const b = win.getBounds();
      const l = pin.currentLayout;
      cursor = zone === 'wisp' ? { x: b.x + l.wispLeft + l.wispWidth / 2, y: b.y + l.wispTop + l.wispHeight / 2 } : { x: b.x + 2, y: b.y + (l.placement === 'below' ? b.height - 2 : 2) };
      pin.tick();
    };
    await js("localStorage.removeItem('boobrief.wispHint')");
    check('pin button clicked', await click('.icon-btn', '📌'));
    check('pinned: only Wisp is visible (no card, panel or background)', await waitFor("!!document.querySelector('.stage.wisp') && !document.querySelector('.card') && !document.querySelector('.pin-panel') && getComputedStyle(document.body).backgroundColor === 'rgba(0, 0, 0, 0)'", 3000));
    check('first-pin hint names Wisp', await waitFor("(() => { const h = document.querySelector('.wisp-hint'); if (!h || h.textContent !== 'Hover over Wisp for meeting controls.') return false; const r = h.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })()", 5000));
    check('pinned: window ignores the mouse and is not focusable', !pin.isInteractive && calls.includes('focusable:false'));
    hover('wisp');
    check('hover over Wisp reveals the controls', await waitFor("!!document.querySelector('.pin-panel') && [...document.querySelectorAll('.pin-panel button')].some(b => b.textContent.includes('Start recording'))", 2000));
    check('hover catches the mouse but does not take focus', pin.isInteractive && !pin.isEngaged && !calls.includes('focus') && !calls.includes('focusable:true'));
    // Consent while pinned: the whole dialog, including Allow, must be visible inside the panel (found on the real desktop 2026-11-30).
    // The reported failure was with the summary closed (short panel), so collapse it first.
    await click('.pin-panel button', 'Hide');
    check('pinned: summary collapsed before the consent check', await waitFor("!!document.querySelector('.pin-panel') && !document.querySelector('.pin-panel .panel') && [...document.querySelectorAll('.pin-panel button')].some(b => b.textContent.includes('Summary'))", 1500));
    await sleep(300);
    const compactH = await js("Math.round(document.querySelector('.pin-panel').getBoundingClientRect().height)");
    // Both consent buttons must be fully inside the panel and the window, with no scrolling in the dialog.
    const consentVisible = "(() => { const p = document.querySelector('.pin-panel'), box = document.querySelector('.consent-box'); const bs = ['Allow for this session', 'Not now'].map((t) => [...document.querySelectorAll('.consent button')].find((x) => x.textContent.trim() === t)); if (!p || !box || bs.some((b) => !b)) return false; const pr = p.getBoundingClientRect(); const inside = bs.every((b) => { const br = b.getBoundingClientRect(); return br.width > 0 && br.top >= pr.top && br.bottom <= pr.bottom && br.top >= 0 && br.bottom <= innerHeight && br.left >= pr.left && br.right <= pr.right; }); return inside && box.scrollHeight <= box.clientHeight + 1; })()";
    await click('.pin-panel button', 'Microphone');
    check('pinned consent: "Allow for this session" and "Not now" fully visible, no scrolling', await waitFor(consentVisible, 2000));
    // The 2026-11-30 desktop failure: the click on Allow fell through to the app behind Wisp.
    // Put the controller's (fake) cursor on each consent button and require the window to catch the mouse there.
    await sleep(250); // let the renderer report the grown panel rect
    for (const label of ['Allow for this session', 'Not now']) {
      const c = await js(`(() => { const b = [...document.querySelectorAll('.consent button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
      const b = win.getBounds();
      cursor = { x: Math.round(b.x + c[0]), y: Math.round(b.y + c[1]) };
      const zone = pin.tick();
      check(`pinned consent: pointer on "${label}" is inside the panel zone, window catches the click`, zone === 'panel' && pin.isInteractive, `(zone ${zone})`);
    }
    hover('wisp');
    log('INFO  pinned consent geometry ' + (await js("JSON.stringify((() => { const r = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom)]; }; const bs = [...document.querySelectorAll('.consent button')]; return { window: innerHeight, panel: r(document.querySelector('.pin-panel')), box: [document.querySelector('.consent-box').scrollHeight, document.querySelector('.consent-box').clientHeight], buttons: bs.map((b) => [b.textContent.trim(), ...r(b)]) }; })())")));
    await click('.consent button', 'Not now');
    check('pinned consent: Not now closes the dialog and keeps simulated input', await waitFor("!document.querySelector('.consent') && document.body.innerText.includes('DEMO MODE')", 1000));
    check('pinned consent: panel back to its compact height after Not now', await waitFor(`Math.abs(Math.round(document.querySelector('.pin-panel').getBoundingClientRect().height) - ${compactH}) <= 1`, 1000), `(compact ${compactH}px)`);
    await denied('pinned consent: mic still denied after Not now', { audio: true });
    // Allow path with the synthetic (fake device) input only; never a real microphone.
    await click('.pin-panel button', 'Microphone');
    check('pinned consent: dialog fully visible again on reopen', await waitFor(consentVisible, 2000));
    await click('.consent button', 'Allow for this session');
    check('pinned consent: Allow closes the dialog and selects the microphone input', await waitFor("!document.querySelector('.consent') && document.querySelector('.input-toggle button.on')?.textContent.includes('Microphone')", 2000));
    check('pinned consent: panel back to its compact height after Allow', await waitFor(`Math.abs(Math.round(document.querySelector('.pin-panel').getBoundingClientRect().height) - ${compactH}) <= 1`, 1000));
    check('pinned consent: synthetic input granted after Allow', (await gum({ audio: true })) === 'granted');
    await click('.input-toggle button', 'Simulated');
    await denied('pinned consent: switching back to simulated revokes consent', { audio: true });
    check('pinned consent: simulated input restored', await waitFor("document.body.innerText.includes('DEMO MODE')", 1000));
    // Recording while pinned: start from the revealed panel, then let the panel hide.
    check('start recording from the pinned panel', await click('.pin-panel button', 'Start recording'));
    check('listening while pinned', await waitFor("!!document.querySelector('.ghost-listening')", 2000));
    hover('away');
    check('panel hides after the pointer leaves, window is click-through again', await waitFor("!document.querySelector('.pin-panel')", 3000) && !pin.isInteractive);
    check('recording indicator stays on Wisp while collapsed', await js("!!document.querySelector('.stage.wisp.is-recording') && /REC/.test(document.querySelector('.stage.wisp .rec')?.innerText || '')"));
    await sleep(1800);
    hover('wisp');
    check('reveal again during recording shows Stop', await waitFor("[...document.querySelectorAll('.pin-panel button')].some(b => b.textContent.includes('Stop'))", 2000));
    check('same session is still recording (timer advanced)', await js("(() => { const m = /(\\d\\d):(\\d\\d)/.exec(document.querySelector('.stage.wisp .rec')?.innerText || ''); return !!m && +m[1] * 60 + +m[2] >= 1; })()"));
    check('stop recording', await click('.pin-panel button', 'Stop'));
    check('same session produces minutes', await waitFor("!!document.querySelector('.ghost-completed')", 8000));
    check('panel shows decisions and actions from that session', await waitFor("!!document.querySelector('.pin-panel .actions') || /Decisions|Actions/.test(document.querySelector('.pin-panel')?.innerText || '')", 3000));
    check('primary Copy as Markdown button is in the controls', await js("[...document.querySelectorAll('.pin-panel .controls button')].some(b => b.textContent.includes('Copy as Markdown'))"));
    // Click or keyboard engages (the only way focus is taken) and keeps the panel open.
    check('keyboard: Wisp is focusable and labelled', await js("(() => { const s = document.querySelector('.stage.wisp'); s.focus(); return document.activeElement === s && s.getAttribute('role') === 'button' && /Enter/.test(s.getAttribute('aria-label')); })()"));
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
    check('Enter on Wisp engages and takes focus', await (async () => { for (let i = 0; i < 30 && !pin.isEngaged; i++) await sleep(100); return pin.isEngaged && calls.includes('focusable:true') && calls.includes('focus'); })());
    hover('away');
    await sleep(900);
    check('engaged panel stays open when the pointer leaves', await js("!!document.querySelector('.pin-panel')"));
    pin.onBlur();
    check('losing focus drops back to hover-only and then collapses', await waitFor("!document.querySelector('.pin-panel')", 3000) && !pin.isEngaged);
    // Unpin restores the normal widget.
    hover('wisp');
    await waitFor("!!document.querySelector('.pin-panel')", 2000);
    check('unpin button clicked', await click('.pin-panel .icon-btn', '📌'));
    check('unpinned: the normal card is back', await waitFor("!!document.querySelector('.card') && !document.querySelector('.pin-root') && !!document.querySelector('.stage:not(.wisp)')", 3000));
    check('unpinned: window interactive and focusable again', pin.isInteractive && !pin.isPinned && calls.at(-1) !== undefined && win.getBounds().width === 380);
    pin.dispose();
  }
  check('no remote requests attempted', remote.length === 0, remote.join());
  check('no renderer errors/warnings', errors.length === 0, errors.join(' | '));
  fs.rmSync(sttTemp, { recursive: true, force: true });
  finish(results.every(Boolean) ? 0 : 1);
}

app.whenReady().then(run).catch((e) => {
  log('FAIL  exception: ' + ((e && e.stack) || e));
  finish(1);
});
