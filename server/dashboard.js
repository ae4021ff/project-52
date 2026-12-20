// The dashboard: one screen that answers "is everything pretty much fine?" The household's own numbers (water, food,
// fuel, medications, tasks) sit beside what the box can learn from public sources while it is online: internet and
// carrier reachability with evidence, the weather and official alerts here, earthquakes and disasters, world headlines,
// vulnerabilities under active attack. Offline, each outside tile shows its last known answer and how old it is.
import { escapeHtml as esc } from './markdown.js';

const GLYPH = { ok: '●', warn: '▲', crit: '✕', off: '○', idle: '○' };
const pill = (lvl, label) => `<span class="pill ${lvl}"><i aria-hidden="true">${GLYPH[lvl] || '○'}</i>${esc(label)}</span>`;
export function ago(isoStr, now = Date.now()) {
  const t = Date.parse(isoStr || ''); if (!Number.isFinite(t)) return 'never';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 50) return 'just now'; if (s < 3600) return `${Math.round(s / 60)} min ago`; if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.round(s / 86400); return d === 1 ? 'yesterday' : d < 14 ? `${d} days ago` : new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
}
const fmtDays = d => d === null || d === undefined ? '—' : !Number.isFinite(d) ? '∞' : d >= 99 ? '99+' : d >= 10 ? String(Math.round(d)) : d.toFixed(1);
const dayLevel = d => d === null || d === undefined ? 'off' : !Number.isFinite(d) ? 'ok' : d < 3 ? 'crit' : d < 7 ? 'warn' : 'ok';
const dayLabel = d => d === null || d === undefined ? 'Not tracked' : !Number.isFinite(d) ? 'Sustained' : d < 3 ? 'Critical' : d < 7 ? 'Low' : d < 14 ? 'Fine' : 'Good';
const worst = (...lv) => lv.includes('crit') ? 'crit' : lv.includes('warn') ? 'warn' : lv.includes('ok') ? 'ok' : 'off';
const fmtTime = (isoStr, tz) => { const t = Date.parse(isoStr || ''); if (!Number.isFinite(t)) return '—'; try { return new Date(t).toLocaleTimeString([], { timeZone: tz || undefined, hour: '2-digit', minute: '2-digit' }); } catch { return new Date(t).toISOString().slice(11, 16); } };
const sunAt = (min, tz) => { if (min == null) return '—'; const d = new Date(Date.UTC(2000, 0, 1, 0, Math.round(min))); try { return d.toLocaleTimeString('en-GB', { timeZone: tz || 'UTC', hour: '2-digit', minute: '2-digit' }); } catch { return `${Math.floor(min / 60) % 24}:${String(Math.round(min % 60)).padStart(2, '0')}`; } };
const ext = (href, label) => href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${label}</a>` : label;

// The live strip on the internet card: a heartbeat dot, a sparkline of the last pings, and the latest round trip. The browser
// keeps it moving (public/dashboard.js); this draws the same thing from what the server already has so the first paint is not empty.
export function sparkline(pings, w = 160, h = 28) {
  const pts = pings.slice(-40); if (pts.length < 2) return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"></svg>`;
  const max = Math.max(50, ...pts.map(p => p.ms || 0)); const step = w / (pts.length - 1);
  const line = pts.map((p, i) => p.ok ? `${(i * step).toFixed(1)},${(h - 2 - (p.ms / max) * (h - 6)).toFixed(1)}` : null);
  const segs = []; let cur = []; for (const pt of line) { if (pt) cur.push(pt); else { if (cur.length > 1) segs.push(cur); cur = []; } } if (cur.length > 1) segs.push(cur);
  const miss = pts.map((p, i) => p.ok ? '' : `<rect x="${(i * step - 1.5).toFixed(1)}" y="2" width="3" height="${h - 4}" rx="1" class="miss"/>`).join('');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${miss}${segs.map(sg => `<polyline points="${sg.join(' ')}" fill="none" vector-effect="non-scaling-stroke"/>`).join('')}</svg>`;
}
function liveNet(pings) {
  const last = pings[pings.length - 1];
  return `<div class="live" data-live="net"><span class="beat ${last ? (last.ok ? 'on' : 'miss') : ''}" aria-hidden="true"></span>${sparkline(pings)}<span class="live-txt">${last ? (last.ok ? `<b>${last.ms} ms</b> · <span data-age="${esc(last.at)}">just now</span>` : `<b>no answer</b> · <span data-age="${esc(last.at)}">just now</span>`) : 'pinging…'}</span></div>`;
}
function tile({ lvl, label, status, big, unit = '', why = '', evidence = [], href = '', foot = '', cls = '', live = '' }) {
  const inner = `<header><span class="t-label">${esc(label)}</span>${pill(lvl, status)}</header>
    ${big !== undefined && big !== null ? `<b class="t-big">${big}${unit ? `<small>${esc(unit)}</small>` : ''}</b>` : ''}
    ${live}
    ${why ? `<p class="t-why">${why}</p>` : ''}
    ${evidence.length ? `<ul class="t-ev">${evidence.map(e => `<li>${e}</li>`).join('')}</ul>` : ''}
    ${foot ? `<p class="t-foot">${foot}</p>` : ''}`;
  return href ? `<a class="tile ${lvl} ${cls}" href="${esc(href)}">${inner}</a>` : `<article class="tile ${lvl} ${cls}">${inner}</article>`;
}
function meter({ label, days, why, href, lvl = dayLevel(days), status = dayLabel(days) }) {
  const pct = days === null || days === undefined ? 0 : !Number.isFinite(days) ? 100 : Math.max(2, Math.min(100, days / 30 * 100));
  return `<a class="tile meter ${lvl}" href="${esc(href)}"><header><span class="t-label">${esc(label)}</span>${pill(lvl, status)}</header>
    <b class="t-big">${fmtDays(days)}<small>${days === null || days === undefined ? '' : !Number.isFinite(days) ? 'sustained' : 'days'}</small></b>
    <div class="bar" role="img" aria-label="${esc(label)}: ${fmtDays(days)} days of a 30-day target"><i style="width:${pct.toFixed(0)}%"></i></div>
    <p class="t-why">${why}</p></a>`;
}

export function dashboardPage({ s, u, pulse, house, box, sun, tz, now = new Date() }) {
  const p = pulse || {}; const net = p.internet, cell = p.cell, wx = p.weather, al = p.alerts, qk = p.quakes, gd = p.disasters, nw = p.news, cy = p.cyber;
  const haveLoc = s.lat !== '' && s.lon !== '' && Number.isFinite(Number(s.lat));
  const online = !!(net && net.up); const stale = x => x && x.error && x.at;   // has an answer, but the latest attempt failed
  const asOf = x => x && x.at ? `as of ${ago(x.at, now.getTime())}` : 'not yet checked';
  const attention = [];   // reasons the verdict is not "all quiet", in order of weight

  // ---- outside world tiles ----
  let internetTile;
  if (!net) internetTile = tile({ lvl: 'off', label: 'Internet', status: 'Not checked yet', why: 'The box checks a few well-known hosts every 15 minutes.' });
  else if (net.up) {
    const cf = net.probes.find(x => x.colo);
    const lastPing = (p.pings || []).filter(x => x.ok).pop();
    internetTile = tile({ lvl: net.strong ? 'ok' : 'warn', label: 'Internet', status: net.strong ? 'Up' : 'Partly up', big: lastPing && Date.parse(lastPing.at) > Date.parse(net.at) ? lastPing.ms : net.ms, unit: 'ms', live: liveNet(p.pings || []),
      why: `${net.answered} of ${net.of} independent hosts answered${net.dns.ok ? `, name lookup in ${net.dns.ms} ms` : ', name lookup failed'}.`,
      evidence: net.probes.map(x => `<span class="ev-dot ${x.ok ? 'ok' : 'crit'}"></span>${esc(x.name)} ${x.ok ? `<span class="mono">${x.ms} ms · HTTP ${x.status}</span>` : `<span class="mono">${esc(x.error || 'no answer')}</span>`}`)
        .concat(cf ? [`<span class="ev-dot ok"></span><span>Reached Cloudflare's <b>${esc(cf.colo)}</b> data centre; its clock ${net.skew === 0 ? 'agrees with ours' : `is ${Math.abs(net.skew)} s ${net.skew > 0 ? 'ahead of' : 'behind'} ours`}</span>`] : []),
      foot: `Checked ${ago(net.at, now.getTime())}` });
    if (!net.strong) attention.push(['warn', `Internet is only partly reachable (${net.answered} of ${net.of} hosts).`]);
  } else {
    internetTile = tile({ lvl: 'warn', label: 'Internet', status: 'Down', big: '0', unit: `of ${net.of}`, live: liveNet(p.pings || []), why: `No host answered${p.downSince ? `. Down since ${fmtTime(p.downSince, tz)} (${ago(p.downSince, now.getTime())})` : ''}.`,
      evidence: net.probes.map(x => `<span class="ev-dot crit"></span>${esc(x.name)} <span class="mono">${esc(x.error || 'no answer')}</span>`), foot: `Checked ${ago(net.at, now.getTime())}. Everything on this box keeps working.` });
    attention.push(['warn', `The internet connection is down${p.downSince ? ` (since ${fmtTime(p.downSince, tz)})` : ''}.`]);
  }

  let cellTile;
  if (!cell || !cell.carriers) cellTile = tile({ lvl: 'off', label: 'Mobile carriers', status: online ? 'Not checked yet' : 'Needs internet', why: `Reaches the carriers' own networks (${esc((p.cellHosts || []).join(', ') || 'none set')}).` });
  else {
    const lvl = stale(cell) || !online ? 'off' : cell.up ? (cell.answered === cell.of ? 'ok' : 'warn') : 'crit';
    cellTile = tile({ lvl, label: 'Mobile carriers', status: lvl === 'off' ? 'Last known' : cell.up ? 'Answering' : 'Not answering', big: `${cell.answered}<small class="of">/${cell.of}</small>`, unit: 'carriers up',
      why: `<span data-live="cell">${cell.carriers.map(c => { const lp = p.cellPings && p.cellPings[c.host]; const cur = lp && Date.parse(lp.at) > Date.parse(c.at || cell.at) ? lp : c; const recent = !cur.ok && cur.lastOk && now.getTime() - Date.parse(cur.lastOk.at) < 180000; return `<span class="carrier" data-host="${esc(c.host)}"><span class="ev-dot ${cur.ok ? 'ok' : recent ? 'warn' : 'crit'}"></span>${esc(c.name)} <span class="mono">${cur.ok ? `${cur.ms} ms` : recent ? `${esc(cur.error || 'no answer')} · last ${cur.lastOk.ms} ms` : esc(cur.error || 'no answer')}${cur.at ? ` · <span data-age="${esc(cur.ok || !recent ? cur.at : cur.lastOk.at)}">${ago(cur.ok || !recent ? cur.at : cur.lastOk.at, now.getTime())}</span>` : ''}</span></span>`; }).join(' &nbsp; ')}</span>`,
      foot: `${asOf(cell)}. Proves the carriers' networks are up, not the tower nearest you: a phone with bars is the local proof.` });
    if (online && !cell.up) attention.push(['warn', 'Mobile carrier networks are not answering.']);
  }

  let wxTile;
  if (!haveLoc) wxTile = tile({ lvl: 'off', label: 'Weather here', status: 'No location', why: 'Set your coordinates in <a href="/settings">Settings</a> to see current conditions and official alerts.' });
  else if (!wx) wxTile = tile({ lvl: 'off', label: 'Weather here', status: online ? 'Not checked yet' : 'Needs internet', why: 'Current conditions from Open-Meteo and alerts from the National Weather Service appear here while online.' });
  else {
    const items = al && al.items ? al.items : [];
    const sev = items.some(a => /extreme/i.test(a.severity)) ? 'crit' : items.some(a => /severe/i.test(a.severity)) ? 'crit' : items.length ? 'warn' : 'ok';
    const lvl = stale(wx) && !online ? 'off' : sev;
    wxTile = tile({ lvl, label: 'Weather here', status: lvl === 'off' ? 'Last known' : items.length ? `${items.length} alert${items.length > 1 ? 's' : ''}` : al && al.covered === false ? 'No alert feed' : 'No alerts', big: u.temp(wx.tempC), unit: wx.text,
      why: `Feels like ${u.temp(wx.feelsC)} · wind ${u.kmh(wx.windKmh)}${wx.gustKmh >= 40 ? `, gusts ${u.kmh(wx.gustKmh)}` : ''} · humidity ${wx.humidity}% · today ${u.temp(wx.loC)} to ${u.temp(wx.hiC)}${wx.rainPct > 20 ? `, ${wx.rainPct}% chance of rain` : ''} · tomorrow ${u.temp(wx.tomorrow.loC)} to ${u.temp(wx.tomorrow.hiC)}.`,
      evidence: items.slice(0, 4).map(a => `<span class="ev-dot ${/extreme|severe/i.test(a.severity) ? 'crit' : 'warn'}"></span><b>${esc(a.event)}</b> ${a.severity ? `<span class="mono">${esc(a.severity)}</span>` : ''}${a.ends ? ` until ${fmtTime(a.ends, tz)}` : ''}${a.sender ? ` <span class="muted">· ${esc(a.sender.replace(/^NWS\s*/, 'NWS '))}</span>` : ''}`),
      foot: `${asOf(wx)}${al && al.covered === false ? ' · official alerts are only available for the United States' : ''}`, href: '/weather' });
    for (const a of items.slice(0, 3)) attention.push([/extreme|severe/i.test(a.severity) ? 'crit' : 'warn', `${a.event} in effect${a.ends ? ` until ${fmtTime(a.ends, tz)}` : ''}.`]);
  }

  let earthTile;
  if (!qk && !gd) earthTile = tile({ lvl: 'off', label: 'Earthquakes & disasters', status: online ? 'Not checked yet' : 'Needs internet', why: 'Earthquakes of magnitude 4.5+ in the last 24 hours (USGS) and the UN\'s red and orange disaster alerts (GDACS).' });
  else {
    const near = qk && qk.nearby ? qk.nearby : [], red = gd ? gd.red : 0, orange = gd ? gd.orange : 0;
    const lvl = !online && (stale(qk) || stale(gd)) ? 'off' : near.some(q => q.km <= 300 && q.mag >= 5) ? 'crit' : (near.length || red) ? 'warn' : 'ok';
    const ev = [];
    if (qk) { for (const q of near.slice(0, 2)) ev.push(`<span class="ev-dot ${q.mag >= 5 && q.km <= 300 ? 'crit' : 'warn'}"></span>${ext(q.url, `<b>M${q.mag.toFixed(1)}</b> ${esc(q.place)}`)} <span class="mono">${u.km(q.km)} away · ${ago(q.at, now.getTime())}</span>`);
      for (const q of (qk.top || []).slice(0, near.length ? 2 : 3)) if (!near.includes(q)) ev.push(`<span class="ev-dot ${q.mag >= 6 ? 'warn' : 'ok'}"></span>${ext(q.url, `<b>M${q.mag.toFixed(1)}</b> ${esc(q.place)}`)} <span class="mono">${ago(q.at, now.getTime())}</span>`); }
    if (gd) for (const d of (gd.items || []).slice(0, near.length ? 1 : 2)) { let t = d.title.replace(/\s+\d{2}\/\d{2}\/\d{4}.*$/, '').replace(/\s*\(.*?\)/g, ''); if (t.length > 90) t = t.slice(0, 87).replace(/,?\s+\S*$/, '') + '…'; ev.push(`<span class="ev-dot ${d.level === 'red' ? 'crit' : 'warn'}"></span>${ext(d.link, esc(t))} <span class="mono">${esc(d.level)}</span>`); }
    earthTile = tile({ lvl, label: 'Earthquakes & disasters', status: lvl === 'off' ? 'Last known' : near.length ? `${near.length} nearby` : red ? `${red} red alert${red > 1 ? 's' : ''}` : 'Nothing near you', big: qk ? qk.count : '—', unit: `quakes M4.5+ in 24 h${qk && qk.major ? `, ${qk.major} of them M6+` : ''}`,
      why: gd ? `GDACS disaster alerts worldwide: <b>${red}</b> red, <b>${orange}</b> orange.${near.length ? '' : ' None of the quakes were within ' + u.km(800) + ' of you.'}` : '', evidence: ev, foot: asOf(qk || gd) });
    for (const q of near.slice(0, 2)) attention.push([q.mag >= 5 && q.km <= 300 ? 'crit' : 'warn', `M${q.mag.toFixed(1)} earthquake ${esc(q.place)}, ${u.km(q.km)} away, ${ago(q.at, now.getTime())}.`]);
  }

  // ---- household ----
  const h = house; const w = h.water, f = h.food, fu = h.fuel.gen;
  const medDays = h.meds.length ? (h.medsVital.length && Number.isFinite(h.vitalMinDays) ? h.vitalMinDays : h.meds.filter(m => m.days !== null).reduce((a, m) => Math.min(a, m.days), Infinity)) : null;
  const medsLvl = !h.meds.length ? 'off' : h.medsCritical.length ? 'crit' : h.medsLow.length || h.medsUnknown.length ? 'warn' : 'ok';
  const medsStatus = !h.meds.length ? 'None listed' : h.medsCritical.length ? `${h.medsCritical.length} under a week` : h.medsLow.length ? `${h.medsLow.length} under 3 weeks` : h.medsUnknown.length ? `${h.medsUnknown.length} uncounted` : 'Stocked';
  const supplies = [
    meter({ label: 'Water', days: w.items ? w.days : null, href: '/inventory#water', why: w.items ? `${w.exact ? '' : '≈'}${u.litres(w.litres)} stored for ${w.heads} at ${u.litres(w.lpd)} a day${w.yield > 0 ? ` + ${u.litres(w.yield)}/day from your source` : ''}` : 'No water in the inventory yet' }),
    meter({ label: 'Food', days: f.items ? f.days : null, href: '/inventory#food', why: f.items ? `${Math.round(f.kcal / 1000)}k kcal for ${f.heads} at ${Math.round(f.kcalPerPerson)} a day${f.unknown.length ? ` · ${f.unknown.length} item${f.unknown.length > 1 ? 's' : ''} uncounted` : ''}` : 'No food in the inventory yet' }),
    meter({ label: 'Generator fuel', days: fu.litres > 0 ? fu.days : null, href: '/inventory#fuel', why: fu.litres > 0 ? `${u.litres(fu.litres)} ${esc(fu.fuel)} at ${fu.hours} h a day` : Object.keys(h.fuel.by).length ? `Other fuel on hand: ${Object.entries(h.fuel.by).map(([k, v]) => `${esc(k)} ${['wood', 'charcoal', 'other'].includes(k) ? Math.round(v) : u.litres(v)}`).join(', ')}` : 'No fuel in the inventory yet' }),
    meter({ label: 'Medications', days: medDays === Infinity ? null : medDays, href: '/people', lvl: medsLvl, status: medsStatus,
      why: !h.meds.length ? 'Add medications on each profile' : h.medsVital.length ? `${h.medsVital.length} marked critical: ${h.medsVital.slice(0, 3).map(m => esc(m.name)).join(', ')}${h.medsVital.length > 3 ? '…' : ''}` : `${h.meds.length} medication${h.meds.length > 1 ? 's' : ''} across the household${h.medsUnknown.length ? `, ${h.medsUnknown.length} without a count` : ''}` }),
  ];
  if (h.medsCritical.length) attention.push(['crit', `${h.medsCritical.length} medication${h.medsCritical.length > 1 ? 's' : ''} under a week: ${h.medsCritical.slice(0, 3).map(m => `${esc(m.name)} (${esc(m.person)})`).join(', ')}.`]);
  if (w.items && Number.isFinite(w.days) && w.days < 7) attention.push([w.days < 3 ? 'crit' : 'warn', `Water runs out in ${fmtDays(w.days)} days.`]);
  if (f.items && Number.isFinite(f.days) && f.days < 7) attention.push([f.days < 3 ? 'crit' : 'warn', `Food runs out in ${fmtDays(f.days)} days.`]);
  if (h.medsLow.length) attention.push(['warn', `${h.medsLow.length} medication${h.medsLow.length > 1 ? 's' : ''} under three weeks.`]);
  if (h.tasks && h.tasks.overdue) attention.push(['warn', `${h.tasks.overdue} overdue task${h.tasks.overdue > 1 ? 's' : ''}.`]);
  if (h.expiring.length) attention.push(['warn', `${h.expiring.length} inventory item${h.expiring.length > 1 ? 's' : ''} expiring within 30 days.`]);
  const smallTiles = [
    tile({ lvl: h.expiring.length ? 'warn' : 'ok', label: 'Expiring soon', status: h.expiring.length ? 'Check' : 'Clear', big: h.expiring.length || '0', unit: 'items in 30 days', href: '/inventory', why: h.expiring.length ? h.expiring.slice(0, 3).map(i => esc(i.name)).join(', ') + (h.expiring.length > 3 ? '…' : '') : 'Nothing in the inventory expires this month.' }),
    tile({ lvl: h.tasks.overdue ? 'crit' : h.tasks.open ? 'warn' : 'ok', label: 'Tasks', status: h.tasks.overdue ? `${h.tasks.overdue} overdue` : h.tasks.open ? 'Open' : 'Done', big: h.tasks.open || '0', unit: 'open', href: '/tasks', why: h.tasks.next ? `Next: ${esc(h.tasks.next.title.slice(0, 60))}${h.tasks.next.due ? ` · due ${esc(h.tasks.next.due)}` : ''}` : 'Nothing on the list.' }),
    tile({ lvl: 'ok', label: 'At home', status: `${h.residents} resident${h.residents === 1 ? '' : 's'}`, big: h.residents, unit: `${h.pets ? `+ ${h.pets} pet${h.pets > 1 ? 's' : ''}` : 'people'}`, href: '/people', why: h.away ? `${h.away} tracked but living elsewhere.` : 'Everyone tracked lives here.' }),
  ];

  // ---- feeds ----
  const newsList = nw && nw.items && nw.items.length ? `<ol class="feed">${nw.items.slice(0, 12).map(i => `<li>${ext(i.link, esc(i.title))}<span class="f-meta">${esc(i.source)}${i.at ? ' · ' + ago(i.at, now.getTime()) : ''}</span></li>`).join('')}</ol>`
    : `<p class="empty">${online ? 'Headlines have not been fetched yet.' : 'No headlines stored yet. They are fetched whenever the box is online.'}</p>`;
  const newsFoot = nw ? `${asOf(nw)}${nw.feeds ? ` · ${nw.answering} of ${nw.feeds} sources answering · ${(nw.stored || 0).toLocaleString()} items saved` : ''} · <a href="/news">All news →</a>` : '';
  const cyberList = cy && cy.items && cy.items.length ? `<ol class="feed cve">${cy.items.slice(0, 8).map(i => `<li><span class="cve-id mono">${ext('https://nvd.nist.gov/vuln/detail/' + encodeURIComponent(i.id), esc(i.id))}</span>${i.ransomware ? '<span class="tag crit">ransomware</span>' : ''}<b>${esc(i.vendor)} ${esc(i.product)}</b><span>${esc(i.name)}</span><span class="f-meta">added ${esc(i.added)}${i.due ? ' · patch by ' + esc(i.due) : ''}</span></li>`).join('')}</ol>`
    : `<p class="empty">${online ? 'Not fetched yet.' : 'Nothing stored yet. Fetched whenever the box is online.'}</p>`;

  // ---- verdict ----
  const lvl = attention.some(a => a[0] === 'crit') ? 'crit' : attention.length ? 'warn' : (net ? 'ok' : 'idle');
  const headline = lvl === 'crit' ? 'Needs attention' : lvl === 'warn' ? (attention.length === 1 && /internet/.test(attention[0][1]) ? 'Quiet, offline' : 'Mostly fine') : lvl === 'ok' ? 'All quiet' : 'Getting ready';
  const verdictWhy = attention.length ? `<ul class="v-list">${attention.slice(0, 5).map(a => `<li class="${a[0]}"><i aria-hidden="true">${GLYPH[a[0]]}</i>${a[1]}</li>`).join('')}</ul>` : `<p>${net ? 'Internet up, carriers answering, nothing official in effect here, supplies fine, nothing overdue.' : 'The first outside check runs a few seconds after the box starts.'}</p>`;

  const dateLine = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', timeZone: tz || undefined });
  const timeLine = fmtTime(now.toISOString(), tz);
  const sunLine = sun ? `sunrise ${sunAt(sun.riseUTC, tz)} · sunset ${sunAt(sun.setUTC, tz)}` : '';

  return `
<section class="dash" id="dash" data-checked="${esc(p.at || '')}">
<header class="dash-head">
  <div class="dash-title">
    <p class="eyebrow">Household dashboard · ${esc(dateLine)} · <span id="dash-clock">${esc(timeLine)}</span></p>
    <h1>${esc(s.household_name || 'Our household')}</h1>
    <p class="dash-sub">${[s.location_name ? esc(s.location_name) : '', sunLine].filter(Boolean).join(' · ')}</p>
  </div>
  <div class="verdict ${lvl}">
    <div class="v-head"><i aria-hidden="true">${GLYPH[lvl] || '○'}</i><b>${headline}</b></div>
    ${verdictWhy}
    <div class="v-tools"><span>${p.at ? `Outside world checked ${ago(p.at, now.getTime())}` : 'Not checked yet'}${p.running ? ' · checking now…' : ''}</span><span class="v-btns"><button type="button" id="dash-refresh" class="small">Check now</button><button type="button" id="dash-fs" class="small" title="Fill the screen (Esc leaves)">Full screen</button><span class="zoom" role="group" aria-label="Zoom"><button type="button" class="small" data-zoom="-1" title="Smaller (−)" aria-label="Zoom out">−</button><button type="button" class="small" data-zoom="1" title="Larger (+)" aria-label="Zoom in">+</button></span></span></div>
  </div>
</header>

<h2 class="eyebrow">Outside</h2>
<div class="tiles world">${internetTile}${cellTile}${wxTile}${earthTile}</div>

<h2 class="eyebrow">Supplies <span class="eyebrow-note">bars show days against a 30-day target</span></h2>
<div class="tiles supplies">${supplies.join('')}</div>
<div class="tiles small3">${smallTiles.join('')}</div>

<div class="dash-cols">
  <section class="panel-card">
    <header><h2><a href="/news">World headlines</a></h2>${nw && nw.at ? pill(online && !stale(nw) ? 'ok' : 'off', online && !stale(nw) ? 'Live' : 'Last known') : pill('off', 'Waiting')}</header>
    ${newsList}
    <p class="t-foot">${newsFoot}</p>
  </section>
  <section class="panel-card">
    <header><h2>Exploited vulnerabilities</h2>${cy && cy.at ? pill(online && !stale(cy) ? (cy.ransomware ? 'warn' : 'ok') : 'off', online && !stale(cy) ? `${cy.week} added this week` : 'Last known') : pill('off', 'Waiting')}</header>
    ${cy && cy.at ? `<p class="t-why">CISA's Known Exploited Vulnerabilities catalogue: <b>${cy.catalog.toLocaleString()}</b> entries, <b>${cy.week}</b> added in the last 7 days${cy.ransomware ? `, <b>${cy.ransomware}</b> ransomware-linked in the last two weeks` : ''}. These are the ones attackers are using right now, which is what matters for the phones, routers and laptops in this house.</p>` : ''}
    ${cyberList}
    <p class="t-foot">${cy ? asOf(cy) : ''}${cy && cy.released ? ` · catalogue released ${ago(cy.released, now.getTime())}` : ''}</p>
  </section>
