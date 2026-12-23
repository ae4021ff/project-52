// Tiny bit of progressive enhancement. Everything works without this file.
(function () {
  try { if (localStorage.theme) document.documentElement.dataset.theme = localStorage.theme; } catch (e) {}

  // ⌘K / Ctrl+K: jump to any page or search everything, from anywhere.
  (function () {
    var pal = document.getElementById('pal'); if (!pal) return;
    var q = document.getElementById('pal-q'), list = document.getElementById('pal-list'), sel = 0, items = [], timer, seq = 0;
    var pages = [].slice.call(document.querySelectorAll('nav.main .panel a, nav.main a.ask')).map(function (a) {
      var b = a.querySelector('b'), s = a.querySelector('small'), ic = a.querySelector('.p-ic, .m-ic');
      return { title: b ? b.textContent : a.textContent.trim(), desc: s ? s.textContent : '', href: a.getAttribute('href'), icon: ic ? ic.innerHTML : '', kind: 'Page' };
    });
    var esc = function (t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    function draw() {
      if (!items.length) { list.innerHTML = '<li class="p-empty">Nothing matches. Press ↵ to search the whole box for it.</li>'; return; }
      var html = '', lastKind = '';
      items.forEach(function (it, i) {
        if (it.group !== lastKind) { html += '<li class="p-h">' + esc(it.group) + '</li>'; lastKind = it.group; }
        html += '<li class="' + (i === sel ? 'on' : '') + '" data-i="' + i + '"><span class="p-ic">' + (it.icon || '<span>›</span>') + '</span><span class="p-t"><b>' + esc(it.title) + '</b>' + (it.desc ? '<small>' + esc(it.desc) + '</small>' : '') + '</span><span class="p-k">' + esc(it.kind) + '</span></li>';
      });
      list.innerHTML = html;
      var on = list.querySelector('li.on'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
    }
    function local(t) {
      t = t.toLowerCase().trim(); if (!t) return pages.slice(0, 9).map(function (p) { return Object.assign({ group: 'Pages' }, p); });
      var words = t.split(/\s+/);
      return pages.filter(function (p) { var hay = (p.title + ' ' + p.desc).toLowerCase(); return words.every(function (w) { return hay.indexOf(w) >= 0; }); }).slice(0, 6).map(function (p) { return Object.assign({ group: 'Pages' }, p); });
    }
    function update() {
      var t = q.value; items = local(t); sel = 0; draw();
      clearTimeout(timer); if (t.trim().length < 2) return;
      var mine = ++seq;
      timer = setTimeout(function () {
        fetch('/api/search?q=' + encodeURIComponent(t.trim())).then(function (r) { return r.json(); }).then(function (d) {
          if (mine !== seq) return;
          var hits = (d.top ? [d.top] : []).concat(d.results || []).filter(function (r, i, arr) { return arr.findIndex(function (x) { return x.url === r.url; }) === i; }).slice(0, 8);
          items = items.concat(hits.map(function (r) { return { group: 'Search results', title: r.title, desc: (r.snippet || '').replace(/[#*_`>\n]+/g, ' ').replace(/\s+/g, ' ').slice(0, 110), href: r.url, kind: r.label || r.kind || r.source || '', icon: '' }; }));
          if (items.length) items.push({ group: 'Search results', title: 'See every result for “' + t.trim() + '”', desc: '', href: '/search?q=' + encodeURIComponent(t.trim()), kind: 'Search', icon: '<span>⌕</span>' });
          draw();
        }).catch(function () {});
      }, 160);
    }
    function open() { pal.hidden = false; q.value = ''; update(); setTimeout(function () { q.focus(); }, 0); }
    function close() { pal.hidden = true; }
    function go() { var it = items[sel]; if (it) location.href = it.href; else if (q.value.trim()) location.href = '/search?q=' + encodeURIComponent(q.value.trim()); }
    document.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); pal.hidden ? open() : close(); return; }
      if (pal.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); if (items.length) { sel = (sel + 1) % items.length; draw(); } }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { sel = (sel - 1 + items.length) % items.length; draw(); } }
      else if (e.key === 'Enter') { e.preventDefault(); go(); }
    });
    q.addEventListener('input', update);
    list.addEventListener('click', function (e) { var li = e.target.closest('li[data-i]'); if (li) { sel = Number(li.dataset.i); go(); } });
    pal.addEventListener('click', function (e) { if (e.target === pal) close(); });
    document.querySelectorAll('[data-pal]').forEach(function (b) { b.addEventListener('click', open); });
    document.querySelectorAll('[data-pal-focus]').forEach(function (i) { i.addEventListener('focus', function () { if (matchMedia('(min-width: 760px)').matches) { i.blur(); open(); } }); });
    if (!/Mac|iPhone|iPad/.test(navigator.platform)) document.querySelectorAll('.pal-btn kbd').forEach(function (k) { k.textContent = 'Ctrl K'; });
  })();

  // Inputs with data-remember="key\" keep their last value in this browser (who is writing on the calendar, for one).
  document.querySelectorAll('input[data-remember]').forEach(function (el) {
    var k = el.getAttribute('data-remember');
    try { if (!el.value && localStorage.getItem(k)) el.value = localStorage.getItem(k); } catch (e) {}
    if (el.form) el.form.addEventListener('submit', function () { try { el.value.trim() ? localStorage.setItem(k, el.value.trim()) : localStorage.removeItem(k); } catch (e) {} });
  });

  // Footer status: page count + uptime from the box.
  fetch('/api/status').then(r => r.json()).then(s => {
    const el = document.getElementById('status');
    const h = Math.floor(s.uptime / 3600), m = Math.floor((s.uptime % 3600) / 60);
    if (el) el.textContent = `${s.pages} guides · ${(s.documents || 0).toLocaleString()} library docs · up ${h}h ${m}m · ${String(s.host).replace(/\.local$/i,'')}${s.llm && s.llm.ok ? ' · model ready' : ' · no model'}`;
    if (el && s.updateAvailable && !/^\/update/.test(location.pathname)) { const a = document.createElement('a'); a.href = '/update'; a.className = 'update-nudge'; a.textContent = '↑ update available'; el.after(' · ', a); }
  }).catch(() => {});

  // Menus: one open at a time; tap outside or Escape closes.
  const menus = [...document.querySelectorAll('nav.main details.menu')];
  const wide = { matches: false, addEventListener() {} };   // every width uses flyouts now: the rail on a computer, the tab bar on a phone
  const sidebar = () => { menus.forEach(m => { m.open = wide.matches; if (wide.matches) m.querySelector('summary').tabIndex = -1; else m.querySelector('summary').removeAttribute('tabindex'); }); };
  sidebar(); wide.addEventListener('change', sidebar);
  menus.forEach(m => m.addEventListener('toggle', () => { if (wide.matches) { if (!m.open) m.open = true; return; } if (m.open) menus.forEach(o => { if (o !== m) o.open = false; }); }));
  document.addEventListener('click', e => { if (!wide.matches && !e.target.closest('nav.main')) menus.forEach(m => m.open = false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !wide.matches) menus.forEach(m => m.open = false); });
  // Badges: what needs attention, straight in the menu.
  fetch('/api/nav').then(r => r.json()).then(n => {
    const set = (el, v, cls) => { if (!el) return; el.textContent = v; el.className = 'badge' + (v ? ' show' : '') + (cls ? ' ' + cls : ''); };
    const vals = { chat: [n.chat, ''], tasks: [n.tasks.overdue || n.tasks.open, n.tasks.overdue ? 'crit' : ''], update: [n.updateAvailable ? '↑' : '', ''], meds: [n.meds, 'crit'], expiring: [n.expiring, ''] };
    document.querySelectorAll('[data-badge]').forEach(el => { const [v, c] = vals[el.dataset.badge] || ['', '']; set(el, v || '', c); });
    // Update banner under the header on every page; dismiss remembers that version, a newer one brings it back.
    if (n.update && !/^\/update/.test(location.pathname)) {
      let seen = ''; try { seen = localStorage.getItem('p52:update-dismissed') || ''; } catch (e) {}
      if (seen !== n.update.sha) {
        const strip = document.createElement('div'); strip.className = 'upd-strip'; strip.setAttribute('role', 'status');
        const when = n.update.date ? new Date(n.update.date).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '';
        strip.innerHTML = '<span class="upd-strip-icon">↑</span><span class="upd-strip-text"><b>A new version of Project 52 is available</b>' + (when ? ' <span class="small">· ' + when + '</span>' : '') + '</span><a class="upd-strip-btn" href="/update">Update now</a><button class="upd-strip-x" type="button" aria-label="Dismiss" title="Not now">✕</button>';
        strip.querySelector('.upd-strip-x').addEventListener('click', () => { strip.remove(); try { localStorage.setItem('p52:update-dismissed', n.update.sha); } catch (e) {} });
        const header = document.querySelector('header.top'); if (header) header.after(strip); else document.body.prepend(strip);
      }
    }
    document.querySelectorAll('[data-badge-group]').forEach(el => { const keys = el.dataset.badgeGroup.split(' '); let total = 0, crit = false; for (const k of keys) { const [v, c] = vals[k] || ['']; if (v === '↑') { total = total || '↑'; } else if (v) { total = (total === '↑' ? 0 : total) + v; } if (c === 'crit' && v) crit = true; } set(el, total || '', crit ? 'crit' : ''); });
  }).catch(() => {});

  // "/" focuses search from anywhere.
  document.addEventListener('keydown', e => {
    if (e.key === '/' && !/input|textarea/i.test(document.activeElement.tagName)) {
      e.preventDefault();
      document.querySelector('.search input')?.focus();
    }
  });

  // Remember checked task-list boxes per page (checklists you can tick off).
  const key = 'tasks:' + location.pathname;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(key) || '{}'); } catch (e) {}
  document.querySelectorAll('li.task input').forEach((box, i) => {
    if (saved[i] !== undefined) box.checked = saved[i];
    box.addEventListener('change', () => {
      saved[i] = box.checked;
      try { localStorage.setItem(key, JSON.stringify(saved)); } catch (e) {}
    });
  });
})();

