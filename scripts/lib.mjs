// Shared helpers for collect.mjs and fetch-catalog.mjs. Node 18+, no packages.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';

export const UA = process.env.LEADGEN_UA || 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };

// ------------------------------------------------------------ fetch with retry and a disk cache
const CACHE = new URL('../.cache/', import.meta.url);
async function cached(key, fn) {
  if (!process.env.LEADGEN_CACHE) return fn();
  const f = new URL(createHash('sha1').update(key).digest('hex') + '.json', CACHE);
  try { return JSON.parse(await readFile(f, 'utf8')); } catch { /* miss */ }
  const v = await fn(); await mkdir(CACHE, { recursive: true }); await writeFile(f, JSON.stringify(v)); return v;
}
export async function getJSON(url, opts = {}, tries = 8) {
  return cached(url + (opts.body ? String(opts.body) : ''), async () => {
    for (let i = 0; i < tries; i++) {
      try {
        const r = await fetch(url, { ...opts, headers: { 'User-Agent': UA, Accept: 'application/json', ...(opts.headers || {}) } });
        if (r.ok) return await r.json();
        if (r.status === 404) return null;
        if (r.status === 429) await sleep(15000 * (i + 1));
      } catch { /* network error: retry */ }
      await sleep((+process.env.LEADGEN_BACKOFF_MS || 1500) * (i + 1));
    }
    throw new Error('failed: ' + url);
  });
}
export async function getText(url, opts = {}, tries = 6) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url, { ...opts, headers: { 'User-Agent': UA, ...(opts.headers || {}) } }); if (r.ok) return await r.text(); if (r.status === 404) return null; } catch { /* retry */ }
    await sleep((+process.env.LEADGEN_BACKOFF_MS || 1500) * (i + 1));
  }
  throw new Error('failed: ' + url);
}
// Run fn over items with n workers and a small gap, keeping order.
export async function pool(items, n, fn, gap = 120) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); await sleep(gap); } }));
  return out;
}

// ------------------------------------------------------------ source adapters
// Socrata SODA. where: SoQL. Pages with $offset until a short page.
export async function socrata(domain, id, { where, select, order, limit = 50000, page = 5000, token = process.env.SOCRATA_APP_TOKEN } = {}) {
  const rows = [];
  for (let off = 0; off < limit; off += page) {
    const p = new URLSearchParams({ $limit: page, $offset: off });
    if (where) p.set('$where', where); if (select) p.set('$select', select); if (order) p.set('$order', order);
    const d = await getJSON(`https://${domain}/resource/${id}.json?${p}`, token ? { headers: { 'X-App-Token': token } } : {});
    if (!d) break; rows.push(...d); if (d.length < page) break;
  }
  return rows;
}
// ArcGIS FeatureServer / MapServer layer query. Returns attribute objects.
export async function arcgis(layerUrl, { where = '1=1', outFields = '*', orderBy, pageSize = 1000, geometry = false } = {}) {
  const rows = []; let offset = 0;
  for (;;) {
    const body = new URLSearchParams({ f: 'json', where, outFields, returnGeometry: String(geometry), resultOffset: offset, resultRecordCount: pageSize });
    if (orderBy) body.set('orderByFields', orderBy);
    const d = await getJSON(layerUrl.replace(/\/$/, '') + '/query', { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    if (!d || d.error) throw new Error('arcgis: ' + JSON.stringify(d && d.error));
    rows.push(...d.features.map((f) => (geometry ? { ...f.attributes, _geom: f.geometry } : f.attributes)));
    if (!d.exceededTransferLimit || !d.features.length) break; offset += d.features.length;
  }
  return rows;
}
// CKAN datastore. q or filters; sql for date ranges when the portal allows datastore_search_sql.
export async function ckan(portal, resourceId, { sql, filters, q, page = 1000, limit = 50000 } = {}) {
  if (sql) { const d = await getJSON(`${portal}/api/3/action/datastore_search_sql?sql=${encodeURIComponent(sql)}`); return d?.result?.records || []; }
  const rows = [];
  for (let off = 0; off < limit; off += page) {
    const p = new URLSearchParams({ resource_id: resourceId, limit: page, offset: off });
    if (filters) p.set('filters', JSON.stringify(filters)); if (q) p.set('q', q);
    const d = await getJSON(`${portal}/api/3/action/datastore_search?${p}`);
    const r = d?.result?.records || []; rows.push(...r); if (r.length < page) break;
  }
  return rows;
}
// OpenDataSoft Explore v2.1.
export async function opendatasoft(portal, dataset, { where, order, page = 100, limit = 10000 } = {}) {
  const rows = [];
  for (let off = 0; off < limit; off += page) {
    const p = new URLSearchParams({ limit: page, offset: off }); if (where) p.set('where', where); if (order) p.set('order_by', order);
    const d = await getJSON(`${portal}/api/explore/v2.1/catalog/datasets/${dataset}/records?${p}`);
    const r = d?.results || []; rows.push(...r); if (r.length < page) break;
  }
  return rows;
}
// Generic paged JSON: next(page, lastResponse) returns the next URL or null; items(resp) returns rows.
export async function jsonPaged(firstUrl, { next, items, opts = {}, max = 200, gap = 300 }) {
  const rows = []; let url = firstUrl; let n = 0;
  while (url && n++ < max) { const d = await getJSON(url, opts); if (!d) break; rows.push(...items(d)); url = next(n, d); await sleep(gap); }
  return rows;
}
// CSV: small RFC 4180 parser (quotes, escaped quotes, CRLF). Returns objects keyed by header.
export function parseCSV(text) {
  const out = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); out.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); out.push(row); }
  const [head, ...rest] = out.filter((r) => r.some((x) => x !== ''));
  const keys = (head || []).map((h) => h.replace(/^﻿/, '').trim());
  return rest.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}
