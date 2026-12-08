// Tiny bit of progressive enhancement. Everything works without this file.
(function () {
  try { if (localStorage.theme) document.documentElement.dataset.theme = localStorage.theme; } catch (e) {}

  // Footer status: page count + uptime from the box.
  fetch('/api/status').then(r => r.json()).then(s => {
    const el = document.getElementById('status');
    const h = Math.floor(s.uptime / 3600), m = Math.floor((s.uptime % 3600) / 60);
    if (el) el.textContent = `${s.pages} guides · ${(s.documents || 0).toLocaleString()} library docs · up ${h}h ${m}m · ${String(s.host).replace(/\.local$/i,'')}${s.llm && s.llm.ok ? ' · model ready' : ' · no model'}`;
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
