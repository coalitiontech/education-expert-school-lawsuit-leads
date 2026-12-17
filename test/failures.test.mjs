// Failure handling tests: the real collector, state and page scripts run against a mock
// CourtListener API and a mock New Jersey court feed. All case data here is invented.
//
//   npm test        (or: node --test test/)
//
// Each test gets its own copy of scripts/ and web/ in a temp folder, so nothing touches
// the real .cache, data or docs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, cpSync, readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const AS_OF = '2026-12-16';
const T = (s) => `2026-12-${s}Z`; // clock for LEADGEN_NOW
const PW = 'test-password-for-state';

// ------------------------------------------------------------ invented data
const N = 30;
const caseName = (n) => `A.B. v. Maplewood Test School District ${n}`;
const searchRow = (n, base) => ({
  docket_id: 9000 + n, caseName: caseName(n), court_id: n % 3 ? 'paed' : 'njd', court: 'District Court, Test', court_citation_string: 'D. Test',
  dateFiled: `2026-12-${String(1 + (n % 14)).padStart(2, '0')}`, suitNature: '448 Civil Rights: Education', cause: '20:1415 Individuals with Disabilities Education Act',
  docketNumber: `2:26-cv-0${1000 + n}`, assignedTo: 'Judge Example', party: ['A.B., on behalf of a minor', `Maplewood Test School District ${n}`], party_id: [n * 10 + 1, n * 10 + 2],
  attorney: ['Pat Example'], firm: ['Example Law LLC'], docket_absolute_url: `/docket/${9000 + n}/test/`, _base: base,
});
const searchBody = (base) => ({ count: N, next: null, results: Array.from({ length: N }, (_, i) => searchRow(i + 1, base)).map(({ _base, ...r }) => r) });
const attorneyBody = (docket, base) => ({ results: [{ name: 'PAT EXAMPLE', contact_raw: 'EXAMPLE LAW LLC\n1 MAIN ST\nTRENTON, NJ 08608\n609-555-0100\nEmail: pat@example.com\n', phone: '(609) 555-0100', email: 'pat@example.com', parties_represented: [{ role: 1, party: `${base}/parties/${(docket - 9000) * 10 + 1}/` }] }] });
const rssBody = (date = 'Tue, 15 Dec 2026 10:00:00 GMT') => `<?xml version="1.0"?><rss><channel>${[1, 2, 3].map((i) => `<item><title>2:26-cv-2000${i} DOE v. RIVERBEND TEST BOARD OF EDUCATION ${i}</title><link>https://ecf.example.test/cgi-bin/DktRpt.pl?50${i}</link><guid isPermaLink="false">g-${date}-${i}</guid><description>[Complaint] filed</description><pubDate>${date}</pubDate></item>`).join('')}</channel></rss>`;
const NAMES = ['Maplewood', 'Riverbend', 'Pat Example', 'PAT EXAMPLE', 'Example Law'];

