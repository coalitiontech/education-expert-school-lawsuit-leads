# Brief: School Litigation Desk

Source task: Basecamp, "[Cold Outreach Tool] Education Management Consulting", added by Joel G. on December 16, 2026.

## Client

| Item | Value |
|---|---|
| Client | Education Management Consulting, LLC, trading as School Liability Expert Group |
| Site | https://education-expert.com |
| What they sell | Court-qualified education expert witnesses and litigation consulting, for plaintiff and defense, in cases against schools, colleges, daycares and youth organizations |
| Buyers | Law firms (plaintiff and defense) handling school liability matters. Secondary: school administrators. |
| Proof points on their site | 1,000+ cases nationwide, testimony in 268 matters, about 57% plaintiff and 43% defense work |
| Home state | New Jersey |
| Experts named on the site | Edward F. Dragan, Ed.D. (founder), John F. Doherty, Ed.D., Frank Sheboy, Ed.D. |

## What the client asked for

1. Litigation trends.
2. Emerging areas of school liability.
3. Geographic concentrations of litigation.
4. Law firms that routinely handle matters in their areas of expertise.
5. Specifically: new lawsuits against schools and districts.
6. Focus on New Jersey; use free public records if any exist, and state the cost where they do not.

## What a lead is

One new lawsuit where a school, district, college, daycare or youth organization is a party, filed in the window. The people to contact are the attorneys of record on that case: plaintiff counsel first (they hire experts early), defense counsel second. A second view rolls cases up by law firm, so the client sees which firms keep filing or defending these suits.

Privacy: private plaintiffs are shown by initials only (students are usually minors). Schools, districts, companies and attorneys of record are shown as the court publishes them. Attorneys act in a public professional capacity on a public docket.

## Sources

