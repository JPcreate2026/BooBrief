// Pinned Wisp mode: layout placement and click-through / focus rules (pure logic, no Electron).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GAP,
  PANEL_H_MAX,
  PinController,
  WISP_H,
  WISP_W,
  computePinLayout,
  parseGhostPoint,
  parsePanelRect,
  zoneAt,
  type PinHost,
  type Point,
  type Rect,
} from '../electron/pinned';

const AREA: Rect = { x: 0, y: 0, width: 1920, height: 1040 };

test('layout: panel opens below Wisp when there is room and Wisp stays where it was', () => {
  const r = computePinLayout({ x: 960, y: 200 }, AREA);
  assert.equal(r.layout.placement, 'below');
  assert.equal(r.bounds.y + r.layout.wispTop + WISP_H / 2, 200);
  assert.equal(r.bounds.x + r.layout.wispLeft + WISP_W / 2, 960);
  assert.equal(r.layout.panelMaxHeight, PANEL_H_MAX);
});

test('layout: near the bottom edge the panel opens above and Wisp does not move', () => {
  const r = computePinLayout({ x: 960, y: 970 }, AREA);
  assert.equal(r.layout.placement, 'above');
  assert.equal(r.bounds.y + r.layout.wispTop + WISP_H / 2, 970);
  assert.ok(r.bounds.y >= 0 && r.bounds.y + r.bounds.height <= AREA.height);
});

test('layout: at the right and left edges the window stays on screen and Wisp stays put', () => {
  for (const cx of [1900, 20]) {
    const r = computePinLayout({ x: cx, y: 300 }, AREA);
    assert.ok(r.bounds.x >= 0 && r.bounds.x + r.bounds.width <= AREA.width, `window on screen at ${cx}`);
    const wispCx = r.bounds.x + r.layout.wispLeft + WISP_W / 2;
    assert.ok(wispCx - WISP_W / 2 >= 0 && wispCx + WISP_W / 2 <= AREA.width, 'Wisp fully visible');
    assert.equal(wispCx, r.anchor.x);
  }
});

test('layout: small work area shrinks the panel instead of leaving the screen', () => {
  const small: Rect = { x: 0, y: 0, width: 800, height: 500 };
  const r = computePinLayout({ x: 400, y: 250 }, small);
  assert.ok(r.bounds.y >= 0 && r.bounds.y + r.bounds.height <= 500, JSON.stringify(r.bounds));
  assert.ok(r.layout.panelMaxHeight < PANEL_H_MAX);
});

test('zones: Wisp, panel, and everything else', () => {
  const wisp = { x: 100, y: 0, width: WISP_W, height: WISP_H };
  const panel = { x: 10, y: WISP_H + GAP, width: 360, height: 300 };
  assert.equal(zoneAt({ x: 150, y: 50 }, wisp, panel), 'wisp');
  assert.equal(zoneAt({ x: 150, y: 200 }, wisp, panel), 'panel');
  assert.equal(zoneAt({ x: 150, y: 200 }, wisp, null), 'none', 'hidden panel area is click-through');
  assert.equal(zoneAt({ x: 5, y: 50 }, wisp, panel), 'none');
});

test('panel rect from the renderer is validated', () => {
  assert.deepEqual(parsePanelRect({ x: 1, y: 2, width: 3, height: 4 }), { x: 1, y: 2, width: 3, height: 4 });
  for (const bad of [null, 5, {}, { x: -1, y: 0, width: 5, height: 5 }, { x: 0, y: 0, width: NaN, height: 5 }, { x: 0, y: 0, width: 99999, height: 5 }, { x: '1', y: 0, width: 5, height: 5 }]) {
    assert.equal(parsePanelRect(bad), null);
  }
});

function harness(cursor: Point = { x: 0, y: 0 }) {
  const log: string[] = [];
  const sent: [string, unknown][] = [];
  let bounds: Rect = { x: 1400, y: 500, width: 380, height: 410 };
  const host: PinHost & { cursor: () => Point } = {
    win: {
      getBounds: () => bounds,
      setBounds: (b) => {
        bounds = b;
        log.push('bounds');
      },
      setIgnoreMouseEvents: (i) => log.push(`ignore:${i}`),
      setFocusable: (f) => log.push(`focusable:${f}`),
      focus: () => log.push('focus'),
      blur: () => log.push('blur'),
      setAlwaysOnTop: (on) => log.push(`top:${on}`),
    },
    workAreaFor: () => AREA,
    cursor: () => cursor,
    send: (c, p) => sent.push([c, p]),
  };
  return { host, log, sent, setCursor: (p: Point) => (cursor = p), bounds: () => bounds };
}

