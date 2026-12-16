// Check docs/index.html before it is published:
//   1. it opens with SITE_PASSWORD and not with a wrong one,
//   2. it holds the same leads as data/leads.json, and at least --min of them,
//   3. no case caption or attorney name appears in the encrypted file.
//
//   SITE_PASSWORD='...' node scripts/verify-page.mjs [--min 40]
import { readFile } from 'node:fs/promises';
import { webcrypto as crypto } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const min = +(process.argv[process.argv.indexOf('--min') + 1] || 0) || 40;
const fail = (m) => { console.log(`::error::verify-page: ${m}`); process.exit(1); };

const html = await readFile('docs/index.html', 'utf8');
const data = JSON.parse(await readFile('data/leads.json', 'utf8'));
const m = html.match(/\{"s":"[^"]+","i":"[^"]+","n":\d+,"c":"[^"]+"\}/);
if (!m) fail('no encrypted payload in docs/index.html');
const p = JSON.parse(m[0]);
const b = (x) => Uint8Array.from(Buffer.from(x, 'base64'));
async function open(pw) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b(p.s), iterations: p.n, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  try { return gunzipSync(Buffer.from(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b(p.i) }, key, b(p.c)))).toString(); } catch { return null; }
}
if (await open(process.env.SITE_PASSWORD + '-wrong')) fail('a wrong password opens the page');
const page = await open(process.env.SITE_PASSWORD);
if (!page) fail('SITE_PASSWORD does not open the page');
const n = (page.match(/"grade":"[ABCD]"/g) || []).length;
if (n !== data.leads.length) fail(`page has ${n} leads, data/leads.json has ${data.leads.length}`);
if (n < min) fail(`only ${n} leads, fewer than ${min}; not publishing`);
const leaks = data.leads.flatMap((l) => [l.f.caption, ...l.contacts.map((c) => c.name)]).filter((t) => t && t.length > 8 && html.includes(t));
if (leaks.length) fail(`${leaks.length} names appear in plain text`);
console.log(`verify-page: opens with the password, ${n} leads, no plain text names`);