</div>

<h2 class="eyebrow">This box</h2>
<div class="chips">
  <span class="chip"><i class="ev-dot ok"></i>Up ${esc(box.uptime)}</span>
  <span class="chip"><i class="ev-dot ${box.llm ? 'ok' : 'warn'}"></i>${box.llm ? `Assistant ready · ${esc(box.model)}` : 'Assistant model not loaded'}</span>
  <span class="chip"><i class="ev-dot ok"></i>${box.pages} guides · ${box.documents.toLocaleString()} library documents</span>
  ${box.wifi ? `<span class="chip"><i class="ev-dot ${box.wifi.on ? 'ok' : 'off'}"></i>${box.wifi.on ? `Hotspot “${esc(box.wifi.ssid)}” · ${box.wifi.clients} device${box.wifi.clients === 1 ? '' : 's'}` : 'Hotspot off'}</span>` : ''}
  <span class="chip"><i class="ev-dot ${box.lastBackup ? 'ok' : 'warn'}"></i>${box.lastBackup ? `Backup ${ago(box.lastBackup, now.getTime())}` : 'No backup on this box yet'}</span>
  ${box.updateAvailable ? `<a class="chip warn" href="/update"><i class="ev-dot warn"></i>Update available</a>` : `<span class="chip"><i class="ev-dot ok"></i>Version ${esc(box.version)}</span>`}
  <span class="chip"><i class="ev-dot ${box.load > box.cpus ? 'warn' : 'ok'}"></i>Load ${box.load.toFixed(2)} · ${Math.round(box.freeMem / 1e6)} MB free</span>
</div>
<p class="small dash-src">Sources: Cloudflare, Google and GitHub for reachability · the carriers' own sites · Open-Meteo · US National Weather Service · USGS · GDACS · BBC, NPR and Al Jazeera · CISA KEV. Nothing about this household is sent to any of them beyond the coordinates in Settings, used for the weather and alerts.</p>
</section>
`;
}