test('pin: click-through, not focusable, and Wisp stays where the ghost was', () => {
  const h = harness();
  const c = new PinController(h.host, 1_000_000);
  const before = { x: h.bounds().x + 190, y: h.bounds().y + 150 };
  const l = c.pin(410);
  assert.ok(h.log.includes('focusable:false') && h.log.includes('ignore:true') && h.log.includes('top:true'));
  const b = h.bounds();
  assert.equal(b.x + l.wispLeft + l.wispWidth / 2, before.x);
  assert.equal(b.y + l.wispTop + l.wispHeight / 2, before.y);
  c.dispose();
});

test('pin with the summary open: Wisp lands on the measured ghost centre, and unpin restores the card', () => {
  const h = harness();
  const c = new PinController(h.host, 1_000_000);
  const start = { ...h.bounds() };
  const ghost = { x: 190, y: 128 }; // measured in the packaged build with the summary open (not the default 150)
  const l = c.pin(720, ghost);
  const b = h.bounds();
  assert.equal(b.x + l.wispLeft + l.wispWidth / 2, start.x + ghost.x);
  assert.equal(b.y + l.wispTop + l.wispHeight / 2, start.y + ghost.y);
  c.unpin(410);
  assert.equal(h.bounds().x, start.x);
  assert.equal(h.bounds().y, start.y);
  c.dispose();
});

test('ghost point from the renderer is validated against the window size', () => {
  const win = { width: 380, height: 410 };
  assert.deepEqual(parseGhostPoint({ x: 190, y: 128 }, win), { x: 190, y: 128 });
  for (const bad of [null, 'x', {}, { x: -1, y: 5 }, { x: 5, y: 999 }, { x: NaN, y: 5 }, { x: '190', y: 128 }]) {
    assert.equal(parseGhostPoint(bad, win), null);
  }
});

test('hover over Wisp catches the mouse without taking focus; leaving restores click-through', () => {
  const h = harness();
  const c = new PinController(h.host, 1_000_000);
  const l = c.pin(410);
  const b = h.bounds();
  h.log.length = 0;
  h.setCursor({ x: b.x + l.wispLeft + 50, y: b.y + l.wispTop + 50 });
  assert.equal(c.tick(), 'wisp');
  assert.deepEqual(h.log, ['ignore:false'], 'hover must not call focus() or setFocusable(true)');
  assert.equal(c.isEngaged, false);
  h.setCursor({ x: b.x + 5, y: b.y + b.height - 5 });
  assert.equal(c.tick(), 'none');
  assert.equal(c.isInteractive, false);
  assert.ok(h.sent.some(([ch, p]) => ch === 'boo:pointer-zone' && p === 'wisp'));
  c.dispose();
});

test('moving from Wisp onto the panel keeps the window interactive the whole way', () => {
  const h = harness();
  const c = new PinController(h.host, 1_000_000);
  const l = c.pin(410);
  const b = h.bounds();
  const below = l.placement === 'below';
  const panelTop = below ? l.wispHeight + l.gap : l.wispTop - l.gap - 300;
  c.setPanelRect({ x: l.panelLeft, y: panelTop, width: l.panelWidth, height: 300 });
  const seen: string[] = [];
  const startY = below ? l.wispTop + l.wispHeight - 2 : l.wispTop + 2;
  for (let i = 0; i <= 8; i++) {
    h.setCursor({ x: b.x + l.panelLeft + 120, y: b.y + startY + (below ? i : -i) * 3 });
    seen.push(c.tick());
  }
  assert.ok(!seen.includes('none'), seen.join());
  c.dispose();
});

test('click or keyboard engages focus; losing focus returns to hover-only', () => {
  const h = harness();
  const c = new PinController(h.host, 1_000_000);
  c.pin(410);
  h.log.length = 0;
  c.setEngaged(true);
  assert.deepEqual(h.log, ['focusable:true', 'focus']);
  c.onBlur();
  assert.equal(c.isEngaged, false);
  assert.equal(h.log.at(-1), 'focusable:false');
  assert.deepEqual(h.sent.filter(([ch]) => ch === 'boo:pin-engage').map(([, p]) => p), [true, false]);
  c.dispose();
});

test('dragging forces the window interactive; drag end re-anchors and may flip the panel side', () => {
  const h = harness();
  const c = new PinController(h.host, 1_000_000);
  c.pin(410);
  c.dragStart();
  assert.equal(c.isInteractive, true);
  const b = h.bounds();
  // move the window to the bottom of the screen, as a drag would
  h.host.win.setBounds({ ...b, y: AREA.height - b.height + 200 });
  c.dragEnd();
  assert.equal(c.currentLayout?.placement, 'above');
  c.dispose();
});

test('unpin restores a normal focusable, interactive widget of the unpinned size', () => {
  const h = harness();
  const c = new PinController(h.host, 1_000_000);
  c.pin(410);
  h.log.length = 0;
  c.unpin(410);
  assert.ok(h.log.includes('ignore:false') && h.log.includes('focusable:true') && h.log.includes('top:false'));
  assert.deepEqual([h.bounds().width, h.bounds().height], [380, 410]);
  assert.equal(c.isPinned, false);
});
