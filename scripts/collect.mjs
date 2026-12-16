// Build data/leads.json: new lawsuits against schools, districts and youth organizations,
// scored as outreach leads for School Liability Expert Group (Education Management
// Consulting), matched to the firm's areas of expertise, with the law firms on each case.
//
//   node scripts/collect.mjs --as-of 2026-12-16 [--days 30]
//   COURTLISTENER_TOKEN=... node scripts/collect.mjs --as-of 2026-12-16
//
// Runs unattended twice a day (.github/workflows/refresh.yml). How it handles trouble:
//   short wait (per-minute limit, a 429 asking for up to LEADGEN_MAX_WAIT s): waits, carries on
//   long wait (hourly or daily cap): stops calling, records when the cap clears, and later
//     scans skip the API until then, so no calls are wasted against a closed limit
//   API down, errors or a refused key: retries with backoff, then gives up for this scan
//   any of these: the source's last good pull (.cache/last-good/) fills in, and the page says so
// Each source's status goes into meta.health for the dashboard and into .cache/health.json.
// Exit codes: 0 fine or handled; 2 nothing to publish; 4 published but a person should look.
//
// Sources (see brief.md):
//   courtlistener  Federal district courts via CourtListener's RECAP archive of PACER (free token)
//   njd-rss        U.S. District Court for New Jersey live docket feed (free, last ~24 h, archived per run)
//   nj-state       NJ Superior Court cases exported by hand from eCourts (data/input/nj-ecourts.csv)
import { readFile, writeFile, mkdir, stat, appendFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { arg, getText, sleep, csvFile, title, isEntity } from './lib.mjs';
import { CLIENT, isSchool, schoolKind, splitCaption, initials, minorPlaintiff, classify, OFF_TOPIC_NOS, parseAttorney, finalize, summary } from './model.mjs';

// Keys live in .env next to package.json (git-ignored), e.g. COURTLISTENER_TOKEN=abc123
try { process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url))); } catch { /* no .env: use the shell's variables */ }
process.chdir(fileURLToPath(new URL('../', import.meta.url))); // relative paths work from any folder

const AS_OF = arg('--as-of', new Date().toISOString().slice(0, 10));
const DAYS = +arg('--days', 30);
const asOf = new Date(AS_OF + 'T00:00:00Z');
const FROM = new Date(asOf.getTime() - DAYS * 864e5).toISOString().slice(0, 10);
const days = (d) => Math.round((asOf - new Date(d + 'T00:00:00Z')) / 864e5);
const W = { FROM, AS_OF, DAYS };
const mdy = (d) => `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}`;
const exists = (p) => readFile(p).then(() => true, () => false);

