#!/usr/bin/env node
// Render docs/banner.html to docs/banner.png (README header, 1600x560) and docs/social-preview.png (GitHub social preview, 1280x640)
// with headless Chrome, so the repo's banner shares the site's hero exactly. Usage: node scripts/make-banner.mjs
import { spawn } from 'node:child_process'; import { writeFileSync, existsSync } from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const CHROMES = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'];
const chromeBin = CHROMES.find(existsSync); if (!chromeBin) { console.error('Chrome or Chromium not found'); process.exit(1); }
const SHOTS = [['banner.png', '', 1600, 560], ['social-preview.png', '#social', 1280, 640]];
const port = 9440 + Math.floor(Math.random() * 100);
const chrome = spawn(chromeBin, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${port}`, '--user-data-dir=' + path.join(os.tmpdir(), 'p52-banner-' + process.pid), '--allow-file-access-from-files', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
try {
  for (const [file, hash, width, height] of SHOTS) {
    const url = 'file://' + path.join(ROOT, 'docs', 'banner.html') + hash;
    let target; for (let i = 0; i < 40 && !target; i++) { await sleep(250); try { target = await (await fetch(`http://127.0.0.1:${port}/json/new?` + encodeURIComponent(url), { method: 'PUT' })).json(); } catch {} }
    const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
    let id = 0; const call = (method, params = {}) => new Promise(res => { const mid = ++id; const hd = e => { const m = JSON.parse(e.data); if (m.id === mid) { ws.removeEventListener('message', hd); res(m.result); } }; ws.addEventListener('message', hd); ws.send(JSON.stringify({ id: mid, method, params })); });
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await sleep(1500);
    const r = await call('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 } });
    const out = path.join(ROOT, 'docs', file); writeFileSync(out, Buffer.from(r.data, 'base64')); console.log('wrote', out); ws.close();
  }
} finally { chrome.kill(); }
