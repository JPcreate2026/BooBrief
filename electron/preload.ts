import { contextBridge, ipcRenderer } from 'electron';

// Narrow, fixed API surface. No generic IPC passthrough.
contextBridge.exposeInMainWorld('boo', {
  setExpanded: (expanded: boolean): void => ipcRenderer.send('boo:set-expanded', !!expanded),
  setAlwaysOnTop: (on: boolean, ghost?: { x: number; y: number } | null): Promise<boolean> =>
    ipcRenderer.invoke('boo:set-always-on-top', !!on, ghost ? { x: Number(ghost.x), y: Number(ghost.y) } : null),
  dragStart: (): void => ipcRenderer.send('boo:drag-start'),
  dragEnd: (): void => ipcRenderer.send('boo:drag-end'),
  setPanelRect: (r: { x: number; y: number; width: number; height: number } | null): void =>
    ipcRenderer.send('boo:pin-panel-rect', r ? { x: Number(r.x), y: Number(r.y), width: Number(r.width), height: Number(r.height) } : null),
  setEngaged: (on: boolean): void => ipcRenderer.send('boo:pin-engage', !!on),
  onPinLayout: (cb: (l: unknown) => void): (() => void) => {
    const h = (_e: unknown, l: unknown) => cb(l);
    ipcRenderer.on('boo:pin-layout', h);
    return () => ipcRenderer.removeListener('boo:pin-layout', h);
  },
  onPointerZone: (cb: (z: 'wisp' | 'panel' | 'none') => void): (() => void) => {
    const h = (_e: unknown, z: unknown) => cb(z === 'wisp' || z === 'panel' ? z : 'none');
    ipcRenderer.on('boo:pointer-zone', h);
    return () => ipcRenderer.removeListener('boo:pointer-zone', h);
  },
  onPinEngage: (cb: (on: boolean) => void): (() => void) => {
    const h = (_e: unknown, on: unknown) => cb(on === true);
    ipcRenderer.on('boo:pin-engage', h);
    return () => ipcRenderer.removeListener('boo:pin-engage', h);
  },
  onPinShortcut: (cb: (ok: boolean) => void): (() => void) => {
    const h = (_e: unknown, ok: unknown) => cb(ok === true);
    ipcRenderer.on('boo:pin-shortcut', h);
    return () => ipcRenderer.removeListener('boo:pin-shortcut', h);
  },
  dragMove: (dx: number, dy: number): void => ipcRenderer.send('boo:drag-move', { dx, dy }),
  copyText: (text: string): Promise<boolean> => ipcRenderer.invoke('boo:copy-text', String(text)),
  setMicConsent: (on: boolean): Promise<boolean> => ipcRenderer.invoke('boo:set-mic-consent', !!on),
  sttStatus: () => ipcRenderer.invoke('boo:stt-status'),
  transcribe: (wav: Uint8Array, opts?: { diarize?: boolean; speakers?: number }) =>
    ipcRenderer.invoke('boo:transcribe', wav instanceof Uint8Array ? wav : new Uint8Array(0), { diarize: !!opts?.diarize, speakers: Number(opts?.speakers ?? 0) }),
  cancelTranscribe: (): void => ipcRenderer.send('boo:transcribe-cancel'),
  onTranscribeProgress: (cb: (pct: number, phase: string) => void): (() => void) => {
    const h = (_e: unknown, pct: unknown, phase: unknown) => {
      if (typeof pct === 'number') cb(pct, phase === 'diarizing' ? 'diarizing' : 'transcribing');
    };
    ipcRenderer.on('boo:stt-progress', h);
    return () => ipcRenderer.removeListener('boo:stt-progress', h);
  },
  quit: (): void => ipcRenderer.send('boo:quit'),
});
