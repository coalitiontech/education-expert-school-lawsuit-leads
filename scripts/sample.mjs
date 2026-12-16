// Write data/sample-leads.json: SAMPLE data in the exact shape collect.mjs produces, scored
// by the same rules, so the dashboard can be designed and demoed before the real pull
// finishes. Every school, firm, attorney, docket number, phone and email here is invented:
// place names are made up, phones use the 555-01xx range reserved for fiction, emails use
// the reserved .example domain, and docket numbers sit far above any real D.N.J. sequence.
// The page shows "Sample data" on every screen when meta.sample is true.
//
//   node scripts/sample.mjs --as-of 2026-12-16 [--n 140]
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { arg } from './lib.mjs';
import { finalize, summary } from './model.mjs';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const AS_OF = arg('--as-of', new Date().toISOString().slice(0, 10));
const DAYS = +arg('--days', 30);
const N = +arg('--n', 140);
const FROM = new Date(new Date(AS_OF + 'T00:00:00Z').getTime() - DAYS * 864e5).toISOString().slice(0, 10);

// Source descriptions come from the real collector's last output, so the Sources tab matches.
let real;
try { real = JSON.parse(await readFile('data/leads.json', 'utf8')); } catch { console.error('Run node scripts/collect.mjs once first (it writes the source descriptions).'); process.exit(1); }

let seed = 20261216;
const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return ((seed >>> 0) % 1e6) / 1e6; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const weighted = (pairs) => { let r = rnd() * pairs.reduce((s, p) => s + p[1], 0); for (const [v, w] of pairs) { if ((r -= w) <= 0) return v; } return pairs[0][0]; };

const PLACES = ['Kestrel Bay', 'Larkspur Hollow', 'Quillfield', 'Ember Ridge', 'Wrenmoor', 'Thistledown', 'Marrowgate', 'Silverfen', 'Brackenford', 'Cinder Vale', 'Halloway Creek', 'Fallowmere', 'Juniper Crossing', 'Ravenholt', 'Stonebrook Glen', 'Tamsin Lake', 'Vellum Park', 'Willowbend Reach', 'Ashcombe Heights', 'Corriveau Falls', 'Glimmerwood', 'Pellbrook', 'Saffron Bluff', 'Upper Wexmoor'];
const STATES = [['NJ', 34], ['NY', 12], ['PA', 10], ['CA', 9], ['TX', 7], ['IL', 6], ['FL', 6], ['OH', 4], ['MA', 4], ['GA', 3], ['MI', 3], ['WA', 2]];
const COURT = { NJ: ['njd', 'D.N.J.', 'District of New Jersey'], NY: ['nysd', 'S.D.N.Y.', 'Southern District of New York'], PA: ['paed', 'E.D. Pa.', 'Eastern District of Pennsylvania'], CA: ['cacd', 'C.D. Cal.', 'Central District of California'], TX: ['txsd', 'S.D. Tex.', 'Southern District of Texas'], IL: ['ilnd', 'N.D. Ill.', 'Northern District of Illinois'], FL: ['flmd', 'M.D. Fla.', 'Middle District of Florida'], OH: ['ohnd', 'N.D. Ohio', 'Northern District of Ohio'], MA: ['mad', 'D. Mass.', 'District of Massachusetts'], GA: ['gand', 'N.D. Ga.', 'Northern District of Georgia'], MI: ['mied', 'E.D. Mich.', 'Eastern District of Michigan'], WA: ['wawd', 'W.D. Wash.', 'Western District of Washington'] };
const NJ_COUNTIES = ['Bergen', 'Essex', 'Middlesex', 'Monmouth', 'Ocean', 'Camden', 'Morris', 'Union', 'Burlington', 'Passaic'];

const SCHOOLS = {
  k12: (p) => pick([`${p} Board of Education`, `${p} School District`, `${p} Regional School District`, `${p} Public Schools`, `${p} Township Board of Education`]),
  charter: (p) => `${p} Charter School`,
  private: (p) => pick([`${p} Preparatory Academy`, `St. Brendan's School of ${p}`, `${p} Country Day School`, `${p} Montessori Academy`]),
  higher: (p) => pick([`${p} University`, `${p} College`, `${p} Community College`]),
  youth: (p) => pick([`${p} Early Learning Center`, `${p} Summer Camp`, `${p} Youth Athletic League`, `${p} Daycare`]),
};
const KIND_W = [['k12', 55], ['private', 12], ['higher', 15], ['youth', 10], ['charter', 8]];