// ------------------------------------------------------------ mock server
// routes: { search, attorneys, rss } -> (n) => ({ status, headers, body }) or undefined for the healthy answer.
async function mock(routes = {}) {
  const hits = { search: 0, attorneys: 0, rss: 0 };
  const srv = createServer((req, res) => {
    const base = `http://127.0.0.1:${srv.address().port}/api`;
    const kind = req.url.startsWith('/rss') ? 'rss' : req.url.includes('/attorneys/') ? 'attorneys' : 'search';
    const n = ++hits[kind];
    const r = (routes[kind] && routes[kind](n)) || null;
    if (r) { res.writeHead(r.status, r.headers || {}); return res.end(r.body == null ? '' : typeof r.body === 'string' ? r.body : JSON.stringify(r.body)); }
    if (kind === 'rss') { res.writeHead(200, { 'Content-Type': 'application/rss+xml' }); return res.end(rssBody()); }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(kind === 'search' ? searchBody(base) : attorneyBody(+new URL(req.url, base).searchParams.get('docket'), base)));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  return { hits, port, base: `http://127.0.0.1:${port}/api`, rss: `http://127.0.0.1:${port}/rss`, close: () => new Promise((r) => srv.close(r)) };
}
const tooMany = (seconds) => () => ({ status: 429, headers: { 'Retry-After': String(seconds) } });

// ------------------------------------------------------------ workspace and runners
function workspace() {
  const ws = mkdtempSync(join(tmpdir(), 'leads-test-'));
  cpSync(join(ROOT, 'scripts'), join(ws, 'scripts'), { recursive: true });
  cpSync(join(ROOT, 'web'), join(ws, 'web'), { recursive: true });
  writeFileSync(join(ws, 'package.json'), '{"type":"module"}');
  return ws;
}
function run(ws, script, args = [], env = {}) {
  return new Promise((resolve) => {
    const clean = { ...process.env }; for (const k of ['COURTLISTENER_TOKEN', 'GITHUB_STEP_SUMMARY', 'CI', 'SITE_PASSWORD', 'LEADGEN_NOW']) delete clean[k];
    const p = spawn(process.execPath, [join(ws, 'scripts', script), ...args], { cwd: ws, env: { ...clean, ...env } });
    let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
    p.on('close', (code) => resolve({ code, out }));
  });
}
const quick = { COURTLISTENER_TOKEN: 'test-token', COURTLISTENER_GAP_MS: '5', LEADGEN_MAX_WAIT: '3', LEADGEN_TRIES: '3', LEADGEN_BACKOFF_MS: '10' };
async function collect(ws, m, env = {}) {
  const r = await run(ws, 'collect.mjs', ['--as-of', AS_OF, '--enrich', '3', '--max-pages', '2'], { ...quick, COURTLISTENER_BASE: m.base, NJD_RSS_URL: m.rss, LEADGEN_NOW: T('16T12:00:00'), ...env });
  const data = existsSync(join(ws, 'data/leads.json')) ? JSON.parse(readFileSync(join(ws, 'data/leads.json'), 'utf8')) : null;
  const health = data && data.meta.health;
  const src = (k) => health && health.sources.find((s) => s.key === k);
  return { ...r, data, health, cl: src('courtlistener'), rss: src('njd-rss'), state: src('nj-state') };
}
const lastGood = (ws) => JSON.parse(readFileSync(join(ws, '.cache/last-good/courtlistener.json'), 'utf8'));
const savedHealth = (ws) => JSON.parse(readFileSync(join(ws, '.cache/health.json'), 'utf8'));

// ============================================================ level 0: healthy
test('healthy scan: every source connected, exit 0, fallback saved', async () => {
  const ws = workspace(); const m = await mock();
  const r = await collect(ws, m);
  await m.close();
  assert.equal(r.code, 0, r.out);
  assert.equal(r.cl.status, 'ok');
  assert.equal(r.rss.status, 'ok');
  assert.equal(r.state, undefined, 'hand-supplied source with no file is left out');
  assert.equal(r.cl.leads, N);
  assert.equal(r.rss.leads, 3);
  assert.equal(lastGood(ws).leads.length, N);
  assert.equal(readdirSync(join(ws, '.cache/cl-attorneys')).length, 3, 'enriched the top 3 dockets');
  assert.ok(r.data.leads.some((l) => l.contacts.some((c) => c.role === 'Plaintiff counsel')), 'counsel side worked out from the party');
  assert.equal(r.health.runs.length, 1);
});

test('public output: logs and the GitHub run summary carry no case or attorney names', async () => {
  const ws = workspace(); const m = await mock();
  const summary = join(ws, 'summary.md');
  const r = await collect(ws, m, { GITHUB_STEP_SUMMARY: summary });
  await m.close();
  for (const name of NAMES) assert.ok(!r.out.includes(name), `log mentions ${name}`);
  const md = readFileSync(summary, 'utf8');
  assert.match(md, /Source status/);
  for (const name of NAMES) assert.ok(!md.includes(name), `summary mentions ${name}`);
});

// ============================================================ level 1: short waits, handled in place
test('short wait: a 429 asking for 1 s is waited out and the scan carries on', async () => {
  const ws = workspace(); const m = await mock({ search: (n) => (n === 1 ? tooMany(1)() : null) });
  const r = await collect(ws, m);
  await m.close();
  assert.equal(r.code, 0, r.out);
  assert.equal(r.cl.status, 'ok');
  assert.ok(r.cl.waited >= 1, 'wait recorded');
  assert.match(r.cl.detail, /Waited/);
  assert.equal(r.cl.leads, N);
});

test('server errors that clear up: two 503s, then answers; no fallback needed', async () => {
  const ws = workspace(); const m = await mock({ search: (n) => (n <= 2 ? { status: 503 } : null) });
  const r = await collect(ws, m);
  await m.close();
  assert.equal(r.code, 0, r.out);
  assert.equal(r.cl.status, 'ok');
  assert.equal(r.cl.leads, N);
});

// ============================================================ level 2: long waits, skipped until they clear
test('hourly cap during attorney lookups: cases kept, lookups deferred, cap remembered', async () => {
  const ws = workspace(); const m = await mock({ attorneys: tooMany(2845) });
  const r = await collect(ws, m);
  await m.close();
  assert.equal(r.code, 0, r.out);
  assert.equal(r.cl.status, 'partial');
  assert.equal(r.cl.leads, N);
  assert.match(r.cl.detail, /next scan/i);
  const retryAt = savedHealth(ws).sources.courtlistener.retryAt;
  assert.ok(retryAt > Date.parse(T('16T12:40:00')) && retryAt < Date.parse(T('16T13:00:00')), 'clears about 47 min later');
});

test('next scan inside the cap: makes no API calls at all and shows the last pull', async () => {
  const ws = workspace(); let m = await mock({ attorneys: tooMany(2845) });
  await collect(ws, m); await m.close();
  m = await mock();
  const r = await collect(ws, m, { LEADGEN_NOW: T('16T12:20:00') });
  await m.close();
  assert.equal(r.code, 0, r.out);
  assert.equal(r.cl.status, 'paused');
  assert.equal(m.hits.search + m.hits.attorneys, 0, 'no calls against a closed limit');
  assert.equal(r.cl.leads, N, 'last good pull fills in');
  assert.equal(r.rss.status, 'ok', 'other sources still run');
});

test('first scan after the cap clears: calls resume and the deferred lookups finish', async () => {
  const ws = workspace(); let m = await mock({ attorneys: tooMany(2845) });
  await collect(ws, m); await m.close();
  m = await mock();
  const r = await collect(ws, m, { LEADGEN_NOW: T('16T13:00:00') });
  await m.close();
  assert.equal(r.code, 0, r.out);
  assert.equal(r.cl.status, 'ok');
  assert.ok(m.hits.attorneys > 0);
  assert.equal(savedHealth(ws).sources.courtlistener.retryAt, null, 'cap cleared');
});

test('daily cap on the search itself: falls back to the last good pull, page still publishes', async () => {
  const ws = workspace(); let m = await mock();
  await collect(ws, m); await m.close();
  m = await mock({ search: tooMany(78736) });
  const r = await collect(ws, m, { LEADGEN_NOW: T('16T23:00:00') });
  await m.close();
  assert.equal(r.code, 0, r.out);
  assert.equal(r.cl.status, 'capped');
  assert.equal(r.cl.leads, N);
  assert.match(r.cl.detail, /Showing cases from the pull of/);
  assert.equal(m.hits.search, 1, 'stopped at the first long wait, did not keep calling');
  // twice-daily scans: the next one, 12 hours later, is still inside the cap and skips
  m = await mock();
  const r2 = await collect(ws, m, { LEADGEN_NOW: T('17T11:00:00') });
  await m.close();
  assert.equal(r2.cl.status, 'paused');
  assert.equal(m.hits.search, 0);
  // and the one after that runs again
  m = await mock();
  const r3 = await collect(ws, m, { LEADGEN_NOW: T('17T23:00:00') });
  await m.close();
  assert.equal(r3.cl.status, 'ok');
});

// ============================================================ level 3: outages, fallback
test('API down (503 every time): gives up after its tries, falls back, exit 0', async () => {
  const ws = workspace(); let m = await mock();
  await collect(ws, m); await m.close();
  m = await mock({ search: () => ({ status: 503 }) });
  const r = await collect(ws, m);
  await m.close();
  assert.equal(r.code, 0, r.out);
  assert.equal(r.cl.status, 'down');
  assert.equal(r.cl.leads, N);
  assert.equal(m.hits.search, 3, 'LEADGEN_TRIES tries, then stop');
});

test('no connection at all: treated like an outage', async () => {
  const ws = workspace(); let m = await mock();
  await collect(ws, m); await m.close();
  const dead = await mock(); await dead.close(); // a port with nothing listening
  const rssOnly = await mock();
  const r = await collect(ws, { base: dead.base, rss: rssOnly.rss });
  await rssOnly.close();
  assert.equal(r.code, 0, r.out);
  assert.equal(r.cl.status, 'down');
  assert.equal(r.cl.leads, N);
});

test('an empty answer never replaces a good pull', async () => {
  const ws = workspace(); let m = await mock();
  await collect(ws, m); await m.close();
  m = await mock({ search: () => ({ status: 200, headers: { 'Content-Type': 'application/json' }, body: { count: 0, next: null, results: [] } }) });
  const r = await collect(ws, m);
  await m.close();
  assert.equal(r.cl.status, 'down');
  assert.equal(r.cl.leads, N);
  assert.equal(lastGood(ws).leads.length, N, 'fallback file untouched');
});

test('court feed down: archive from earlier scans still counts, exit 0', async () => {
  const ws = workspace(); let m = await mock();
  await collect(ws, m); await m.close();
  for (const status of [503, 404]) {
    m = await mock({ rss: () => ({ status }) });
    const r = await collect(ws, m);
    await m.close();
    assert.equal(r.code, 0, r.out);
    assert.equal(r.rss.status, 'down', `feed ${status}`);
    assert.equal(r.rss.leads, 3, `feed ${status}`);
    assert.equal(r.cl.status, 'ok');
    // The leads must come from the archive, not from a crash that falls back to the last pull.
    assert.doesNotMatch(r.out, /Cannot read|TypeError/, `feed ${status}: ${r.out}`);
    assert.match(r.out, /njd-rss: 0 new entries, [1-9]\d* in archive/, `feed ${status}`);
  }
});

test('court feed stalled: newest entry over 4 days old shows as delayed', async () => {
  const ws = workspace(); const m = await mock({ rss: () => ({ status: 200, body: rssBody('Tue, 08 Dec 2026 10:00:00 GMT') }) });
  const r = await collect(ws, m);
  await m.close();
  assert.equal(r.rss.status, 'delayed');
  assert.equal(r.code, 0, r.out);
});

// ============================================================ level 4: needs a person (exit 4), still publishes
test('key refused: falls back, exit 4 so the job emails the owner', async () => {
  const ws = workspace(); let m = await mock();
  await collect(ws, m); await m.close();
  m = await mock({ search: () => ({ status: 401 }) });
  const r = await collect(ws, m);
  await m.close();
  assert.equal(r.code, 4, r.out);
  assert.equal(r.cl.status, 'auth');
  assert.equal(r.cl.leads, N);
  assert.match(r.out, /::error::/);
});

test('four failed scans in a row (two days): exit 4', async () => {
  const ws = workspace(); let m = await mock();
  await collect(ws, m); await m.close();
  const codes = [];
  for (let i = 0; i < 4; i++) {
    m = await mock({ search: () => ({ status: 503 }) });
    codes.push((await collect(ws, m)).code); await m.close();
  }
  assert.deepEqual(codes, [0, 0, 0, 4]);
});

test('fallback data older than 3 days: exit 4', async () => {
  const ws = workspace(); let m = await mock();
  await collect(ws, m); await m.close();
  m = await mock({ search: () => ({ status: 503 }) });
  const r = await collect(ws, m, { LEADGEN_NOW: T('20T12:00:00') });
  await m.close();
  assert.equal(r.code, 4, r.out);
});

// ============================================================ level 5: nothing to publish (exit 2)
test('cap on the very first scan, no earlier pull: exit 2, nothing published', async () => {
  const ws = workspace(); const m = await mock({ search: tooMany(78736) });
  const r = await collect(ws, m);
  await m.close();
  assert.equal(r.code, 2, r.out);
  assert.equal(r.cl.leads, 0);
});

test('token missing on the first scan: exit 2', async () => {
  const ws = workspace(); const m = await mock();
  const r = await collect(ws, m, { COURTLISTENER_TOKEN: '' });
  await m.close();
  assert.equal(r.code, 2, r.out);
  assert.equal(r.cl.status, 'auth');
});

// ============================================================ saved history between runs
test('state: round trip restores history; a wrong password stops with exit 3', async () => {
  const ws = workspace(); const m = await mock();
  await collect(ws, m); await m.close();
  assert.equal((await run(ws, 'state.mjs', ['pack'], { SITE_PASSWORD: PW })).code, 0);
  const enc = readFileSync(join(ws, 'state/cache.enc'));
  for (const name of NAMES) assert.ok(!enc.includes(name), 'state file is not readable');
  rmSync(join(ws, '.cache'), { recursive: true });
  const bad = await run(ws, 'state.mjs', ['unpack'], { SITE_PASSWORD: 'wrong' });
  assert.equal(bad.code, 3);
  assert.ok(!existsSync(join(ws, '.cache/health.json')), 'nothing written on a failed unpack');
  assert.equal((await run(ws, 'state.mjs', ['unpack'], { SITE_PASSWORD: PW })).code, 0);
  assert.equal(lastGood(ws).leads.length, N);
  assert.ok(savedHealth(ws).runs.length === 1);
  assert.equal(readdirSync(join(ws, '.cache/cl-attorneys')).length, 3);
});

test('state: feed archives from both sides are merged, never overwritten', async () => {
  const ws = workspace();
  mkdirSync(join(ws, '.cache'), { recursive: true });
  writeFileSync(join(ws, '.cache/njd-rss-archive.json'), JSON.stringify({ a: { title: 'x' } }));
  await run(ws, 'state.mjs', ['pack'], { SITE_PASSWORD: PW });
  writeFileSync(join(ws, '.cache/njd-rss-archive.json'), JSON.stringify({ b: { title: 'y' } }));
  await run(ws, 'state.mjs', ['unpack'], { SITE_PASSWORD: PW });
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(ws, '.cache/njd-rss-archive.json'), 'utf8'))).sort(), ['a', 'b']);
});