// Steppers (− n +): change on screen at once, save in the background a moment later, never reload the page.
(function () {
  const post = (url, body) => fetch(url, { method: 'POST', body: new URLSearchParams(body), headers: { 'X-Requested-With': 'fetch' } }).then(r => r.ok ? r.json() : Promise.reject(new Error(r.status)));
  document.querySelectorAll('form.stepper').forEach(form => {
    const input = form.querySelector('input:not([type=hidden])'); if (!input) return;
    const field = input.name; const status = form.querySelector('[data-role=status]'); let timer = null, inflight = null;
    const paint = () => {
      if (form.dataset.kind !== 'days') return;
      const v = input.value.trim(); const d = v === '' ? null : Number(v);
      form.classList.remove('crit', 'warn', 'ok', 'unknown'); form.classList.add(d === null || !Number.isFinite(d) ? 'unknown' : d <= 7 ? 'crit' : d <= 21 ? 'warn' : 'ok');
      if (status) status.textContent = d === null || !Number.isFinite(d) ? 'not set' : d <= 7 ? 'under a week' : d <= 21 ? 'under 3 wks' : 'days';
    };
    const save = (delayMs) => {
      clearTimeout(timer); form.classList.add('saving');
      timer = setTimeout(() => {
        const value = input.value.trim(); if (value === '' || !Number.isFinite(Number(value))) { form.classList.remove('saving'); return; }
        inflight = post(form.action, { [field]: value }).then(() => { form.classList.remove('saving'); form.classList.add('saved'); setTimeout(() => form.classList.remove('saved'), 800); })
          .catch(() => { form.classList.remove('saving'); form.classList.add('error'); if (status) status.textContent = 'not saved'; });
      }, delayMs);
    };
    form.querySelectorAll('button[name=delta]').forEach(b => b.addEventListener('click', e => {
      e.preventDefault(); const cur = Number(input.value) || 0; input.value = String(Math.max(0, cur + Number(b.value))); paint(); save(500);
    }));
    input.addEventListener('input', () => { paint(); save(900); });
    form.addEventListener('submit', e => { e.preventDefault(); paint(); save(0); });
  });
  document.querySelectorAll('form.toggle').forEach(form => {
    const box = form.querySelector('input[type=checkbox]'); if (!box) return;
    box.addEventListener('change', () => { post(form.action, { on: box.checked ? '1' : '0' }).then(() => { const tag = form.closest('tr')?.querySelector('.tag.crit'); if (box.checked && !tag) { const t = document.createElement('span'); t.className = 'tag crit'; t.textContent = 'critical'; form.closest('tr').querySelector('td strong')?.after(' ', t); } if (!box.checked && tag) tag.remove(); }).catch(() => { box.checked = !box.checked; }); });
  });
})();

