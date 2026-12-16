// Re-grade data/leads.json with the current rules in model.mjs, without fetching anything.
// Use after tuning points, so the scores change without spending API calls.
//
//   node scripts/rescore.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { finalize, summary } from './model.mjs';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const d = JSON.parse(await readFile('data/leads.json', 'utf8'));
const counts = Object.fromEntries((d.sources || []).map((s) => [s.key, s.count]));
const leads = d.leads.map(({ age, score, grade, why, products, ...l }) => l);
const out = finalize(leads, { AS_OF: d.meta.asOf, FROM: d.meta.from, DAYS: d.meta.days, sources: d.sources, checked: d.checked, counts, sample: false });
await writeFile('data/leads.json', JSON.stringify(out));
console.log('rescored ' + summary(out), counts);