// ============================================================ the publish gate
test('page check: passes a good build, blocks a thin or mismatched one', async () => {
  const ws = workspace(); const m = await mock();
  await collect(ws, m); await m.close();
  assert.equal((await run(ws, 'build.mjs', [], { SITE_PASSWORD: PW })).code, 0);
  const html = readFileSync(join(ws, 'docs/index.html'), 'utf8');
  for (const name of NAMES) assert.ok(!html.includes(name), 'page is encrypted');
  assert.equal((await run(ws, 'verify-page.mjs', ['--min', '10'], { SITE_PASSWORD: PW })).code, 0);
  assert.equal((await run(ws, 'verify-page.mjs', ['--min', '1000'], { SITE_PASSWORD: PW })).code, 1, 'too few cases');
  assert.equal((await run(ws, 'verify-page.mjs', ['--min', '10'], { SITE_PASSWORD: 'wrong' })).code, 1, 'wrong password');
  const d = JSON.parse(readFileSync(join(ws, 'data/leads.json'), 'utf8')); d.leads.pop();
  writeFileSync(join(ws, 'data/leads.json'), JSON.stringify(d));
  assert.equal((await run(ws, 'verify-page.mjs', ['--min', '10'], { SITE_PASSWORD: PW })).code, 1, 'page and data disagree');
});

