// Re-grade data/leads.json with the current rules in model.mjs, without fetching anything.
// Use after tuning points, so the scores change without spending API calls.
//
//   node scripts/rescore.mjs                      re-grade data/leads.json
//   node scripts/rescore.mjs --from <raw.json>    re-grade a saved raw pull into data/leads.json
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { finalize, summary } from './model.mjs';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const src = process.argv.includes('--from') ? process.argv[process.argv.indexOf('--from') + 1] : 'data/leads.json';
const d = JSON.parse(await readFile(src, 'utf8'));
const counts = Object.fromEntries((d.sources || []).map((s) => [s.key, s.count]));
const leads = d.leads.map(({ age, score, grade, why, products, ...l }) => l);
const out = finalize(leads, { AS_OF: d.meta.asOf, FROM: d.meta.from, DAYS: d.meta.days, sources: d.sources, checked: d.checked, counts, sample: false });
await writeFile('data/leads.json', JSON.stringify(out));
console.log('rescored ' + summary(out), counts);
