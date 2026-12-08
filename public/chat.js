// Conversational Ask widget. P52Chat(rootEl, { person, placeholder, starters })
// Keeps the thread in memory (and in sessionStorage per page), streams answers from /api/ask.
function P52Chat(root, opts = {}) {
  const key = 'p52chat:' + (opts.person || 'all');
  let history = []; try { history = JSON.parse(sessionStorage.getItem(key) || '[]'); } catch {}
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  root.classList.add('chat');
  root.innerHTML = `
    <div class="thread"></div>
    <form class="composer">
      <textarea rows="1" placeholder="${esc(opts.placeholder || 'Ask anything, then keep the conversation going…')}" ${opts.disabled ? 'disabled' : ''}></textarea>
      <button type="submit" ${opts.disabled ? 'disabled' : ''}>Send</button>
      <button type="button" class="ghost small newchat" title="Forget this conversation and start fresh">New</button>
    </form>
    ${opts.starters ? `<p class="small starters">${opts.starters.map(s => `<button type="button" class="chip" data-q="${esc(s)}">${esc(s)}</button>`).join(' ')}</p>` : ''}`;
  const thread = root.querySelector('.thread'), form = root.querySelector('.composer'), ta = form.querySelector('textarea');
  const save = () => { try { sessionStorage.setItem(key, JSON.stringify(history.slice(-12))); } catch {} };
  const render = (text) => { // light markdown: paragraphs, bullets, bold, [n] citations
    const lines = esc(text).split('\n'); let html = '', list = false;
    for (const l of lines) {
      const m = /^\s*[-*•]\s+(.*)/.exec(l);
      if (m) { if (!list) { html += '<ul>'; list = true; } html += '<li>' + m[1] + '</li>'; continue; }
      if (list) { html += '</ul>'; list = false; }
      if (/^\s*$/.test(l)) continue;
      if (/^(EVIDENCE|ANSWER):?\s*$/i.test(l.trim())) { html += '<p class="eyebrow">' + l.trim().replace(/:$/, '') + '</p>'; continue; }
      html += '<p>' + l.replace(/^(EVIDENCE|ANSWER):\s*/i, '<span class="eyebrow">$1</span> ') + '</p>';
    }
    if (list) html += '</ul>';
    return html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\[(\d+)\]/g, '<sup class="cite">[$1]</sup>');
  };
  const bubble = (role, html) => { const d = document.createElement('div'); d.className = 'msg ' + role; d.innerHTML = html; thread.appendChild(d); thread.scrollTop = thread.scrollHeight; return d; };
  for (const t of history) { bubble('user', '<p>' + esc(t.q) + '</p>'); bubble('bot', render(t.a || '')); }
  if (history.length) thread.scrollTop = thread.scrollHeight;
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  root.querySelector('.newchat').addEventListener('click', () => { history = []; save(); thread.innerHTML = ''; ta.focus(); });
  root.querySelectorAll('.chip').forEach(b => b.addEventListener('click', () => { ta.value = b.dataset.q; form.requestSubmit(); }));
  let busy = false, pending = null;
  form.addEventListener('submit', async e => {
    e.preventDefault(); if (busy) return;
    const q = ta.value.trim(); if (!q) return;
    ta.value = ''; ta.style.height = 'auto'; busy = true; form.querySelector('button[type=submit]').disabled = true;
    bubble('user', '<p>' + esc(q) + '</p>');
    const bot = bubble('bot', '<p class="thinking">Thinking…</p>');
    let text = '', extras = '', sources = '', action = null;
    try {
      const r = await fetch('/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q, person: opts.person || null, history, pending }) }); pending = null;
      const reader = r.body.getReader(), dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl; while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl); buf = buf.slice(nl + 1); if (!line) continue;
          const ev = JSON.parse(line);
          if (ev.confirm) pending = ev.confirm.token;
          if (ev.action) { if (ev.action.did && ev.action.tool) action = { tool: ev.action.tool, args: ev.action.args }; extras += '<div class="action' + (ev.action.did ? ' did' : '') + '">' + (ev.action.did ? '✓ ' : '') + esc(ev.action.text) + (ev.action.url ? ' <a href="' + ev.action.url + '">open →</a>' : '') + '</div>'; text = ''; }
          if (ev.guide) extras += '<div class="guidebox"><p class="eyebrow">From the guide · <a href="' + ev.guide.url + '">' + esc(ev.guide.title) + ' →</a></p><div class="guidetext prose-inline">' + ev.guide.html + '</div></div>';
          if (ev.facts) extras += '<div class="facts"><strong>What the drug reference says</strong><ul>' + ev.facts.map(f => '<li>' + esc(f.text) + ' <a href="' + f.url + '" class="small">' + esc(f.source) + '</a></li>').join('') + '</ul></div>';
          if (ev.sources && ev.sources.length) sources = '<p class="small sources">Sources: ' + ev.sources.map((s, i) => '<a href="' + s.url + '">[' + (i + 1) + '] ' + esc(s.title) + '</a>').join(' · ') + '</p>';
          if (ev.token) { text += ev.token; bot.innerHTML = extras + render(text); thread.scrollTop = thread.scrollHeight; }
          if (ev.final) { text = extras.includes('class="action') ? '' : ev.final; bot.innerHTML = extras + render(text) + (ev.struck && ev.struck.length ? '<p class="small struck">Removed ' + ev.struck.length + ' sentence(s) telling you to call or visit help: this box assumes there is none.</p>' : ''); }
          if (ev.error) { text += '\n[error: ' + ev.error + ']'; bot.innerHTML = extras + render(text); }
        }
      }
    } catch (err) { text += '\n[connection lost: ' + err.message + ']'; bot.innerHTML = extras + render(text); }
    bot.innerHTML = extras + render(text) + sources;
    history.push({ q, a: text || bot.querySelector('.action')?.textContent || '', action }); save();
    busy = false; form.querySelector('button[type=submit]').disabled = false; ta.focus();
    thread.scrollTop = thread.scrollHeight;
  });
  if (opts.initial) { ta.value = opts.initial; setTimeout(() => form.requestSubmit(), 50); }
  return { ask: q => { ta.value = q; form.requestSubmit(); } };
}
