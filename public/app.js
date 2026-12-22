// Tiny bit of progressive enhancement. Everything works without this file.
(function () {
  try { if (localStorage.theme) document.documentElement.dataset.theme = localStorage.theme; } catch (e) {}

  // Inputs with data-remember="key" keep their last value in this browser (who is writing on the calendar, for one).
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
  menus.forEach(m => m.addEventListener('toggle', () => { if (m.open) menus.forEach(o => { if (o !== m) o.open = false; }); }));
  document.addEventListener('click', e => { if (!e.target.closest('nav.main')) menus.forEach(m => m.open = false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') menus.forEach(m => m.open = false); });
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
