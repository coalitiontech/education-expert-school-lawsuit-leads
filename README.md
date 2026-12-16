# School Liability Expert Group: School Litigation Desk

A password-protected dashboard of new lawsuits against schools, districts, colleges and youth organizations, with the law firms on each case, scored as outreach leads for [School Liability Expert Group](https://education-expert.com/) (Education Management Consulting) and matched to the firm's areas of expertise.

Every new school case needs an education expert sooner or later. Plaintiff counsel retains one early; defense counsel needs one to answer the standard-of-care question. Federal filings, New Jersey's federal docket feed and New Jersey state court records are public, so each new case becomes a lead with a filing date, a court, the claims, the attorneys of record, a grade, the client's matching services and a drafted letter to each side's counsel.

**Live site:** https://hamzaaslamcoalition.github.io/education-expert-school-lawsuit-leads/ (password required)

**Current build: real data, snapshot Dec 16, 2026.** 162 lawsuits against schools filed in federal court from Nov 16 to Dec 16, 2026 (156 from CourtListener, 6 from the New Jersey federal court feed), with 95 law firms. Grades: 20 A (12%), 76 B (47%), 44 C (27%), 22 D (14%). Left out of the count: 136 search results where no school is being sued and 7 duplicate filings. New Jersey state court cases are not in this build; they need the manual eCourts export described below.

Counsel side (plaintiff or defense) is shown only where it was confirmed from the attorney list on the docket. The rest say "Counsel of record". CourtListener allows a limited number of attorney lookups a day, so each daily run adds more.

## Tabs

- **Cases**: the working list, set as a report with one chapter per grade. Filter by grade, state, defendant type, area of expertise, event, counsel on file, source and outreach status; search any school, firm, attorney, docket or claim. Click a case for why now, the attorneys with phone and email, the matched services, draft letters to plaintiff and defense counsel, outreach status and notes, the full record and the score breakdown. Export the filtered cases or a counsel contact list to CSV. Status, notes and sender details are saved in your own browser.
- **Law firms**: every firm on a case, ranked by how many of these cases it handles, split by plaintiff and defense side, with its cases one click away.
- **Trends**: claims by area of expertise, cases by state with New Jersey marked, defendant types, filings by week, which areas rose within the window, and a New Jersey summary.
- **Sources**: every source, its publisher, what it provides, contact fields and freshness, plus the paid and planned sources with their costs.
- **Scoring**: grade bands, every rule with its points and how many cases match, and a worked example. Generated from `scripts/model.mjs`, so it always matches the code.

## Where the data comes from

| Source | Publisher | Cost | Contact fields |
|---|---|---|---|
| Federal district court filings (nature of suit 448, Civil Rights: Education, plus school, district, college and youth organization cases) | U.S. District Courts via PACER, archived by Free Law Project (CourtListener RECAP) | Free account and API token | Attorneys of record with firm, address, phone and email where the docket is archived |
| District of New Jersey docket feed | U.S. District Court for the District of New Jersey (CM/ECF RSS) | Free | None in the feed; attorneys are on the PACER docket |
| New Jersey Superior Court, Law Division | New Jersey Judiciary eCourts, exported by hand | Free with a registered account | Attorneys of record from the case jacket |

**Checked, paid or planned:** PACER direct ($0.10 a page, $3 cap per document, waived under $30 a quarter); the NJ eCourts portal for automated collection (registration, reCAPTCHA and bot blocking, so manual export only); Trellis, UniCourt and Docket Alarm for state trial court data (paid, NJ coverage to confirm); the NJ Judiciary Electronic Access Program (paid); and the Federal Judicial Center Integrated Database (free, quarterly, planned for multi-year trends).

## Privacy

- Private plaintiffs are shown by initials only; most are students.
- Schools, districts, companies and attorneys of record are shown as the court publishes them.
- A party listed as its own attorney is treated as self-represented and is not shown as a contact.
- Honor every request to stop, and note it on the case.

## How a case is scored

Points for timing (filed in the last 7, 14 or 30 days), event (new complaint, removal from state court, nature of suit 448), fit (public district, private or youth organization, college, a core expertise area, a student plaintiff; minus 15 for business plaintiffs), geography (New Jersey, then New York and Pennsylvania) and contact (counsel named, plaintiff counsel identified, phone or email on the docket; minus 10 for self-represented plaintiffs). **A** is 75+, **B** 60 to 74, **C** 45 to 59, **D** under 45.

## Password protection

`docs/index.html` holds the whole dashboard encrypted with AES-256-GCM, using a key derived from the password (PBKDF2-SHA256, 310,000 rounds). The repository and site are public, but the case data cannot be read without the password. No plaintext data is committed: `data/`, `.cache/` and `.env` are git-ignored.

## Rebuild locally

Requires Node 18+, no packages. Put the CourtListener token in `.env` as `COURTLISTENER_TOKEN=...`.

```bash
node scripts/collect.mjs --as-of 2026-12-16          # sources + scoring -> data/leads.json (5 API calls a minute; cached)
node scripts/rescore.mjs                             # re-grade after changing points, no API calls
node scripts/rescore.mjs --from <raw.json>           # re-grade a saved raw pull
node scripts/build.mjs --preview                     # plaintext preview -> data/preview.html
SITE_PASSWORD='...' node scripts/build.mjs           # encrypted page -> docs/index.html
```

Sample data: `node scripts/sample.mjs --as-of 2026-12-16`, then add `--sample` to either build command.

New Jersey state cases: export from eCourts into `data/input/nj-ecourts.csv` using the columns in `sources/nj-ecourts-template.csv`.

## Files

```
web/app.html, app.css, view.js   dashboard: ledger layout and styles
web/config.js                    labels, filters, letters, CSV layouts
web/core.js                      filters, sorting, status, exports
web/gate.html                    password page
scripts/collect.mjs              reads the three sources
scripts/model.mjs                parties, areas of expertise, scoring rules, assembly
scripts/sample.mjs               labeled sample data in the same shape
scripts/rescore.mjs              re-grade saved data
scripts/build.mjs                inlines and encrypts the page into docs/
brief.md                         the spec and open items
DESIGN-BRIEF.md, DESIGN-AUDIT.md design direction and each visual decision
```
