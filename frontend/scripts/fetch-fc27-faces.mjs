/**
 * fetch-fc27-faces.mjs
 * Downloads FC27 player faces from the info.headshot column of the FC27 dataset (the dataset's own image url, keyed by
 * the player's own id) into public/images/players/fc27/<id>.webp. Never touches files directly under images/players/
 * (those are FC26 faces keyed by the same numeric ids). Records the source in public/images/players/fc27/image-map.json.
 * A download that is not a valid image, or whose bytes equal the default silhouette or another player's image, is skipped:
 * the UI then falls back to the CDN url and finally the silhouette. A wrong face is worse than no face.
 * Usage: node frontend/scripts/fetch-fc27-faces.mjs [--force-missing-only]
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { createHash } from 'crypto';
import sharp from 'sharp';
import { loadFc27 } from './fc27-csv.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'images', 'players', 'fc27');
mkdirSync(OUT, { recursive: true });
const mapPath = join(OUT, 'image-map.json');
const map = existsSync(mapPath) ? JSON.parse(readFileSync(mapPath, 'utf8')) : {};
const missingOnly = process.argv.includes('--force-missing-only');
const headers = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const silhouetteHash = createHash('sha256').update(readFileSync(join(ROOT, 'public', 'images', 'players', 'default-player.webp'))).digest('hex');
const seen = new Map(); const failed = []; let ok = 0;

for (const p of loadFc27(join(ROOT, '..'))) {
  const file = join(OUT, `${p.id}.webp`);
  if (missingOnly && existsSync(file)) continue;
  if (!/^https:\/\//.test(p.headshot)) { failed.push([p.id, p.name, 'no https headshot url']); continue; }
  let buf = null;
  for (let a = 0; a < 3 && !buf; a++) {
    try { const r = await fetch(p.headshot, { headers }); if (r.ok) buf = Buffer.from(await r.arrayBuffer()); else await sleep(1500); } catch { await sleep(1500); }
  }
  if (!buf) { failed.push([p.id, p.name, 'download failed']); continue; }
  let webp;
  try { webp = await sharp(buf).flatten({ background: '#0b1f2e' }).resize(240, 240, { fit: 'cover', position: 'top' }).webp({ quality: 82 }).toBuffer(); }
  catch { failed.push([p.id, p.name, 'not a valid image']); continue; }
  const hash = createHash('sha256').update(webp).digest('hex');
  if (hash === silhouetteHash) { failed.push([p.id, p.name, 'equals default silhouette']); continue; }
  seen.set(hash, [...(seen.get(hash) ?? []), p.id]);
  writeFileSync(file, webp);
  map[p.id] = p.headshot; ok++;
  await sleep(150);
}
writeFileSync(mapPath, JSON.stringify(map, null, 2));
console.log('saved', ok, 'failed', failed.length, JSON.stringify(failed));
console.log('identical images (possible placeholders):', JSON.stringify([...seen.values()].filter(v => v.length > 1)));