// Live preview for Settings → Accent colour: mirrors accentCss() on the server so the readable text/side tokens follow the swatch.
window.p52Accent = hex => {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); if (rgb.some(Number.isNaN)) return;
  const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const con = (a, b) => { const x = lum(a) + .05, y = lum(b) + .05; return x > y ? x / y : y / x; };
  const readable = (c, bg, to, min = 4.5) => { let o = c; for (let i = 0; i < 30 && con(o, bg) < min; i++) o = mix(o, to, .1); return o; };
  const hx = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const light = document.documentElement.dataset.theme === 'light' || (document.documentElement.dataset.theme !== 'dark' && matchMedia('(prefers-color-scheme: light)').matches);
  const c = light ? mix(rgb, [22, 28, 40], lum(rgb) > .5 ? .38 : .16) : rgb;
  const st = document.documentElement.style; st.setProperty('--accent', hx(c)); st.setProperty('--accent-ink', lum(c) > .4 ? '#06101a' : '#ffffff');
  st.setProperty('--accent-text', hx(light ? readable(c, [243, 245, 249], [6, 16, 26]) : readable(c, [11, 14, 20], [255, 255, 255])));
  st.setProperty('--accent-side', hx(readable(rgb, [11, 15, 22], [255, 255, 255], 6)));
};
