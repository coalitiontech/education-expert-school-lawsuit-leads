# UI audit: School Litigation Desk

Baseline: the stock lead dashboard (left filter rail, KPI cards with icons, rounded pill badges, slide-in drawer, Inter, purple accent). Brief: `DESIGN-BRIEF.md` (ledger-report, warm surface, standard density, square chips, header figures, inline record, flat bars on Scoring, 2 px corners, receipt signature). Each line is one decision and the reason.

| # | Change | Why |
|---|---|---|
| 1 | Fira Sans for headings and body, Fira Sans Condensed for small uppercase labels, Fira Mono for docket numbers | Fira Sans is the client's heading face on education-expert.com. One family keeps a legal tool calm; the condensed cut keeps table headers narrow; mono is only for docket numbers, which are data |
| 2 | The site's body face (Roboto) is not used | The client's identity lives in Fira Sans and its colors; one family is cleaner than two near-identical sans faces |
| 3 | Navy #2D3951 for links, primary buttons and chart bars; brass #876F44 for the accent | Both taken from the live site (link color and button color) |
| 4 | Body text darkened from the site's #737373 to #3A3F4B, muted text #676B73 | The site's grey is too faint for dense tables; both new values pass 4.5:1 on the paper ground (9.9 and 5.0) |
| 5 | Brass small text uses a darker #6F5A34 | Brass passes 4.79:1 on white; the darker cut keeps role labels and the sample note clear on tinted grounds (5.7:1) |
| 6 | Warm paper ground #FAF8F4 with white only where data sits | Per the brief; reads like a printed report rather than an app |
| 7 | Cases are a ledger report: one chapter per grade, each with a heading, the grade action and a tally, then ruled rows | Lawyers and consultants read reports; the grade action tells the reader what to do with the chapter |
| 8 | Chapter headings sit on a 2 px ink rule; rows on 1 px warm rules | Printed-report hierarchy without boxes or cards |
| 9 | Square grade chips: A brass, B navy, C warm grey, D outline | Per the brief; four distinct, printable treatments in the client's colors |
| 10 | Headline figures inline in the masthead, the first in brass | Per the brief; four numbers, no cards, no icons |
| 11 | Filters as a single row of compact pickers with live counts, All and None, and a summary of what is ticked | Keeps the full width for the ledger; a narrowed picker turns brass so active filters are visible at a glance |
| 12 | A case can carry several areas, and the area filter matches any of them | A Title IX case is often also an abuse case; single-value filtering would hide it |
| 13 | The record opens inline under its row, in two columns | Per the brief; the reader keeps their place in the report |
| 14 | Signature element: a "matched expertise" slip with a double top rule and dotted leaders, listing the client's service pages, the docket, the grade and the next step | The brief's receipt idea, adapted: the client sells expertise, not priced products |
| 15 | Two letters per case when both sides have counsel (plaintiff and defense), built only from facts on the client's site | The client works for both sides (about 57 and 43 percent) |
| 16 | Counsel shown as small bordered blocks with role, firm, attorney, address, phone and email | The contact is the point of the tool; every field is one click from a call or an email |
| 17 | Law firms tab ranks firms by matters, split by side, with their cases expanding inline and linking back to each case | The client asked for firms that routinely handle these matters |
| 18 | Trends use flat horizontal bars with direct labels and shares, navy with New Jersey in brass; no chart library, no legend | One hue plus a highlight for the home state; every bar is labeled, so color is never the only cue |
| 19 | The "moving within the window" table says plainly that small counts swing | Thirty days is short; the page should not overclaim a trend |
| 20 | Sample data banner across every screen, a note in every record, and "Sample data" in the page title | Invented records must never pass as real |
| 21 | No gradients, glows, blurred shadows, emoji or icons; the filter menu separates with a 1 px ink border | Slop-check rules; flat surfaces read as a working tool |
| 22 | Selection, caret, focus ring and scrollbar themed from the palette | Browser defaults belong to no design system |
| 23 | Under 700 px each case becomes a card: defendant and score, court and date, claim, counsel and status | Usable on a phone without sideways scrolling |
| 24 | Print hides controls, letters and exports | A filtered chapter prints as a call sheet |
| 25 | Password page in the same system: double ink top rule, logo, navy button, brass focus | Same world on every screen |
