# School Liability Expert Group: School Litigation Desk

A password-protected dashboard of new lawsuits against schools, districts, colleges and youth organizations, with the law firms on each case, scored as outreach leads for [School Liability Expert Group](https://education-expert.com/) (Education Management Consulting) and matched to the firm's areas of expertise.

Every new school case needs an education expert sooner or later. Plaintiff counsel retains one early; defense counsel needs one to answer the standard-of-care question. Federal filings, New Jersey's federal docket feed and New Jersey state court records are public, so each new case becomes a lead with a filing date, a court, the claims, the attorneys of record, a grade, the client's matching services and a drafted letter to each side's counsel.

**Live site:** https://hamzaaslamcoalition.github.io/education-expert-school-lawsuit-leads/ (password required)

**Refreshed twice a day.** A scheduled GitHub Actions job collects new cases at about 6 am and 6 pm Eastern and republishes the page. Counts, the grade spread and the state of each source are on the Sources tab. The first real pull, on Dec 16, 2026, found 162 federal lawsuits against schools filed Nov 16 to Dec 16, with 95 law firms; 136 search results where no school was being sued and 7 duplicate filings were left out. New Jersey state court cases need the manual eCourts export described below.

Counsel side (plaintiff or defense) is shown only where it is worked out from the attorney list on the docket. The rest say "Counsel of record". CourtListener allows a limited number of attorney lookups a day, so each scan adds more.

## How the twice-daily refresh handles trouble

| What happens | What the scan does | What the page shows |
|---|---|---|
| Per-minute limit (the API asks to wait seconds) | Waits and carries on | Connected |
| Hourly or daily limit (the API asks to wait 10 minutes or more) | Stops calling, records when the limit clears, and skips that API on later scans until then | "Rate limited" or "Waiting for rate limit", with the cases from the last good pull |
| Limit hit during attorney lookups | Keeps the cases, finishes the lookups on the next scan | "Connected, some lookups deferred" |
| API down, server errors, no connection | Retries with backoff, then uses the last good pull | "Not responding", with the time of the pull shown |
| API answers with no cases at all | Treated as an outage; the last good pull is never replaced by an empty one | "Not responding" |
| New Jersey court feed down or stalled | Uses the archive built by earlier scans | "Not responding" or "Connected, feed may be delayed" |
| Key refused, four failed scans in a row, or data over 3 days old | Publishes with the last good pull and marks the run failed, so GitHub emails the repo owner | The source in question, with what to do |
| Nothing usable at all, the page check fails, or the code is broken | Leaves the live page as it was and marks the run failed | Yesterday's page |

The Sources tab has a Source status table (status, last good pull, cases, API calls, detail) and the last 14 scans; the header shows a one-line summary. Each GitHub Actions run also writes a status table to its run page. The repository is public, so the logs and run summaries carry counts and statuses only, never case or attorney names.

Between scans the collector keeps its history (the New Jersey feed archive, cached attorney lookups, each source's last good pull and the status record) in `state/cache.enc`, encrypted with the site password.

`npm test` runs the failure tests against a mock API: short waits, hourly and daily caps, scans during and after a cap, outages, empty answers, a refused key, repeated failures, stale data, the encrypted history and the publish check. They also check that nothing on the page needs hand updates: no fixed years, prices or one-day summaries in the page code, drop reasons counted from the data, the year rollover in January, and the hand-exported source staying hidden until its file exists. The scheduled job runs them before every scan.

## Tabs

- **Cases**: the working list, set as a report with one chapter per grade. Filter by grade, state, defendant type, area of expertise, event, counsel on file, source and outreach status; search any school, firm, attorney, docket or claim. Click a case for why now, the attorneys with phone and email, the matched services, draft letters to plaintiff and defense counsel, outreach status and notes, the full record and the score breakdown. Export the filtered cases or a counsel contact list to CSV. Status, notes and sender details are saved in your own browser.
- **Law firms**: every firm on a case, ranked by how many of these cases it handles, split by plaintiff and defense side, with its cases one click away.
- **Trends**: claims by area of expertise, cases by state with New Jersey marked, defendant types, filings by week, which areas rose within the window, and a New Jersey summary.
- **Sources**: every source, its publisher, what it provides, contact fields and freshness, plus the sources checked and not used, and why.
- **Scoring**: grade bands, every rule with its points and how many cases match, and a worked example. Generated from `scripts/model.mjs`, so it always matches the code.

## Where the data comes from

| Source | Publisher | Cost | Contact fields |
|---|---|---|---|
| Federal district court filings (nature of suit 448, Civil Rights: Education, plus school, district, college and youth organization cases) | U.S. District Courts via PACER, archived by Free Law Project (CourtListener RECAP) | Free account and API token | Attorneys of record with firm, address, phone and email where the docket is archived |
| District of New Jersey docket feed | U.S. District Court for the District of New Jersey (CM/ECF RSS) | Free | None in the feed; attorneys are on the PACER docket |
| New Jersey Superior Court, Law Division | New Jersey Judiciary eCourts, exported by hand | Free with a registered account | Attorneys of record from the case jacket |

**Checked and not used:** PACER direct (billed per page); the NJ eCourts portal for automated collection (registration, reCAPTCHA and bot blocking); Trellis, UniCourt and Docket Alarm for state trial court data (paid subscriptions); the NJ Judiciary Electronic Access Program (paid); and the Federal Judicial Center Integrated Database (free, but quarterly). New Jersey Superior Court cases appear only when a hand export is loaded, since that portal cannot run on a schedule.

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

The scheduled job does all of this on its own. To run it by hand: Node 20+, no packages. Put the CourtListener token in `.env` as `COURTLISTENER_TOKEN=...`.

```bash
node scripts/collect.mjs --as-of 2026-12-16          # sources + scoring -> data/leads.json (5 API calls a minute; cached)
node scripts/rescore.mjs                             # re-grade after changing points, no API calls
node scripts/rescore.mjs --from <raw.json>           # re-grade a saved raw pull
node scripts/build.mjs --preview                     # plaintext preview -> data/preview.html
SITE_PASSWORD='...' node scripts/build.mjs           # encrypted page -> docs/index.html
SITE_PASSWORD='...' node scripts/verify-page.mjs     # check the page before publishing
npm test                                             # failure tests
```

Before a local run, pull the latest history so the scan does not start from scratch, and save it after:

```bash
git pull
SITE_PASSWORD='...' node scripts/state.mjs unpack
node scripts/collect.mjs
SITE_PASSWORD='...' node scripts/state.mjs pack
```

To run a scan now instead of waiting: GitHub, Actions, Refresh data, Run workflow.

Sample data: `node scripts/sample.mjs --as-of 2026-12-16`, then add `--sample` to either build command.

New Jersey state cases: export from eCourts into `data/input/nj-ecourts.csv` using the columns in `sources/nj-ecourts-template.csv`. For the scheduled job to use it, run `state.mjs unpack`, add the file, run `state.mjs pack`, and commit `state/cache.enc`: the CSV travels inside the encrypted history, never as plain text.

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
scripts/state.mjs                encrypted history between scheduled scans
scripts/verify-page.mjs          the check before publishing
test/failures.test.mjs           failure tests against a mock API
.github/workflows/refresh.yml    the twice-daily job
state/cache.enc                  encrypted collector history
scripts/build.mjs                inlines and encrypts the page into docs/
brief.md                         the spec and open items
DESIGN-BRIEF.md, DESIGN-AUDIT.md design direction and each visual decision
```
