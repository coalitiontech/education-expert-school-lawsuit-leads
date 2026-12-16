// config.js: School Litigation Desk (School Liability Expert Group).
// Labels, filters, columns, record facts, why-now lines, letters and CSV layouts.
// Client facts used in letters come from education-expert.com only.
window.LEAD_CONFIG = function (data, fmt) {
  const { esc, date, short } = fmt;
  const M = data.meta || {};
  const SERV = data.services || {};
  const SRC_SHORT = Object.fromEntries((data.sources || []).map((s) => [s.key, s.short || s.name]));
  const KIND = { k12: 'Public school district', charter: 'Charter school', private: 'Private or religious school', higher: 'College or university', youth: 'Daycare, camp or youth group', other: 'Other education party' };
  const EVENT = { complaint: 'New complaint', removal: 'Removed from state court', activity: 'New case, first seen' };
  const STATE = { NJ: 'New Jersey', NY: 'New York', PA: 'Pennsylvania', CA: 'California', TX: 'Texas', IL: 'Illinois', FL: 'Florida', OH: 'Ohio', MA: 'Massachusetts', GA: 'Georgia', MI: 'Michigan', WA: 'Washington', CO: 'Colorado', SC: 'South Carolina', TN: 'Tennessee', VA: 'Virginia', MD: 'Maryland', CT: 'Connecticut', NC: 'North Carolina', AZ: 'Arizona' };
  const areaLabel = (k) => (SERV[k] && SERV[k].label) || k;
  // Lowercase phrases for running text, so acronyms (Title IX, ADA) keep their case.
  const PHRASE = { sped: 'special education and due process', disability: 'Section 504 and the ADA', title9: 'sexual harassment and Title IX', hib: 'bullying and harassment', abuse: 'child abuse', injury: 'student injury and supervision', employment: 'school employment practices', rights: 'student rights', higher: 'higher education', private: 'private and religious schools', youth: 'daycares, camps and youth programs' };
  const areaText = (l) => (l.f.areas || []).map((a) => PHRASE[a] || areaLabel(a).toLowerCase()).join('; ');
  const counsel = (l, role) => l.contacts.filter((c) => c.role === role && (c.org || c.name));
  const anyCounsel = (l) => l.contacts.filter((c) => /counsel/i.test(c.role) && (c.org || c.name));
  const counselKind = (l) => (counsel(l, 'Plaintiff counsel').length ? 'Plaintiff counsel known' : anyCounsel(l).length ? 'Counsel named, side unknown' : l.f.proSe ? 'Self-represented plaintiff' : 'No counsel on file yet');
  const two = (a, b) => `${a}<span class="l2">${b || '&nbsp;'}</span>`;

  const SITE = 'education-expert.com';
  const FACTS = 'Our experts have worked on more than 1,000 school cases nationwide and have testified in 268 matters, for plaintiffs and defendants alike (about 57 and 43 percent of our caseload). Fewer than a quarter of our cases reach testimony, because most of the work lands during investigation and pretrial.';

  return {
    statuses: ['New', 'Emailed', 'Called', 'Consult booked', 'Retained', 'Not now', 'Do not contact'],
    hiddenStatuses: ['Do not contact'],
    sender: { name: '', title: 'School Liability Expert Group', phone: '', email: '', code: '' },
    defaultSort: 'score',
    fileBase: 'school-litigation-desk',

    derive: (l) => { l.counselKind = counselKind(l); l.stateName = STATE[l.region] || l.region; },
    search: (l) => [l.f.caption, l.f.docket, l.f.court, l.f.nos, l.f.cause, l.stateName, ...(l.f.areas || []).map(areaLabel)],

    filters: [
      { key: 'grade', label: 'Grade', get: (l) => l.grade, order: ['A', 'B', 'C', 'D'] },
      { key: 'state', label: 'State', get: (l) => l.region, order: ['NJ', 'NY', 'PA'], labels: STATE },
      { key: 'kind', label: 'Defendant', get: (l) => l.f.schoolKind, order: Object.keys(KIND), labels: KIND },
      { key: 'area', label: 'Area of expertise', get: (l) => l.f.areas || [], order: Object.keys(SERV), labels: Object.fromEntries(Object.entries(SERV).map(([k, v]) => [k, v.label])) },
      { key: 'event', label: 'Event', get: (l) => l.f.event, order: ['complaint', 'removal', 'activity'], labels: EVENT },
      { key: 'counsel', label: 'Counsel', get: (l) => l.counselKind, order: ['Plaintiff counsel known', 'Counsel named, side unknown', 'No counsel on file yet', 'Self-represented plaintiff'] },
      { key: 'source', label: 'Source', get: (l) => l.source, order: (data.sources || []).map((s) => s.key), labels: SRC_SHORT },
    ],

    // Sort keys for the ledger. r() is used by the CSV only; the ledger draws its own cells.
    columns: [
      { k: 'score', t: 'Score', desc: 1, v: (l) => l.score },
      { k: 'date', t: 'Filed', desc: 1, v: (l) => l.date },
      { k: 'state', t: 'State', v: (l) => l.stateName },
      { k: 'title', t: 'Defendant', v: (l) => l.title },
    ],

    figures: (leads) => [
      [leads.length, 'new cases'],
      [leads.filter((l) => l.grade === 'A').length, 'grade A'],
      [leads.filter((l) => l.region === 'NJ').length, 'in New Jersey'],
      [(data.firms || []).length, 'law firms'],
    ],
    gradeAction: Object.fromEntries((data.grades || []).map((g) => [g.g, g.action])),
    labels: { KIND, EVENT, STATE, areaLabel, SRC_SHORT },

    whyNow: (l) => {
      const when = `${date(l.date)}, ${l.age === 0 ? 'today' : l.age === 1 ? 'yesterday' : l.age + ' days ago'}`;
      const areas = areaText(l);
      if (l.f.event === 'removal') return `Removed from New Jersey state court to federal court on ${when}. The defense has counsel and is building its case now; plaintiff counsel will need an expert before discovery closes. Areas involved: ${areas}.`;
      if (l.f.event === 'activity') return `First seen on the federal docket on ${when}. Pull the complaint on PACER to confirm the claims and counsel before reaching out.`;
      if (l.f.proSe) return `Filed on ${when} by a plaintiff without a lawyer. Watch the docket: once counsel appears, they will need an expert. Areas involved: ${areas}.`;
      return `Filed on ${when}. Counsel usually retains experts in the first months, while the theory of the case is still taking shape. Areas involved: ${areas}.`;
    },

    record: (l) => {
      const f = l.f;
      return [
        ['Court', esc(f.court || '')],
        ['Docket', f.docket ? `<span class="mono">${esc(f.docket)}</span>` : ''],
        ['Caption', esc(f.caption || '')],
        ['Filed', date(l.date)],
        ['Nature of suit', esc(f.nos || '')],
        ['Cause', esc(f.cause || '')],
        ['Case type', esc(f.caseType || '')],
        ['Docket entry', esc(f.entry || '')],
        ['Defendant type', esc(KIND[f.schoolKind] || '')],
        ['Plaintiff', f.minor ? 'Filed by initials or through a parent (name withheld)' : 'Name withheld'],
      ];
    },

    letters: {
      recipients: (l) => {
        const out = [];
        if (counsel(l, 'Plaintiff counsel').length) out.push({ key: 'plaintiff', label: 'To plaintiff counsel' });
        if (counsel(l, 'Defense counsel').length) out.push({ key: 'defense', label: 'To defense counsel' });
        if (!out.length) out.push({ key: 'any', label: anyCounsel(l).length ? 'To counsel of record' : 'To counsel (once named)' });
        return out;
      },
      draft: (l, who, s) => {
        const c = (who === 'plaintiff' ? counsel(l, 'Plaintiff counsel') : who === 'defense' ? counsel(l, 'Defense counsel') : anyCounsel(l))[0] || {};
        const areas = areaText(l);
        const sig = [s.name || '[Your name]', s.title || 'School Liability Expert Group', s.phone || '[Phone]', s.email || '[Email]', SITE].join('\n');
        const head = [c.org || '[Law firm]', c.name ? `Attn: ${c.name}` : '', c.address || ''].filter(Boolean).join('\n');
        const re = `Re: ${l.f.caption}, ${l.f.court}${l.f.docket ? ', No. ' + l.f.docket : ''}`;
        const hello = `Dear ${c.name || 'Counsel'},`;
        let open;
        if (who === 'defense') open = `I saw that your firm is representing ${l.title} in this matter${l.f.event === 'removal' ? ', recently removed to federal court' : ''}. School Liability Expert Group supplies court-qualified education experts to defense counsel on what the professional standard of care required and whether the school met it. Areas this case raises: ${areas}.`;
        else if (who === 'plaintiff') open = `I saw that your firm filed this case against ${l.title} on ${date(l.date)}. School Liability Expert Group supplies court-qualified education experts who can review whether the school met the professional standard of care. Areas this case raises: ${areas}.`;
        else open = `I am writing about the case against ${l.title}, filed on ${date(l.date)}. School Liability Expert Group supplies court-qualified education experts to plaintiff and defense counsel. Areas this case raises: ${areas}.`;
        return `${head}\n\n${re}\n\n${hello}\n\n${open}\n\n${FACTS}\n\nIf an expert review would help, I can set up a free, confidential 30-minute consultation with one of our experts this week.\n\nAreas we would cover in this case:\n${(l.products || []).map((p) => `  - ${p.title}: ${p.url}`).join('\n')}\n\nSincerely,\n\n${sig}`;
      },
    },

    csv: {
      head: ['Grade', 'Score', 'Filed', 'Days old', 'Event', 'Court', 'State', 'Docket', 'Caption', 'Defendant', 'Defendant type', 'Areas', 'Nature of suit', 'Cause',
        'Plaintiff firm', 'Plaintiff attorney', 'Plaintiff phone', 'Plaintiff email', 'Defense firm', 'Defense attorney', 'Defense phone', 'Defense email', 'Other counsel', 'Source', 'Status', 'Notes', 'Score reasons'],
      row: (l, { statusOf, noteOf }) => {
        const p = counsel(l, 'Plaintiff counsel')[0] || {}, d = counsel(l, 'Defense counsel')[0] || {};
        const other = l.contacts.filter((c) => c.role === 'Counsel of record').map((c) => c.org || c.name).join('; ');
        return [l.grade, l.score, l.date, l.age, EVENT[l.f.event] || '', l.f.court, l.region, l.f.docket, l.f.caption, l.title, KIND[l.f.schoolKind] || '', (l.f.areas || []).map(areaLabel).join('; '), l.f.nos, l.f.cause,
          p.org, p.name, p.phone, p.email, d.org, d.name, d.phone, d.email, other, SRC_SHORT[l.source], statusOf(l), noteOf(l), (l.why || []).map((r) => `${r.pts} ${r.label}`).join('; ')];
      },
    },
    mail: {
      head: ['Case', 'Grade', 'Role', 'Firm', 'Attorney', 'Address', 'Phone', 'Email', 'Defendant', 'Court', 'Docket'],
      rows: (l) => anyCounsel(l).map((c) => [l.id, l.grade, c.role, c.org || '', c.name || '', c.address || '', c.phone || '', c.email || '', l.title, l.f.court, l.f.docket]),
    },

    footer: () => `<b>Sources.</b> ${(data.sources || []).map((s) => `${esc(s.name)} (${esc(s.publisher)})`).join('; ')}.<br><b>Use.</b> Court filings are public records. Private plaintiffs are shown by initials only; most are students. Contact attorneys at the address, phone or email they filed with the court, and honor every request to stop.`,
    howBuilt: [
      '<b>Federal cases.</b> Searched by nature of suit 448 (Civil Rights: Education) and by school, district, college, academy, daycare and youth group names, across all federal district courts. Contract, property, prisoner, labor, IP, tax and benefits cases are dropped.',
      '<b>New Jersey federal court.</b> The court\'s live docket feed is read on every scan and archived, so cases where a school is a party are caught the day they are filed or removed from state court.',
      ...((data.sources || []).some((s) => s.key === 'nj-state') ? ['<b>New Jersey state court.</b> Loaded from a hand export of NJ eCourts, since the portal cannot be read by script.'] : []),
      '<b>Counsel.</b> Attorneys and firms as they appear on the docket. Phone, email and side (plaintiff or defense) come from the attorney record where the archive has it. A party listed as its own attorney is treated as self-represented.',
      '<b>Privacy.</b> Private plaintiffs are shown by initials only. Schools, districts, companies and attorneys of record are shown as the court publishes them.',
    ],
    outreach: [
      '<b>Plaintiff counsel</b> hires experts early. Lead with the claim areas and the free consultation.',
      '<b>Defense counsel</b> on removed cases is already preparing; offer a standard-of-care review.',
      '<b>Firms with several open cases</b> (Firms tab) are worth a call even when no single case is grade A.',
      'Honor every request to stop, and keep a note of it on the case.',
    ],
  };
};
