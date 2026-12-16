// FC27 faces: every dataset player resolves to its own namespaced file (or the CDN url), never to an FC26 numeric file,
// the silhouette comes last, and FC26 resolution is unchanged.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { build } from '../../backend/node_modules/esbuild/lib/main.js';
import { loadFc27 } from '../scripts/fc27-csv.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = await build({ entryPoints: [root + 'src/lib/player-image.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
const mod = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
const { getPlayerImageCandidates, DEFAULT_PLAYER_IMAGE } = mod;

const players = loadFc27(root + '..');
assert.equal(players.length, 169, 'dataset has 169 valid players');
const dir = root + 'public/images/players/';
const hash = f => createHash('sha256').update(readFileSync(f)).digest('hex');
const silhouette = hash(dir + 'default-player.webp');
const seen = new Map();
const errors = [];
for (const p of players) {
  const candidates = getPlayerImageCandidates({ id: 'fc27:' + p.id, photoUrl: p.headshot, database: 'FC27', sourceId: p.id });
  if (candidates[0] !== `/images/players/fc27/${p.id}.webp`) errors.push(`${p.id} ${p.name}: first candidate is ${candidates[0]}`);
  if (candidates.some(c => c === `/images/players/${p.id}.webp`)) errors.push(`${p.id}: candidates include the FC26 numeric file`);
  if (candidates.at(-1) !== DEFAULT_PLAYER_IMAGE) errors.push(`${p.id}: silhouette is not last`);
  if (candidates.filter(c => /^http:/.test(c)).length) errors.push(`${p.id}: http candidate`);
  const file = dir + `fc27/${p.id}.webp`;
  if (!existsSync(file)) errors.push(`${p.id} ${p.name}: no fc27 face file`);
  else {
    const h = hash(file);
    if (h === silhouette) errors.push(`${p.id} ${p.name}: file equals default silhouette`);
    seen.set(h, [...(seen.get(h) ?? []), p.id]);
  }
}
for (const ids of seen.values()) if (ids.length > 1) errors.push('identical face files for ids ' + ids.join(','));

// Ids that also exist in FC26 (same numeric id) never resolve to the FC26 file.
const fc26Ids = players.filter(p => existsSync(dir + `${p.id}.webp`));
for (const p of fc26Ids) {
  for (const input of [{ id: 'fc27:' + p.id }, { id: 'fc27:' + p.id, externalId: 'fc27:' + p.id, database: 'FC27' }, { database: 'FC27', sourceId: p.id }, { id: p.id, database: 'FC27', sourceId: p.id }]) {
    if (getPlayerImageCandidates(input).includes(`/images/players/${p.id}.webp`)) errors.push(`${p.id}: FC27 input resolved to the FC26 file`);
  }
}
// A FC27 player without any id falls back to the silhouette only.
assert.deepEqual(getPlayerImageCandidates({ database: 'FC27', name: 'No Id' }), [DEFAULT_PLAYER_IMAGE]);
// Non-https dataset urls are dropped.
assert.ok(!getPlayerImageCandidates({ id: 'fc27:1', photoUrl: 'http://x.test/a.png' }).includes('http://x.test/a.png'));

// FC26 resolution unchanged.
assert.deepEqual(getPlayerImageCandidates({ id: '202126' }), ['/images/players/202126.webp', DEFAULT_PLAYER_IMAGE]);
assert.deepEqual(getPlayerImageCandidates({ id: '202126', photoUrl: 'https://cdn.example/a.png' }), ['/images/players/202126.webp', 'https://cdn.example/a.png', DEFAULT_PLAYER_IMAGE]);
assert.deepEqual(getPlayerImageCandidates({ id: 'hero-1', name: 'Test Hero', isSecretHero: true }), ['/images/players/hero_test_hero.webp', DEFAULT_PLAYER_IMAGE]);

if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log(`fc27-faces: ${players.length} FC27 players resolve to their own namespaced face (${fc26Ids.length} share an id with an FC26 face and never use it)`);