// Claim templates: nature of suit, cause, areas.
const CLAIMS = [
  { w: 22, nos: '448 Civil Rights: Education', cause: '20:1681 Title IX Educational Amendments', areas: ['title9'] },
  { w: 16, nos: '448 Civil Rights: Education', cause: '20:1415 Individuals with Disabilities Education Act', areas: ['sped', 'disability'] },
  { w: 10, nos: '446 Civil Rights: Americans with Disabilities - Other', cause: '42:12132 Americans with Disabilities Act', areas: ['disability'] },
  { w: 12, nos: '440 Civil Rights: Other', cause: '42:1983 Civil Rights Act (bullying and failure to protect)', areas: ['hib', 'rights'] },
  { w: 10, nos: '360 P.I.: Other', cause: '28:1332 Diversity: negligent supervision', areas: ['injury'] },
  { w: 9, nos: '440 Civil Rights: Other', cause: '42:1983 Civil Rights Act (sexual abuse by staff member)', areas: ['abuse', 'title9'] },
  { w: 7, nos: '442 Civil Rights: Employment', cause: '42:2000e Title VII Job Discrimination', areas: ['employment'] },
  { w: 6, nos: '440 Civil Rights: Other', cause: '42:1983 Civil Rights Act (student discipline and expulsion)', areas: ['rights'] },
  { w: 4, nos: '362 P.I.: Medical Malpractice', cause: '28:1332 Diversity: injury on school transportation', areas: ['injury'] },
];

const FIRM_P = [ // plaintiff-side firms, some appear many times
  ['Okafor & Lindqvist LLC', 'NJ', 6], ['Harlan Voss LLP', 'NJ', 5], ['Pemberton Reyes P.C.', 'NY', 4], ['Castellano Whitfield LLP', 'PA', 4], ['Delacroix & Hale LLC', 'NJ', 3],
  ['Quintero Blackwood LLP', 'CA', 3], ['Morrow Tanaka Law Group', 'IL', 2], ['Ainsley Rourke & Pratt LLC', 'FL', 2], ['Vance Halvorsen P.A.', 'TX', 2], ['Sterling Okonkwo Law', 'NY', 2],
];
const FIRM_D = [ // school defense firms
  ['Brandt Mercer & Associates', 'NJ', 6], ['Fennimore Ashby P.C.', 'NJ', 4], ['Galloway Strand LLP', 'NY', 3], ['Whitcombe Ferris LLC', 'PA', 3], ['Ostrowski Lane LLP', 'CA', 2], ['Thorne Abernathy P.C.', 'TX', 2],
];
const FIRST = ['Alana', 'Marcus', 'Priya', 'Daniel', 'Renee', 'Tomas', 'Grace', 'Isaac', 'Leila', 'Owen', 'Simone', 'Victor', 'Nadia', 'Elliot', 'Joanna', 'Rafael'];
const LAST = ['Voss', 'Okafor', 'Lindqvist', 'Reyes', 'Whitfield', 'Hale', 'Blackwood', 'Tanaka', 'Rourke', 'Halvorsen', 'Mercer', 'Ashby', 'Strand', 'Ferris', 'Lane', 'Abernathy'];
const AREA = { NJ: ['201', '973', '732', '856'], NY: ['212', '718'], PA: ['215', '610'], CA: ['213', '310'], TX: ['713', '512'], IL: ['312'], FL: ['407', '813'] };
const slug = (s) => s.toLowerCase().replace(/&/g, '').replace(/\b(llc|llp|p\.?c\.?|p\.?a\.?|law group|associates|law)\b/g, '').replace(/[^a-z]+/g, '');
function counsel(role, [org, st]) {
  const name = `${pick(FIRST)} ${pick(LAST)}`;
  const ac = pick(AREA[st] || ['555']);
  return { role, org, name, address: `${100 + Math.floor(rnd() * 900)} ${pick(['Market', 'Broad', 'Main', 'Park', 'Court'])} Street, ${pick(PLACES)}, ${st}`, phone: `(${ac}) 555-01${String(Math.floor(rnd() * 100)).padStart(2, '0')}`, email: `${name.split(' ')[0][0].toLowerCase()}${name.split(' ')[1].toLowerCase()}@${slug(org)}.example` };
}
const weightedFirm = (list, st) => weighted(list.map((f) => [f, f[2] * (f[1] === st ? 4 : 1)]));