| # | Source | Status | Cost | What it gives |
|---|---|---|---|---|
| 1 | Federal district courts through CourtListener (Free Law Project's RECAP archive of PACER) | Wired. Needs a free API token in `COURTLISTENER_TOKEN`. | Free (account required) | All 94 districts: case name, court, date filed, nature of suit (code 448 is Civil Rights: Education), cause of action, judge, and attorneys with firm, address, phone and email where the docket is archived |
| 2 | District of New Jersey live docket feed (CM/ECF RSS) | Wired and tested: 1,396 entries read, 8 school cases on Dec 15 | Free | Every docket entry from about the last 24 hours. No nature of suit and no attorneys. Each run is archived to `.cache/`, so history grows daily. Catches state cases removed to federal court. |
| 3 | New Jersey Superior Court, Law Division (eCourts) | Wired as a manual CSV import: `data/input/nj-ecourts.csv`, columns in `sources/nj-ecourts-template.csv` | Free to view with a registered account | Docket, county, case type, parties, attorneys. The portal requires registration and a reCAPTCHA per search, and it blocked our automated check outright (Imperva "Access Denied"), so a person has to run the search and export. |
| 4 | PACER direct | Not wired. Use for single dockets the archive lacks. | $0.10 a page; documents capped at $3; search results have no cap; waived if under $30 a quarter | The record of truth for any federal docket |
| 5 | Commercial state court data | Not wired. Decide after a coverage check for NJ. | Trellis listed from about $99.95 a month (confirm); UniCourt API custom priced (third-party listings near $2,250 a month); Docket Alarm on request | State trial court filings in bulk, with alerts. This is the only scalable route to NJ state cases. |
| 6 | Federal Judicial Center Integrated Database | Planned for the trends view | Free | Every federal civil case with nature of suit codes, released quarterly. Good for multi-year trends by state and claim type; too old for the 30-day lead list. |

Federal search queries (source 1), filed in the window:

- Nature of suit "Civil Rights: Education" (448), any court.
- Case names with board of education, school district, public schools, regional school, board of trustees, charter school or school board.
- Academy, preparatory, diocese, daycare, YMCA or scouts cases with a civil rights or personal injury nature of suit.
- University or college cases with a civil rights or personal injury nature of suit.

Contract, property, prisoner, labor, IP, tax and social security case types are dropped.

## Matching to the client's services

Each case is tagged with up to three of the client's areas of expertise from the federal cause code, nature of suit, caption and defendant type, and links to that service page: special education and due process; Section 504, ADA and disability; sexual harassment, abuse and Title IX; bullying (HIB); child abuse in schools and youth organizations; student injury and supervision; school employee hiring and rights; student rights; colleges and universities; private and religious schools; daycares, camps and youth organizations.

## Scoring (first pass, tune once CourtListener data is in)

Timing (filed in 7, 14 or 30 days), event (new complaint, removal from state court, nature of suit 448), fit (public district, private or youth organization, college, core expertise area, minor plaintiff, minus 15 for business plaintiffs), geography (NJ plus 10, NY or PA plus 5), contact (plaintiff firm named, defense firm named, phone or email on the docket). Grades A 75+, B 60-74, C 45-59, D under 45.

## Planned views

| Tab | Contents |
|---|---|
| Cases | The lead list: graded new lawsuits, filters by state, court, school type, area, event and counsel on file; record with caption, docket links, counsel, why now, matched services and a drafted letter to each firm |
| Firms | Law firms ranked by matters in the window, side (plaintiff or defense), states, areas; each firm opens its cases |
| Trends | Cases by area and by state over the window, NJ called out; later, multi-year from the FJC database |
| Sources | As above, with costs |
| Scoring | Generated from the rules table |

## Design

`DESIGN-BRIEF.md`: ledger-report layout, warm surface, standard density, square grade chips, figures in the header, inline record, flat bars on Scoring only, 2 px corners. Signature element "receipt" does not fit a service firm with no prices; it becomes a matched-expertise slip (areas, service links, the expert to propose). Brand from the live site: headings Fira Sans 700, links and navy #2D3951, brass accent #876F44 (buttons), ink #272727, body text #737373 (too light for dense tables; darken), square corners. Logo saved to `web/logo.png`.

## How to run

Run these from the project folder (`education-expert-school-lawsuit-leads`). The CourtListener token is read from `.env` (git-ignored).

| Step | Command | Notes |
|---|---|---|
| Sample data | `node scripts/sample.mjs --as-of 2026-12-16` | 140 invented cases, same shape and same scoring rules as the real data |
| Preview with sample data | `node scripts/build.mjs --preview --sample` | Writes `data/preview.html`; "Sample data" shows on every screen |
| Collect real data | `node scripts/collect.mjs --as-of 2026-12-16` | About 10 to 15 minutes on the first run (CourtListener allows 5 calls a minute); attorney lookups are cached after that |
| Re-grade after changing points | `node scripts/rescore.mjs` | Re-scores `data/leads.json` with no API calls |
| Preview with real data | `node scripts/build.mjs --preview` | |
| Publish build | `$env:SITE_PASSWORD='...'; node scripts/build.mjs` | Encrypted `docs/index.html`; refuses to run without a password |
| Failure tests | `npm test` | Failure handling and content checks against a mock API |
| Scheduled refresh | `.github/workflows/refresh.yml` | Twice a day; needs the SITE_PASSWORD and COURTLISTENER_TOKEN repository secrets |

Scoring rules live in `scripts/model.mjs`, shared by the sample and real data. Real data on Dec 16, 2026: 162 cases, 12% A, 47% B, 27% C, 14% D. CourtListener caps API calls per minute, per hour and per day, so a full run with attorney lookups can hit the daily cap; rerun the next day and cached lookups are reused.

## Open items for the team

1. Done: CourtListener token in `.env` locally; it also needs adding as the COURTLISTENER_TOKEN repository secret for the scheduled job.
2. Someone on a US connection signed in to NJ eCourts to run the first state export, or a decision on a paid provider.
3. Window: the 30 days up to each scan, refreshed twice a day.
4. Done: password set (shared in chat only); also needed as the SITE_PASSWORD repository secret.
