// Renders Wisp (the existing ghost artwork, idle face) to assets/icon.png and assets/icon.ico using Electron itself.
//   npx.cmd electron scripts/make-icon.cjs
'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 230" width="256" height="256">
<defs><radialGradient id="body" cx="40%" cy="30%" r="80%"><stop offset="0" stop-color="#fff"/><stop offset=".65" stop-color="#ece6ff"/><stop offset="1" stop-color="#c9bcff"/></radialGradient></defs>
<rect x="-10" y="-10" width="220" height="250" rx="0" fill="none"/>
<ellipse cx="40" cy="128" rx="12" ry="8" fill="#e4dcff" transform="rotate(25 40 128)"/>
<ellipse cx="160" cy="128" rx="12" ry="8" fill="#e4dcff" transform="rotate(-25 160 128)"/>
<path fill="url(#body)" stroke="#8f6bff" stroke-width="4" d="M38 108 C38 52 66 22 100 22 C134 22 162 52 162 108 L162 178 Q146 204 131 178 Q115 204 100 178 Q85 204 69 178 Q54 204 38 178 Z"/>
<path d="M96 24 Q92 10 104 8 Q110 10 106 17" fill="none" stroke="#c9bcff" stroke-width="5" stroke-linecap="round"/>
<ellipse cx="62" cy="116" rx="9" ry="5.5" fill="#ff9bd2" opacity=".55"/><ellipse cx="138" cy="116" rx="9" ry="5.5" fill="#ff9bd2" opacity=".55"/>
<ellipse cx="80" cy="94" rx="9.5" ry="11.5" fill="#2a1745"/><circle cx="83" cy="89" r="3.6" fill="#fff"/>
<ellipse cx="120" cy="94" rx="9.5" ry="11.5" fill="#2a1745"/><circle cx="123" cy="89" r="3.6" fill="#fff"/>
<path d="M88 120 Q100 132 112 120" fill="none" stroke="#2a1745" stroke-width="4.5" stroke-linecap="round"/>
</svg>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 256, height: 256, show: false, transparent: true, frame: false, webPreferences: { offscreen: false } });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<html><body style="margin:0;background:transparent">${SVG}</body></html>`));
  await new Promise((r) => setTimeout(r, 300));
  const png = (await win.webContents.capturePage({ x: 0, y: 0, width: 256, height: 256 })).toPNG();
  const dir = path.join(__dirname, '..', 'assets');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'icon.png'), png);
  // ICO with one 256x256 PNG image (supported by Windows Vista and later).
  const head = Buffer.alloc(22);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
  head[6] = 0; head[7] = 0; head[8] = 0; head[9] = 0; // 0 = 256
  head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12);
  head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);
  fs.writeFileSync(path.join(dir, 'icon.ico'), Buffer.concat([head, png]));
  console.log(`icon.png ${png.length} bytes`);
  app.quit();
});
