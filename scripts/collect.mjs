// Build data/leads.json: new lawsuits against schools, districts and youth organizations,
// scored as outreach leads for School Liability Expert Group (Education Management
// Consulting), matched to the firm's areas of expertise, with the law firms on each case.
//
//   node scripts/collect.mjs --as-of 2026-12-16 [--days 30]
//   COURTLISTENER_TOKEN=... node scripts/collect.mjs --as-of 2026-12-16
//
// Sources (see brief.md):
//   courtlistener  Federal district courts via CourtListener's RECAP archive of PACER (free token)
//   njd-rss        U.S. District Court for New Jersey live docket feed (free, last ~24 h, archived per run)
//   nj-state       NJ Superior Court cases exported by hand from eCourts (data/input/nj-ecourts.csv)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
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
const CL = 'https://www.courtlistener.com/api/rest/v4';
const CL_TOKEN = process.env.COURTLISTENER_TOKEN;
// CourtListener allows 5 API calls a minute on a standard token. One call every 12.5 s,
// and on a 429 wait for the Retry-After the server sends.
const CL_GAP = +(process.env.COURTLISTENER_GAP_MS || 12500);
const ENRICH = +arg('--enrich', 25); // dockets to look up for attorney phone, email, address and side
let clLast = 0, clCalls = 0;
async function clGet(url) {
  for (let i = 0; i < 6; i++) {
    const wait = clLast + CL_GAP - Date.now(); if (wait > 0) await sleep(wait);
    clLast = Date.now(); clCalls++;
    const r = await fetch(url, { headers: { Authorization: `Token ${CL_TOKEN}`, Accept: 'application/json' } }).catch(() => null);
    if (r && r.ok) return r.json();
    if (r && (r.status === 401 || r.status === 403)) throw new Error(`CourtListener refused the token (${r.status}). Check COURTLISTENER_TOKEN in .env`);
    if (r && r.status === 404) return null;
    const ra = r && +r.headers.get('retry-after');
    const pause = (ra ? ra * 1000 : CL_GAP) + 1000;
    console.log(`courtlistener: ${r ? r.status : 'network error'}, waiting ${Math.round(pause / 1000)} s`);
    await sleep(pause);
  }
  throw new Error('courtlistener: gave up on ' + url);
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
      if (!CL_TOKEN) { console.log('courtlistener: COURTLISTENER_TOKEN not set, skipped (free token: courtlistener.com/sign-in, then Profile > API)'); return []; }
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
      let looked = 0, cached = 0;
      for (const r of ranked) {
        const f = new URL(`${r.docket_id}.json`, CL_CACHE);
        try { r._att = JSON.parse(await readFile(f, 'utf8')); cached++; continue; } catch { /* not cached */ }
        if (looked >= ENRICH) continue;
        const d = await clGet(`${CL}/attorneys/?docket=${r.docket_id}`);
        r._att = d?.results || []; looked++;
        await writeFile(f, JSON.stringify(r._att));
        console.log(`courtlistener: attorneys ${looked}/${ENRICH} (${r.caseName.slice(0, 50)})`);
      }
      console.log(`courtlistener: ${list.length} cases, attorney details for ${looked + cached} (${cached} from cache), ${clCalls} API calls`);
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
      const xml = await getText('https://ecf.njd.uscourts.gov/cgi-bin/rss_outside.pl').catch(() => '');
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
      // One row per case: the earliest qualifying entry in the window.
      const byCase = new Map();
      for (const e of Object.values(arch)) {
        const [num, ...rest] = e.title.split(' '); const caption = rest.join(' ');
        if (!/-cv-/.test(num) || e.date < w.FROM || e.date > w.AS_OF) continue;
        const { plaintiff, defendant } = splitCaption(caption);
        if (!isSchool(defendant) && !isSchool(plaintiff)) continue;
        const yr = 2000 + +num.split(':')[1].split('-')[0];
        if (yr < +w.AS_OF.slice(0, 4)) continue; // older cases: ongoing activity, not new suits
        const prev = byCase.get(num);
        const isNew = /^(Complaint|Notice of Removal|Civil Cover Sheet)/i.test(e.entry);
        if (!prev || (isNew && !prev.isNew) || (isNew === prev.isNew && e.date < prev.date)) byCase.set(num, { ...e, num, caption, isNew });
      }
      return [...byCase.values()];
    },
    map: (e) => {
      const { plaintiff, defendant } = splitCaption(e.caption);
      const school = isSchool(defendant) ? defendant : plaintiff;
      const kind = schoolKind(school);
      const removal = /Removal/i.test(e.entry);
      return {
        id: 'NJ' + (e.link.match(/\?(\d+)/) || [])[1], type: removal ? 'Removed from NJ state court' : e.isNew ? 'New federal lawsuit' : 'New 2026 case, first seen in feed',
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
    fetch: async () => { const f = 'data/input/nj-ecourts.csv'; if (!(await exists(f))) { console.log(`nj-state: no ${f}, skipped`); return []; } return csvFile(f); },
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

const CHECKED = [
  { name: 'PACER direct (all federal courts)', url: 'https://pacer.uscourts.gov/pacer-pricing-how-fees-work', why: 'The source of record, but every search and docket page costs $0.10 (search results have no cap; documents cap at $3). Fees under $30 a quarter are waived. The archive above gives the same filings free; PACER is for pulling a specific docket\'s attorneys when the archive lacks them.' },
  { name: 'NJ Courts eCourts public portal (automated)', url: 'https://portal.njcourts.gov/', why: 'Requires registration and a reCAPTCHA per search, and the site blocks automated traffic (Imperva). Used through manual export only.' },
  { name: 'Trellis (state trial court data)', url: 'https://trellis.law/', why: 'Covers state trial courts with search and alerts; listed from about $99.95 a month on aggregator sites. New Jersey coverage and API pricing need confirming with sales.' },
  { name: 'UniCourt Legal Data API', url: 'https://unicourt.com/pricing', why: 'Federal and many state courts in one API, custom priced (third-party listings start near $2,250 a month). Confirm New Jersey Superior Court coverage before buying.' },
  { name: 'Docket Alarm (Fastcase / vLex)', url: 'https://www.docketalarm.com/', why: 'Federal and state dockets with alerts; per-search and subscription pricing on request. Confirm NJ coverage.' },
  { name: 'NJ Judiciary Electronic Access Program', url: 'https://www.njcourts.gov/', why: 'Paid subscriber access to case management data, historically billed per minute of use. A possible bulk route for NJ state cases; terms and current rates need a call to the Judiciary.' },
  { name: 'Federal Judicial Center Integrated Database', url: 'https://www.fjc.gov/research/idb', why: 'Free case-level data on every federal civil case with nature of suit codes, but released in quarterly batches, so too old for a 30-day window. Planned for the multi-year trend view.' },
];

// ============================================================ collect, score, write
const leads = []; const counts = {}; const seenCase = new Set();
for (const s of SOURCES) {
  let rows = [];
  try { rows = await s.fetch(W); } catch (e) { console.log(`${s.key}: failed, ${e.message}`); }
  let kept = 0;
  for (const r of rows) {
    const l = s.map(r); if (!l || !l.date || !l.title) continue;
    if (l.f.caseKey && seenCase.has(l.f.caseKey)) continue; // the same case from an earlier source
    if (l.date < FROM || l.date > AS_OF) continue;
    seenCase.add(l.f.caseKey);
    Object.assign(l, { kind: s.kind, source: s.key, region: l.region || CLIENT.region, contacts: l.contacts || [], f: l.f || {}, links: l.links || [] });
    leads.push(l); kept++;
  }
  counts[s.key] = kept;
  console.log(`${s.key}: ${rows.length} rows, ${kept} leads`);
}
const out = finalize(leads, { AS_OF, FROM, DAYS, sources: SOURCES, checked: CHECKED, counts });
await mkdir(new URL('../data/', import.meta.url), { recursive: true });
await writeFile(new URL('../data/leads.json', import.meta.url), JSON.stringify(out));
console.log(summary(out), counts);
