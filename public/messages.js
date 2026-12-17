// Chat page: conversation list + thread, live over server-sent events, polite on phones.
(function () {
  const app = document.getElementById('msg'); if (!app) return;
  const me = { id: Number(app.dataset.me), name: app.dataset.name };
  const $ = id => document.getElementById(id);
  const list = $('msg-threads'), thread = $('msg-thread'), empty = $('msg-empty'), log = $('msg-log'), scroll = $('msg-scroll'), more = $('msg-more');
  const input = $('msg-input'), compose = $('msg-compose'), title = $('msg-title'), sub = $('msg-sub');
  const touch = matchMedia('(pointer: coarse)').matches;
  let state = { users: [], board: { unread: 0, last: null } };
  let peer = null, msgs = [], seen = new Set(), es = null, stateTimer = null;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const when = at => new Date(String(at).replace(' ', 'T') + 'Z');
  const sameDay = (a, b) => a.toDateString() === b.toDateString();
  const hm = d => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dayLabel = d => { const n = new Date(); if (sameDay(d, n)) return 'Today'; const y = new Date(n); y.setDate(n.getDate() - 1); if (sameDay(d, y)) return 'Yesterday'; return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }); };
  const ago = at => { const s = (Date.now() - when(at)) / 1000; if (s < 90) return 'now'; if (s < 3600) return Math.round(s / 60) + 'm'; if (s < 86400) return Math.round(s / 3600) + 'h'; const d = when(at); return sameDay(d, new Date()) ? hm(d) : d.toLocaleDateString([], { month: 'short', day: 'numeric' }); };
  const online = u => (Date.now() - when(u.seen)) < 3 * 60 * 1000;
  const api = (path, opts) => fetch(path, opts).then(r => { if (r.status === 401) { location.href = '/messages'; throw new Error('signed out'); } return r.json(); });

  // ---- layout: fill the visible viewport under the site header (keyboard-aware on phones) ----
  const header = document.querySelector('header.top');
  function size() {
    const vv = window.visualViewport; const h = vv ? vv.height : innerHeight;
    const top = header ? header.getBoundingClientRect().bottom : 0;
    const bar = document.querySelector('nav.main'); const barH = bar && getComputedStyle(bar).position === 'fixed' ? bar.offsetHeight : 0;
    app.style.setProperty('--msg-h', Math.max(240, h - Math.max(0, top) - barH) + 'px');
    if (vv && vv.offsetTop) window.scrollTo(0, 0);
  }
  size(); addEventListener('resize', size); if (window.visualViewport) { visualViewport.addEventListener('resize', size); visualViewport.addEventListener('scroll', size); }

  // ---- conversation list ----
  function renderList() {
    const b = state.board;
    const row = (href, name, meta, last, unread, dot) => `<a href="${href}" class="msg-row ${unread ? 'unread' : ''} ${peerKey() === href.slice(1) ? 'on' : ''}">
      <span class="msg-avatar ${dot === null ? 'board' : ''}">${dot === null ? '▣' : esc(name.trim()[0] || '?').toUpperCase()}${dot ? '<i class="dot"></i>' : ''}</span>
      <span class="msg-row-body"><b>${esc(name)}</b><small>${last ? esc(last) : '<em>No messages yet</em>'}</small></span>
      <span class="msg-row-side">${meta ? `<time>${esc(meta)}</time>` : ''}${unread ? `<span class="badge">${unread}</span>` : ''}</span></a>`;
    let html = row('#board', 'Family board', b.last ? ago(b.last.at) : '', b.last ? (b.last.mine ? 'You: ' : b.last.name + ': ') + b.last.body : '', b.unread, null);
    const us = state.users.slice().sort((x, y) => (y.last ? when(y.last.at) : 0) - (x.last ? when(x.last.at) : 0) || x.name.localeCompare(y.name));
    for (const u of us) html += row('#u' + u.id, u.name, u.last ? ago(u.last.at) : (online(u) ? 'online' : ''), u.last ? (u.last.mine ? 'You: ' : '') + u.last.body : '', u.unread, online(u));
    if (!state.users.length) html += '<p class="msg-hint small">Nobody else has picked a name yet. Tell the household to open <b>Chat</b> on their phone.</p>';
    list.innerHTML = html;
    const total = b.unread + state.users.reduce((a, u) => a + u.unread, 0);
    document.title = (total ? `(${total}) ` : '') + 'Chat · Project 52';
  }
  const peerKey = () => peer === null ? '' : peer === 0 ? 'board' : 'u' + peer;
  function refreshState() { clearTimeout(stateTimer); stateTimer = setTimeout(() => api('/api/messages/state').then(s => { state = s; renderList(); if (peer !== null) renderHead(); }).catch(() => {}), 80); }

  // ---- thread ----
  function renderHead() {
    if (peer === 0) { title.textContent = 'Family board'; sub.textContent = 'Everyone on the box can read this'; return; }
    const u = state.users.find(x => x.id === peer); title.textContent = u ? u.name : '…'; sub.textContent = u ? (online(u) ? 'online' : 'last seen ' + ago(u.seen)) : '';
  }
  function bubble(m, prev) {
    const d = when(m.at); let html = '';
    if (!prev || !sameDay(when(prev.at), d)) html += `<div class="msg-day"><span>${dayLabel(d)}</span></div>`;
    const cont = prev && prev.from === m.from && sameDay(when(prev.at), d) && (d - when(prev.at)) < 5 * 60 * 1000;
    html += `<div class="msg-b ${m.mine ? 'mine' : ''} ${cont ? 'cont' : ''}" data-id="${m.id}">${peer === 0 && !m.mine && !cont ? `<small class="who">${esc(m.name)}</small>` : ''}<div class="bubble">${esc(m.body)}</div><time>${hm(d)}</time></div>`;
    return html;
  }
  function renderLog() { let html = ''; for (let i = 0; i < msgs.length; i++) html += bubble(msgs[i], msgs[i - 1]); log.innerHTML = html || '<p class="msg-hint small center">Say hello.</p>'; more.hidden = msgs.length < 60; }
  const atBottom = () => scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 80;
  const toBottom = () => { scroll.scrollTop = scroll.scrollHeight; };
  function append(m) {
    if (seen.has(m.id)) return; seen.add(m.id);
    const stick = atBottom() || m.mine; const prev = msgs[msgs.length - 1]; msgs.push(m);
    if (msgs.length === 1) log.innerHTML = '';
    log.insertAdjacentHTML('beforeend', bubble(m, prev)); if (stick) toBottom();
  }
  function open(p) {
    peer = p; msgs = []; seen = new Set(); log.innerHTML = ''; app.classList.add('in-thread'); thread.hidden = false; empty.hidden = true; size(); renderHead(); renderList();
    api('/api/messages/thread?with=' + (p === 0 ? 'board' : p)).then(r => { msgs = r.messages; seen = new Set(msgs.map(m => m.id)); renderLog(); toBottom(); refreshState(); if (!touch) input.focus(); }).catch(() => {});
  }
  function close() { peer = null; app.classList.remove('in-thread'); thread.hidden = true; empty.hidden = false; size(); renderList(); }
  more.onclick = () => { if (!msgs.length) return; const h0 = scroll.scrollHeight; api(`/api/messages/thread?with=${peerKey() === 'board' ? 'board' : peer}&before=${msgs[0].id}`).then(r => { if (!r.messages.length) { more.hidden = true; return; } for (const m of r.messages) seen.add(m.id); msgs = r.messages.concat(msgs); renderLog(); scroll.scrollTop = scroll.scrollHeight - h0; more.hidden = r.messages.length < 60; }); };

  // ---- routing by hash so the phone's back button leaves the thread ----
  function route() { const h = location.hash.slice(1); if (h === 'board') open(0); else if (/^u\d+$/.test(h)) open(Number(h.slice(1))); else close(); }
  addEventListener('hashchange', route);
  $('msg-back').onclick = () => { if (history.length > 1) history.back(); else location.hash = ''; };

  // ---- composing ----
  function grow() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 140) + 'px'; }
  input.addEventListener('input', grow);
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !touch) { e.preventDefault(); compose.requestSubmit(); } });
  compose.addEventListener('submit', e => {
    e.preventDefault(); const body = input.value.trim(); if (!body || peer === null) return;
    input.value = ''; grow(); $('msg-send').disabled = true;
    api('/api/messages/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ with: peer === 0 ? 'board' : peer, body }) })
      .then(r => { if (r.error) { input.value = body; alert(r.error); return; } append({ ...r.message, mine: true }); refreshState(); })
      .catch(() => { input.value = body; }).finally(() => { $('msg-send').disabled = false; if (!touch) input.focus(); });
  });
  input.addEventListener('focus', () => setTimeout(() => { size(); if (atBottom()) toBottom(); }, 300));

  // ---- live updates ----
  function connect() {
    if (es) es.close(); es = new EventSource('/api/messages/stream');
    es.addEventListener('message', e => {
      const m = JSON.parse(e.data); const mine = m.from === me.id;
      const forThisThread = peer !== null && ((peer === 0 && m.to === 0) || (peer !== 0 && ((m.from === peer && m.to === me.id) || (mine && m.to === peer))));
      if (forThisThread) { append({ ...m, mine }); if (!mine && document.visibilityState === 'visible') api('/api/messages/read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ with: peer === 0 ? 'board' : peer }) }).catch(() => {}); }
      refreshState();
    });
    es.addEventListener('users', refreshState);
    es.onerror = () => { /* EventSource reconnects on its own; refresh when it does */ };
    es.onopen = () => { refreshState(); if (peer !== null && msgs.length) api(`/api/messages/thread?with=${peer === 0 ? 'board' : peer}&after=${msgs[msgs.length - 1].id}`).then(r => r.messages.forEach(append)).catch(() => {}); };
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { refreshState(); if (es && es.readyState === 2) connect(); } });
  setInterval(() => { if (document.visibilityState === 'visible') { renderList(); if (peer !== null) renderHead(); } }, 30000);   // keep "2m ago" honest

  api('/api/messages/state').then(s => { state = s; renderList(); route(); connect(); }).catch(() => {});
})();
