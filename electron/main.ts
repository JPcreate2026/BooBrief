import { app, BrowserWindow, clipboard, globalShortcut, ipcMain, Menu, screen, session } from 'electron';
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import * as path from 'node:path';
import { installMediaPolicy } from './security';
import { WhisperRunner, registerSttIpc } from './whisperRunner';
import { PinController, parseGhostPoint, parsePanelRect } from './pinned';

const WISP_SHORTCUT = 'Control+Alt+B';

const WIDTH = 380;
const H_COLLAPSED = 410;
const H_EXPANDED = 720;

let win: BrowserWindow | null = null;
let pin: PinController | null = null;
let expandedWanted = false;
let dragOrigin: { x: number; y: number; width: number; height: number } | null = null;

// A second launch only hands over to the running instance. It must not run any startup code, because
// startup sweeps the shared temp folder that an active transcription in the first instance is using.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function trusted(e: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return !!win && e.sender === win.webContents && e.senderFrame === win.webContents.mainFrame;
}

function clampHeight(h: number): number {
  if (!win) return h;
  const area = screen.getDisplayMatching(win.getBounds()).workArea;
  return Math.min(h, area.height);
}

function createWindow(): void {
  const area = screen.getPrimaryDisplay().workArea;
  win = new BrowserWindow({
    width: WIDTH,
    height: H_COLLAPSED,
    x: area.x + area.width - WIDTH - 24,
    y: area.y + area.height - H_COLLAPSED - 24,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    show: false,
    title: 'BooBrief',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // Local content only: block navigation and new windows.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.once('ready-to-show', () => win?.show());
  pin = new PinController({
    win: {
      getBounds: () => win!.getBounds(),
      setBounds: (b) => win?.setBounds(b),
      setIgnoreMouseEvents: (i) => win?.setIgnoreMouseEvents(i),
      setFocusable: (f) => win?.setFocusable(f),
      focus: () => win?.focus(),
      blur: () => win?.blur(),
      setAlwaysOnTop: (on) => win?.setAlwaysOnTop(on, 'floating'),
    },
    workAreaFor: (b) => screen.getDisplayMatching(b).workArea,
    cursor: () => screen.getCursorScreenPoint(),
    send: (channel, payload) => win?.webContents.send(channel, payload),
  });
  win.on('blur', () => pin?.onBlur());
  win.on('closed', () => {
    pin?.dispose();
    pin = null;
    win = null;
  });
  void win.loadFile(path.join(__dirname, '..', 'dist', 'renderer', 'index.html'));
}

function setExpanded(expanded: boolean): void {
  expandedWanted = expanded;
  if (!win || pin?.isPinned) return; // pinned mode has a fixed window; the panel resizes inside it
  const b = win.getBounds();
  const area = screen.getDisplayMatching(b).workArea;
  const height = clampHeight(expanded ? H_EXPANDED : H_COLLAPSED);
  let y = b.y;
  if (y + height > area.y + area.height) y = area.y + area.height - height;
  win.setBounds({ x: b.x, y: Math.max(area.y, y), width: WIDTH, height });
}

app.whenReady().then(() => {
  if (!gotLock) return;
  Menu.setApplicationMenu(null);
  // Only microphone audio, only for the app window, only after in-app consent. All else denied.
  const media = installMediaPolicy(session.defaultSession, (wc) => !!win && wc === win.webContents);
  // Local speech-to-text. Vendor files live next to the app (see docs/whisper-provenance.md).
  const stt = new WhisperRunner({
    vendorDir: app.isPackaged ? path.join(process.resourcesPath, 'vendor') : path.join(__dirname, '..', 'vendor'),
    tempDir: path.join(app.getPath('temp'), 'boobrief-stt'),
  });
  stt.sweep(); // remove leftovers from a previous crash
  registerSttIpc(ipcMain, { runner: stt, isTrusted: trusted, sendProgress: (pct, phase) => win?.webContents.send('boo:stt-progress', pct, phase) });
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    stt.cancel();
    stt.sweep();
  });
  ipcMain.handle('boo:set-mic-consent', (e, on: unknown) => {
    if (!trusted(e) || typeof on !== 'boolean') return false;
    media.setConsent(on);
    return media.hasConsent();
  });

  ipcMain.on('boo:set-expanded', (e, expanded: unknown) => {
    if (trusted(e) && typeof expanded === 'boolean') setExpanded(expanded);
  });
  // Pin = always on top + Wisp-only click-through surface (electron/pinned.ts). Unpin = the normal widget.
  ipcMain.handle('boo:set-always-on-top', (e, on: unknown, ghost: unknown) => {
    if (!trusted(e) || typeof on !== 'boolean' || !win || !pin) return false;
    const height = expandedWanted ? H_EXPANDED : H_COLLAPSED;
    if (on && !pin.isPinned) {
      pin.pin(height, parseGhostPoint(ghost, win.getBounds()));
      win.webContents.send('boo:pin-shortcut', globalShortcut.register(WISP_SHORTCUT, () => pin?.toggleEngaged()));
    } else if (!on && pin.isPinned) {
      globalShortcut.unregister(WISP_SHORTCUT);
      pin.unpin(height);
    }
    return pin.isPinned;
  });
  ipcMain.on('boo:pin-panel-rect', (e, r: unknown) => {
    if (trusted(e)) pin?.setPanelRect(parsePanelRect(r));
  });
  ipcMain.on('boo:pin-engage', (e, on: unknown) => {
    if (trusted(e) && typeof on === 'boolean') pin?.setEngaged(on);
  });
  ipcMain.on('boo:drag-start', (e) => {
    if (!trusted(e) || !win) return;
    dragOrigin = win.getBounds();
    pin?.dragStart();
  });
  ipcMain.on('boo:drag-end', (e) => {
    if (!trusted(e)) return;
    dragOrigin = null;
    pin?.dragEnd();
  });
  ipcMain.on('boo:drag-move', (e, d: unknown) => {
    if (!trusted(e) || !win || !dragOrigin) return;
    const { dx, dy } = (d ?? {}) as { dx?: unknown; dy?: unknown };
    if (typeof dx !== 'number' || typeof dy !== 'number' || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
    win.setBounds({
      x: Math.round(dragOrigin.x + dx),
      y: Math.round(dragOrigin.y + dy),
      width: dragOrigin.width,
      height: dragOrigin.height,
    });
  });
  ipcMain.handle('boo:copy-text', (e, text: unknown) => {
    if (!trusted(e) || typeof text !== 'string' || text.length === 0 || text.length > 100_000) return false;
    clipboard.writeText(text);
    return true;
  });
  ipcMain.on('boo:quit', (e) => {
    if (trusted(e)) app.quit();
  });

  createWindow();
});

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});
app.on('window-all-closed', () => app.quit());