test('build refuses to run without a password', async () => {
  const ws = workspace(); const m = await mock();
  await collect(ws, m); await m.close();
  assert.notEqual((await run(ws, 'build.mjs')).code, 0);
});

// ============================================================ content follows the data
// Nothing on the page may need a person (or an AI) to keep it true. These tests fail when
// a fixed year, count or claim creeps into the page code, or when text stops following
// the data.
test('page code has no fixed years, counts or claims', () => {
  for (const f of ['web/view.js', 'web/config.js']) {
    const code = readFileSync(join(ROOT, f), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    assert.ok(!/\b20\d\d\b/.test(code), `${f} has a fixed year`);
    assert.ok(!/\b(mostly|thirty|planned|will come)\b/i.test(code), `${f} has a fixed claim`);
    assert.ok(!/\$\s?\d/.test(code), `${f} has a fixed price`);
  }
  // Source descriptions and labels in the collector and model reach the page too.
  for (const f of ['scripts/collect.mjs', 'scripts/model.mjs']) {
    const code = readFileSync(join(ROOT, f), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    assert.ok(!/\$\s?\d/.test(code), `${f} quotes a price`);
    assert.ok(!/\b(mostly|planned|will come)\b/i.test(code), `${f} has a claim that will go stale`);
  }
});

test('drop reasons are counted from the data, not written by hand', async () => {
  const extra = (base) => [
    { ...searchRow(101, base), caseName: 'Maplewood Test School District v. Example Social Media Inc', party: ['Maplewood Test School District', 'Example Social Media Inc'] },
    { ...searchRow(102, base), caseName: 'Smith v. Example Hospital Inc', party: ['Smith', 'Example Hospital Inc'] },
    { ...searchRow(1, base), docket_id: 9999 }, // the same case under a second docket id
  ].map(({ _base, ...r }) => r);
  const ws = workspace();
  const m = await mock({ search: () => { const b = searchBody(m.base); b.results.push(...extra(m.base)); return { status: 200, headers: { 'Content-Type': 'application/json' }, body: b }; } });
  const r = await collect(ws, m);
  await m.close();
  assert.equal(r.data.meta.dropped.schoolSuing, 1);
  assert.equal(r.data.meta.dropped.noSchool, 1);
  assert.equal(r.data.meta.dropped.duplicates, 1);
});

test('year rollover: a late-December case stays in a January window with the right year', async () => {
  const rss = `<?xml version="1.0"?><rss><channel><item><title>2:26-cv-30001 DOE v. RIVERBEND TEST BOARD OF EDUCATION</title><link>https://ecf.example.test/x?601</link><guid>y1</guid><description>[Answer to Complaint] filed</description><pubDate>Wed, 30 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`;
  const ws = workspace(); const m = await mock({ rss: () => ({ status: 200, body: rss }) });
  const r = await run(ws, 'collect.mjs', ['--as-of', '2027-01-05', '--enrich', '0'], { ...quick, COURTLISTENER_BASE: m.base, NJD_RSS_URL: m.rss, LEADGEN_NOW: '2027-01-05T12:00:00Z' });
  await m.close();
  const d = JSON.parse(readFileSync(join(ws, 'data/leads.json'), 'utf8'));
  const nj = d.leads.filter((l) => l.source === 'njd-rss');
  assert.equal(nj.length, 1, r.out);
  assert.equal(nj[0].type, 'New 2026 case, first seen in feed');
});

test('hand-supplied source: hidden from the page until its file exists', async () => {
  const ws = workspace(); let m = await mock();
  let r = await collect(ws, m); await m.close();
  assert.ok(!r.data.sources.some((s) => s.key === 'nj-state'), 'not listed as a source');
  assert.ok(!r.health.sources.some((s) => s.key === 'nj-state'), 'not in the status table');
  assert.ok(r.data.checked.some((c) => /Superior Court/.test(c.name)), 'listed under checked and not used');
  mkdirSync(join(ws, 'data/input'), { recursive: true });
  writeFileSync(join(ws, 'data/input/nj-ecourts.csv'), 'docket,county,case_type,filed,plaintiff,defendant,plaintiff_firm,plaintiff_attorney\nMID-L-001234-26,Middlesex,Personal Injury,2026-12-10,J. D.,Edison Test Board of Education,Example Law LLC,Pat Example\n');
  m = await mock();
  r = await collect(ws, m); await m.close();
  assert.ok(r.data.sources.some((s) => s.key === 'nj-state'));
  assert.equal(r.health.sources.find((s) => s.key === 'nj-state').status, 'manual');
  assert.equal(r.data.leads.filter((l) => l.source === 'nj-state').length, 1);
});
