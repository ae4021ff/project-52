// Dashboard: keeps the page alive without reloading it. Every 10 s the box pings the internet (and one carrier in turn)
// and the card's heartbeat, sparkline and "N s ago" move; every 60 s the whole dashboard is re-rendered in place.
(function () {
  var root = function () { return document.getElementById('dash'); };
  if (!root()) return;
  var pings = [], cells = {}, timers = [];
  var fmtAge = function (iso) { var s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000)); return !isFinite(s) ? '' : s < 1 ? 'just now' : s < 60 ? s + ' s ago' : s < 3600 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago'; };

  function spark(pts, w, h) {
    w = w || 160; h = h || 28; pts = pts.slice(-40);
    var svg = '<svg class="spark" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" aria-hidden="true">';
    if (pts.length < 2) return svg + '</svg>';
    var max = Math.max(50, Math.max.apply(null, pts.map(function (p) { return p.ms || 0; }))), step = w / (pts.length - 1), segs = [], cur = [], miss = '';
    pts.forEach(function (p, i) {
      if (p.ok) cur.push((i * step).toFixed(1) + ',' + (h - 2 - (p.ms / max) * (h - 6)).toFixed(1));
      else { if (cur.length > 1) segs.push(cur); cur = []; miss += '<rect x="' + (i * step - 1.5).toFixed(1) + '" y="2" width="3" height="' + (h - 4) + '" rx="1" class="miss"/>'; }
    });
    if (cur.length > 1) segs.push(cur);
    return svg + miss + segs.map(function (s) { return '<polyline points="' + s.join(' ') + '" fill="none" vector-effect="non-scaling-stroke"/>'; }).join('') + '</svg>';
  }
  function paintNet() {
    var el = root().querySelector('[data-live=net]'); if (!el) return;
    var last = pings[pings.length - 1]; if (!last) return;
    el.innerHTML = '<span class="beat ' + (last.ok ? 'on' : 'miss') + '" aria-hidden="true"></span>' + spark(pings) +
      '<span class="live-txt">' + (last.ok ? '<b>' + last.ms + ' ms</b>' : '<b>no answer</b>') + ' · <span data-age="' + last.at + '">' + fmtAge(last.at) + '</span></span>';
    var big = el.closest('.tile') && el.closest('.tile').querySelector('.t-big'); if (big && last.ok && big.firstChild && big.firstChild.nodeType === 3) big.firstChild.nodeValue = String(last.ms);
    // restart the beat animation so it visibly thumps on each new ping
    var b = el.querySelector('.beat'); if (b) { b.classList.remove('thump'); void b.offsetWidth; b.classList.add('thump'); }
  }
  function paintCell() {
    Object.keys(cells).forEach(function (host) {
      var c = cells[host], el = root().querySelector('.carrier[data-host="' + host + '"]'); if (!el || !c) return;
      var dot = el.querySelector('.ev-dot'), mono = el.querySelector('.mono');
      var recent = !c.ok && c.lastOk && Date.now() - Date.parse(c.lastOk.at) < 180000;   // one miss is noise; three minutes of silence is news
      if (dot) dot.className = 'ev-dot ' + (c.ok ? 'ok' : recent ? 'warn' : 'crit');
      if (mono) mono.innerHTML = (c.ok ? c.ms + ' ms' : (c.error || 'no answer').replace(/</g, '&lt;') + (recent ? ' · last ' + c.lastOk.ms + ' ms' : '')) + ' · <span data-age="' + (c.ok || !recent ? c.at : c.lastOk.at) + '">' + fmtAge(c.ok || !recent ? c.at : c.lastOk.at) + '</span>';
    });
  }
  function tickAges() { root().querySelectorAll('[data-age]').forEach(function (el) { el.textContent = fmtAge(el.getAttribute('data-age')); }); var c = document.getElementById('dash-clock'); if (c) c.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }

  function ping() {
    return fetch('/api/ping', { headers: { 'X-Requested-With': 'fetch' } }).then(function (r) { return r.json(); }).then(function (j) {
      if (j.net) { pings.push(j.net); if (pings.length > 90) pings.shift(); }
      if (j.cells) cells = j.cells;
      paintNet(); paintCell();
    }).catch(function () { pings.push({ ok: false, ms: null, at: new Date().toISOString(), error: 'box unreachable' }); paintNet(); });
  }
  function redraw() {
    return fetch('/dashboard?partial=1', { headers: { 'X-Requested-With': 'fetch' } }).then(function (r) { return r.ok ? r.text() : Promise.reject(); }).then(function (html) {
      if (document.querySelector('nav.main details[open]')) return;   // never yank a menu out from under a finger
      var tmp = document.createElement('div'); tmp.innerHTML = html; var fresh = tmp.querySelector('#dash'); if (!fresh) return;
      root().replaceWith(fresh); wire(); paintNet(); paintCell(); tickAges();
    }).catch(function () {});
  }
  // burn-in guard: the dashboard sits on TVs for weeks, so the whole section drifts around a small circle, a few
  // pixels per step, one step a minute, eased so nobody sees it move. Static pixels never sit still for long.
  var SHIFT = 8, STEPS = 12, shiftN = 0;
  function shift() {
    var el = root(); if (!el) return;
    var a = (shiftN % STEPS) / STEPS * Math.PI * 2, x = Math.round(Math.cos(a) * SHIFT), y = Math.round(Math.sin(a) * SHIFT);
    el.style.transition = 'transform 3s ease-in-out'; el.style.transform = 'translate(' + x + 'px,' + y + 'px)';
  }
  setInterval(function () { if (document.hidden) return; shiftN++; shift(); }, 60000);
  function wire() {
    shift();
    var btn = document.getElementById('dash-refresh');
    if (btn) btn.addEventListener('click', function () { btn.disabled = true; btn.textContent = 'Checking…'; fetch('/api/pulse/refresh', { method: 'POST', headers: { 'X-Requested-With': 'fetch' } }).then(redraw, redraw); });
    setZoom(zoom);
    all('#dash [data-zoom]').forEach(function (z) { z.addEventListener('click', function () { setZoom(step(Number(z.getAttribute('data-zoom')))); }); });
    var fs = document.getElementById('dash-fs');
    if (fs) { if (!document.fullscreenEnabled) fs.hidden = true; fs.textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen'; fs.addEventListener('click', function () { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(function () {}); }); }
  }
  document.addEventListener('fullscreenchange', function () { document.body.classList.toggle('dash-fs', !!document.fullscreenElement); var fs = document.getElementById('dash-fs'); if (fs) fs.textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen'; });
  // zoom: scales the whole dashboard (tiles reflow), remembered per browser. No real floor: TV browsers
  // refuse their own zoom once a page is full screen, so the page must be able to shrink a long way itself.
  var MINZ = 0.1, MAXZ = 2, all = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };
  var zoom = 1; try { zoom = Math.min(MAXZ, Math.max(MINZ, Number(localStorage.getItem('p52:dash-zoom')) || 1)); } catch (e) {}
  var qz = /[?&]zoom=(\d+)/.exec(location.search); if (qz) zoom = Math.min(MAXZ, Math.max(MINZ, Number(qz[1]) / 100));   // /dashboard?zoom=50 for TV bookmarks
  var cssZoom = !!(window.CSS && CSS.supports && CSS.supports('zoom', '2'));
  function step(dir) { var st = zoom < 0.5 ? 0.05 : 0.1; return zoom + st * dir; }
  function setZoom(z) {
    zoom = Math.round(Math.min(MAXZ, Math.max(MINZ, z)) * 100) / 100;
    var m = document.querySelector('main');
    if (m) {
      if (cssZoom) { m.style.zoom = zoom === 1 ? '' : String(zoom); }
      else if (zoom === 1) { m.style.transform = ''; m.style.transformOrigin = ''; m.style.width = ''; m.style.marginBottom = ''; }
      else { m.style.transformOrigin = '0 0'; m.style.transform = 'scale(' + zoom + ')'; m.style.width = (100 / zoom) + '%'; m.style.marginBottom = -(m.offsetHeight * (1 - zoom)) + 'px'; }
    }
    // the buttons stay finger-sized however far the page shrinks, or nobody could zoom back in
    all('#dash .v-btns').forEach(function (g) { var inv = zoom < 1 ? 1 / zoom : 1; if (cssZoom) g.style.zoom = inv === 1 ? '' : String(inv); else { g.style.transformOrigin = '100% 50%'; g.style.transform = inv === 1 ? '' : 'scale(' + inv + ')'; } });
    all('#dash [data-zoom]').forEach(function (b) { var up = b.getAttribute('data-zoom') === '1'; b.disabled = up ? zoom >= MAXZ : zoom <= MINZ; b.title = (up ? 'Larger (+)' : 'Smaller (−)') + ' · now ' + Math.round(zoom * 100) + '%'; });
    try { if (zoom === 1) localStorage.removeItem('p52:dash-zoom'); else localStorage.setItem('p52:dash-zoom', String(zoom)); } catch (e) {}
  }
  document.addEventListener('keydown', function (e) { if (/input|textarea/i.test(document.activeElement.tagName) || e.metaKey || e.ctrlKey) return; if (e.key === '+' || e.key === '=') setZoom(step(1)); else if (e.key === '-') setZoom(step(-1)); else if (e.key === '0') setZoom(1); });
  document.addEventListener('keydown', function (e) { if (e.key === 'f' && !/input|textarea/i.test(document.activeElement.tagName) && !e.metaKey && !e.ctrlKey) { var fs = document.getElementById('dash-fs'); if (fs) fs.click(); } });

  // seed from what the box already remembers, then keep going
  fetch('/api/pulse').then(function (r) { return r.json(); }).then(function (j) { pings = j.pings || []; cells = j.cellPings || {}; paintNet(); paintCell(); }).catch(function () {}).then(ping);
  wire(); tickAges();
  timers.push(setInterval(function () { if (document.visibilityState === 'visible') ping(); }, 10000));
  timers.push(setInterval(function () { if (document.visibilityState === 'visible') redraw(); }, 60000));
  timers.push(setInterval(tickAges, 1000));
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { ping(); redraw(); } });
})();