export const csvUrl = async (url) => parseCSV(await getText(url));
export const csvFile = async (path) => parseCSV(await readFile(path, 'utf8'));
// JSON-LD blocks from an HTML page (client's own site only, or sites whose terms allow it).
export function jsonLd(html) {
  return [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].flatMap((m) => { try { const v = JSON.parse(m[1]); return Array.isArray(v) ? v : [v]; } catch { return []; } });
}

// ------------------------------------------------------------ text helpers
const UPPER = /\b(Ne|Nw|Se|Sw|Llc|Inc|Lp|Llp|Ii|Iii|Iv|Adu|Dba|Usa|Pc|Apc|Md|Dds|Cpa|Hvac|Us)\b/g;
export const title = (s) => (s || '').toLowerCase().replace(/(^|[^a-z'\u2019])([a-z])/g, (m, p, c) => p + c.toUpperCase()).replace(UPPER, (m) => m.toUpperCase()).replace(/\(([a-z]{2,6})\)/gi, (m, x) => '(' + x.toUpperCase() + ')');
export const iso = (s) => (s || '').slice(0, 10);
export const ymd = (s) => (s ? `${String(s).slice(0, 4)}-${String(s).slice(4, 6)}-${String(s).slice(6, 8)}` : '');
export const fromEpoch = (ms) => (ms ? new Date(+ms).toISOString().slice(0, 10) : '');
export const num = (v) => (v === null || v === undefined || v === '' || isNaN(+v) ? null : +v);
export const norm = (x) => (x || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// Company-looking names. Anything that fails this is treated as a private person and not shown.
export const ENTITY = /\b(INC|LLC|L\.L\.C|CORP|CORPORATION|CO|COMPANY|LP|LLP|LTD|GROUP|PARTNERS|HOLDINGS|ENTERPRISES|ASSOCIATES|STUDIO|DESIGN|ARCHITECTS?|CONSTRUCTION|BUILDERS|DEVELOPMENT|PROPERTIES|REALTY|TRUST|FOUNDATION|CHURCH|SCHOOL|SERVICES?|SOLUTIONS|SYSTEMS|PC|APC|DDS|MD|PLLC|PA)\b\.?/i;
export const isEntity = (s) => ENTITY.test(s || '');
// FNV-1a, for stable picks.
export function hash(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
