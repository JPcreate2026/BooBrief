// Pinned "Wisp" mode (main process). Pure logic behind small interfaces so it can be unit tested
// without Electron. When pinned, the window is a transparent, always-on-top surface that ignores the
// mouse everywhere except over Wisp and, while it is revealed, the controls panel. It does not take
// keyboard focus on hover, so typing in the app underneath keeps working.

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Point {
  x: number;
  y: number;
}
export type Zone = 'wisp' | 'panel' | 'none';
export interface PinLayout {
  placement: 'above' | 'below';
  /** Wisp box, window-relative CSS pixels. */
  wispLeft: number;
  wispTop: number;
  wispWidth: number;
  wispHeight: number;
  panelLeft: number;
  panelWidth: number;
  panelMaxHeight: number;
  gap: number;
}

export const WIN_W = 380;
export const WISP_W = 112;
export const WISP_H = 132;
export const PANEL_W = 360;
export const PANEL_H_MAX = 600;
export const PANEL_H_MIN = 260;
export const GAP = 2;
/** Where the unpinned ghost's centre sits inside the unpinned window (used to keep Wisp in place). */
export const UNPINNED_GHOST_CY = 150;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/**
 * Places the window so Wisp stays at `anchor` (its centre, in screen pixels) while the panel opens on
 * whichever side has room. Wisp is moved only if it would sit outside the work area.
 */
export function computePinLayout(anchor: Point, area: Rect): { bounds: Rect; layout: PinLayout; anchor: Point } {
  const cx = clamp(anchor.x, area.x + WISP_W / 2, area.x + area.width - WISP_W / 2);
  const cy = clamp(anchor.y, area.y + WISP_H / 2, area.y + area.height - WISP_H / 2);
  const below = area.y + area.height - (cy + WISP_H / 2) - GAP;
  const above = cy - WISP_H / 2 - area.y - GAP;
  const placement: PinLayout['placement'] = below >= PANEL_H_MAX || below >= above ? 'below' : 'above';
  const room = placement === 'below' ? below : above;
  const panelMaxHeight = Math.max(Math.min(PANEL_H_MAX, Math.floor(room)), Math.min(PANEL_H_MIN, Math.floor(room)), 120);
  const width = Math.min(WIN_W, area.width);
  const height = WISP_H + GAP + panelMaxHeight;
  const x = clamp(Math.round(cx - width / 2), area.x, area.x + area.width - width);
  const y = placement === 'below' ? Math.round(cy - WISP_H / 2) : Math.round(cy + WISP_H / 2 - height);
  const wispLeft = Math.round(cx - WISP_W / 2 - x);
  return {
    anchor: { x: cx, y: cy },
    bounds: { x, y, width, height },
    layout: {
      placement,
      wispLeft,
      wispTop: placement === 'below' ? 0 : height - WISP_H,
      wispWidth: WISP_W,
      wispHeight: WISP_H,
      panelLeft: Math.max(0, Math.round((width - PANEL_W) / 2)),
      panelWidth: Math.min(PANEL_W, width),
      panelMaxHeight,
      gap: GAP,
    },
  };
}

const inRect = (p: Point, r: Rect, pad = 0) => p.x >= r.x - pad && p.x < r.x + r.width + pad && p.y >= r.y - pad && p.y < r.y + r.height + pad;

/** Which interactive region (window-relative CSS px) a point falls in. */
export function zoneAt(p: Point, wisp: Rect, panel: Rect | null): Zone {
  if (inRect(p, wisp, 4)) return 'wisp';
  if (panel && inRect(p, panel, 2)) return 'panel';
  return 'none';
}

/** Validates the ghost centre sent by the renderer (window-relative px). Returns null when invalid. */
export function parseGhostPoint(v: unknown, win: { width: number; height: number }): Point | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const x = typeof r.x === 'number' && Number.isFinite(r.x) ? r.x : NaN;
  const y = typeof r.y === 'number' && Number.isFinite(r.y) ? r.y : NaN;
  return x >= 0 && y >= 0 && x <= win.width && y <= win.height ? { x, y } : null;
}

/** Validates the panel rectangle sent by the renderer. Returns null for "no panel" or anything invalid. */
export function parsePanelRect(v: unknown): Rect | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const n = (k: string) => (typeof r[k] === 'number' && Number.isFinite(r[k]) ? (r[k] as number) : NaN);
  const out = { x: n('x'), y: n('y'), width: n('width'), height: n('height') };
  const ok = out.x >= 0 && out.y >= 0 && out.width > 0 && out.height > 0 && out.x + out.width <= 4000 && out.y + out.height <= 4000;
  return ok ? out : null;
}

export interface PinWindow {
  getBounds(): Rect;
  setBounds(b: Rect): void;
  setIgnoreMouseEvents(ignore: boolean): void;
  setFocusable(f: boolean): void;
  focus(): void;
  blur(): void;
  setAlwaysOnTop(on: boolean): void;
}
export interface PinHost {
  win: PinWindow;
  workAreaFor(b: Rect): Rect;
  cursor(): Point;
  send(channel: 'boo:pin-layout' | 'boo:pointer-zone' | 'boo:pin-engage', payload: unknown): void;
}

