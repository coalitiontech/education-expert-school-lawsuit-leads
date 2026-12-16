// Build docs/: inline CSS, data and scripts into one page, then encrypt it with
// SITE_PASSWORD (AES-256-GCM, key from PBKDF2-SHA256, 310,000 rounds).
//
//   SITE_PASSWORD='...' node scripts/build.mjs     encrypted docs/index.html
//   node scripts/build.mjs --preview                plaintext data/preview.html only (never published)
//   node scripts/build.mjs --public                 unencrypted docs/index.html (only when the user asked for a public demo)
import { readFile, writeFile, mkdir, copyFile, access } from 'node:fs/promises';
import { webcrypto as crypto } from 'node:crypto';
import { gzipSync } from 'node:zlib';

const root = new URL('../', import.meta.url);
const read = (p) => readFile(new URL(p, root), 'utf8');
const exists = (p) => access(new URL(p, root)).then(() => true, () => false);
const PREVIEW = process.argv.includes('--preview');
const PUBLIC = process.argv.includes('--public');
const password = process.env.SITE_PASSWORD;
if (!PREVIEW && !PUBLIC && !password) {
  console.error('SITE_PASSWORD is not set. Refusing to build an unprotected page. Use --preview for a local check.');
  process.exit(1);
}

const safe = (s) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
// --sample builds from data/sample-leads.json (invented records, labeled on every screen).
const SAMPLE = process.argv.includes('--sample');
const data = JSON.parse(await read(SAMPLE ? 'data/sample-leads.json' : 'data/leads.json'));
if (SAMPLE && !(data.meta && data.meta.sample)) { console.error('sample-leads.json is not marked as sample data; refusing.'); process.exit(1); }
if (await exists('data/catalog.json')) {
  data.products = JSON.parse(await read('data/catalog.json')).products
    .map(({ id, title, url, type, tags, price, priceMax, compareAt, available, variants, sku, image }) => ({ id, title, url, type, tags: (tags || []).filter((t) => !/^YCRF_|^\d+$/.test(t)), price, priceMax, compareAt, available, variants, sku, image }));
}
let html = await read('web/app.html');
const parts = {
  '/*__CSS__*/': await read('web/app.css'),
  '/*__DATA__*/null': safe(JSON.stringify(data)),
  '/*__APP__*/': safe([await read('web/core.js'), await read('web/config.js'), await read('web/view.js')].join('\n;\n')),
};
for (const [k, v] of Object.entries(parts)) html = html.split(k).join(v);

await mkdir(new URL('data/', root), { recursive: true });
if (PREVIEW) {
  await writeFile(new URL('data/preview.html', root), html);
  if (await exists('web/logo.png')) await copyFile(new URL('web/logo.png', root), new URL('data/logo.png', root));
  console.log(`Wrote data/preview.html: ${data.leads.length} leads (plaintext, not for publishing)`);
  process.exit(0);
}

let page = html;
if (!PUBLIC) {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ITER = 310000;
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, gzipSync(Buffer.from(html, 'utf8'), { level: 9 })));
  const b64 = (u) => Buffer.from(u).toString('base64');
  page = (await read('web/gate.html')).replace('__PAYLOAD__', JSON.stringify({ s: b64(salt), i: b64(iv), n: ITER, c: b64(cipher) }));
}

const out = new URL('docs/', root);
await mkdir(out, { recursive: true });
await writeFile(new URL('index.html', out), page);
if (await exists('web/logo.png')) await copyFile(new URL('web/logo.png', root), new URL('logo.png', out));
await writeFile(new URL('robots.txt', out), 'User-agent: *\nDisallow: /\n');
await writeFile(new URL('.nojekyll', out), '');
console.log(`Built docs/index.html: ${data.leads.length} leads, ${(page.length / 1024).toFixed(0)} KB${PUBLIC ? ' (PUBLIC, not encrypted)' : ' encrypted'}`);
