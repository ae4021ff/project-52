#!/usr/bin/env node
// Render docs/install-guide.html to a PDF with headless Chrome (branding identical to the site).
//   node scripts/make-install-pdf.mjs [out.pdf]
import { spawn } from 'node:child_process'; import { writeFileSync, existsSync } from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const out = process.argv[2] || path.join(ROOT, 'docs', 'Project-52-Install-Guide.pdf');
const CHROMES = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', 'C:\\\\Program Files\\\\Google\\\\Chrome\\\\Application\\\\chrome.exe'];
const chromeBin = CHROMES.find(existsSync); if (!chromeBin) { console.error('Chrome or Chromium not found'); process.exit(1); }
const port = 9340 + Math.floor(Math.random() * 100);
const chrome = spawn(chromeBin, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, '--user-data-dir=' + path.join(os.tmpdir(), 'p52-pdf-' + process.pid), '--allow-file-access-from-files', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
try {
  const url = 'file://' + path.join(ROOT, 'docs', 'install-guide.html');
  let target; for (let i = 0; i < 40 && !target; i++) { await sleep(250); try { target = await (await fetch(`http://127.0.0.1:${port}/json/new?` + encodeURIComponent(url), { method: 'PUT' })).json(); } catch {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const call = (method, params = {}) => new Promise(res => { const mid = ++id; const hd = e => { const m = JSON.parse(e.data); if (m.id === mid) { ws.removeEventListener('message', hd); res(m.result); } }; ws.addEventListener('message', hd); ws.send(JSON.stringify({ id: mid, method, params })); });
  await sleep(2500);
  const r = await call('Page.printToPDF', { printBackground: true, preferCSSPageSize: true, marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0, displayHeaderFooter: false });
  writeFileSync(out, Buffer.from(r.data, 'base64')); console.log('wrote', out); ws.close();
} finally { chrome.kill(); }