const leads = [];
const counts = { courtlistener: 0, 'njd-rss': 0, 'nj-state': 0 };
const LETTERS = 'ABCDEFGHJKLMNPRSTW';
const usedNames = new Set();
for (let i = 0; i < N; i++) {
  const st = weighted(STATES);
  const kind = weighted(KIND_W);
  let place, school, tries = 0;
  do { place = pick(PLACES); school = SCHOOLS[kind](place); } while (usedNames.has(school) && ++tries < 40);
  usedNames.add(school);
  const claim = weighted(CLAIMS.map((c) => [c, c.w]));
  const areas = [...claim.areas, ...(kind === 'higher' ? ['higher'] : kind === 'private' ? ['private'] : kind === 'youth' ? ['youth'] : [])];
  const age = Math.floor(Math.pow(rnd(), 1.3) * DAYS);
  const date = new Date(new Date(AS_OF + 'T00:00:00Z').getTime() - age * 864e5).toISOString().slice(0, 10);
  const stateCase = st === 'NJ' && rnd() < 0.22;
  const source = stateCase ? 'nj-state' : st === 'NJ' && rnd() < 0.25 ? 'njd-rss' : 'courtlistener';
  const event = source === 'njd-rss' ? weighted([['complaint', 5], ['removal', 4], ['activity', 1]]) : 'complaint';
  const minor = rnd() < 0.7 && !claim.areas.includes('employment');
  const proSe = rnd() < 0.06;
  const pInit = minor ? `${pick(LETTERS)}.${pick(LETTERS)}.` : `${pick(LETTERS)}.`;
  const contacts = [];
  if (!proSe && (source !== 'njd-rss' || rnd() < 0.3)) contacts.push(counsel('Plaintiff counsel', weightedFirm(FIRM_P, st)));
  if (source !== 'njd-rss' && rnd() < 0.55) contacts.push(counsel('Defense counsel', weightedFirm(FIRM_D, st)));
  if (source === 'courtlistener' && rnd() < 0.35) contacts.forEach((c) => { delete c.phone; delete c.email; delete c.address; c.role = 'Counsel of record'; }); // not enriched yet
  const [cid, cite, cname] = COURT[st];
  const county = stateCase ? pick(NJ_COUNTIES) : '';
  const CODE = { Bergen: 'BER', Essex: 'ESX', Middlesex: 'MID', Monmouth: 'MON', Ocean: 'OCN', Camden: 'CAM', Morris: 'MRS', Union: 'UNN', Burlington: 'BUR', Passaic: 'PAS' };
  const docket = stateCase ? `${CODE[county]}-L-00${9000 + i}-26` : `${1 + Math.floor(rnd() * 3)}:26-cv-9${String(1000 + i * 7).padStart(4, '0')}`;
  leads.push({
    id: 'SAMPLE' + String(i + 1).padStart(3, '0'), kind: 'lawsuit', source,
    type: event === 'removal' ? 'Removed from NJ state court' : event === 'activity' ? 'New 2026 case, first seen in feed' : stateCase ? 'New NJ state lawsuit' : 'New federal lawsuit',
    date, title: school, address: '', city: stateCase ? `${county} County` : cite, region: st, zip: '', contacts,
    f: {
      event, court: stateCase ? `NJ Superior Court, ${county} County` : cname, courtId: stateCase ? 'njsup' : cid, docket,
      nos: stateCase ? '' : claim.nos, cause: stateCase ? '' : claim.cause, caseType: stateCase ? pick(['Civil Rights', 'Personal Injury', 'Tort Other', 'Law Against Discrimination (LAD)']) : '',
      caption: `${pInit} v. ${school}`, plaintiffKind: 'person', minor, schoolKind: kind, areas: [...new Set(areas)].slice(0, 3), federal: !stateCase, proSe, enriched: contacts.some((c) => c.phone), sample: true,
    },
    links: [],
  });
  counts[source]++;
}

const out = finalize(leads, { AS_OF, FROM, DAYS, sources: real.sources, checked: real.checked, counts, sample: true });
await writeFile('data/sample-leads.json', JSON.stringify(out));
console.log('SAMPLE ' + summary(out), counts);