// ============================================================ SOURCES
const COURTS_STATE = (id) => ({ nmid: 'MP', gud: 'GU', vid: 'VI', prd: 'PR', dcd: 'DC' }[id] || (id || '').slice(0, 2).toUpperCase());
const CL = process.env.COURTLISTENER_BASE || 'https://www.courtlistener.com/api/rest/v4';
const NJD_RSS = process.env.NJD_RSS_URL || 'https://ecf.njd.uscourts.gov/cgi-bin/rss_outside.pl';
const CL_TOKEN = process.env.COURTLISTENER_TOKEN;
// CourtListener allows 5 API calls a minute on a standard token, plus hourly and daily caps.
const CL_GAP = +(process.env.COURTLISTENER_GAP_MS || 12500);
const MAX_WAIT = +(process.env.LEADGEN_MAX_WAIT || 600); // seconds: longer waits end the scan for that source
const TRIES = +(process.env.LEADGEN_TRIES || 6);         // tries per call on errors and short waits
const ENRICH = +arg('--enrich', 25); // dockets to look up for attorney phone, email, address and side
// Clock, overridable so tests can step past a rate limit without waiting a day.
const T0 = Date.now(), FAKE = process.env.LEADGEN_NOW ? Date.parse(process.env.LEADGEN_NOW) : 0;
const NOW = () => (FAKE ? FAKE + (Date.now() - T0) : Date.now());
const dur = (ms) => (ms < 90e3 ? `${Math.round(ms / 1e3)} s` : ms < 90 * 60e3 ? `${Math.round(ms / 60e3)} min` : `${(ms / 36e5).toFixed(1).replace(/\.0$/, '')} hours`);
// What happened to each source this scan.
const RUN = {};
const runOf = (k) => (RUN[k] ||= { calls: 0, waited: 0, notes: [] });
const trouble = (kind, msg, extra = {}) => Object.assign(new Error(msg), { kind, ...extra });
let clLast = 0;
async function clGet(url) {
  const st = runOf('courtlistener'); let last = 'no answer';
  for (let i = 0; i < TRIES; i++) {
    const wait = clLast + CL_GAP - Date.now(); if (wait > 0) await sleep(wait);
    clLast = Date.now(); st.calls++;
    const r = await fetch(url, { headers: { Authorization: `Token ${CL_TOKEN}`, Accept: 'application/json' } }).catch(() => null);
    if (r && r.ok) return r.json();
    if (r && (r.status === 401 || r.status === 403)) throw trouble('auth', `CourtListener refused the token (HTTP ${r.status})`);
    if (r && r.status === 404) return null;
    last = r ? `HTTP ${r.status}` : 'network error';
    let pause;
    if (r && r.status === 429) {
      const ra = +r.headers.get('retry-after');
      pause = (ra ? ra * 1000 : 60e3) + 1000;
      // A long wait is the hourly or daily cap: stop, and remember when it clears.
      if (pause > MAX_WAIT * 1000) throw trouble('cap', `rate limit reached; the API asked to wait ${dur(pause)}`, { retryAt: NOW() + pause });
    } else pause = Math.min(CL_GAP * 2 ** i, 120e3); // server error or no connection: back off
    st.waited += pause;
    console.log(`courtlistener: ${last}, waiting ${dur(pause)}`);
    await sleep(pause);
  }
  throw trouble('down', `CourtListener did not answer after ${TRIES} tries (${last})`);
}
const CL_CACHE = new URL('../.cache/cl-attorneys/', import.meta.url);

