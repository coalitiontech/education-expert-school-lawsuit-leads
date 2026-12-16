# Design brief: School Liability Expert Group

Rolled 2026-12-16 by lead-gen-demo/scripts/design-roll.mjs (seed 3857562716). Demo number 1 in this machine's history.

| Axis | Pick | What it means |
|---|---|---|
| Layout archetype | `ledger-report` | Reads like a printed report: grade sections as chapters, leads as ruled ledger rows, the record expands inline under its row. |
| Surface | `warm` | Warm off-white ground (around #FAF8F4), white work surfaces only where data sits. |
| Density | `standard` | Rows about 42 px, 13.5 to 14 px text. |
| Grade treatment | `square-chip` | Small square chip per grade: A accent fill, B ink fill, C light fill, D outline. |
| Figures | `header` | Two or three figures inline beside the title in the header. |
| Detail view | `inline` | Expands in place under the row. |
| Charts | `scoring-bars` | Flat bars on the Scoring tab only. |
| Corner radius | `2` | 2 px corners. |
| Signature element | `receipt` | Suggested products shown as a receipt: items, prices, a dotted leader and a total. |
| Fallback type | `Source Serif 4 / Source Sans 3` | Adobe pair; Source Sans 3 Condensed-like labels via letter-spacing on 600 caps. |

## Apply it

1. Pull the client's fonts and colors from their site (references/design.md, section 2). They replace the fallback type and tint the surface. Log each value in DESIGN-AUDIT.md.
2. Rewrite web/view.js for the `ledger-report` archetype. web/core.js stays as it is.
3. Write app.css tokens first (ink, text, muted, accent, accent-ink, rules, surfaces, fonts, radius 2 px, row height for `standard`), then components.
4. Spend boldness only on the signature element: Suggested products shown as a receipt: items, prices, a dotted leader and a total.
5. Run slop-check, render at 1440, 1100 and 390 px, run impeccable critique, fix, look again.

If the brief fights the client's brand or the user's request, the brand and the request win. Note the override in DESIGN-AUDIT.md.
