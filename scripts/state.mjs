// Keep the collector's history between scheduled runs without committing anything readable.
//
//   node scripts/state.mjs unpack    state/cache.enc -> .cache/ and data/input/ (merges, never deletes)
//   node scripts/state.mjs pack      .cache/ and data/input/ -> state/cache.enc
//
// What it carries: the New Jersey federal RSS archive (the feed only goes back 24 hours, so
// this is the only history), the cached CourtListener attorney lookups (each one costs an
// API call), each source's last good pull (the fallback when an API is down or rate
// limited), the source health record, and any manual New Jersey eCourts CSV in data/input/.
// Encrypted with SITE_PASSWORD: AES-256-GCM, key from PBKDF2-SHA256, 310,000 rounds, the
// same scheme as the page. Locally, set SITE_PASSWORD in the shell before running it.
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { webcrypto as crypto } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const FILE = 'state/cache.enc';
const ITER = 310000;
const mode = process.argv[2];
const password = process.env.SITE_PASSWORD;
if (!['pack', 'unpack'].includes(mode)) { console.error('usage: node scripts/state.mjs pack|unpack'); process.exit(1); }
if (!password) { console.error('SITE_PASSWORD is not set.'); process.exit(1); }

const list = async (dir, re) => (await readdir(dir).catch(() => [])).filter((f) => re.test(f)).map((f) => `${dir}/${f}`);
async function key(salt, use) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, [use]);
}

if (mode === 'pack') {
  const paths = [
    ...(await list('.cache', /^(njd-rss-archive|health)\.json$/)),
    ...(await list('.cache/last-good', /\.json$/)),
    ...(await list('.cache/cl-attorneys', /^\d+\.json$/)),
    ...(await list('data/input', /\.csv$/i)),
  ];
  const files = {};
  for (const p of paths) files[p] = (await readFile(p)).toString('base64');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(salt, 'encrypt'), gzipSync(JSON.stringify(files))));
  await mkdir('state', { recursive: true });
  await writeFile(FILE, Buffer.concat([Buffer.from(salt), Buffer.from(iv), Buffer.from(c)]));
  console.log(`state: packed ${paths.length} files into ${FILE}`);
} else {
  let buf;
  try { buf = await readFile(FILE); } catch { console.log(`state: no ${FILE} yet, starting fresh`); process.exit(0); }
  let files;
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.subarray(16, 28) }, await key(buf.subarray(0, 16), 'decrypt'), buf.subarray(28));
    files = JSON.parse(gunzipSync(Buffer.from(plain)));
  } catch {
    // Wrong password (it was changed) or a damaged file. Exit 3 so the job stops rather than
    // overwriting the saved history with an empty one.
    console.log(`::error::state: could not decrypt ${FILE}. If SITE_PASSWORD changed, unpack with the old password and pack with the new one.`);
    process.exit(3);
  }
  let wrote = 0, merged = 0;
  for (const [p, b64] of Object.entries(files)) {
    await mkdir(p.slice(0, p.lastIndexOf('/')), { recursive: true });
    const incoming = Buffer.from(b64, 'base64');
    const local = await readFile(p).catch(() => null);
    if (p.endsWith('njd-rss-archive.json') && local) {
      // Union of both archives, so neither side loses entries.
      await writeFile(p, JSON.stringify({ ...JSON.parse(incoming), ...JSON.parse(local) })); merged++;
    } else if (!local || /health\.json$|last-good\//.test(p)) {
      // Health and last good pulls: the saved copy is the newer one on a fresh runner. Locally,
      // keep whichever pull is newer.
      const when = (b) => { const j = JSON.parse(b); return j.at || (j.runs && j.runs[0] && j.runs[0].at) || ''; };
      if (local && when(local) > when(incoming)) continue;
      await writeFile(p, incoming); wrote++;
    }
  }
  console.log(`state: ${Object.keys(files).length} files in ${FILE}, ${wrote} restored, ${merged} merged`);
}