const SOURCES = [
  {
    key: 'courtlistener', kind: 'lawsuit', short: 'Federal courts (RECAP)',
    name: 'Federal district court filings', publisher: 'U.S. District Courts via PACER, archived by Free Law Project (CourtListener RECAP)',
    area: 'All 94 federal district courts',
    url: 'https://www.courtlistener.com/help/api/rest/search/', url2: 'https://pacer.uscourts.gov/',
    provides: 'Case name, court, docket number, date filed, nature of suit (448 is Civil Rights: Education), federal cause of action, judge, parties, attorneys of record',
    contact: 'Attorneys of record with firm, address, phone and email as filed on the docket, where the docket is in the archive',
    lag: 'New cases appear within a day of the court RSS feed. Attorney lists fill in as dockets are added to the archive.',
    fetch: async (w) => {
      if (!CL_TOKEN) throw trouble('auth', 'COURTLISTENER_TOKEN is not set (free token: courtlistener.com, Profile, API)');
      const queries = [
        'suitNature:"Civil Rights: Education"',
        'caseName:("board of education" OR "school district" OR "public schools" OR "regional school" OR "board of trustees" OR "charter school" OR "school board")',
        'caseName:("academy" OR "preparatory" OR "diocese" OR "day care" OR "daycare" OR "ymca" OR "boy scouts") AND (suitNature:"Personal Inj" OR suitNature:"Civil Rights")',
        'caseName:("university" OR "college") AND (suitNature:"Civil Rights" OR suitNature:"Personal Inj")',
      ];
      const rows = new Map();
      const MAX_PAGES = +arg('--max-pages', 10); // 20 cases a page
      for (const q of queries) {
        let url = `${CL}/search/?type=r&q=${encodeURIComponent(q)}&filed_after=${mdy(w.FROM)}&filed_before=${mdy(w.AS_OF)}&order_by=dateFiled%20desc`;
        for (let page = 0; url && page < MAX_PAGES; page++) {
          const d = await clGet(url); if (!d) break;
          for (const r of d.results || []) rows.set(r.docket_id, r);
          console.log(`courtlistener: query ${queries.indexOf(q) + 1}/${queries.length}, page ${page + 1}, ${rows.size} cases so far${page === 0 ? ` (${d.count} match)` : ''}`);
          url = d.next;
        }
      }
      const list = [...rows.values()].filter((r) => !OFF_TOPIC_NOS.test(String(r.suitNature || '').match(/^\d+/)?.[0] || ''));
      // Attorney phone, email, address and side for the most promising dockets only (rate limit).
      // Cached per docket, so later runs only look up new cases.
      await mkdir(CL_CACHE, { recursive: true });
      const pri = (r) => { const st = COURTS_STATE(r.court_id); const { plaintiff, defendant } = splitCaption(r.caseName); return (st === 'NJ' ? 100 : ['NY', 'PA'].includes(st) ? 50 : 0) + (schoolKind(isSchool(defendant) ? defendant : plaintiff) === 'k12' ? 20 : 0) + (/448/.test(r.suitNature || '') ? 10 : 0) + ((r.firm || []).length ? 5 : 0) + (r.dateFiled || '').slice(5, 10).replace('-', '') / 1e4; };
      const ranked = [...list].sort((a, b) => pri(b) - pri(a));
      let looked = 0, cached = 0, stopped = null;
      for (const r of ranked) {
        const f = new URL(`${r.docket_id}.json`, CL_CACHE);
        try { r._att = JSON.parse(await readFile(f, 'utf8')); cached++; continue; } catch { /* not cached */ }
        if (looked >= ENRICH || stopped) continue;
        let d;
        try { d = await clGet(`${CL}/attorneys/?docket=${r.docket_id}`); } catch (e) {
          // The cases are in hand; only the extra attorney detail waits for the next scan.
          if (e.kind !== 'cap' && e.kind !== 'down') throw e;
          stopped = e; const st = runOf('courtlistener');
          st.partial = true; if (e.retryAt) st.retryAt = e.retryAt;
          st.notes.push(`Attorney lookups stopped after ${looked} of ${ENRICH}: ${e.message}. The next scan continues them.`);
          console.log(`courtlistener: ${e.message}; attorney lookups continue next scan`); continue;
        }
        r._att = d?.results || []; looked++;
        await writeFile(f, JSON.stringify(r._att));
        // Counts only: logs of the scheduled run are public, so no case names.
        console.log(`courtlistener: attorneys ${looked}/${ENRICH}`);
      }
      console.log(`courtlistener: ${list.length} cases, attorney details for ${looked + cached} (${cached} from cache), ${runOf('courtlistener').calls} API calls`);
      return list;
    },
    map: (r) => {
      const { plaintiff, defendant } = splitCaption(r.caseName);
      const school = isSchool(defendant) ? defendant : isSchool(plaintiff) ? plaintiff : defendant;
      const kind = schoolKind(school);
      const state = COURTS_STATE(r.court_id);
      // Party names by id, from the search result. Someone listed both as a party and as counsel is self-represented.
      const partyById = new Map((r.party_id || []).map((id, i) => [String(id), (r.party || [])[i] || '']));
      const parties = new Set((r.party || []).map((p) => p.toUpperCase().replace(/[^A-Z]/g, '')));
      const isParty = (n) => parties.has(String(n || '').toUpperCase().replace(/[^A-Z]/g, ''));
      const proSe = (r.attorney || []).some(isParty) || (r.firm || []).some(isParty);
      // Which side of the caption a party is on. Parents and students often appear as 'J.P., on behalf of a
      // student in the X School District', so a school name inside such a party does not make it the school.
      const norm = (x) => String(x || '').toUpperCase().replace(/[^A-Z]/g, '');
      const schoolSide = isSchool(defendant) ? 'D' : 'P';
      const family = /BEHALF|MINOR|PARENT|GUARDIAN|NEXT FRIEND|INDIVIDUALLY|STUDENT|\bDOE\b|^[A-Z]\.\s?[A-Z]?\.?(\s|,|$)/i;
      const sideOf = (p) => {
        if (!p) return '';
        if (family.test(p)) return schoolSide === 'D' ? 'P' : 'D';
        if (isSchool(p)) return schoolSide;
        const n = norm(p);
        if (n.length > 4 && (norm(defendant).includes(n) || n.includes(norm(defendant)))) return 'D';
        if (n.length > 4 && (norm(plaintiff).includes(n) || n.includes(norm(plaintiff)))) return 'P';
        return '';
      };
      let contacts;
      if (r._att) {
        contacts = r._att.filter((a) => !isParty(a.name)).map((a) => {
          const reps = (a.parties_represented || []).map((x) => partyById.get(String(x.party).match(/(\d+)\/?$/)?.[1]) || '');
          const sides = new Set(reps.map(sideOf).filter(Boolean));
          const role = sides.size !== 1 ? 'Counsel of record' : sides.has('D') ? 'Defense counsel' : 'Plaintiff counsel';
          const p = parseAttorney(a);
          return { role, org: p.org, name: p.name, address: p.address, phone: p.phone, email: p.email };
        });
      } else {
        const firms = [...new Set(r.firm || [])].filter((x) => x && !isParty(x));
        contacts = firms.length ? firms.map((org) => ({ role: 'Counsel of record', org: title(org) }))
          : [...new Set(r.attorney || [])].filter((x) => x && !isParty(x)).map((name) => ({ role: 'Counsel of record', name: title(name) }));
      }
      return {
        id: 'CL' + r.docket_id, type: 'New federal lawsuit', date: (r.dateFiled || '').slice(0, 10),
        title: title(school) || title(r.caseName), address: '', city: r.court_citation_string || r.court || '', region: state, zip: '',
        contacts,
        f: {
          event: 'complaint', court: r.court, courtId: r.court_id, docket: r.docketNumber, nos: r.suitNature || '', cause: r.cause || '', judge: r.assignedTo || '',
          caption: `${initials(plaintiff)} v. ${title(defendant)}`, plaintiffKind: isEntity(plaintiff) ? 'entity' : 'person', minor: minorPlaintiff(plaintiff),
          schoolKind: kind, areas: classify({ cause: r.cause, nos: r.suitNature, caption: r.caseName, kind }), federal: true, proSe, enriched: !!r._att,
          caseKey: `${r.court_id}:${String(r.docketNumber || '').replace(/-[A-Z]{2,4}(-[A-Z]{2,4})*$/, '')}`,
        },
        links: [{ label: 'Docket on CourtListener', url: 'https://www.courtlistener.com' + (r.docket_absolute_url || '') }],
      };
    },
  },
  {
    key: 'njd-rss', kind: 'lawsuit', short: 'D.N.J. live feed',
    name: 'District of New Jersey docket feed', publisher: 'U.S. District Court for the District of New Jersey (CM/ECF)',
    area: 'Federal court, New Jersey', url: 'https://ecf.njd.uscourts.gov/cgi-bin/rss_outside.pl',
    provides: 'Every docket entry of the last day: case number, caption, entry type (complaint, notice of removal, answer and so on), time',
    contact: 'None in the feed. Attorneys of record are on the PACER docket ($0.10 a page, $3 cap per document).',
    lag: 'Live, but holds only about 24 hours. Each run adds the feed to a local archive, so history builds from the first run.',
    fetch: async (w) => {
      const ARCH = new URL('../.cache/njd-rss-archive.json', import.meta.url);
      let arch = {}; try { arch = JSON.parse(await readFile(ARCH, 'utf8')); } catch { /* first run */ }
      // A feed that does not answer is not fatal: the archive of earlier scans still counts.
      const xml = await getText(NJD_RSS, {}, TRIES).catch(() => null);
      const st = runOf('njd-rss'); st.calls = 1;
      if (xml == null) st.error = trouble('down', 'The court feed did not answer');
      const ent = (s) => s.replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCharCode(parseInt(h, 16))).replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
      const tag = (s, t) => ent((s.match(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`)) || [])[1] || '');
      let added = 0;
      for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
        const it = m[1]; const guid = tag(it, 'guid'); if (!guid || arch[guid]) continue;
        arch[guid] = { title: tag(it, 'title'), link: tag(it, 'link'), entry: (tag(it, 'description').match(/^\[([^\]]+)\]/) || [])[1] || '', date: new Date(tag(it, 'pubDate')).toISOString().slice(0, 10) };
        added++;
      }
      await mkdir(new URL('../.cache/', import.meta.url), { recursive: true });
      await writeFile(ARCH, JSON.stringify(arch));
      console.log(`njd-rss: ${added} new entries, ${Object.keys(arch).length} in archive`);
      const items = xml ? (xml.match(/<item>/g) || []).length : 0;
      const newest = Object.values(arch).reduce((m, e) => (e.date > m ? e.date : m), '');
      if (xml != null && !items) st.notes.push('The feed answered with no entries.');
      st.newest = newest; st.archived = Object.keys(arch).length;
      if (newest && (NOW() - Date.parse(newest + 'T00:00:00Z')) / 864e5 > 4) st.delayed = `Newest feed entry is from ${newest}; the feed may have stalled.`;
      // One row per case: the earliest qualifying entry in the window.
      const byCase = new Map();
      for (const e of Object.values(arch)) {
        const [num, ...rest] = e.title.split(' '); const caption = rest.join(' ');
        if (!/-cv-/.test(num) || e.date < w.FROM || e.date > w.AS_OF) continue;
        const { plaintiff, defendant } = splitCaption(caption);
        if (!isSchool(defendant) && !isSchool(plaintiff)) continue;
        const yr = 2000 + +num.split(':')[1].split('-')[0];
        // A case number older than the window is ongoing activity on an old suit, not a new one.
        // Compared with the window's first year, so late-December cases survive into January.
        if (yr < +w.FROM.slice(0, 4)) continue;
        const prev = byCase.get(num);
        const isNew = /^(Complaint|Notice of Removal|Civil Cover Sheet)/i.test(e.entry);
        if (!prev || (isNew && !prev.isNew) || (isNew === prev.isNew && e.date < prev.date)) byCase.set(num, { ...e, num, caption, isNew, yr });
      }
      return [...byCase.values()];
    },
    map: (e) => {
      const { plaintiff, defendant } = splitCaption(e.caption);
      const school = isSchool(defendant) ? defendant : plaintiff;
      const kind = schoolKind(school);
      const removal = /Removal/i.test(e.entry);
      return {
        id: 'NJ' + (e.link.match(/\?(\d+)/) || [])[1], type: removal ? 'Removed from NJ state court' : e.isNew ? 'New federal lawsuit' : `New ${e.yr || 2000 + +e.num.split(':')[1].split('-')[0]} case, first seen in feed`,
        date: e.date, title: title(school), address: '', city: 'D.N.J.', region: 'NJ', zip: '',
        contacts: [],
        f: {
          event: removal ? 'removal' : e.isNew ? 'complaint' : 'activity', entry: e.entry, court: 'District of New Jersey', courtId: 'njd', docket: e.num,
          caption: `${initials(plaintiff)} v. ${title(defendant)}`, plaintiffKind: isEntity(plaintiff) ? 'entity' : 'person', minor: minorPlaintiff(plaintiff),
          schoolKind: kind, areas: classify({ caption: e.caption, kind }), federal: true, needsDocket: true,
          caseKey: `njd:${e.num.replace(/-[A-Z]{2,4}(-[A-Z]{2,4})*$/, '')}`,
        },
        links: [{ label: 'PACER docket (paid)', url: e.link }],
      };
    },
  },
  {
    key: 'nj-state', kind: 'lawsuit', short: 'NJ Superior Court',
    name: 'New Jersey Superior Court, Law Division', publisher: 'New Jersey Judiciary eCourts (exported by hand)',
    area: 'New Jersey state trial courts', url: 'https://portal.njcourts.gov/',
    provides: 'Docket number, county, case type, filing date, parties, attorneys of record from the case jacket',
    contact: 'Attorneys of record as shown in the eCourts case jacket',
    lag: 'As fresh as the last manual export. The portal needs a registered account and a reCAPTCHA per search and blocks automated traffic, so it cannot be collected by script.',
    // Expected columns (any order): docket, county, case_type, filed, plaintiff, defendant, plaintiff_attorney, plaintiff_firm, defense_attorney, defense_firm, firm_phone, firm_email, firm_address
    manual: true,
    whenMissing: 'New Jersey state trial court cases. The eCourts portal needs registration and a reCAPTCHA per search and blocks automated traffic, so it cannot run on a schedule. A hand export saved as data/input/nj-ecourts.csv adds it back.',
    fetch: async () => {
      const f = 'data/input/nj-ecourts.csv'; const st = runOf('nj-state');
      if (!(await exists(f))) { st.notes.push('No export loaded yet.'); console.log(`nj-state: no ${f}, skipped`); return []; }
      st.fileDate = (await stat(f)).mtime.toISOString(); return csvFile(f);
    },
    map: (r) => {
      const school = isSchool(r.defendant) ? r.defendant : r.plaintiff;
      if (!isSchool(school)) return null;
      const kind = schoolKind(school);
      const contacts = [];
      if (r.plaintiff_firm || r.plaintiff_attorney) contacts.push({ role: 'Plaintiff counsel', org: title(r.plaintiff_firm), name: title(r.plaintiff_attorney), address: title(r.firm_address || ''), phone: r.firm_phone || '', email: r.firm_email || '' });
      if (r.defense_firm || r.defense_attorney) contacts.push({ role: 'Defense counsel', org: title(r.defense_firm), name: title(r.defense_attorney) });
      return {
        id: 'NJS' + String(r.docket).replace(/\W/g, ''), type: 'New NJ state lawsuit', date: String(r.filed || '').slice(0, 10),
        title: title(school), address: '', city: title(r.county ? r.county + ' County' : ''), region: 'NJ', zip: '', contacts,
        f: { event: 'complaint', court: `NJ Superior Court, ${title(r.county || '')} County`, docket: r.docket, caseType: r.case_type, caption: `${initials(r.plaintiff)} v. ${title(r.defendant)}`, minor: minorPlaintiff(r.plaintiff), schoolKind: kind, areas: classify({ text: r.case_type, caption: `${r.plaintiff} v. ${r.defendant}`, kind }), federal: false, caseKey: `njsup:${r.docket}` },
        links: [{ label: 'NJ eCourts case jacket', url: 'https://portal.njcourts.gov/' }],
      };
    },
  },
];

// Rejected and paid sources. No prices here: they change, and nothing would update them.
const CHECKED = [
  { name: 'PACER direct (all federal courts)', url: 'https://pacer.uscourts.gov/pacer-pricing-how-fees-work', why: 'The source of record, but every search and docket page is billed per page. The archive above gives the same filings free.' },
  { name: 'NJ Courts eCourts public portal (automated)', url: 'https://portal.njcourts.gov/', why: 'Requires registration and a reCAPTCHA per search, and blocks automated traffic, so it cannot be read on a schedule.' },
  { name: 'Trellis (state trial court data)', url: 'https://trellis.law/', why: 'Paid service covering state trial courts. Would need a subscription and its API to run on a schedule.' },
  { name: 'UniCourt Legal Data API', url: 'https://unicourt.com/pricing', why: 'Paid API covering federal and many state courts. Would need a subscription to run on a schedule.' },
  { name: 'Docket Alarm (Fastcase / vLex)', url: 'https://www.docketalarm.com/', why: 'Paid federal and state docket search with alerts.' },
  { name: 'NJ Judiciary Electronic Access Program', url: 'https://www.njcourts.gov/', why: 'Paid subscriber access to New Jersey case data, arranged with the Judiciary.' },
  { name: 'Federal Judicial Center Integrated Database', url: 'https://www.fjc.gov/research/idb', why: 'Free data on every federal civil case, but released in quarterly batches, too late for a 30-day window.' },
];

// ============================================================ collect, score, write
const readJSON = (p, d) => readFile(p, 'utf8').then(JSON.parse, () => d);
await mkdir('.cache/last-good', { recursive: true });
const H = await readJSON('.cache/health.json', { sources: {}, runs: [] });
const iso = (t) => (t ? new Date(t).toISOString() : null);
const leads = []; const counts = {}; const seenCase = new Set(); const report = []; const idle = new Set(); let sameCase = 0;
for (const s of SOURCES) {
  const prev = (H.sources[s.key] ||= { failStreak: 0 });
  const st = runOf(s.key);
  let rows = null;
  if (prev.retryAt && prev.retryAt > NOW()) {
    // Still inside a rate limit from an earlier scan: do not spend calls against it.
    st.error = trouble('paused', `Rate limit from an earlier scan clears at ${iso(prev.retryAt)}`, { retryAt: prev.retryAt });
  } else {
    try { rows = await s.fetch(W); } catch (e) { st.error = e.kind ? e : trouble('down', e.message); }
  }
  // Map this scan's rows. If there are none because of trouble, use the last good pull.
  let fresh = rows ? rows.map(s.map).filter((l) => l && l.date && l.title) : null;
  // A search API that answers with nothing at all is treated as trouble, not as "no new
  // cases", so an outage never replaces a good pull with an empty one.
  if (fresh && !fresh.length && s.key === 'courtlistener') { st.error = trouble('down', 'CourtListener answered with no cases at all'); fresh = null; }
  let use = fresh, dataFrom = iso(NOW()), fallback = false;
  if (fresh) {
    if (!s.manual) await writeFile(`.cache/last-good/${s.key}.json`, JSON.stringify({ at: dataFrom, leads: fresh }));
  } else if (!s.manual) {
    const lg = await readJSON(`.cache/last-good/${s.key}.json`, null);
    use = lg ? lg.leads : []; dataFrom = lg ? lg.at : null; fallback = true;
  }
  let kept = 0;
  for (const l of use || []) {
    if (l.date < FROM || l.date > AS_OF) continue;
    if (l.f.caseKey && seenCase.has(l.f.caseKey)) { sameCase++; continue; } // the same case listed twice, or from an earlier source
    seenCase.add(l.f.caseKey);
    Object.assign(l, { kind: s.kind, source: s.key, region: l.region || CLIENT.region, contacts: l.contacts || [], f: l.f || {}, links: l.links || [] });
    leads.push(l); kept++;
  }
  counts[s.key] = kept;

  // A hand-supplied source with no file is not part of the automated page: list it under
  // "Checked and not used" with what it would take, and leave it out of the status table.
  if (s.manual && !st.fileDate) {
    CHECKED.unshift({ name: s.name, url: s.url, why: s.whenMissing || 'Needs a file supplied by hand; none is loaded.' });
    idle.add(s.key); console.log(`${s.key}: no file, listed as not used`); continue;
  }

  // Status for the dashboard. Labels are plain words, not codes.
  const e = st.error; const stale = fallback ? (dataFrom ? ` Showing cases from the pull of ${dataFrom.slice(0, 16).replace('T', ' ')} UTC.` : ' No earlier pull to fall back on.') : '';
  let status, label, detail;
  if (s.manual) { status = 'manual'; label = 'Manual export'; detail = st.fileDate ? `Export file dated ${st.fileDate.slice(0, 10)}.` : 'No export loaded yet. New Jersey state cases need a hand export from eCourts.'; }
  else if (e && e.kind === 'paused') { status = 'paused'; label = 'Waiting for rate limit'; detail = `Skipped this scan so the limit can reset; the next scan after ${iso(e.retryAt).slice(0, 16).replace('T', ' ')} UTC tries again.${stale}`; }
  else if (e && e.kind === 'cap') { status = 'capped'; label = 'Rate limit reached'; detail = `${e.message}. Calls pause until ${iso(e.retryAt).slice(0, 16).replace('T', ' ')} UTC.${stale}`; }
  else if (e && e.kind === 'auth') { status = 'auth'; label = 'Key refused'; detail = `${e.message}. Replace COURTLISTENER_TOKEN in the repository secrets.${stale}`; }
  else if (e && s.key === 'njd-rss') { status = 'down'; label = 'Not responding'; detail = `${e.message}; the ${st.archived || 0} entries saved by earlier scans still count. Tries again next scan.`; }
  else if (e) { status = 'down'; label = 'Not responding'; detail = `${e.message}. Tries again next scan.${stale}`; }
  else if (st.partial) { status = 'partial'; label = 'Connected, some lookups deferred'; detail = st.notes.join(' '); }
  else if (st.delayed) { status = 'delayed'; label = 'Connected, feed may be delayed'; detail = st.delayed; }
  else { status = 'ok'; label = 'Connected'; detail = [st.waited ? `Waited ${dur(st.waited)} for the per-minute limit.` : '', ...st.notes].filter(Boolean).join(' '); }

  // Remember across scans.
  prev.lastAttempt = iso(NOW());
  if (['ok', 'partial', 'delayed'].includes(status)) { prev.lastOk = iso(NOW()); prev.failStreak = 0; }
  else if (status !== 'paused' && status !== 'manual') prev.failStreak = (prev.failStreak || 0) + 1;
  prev.retryAt = e && e.retryAt ? e.retryAt : st.retryAt || null;
  const attention = status === 'auth' || prev.failStreak >= 4 || (!s.manual && dataFrom && (NOW() - Date.parse(dataFrom)) / 864e5 > 3) || (!s.manual && fallback && !(use || []).length);
  report.push({ key: s.key, name: s.name, status, label, detail, calls: st.calls, waited: Math.round(st.waited / 1000), lastOk: prev.lastOk || null, lastAttempt: prev.lastAttempt, retryAt: iso(prev.retryAt), dataFrom: s.manual ? st.fileDate || null : dataFrom, failStreak: prev.failStreak || 0, attention: !!attention, leads: kept });
  console.log(`${s.key}: ${status}${detail ? ' (' + detail + ')' : ''}, ${kept} raw leads`);
}
const out = finalize(leads, { AS_OF, FROM, DAYS, sources: SOURCES.filter((s) => !idle.has(s.key)), checked: CHECKED, counts });
out.meta.dropped.duplicates += sameCase; // counted with the caption duplicates finalize found
for (const r of report) r.leads = counts[r.key] || 0; // after the relevance filter and dedupe
H.runs = [{ at: iso(NOW()), s: Object.fromEntries(report.map((r) => [r.key, r.status])), leads: out.leads.length }, ...(H.runs || [])].slice(0, 14);
out.meta.health = { at: iso(NOW()), schedule: 'Scans run twice a day, at about 6 am and 6 pm Eastern.', sources: report, runs: H.runs };
await writeFile('.cache/health.json', JSON.stringify(H));
await mkdir('data', { recursive: true });
await writeFile('data/leads.json', JSON.stringify(out));
console.log(summary(out), counts);

// Status table for the GitHub Actions run page. Counts and statuses only: the repo is public.
if (process.env.GITHUB_STEP_SUMMARY) {
  const rowsMd = report.map((r) => `| ${r.name} | ${r.label} | ${r.leads} | ${r.calls} | ${(r.detail || '').replace(/\|/g, '/')} |`).join('\n');
  await appendFile(process.env.GITHUB_STEP_SUMMARY, `### Source status\n\n| Source | Status | Cases | API calls | Detail |\n|---|---|---|---|---|\n${rowsMd}\n\n${out.leads.length} cases in the page.\n`);
}
const core = report.find((r) => r.key === 'courtlistener');
if (!core.leads) { console.log('::error::No federal cases this scan and no earlier pull to fall back on: nothing to publish.'); process.exitCode = 2; }
else if (report.some((r) => r.attention)) {
  for (const r of report.filter((x) => x.attention)) console.log(`::error::${r.name}: ${r.label}. ${r.detail}`);
  process.exitCode = 4;
} else for (const r of report.filter((x) => !['ok', 'manual'].includes(x.status))) console.log(`::warning::${r.name}: ${r.label}. ${r.detail}`);