export class PinController {
  private pinned = false;
  private engaged = false;
  private dragging = false;
  private ignoring = false;
  private zone: Zone = 'none';
  private anchor: Point = { x: 0, y: 0 };
  private layout: PinLayout | null = null;
  private panel: Rect | null = null;
  private unpinnedHeight = 410;
  /** Where the ghost's centre sat inside the unpinned window when pinning (window-relative px). */
  private ghostOffset: Point = { x: WIN_W / 2, y: UNPINNED_GHOST_CY };
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly host: PinHost,
    private readonly pollMs = 40,
  ) {}

  get isPinned(): boolean {
    return this.pinned;
  }
  get isEngaged(): boolean {
    return this.engaged;
  }
  get currentLayout(): PinLayout | null {
    return this.layout;
  }
  /** Interactive means the window currently receives mouse events. */
  get isInteractive(): boolean {
    return !this.ignoring;
  }

  /**
   * Pin: becomes a click-through Wisp-only surface. Returns the layout the renderer should use.
   * `ghost` is the ghost's measured centre inside the unpinned window; the card layout moves the
   * ghost (for example when the summary is open), so a fixed offset would make Wisp jump.
   */
  pin(unpinnedHeight: number, ghost?: Point | null): PinLayout {
    const b = this.host.win.getBounds();
    this.unpinnedHeight = unpinnedHeight;
    this.ghostOffset = ghost ?? { x: b.width / 2, y: UNPINNED_GHOST_CY };
    this.anchor = { x: b.x + this.ghostOffset.x, y: b.y + this.ghostOffset.y };
    this.pinned = true;
    this.engaged = false;
    this.panel = null;
    this.zone = 'none';
    this.host.win.setAlwaysOnTop(true);
    this.applyLayout();
    this.host.win.setFocusable(false); // hovering must never take keyboard focus from the app below
    this.host.win.blur();
    this.setIgnore(true);
    this.timer = setInterval(() => this.tick(), this.pollMs);
    this.timer.unref?.();
    return this.layout!;
  }

  /** Unpin: back to the normal widget, same ghost position. */
  unpin(height: number): void {
    if (!this.pinned) return;
    this.stopTimer();
    this.pinned = false;
    this.engaged = false;
    this.dragging = false;
    this.layout = null;
    this.panel = null;
    this.host.win.setIgnoreMouseEvents(false);
    this.ignoring = false;
    this.host.win.setFocusable(true);
    this.host.win.setAlwaysOnTop(false);
    const probe = { x: this.anchor.x - this.ghostOffset.x, y: this.anchor.y - this.ghostOffset.y, width: WIN_W, height };
    const area = this.host.workAreaFor(probe);
    const h = Math.min(height, area.height);
    this.host.win.setBounds({
      x: clamp(Math.round(probe.x), area.x, area.x + area.width - WIN_W),
      y: clamp(Math.round(probe.y), area.y, area.y + area.height - h),
      width: WIN_W,
      height: h,
    });
  }

  setPanelRect(r: Rect | null): void {
    this.panel = r;
  }

  dragStart(): void {
    if (this.pinned) {
      this.dragging = true;
      this.setIgnore(false);
    }
  }
  /** After a drag, re-anchor on Wisp's new position and re-evaluate which side the panel opens on. */
  dragEnd(): void {
    if (!this.pinned || !this.dragging) return;
    this.dragging = false;
    const b = this.host.win.getBounds();
    const l = this.layout!;
    this.anchor = { x: b.x + l.wispLeft + l.wispWidth / 2, y: b.y + l.wispTop + l.wispHeight / 2 };
    this.applyLayout();
  }

  /** Engaged = the user clicked Wisp or used the keyboard: the window may take focus until they leave. */
  setEngaged(on: boolean): void {
    if (!this.pinned || on === this.engaged) return;
    this.engaged = on;
    if (on) {
      this.host.win.setFocusable(true);
      this.host.win.focus();
    } else {
      this.host.win.blur();
      this.host.win.setFocusable(false);
    }
    this.host.send('boo:pin-engage', on);
  }
  /** Window lost focus (the user clicked elsewhere): drop back to hover-only. */
  onBlur(): void {
    // A drag whose end never arrived (renderer reload) must not leave the window catching clicks.
    if (this.dragging) this.dragEnd();
    if (this.pinned && this.engaged) {
      this.engaged = false;
      this.host.win.setFocusable(false);
      this.host.send('boo:pin-engage', false);
    }
  }
  toggleEngaged(): void {
    this.setEngaged(!this.engaged);
  }

  /** One poll step: decide whether the window should catch the mouse right now. */
  tick(): Zone {
    if (!this.pinned || !this.layout) return 'none';
    const b = this.host.win.getBounds();
    const c = this.host.cursor();
    const local = { x: c.x - b.x, y: c.y - b.y };
    const l = this.layout;
    const wisp = { x: l.wispLeft, y: l.wispTop, width: l.wispWidth, height: l.wispHeight };
    const zone = zoneAt(local, wisp, this.panel);
    this.setIgnore(zone === 'none' && !this.dragging);
    if (zone !== this.zone) {
      this.zone = zone;
      this.host.send('boo:pointer-zone', zone);
    }
    return zone;
  }

  dispose(): void {
    this.stopTimer();
  }

  private applyLayout(): void {
    const area = this.host.workAreaFor({ x: this.anchor.x, y: this.anchor.y, width: 1, height: 1 });
    const r = computePinLayout(this.anchor, area);
    this.anchor = r.anchor;
    this.layout = r.layout;
    this.host.win.setBounds(r.bounds);
    this.host.send('boo:pin-layout', r.layout);
  }
  private setIgnore(ignore: boolean): void {
    if (ignore === this.ignoring) return;
    this.ignoring = ignore;
    this.host.win.setIgnoreMouseEvents(ignore);
  }
  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
