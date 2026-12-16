// model.mjs: the client, the parties, areas of expertise, scoring rules and the final
// assembly into data/leads.json. Shared by collect.mjs (real sources) and sample.mjs
// (labeled sample data), so both are scored by exactly the same rules.
import { title, isEntity } from './lib.mjs';

// ============================================================ CLIENT
export const CLIENT = {
  name: 'School Liability Expert Group',
  legalName: 'Education Management Consulting, LLC',
  title: 'School Litigation Desk',
  subtitle: 'New lawsuits against schools, districts and youth organizations, with the law firms on each case',
  site: 'https://education-expert.com',
  region: 'NJ',
  currency: 'USD', locale: 'en-US',
};

// ============================================================ who counts as a school-side party
export const SCHOOL = /\b(BOARD OF (EDUCATION|ED\.?|TRUSTEES|REGENTS)|BD\.? OF ED|SCHOOL|SCHOOLS|SCH\.? DIST|DISTRICT|ISD|USD|REGIONAL|CHARTER|ACADEMY|PREPARATORY|PREP|UNIVERSITY|UNIV\.?|COLLEGE|SEMINARY|INSTITUTE OF TECHNOLOGY|DEPARTMENT OF EDUCATION|DEP'?T OF EDUC|DAY ?CARE|CHILD ?CARE|EARLY LEARNING|MONTESSORI|YMCA|YWCA|BOY SCOUTS|GIRL SCOUTS|SUMMER CAMP|CAMP|DIOCESE|ARCHDIOCESE|YOUTH)\b/i;
export const NOT_SCHOOL = /\b(SCHOOL OF (MEDICINE|LAW) HOSPITAL|DRIVING SCHOOL|TRUCKING|INSURANCE|HEALTHCARE|HEALTH CARE|MEDICAL CENTER|HOSPITALS?|HEALTH SYSTEMS?|BANK|WATER DISTRICT|SEWER|FIRE DISTRICT|PARK DISTRICT|DISTRICT ATTORNEY|DISTRICT OF COLUMBIA|DISTRICT COURT|UNITED STATES)\b/i;
export const isSchool = (s) => SCHOOL.test(s || '') && !NOT_SCHOOL.test(s || '');
export function schoolKind(s) {
  if (/BOARD OF ED|BD\.? OF ED|SCHOOL DIST|SCH\.? DIST|PUBLIC SCHOOLS|REGIONAL|ISD|USD|DEPARTMENT OF EDUCATION|DEP'?T OF EDUC/i.test(s)) return 'k12';
  if (/CHARTER/i.test(s)) return 'charter';
  if (/DIOCESE|ARCHDIOCESE|CATHOLIC|CHRISTIAN|HEBREW|YESHIVA|PREPARATORY|PREP|ACADEMY|MONTESSORI/i.test(s)) return 'private';
  if (/UNIVERSITY|UNIV|COLLEGE|SEMINARY|INSTITUTE OF TECHNOLOGY/i.test(s)) return 'higher';
  if (/DAY ?CARE|CHILD ?CARE|EARLY LEARNING|YMCA|YWCA|SCOUTS|CAMP|YOUTH/i.test(s)) return 'youth';
  if (/SCHOOL/i.test(s)) return 'k12';
  return 'other';
}
export const KIND_LABEL = { k12: 'Public school district', charter: 'Charter school', private: 'Private or religious school', higher: 'College or university', youth: 'Daycare, camp or youth organization', other: 'Education-related party' };

// Caption: "J.D. v. WEST ORANGE BOARD OF EDUCATION et al". Private plaintiffs are shown by initials only.
export function splitCaption(caption) {
  const [p = '', d = ''] = String(caption || '').split(/\s+v\.?\s+/i);
  return { plaintiff: p.trim(), defendant: d.replace(/\bet al\.?$/i, '').trim() };
}
export function initials(name) {
  if (!name) return '';
  if (isEntity(name) || isSchool(name)) return title(name);
  if (/^(JOHN|JANE|J\.?) DOE|^DOE\b|^[A-Z]\.\s?[A-Z]\./i.test(name)) return name.replace(/\s+et al\.?$/i, '').toUpperCase().slice(0, 12);
  return name.split(/[\s,]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase() + '.').join('');
}
export const minorPlaintiff = (p) => /^([A-Z]\.){1,3}|^(JOHN|JANE|J\.|MINOR|INFANT)\b|\bDOE\b|\b(PARENT|GUARDIAN|O\/B\/O|ON BEHALF OF|P\/N\/G|G\/A\/L)\b/i.test(p || '');

// ============================================================ areas of expertise (from education-expert.com)
export const SERVICES = {
  sped: { label: 'Special education and due process', url: 'https://education-expert.com/special-education-due-process-and-disability-discrimination/' },
  disability: { label: 'Section 504, ADA and disability', url: 'https://education-expert.com/disability-accommodation-and-services/' },
  title9: { label: 'Sexual harassment, abuse and Title IX', url: 'https://education-expert.com/sexual-harassment-and-title-ix/' },
  hib: { label: 'Harassment, intimidation and bullying', url: 'https://education-expert.com/harassment-intimidation-and-bullying-hib/' },
  abuse: { label: 'Child abuse in schools and youth organizations', url: 'https://education-expert.com/child-abuse-in-schools-daycares-churches-other-youth-oriented-organizations/' },
  injury: { label: 'Student injury, supervision and negligence', url: 'https://education-expert.com/school-negligence-cases-personal-injury-liability/' },
  employment: { label: 'School employee hiring, screening and rights', url: 'https://education-expert.com/school-employee-rights/' },
  rights: { label: 'Student rights', url: 'https://education-expert.com/student-rights/' },
  higher: { label: 'Colleges and universities', url: 'https://education-expert.com/colleges-and-universities/' },
  private: { label: 'Private and religious schools', url: 'https://education-expert.com/private-religious-schools/' },
  youth: { label: 'Daycares, camps and youth organizations', url: 'https://education-expert.com/daycare-summer-camp-expert/' },
};
// Federal cause codes and nature of suit -> areas.
export function classify({ cause = '', nos = '', caption = '', text = '', kind }) {
  const s = `${cause} ${nos} ${caption} ${text}`;
  const a = new Set();
  if (/1400|1401|1412|1414|1415|IDEA|INDIVIDUALS WITH DISABILIT|SPECIAL ED|DUE PROCESS|IEP/i.test(s)) a.add('sped');
  if (/29:794|REHAB|504|12101|12131|12132|12182|AMERICANS WITH DISAB|ADA\b|446|445/i.test(s)) a.add('disability');
  if (/1681|TITLE IX|SEXUAL|SEX DISCRIM/i.test(s)) a.add('title9');
  if (/BULLY|HARASSMENT, INTIMIDATION|HIB\b/i.test(s)) a.add('hib');
  if (/ABUSE|MOLEST|ASSAULT|CHILD VICTIMS|GROOM/i.test(s)) a.add('abuse');
  if (/PERSONAL INJ|NEGLIGEN|WRONGFUL DEATH|36[0-9]\b|SUPERVISION|INJURY/i.test(s)) a.add('injury');
  if (/2000E|TITLE VII|EMPLOYMENT|442\b|621|AGE DISCRIM|FMLA|WRONGFUL TERMINATION|RETALIAT/i.test(s)) a.add('employment');
  if (/1983|CIVIL RIGHTS|FIRST AMENDMENT|DUE PROCESS|EXPULSION|SUSPENSION|DISCIPLINE|440\b|448\b/i.test(s) && !a.size) a.add('rights');
  if (kind === 'higher') a.add('higher');
  if (kind === 'private') a.add('private');
  if (kind === 'youth') a.add('youth');
  if (!a.size) a.add('rights');
  return [...a];
}
export const OFF_TOPIC_NOS = /^(1[0-9]0|190|195|196|2[0-9]0|3[1-4][0-9]|37[0-9]|38[0-9]|4[0-3]0|46[2-5]|5[0-9][0-9]|6[0-9][0-9]|7[0-9][0-9]|8[0-9][0-9]|9[0-9][0-9])\b/; // contract, property, prisoner, labor, IP, tax, social security...

// ============================================================ helpers for law firm contacts
export function parseAttorney(a) {
  const raw = String(a.contact_raw || '').split(/\n+/).map((x) => x.trim()).filter(Boolean);
  const firm = raw.find((x) => /\b(LLC|LLP|L\.L\.C|P\.C\.|PC|P\.A\.|PLLC|LAW|ATTORNEYS?|ASSOCIATES|GROUP|& |COUNSEL|OFFICE OF)\b/i.test(x) && !/@/.test(x)) || '';
  const phone = a.phone || (raw.join(' ').match(/\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}/) || [])[0] || '';
  const email = a.email || (raw.join(' ').match(/[\w.+-]+@[\w-]+\.[\w.]+/) || [])[0] || '';
  const addrLines = raw.filter((x) => x !== firm && !/@|^\(?\d{3}\)?[-.\s]\d{3}|fax|lead attorney|attorney to be noticed|designation|pro hac/i.test(x));
  return { name: title(a.name || ''), org: firm ? title(firm) : '', address: addrLines.slice(0, 3).map(title).join(', '), phone, email };
}


// ============================================================ RULES
export const CORE = new Set(['title9', 'sped', 'hib', 'abuse', 'injury', 'disability']);
export const rulesFor = (DAYS) => [
  ['t7', 'Timing', 'Filed 7 days ago or less', 24, (l) => l.age <= 7],
  ['t14', 'Timing', 'Filed 8 to 14 days ago', 16, (l) => l.age > 7 && l.age <= 14],
  ['t30', 'Timing', `Filed 15 to ${DAYS} days ago`, 8, (l) => l.age > 14],
  ['complaint', 'Event', 'New complaint filed', 22, (l) => l.f.event === 'complaint'],
  ['removal', 'Event', 'State court case removed to federal court (defense counsel already engaged)', 12, (l) => l.f.event === 'removal'],
  ['activity', 'Event', 'Current-year case seen in the feed, filing entry not captured', 4, (l) => l.f.event === 'activity'],
  ['nos448', 'Event', 'Federal nature of suit 448, Civil Rights: Education', 10, (l) => /448|Education/i.test(l.f.nos || '')],
  ['k12', 'Fit', 'Defendant is a public school district or board of education', 14, (l) => l.f.schoolKind === 'k12'],
  ['privyouth', 'Fit', 'Defendant is a private, religious or charter school, daycare, camp or youth organization', 12, (l) => ['private', 'charter', 'youth'].includes(l.f.schoolKind)],
  ['higher', 'Fit', 'Defendant is a college or university', 6, (l) => l.f.schoolKind === 'higher'],
  ['core', 'Fit', 'Claim in a core expertise area (Title IX, special education, bullying, abuse, supervision, disability)', 12, (l) => (l.f.areas || []).some((a) => CORE.has(a))],
  ['biz', 'Fit', 'Plaintiff is a business (usually a vendor or contract dispute)', -15, (l) => l.f.plaintiffKind === 'entity' && !(l.f.areas || []).some((a) => CORE.has(a))],
  ['minor', 'Fit', 'Plaintiff filed by initials, as a Doe, or through a parent (usually a student)', 8, (l) => l.f.minor],
  ['nj', 'Geography', 'New Jersey case (home state)', 18, (l) => l.region === 'NJ'],
  ['near', 'Geography', 'New York or Pennsylvania case', 8, (l) => ['NY', 'PA'].includes(l.region)],
  ['counsel', 'Contact', 'Law firm or attorney named on the docket', 8, (l) => l.contacts.some((c) => /counsel/i.test(c.role) && (c.org || c.name))],
  ['pside', 'Contact', 'Plaintiff counsel identified (they hire experts first)', 4, (l) => l.contacts.some((c) => c.role === 'Plaintiff counsel')],
  ['reach', 'Contact', 'Attorney phone or email on the docket', 8, (l) => l.contacts.some((c) => c.phone || c.email)],
  ['prose', 'Contact', 'Plaintiff represents themselves (no law firm to approach yet)', -10, (l) => l.f.proSe],
];
export const GRADES = [['A', 75], ['B', 60], ['C', 45], ['D', -999]];
export const GRADE_ACTION = { A: 'Call plaintiff counsel this week; send defense counsel a short note', B: 'Email both firms this month', C: 'Add the firms to the next mailing and watch the docket', D: 'Track only' };
export const GROUP_WHY = { Timing: 'How recently the case was filed', Event: 'What happened and how clearly it is a new school case', Fit: 'How closely the case matches the firm\'s expertise', Geography: 'Distance from the firm\'s home state', Contact: 'Whether the docket names reachable counsel' };

// ============================================================ assemble
// leads: mapped leads with date; ctx: { AS_OF, FROM, DAYS, sources, checked, counts, sample }
// A lead is a lawsuit AGAINST a school-side party. Kept: the school is a defendant, or a
// school sues an individual (usually a district appealing a special education decision
// against a parent). Dropped: schools suing companies (social media, PBM and product
// cases) and cases where no party is a school (hospitals that share a university name).
export function relevant(l) {
  const [p = '', d = ''] = String(l.f.caption || '').split(/\s+v\.\s+/);
  if (isSchool(d)) return true;
  if (isSchool(p) && d && !isEntity(d) && !isSchool(d)) return true;
  return false;
}
// The same case filed or docketed twice (member case and transferred copy): keep the
// record with the most counsel detail, then the earliest filing.
function dedupe(leads) {
  const best = new Map();
  for (const l of leads) {
    const k = `${l.f.courtId || ''}|${String(l.f.caption || '').toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
    const cur = best.get(k);
    const rank = (x) => x.contacts.filter((c) => c.phone || c.email).length * 10 + x.contacts.length;
    if (!cur || rank(l) > rank(cur) || (rank(l) === rank(cur) && l.date < cur.date)) best.set(k, l);
  }
  return [...best.values()];
}

export function finalize(input, ctx) {
  const { AS_OF, FROM, DAYS } = ctx;
  const asOf = new Date(AS_OF + 'T00:00:00Z');
  const RULES = rulesFor(DAYS);
  const kept = input.filter(relevant);
  // Why each dropped result was left out, counted from the data itself.
  const schoolSuing = input.filter((l) => !relevant(l) && isSchool(String(l.f.caption || '').split(/\s+v\.\s+/)[0] || '')).length;
  const leads = dedupe(kept);
  ctx.dropped = { notAgainstSchool: input.length - kept.length, schoolSuing, noSchool: input.length - kept.length - schoolSuing, duplicates: kept.length - leads.length };
  if (ctx.counts) for (const k of Object.keys(ctx.counts)) ctx.counts[k] = leads.filter((l) => l.source === k).length;
  for (const l of leads) {
    // Removals are flagged in the federal cause field (e.g. '28:1332 Diversity-Petition for Removal').
    if (l.f.event === 'complaint' && /removal/i.test(l.f.cause || '')) { l.f.event = 'removal'; l.type = l.region === 'NJ' ? 'Removed from NJ state court' : 'Removed from state court'; }
    l.age = Math.round((asOf - new Date(l.date + 'T00:00:00Z')) / 864e5);
    const hits = RULES.filter((r) => { try { return r[4](l); } catch { return false; } });
    l.score = Math.max(0, Math.min(100, hits.reduce((a, r) => a + r[3], 0)));
    l.grade = GRADES.find(([, m]) => l.score >= m)[0];
    l.why = hits.map((r) => ({ id: r[0], label: r[2], pts: r[3] }));
    l.products = (l.f.areas || []).slice(0, 3).map((k) => ({ need: 'Area of expertise', id: k, title: SERVICES[k].label, url: SERVICES[k].url, price: null }));
  }
  leads.sort((a, b) => b.score - a.score || b.date.localeCompare(a.date));
  // Law firms across all cases: the client's real target list.
  const firms = new Map();
  for (const l of leads) for (const c of l.contacts) {
    if (!/counsel/i.test(c.role) || !(c.org || c.name)) continue;
    const k = (c.org || c.name).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const f = firms.get(k) || { id: 'F' + k.slice(0, 40), name: c.org || c.name, sides: {}, cases: [], states: new Set(), areas: new Set(), phone: c.phone, email: c.email, address: c.address, attorneys: new Set() };
    f.sides[c.role] = (f.sides[c.role] || 0) + 1; f.cases.push(l.id); f.states.add(l.region); (l.f.areas || []).forEach((a) => f.areas.add(a));
    if (c.name) f.attorneys.add(c.name); if (!f.phone && c.phone) f.phone = c.phone; if (!f.email && c.email) f.email = c.email; if (!f.address && c.address) f.address = c.address;
    firms.set(k, f);
  }
  return {
    meta: { ...CLIENT, asOf: AS_OF, from: FROM, days: DAYS, built: new Date().toISOString(), sample: !!ctx.sample, dropped: ctx.dropped },
    leads,
    firms: [...firms.values()].map((f) => ({ ...f, cases: [...new Set(f.cases)], states: [...f.states], areas: [...f.areas].map((a) => SERVICES[a].label), attorneys: [...f.attorneys] })).sort((a, b) => b.cases.length - a.cases.length || a.name.localeCompare(b.name)),
    services: SERVICES,
    sources: ctx.sources.map(({ fetch, map, ...s }) => ({ ...s, count: (ctx.counts || {})[s.key] || 0 })),
    checked: ctx.checked,
    rules: RULES.map(([id, group, label, pts]) => ({ id, group, label, pts, n: leads.filter((l) => l.why.some((w) => w.id === id)).length })),
    groups: GROUP_WHY,
    grades: GRADES.map(([g, min]) => ({ g, min, action: GRADE_ACTION[g] })),
  };
}
export function summary(out) {
  const g = (x) => out.leads.filter((l) => l.grade === x).length;
  const pct = (x) => Math.round((100 * g(x)) / (out.leads.length || 1));
  return `leads: ${out.leads.length}  A ${g('A')} (${pct('A')}%)  B ${g('B')} (${pct('B')}%)  C ${g('C')} (${pct('C')}%)  D ${g('D')} (${pct('D')}%)  firms ${out.firms.length}`;
}
