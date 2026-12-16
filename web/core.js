// core.js: layout-agnostic lead desk engine. State, filters with live counts, search,
// sort, outreach status and notes (localStorage), sender details, CSV exports.
// Do not restyle or rewrite this per demo: view.js renders, config.js describes the data.
window.LeadCore = (function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function formatters(meta) {
    const loc = meta.locale || 'en-US', cur = meta.currency || 'USD';
    const whole = new Intl.NumberFormat(loc, { style: 'currency', currency: cur, maximumFractionDigits: 0 });
    const cents = new Intl.NumberFormat(loc, { style: 'currency', currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const sym = whole.formatToParts(0).find((p) => p.type === 'currency')?.value || '$';
    const D = (d, o) => (d ? new Date(d + 'T12:00:00Z').toLocaleDateString(loc, { timeZone: 'UTC', ...o }) : '');
    return {
      esc,
      money: (n) => (n ? whole.format(Math.round(n)) : ''),
      price: (n) => (n ? cents.format(n) : ''),
      kmoney: (n) => (!n ? '' : n >= 1e6 ? sym + (n / 1e6).toFixed(n >= 1e7 ? 0 : 2).replace(/\.?0+$/, '') + 'M' : n >= 1e3 ? sym + Math.round(n / 1e3) + 'K' : whole.format(n)),
      n0: (n) => (n == null || n === '' ? '' : Number(n).toLocaleString(loc)),
      date: (d) => D(d, { month: 'short', day: 'numeric', year: 'numeric' }),
      short: (d) => D(d, { month: 'short', day: 'numeric' }),
      list: (a) => (a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0] || ''),
      today: () => new Date().toISOString().slice(0, 10),
    };
  }

  function create(data, cfg) {
    const meta = data.meta || {};
    const slug = (meta.name || 'leads').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const SKEY = cfg.storageKey || `leaddesk-${slug}-status-v1`;
    const SENDKEY = `${SKEY}-sender`;
    const statuses = cfg.statuses || ['New', 'Mailed', 'Emailed', 'Called', 'Quote sent', 'Won', 'Not interested', 'Do not contact'];
    const listeners = [];
    const emit = () => listeners.forEach((fn) => fn());

    // ---------- persistence
    let status = {};
    try { status = JSON.parse(localStorage.getItem(SKEY) || '{}'); } catch (e) { status = {}; }
    const save = () => { try { localStorage.setItem(SKEY, JSON.stringify(status)); } catch (e) { /* storage full or blocked */ } };
    const statusOf = (l) => (status[l.id] && status[l.id].s) || statuses[0];
    const noteOf = (l) => (status[l.id] && status[l.id].n) || '';
    function setStatus(l, s) { status[l.id] = { ...(status[l.id] || {}), s, t: Date.now() }; save(); emit(); }
    function setNote(l, n) { status[l.id] = { ...(status[l.id] || {}), n, t: Date.now() }; save(); }
    let sender = { ...(cfg.sender || {}) };
    try { sender = { ...sender, ...JSON.parse(localStorage.getItem(SENDKEY) || '{}') }; } catch (e) { /* defaults */ }
    function setSender(k, v) { sender[k] = v; try { localStorage.setItem(SENDKEY, JSON.stringify(sender)); } catch (e) { /* ignore */ } }

    // ---------- derived fields
    for (const l of data.leads) { l.value = l.f.price || l.f.valuation || l.f.amount || 0; l.basket = (l.products || []).reduce((a, p) => a + (p.price || 0), 0); if (cfg.derive) cfg.derive(l); }

    // ---------- filters
    const groups = (cfg.filters || []).map((g) => {
      const vals = [...new Set(data.leads.flatMap((l) => [].concat(g.get(l))))].filter((v) => v !== undefined && v !== null && v !== '');
      const order = (g.order || []).filter((v) => vals.includes(v)).concat(vals.filter((v) => !(g.order || []).includes(v)).sort());
      return { ...g, order };
    });
    const statusGroup = { key: 'status', label: 'Outreach status', get: statusOf, order: statuses, def: statuses.filter((s) => !(cfg.hiddenStatuses || ['Do not contact']).includes(s)) };
    if (cfg.statusFilter !== false) groups.push(statusGroup);
    const F = { sets: {}, q: '', dfrom: '', dto: '' };
    function reset() { for (const g of groups) F.sets[g.key] = new Set(g.def || g.order); F.q = ''; F.dfrom = ''; F.dto = ''; emit(); }
    function toggle(key, value, on) { const s = F.sets[key]; if (!s) return; if (on) s.add(value); else s.delete(value); emit(); }
    function only(key, value) { F.sets[key] = new Set([value]); emit(); }
    function setQuery(q) { F.q = (q || '').trim().toUpperCase(); emit(); }
    function setDates(from, to) { F.dfrom = from || ''; F.dto = to || ''; emit(); }
    const hayCache = new Map();
    const hay = (l) => { if (!hayCache.has(l.id)) hayCache.set(l.id, [l.title, l.type, l.city, l.zip, l.address, ...(cfg.search ? cfg.search(l) : []), ...l.contacts.map((c) => [c.org, c.name, c.address, c.license].join(' '))].join(' ').toUpperCase()); return hayCache.get(l.id); };
    function passes(l, skip) {
      for (const g of groups) { if (g.key === skip) continue; const v = g.get(l); if (Array.isArray(v) ? !v.some((x) => F.sets[g.key].has(x)) : !F.sets[g.key].has(v)) return false; }
      if (F.dfrom && l.date < F.dfrom) return false;
      if (F.dto && l.date > F.dto) return false;
      if (F.q && !F.q.split(/\s+/).every((w) => hay(l).includes(w))) return false;
      return true;
    }
    // Count per option with every other filter applied, so each number shows the effect of ticking it.
    // A filter whose get() returns an array (several areas on one case) passes when any value is ticked.
    function counts(key) { const g = groups.find((x) => x.key === key); const c = {}; for (const l of data.leads) if (passes(l, key)) for (const k of [].concat(g.get(l))) c[k] = (c[k] || 0) + 1; return c; }

    // ---------- sort and view
    const cols = cfg.columns || [];
    let sort = { k: cfg.defaultSort || (cols[0] && cols[0].k) || 'score', dir: 'desc' };
    function setSort(k) { const c = cols.find((x) => x.k === k); sort = sort.k === k ? { k, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { k, dir: c && c.desc ? 'desc' : 'asc' }; emit(); }
    function view() {
      const col = cols.find((c) => c.k === sort.k) || { v: (l) => l.score };
      const m = sort.dir === 'asc' ? 1 : -1;
      return data.leads.filter((l) => passes(l)).sort((a, b) => {
        const x = col.v(a), y = col.v(b);
        const d = typeof x === 'number' && typeof y === 'number' ? x - y : String(x == null ? '' : x).localeCompare(String(y == null ? '' : y));
        return d * m || b.date.localeCompare(a.date) || b.score - a.score;
      });
    }

    // ---------- CSV
    function download(name, rows) {
      const csv = rows.map((r) => r.map((v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
      a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    const fileBase = cfg.fileBase || slug;
    const f = formatters(meta);
    function exportLeads(rows) { if (!cfg.csv) return; download(`${fileBase}-leads-${f.today()}.csv`, [cfg.csv.head].concat(rows.map((l) => cfg.csv.row(l, { statusOf, noteOf })))); }
    function exportMail(rows) {
      if (!cfg.mail) return; const out = [];
      for (const l of rows) { if (['Not interested', 'Do not contact'].includes(statusOf(l))) continue; out.push(...cfg.mail.rows(l)); }
      download(`${fileBase}-mailing-${f.today()}.csv`, [cfg.mail.head].concat(out));
    }

    reset();
    return {
      data, meta, cfg, fmt: f, groups, F, statuses, sender,
      on: (fn) => listeners.push(fn), emit,
      reset, toggle, only, setQuery, setDates, passes, counts,
      get sort() { return sort; }, setSort, view,
      statusOf, noteOf, setStatus, setNote, setSender,
      exportLeads, exportMail, byId: (id) => data.leads.find((l) => l.id === id),
    };
  }
  return { create, formatters, esc };
})();
