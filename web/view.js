// view.js: ledger-report layout for the School Litigation Desk.
// Cases read like a printed report: one chapter per grade, ruled ledger rows, and the
// full record opening inline under its row. Firms, Trends, Sources and Scoring are
// report pages. State, filters, status, letters and exports come from core.js.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const data = window.__DATA__ || { meta: {}, leads: [], sources: [], rules: [], grades: [], firms: [] };
  const fmt = LeadCore.formatters(data.meta || {});
  const cfg = window.LEAD_CONFIG(data, fmt);
  const core = LeadCore.create(data, cfg);
  const { esc, n0, date, short } = fmt;
  const M = data.meta || {};
  const L = cfg.labels;
  const GRADES = (data.grades || []).map((g) => g.g);
  const PER_CHAPTER = 60;
  let open = null; const showAll = new Set();

  // ------------------------------------------------------------ source health
  // meta.health comes from the collector: one status per source per scan.
  const HL = M.health || null;
  const LEVEL = { ok: 'ok', partial: 'note', delayed: 'note', capped: 'wait', paused: 'wait', down: 'bad', auth: 'bad', manual: 'manual' };
  const SHORT = { ok: 'Connected', partial: 'Deferred lookups', delayed: 'Delayed', capped: 'Rate limited', paused: 'Waiting', down: 'Not responding', auth: 'Key refused', manual: 'Manual' };
  const when = (t) => (t ? new Date(t).toLocaleString(M.locale || 'en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never');
  // Collector details give times as 'YYYY-MM-DD HH:MM UTC'; show them in the reader's time.
  const localTimes = (t) => String(t || '').replace(/(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) UTC/g, (m, d, h) => when(`${d}T${h}:00Z`));
  const differs = (a, b) => a && b && Math.abs(Date.parse(a) - Date.parse(b)) > 60e3;
  const mark = (status) => `<i class="sm sm-${LEVEL[status] || 'manual'}" aria-hidden="true"></i>`;
  function healthLine() {
    if (!HL) return '';
    const auto = HL.sources.filter((x) => x.status !== 'manual');
    const bad = auto.filter((x) => LEVEL[x.status] === 'bad'), wait = auto.filter((x) => LEVEL[x.status] === 'wait'), note = auto.filter((x) => LEVEL[x.status] === 'note');
    const [st, text] = bad.length ? ['down', `${bad.length} source${bad.length > 1 ? 's' : ''} not responding`]
      : wait.length ? ['capped', `${wait.length} source${wait.length > 1 ? 's' : ''} rate limited, earlier pull shown`]
      : note.length ? ['partial', 'Sources connected, some lookups deferred'] : ['ok', 'Sources connected'];
    return ` <span aria-hidden="true">&middot;</span> <a href="#sources" class="hlink">${mark(st)}${text}</a> <span class="muted">checked ${when(HL.at)}</span>`;
  }

  // ------------------------------------------------------------ header
  function renderMeta() {
    $('sub').textContent = M.subtitle || '';
    $('asof').innerHTML = `Snapshot ${date(M.asOf)} <span aria-hidden="true">&middot;</span> filed ${short(M.from)} to ${short(M.asOf)}${healthLine()}`;
    $('figs').innerHTML = cfg.figures(data.leads).map(([n, t]) => `<div><dd>${n0(n)}</dd><dt>${esc(t)}</dt></div>`).join('');
    $('footer').innerHTML = cfg.footer();
    if (M.sample) {
      const s = $('sample'); s.hidden = false;
      s.innerHTML = '<b>Sample data.</b> Every school, law firm, attorney, phone number and docket on this page is invented for layout review. Real cases replace it when the collectors finish.';
      document.title = 'Sample data | ' + document.title;
    }
  }

  // ------------------------------------------------------------ filters (built once, counts updated in place)
  function pickSummary(g) {
    const sel = core.F.sets[g.key]; const all = g.def || g.order;
    if (sel.size === g.order.length || (g.def && sel.size === all.length && all.every((v) => sel.has(v)))) return 'All';
    if (!sel.size) return 'None';
    if (sel.size <= 2) return [...sel].map((v) => (g.labels && g.labels[v]) || v).join(', ');
    return `${sel.size} of ${g.order.length}`;
  }
  function buildFilters() {
    $('groups').innerHTML = core.groups.map((g) => `<details class="pick" data-g="${esc(g.key)}"><summary>${esc(g.label)} <span class="val"></span></summary>
      <div class="menu"><div class="menu-acts"><button type="button" data-all="${esc(g.key)}">All</button><button type="button" data-none="${esc(g.key)}">None</button></div>
      ${g.order.map((k) => `<label class="opt"><input type="checkbox" data-g="${esc(g.key)}" value="${esc(k)}"><span>${esc((g.labels && g.labels[k]) || k)}</span><span class="n"></span></label>`).join('')}</div></details>`).join('');
    syncFilters();
  }
  function syncFilters() {
    for (const g of core.groups) {
      const c = core.counts(g.key);
      const box = document.querySelector(`.pick[data-g="${CSS.escape(g.key)}"]`); if (!box) continue;
      box.querySelector('.val').textContent = pickSummary(g);
      box.classList.toggle('narrowed', pickSummary(g) !== 'All');
      box.querySelectorAll('input').forEach((i) => { i.checked = core.F.sets[g.key].has(i.value); const n = c[i.value] || 0; i.closest('.opt').querySelector('.n').textContent = n0(n); i.closest('.opt').classList.toggle('zero', !n); });
    }
  }

  // ------------------------------------------------------------ the ledger
  const counselOf = (l) => l.contacts.find((c) => c.role === 'Plaintiff counsel') || l.contacts.find((c) => /counsel/i.test(c.role) && (c.org || c.name));
  function row(l) {
    const c = counselOf(l);
    const areas = (l.f.areas || []).map(L.areaLabel);
    return `<tr class="case${open === l.id ? ' is-open' : ''}" data-id="${esc(l.id)}" tabindex="0" aria-expanded="${open === l.id}">
      <td class="filed">${short(l.date)}<span class="l2">${l.age === 0 ? 'today' : l.age + 'd ago'}</span></td>
      <td class="who"><b>${esc(l.title)}</b><span class="l2">${esc(L.EVENT[l.f.event] || '')} &middot; ${esc(L.KIND[l.f.schoolKind] || '')}</span></td>
      <td>${esc(l.city || '')}<span class="l2">${esc(l.stateName || '')}</span></td>
      <td>${esc(areas[0] || '')}<span class="l2">${areas.length > 1 ? '+ ' + esc(areas.slice(1).join(', ')) : '&nbsp;'}</span></td>
      <td>${c ? `${esc(c.org || c.name)}<span class="l2">${esc(c.role)}</span>` : `<span class="muted">${l.f.proSe ? 'Self-represented' : 'None on file yet'}</span><span class="l2">&nbsp;</span>`}</td>
      <td class="num score">${l.score}</td>
      <td class="st">${core.statusOf(l) === core.statuses[0] ? '<span class="muted">New</span>' : `<span class="status">${esc(core.statusOf(l))}</span>`}</td></tr>` +
      (open === l.id ? `<tr class="record-row"><td colspan="7">${record(l)}</td></tr>` : '');
  }
  function renderLedger() {
    const rows = core.view();
    $('count').innerHTML = `<b>${n0(rows.length)}</b> of ${n0(data.leads.length)} cases`;
    if (!rows.length) { $('ledger').innerHTML = '<p class="empty">No cases match these filters. <button type="button" class="link" data-reset>Clear filters</button></p>'; return; }
    $('ledger').innerHTML = GRADES.map((g) => {
      const list = rows.filter((l) => l.grade === g); if (!list.length) return '';
      const shown = showAll.has(g) ? list : list.slice(0, PER_CHAPTER);
      return `<section class="chapter" aria-labelledby="ch-${g}">
        <header class="chapter-head"><h2 id="ch-${g}"><span class="grade g-${g}">${g}</span>Grade ${g}</h2><p>${esc(cfg.gradeAction[g] || '')}</p><span class="tally">${n0(list.length)} ${list.length === 1 ? 'case' : 'cases'}</span></header>
        <div class="scroll"><table class="ledger"><thead><tr><th scope="col">Filed</th><th scope="col">Defendant</th><th scope="col">Court</th><th scope="col">Claim</th><th scope="col">Counsel</th><th scope="col" class="num">Score</th><th scope="col">Status</th></tr></thead>
        <tbody>${shown.map(row).join('')}</tbody></table></div>
        ${list.length > shown.length ? `<button type="button" class="link more" data-more="${g}">Show all ${n0(list.length)} grade ${g} cases</button>` : ''}
      </section>`;
    }).join('');
    if (open) wireRecord(core.byId(open));
  }

  // ------------------------------------------------------------ record (opens inline)
  const dl = (pairs) => '<dl class="facts">' + pairs.filter((x) => x[1] !== '' && x[1] != null && x[1] !== false).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('') + '</dl>';
  function counselBlock(c) {
    return `<div class="counsel"><p class="role">${esc(c.role)}</p><p class="firm">${esc(c.org || c.name)}</p>${c.org && c.name ? `<p>${esc(c.name)}</p>` : ''}${c.address ? `<p class="muted">${esc(c.address)}</p>` : ''}
      <p class="reach">${c.phone ? `<a href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">${esc(c.phone)}</a>` : ''}${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ''}${!c.phone && !c.email ? '<span class="muted">Phone and email not in the archive yet; on the PACER docket.</span>' : ''}</p></div>`;
  }
  function record(l) {
    const cs = l.contacts.filter((c) => /counsel/i.test(c.role) && (c.org || c.name));
    const recips = cfg.letters.recipients(l);
    const slip = `<div class="slip" aria-label="Matched expertise">
      <p class="slip-title">Matched expertise</p>
      <ul>${(l.products || []).map((p) => `<li><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title)}</a><span class="lead" aria-hidden="true"></span><span>service page</span></li>`).join('')}</ul>
      <ul class="slip-meta"><li><span>Case</span><span class="lead" aria-hidden="true"></span><span class="mono">${esc(l.f.docket || '')}</span></li>
      <li><span>Grade</span><span class="lead" aria-hidden="true"></span><span>${l.grade}, score ${l.score}</span></li>
      <li><span>Next step</span><span class="lead" aria-hidden="true"></span><span>${esc(cfg.gradeAction[l.grade] || '')}</span></li></ul></div>`;
    return `<div class="record" id="rec-${esc(l.id)}">
      ${l.f.sample ? '<p class="sample-note">Sample record. Invented for layout review.</p>' : ''}
      <div class="rec-main">
        <h3>Why now</h3><p class="why">${esc(cfg.whyNow(l))}</p>
        <h3>Counsel on the docket</h3>
        ${cs.length ? `<div class="counsel-grid">${cs.map(counselBlock).join('')}</div>` : `<p class="muted">${l.f.proSe ? 'The plaintiff is representing themselves. Watch the docket for counsel.' : 'No attorney on file yet. The PACER docket (paid, per page) shows counsel once they appear.'}</p>`}
        <h3>Draft letter</h3>
        ${recips.length > 1 ? `<div class="seg" role="group" aria-label="Letter recipient">${recips.map((r, i) => `<button type="button" data-w="${r.key}" aria-pressed="${i === 0}">${esc(r.label)}</button>`).join('')}</div>` : `<p class="muted small">${esc(recips[0].label)}</p>`}
        <textarea class="letter" aria-label="Draft letter" spellcheck="true"></textarea>
        <div class="acts"><button class="btn" type="button" data-copy>Copy letter</button><button class="btn ghost" type="button" data-sender aria-expanded="false">Sender details</button></div>
        <div class="senderbox" hidden>${dl([['Your name', 'name'], ['Title', 'title'], ['Phone', 'phone'], ['Email', 'email']].map(([k, f]) => [k, `<input type="text" data-s="${f}" value="${esc(core.sender[f] || '')}" aria-label="${k}">`]))}<p class="muted small">Saved in this browser only.</p></div>
      </div>
      <aside class="rec-side">
        ${slip}
        <h3>Outreach</h3>
        <select data-status aria-label="Outreach status">${core.statuses.map((s) => `<option${core.statusOf(l) === s ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select>
        <textarea data-note rows="3" placeholder="Notes, saved in this browser" aria-label="Notes">${esc(core.noteOf(l))}</textarea>
        <h3>Record</h3>${dl(cfg.record(l))}
        <h3>Why grade ${l.grade}</h3><ol class="pts">${(l.why || []).map((r) => `<li><b class="${r.pts < 0 ? 'neg' : ''}">${r.pts > 0 ? '+' : ''}${r.pts}</b><span>${esc(r.label)}</span></li>`).join('')}<li class="total"><b>${l.score}</b><span>Score</span></li></ol>
        ${(l.links || []).length ? `<p class="links">${l.links.map((k) => `<a href="${esc(k.url)}" target="_blank" rel="noopener">${esc(k.label)}</a>`).join('')}</p>` : ''}
      </aside></div>`;
  }
  function wireRecord(l) {
    const box = $('rec-' + l.id); if (!box) return;
    const recips = cfg.letters.recipients(l);
    let who = recips[0].key;
    const letter = box.querySelector('.letter');
    const fill = () => { letter.value = cfg.letters.draft(l, who, core.sender); };
    fill();
    box.querySelectorAll('.seg button').forEach((b) => { b.onclick = () => { who = b.dataset.w; box.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); fill(); }; });
    box.querySelector('[data-copy]').onclick = (e) => navigator.clipboard.writeText(letter.value).then(() => { e.target.textContent = 'Copied'; setTimeout(() => { e.target.textContent = 'Copy letter'; }, 1500); });
    box.querySelector('[data-sender]').onclick = (e) => { const s = box.querySelector('.senderbox'); s.hidden = !s.hidden; e.target.setAttribute('aria-expanded', String(!s.hidden)); };
    box.querySelectorAll('[data-s]').forEach((i) => { i.oninput = () => { core.setSender(i.dataset.s, i.value); fill(); }; });
    box.querySelector('[data-status]').onchange = (e) => core.setStatus(l, e.target.value);
    box.querySelector('[data-note]').onchange = (e) => core.setNote(l, e.target.value);
  }
  function toggle(id, scroll) {
    open = open === id ? null : id;
    if (open) history.replaceState(null, '', '#cases/' + encodeURIComponent(open));
    else history.replaceState(null, '', '#cases');
    renderLedger();
    const tr = document.querySelector(`tr.case[data-id="${CSS.escape(id)}"]`);
    if (tr) { if (scroll) tr.scrollIntoView({ block: 'start' }); tr.focus({ preventScroll: true }); }
  }

  // ------------------------------------------------------------ Firms
  function renderFirms() {
    const byId = Object.fromEntries(data.leads.map((l) => [l.id, l]));
    // Each firm's cases, newest first; the newest one gives the firm's latest filing date.
    const F = (data.firms || []).map((f) => {
      const cs = f.cases.map((id) => byId[id]).filter(Boolean).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      return { ...f, list: cs, last: cs[0] || null };
    });
    const ORDER = {
      cases: (a, b) => b.cases.length - a.cases.length || (b.last ? b.last.date : '').localeCompare(a.last ? a.last.date : '') || a.name.localeCompare(b.name),
      last: (a, b) => (b.last ? b.last.date : '').localeCompare(a.last ? a.last.date : '') || b.cases.length - a.cases.length || a.name.localeCompare(b.name),
    };
    const sideN = (f, s) => f.sides[s] || 0;
    $('view-firms').innerHTML = `<h2>Law firms</h2>
      <p class="lede">Every firm on a case in this snapshot, ranked by how many of these cases it handles, with the date of its most recent filing. A firm that keeps filing or defending school cases is a standing relationship, not a single lead.</p>
      <div class="tools"><label><span class="sr">Search firms</span><input type="search" id="fq" placeholder="Search firm, attorney, state"></label><label><span class="sr">Sort firms</span><select id="fs"><option value="cases">Most cases first</option><option value="last">Most recent filing first</option></select></label><span class="muted" id="fn"></span><button class="btn ghost" type="button" id="fcsv">Export firms (CSV)</button></div>
      <div class="scroll"><table class="ledger firms"><thead><tr><th scope="col">Firm</th><th scope="col">Latest filing</th><th scope="col">Side</th><th scope="col" class="num">Cases</th><th scope="col">States</th><th scope="col">Areas</th><th scope="col">Contact</th></tr></thead><tbody id="frows"></tbody></table></div>`;
    let fopen = null;
    const draw = () => {
      const q = $('fq').value.trim().toUpperCase();
      const list = F.filter((f) => !q || [f.name, ...(f.attorneys || []), ...f.states].join(' ').toUpperCase().includes(q)).sort(ORDER[$('fs').value] || ORDER.cases);
      $('fn').textContent = `${n0(list.length)} firm${list.length === 1 ? '' : 's'}`;
      $('frows').innerHTML = list.map((f) => `<tr class="case${fopen === f.id ? ' is-open' : ''}" data-f="${esc(f.id)}" tabindex="0" aria-expanded="${fopen === f.id}">
        <td class="who"><b>${esc(f.name)}</b><span class="l2">${esc((f.attorneys || []).slice(0, 3).join(', '))}</span></td>
        <td class="filed">${f.last ? `${short(f.last.date)}<span class="l2">${f.last.age === 0 ? 'today' : f.last.age + 'd ago'}</span>` : ''}</td>
        <td class="side">${[['Plaintiff counsel', 'Plaintiff'], ['Defense counsel', 'Defense'], ['Counsel of record', 'Not yet known']].filter(([k]) => sideN(f, k)).map(([k, t]) => `<span class="${k === 'Counsel of record' ? 'muted' : ''}">${t}${f.cases.length > 1 ? ` (${sideN(f, k)})` : ''}</span>`).join('<br>')}</td>
        <td class="num score">${f.cases.length}</td><td>${esc(f.states.slice(0, 4).join(', '))}${f.states.length > 4 ? ` <span class="muted">+${f.states.length - 4}</span>` : ''}</td><td class="areas">${esc(f.areas[0] || '')}<span class="l2">${f.areas.length > 1 ? esc(f.areas[1]) + (f.areas.length > 2 ? ` +${f.areas.length - 2} more` : '') : '&nbsp;'}</span></td>
        <td class="contact">${f.phone ? esc(f.phone) : ''}<span class="l2">${f.email ? esc(f.email) : f.phone ? '' : '<span class="muted">On the docket</span>'}</span></td></tr>` +
        (fopen === f.id ? `<tr class="record-row"><td colspan="7"><div class="firm-cases"><h3>Cases in this snapshot</h3><ul>${f.list.map((l) => `<li><span class="grade g-${l.grade}">${l.grade}</span><a href="#cases/${encodeURIComponent(l.id)}">${esc(l.title)}</a><span class="muted">${short(l.date)}, ${esc(l.city)}, ${esc((l.f.areas || []).map(L.areaLabel)[0] || '')}</span></li>`).join('')}</ul>${f.address ? `<p class="muted">${esc(f.address)}</p>` : ''}</div></td></tr>` : '')).join('');
    };
    $('fq').oninput = draw;
    $('fs').onchange = draw;
    $('frows').onclick = (e) => { if (e.target.closest('a')) return; const tr = e.target.closest('tr[data-f]'); if (tr) { fopen = fopen === tr.dataset.f ? null : tr.dataset.f; draw(); } };
    $('frows').onkeydown = (e) => { if (e.key === 'Enter') { const tr = e.target.closest('tr[data-f]'); if (tr) { fopen = fopen === tr.dataset.f ? null : tr.dataset.f; draw(); } } };
    $('fcsv').onclick = () => csv('school-litigation-desk-firms', [['Firm', 'Plaintiff side', 'Defense side', 'Side unknown', 'Cases', 'Latest filing', 'States', 'Areas', 'Attorneys', 'Phone', 'Email', 'Address']].concat(F.map((f) => [f.name, sideN(f, 'Plaintiff counsel'), sideN(f, 'Defense counsel'), sideN(f, 'Counsel of record'), f.cases.length, f.last ? f.last.date : '', f.states.join('; '), f.areas.join('; '), (f.attorneys || []).join('; '), f.phone || '', f.email || '', f.address || ''])));
    draw();
  }
  function csv(name, rows) {
    const s = rows.map((r) => r.map((v) => { const x = v == null ? '' : String(v); return /[",\n\r]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; }).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + s], { type: 'text/csv;charset=utf-8' })); a.download = `${name}-${fmt.today()}.csv`; document.body.appendChild(a); a.click(); a.remove();
  }

  // ------------------------------------------------------------ Trends
  function bars(rows, opts = {}) {
    const max = Math.max(1, ...rows.map((r) => r[1]));
    return `<table class="bars"><tbody>${rows.map(([label, n, hi]) => `<tr${hi ? ' class="hi"' : ''}><th scope="row">${esc(label)}</th><td class="bar"><span style="width:${(100 * n) / max}%"></span></td><td class="num">${n0(n)}${opts.share ? ` <span class="muted">${Math.round((100 * n) / opts.share)}%</span>` : ''}</td></tr>`).join('')}</tbody></table>`;
  }
  // The New Jersey summary names only the parts that have cases, so a source that is not
  // loaded (the hand-exported state court file) does not show up as a zero.
  function njLine(nj, total, n) {
    const parts = [
      [nj.filter((l) => l.source === 'nj-state').length, 'in Superior Court'],
      [nj.filter((l) => l.f.event === 'removal').length, 'removed from state court to federal court'],
      [nj.filter((l) => l.source !== 'nj-state' && l.f.event !== 'removal').length, 'filed in federal court'],
    ].filter(([k]) => k).map(([k, t]) => `${n0(k)} ${t}`);
    return `${n0(nj.length)} of ${n0(total)} cases (${Math.round((100 * nj.length) / n)}%) are in New Jersey${parts.length ? ': ' + fmt.list(parts) : ''}.`;
  }
  function renderTrends() {
    const ls = data.leads; const n = ls.length || 1;
    const tally = (fn) => { const c = {}; ls.forEach((l) => [].concat(fn(l)).forEach((k) => { if (k) c[k] = (c[k] || 0) + 1; })); return Object.entries(c).sort((a, b) => b[1] - a[1]); };
    const areas = tally((l) => l.f.areas || []).map(([k, v]) => [L.areaLabel(k), v]);
    const states = tally((l) => l.region).slice(0, 12).map(([k, v]) => [L.STATE[k] || k, v, k === 'NJ']);
    const kinds = tally((l) => l.f.schoolKind).map(([k, v]) => [L.KIND[k] || k, v]);
    const mid = new Date(new Date(M.asOf + 'T00:00:00Z').getTime() - (M.days / 2) * 864e5).toISOString().slice(0, 10);
    const half = {}; ls.forEach((l) => (l.f.areas || []).forEach((a) => { half[a] = half[a] || [0, 0]; half[a][l.date < mid ? 0 : 1]++; }));
    const moves = Object.entries(half).map(([a, [x, y]]) => [a, x, y]).sort((p, q) => (q[2] - q[1]) - (p[2] - p[1]));
    const weeks = {}; ls.forEach((l) => { const d = new Date(l.date + 'T00:00:00Z'); const mon = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10); weeks[mon] = (weeks[mon] || 0) + 1; });
    const wk = Object.entries(weeks).sort().map(([k, v]) => [`Week of ${short(k)}`, v]);
    const nj = ls.filter((l) => l.region === 'NJ');
    $('view-trends').innerHTML = `<h2>Trends</h2>
      <p class="lede">${n0(ls.length)} cases filed between ${date(M.from)} and ${date(M.asOf)}. A ${n0(M.days)}-day window shows where filings are landing now.</p>
      <div class="cols">
        <div><h3>Claims by area of expertise</h3><p class="note-line">A case can carry more than one area.</p>${bars(areas, { share: n })}</div>
        <div><h3>Where cases are filed</h3><p class="note-line">Top states. New Jersey, the home state, is marked.</p>${bars(states, { share: n })}</div>
        <div><h3>Who is being sued</h3>${bars(kinds, { share: n })}</div>
        <div><h3>Filings by week</h3>${bars(wk)}</div>
      </div>
      <h3>Moving within the window</h3>
      <p class="note-line">Cases per area in the first half of the window against the second half. Small counts swing easily; read this as a prompt to look, not a finding.</p>
      <div class="scroll"><table class="ledger narrow"><thead><tr><th scope="col">Area</th><th scope="col" class="num">${short(M.from)} to ${short(mid)}</th><th scope="col" class="num">${short(mid)} to ${short(M.asOf)}</th><th scope="col" class="num">Change</th></tr></thead>
      <tbody>${moves.map(([a, x, y]) => `<tr><td>${esc(L.areaLabel(a))}</td><td class="num">${x}</td><td class="num">${y}</td><td class="num ${y - x > 0 ? 'up' : y - x < 0 ? 'down' : ''}">${y - x > 0 ? '+' : ''}${y - x}</td></tr>`).join('')}</tbody></table></div>
      <h3>New Jersey</h3>
      <p>${njLine(nj, ls.length, n)}</p>`;
  }

  // ------------------------------------------------------------ Sources and Scoring
  const host = (u) => esc(String(u || '').replace(/^https?:\/\//, '').replace(/\/$/, ''));
  function renderHealth() {
    if (!HL) return '';
    const rows = HL.sources.map((x) => `<tr><td><b>${esc(x.name)}</b></td>
      <td class="nowrap">${mark(x.status)}${esc(x.label)}</td>
      <td class="nowrap">${x.status === 'manual' ? (x.dataFrom ? date(x.dataFrom.slice(0, 10)) : 'None yet') : when(x.lastOk)}${x.status !== 'manual' && differs(x.dataFrom, x.lastOk) ? `<span class="l2">showing pull of ${when(x.dataFrom)}</span>` : ''}</td>
      <td class="num">${n0(x.leads)}</td>
      <td class="wrap">${esc(localTimes(x.detail))}${x.calls ? `<span class="l2">${n0(x.calls)} API call${x.calls === 1 ? '' : 's'} this scan${x.waited ? `, ${n0(x.waited)} s waiting` : ''}</span>` : ''}</td></tr>`).join('');
    const keys = HL.sources.map((x) => x.key);
    const names = Object.fromEntries((data.sources || []).map((x) => [x.key, x.short || x.name]));
    const runs = (HL.runs || []).map((r) => `<tr><td class="nowrap">${when(r.at)}</td>${keys.map((k) => `<td class="nowrap">${r.s[k] ? mark(r.s[k]) + esc(SHORT[r.s[k]] || r.s[k]) : ''}</td>`).join('')}<td class="num">${n0(r.leads)}</td></tr>`).join('');
    return `<h3>Source status</h3>
      <p>${esc(HL.schedule || '')} Last scan ${when(HL.at)}. When a source is down or over its rate limit, the page keeps the cases from its last good pull and says so here; short waits are waited out, and a long limit is left alone until it clears.</p>
      <div class="scroll"><table class="ledger health"><thead><tr><th scope="col">Source</th><th scope="col">Status</th><th scope="col">Last good pull</th><th scope="col" class="num">Cases</th><th scope="col">Detail</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${runs ? `<h3>Recent scans</h3><div class="scroll"><table class="ledger health"><thead><tr><th scope="col">Scan</th>${keys.map((k) => `<th scope="col">${esc(names[k] || k)}</th>`).join('')}<th scope="col" class="num">Cases</th></tr></thead><tbody>${runs}</tbody></table></div>` : ''}`;
  }
  // What was left out and why, from the counts the collector made this scan.
  function leftOut() {
    const d = M.dropped || {};
    const parts = [];
    if (d.schoolSuing) parts.push(`${n0(d.schoolSuing)} search result${d.schoolSuing === 1 ? '' : 's'} where a school is suing a company or agency`);
    if (d.noSchool) parts.push(`${n0(d.noSchool)} where no school is being sued`);
    if (!('schoolSuing' in d) && d.notAgainstSchool) parts.push(`${n0(d.notAgainstSchool)} search results where no school is being sued`);
    if (d.duplicates) parts.push(`${n0(d.duplicates)} duplicate filing${d.duplicates === 1 ? '' : 's'} of the same case`);
    return parts.length ? `<p>Left out of the count: ${fmt.list(parts)}.</p>` : '';
  }
  function renderSources() {
    const used = (data.sources || []).map((s) => `<tr><td><b>${esc(s.name)}</b><span class="l2">${esc(s.area || '')}</span></td>
      <td>${esc(s.publisher)}<span class="l2"><a href="${esc(s.url)}" target="_blank" rel="noopener">${host(s.url)}</a></span></td>
      <td class="wrap">${esc(s.provides)}</td><td class="wrap">${esc(s.contact)}</td><td class="wrap">${esc(s.lag)}</td><td class="num">${n0(s.count)}</td></tr>`).join('');
    const skipped = (data.checked || []).map((s) => `<tr><td><b>${esc(s.name)}</b><span class="l2"><a href="${esc(s.url)}" target="_blank" rel="noopener">${host(s.url).slice(0, 48)}</a></span></td><td class="wrap">${esc(s.why)}</td></tr>`).join('');
    $('view-sources').innerHTML = `<h2>Sources</h2>
      <p class="lede">${M.sample ? 'Lead counts below are from the sample data. ' : ''}Cases filed between ${date(M.from)} and ${date(M.asOf)}. ${HL ? 'The page refreshes on its own twice a day.' : 'The snapshot does not refresh on its own.'}</p>
      ${leftOut()}
      ${renderHealth()}
      <h3>Sources used</h3>
      <div class="scroll"><table class="ledger"><thead><tr><th scope="col">Source</th><th scope="col">Publisher</th><th scope="col">What it provides</th><th scope="col">Contact fields</th><th scope="col">Freshness</th><th scope="col" class="num">Cases</th></tr></thead><tbody>${used}</tbody></table></div>
      <h3>Checked and not used</h3>
      <div class="scroll"><table class="ledger"><thead><tr><th scope="col">Source</th><th scope="col">Status and cost</th></tr></thead><tbody>${skipped}</tbody></table></div>
      <h3>How a case is built</h3><ul>${(cfg.howBuilt || []).map((x) => `<li>${x}</li>`).join('')}</ul>`;
  }
  function renderScoring() {
    const n = data.leads.length || 1; const G = data.grades || [];
    const by = {}; data.leads.forEach((l) => { by[l.grade] = (by[l.grade] || 0) + 1; });
    const groups = [...new Set((data.rules || []).map((r) => r.group))];
    const ex = data.leads[0];
    $('view-scoring').innerHTML = `<h2>Scoring</h2>
      <p class="lede">Each case scores from 0 to 100: points from every matching rule, added and held between 0 and 100. This page is generated from the scoring code, so it always matches the grades on the Cases tab.</p>
      <h3>Grades</h3>${bars(G.map((g, i) => [`${g.g}  (${g.min < 0 ? 0 : g.min} to ${i === 0 ? 100 : G[i - 1].min - 1})  ${g.action}`, by[g.g] || 0]), { share: n })}
      <h3>Rules</h3>
      <div class="scroll"><table class="ledger narrow"><thead><tr><th scope="col">Rule</th><th scope="col" class="num">Points</th><th scope="col" class="num">Cases matching</th></tr></thead><tbody>${groups.map((g) => `<tr class="grp"><td colspan="3">${esc(g)}<span class="muted"> ${esc((data.groups || {})[g] || '')}</span></td></tr>` + data.rules.filter((r) => r.group === g).map((r) => `<tr><td class="wrap">${esc(r.label)}</td><td class="num pts${r.pts < 0 ? ' neg' : ''}">${r.pts > 0 ? '+' : ''}${r.pts}</td><td class="num">${n0(r.n)} <span class="muted">${Math.round((100 * r.n) / n)}%</span></td></tr>`).join('')).join('')}</tbody></table></div>
      ${ex ? `<h3>Worked example</h3><p><b>${esc(ex.title)}</b>, ${esc(ex.city)}, filed ${date(ex.date)}.</p><ol class="pts wide">${ex.why.map((r) => `<li><b class="${r.pts < 0 ? 'neg' : ''}">${r.pts > 0 ? '+' : ''}${r.pts}</b><span>${esc(r.label)}</span></li>`).join('')}<li class="total"><b>${ex.score}</b><span>Score, grade ${ex.grade}</span></li></ol>` : ''}
      <h3>Outreach guidance</h3><ul>${(cfg.outreach || []).map((x) => `<li>${x}</li>`).join('')}</ul>`;
  }

  // ------------------------------------------------------------ routing and events
  const TABS = ['cases', 'firms', 'trends', 'sources', 'scoring'];
  function route() {
    const h = decodeURIComponent((location.hash || '#cases').slice(1));
    const [tab, id] = h.split('/');
    const t = TABS.includes(tab) ? tab : 'cases';
    TABS.forEach((k) => { $('view-' + k).hidden = k !== t; });
    document.querySelectorAll('#tabs a').forEach((a) => { const on = a.dataset.tab === t; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    if (t === 'cases' && id && core.byId(id) && open !== id) {
      const l = core.byId(id);
      if (!core.passes(l)) { $('q').value = ''; core.reset(); buildFilters(); }
      if (!showAll.has(l.grade)) showAll.add(l.grade);
      open = null; toggle(id, true);
    }
  }
  window.addEventListener('hashchange', route);
  core.on(() => { syncFilters(); renderLedger(); });

  $('groups').addEventListener('change', (e) => { const t = e.target; if (t.dataset.g) core.toggle(t.dataset.g, t.value, t.checked); });
  $('groups').addEventListener('click', (e) => {
    const all = e.target.dataset.all, none = e.target.dataset.none;
    if (all) { const g = core.groups.find((x) => x.key === all); g.order.forEach((v) => core.F.sets[all].add(v)); core.emit(); }
    if (none) { core.F.sets[none].clear(); core.emit(); }
  });
  document.addEventListener('click', (e) => { document.querySelectorAll('.pick[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; }); });
  let qt; $('q').addEventListener('input', (e) => { clearTimeout(qt); qt = setTimeout(() => core.setQuery(e.target.value), 120); });
  $('sort').onchange = (e) => { if (core.sort.k !== e.target.value) core.setSort(e.target.value); };
  const reset = () => { $('q').value = ''; showAll.clear(); core.reset(); };
  $('reset').onclick = reset;
  $('ledger').addEventListener('click', (e) => {
    if (e.target.closest('[data-reset]')) { reset(); return; }
    const more = e.target.closest('[data-more]'); if (more) { showAll.add(more.dataset.more); renderLedger(); return; }
    if (e.target.closest('.record-row')) return;
    const tr = e.target.closest('tr.case'); if (tr) toggle(tr.dataset.id);
  });
  $('ledger').addEventListener('keydown', (e) => { const tr = e.target.closest('tr.case'); if (tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(tr.dataset.id); } });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const pick = document.querySelector('.pick[open]'); if (pick) { pick.open = false; pick.querySelector('summary').focus(); return; }
    if (open) toggle(open);
  });
  $('csv').onclick = () => core.exportLeads(core.view());
  $('mail').onclick = () => core.exportMail(core.view());

  renderMeta(); buildFilters(); renderLedger(); renderFirms(); renderTrends(); renderSources(); renderScoring(); route();
})();
